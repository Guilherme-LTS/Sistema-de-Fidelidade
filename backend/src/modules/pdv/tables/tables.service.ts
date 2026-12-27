import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import {
  diningAreas,
  diningTables,
  kdsTickets,
  orderEvents,
  orderItemModifiers,
  orderItems,
  orders,
  posTerminals,
  tenants,
} from "../../../infra/database/schema.js";
import { logAuditEvent } from "../../../shared/audit.service.js";
import { AppError, ConflictError, NotFoundError } from "../../../shared/errors/app-error.js";
import { calculateOrderTotals, splitEqualCents } from "../pdv.calculator.js";
import { nextDailyOrderNumberInTx } from "../pdv.sequences.js";
import { pdvBroadcaster } from "../realtime.broadcaster.js";

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export interface AreaInput {
  name: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface TableInput {
  areaId?: string | null;
  code: string;
  label?: string | null;
  capacity?: number;
  status?: "free" | "reserved" | "blocked";
  posX?: number;
  posY?: number;
}

export interface OpenTableInput {
  guestCount?: number;
  customerLabel?: string | null;
  terminalId?: string | null;
  notes?: string | null;
}

export const tablesService = {
  // Areas
  async listAreas(tenantId: string) {
    return await db
      .select()
      .from(diningAreas)
      .where(and(eq(diningAreas.tenantId, tenantId), isNull(diningAreas.deletedAt)))
      .orderBy(asc(diningAreas.sortOrder), asc(diningAreas.name));
  },

  async createArea(tenantId: string, operatorId: string, input: AreaInput) {
    const [created] = await db
      .insert(diningAreas)
      .values({
        tenantId,
        name: input.name.trim(),
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "PDV_CATALOG_UPDATE",
      entityType: "dining_area",
      entityId: created.id,
      metadata: { op: "create", name: created.name },
    });

    return created;
  },

  async updateArea(tenantId: string, operatorId: string, areaId: string, input: Partial<AreaInput>) {
    const [existing] = await db
      .select()
      .from(diningAreas)
      .where(
        and(eq(diningAreas.id, areaId), eq(diningAreas.tenantId, tenantId), isNull(diningAreas.deletedAt))
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Ambiente/área não encontrado.");
    }

    const [updated] = await db
      .update(diningAreas)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(diningAreas.id, areaId), eq(diningAreas.tenantId, tenantId)))
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "PDV_CATALOG_UPDATE",
      entityType: "dining_area",
      entityId: updated.id,
      metadata: { op: "update", changes: input },
    });

    return updated;
  },

  async deleteArea(tenantId: string, operatorId: string, areaId: string) {
    const deleted = await db.transaction(async (tx) => {
      const nowIso = new Date().toISOString();
      const [removed] = await tx
        .update(diningAreas)
        .set({
          isActive: false,
          deletedAt: nowIso,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(diningAreas.id, areaId),
            eq(diningAreas.tenantId, tenantId),
            isNull(diningAreas.deletedAt)
          )
        )
        .returning();

      if (!removed) {
        throw new NotFoundError("Ambiente/área não encontrado.");
      }

      await tx
        .update(diningTables)
        .set({
          areaId: null,
          version: sql`${diningTables.version} + 1`,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(diningTables.tenantId, tenantId),
            eq(diningTables.areaId, areaId),
            isNull(diningTables.deletedAt)
          )
        );

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "dining_area",
        entityId: removed.id,
        metadata: { op: "delete", name: removed.name },
        tx,
      });

      return removed;
    });

    void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
      action: "area_deleted",
      areaId: deleted.id,
    });

    return { id: deleted.id };
  },

  // Tables
  async listTables(tenantId: string) {
    const tables = await db
      .select()
      .from(diningTables)
      .where(and(eq(diningTables.tenantId, tenantId), isNull(diningTables.deletedAt)))
      .orderBy(asc(diningTables.code));

    const openOrderIds = tables
      .map((t) => t.currentOrderId)
      .filter((id): id is string => Boolean(id));

    const orderMap = new Map<string, typeof orders.$inferSelect>();
    const itemStatsMap = new Map<string, { itemCount: number; lastItemAt: string | null }>();

    if (openOrderIds.length > 0) {
      const [activeOrders, itemsAgg] = await Promise.all([
        db
          .select()
          .from(orders)
          .where(and(eq(orders.tenantId, tenantId), inArray(orders.id, openOrderIds))),
        db
          .select({
            orderId: orderItems.orderId,
            itemCount: sql<number>`count(*)::int`,
            lastItemAt: sql<string | null>`max(${orderItems.createdAt})`,
          })
          .from(orderItems)
          .where(
            and(
              eq(orderItems.tenantId, tenantId),
              inArray(orderItems.orderId, openOrderIds),
              ne(orderItems.kdsStatus, "canceled")
            )
          )
          .groupBy(orderItems.orderId),
      ]);

      for (const order of activeOrders) {
        orderMap.set(order.id, order);
      }
      for (const stat of itemsAgg) {
        itemStatsMap.set(stat.orderId, {
          itemCount: Number(stat.itemCount ?? 0),
          lastItemAt: stat.lastItemAt ?? null,
        });
      }
    }

    const nowMs = Date.now();

    return tables.map((table) => {
      const order = table.currentOrderId ? orderMap.get(table.currentOrderId) : undefined;
      const stats = table.currentOrderId ? itemStatsMap.get(table.currentOrderId) : undefined;

      const referenceTimestamp = stats?.lastItemAt ?? order?.openedAt ?? null;
      const idleMinutes = referenceTimestamp
        ? Math.max(0, Math.floor((nowMs - new Date(referenceTimestamp).getTime()) / 60_000))
        : 0;

      return {
        ...table,
        openOrderSummary: order
          ? {
              currentOrderId: order.id,
              orderNumber: order.orderNumber,
              status: order.status,
              totalCents: order.totalCents,
              subtotalCents: order.subtotalCents,
              paidCents: order.paidCents,
              openedAt: order.openedAt,
              idleMinutes,
              guestCount: order.guestCount,
              itemCount: stats?.itemCount ?? 0,
              preBillPrintCount: order.preBillPrintCount,
              customerLabel: order.customerLabel,
            }
          : null,
        // Campos planos de conveniência para o mapa de salão
        orderNumber: order?.orderNumber ?? null,
        totalCents: order?.totalCents ?? 0,
        openedAt: order?.openedAt ?? null,
        idleMinutes: order ? idleMinutes : 0,
        guestCount: order?.guestCount ?? 0,
        itemCount: stats?.itemCount ?? 0,
        preBillPrintCount: order?.preBillPrintCount ?? 0,
      };
    });
  },

  async createTable(tenantId: string, operatorId: string, input: TableInput) {
    if (input.areaId) {
      const [area] = await db
        .select({ id: diningAreas.id })
        .from(diningAreas)
        .where(
          and(
            eq(diningAreas.id, input.areaId),
            eq(diningAreas.tenantId, tenantId),
            isNull(diningAreas.deletedAt)
          )
        )
        .limit(1);
      if (!area) {
        throw new NotFoundError("Ambiente/área não encontrado.");
      }
    }

    try {
      const [created] = await db
        .insert(diningTables)
        .values({
          tenantId,
          areaId: input.areaId ?? null,
          code: input.code.trim().toUpperCase(),
          label: input.label?.trim() || null,
          capacity: input.capacity ?? 4,
          status: input.status ?? "free",
          posX: input.posX ?? 0,
          posY: input.posY ?? 0,
        })
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "dining_table",
        entityId: created.id,
        metadata: { op: "create", code: created.code },
      });

      void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
        tableId: created.id,
        action: "created",
      });

      return created;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe uma mesa ativa com este código.");
      }
      throw err;
    }
  },

  async updateTable(
    tenantId: string,
    operatorId: string,
    tableId: string,
    input: Partial<TableInput>
  ) {
    try {
      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(diningTables)
          .where(
            and(
              eq(diningTables.id, tableId),
              eq(diningTables.tenantId, tenantId),
              isNull(diningTables.deletedAt)
            )
          )
          .for("update");

        if (!existing) {
          throw new NotFoundError("Mesa não encontrada.");
        }

        if (input.areaId) {
          const [area] = await tx
            .select({ id: diningAreas.id })
            .from(diningAreas)
            .where(
              and(
                eq(diningAreas.id, input.areaId),
                eq(diningAreas.tenantId, tenantId),
                isNull(diningAreas.deletedAt)
              )
            )
            .limit(1);
          if (!area) {
            throw new NotFoundError("Ambiente/área não encontrado.");
          }
        }

        if (input.status && existing.currentOrderId && input.status !== existing.status) {
          throw new ConflictError(
            "Não é possível alterar manualmente o status de uma mesa com pedido aberto."
          );
        }

        const [row] = await tx
          .update(diningTables)
          .set({
            ...(input.areaId !== undefined ? { areaId: input.areaId } : {}),
            ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
            ...(input.label !== undefined ? { label: input.label?.trim() || null } : {}),
            ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
            ...(input.status !== undefined && !existing.currentOrderId
              ? { status: input.status }
              : {}),
            ...(input.posX !== undefined ? { posX: input.posX } : {}),
            ...(input.posY !== undefined ? { posY: input.posY } : {}),
            version: sql`${diningTables.version} + 1`,
            updatedAt: new Date().toISOString(),
          })
          .where(and(eq(diningTables.id, tableId), eq(diningTables.tenantId, tenantId)))
          .returning();

        await logAuditEvent({
          tenantId,
          operatorId,
          action: "PDV_CATALOG_UPDATE",
          entityType: "dining_table",
          entityId: row.id,
          metadata: { op: "update", changes: input },
          tx,
        });

        return row;
      });

      void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
        tableId: updated.id,
        action: "updated",
      });

      return updated;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe uma mesa ativa com este código.");
      }
      throw err;
    }
  },

  async deleteTable(tenantId: string, operatorId: string, tableId: string) {
    const deleted = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(diningTables)
        .where(
          and(
            eq(diningTables.id, tableId),
            eq(diningTables.tenantId, tenantId),
            isNull(diningTables.deletedAt)
          )
        )
        .for("update");

      if (!existing) {
        throw new NotFoundError("Mesa não encontrada.");
      }

      if (
        existing.currentOrderId ||
        existing.status === "occupied" ||
        existing.status === "bill_requested"
      ) {
        throw new ConflictError("Não é possível remover uma mesa com atendimento em aberto.");
      }

      const nowIso = new Date().toISOString();
      const [row] = await tx
        .update(diningTables)
        .set({
          deletedAt: nowIso,
          version: sql`${diningTables.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(diningTables.id, tableId), eq(diningTables.tenantId, tenantId)))
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "dining_table",
        entityId: row.id,
        metadata: { op: "delete", code: row.code },
        tx,
      });

      return row;
    });

    void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
      tableId: deleted.id,
      action: "deleted",
    });

    return { id: deleted.id };
  },

  async openTable(tenantId: string, operatorId: string, tableId: string, input: OpenTableInput) {
    const result = await db.transaction(async (tx) => {
      if (input.terminalId) {
        const [terminal] = await tx
          .select({ id: posTerminals.id })
          .from(posTerminals)
          .where(
            and(
              eq(posTerminals.id, input.terminalId),
              eq(posTerminals.tenantId, tenantId),
              eq(posTerminals.isActive, true),
              isNull(posTerminals.deletedAt)
            )
          )
          .limit(1);
        if (!terminal) {
          throw new NotFoundError("Terminal não encontrado ou inativo.");
        }
      }

      const [table] = await tx
        .select()
        .from(diningTables)
        .where(
          and(
            eq(diningTables.id, tableId),
            eq(diningTables.tenantId, tenantId),
            isNull(diningTables.deletedAt)
          )
        )
        .for("update");

      if (!table) {
        throw new NotFoundError("Mesa não encontrada.");
      }

      if (table.currentOrderId || (table.status !== "free" && table.status !== "reserved")) {
        throw new ConflictError("Esta mesa já está ocupada ou bloqueada.");
      }

      const [tenant] = await tx
        .select({ defaultServiceFeeBps: tenants.defaultServiceFeeBps })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);

      const orderNumber = await nextDailyOrderNumberInTx(tx, tenantId);

      const [order] = await tx
        .insert(orders)
        .values({
          tenantId,
          orderNumber,
          channel: "table",
          tableId: table.id,
          guestCount: input.guestCount ?? 1,
          customerLabel: input.customerLabel?.trim() || null,
          terminalId: input.terminalId ?? null,
          status: "open",
          serviceFeeBps: tenant?.defaultServiceFeeBps ?? 1000,
          notes: input.notes?.trim() || null,
          openedBy: operatorId,
        })
        .returning();

      const [updatedTable] = await tx
        .update(diningTables)
        .set({
          status: "occupied",
          currentOrderId: order.id,
          version: sql`${diningTables.version} + 1`,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(diningTables.id, table.id), eq(diningTables.tenantId, tenantId)))
        .returning();

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: order.id,
        eventType: "ORDER_OPENED",
        actorId: operatorId,
        terminalId: input.terminalId ?? null,
        payload: {
          channel: "table",
          tableId: table.id,
          tableCode: table.code,
          guestCount: order.guestCount,
        },
      });

      return { table: updatedTable, order };
    });

    void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
      tableId: result.table.id,
      orderId: result.order.id,
      status: result.table.status,
      action: "opened",
    });

    return result;
  },

  async requestPreBill(tenantId: string, operatorId: string, tableId: string) {
    const result = await db.transaction(async (tx) => {
      const [table] = await tx
        .select()
        .from(diningTables)
        .where(
          and(
            eq(diningTables.id, tableId),
            eq(diningTables.tenantId, tenantId),
            isNull(diningTables.deletedAt)
          )
        )
        .for("update");

      if (!table) {
        throw new NotFoundError("Mesa não encontrada.");
      }

      if (!table.currentOrderId) {
        throw new ConflictError("Esta mesa não possui pedido aberto para emissão de pré-conta.");
      }

      const [order] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, table.currentOrderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!order || (order.status !== "open" && order.status !== "partially_paid")) {
        throw new ConflictError("O pedido desta mesa não está aberto.");
      }

      const [updatedOrder] = await tx
        .update(orders)
        .set({
          preBillPrintCount: sql`${orders.preBillPrintCount} + 1`,
          version: sql`${orders.version} + 1`,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(orders.id, order.id), eq(orders.tenantId, tenantId)))
        .returning();

      const [updatedTable] = await tx
        .update(diningTables)
        .set({
          status: "bill_requested",
          version: sql`${diningTables.version} + 1`,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(diningTables.id, table.id), eq(diningTables.tenantId, tenantId)))
        .returning();

      const items = await tx
        .select()
        .from(orderItems)
        .where(
          and(
            eq(orderItems.tenantId, tenantId),
            eq(orderItems.orderId, order.id),
            ne(orderItems.kdsStatus, "canceled")
          )
        )
        .orderBy(asc(orderItems.createdAt));

      const itemIds = items.map((i) => i.id);
      const modifiers =
        itemIds.length > 0
          ? await tx
              .select()
              .from(orderItemModifiers)
              .where(
                and(
                  eq(orderItemModifiers.tenantId, tenantId),
                  inArray(orderItemModifiers.orderItemId, itemIds)
                )
              )
          : [];

      const modsByItem = new Map<string, typeof modifiers>();
      for (const mod of modifiers) {
        const list = modsByItem.get(mod.orderItemId) ?? [];
        list.push(mod);
        modsByItem.set(mod.orderItemId, list);
      }

      const enrichedItems = items.map((item) => ({
        ...item,
        modifiers: modsByItem.get(item.id) ?? [],
      }));

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: order.id,
        eventType: "PRE_BILL_PRINTED",
        actorId: operatorId,
        payload: {
          tableId: table.id,
          tableCode: table.code,
          printCount: updatedOrder.preBillPrintCount,
          totalCents: updatedOrder.totalCents,
        },
      });

      const guestCount = Math.max(1, updatedOrder.guestCount);
      const remainingCents = Math.max(0, updatedOrder.totalCents - updatedOrder.paidCents);

      return {
        table: updatedTable,
        order: updatedOrder,
        items: enrichedItems,
        printCount: updatedOrder.preBillPrintCount,
        remainingCents,
        splitByGuests: splitEqualCents(remainingCents, guestCount),
        printedAt: new Date().toISOString(),
      };
    });

    void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
      tableId: result.table.id,
      orderId: result.order.id,
      status: result.table.status,
      action: "bill_requested",
    });

    return result;
  },

  async transferTable(
    tenantId: string,
    operatorId: string,
    sourceTableId: string,
    targetTableId: string
  ) {
    if (sourceTableId === targetTableId) {
      throw new AppError(
        "A mesa de destino deve ser diferente da mesa de origem.",
        400,
        "SAME_TABLE_TRANSFER"
      );
    }

    const result = await db.transaction(async (tx) => {
      // Lock canônico ordenado por id ASC para evitar deadlock
      const lockedTables = await tx
        .select()
        .from(diningTables)
        .where(
          and(
            eq(diningTables.tenantId, tenantId),
            inArray(diningTables.id, [sourceTableId, targetTableId]),
            isNull(diningTables.deletedAt)
          )
        )
        .orderBy(asc(diningTables.id))
        .for("update");

      const sourceTable = lockedTables.find((t) => t.id === sourceTableId);
      const targetTable = lockedTables.find((t) => t.id === targetTableId);

      if (!sourceTable) {
        throw new NotFoundError("Mesa de origem não encontrada.");
      }
      if (!targetTable) {
        throw new NotFoundError("Mesa de destino não encontrada.");
      }
      if (!sourceTable.currentOrderId) {
        throw new ConflictError("A mesa de origem não possui pedido aberto.");
      }
      if (targetTable.status !== "free" || targetTable.currentOrderId) {
        throw new ConflictError("A mesa de destino não está livre.");
      }

      const [order] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, sourceTable.currentOrderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!order) {
        throw new NotFoundError("Pedido da mesa de origem não encontrado.");
      }

      if (order.status !== "open" && order.status !== "partially_paid") {
        throw new ConflictError("O pedido desta mesa não está aberto para transferência.");
      }

      const nowIso = new Date().toISOString();
      const targetTableLabel = targetTable.label || `Mesa ${targetTable.code}`;

      const [updatedOrder] = await tx
        .update(orders)
        .set({
          tableId: targetTable.id,
          version: sql`${orders.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(orders.id, order.id), eq(orders.tenantId, tenantId)))
        .returning();

      const updatedTickets = await tx
        .update(kdsTickets)
        .set({
          tableLabelSnapshot: targetTableLabel,
          version: sql`${kdsTickets.version} + 1`,
        })
        .where(
          and(
            eq(kdsTickets.tenantId, tenantId),
            eq(kdsTickets.orderId, order.id),
            inArray(kdsTickets.status, ["queued", "in_progress", "ready"])
          )
        )
        .returning({ id: kdsTickets.id });

      const [updatedTarget] = await tx
        .update(diningTables)
        .set({
          status: sourceTable.status,
          currentOrderId: order.id,
          version: sql`${diningTables.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(diningTables.id, targetTable.id), eq(diningTables.tenantId, tenantId)))
        .returning();

      const [updatedSource] = await tx
        .update(diningTables)
        .set({
          status: "free",
          currentOrderId: null,
          version: sql`${diningTables.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(diningTables.id, sourceTable.id), eq(diningTables.tenantId, tenantId)))
        .returning();

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: order.id,
        eventType: "TABLE_TRANSFERRED",
        actorId: operatorId,
        payload: {
          fromTableId: sourceTable.id,
          fromTableCode: sourceTable.code,
          toTableId: targetTable.id,
          toTableCode: targetTable.code,
        },
      });

      return {
        sourceTable: updatedSource,
        targetTable: updatedTarget,
        order: updatedOrder,
        updatedKdsTicketCount: updatedTickets.length,
        targetTableLabel,
      };
    });

    void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
      action: "transferred",
      sourceTableId: result.sourceTable.id,
      targetTableId: result.targetTable.id,
      orderId: result.order.id,
    });

    if (result.updatedKdsTicketCount > 0) {
      void pdvBroadcaster.notifyKds(tenantId, "ticket.table_changed", {
        action: "transferred",
        orderId: result.order.id,
        tableLabel: result.targetTableLabel,
        ticketCount: result.updatedKdsTicketCount,
      });
    }

    return {
      sourceTable: result.sourceTable,
      targetTable: result.targetTable,
      order: result.order,
    };
  },

  async mergeTables(
    tenantId: string,
    operatorId: string,
    targetTableId: string,
    sourceTableId: string
  ) {
    if (targetTableId === sourceTableId) {
      throw new AppError(
        "Selecione duas mesas diferentes para juntar.",
        400,
        "SAME_TABLE_MERGE"
      );
    }

    const result = await db.transaction(async (tx) => {
      // Lock canônico ordenado por id ASC para evitar deadlock
      const lockedTables = await tx
        .select()
        .from(diningTables)
        .where(
          and(
            eq(diningTables.tenantId, tenantId),
            inArray(diningTables.id, [targetTableId, sourceTableId]),
            isNull(diningTables.deletedAt)
          )
        )
        .orderBy(asc(diningTables.id))
        .for("update");

      const targetTable = lockedTables.find((t) => t.id === targetTableId);
      const sourceTable = lockedTables.find((t) => t.id === sourceTableId);

      if (!targetTable) {
        throw new NotFoundError("Mesa de destino não encontrada.");
      }
      if (!sourceTable) {
        throw new NotFoundError("Mesa de origem não encontrada.");
      }
      if (!targetTable.currentOrderId || !sourceTable.currentOrderId) {
        throw new ConflictError("Ambas as mesas precisam ter pedidos abertos para junção.");
      }

      const lockedOrders = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.tenantId, tenantId),
            inArray(orders.id, [targetTable.currentOrderId, sourceTable.currentOrderId])
          )
        )
        .orderBy(asc(orders.id))
        .for("update");

      const targetOrder = lockedOrders.find((o) => o.id === targetTable.currentOrderId);
      const sourceOrder = lockedOrders.find((o) => o.id === sourceTable.currentOrderId);

      if (!targetOrder || !sourceOrder) {
        throw new NotFoundError("Um ou mais pedidos não foram encontrados.");
      }

      if (sourceOrder.status !== "open" || sourceOrder.paidCents > 0) {
        throw new ConflictError(
          "A mesa de origem não pode ser mesclada pois já possui pagamento registrado."
        );
      }

      if (targetOrder.status !== "open" && targetOrder.status !== "partially_paid") {
        throw new ConflictError("O pedido da mesa de destino não está aberto.");
      }

      // Lock canônico: kds_tickets (ORDER BY id ASC) antes de atualizar order_items e kds_tickets
      // Inclui tickets 'bumped' para que o recall do KDS não ressuscite a mesa/pedido mesclado.
      const sourceTicketsToLock = await tx
        .select({ id: kdsTickets.id })
        .from(kdsTickets)
        .where(
          and(
            eq(kdsTickets.tenantId, tenantId),
            eq(kdsTickets.orderId, sourceOrder.id),
            inArray(kdsTickets.status, ["queued", "in_progress", "ready", "bumped"])
          )
        )
        .orderBy(asc(kdsTickets.id))
        .for("update");
      const lockedSourceTicketIds = sourceTicketsToLock.map((t) => t.id);

      const targetTableLabel = targetTable.label || `Mesa ${targetTable.code}`;

      // Move todos os itens não cancelados (e histórico) para o pedido destino
      await tx
        .update(orderItems)
        .set({ orderId: targetOrder.id })
        .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, sourceOrder.id)));

      // Move tickets KDS ativos e finalizados (bumped) para o pedido destino
      if (lockedSourceTicketIds.length > 0) {
        await tx
          .update(kdsTickets)
          .set({
            orderId: targetOrder.id,
            orderNumberSnapshot: targetOrder.orderNumber,
            tableLabelSnapshot: targetTableLabel,
            version: sql`${kdsTickets.version} + 1`,
          })
          .where(
            and(
              eq(kdsTickets.tenantId, tenantId),
              inArray(kdsTickets.id, lockedSourceTicketIds)
            )
          );
      }

      const activeItems = await tx
        .select({
          lineTotalCents: orderItems.lineTotalCents,
          loyaltyEligible: orderItems.loyaltyEligible,
        })
        .from(orderItems)
        .where(
          and(
            eq(orderItems.tenantId, tenantId),
            eq(orderItems.orderId, targetOrder.id),
            ne(orderItems.kdsStatus, "canceled")
          )
        );

      const totals = calculateOrderTotals({
        items: activeItems,
        orderDiscountCents: targetOrder.discountCents + sourceOrder.discountCents,
        serviceFeeBps: targetOrder.serviceFeeBps,
        deliveryFeeCents: targetOrder.deliveryFeeCents,
      });

      const nowIso = new Date().toISOString();
      const shouldCopyDiscountReason =
        sourceOrder.discountCents > 0 &&
        !targetOrder.discountReason &&
        Boolean(sourceOrder.discountReason);
      const shouldCopyDiscountApprovedBy =
        sourceOrder.discountCents > 0 &&
        !targetOrder.discountApprovedBy &&
        Boolean(sourceOrder.discountApprovedBy);

      const [updatedTargetOrder] = await tx
        .update(orders)
        .set({
          guestCount: targetOrder.guestCount + sourceOrder.guestCount,
          subtotalCents: totals.subtotalCents,
          discountCents: totals.discountCents,
          ...(shouldCopyDiscountReason ? { discountReason: sourceOrder.discountReason } : {}),
          ...(shouldCopyDiscountApprovedBy
            ? { discountApprovedBy: sourceOrder.discountApprovedBy }
            : {}),
          serviceFeeCents: totals.serviceFeeCents,
          deliveryFeeCents: totals.deliveryFeeCents,
          totalCents: totals.totalCents,
          eligibleLoyaltyCents: totals.eligibleLoyaltyCents,
          version: sql`${orders.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(orders.id, targetOrder.id), eq(orders.tenantId, tenantId)))
        .returning();

      await tx
        .update(orders)
        .set({
          status: "canceled",
          subtotalCents: 0,
          discountCents: 0,
          serviceFeeCents: 0,
          totalCents: 0,
          eligibleLoyaltyCents: 0,
          canceledBy: operatorId,
          cancelReason: `Mesa mesclada com ${targetTable.code}`,
          canceledAt: nowIso,
          version: sql`${orders.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(orders.id, sourceOrder.id), eq(orders.tenantId, tenantId)));

      const [updatedSourceTable] = await tx
        .update(diningTables)
        .set({
          status: "free",
          currentOrderId: null,
          version: sql`${diningTables.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(diningTables.id, sourceTable.id), eq(diningTables.tenantId, tenantId)))
        .returning();

      const [updatedTargetTable] = await tx
        .update(diningTables)
        .set({
          ...(targetTable.status === "bill_requested" ? { status: "occupied" as const } : {}),
          version: sql`${diningTables.version} + 1`,
          updatedAt: nowIso,
        })
        .where(and(eq(diningTables.id, targetTable.id), eq(diningTables.tenantId, tenantId)))
        .returning();

      const eventPayload = {
        sourceTableId: sourceTable.id,
        sourceTableCode: sourceTable.code,
        sourceOrderId: sourceOrder.id,
        targetTableId: targetTable.id,
        targetTableCode: targetTable.code,
        targetOrderId: targetOrder.id,
        newTotalCents: totals.totalCents,
      };

      await tx.insert(orderEvents).values([
        {
          tenantId,
          orderId: targetOrder.id,
          eventType: "TABLES_MERGED",
          actorId: operatorId,
          payload: eventPayload,
        },
        {
          tenantId,
          orderId: sourceOrder.id,
          eventType: "TABLES_MERGED",
          actorId: operatorId,
          payload: eventPayload,
        },
      ]);

      return {
        targetTable: updatedTargetTable,
        sourceTable: updatedSourceTable,
        targetOrder: updatedTargetOrder,
        canceledSourceOrderId: sourceOrder.id,
        updatedKdsTicketCount: lockedSourceTicketIds.length,
        targetTableLabel,
      };
    });

    void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
      action: "merged",
      sourceTableId: result.sourceTable.id,
      targetTableId: result.targetTable.id,
      targetOrderId: result.targetOrder.id,
    });

    if (result.updatedKdsTicketCount > 0) {
      void pdvBroadcaster.notifyKds(tenantId, "ticket.table_changed", {
        action: "merged",
        orderId: result.targetOrder.id,
        tableLabel: result.targetTableLabel,
        ticketCount: result.updatedKdsTicketCount,
      });
    }

    return {
      targetTable: result.targetTable,
      sourceTable: result.sourceTable,
      targetOrder: result.targetOrder,
      canceledSourceOrderId: result.canceledSourceOrderId,
    };
  },
};
