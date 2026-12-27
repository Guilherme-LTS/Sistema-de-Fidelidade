import { and, asc, desc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import {
  catalogCategories,
  kdsStations,
  kdsTicketItems,
  kdsTickets,
  orderItemModifiers,
  orderItems,
  orders,
} from "../../../infra/database/schema.js";
import { logAuditEvent } from "../../../shared/audit.service.js";
import { AppError, ConflictError, NotFoundError } from "../../../shared/errors/app-error.js";
import { pdvBroadcaster } from "../realtime.broadcaster.js";

type TicketStatus = "queued" | "in_progress" | "ready" | "bumped" | "canceled";
type ActiveTicketMutationStatus = "in_progress" | "ready" | "bumped";

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function mapTicketStatusToOrderItemKdsStatus(
  status: ActiveTicketMutationStatus
): "preparing" | "ready" | "served" {
  switch (status) {
    case "in_progress":
      return "preparing";
    case "ready":
      return "ready";
    case "bumped":
      return "served";
  }
}

function resolveSlaState(
  elapsedSeconds: number,
  targetPrepSeconds: number,
  alertPrepSeconds: number
): "ok" | "warning" | "overdue" {
  if (elapsedSeconds >= alertPrepSeconds) return "overdue";
  if (elapsedSeconds >= targetPrepSeconds) return "warning";
  return "ok";
}

export interface KdsStationInput {
  name: string;
  slug: string;
  targetPrepSeconds?: number;
  alertPrepSeconds?: number;
  printerConfig?: Record<string, unknown> | null;
  isActive?: boolean;
}

export interface FireOrderItemsToKdsInput {
  tenantId: string;
  orderId: string;
  orderNumber: number;
  channel: string;
  tableLabel?: string | null;
  customerLabel?: string | null;
  priority?: number;
  items: Array<{
    orderItemId: string;
    kdsStationId: string | null;
  }>;
}

export const kdsService = {
  async listStations(tenantId: string) {
    return await db
      .select()
      .from(kdsStations)
      .where(and(eq(kdsStations.tenantId, tenantId), isNull(kdsStations.deletedAt)))
      .orderBy(asc(kdsStations.name));
  },

  async createStation(tenantId: string, operatorId: string, input: KdsStationInput) {
    const target = input.targetPrepSeconds ?? 900;
    const alert = input.alertPrepSeconds ?? 1500;
    if (alert < target) {
      throw new AppError(
        "O tempo de alerta não pode ser menor que o tempo meta de preparo.",
        400,
        "INVALID_SLA_CONFIG"
      );
    }

    try {
      const [created] = await db
        .insert(kdsStations)
        .values({
          tenantId,
          name: input.name.trim(),
          slug: input.slug.trim().toLowerCase(),
          targetPrepSeconds: target,
          alertPrepSeconds: alert,
          printerConfig: input.printerConfig ?? null,
          isActive: input.isActive ?? true,
        })
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "kds_station",
        entityId: created.id,
        metadata: { op: "create", name: created.name, slug: created.slug },
      });

      return created;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe uma estação KDS ativa com este slug.");
      }
      throw err;
    }
  },

  async updateStation(
    tenantId: string,
    operatorId: string,
    stationId: string,
    input: Partial<KdsStationInput>
  ) {
    const [existing] = await db
      .select()
      .from(kdsStations)
      .where(
        and(eq(kdsStations.id, stationId), eq(kdsStations.tenantId, tenantId), isNull(kdsStations.deletedAt))
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Estação KDS não encontrada.");
    }

    const nextTarget = input.targetPrepSeconds ?? existing.targetPrepSeconds;
    const nextAlert = input.alertPrepSeconds ?? existing.alertPrepSeconds;
    if (nextAlert < nextTarget) {
      throw new AppError(
        "O tempo de alerta não pode ser menor que o tempo meta de preparo.",
        400,
        "INVALID_SLA_CONFIG"
      );
    }

    try {
      const [updated] = await db
        .update(kdsStations)
        .set({
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.slug !== undefined ? { slug: input.slug.trim().toLowerCase() } : {}),
          targetPrepSeconds: nextTarget,
          alertPrepSeconds: nextAlert,
          ...(input.printerConfig !== undefined ? { printerConfig: input.printerConfig } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(kdsStations.id, stationId), eq(kdsStations.tenantId, tenantId)))
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "kds_station",
        entityId: updated.id,
        metadata: { op: "update", changes: input },
      });

      return updated;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe uma estação KDS ativa com este slug.");
      }
      throw err;
    }
  },

  async deleteStation(tenantId: string, operatorId: string, stationId: string) {
    const deleted = await db.transaction(async (tx) => {
      const [station] = await tx
        .select()
        .from(kdsStations)
        .where(
          and(
            eq(kdsStations.id, stationId),
            eq(kdsStations.tenantId, tenantId),
            isNull(kdsStations.deletedAt)
          )
        )
        .for("update");

      if (!station) {
        throw new NotFoundError("Estação KDS não encontrada.");
      }

      const [activeTicket] = await tx
        .select({ id: kdsTickets.id })
        .from(kdsTickets)
        .where(
          and(
            eq(kdsTickets.tenantId, tenantId),
            eq(kdsTickets.stationId, stationId),
            inArray(kdsTickets.status, ["queued", "in_progress", "ready"])
          )
        )
        .limit(1);

      if (activeTicket) {
        throw new ConflictError(
          "Não é possível remover esta estação pois existem tickets ativos em preparo."
        );
      }

      const nowIso = new Date().toISOString();
      const [removed] = await tx
        .update(kdsStations)
        .set({
          isActive: false,
          deletedAt: nowIso,
          updatedAt: nowIso,
        })
        .where(and(eq(kdsStations.id, stationId), eq(kdsStations.tenantId, tenantId)))
        .returning();

      await tx
        .update(catalogCategories)
        .set({
          kdsStationId: null,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(catalogCategories.tenantId, tenantId),
            eq(catalogCategories.kdsStationId, stationId)
          )
        );

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "kds_station",
        entityId: removed.id,
        metadata: { op: "delete", name: removed.name },
        tx,
      });

      return removed;
    });

    void pdvBroadcaster.notifyKds(tenantId, "station.deleted", {
      stationId: deleted.id,
    });
    void pdvBroadcaster.notifyCatalog(tenantId, "station.deleted", {
      stationId: deleted.id,
    });

    return { id: deleted.id };
  },

  async listTickets(
    tenantId: string,
    params: { stationId?: string; statuses?: TicketStatus[] }
  ) {
    const statuses: TicketStatus[] =
      params.statuses && params.statuses.length > 0
        ? params.statuses
        : ["queued", "in_progress", "ready"];

    const conditions = [
      eq(kdsTickets.tenantId, tenantId),
      inArray(kdsTickets.status, statuses),
    ];
    if (params.stationId) {
      conditions.push(eq(kdsTickets.stationId, params.stationId));
    }

    const tickets = await db
      .select()
      .from(kdsTickets)
      .where(and(...conditions))
      .orderBy(desc(kdsTickets.priority), asc(kdsTickets.firedAt));

    if (tickets.length === 0) {
      return [];
    }

    const ticketIds = tickets.map((t) => t.id);
    const stationIds = Array.from(new Set(tickets.map((t) => t.stationId)));

    const [stations, ticketItems] = await Promise.all([
      db
        .select()
        .from(kdsStations)
        .where(and(eq(kdsStations.tenantId, tenantId), inArray(kdsStations.id, stationIds))),
      db
        .select()
        .from(kdsTicketItems)
        .where(and(eq(kdsTicketItems.tenantId, tenantId), inArray(kdsTicketItems.ticketId, ticketIds))),
    ]);

    const orderItemIds = Array.from(new Set(ticketItems.map((ti) => ti.orderItemId)));

    const [itemsData, modifiersData] =
      orderItemIds.length > 0
        ? await Promise.all([
            db
              .select()
              .from(orderItems)
              .where(and(eq(orderItems.tenantId, tenantId), inArray(orderItems.id, orderItemIds))),
            db
              .select()
              .from(orderItemModifiers)
              .where(
                and(
                  eq(orderItemModifiers.tenantId, tenantId),
                  inArray(orderItemModifiers.orderItemId, orderItemIds)
                )
              ),
          ])
        : [[], []];

    const stationMap = new Map(stations.map((s) => [s.id, s]));
    const orderItemMap = new Map(itemsData.map((oi) => [oi.id, oi]));
    const modifiersByItem = new Map<string, typeof modifiersData>();
    for (const mod of modifiersData) {
      const list = modifiersByItem.get(mod.orderItemId) ?? [];
      list.push(mod);
      modifiersByItem.set(mod.orderItemId, list);
    }

    const ticketItemsByTicket = new Map<string, typeof ticketItems>();
    for (const ti of ticketItems) {
      const list = ticketItemsByTicket.get(ti.ticketId) ?? [];
      list.push(ti);
      ticketItemsByTicket.set(ti.ticketId, list);
    }

    const nowMs = Date.now();

    return tickets.map((ticket) => {
      const station = stationMap.get(ticket.stationId);
      const targetPrepSeconds = station?.targetPrepSeconds ?? 900;
      const alertPrepSeconds = station?.alertPrepSeconds ?? 1500;
      const referenceEndMs =
        ticket.status === "bumped" && ticket.bumpedAt
          ? new Date(ticket.bumpedAt).getTime()
          : nowMs;
      const elapsedSeconds = Math.max(
        0,
        Math.floor((referenceEndMs - new Date(ticket.firedAt).getTime()) / 1000)
      );

      const rawItems = ticketItemsByTicket.get(ticket.id) ?? [];
      const enrichedItems = rawItems.map((ti) => {
        const orderItem = orderItemMap.get(ti.orderItemId);
        return {
          id: ti.id,
          orderItemId: ti.orderItemId,
          status: ti.status,
          productId: orderItem?.productId ?? null,
          productName: orderItem?.productNameSnapshot ?? "Item",
          unit: orderItem?.unitSnapshot ?? "UN",
          quantityMillis: orderItem?.quantityMillis ?? 1000,
          notes: orderItem?.notes ?? null,
          seatLabel: orderItem?.seatLabel ?? null,
          kdsStatus: orderItem?.kdsStatus ?? "pending",
          modifiers: modifiersByItem.get(ti.orderItemId) ?? [],
        };
      });

      return {
        ...ticket,
        station: station
          ? {
              id: station.id,
              name: station.name,
              slug: station.slug,
              targetPrepSeconds,
              alertPrepSeconds,
            }
          : null,
        elapsedSeconds,
        slaState: resolveSlaState(elapsedSeconds, targetPrepSeconds, alertPrepSeconds),
        items: enrichedItems,
      };
    });
  },

  async updateTicketStatus(
    tenantId: string,
    ticketId: string,
    nextStatus: ActiveTicketMutationStatus
  ) {
    const updated = await db.transaction(async (tx) => {
      const [ticket] = await tx
        .select()
        .from(kdsTickets)
        .where(and(eq(kdsTickets.id, ticketId), eq(kdsTickets.tenantId, tenantId)))
        .for("update");

      if (!ticket) {
        throw new NotFoundError("Ticket KDS não encontrado.");
      }

      if (ticket.status === "canceled") {
        throw new ConflictError("Não é possível alterar o status de um ticket cancelado.");
      }

      if (ticket.status === "bumped") {
        throw new ConflictError(
          "Não é possível alterar um ticket já finalizado via PATCH. Use /kds/tickets/recall para reabri-lo."
        );
      }

      const allowedTransitions: Record<string, ActiveTicketMutationStatus[]> = {
        queued: ["in_progress", "ready", "bumped"],
        in_progress: ["ready", "bumped"],
        ready: ["bumped"],
      };
      if (!allowedTransitions[ticket.status]?.includes(nextStatus)) {
        throw new ConflictError(
          `Transição de status inválida para ticket KDS: ${ticket.status} -> ${nextStatus}.`
        );
      }

      const nowIso = new Date().toISOString();

      const [updatedTicket] = await tx
        .update(kdsTickets)
        .set({
          status: nextStatus,
          ...(!ticket.startedAt ? { startedAt: nowIso } : {}),
          ...((nextStatus === "ready" || nextStatus === "bumped") && !ticket.readyAt
            ? { readyAt: nowIso }
            : {}),
          ...(nextStatus === "bumped" ? { bumpedAt: nowIso } : {}),
          version: sql`${kdsTickets.version} + 1`,
        })
        .where(and(eq(kdsTickets.id, ticketId), eq(kdsTickets.tenantId, tenantId)))
        .returning();

      const updatedTicketItems = await tx
        .update(kdsTicketItems)
        .set({ status: nextStatus })
        .where(
          and(
            eq(kdsTicketItems.tenantId, tenantId),
            eq(kdsTicketItems.ticketId, ticketId),
            ne(kdsTicketItems.status, "canceled")
          )
        )
        .returning({ orderItemId: kdsTicketItems.orderItemId });

      const orderItemIds = updatedTicketItems.map((i) => i.orderItemId);
      if (orderItemIds.length > 0) {
        const orderItemKdsStatus = mapTicketStatusToOrderItemKdsStatus(nextStatus);
        await tx
          .update(orderItems)
          .set({
            kdsStatus: orderItemKdsStatus,
            wasProduced: true,
            ...(nextStatus === "ready" || nextStatus === "bumped"
              ? { readyAt: sql`COALESCE(${orderItems.readyAt}, ${nowIso}::timestamptz)` }
              : {}),
          })
          .where(
            and(
              eq(orderItems.tenantId, tenantId),
              inArray(orderItems.id, orderItemIds),
              ne(orderItems.kdsStatus, "canceled")
            )
          );
      }

      return updatedTicket;
    });

    void pdvBroadcaster.notifyKds(tenantId, "ticket.status_changed", {
      ticketId: updated.id,
      stationId: updated.stationId,
      orderId: updated.orderId,
      orderNumber: updated.orderNumberSnapshot,
      status: updated.status,
    });

    return updated;
  },

  async recallLastBumpedTicket(tenantId: string, stationId?: string) {
    const recalled = await db.transaction(async (tx) => {
      const conditions = [
        eq(kdsTickets.tenantId, tenantId),
        eq(kdsTickets.status, "bumped"),
        notInArray(orders.status, ["canceled", "refunded"]),
        isNull(kdsStations.deletedAt),
      ];
      if (stationId) {
        conditions.push(eq(kdsTickets.stationId, stationId));
      }

      const [row] = await tx
        .select({ ticket: kdsTickets })
        .from(kdsTickets)
        .innerJoin(
          orders,
          and(eq(orders.id, kdsTickets.orderId), eq(orders.tenantId, kdsTickets.tenantId))
        )
        .innerJoin(
          kdsStations,
          and(
            eq(kdsStations.id, kdsTickets.stationId),
            eq(kdsStations.tenantId, kdsTickets.tenantId)
          )
        )
        .where(and(...conditions))
        .orderBy(sql`${kdsTickets.bumpedAt} DESC NULLS LAST`, desc(kdsTickets.firedAt))
        .limit(1)
        .for("update", { of: kdsTickets });

      const ticket = row?.ticket;

      if (!ticket) {
        throw new NotFoundError("Nenhum ticket finalizado encontrado para reabrir.");
      }

      const [updatedTicket] = await tx
        .update(kdsTickets)
        .set({
          status: "ready",
          bumpedAt: null,
          version: sql`${kdsTickets.version} + 1`,
        })
        .where(and(eq(kdsTickets.id, ticket.id), eq(kdsTickets.tenantId, tenantId)))
        .returning();

      const ticketItems = await tx
        .update(kdsTicketItems)
        .set({ status: "ready" })
        .where(
          and(
            eq(kdsTicketItems.tenantId, tenantId),
            eq(kdsTicketItems.ticketId, ticket.id),
            ne(kdsTicketItems.status, "canceled")
          )
        )
        .returning({ orderItemId: kdsTicketItems.orderItemId });

      const orderItemIds = ticketItems.map((i) => i.orderItemId);
      if (orderItemIds.length > 0) {
        await tx
          .update(orderItems)
          .set({ kdsStatus: "ready" })
          .where(
            and(
              eq(orderItems.tenantId, tenantId),
              inArray(orderItems.id, orderItemIds),
              ne(orderItems.kdsStatus, "canceled")
            )
          );
      }

      return updatedTicket;
    });

    void pdvBroadcaster.notifyKds(tenantId, "ticket.recalled", {
      ticketId: recalled.id,
      stationId: recalled.stationId,
      orderId: recalled.orderId,
      orderNumber: recalled.orderNumberSnapshot,
      status: recalled.status,
    });

    return recalled;
  },

  /**
   * Roteia e cria tickets KDS agrupados por estação dentro de uma transação existente.
   * Atualiza order_items.kds_status para 'sent' e registra sent_to_kds_at.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async fireOrderItemsToKdsInTx(tx: any, input: FireOrderItemsToKdsInput) {
    const groupedByStation = new Map<string, string[]>();

    for (const item of input.items) {
      if (!item.kdsStationId) continue;
      const list = groupedByStation.get(item.kdsStationId) ?? [];
      list.push(item.orderItemId);
      groupedByStation.set(item.kdsStationId, list);
    }

    if (groupedByStation.size === 0) {
      return [];
    }

    const nowIso = new Date().toISOString();
    const createdTickets = [];

    for (const [stationId, itemIds] of groupedByStation.entries()) {
      const [ticket] = await tx
        .insert(kdsTickets)
        .values({
          tenantId: input.tenantId,
          orderId: input.orderId,
          stationId,
          orderNumberSnapshot: input.orderNumber,
          channelSnapshot: input.channel,
          tableLabelSnapshot: input.tableLabel ?? null,
          customerLabelSnapshot: input.customerLabel ?? null,
          status: "queued",
          priority: input.priority ?? 0,
          firedAt: nowIso,
        })
        .returning();

      await tx.insert(kdsTicketItems).values(
        itemIds.map((orderItemId) => ({
          tenantId: input.tenantId,
          ticketId: ticket.id,
          orderItemId,
          status: "queued" as const,
        }))
      );

      await tx
        .update(orderItems)
        .set({
          kdsStatus: "sent",
          sentToKdsAt: nowIso,
        })
        .where(
          and(
            eq(orderItems.tenantId, input.tenantId),
            inArray(orderItems.id, itemIds),
            ne(orderItems.kdsStatus, "canceled")
          )
        );

      createdTickets.push({
        ...ticket,
        orderItemIds: itemIds,
      });
    }

    return createdTickets;
  },
};
