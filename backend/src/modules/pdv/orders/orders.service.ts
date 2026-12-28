import crypto from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import {
  cashbackLots,
  cashbackRedemptions,
  cashMovements,
  cashShifts,
  catalogCategories,
  catalogModifierGroups,
  catalogModifierOptions,
  catalogProductModifierGroups,
  catalogProducts,
  diningTables,
  idempotencyRecords,
  inventoryMovements,
  kdsStations,
  kdsTicketItems,
  kdsTickets,
  orderEvents,
  orderItemModifiers,
  orderItems,
  orders,
  posTerminals,
  salePayments,
  saleRefunds,
  tenants,
  transactions,
} from "../../../infra/database/schema.js";
import { logAuditEvent } from "../../../shared/audit.service.js";
import {
  AppError,
  ConflictError,
  NotFoundError,
} from "../../../shared/errors/app-error.js";
import type { AuthenticatedUser } from "../../../shared/security/require-auth.js";
import { verifySupervisorPin } from "../../../shared/security/pin.js";
import { SUPERVISOR_ROLES } from "../../../shared/security/roles.js";
import { validateAndCleanCPF } from "../../../shared/validators/cpf.js";
import {
  pdvLoyaltyBridge,
  type PdvDeferredNotification,
  type TxType,
} from "../bridges/pdv-loyalty.bridge.js";
import { cashRegisterService } from "../cash-register/cash-register.service.js";
import {
  calculateChangeCents,
  calculateLineTotalCents,
  calculateOrderTotals,
} from "../pdv.calculator.js";
import { nextDailyOrderNumberInTx } from "../pdv.sequences.js";
import { pdvBroadcaster } from "../realtime.broadcaster.js";

export type OrderChannel = "counter" | "table" | "comanda" | "takeout" | "delivery";
export type PaymentMethodInput =
  | "cash"
  | "pix_static"
  | "pix_dynamic"
  | "credit_card"
  | "debit_card"
  | "voucher_meal"
  | "store_credit"
  | "other";

export interface ListOrdersQuery {
  status?: string;
  channel?: string;
  cashShiftId?: string;
  q?: string;
  limit?: number;
}

export interface CreateOrderInput {
  channel: OrderChannel;
  tableId?: string | null;
  comandaCode?: string | null;
  guestCount?: number;
  customerLabel?: string | null;
  deliveryFeeCents?: number;
  deliveryInfo?: Record<string, unknown> | null;
  notes?: string | null;
  terminalId?: string | null;
  cashShiftId?: string | null;
  serviceFeeBps?: number;
  idempotencyKey?: string | null;
}

export interface AddOrderItemInput {
  productId: string;
  quantityMillis?: number;
  modifiers?: Array<{ modifierOptionId: string; quantity?: number }>;
  notes?: string | null;
  seatLabel?: string | null;
  idempotencyKey?: string | null;
}

export interface UpdateOrderItemInput {
  quantityMillis?: number;
  notes?: string | null;
  seatLabel?: string | null;
}

export interface RemoveOrderItemInput {
  reason?: string;
  wasProduced?: boolean;
  supervisorPin?: string;
}

export interface UpdateDiscountInput {
  discountCents: number;
  reason?: string;
  supervisorPin?: string;
  expectedVersion?: number;
}

export interface UpdateServiceFeeInput {
  enabled: boolean;
  serviceFeeBps?: number;
}

export interface UpdateDeliveryStatusInput {
  deliveryStatus: "preparing" | "out_for_delivery" | "delivered" | "returned";
  driverName?: string;
}

export interface CheckoutPaymentInput {
  method: PaymentMethodInput;
  amountCents: number;
  tenderedCents?: number;
  cardBrand?: string;
  installments?: number;
  nsu?: string;
  authCode?: string;
  acquirer?: string;
  providerRef?: string;
}

export interface CheckoutOrderInput {
  cashShiftId: string;
  customerDocument?: string | null;
  customerName?: string | null;
  lgpdConsent?: boolean;
  cashbackRedeemCents?: number;
  hybridEarnChoice?: "cashback" | "points";
  customerPinCode?: string | null;
  firePendingToKds?: boolean;
  allowPartial?: boolean;
  payments: CheckoutPaymentInput[];
}

export interface CancelOrderInput {
  reason: string;
  supervisorPin: string;
  refundCashShiftId?: string | null;
}

function sha256Hex(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

class RetryTableLockError extends Error {
  constructor(public readonly nextTableId: string | null) {
    super("RETRY_TABLE_LOCK");
    this.name = "RetryTableLockError";
  }
}

function assertOrderMutable(status: string): void {
  if (status !== "open" && status !== "partially_paid") {
    throw new ConflictError(
      `O pedido está com status '${status}' e não permite alterações.`
    );
  }
}

function assertOrderNoLoyaltyApplied(orderRow: typeof orders.$inferSelect): void {
  if (
    orderRow.cashbackLotId ||
    orderRow.cashbackRedemptionId ||
    orderRow.loyaltyPointsTxId
  ) {
    throw new ConflictError(
      "O pedido já possui benefícios de fidelidade aplicados e não permite alterações."
    );
  }
}

export class PdvOrdersService {
  /**
   * Recalcula e persiste todos os totais de um pedido dentro da transação com base nos itens ativos.
   */
  private async recalculateOrderTotalsInTx(
    tx: TxType,
    tenantId: string,
    orderRow: typeof orders.$inferSelect,
    overrides?: {
      discountCents?: number;
      serviceFeeBps?: number;
      deliveryFeeCents?: number;
    }
  ) {
    const activeItems = await tx
      .select({
        lineTotalCents: orderItems.lineTotalCents,
        loyaltyEligible: orderItems.loyaltyEligible,
      })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.tenantId, tenantId),
          eq(orderItems.orderId, orderRow.id),
          sql`${orderItems.kdsStatus} <> 'canceled'`
        )
      );

    const totals = calculateOrderTotals({
      items: activeItems,
      orderDiscountCents: overrides?.discountCents ?? orderRow.discountCents,
      serviceFeeBps: overrides?.serviceFeeBps ?? orderRow.serviceFeeBps,
      deliveryFeeCents: overrides?.deliveryFeeCents ?? orderRow.deliveryFeeCents,
    });

    if (orderRow.paidCents > 0 && totals.totalCents < orderRow.paidCents) {
      throw new ConflictError(
        "Não é possível reduzir o total de um pedido parcialmente pago abaixo do valor já recebido."
      );
    }

    const nowIso = new Date().toISOString();
    const [updated] = await tx
      .update(orders)
      .set({
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        serviceFeeBps: overrides?.serviceFeeBps ?? orderRow.serviceFeeBps,
        serviceFeeCents: totals.serviceFeeCents,
        deliveryFeeCents: totals.deliveryFeeCents,
        totalCents: totals.totalCents,
        eligibleLoyaltyCents: totals.eligibleLoyaltyCents,
        version: sql`${orders.version} + 1`,
        updatedAt: nowIso,
      })
      .where(and(eq(orders.id, orderRow.id), eq(orders.tenantId, tenantId)))
      .returning();

    return updated;
  }

  /**
   * Recalcula totais e impede o bypass de inflação de desconto ao remover/reduzir itens.
   */
  private async recalculateWithDiscountGuardInTx(
    tx: TxType,
    tenantId: string,
    orderRow: typeof orders.$inferSelect,
    user: AuthenticatedUser,
    hasNewSupervisorPin = false
  ) {
    if (orderRow.discountCents <= 0) {
      return this.recalculateOrderTotalsInTx(tx, tenantId, orderRow);
    }

    const activeItems = await tx
      .select({
        lineTotalCents: orderItems.lineTotalCents,
      })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.tenantId, tenantId),
          eq(orderItems.orderId, orderRow.id),
          sql`${orderItems.kdsStatus} <> 'canceled'`
        )
      );

    const newSubtotalCents = activeItems.reduce(
      (sum, item) => sum + item.lineTotalCents,
      0
    );

    if (newSubtotalCents === 0) {
      await tx
        .update(orders)
        .set({ discountApprovedBy: null, discountReason: null })
        .where(and(eq(orders.id, orderRow.id), eq(orders.tenantId, tenantId)));
      return this.recalculateOrderTotalsInTx(tx, tenantId, orderRow, {
        discountCents: 0,
      });
    }

    if (newSubtotalCents < orderRow.subtotalCents) {
      const maxAllowedBps = user.maxDiscountBps ?? 0;
      const effectiveBps = Math.round(
        (orderRow.discountCents * 10000) / newSubtotalCents
      );
      if (
        effectiveBps > maxAllowedBps &&
        (!orderRow.discountApprovedBy || !hasNewSupervisorPin)
      ) {
        const cappedDiscountCents = Math.floor(
          (newSubtotalCents * maxAllowedBps) / 10000
        );
        if (cappedDiscountCents === 0) {
          await tx
            .update(orders)
            .set({ discountApprovedBy: null, discountReason: null })
            .where(and(eq(orders.id, orderRow.id), eq(orders.tenantId, tenantId)));
        }
        if (cappedDiscountCents < orderRow.discountCents) {
          return this.recalculateOrderTotalsInTx(tx, tenantId, orderRow, {
            discountCents: cappedDiscountCents,
          });
        }
      }
    }

    return this.recalculateOrderTotalsInTx(tx, tenantId, orderRow);
  }

  /**
   * Envia itens `pending` de um pedido para o KDS, agrupando por `kdsStationId`.
   */
  private async firePendingItemsInTx(
    tx: TxType,
    params: {
      tenantId: string;
      order: typeof orders.$inferSelect;
      actorId: string;
      terminalId?: string | null;
      tableLabelSnapshot?: string | null;
    }
  ): Promise<{
    firedCount: number;
    createdTickets: Array<{
      id: string;
      stationId: string;
      orderNumber: number;
      itemCount: number;
    }>;
  }> {
    const pendingItems = await tx
      .select()
      .from(orderItems)
      .where(
        and(
          eq(orderItems.tenantId, params.tenantId),
          eq(orderItems.orderId, params.order.id),
          eq(orderItems.kdsStatus, "pending")
        )
      )
      .orderBy(asc(orderItems.createdAt));

    if (pendingItems.length === 0) {
      return { firedCount: 0, createdTickets: [] };
    }

    const nowIso = new Date().toISOString();
    const itemIds = pendingItems.map((i) => i.id);

    const hasNullStationItems = pendingItems.some((i) => !i.kdsStationId);
    let fallbackStationId: string | null = null;
    if (hasNullStationItems) {
      const [fallbackStation] = await tx
        .select({ id: kdsStations.id })
        .from(kdsStations)
        .where(
          and(
            eq(kdsStations.tenantId, params.tenantId),
            eq(kdsStations.isActive, true),
            isNull(kdsStations.deletedAt)
          )
        )
        .orderBy(asc(kdsStations.createdAt))
        .limit(1);
      fallbackStationId = fallbackStation?.id ?? null;
    }

    // Agrupa itens por estação (usando estação fallback se houver; senão marca como served)
    const byStation = new Map<string, typeof pendingItems>();
    const sentItemIds: string[] = [];
    const autoServedItemIds: string[] = [];
    for (const item of pendingItems) {
      const targetStationId = item.kdsStationId ?? fallbackStationId;
      if (!targetStationId) {
        autoServedItemIds.push(item.id);
        continue;
      }
      sentItemIds.push(item.id);
      const list = byStation.get(targetStationId) || [];
      list.push(item);
      byStation.set(targetStationId, list);
    }

    if (sentItemIds.length > 0) {
      await tx
        .update(orderItems)
        .set({
          kdsStatus: "sent",
          sentToKdsAt: nowIso,
        })
        .where(
          and(
            eq(orderItems.tenantId, params.tenantId),
            inArray(orderItems.id, sentItemIds)
          )
        );
    }

    if (autoServedItemIds.length > 0) {
      await tx
        .update(orderItems)
        .set({
          kdsStatus: "served",
          sentToKdsAt: null,
        })
        .where(
          and(
            eq(orderItems.tenantId, params.tenantId),
            inArray(orderItems.id, autoServedItemIds)
          )
        );
    }

    let tableLabel = params.tableLabelSnapshot ?? null;
    if (!tableLabel && params.order.tableId) {
      const [tbl] = await tx
        .select({ code: diningTables.code, label: diningTables.label })
        .from(diningTables)
        .where(
          and(
            eq(diningTables.id, params.order.tableId),
            eq(diningTables.tenantId, params.tenantId)
          )
        )
        .limit(1);
      if (tbl) {
        tableLabel = tbl.label || `Mesa ${tbl.code}`;
      }
    }

    const createdTickets: Array<{
      id: string;
      stationId: string;
      orderNumber: number;
      itemCount: number;
    }> = [];

    for (const [stationId, stationItems] of byStation.entries()) {
      const [ticket] = await tx
        .insert(kdsTickets)
        .values({
          tenantId: params.tenantId,
          orderId: params.order.id,
          stationId,
          orderNumberSnapshot: params.order.orderNumber,
          channelSnapshot: params.order.channel,
          tableLabelSnapshot: tableLabel,
          customerLabelSnapshot:
            params.order.customerLabel || params.order.customerNameSnapshot || null,
          status: "queued",
          priority: 0,
          firedAt: nowIso,
        })
        .returning({ id: kdsTickets.id });

      await tx.insert(kdsTicketItems).values(
        stationItems.map((si) => ({
          tenantId: params.tenantId,
          ticketId: ticket.id,
          orderItemId: si.id,
          status: "queued" as const,
        }))
      );

      createdTickets.push({
        id: ticket.id,
        stationId,
        orderNumber: params.order.orderNumber,
        itemCount: stationItems.length,
      });
    }

    await tx.insert(orderEvents).values({
      tenantId: params.tenantId,
      orderId: params.order.id,
      eventType: "SENT_TO_KDS",
      actorId: params.actorId,
      terminalId: params.terminalId ?? params.order.terminalId ?? null,
      payload: {
        firedItemIds: itemIds,
        firedCount: pendingItems.length,
        sentCount: sentItemIds.length,
        autoServedCount: autoServedItemIds.length,
        ticketsCreated: createdTickets.length,
      },
    });

    await tx
      .update(orders)
      .set({
        version: sql`${orders.version} + 1`,
        updatedAt: nowIso,
      })
      .where(
        and(eq(orders.id, params.order.id), eq(orders.tenantId, params.tenantId))
      );

    return {
      firedCount: pendingItems.length,
      createdTickets,
    };
  }

  // ---------------------------------------------------------------------------
  // Consultas
  // ---------------------------------------------------------------------------

  async listOrders(tenantId: string, query: ListOrdersQuery) {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const conditions = [eq(orders.tenantId, tenantId)];

    if (query.status) {
      type OrderStatus = typeof orders.$inferSelect["status"];
      const statuses = query.status
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as OrderStatus[];
      if (statuses.length === 1) {
        conditions.push(eq(orders.status, statuses[0]));
      } else if (statuses.length > 1) {
        conditions.push(inArray(orders.status, statuses));
      }
    }

    if (query.channel) {
      type OrderChannel = typeof orders.$inferSelect["channel"];
      conditions.push(eq(orders.channel, query.channel as OrderChannel));
    }

    if (query.cashShiftId) {
      conditions.push(eq(orders.cashShiftId, query.cashShiftId));
    }

    if (query.q && query.q.trim()) {
      const raw = query.q.trim();
      const digits = raw.replace(/\D/g, "");
      const searchConds = [
        sql`${orders.customerLabel} ILIKE ${`%${raw}%`}`,
        sql`${orders.customerNameSnapshot} ILIKE ${`%${raw}%`}`,
        sql`${orders.comandaCode} ILIKE ${`%${raw}%`}`,
      ];
      if (digits.length > 0 && /^\d+$/.test(raw)) {
        const asInt = Number.parseInt(digits, 10);
        if (Number.isSafeInteger(asInt) && asInt > 0 && asInt <= 2_147_483_647) {
          searchConds.push(eq(orders.orderNumber, asInt));
        }
      }
      if (digits.length >= 3) {
        searchConds.push(
          sql`${orders.customerDocumentSnapshot} ILIKE ${`%${digits}%`}`
        );
      }
      conditions.push(or(...searchConds)!);
    }

    const rows = await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        channel: orders.channel,
        tableId: orders.tableId,
        tableCode: diningTables.code,
        tableLabel: diningTables.label,
        comandaCode: orders.comandaCode,
        guestCount: orders.guestCount,
        customerLabel: orders.customerLabel,
        customerId: orders.customerId,
        customerDocumentSnapshot: orders.customerDocumentSnapshot,
        customerNameSnapshot: orders.customerNameSnapshot,
        cashShiftId: orders.cashShiftId,
        status: orders.status,
        deliveryStatus: orders.deliveryStatus,
        subtotalCents: orders.subtotalCents,
        discountCents: orders.discountCents,
        serviceFeeBps: orders.serviceFeeBps,
        serviceFeeCents: orders.serviceFeeCents,
        deliveryFeeCents: orders.deliveryFeeCents,
        totalCents: orders.totalCents,
        paidCents: orders.paidCents,
        changeCents: orders.changeCents,
        eligibleLoyaltyCents: orders.eligibleLoyaltyCents,
        version: orders.version,
        openedAt: orders.openedAt,
        closedAt: orders.closedAt,
        canceledAt: orders.canceledAt,
        updatedAt: orders.updatedAt,
      })
      .from(orders)
      .leftJoin(
        diningTables,
        and(eq(orders.tableId, diningTables.id), eq(diningTables.tenantId, tenantId))
      )
      .where(and(...conditions))
      .orderBy(desc(orders.openedAt))
      .limit(limit);

    return rows;
  }

  async getOrderById(tenantId: string, orderId: string) {
    const [orderRow] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
      .limit(1);

    if (!orderRow) {
      throw new NotFoundError("Pedido não encontrado.");
    }

    const [items, payments, refunds, events, tableRow] = await Promise.all([
      db
        .select()
        .from(orderItems)
        .where(
          and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId))
        )
        .orderBy(asc(orderItems.createdAt)),
      db
        .select()
        .from(salePayments)
        .where(
          and(
            eq(salePayments.tenantId, tenantId),
            eq(salePayments.orderId, orderId)
          )
        )
        .orderBy(asc(salePayments.createdAt)),
      db
        .select()
        .from(saleRefunds)
        .where(
          and(
            eq(saleRefunds.tenantId, tenantId),
            eq(saleRefunds.orderId, orderId)
          )
        )
        .orderBy(asc(saleRefunds.createdAt)),
      db
        .select()
        .from(orderEvents)
        .where(
          and(
            eq(orderEvents.tenantId, tenantId),
            eq(orderEvents.orderId, orderId)
          )
        )
        .orderBy(asc(orderEvents.createdAt)),
      orderRow.tableId
        ? db
            .select({
              id: diningTables.id,
              code: diningTables.code,
              label: diningTables.label,
              status: diningTables.status,
              areaId: diningTables.areaId,
            })
            .from(diningTables)
            .where(
              and(
                eq(diningTables.id, orderRow.tableId),
                eq(diningTables.tenantId, tenantId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    const itemIds = items.map((i) => i.id);
    const modifiers =
      itemIds.length > 0
        ? await db
            .select()
            .from(orderItemModifiers)
            .where(
              and(
                eq(orderItemModifiers.tenantId, tenantId),
                inArray(orderItemModifiers.orderItemId, itemIds)
              )
            )
        : [];

    const modifiersByItem = new Map<string, typeof modifiers>();
    for (const mod of modifiers) {
      const list = modifiersByItem.get(mod.orderItemId) || [];
      list.push(mod);
      modifiersByItem.set(mod.orderItemId, list);
    }

    const [pointsTx, cbLot, cbRedemption] = await Promise.all([
      orderRow.loyaltyPointsTxId
        ? db
            .select({
              id: transactions.id,
              pointsEarned: transactions.pointsEarned,
              status: transactions.status,
            })
            .from(transactions)
            .where(
              and(
                eq(transactions.id, orderRow.loyaltyPointsTxId),
                eq(transactions.tenantId, tenantId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      orderRow.cashbackLotId
        ? db
            .select({
              id: cashbackLots.id,
              amountCents: cashbackLots.amountCents,
              status: cashbackLots.status,
            })
            .from(cashbackLots)
            .where(
              and(
                eq(cashbackLots.id, orderRow.cashbackLotId),
                eq(cashbackLots.tenantId, tenantId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      orderRow.cashbackRedemptionId
        ? db
            .select({
              id: cashbackRedemptions.id,
              redeemedCents: cashbackRedemptions.redeemedCents,
              status: cashbackRedemptions.status,
            })
            .from(cashbackRedemptions)
            .where(
              and(
                eq(cashbackRedemptions.id, orderRow.cashbackRedemptionId),
                eq(cashbackRedemptions.tenantId, tenantId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    return {
      ...orderRow,
      remainingDueCents: Math.max(0, orderRow.totalCents - orderRow.paidCents),
      table: tableRow[0] || null,
      items: items.map((item) => ({
        ...item,
        modifiers: modifiersByItem.get(item.id) || [],
      })),
      payments,
      refunds,
      events,
      loyalty: {
        customerId: orderRow.customerId,
        customerDocument: orderRow.customerDocumentSnapshot,
        customerName: orderRow.customerNameSnapshot,
        eligibleLoyaltyCents: orderRow.eligibleLoyaltyCents,
        pointsTxId: orderRow.loyaltyPointsTxId,
        pointsEarned: pointsTx[0]?.pointsEarned ?? 0,
        pointsStatus: pointsTx[0]?.status ?? null,
        cashbackLotId: orderRow.cashbackLotId,
        cashbackEarnedCents: cbLot[0]?.amountCents ?? 0,
        cashbackLotStatus: cbLot[0]?.status ?? null,
        cashbackRedemptionId: orderRow.cashbackRedemptionId,
        cashbackRedeemedCents: cbRedemption[0]?.redeemedCents ?? 0,
        cashbackRedemptionStatus: cbRedemption[0]?.status ?? null,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Criação e Mutação de Pedido / Itens
  // ---------------------------------------------------------------------------

  async createOrder(user: AuthenticatedUser, input: CreateOrderInput) {
    const tenantId = user.tenantId;
    const idempKey = input.idempotencyKey?.trim() || null;

    if (idempKey) {
      const [existing] = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(eq(orders.tenantId, tenantId), eq(orders.idempotencyKey, idempKey))
        )
        .limit(1);
      if (existing) {
        return {
          replayed: true,
          order: await this.getOrderById(tenantId, existing.id),
        };
      }
    }

    let result:
      | { replayed: true; orderId: string }
      | {
          replayed: false;
          createdOrder: typeof orders.$inferSelect;
          lockedTable: typeof diningTables.$inferSelect | null;
        };

    try {
      result = await db.transaction(async (tx) => {
        if (idempKey) {
          const [existingOrder] = await tx
            .select({ id: orders.id })
            .from(orders)
            .where(
              and(eq(orders.tenantId, tenantId), eq(orders.idempotencyKey, idempKey))
            )
            .limit(1);
          if (existingOrder) {
            return { replayed: true as const, orderId: existingOrder.id };
          }
        }

        if (input.terminalId) {
          const [terminal] = await tx
            .select({ id: posTerminals.id })
            .from(posTerminals)
            .where(
              and(
                eq(posTerminals.id, input.terminalId),
                eq(posTerminals.tenantId, tenantId),
                isNull(posTerminals.deletedAt)
              )
            )
            .limit(1);
          if (!terminal) {
            throw new NotFoundError("Terminal não encontrado neste estabelecimento.");
          }
        }

        if (input.cashShiftId) {
          const [shift] = await tx
            .select({ id: cashShifts.id })
            .from(cashShifts)
            .where(
              and(
                eq(cashShifts.id, input.cashShiftId),
                eq(cashShifts.tenantId, tenantId)
              )
            )
            .limit(1);
          if (!shift) {
            throw new NotFoundError("Turno de caixa não encontrado neste estabelecimento.");
          }
        }

        // Ordem canônica: dining_tables antes de orders
        let lockedTable: typeof diningTables.$inferSelect | null = null;
        if (input.tableId) {
          const [tbl] = await tx
            .select()
            .from(diningTables)
            .where(
              and(
                eq(diningTables.id, input.tableId),
                eq(diningTables.tenantId, tenantId),
                isNull(diningTables.deletedAt)
              )
            )
            .for("update");

          if (!tbl) {
            throw new NotFoundError("Mesa não encontrada neste estabelecimento.");
          }
          if (tbl.currentOrderId || (tbl.status !== "free" && tbl.status !== "reserved")) {
            throw new ConflictError(
              tbl.status === "blocked"
                ? `A mesa ${tbl.label || tbl.code} está bloqueada e não pode receber novos pedidos.`
                : `A mesa ${tbl.label || tbl.code} já possui um pedido aberto.`
            );
          }
          lockedTable = tbl;
        }

        const tenant = await tx.query.tenants.findFirst({
          where: eq(tenants.id, tenantId),
          columns: { defaultServiceFeeBps: true },
        });

        const defaultFeeBps =
          input.serviceFeeBps !== undefined
            ? input.serviceFeeBps
            : input.channel === "table" || input.channel === "comanda"
              ? (tenant?.defaultServiceFeeBps ?? 1000)
              : 0;

        const orderNumber = await nextDailyOrderNumberInTx(tx, tenantId);

        const deliveryFeeCents = Math.max(
          0,
          Math.round(input.deliveryFeeCents ?? 0)
        );

        const [createdOrder] = await tx
          .insert(orders)
          .values({
            tenantId,
            orderNumber,
            channel: input.channel,
            tableId: lockedTable?.id ?? null,
            comandaCode: input.comandaCode?.trim() || null,
            guestCount: input.guestCount ?? 1,
            customerLabel: input.customerLabel?.trim() || null,
            deliveryFeeCents,
            deliveryInfo: input.deliveryInfo ?? null,
            deliveryStatus: input.channel === "delivery" ? "preparing" : null,
            serviceFeeBps: defaultFeeBps,
            totalCents: deliveryFeeCents,
            terminalId: input.terminalId ?? null,
            cashShiftId: input.cashShiftId ?? null,
            notes: input.notes?.trim() || null,
            openedBy: user.tenantUserId,
            idempotencyKey: idempKey,
          })
          .returning();

        if (lockedTable) {
          await tx
            .update(diningTables)
            .set({
              status: "occupied",
              currentOrderId: createdOrder.id,
              version: sql`${diningTables.version} + 1`,
              updatedAt: new Date().toISOString(),
            })
            .where(
              and(
                eq(diningTables.id, lockedTable.id),
                eq(diningTables.tenantId, tenantId)
              )
            );
        }

        await tx.insert(orderEvents).values({
          tenantId,
          orderId: createdOrder.id,
          eventType: "ORDER_OPENED",
          actorId: user.tenantUserId,
          terminalId: input.terminalId ?? null,
          payload: {
            channel: createdOrder.channel,
            orderNumber: createdOrder.orderNumber,
            tableId: lockedTable?.id ?? null,
            comandaCode: createdOrder.comandaCode,
          },
        });

        return { replayed: false as const, createdOrder, lockedTable };
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        if (idempKey) {
          const [existingOrder] = await db
            .select({ id: orders.id })
            .from(orders)
            .where(
              and(eq(orders.tenantId, tenantId), eq(orders.idempotencyKey, idempKey))
            )
            .limit(1);
          if (existingOrder) {
            return {
              replayed: true,
              order: await this.getOrderById(tenantId, existingOrder.id),
            };
          }
        }
        throw new ConflictError(
          input.comandaCode
            ? `A comanda '${input.comandaCode}' já está aberta.`
            : "Conflito ao criar pedido (chave duplicada)."
        );
      }
      throw err;
    }

    if (result.replayed) {
      return {
        replayed: true,
        order: await this.getOrderById(tenantId, result.orderId),
      };
    }

    if (result.lockedTable) {
      void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
        tableId: result.lockedTable.id,
        status: "occupied",
        currentOrderId: result.createdOrder.id,
      });
    }

    return {
      replayed: false,
      order: await this.getOrderById(tenantId, result.createdOrder.id),
    };
  }

  async addItem(
    user: AuthenticatedUser,
    orderId: string,
    input: AddOrderItemInput
  ) {
    const tenantId = user.tenantId;
    const idempKey = input.idempotencyKey?.trim() || null;
    const quantityMillis = Math.round(input.quantityMillis ?? 1000);

    if (!Number.isInteger(quantityMillis) || quantityMillis <= 0) {
      throw new AppError("A quantidade deve ser um inteiro positivo (em milésimos).", 400);
    }

    if (idempKey) {
      const [existingItem] = await db
        .select({ id: orderItems.id, orderId: orderItems.orderId })
        .from(orderItems)
        .where(
          and(
            eq(orderItems.tenantId, tenantId),
            eq(orderItems.idempotencyKey, idempKey)
          )
        )
        .limit(1);
      if (existingItem) {
        if (existingItem.orderId !== orderId) {
          throw new ConflictError(
            "A chave Idempotency-Key já foi usada em outro pedido."
          );
        }
        return {
          replayed: true,
          itemId: existingItem.id,
          order: await this.getOrderById(tenantId, existingItem.orderId),
        };
      }
    }

    let added: { replayed: boolean; itemId: string };
    try {
      added = await db.transaction(async (tx) => {
        if (idempKey) {
          const [existingInTx] = await tx
            .select({ id: orderItems.id, orderId: orderItems.orderId })
            .from(orderItems)
            .where(
              and(
                eq(orderItems.tenantId, tenantId),
                eq(orderItems.idempotencyKey, idempKey)
              )
            )
            .limit(1);
          if (existingInTx) {
            if (existingInTx.orderId !== orderId) {
              throw new ConflictError(
                "A chave Idempotency-Key já foi usada em outro pedido."
              );
            }
            return { replayed: true, itemId: existingInTx.id };
          }
        }

        // Ordem canônica: 3. orders -> 4. catalog_products
        const [orderRow] = await tx
          .select()
          .from(orders)
          .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
          .for("update");

        if (!orderRow) {
          throw new NotFoundError("Pedido não encontrado.");
        }
        assertOrderMutable(orderRow.status);
        assertOrderNoLoyaltyApplied(orderRow);

        const [product] = await tx
          .select()
          .from(catalogProducts)
          .where(
            and(
              eq(catalogProducts.id, input.productId),
              eq(catalogProducts.tenantId, tenantId),
              isNull(catalogProducts.deletedAt)
            )
          )
          .for("update");

        if (!product) {
          throw new NotFoundError("Produto não encontrado no catálogo.");
        }
        if (!product.isActive) {
          throw new ConflictError(`O produto '${product.name}' está inativo.`);
        }
        if (!product.isAvailable) {
          throw new ConflictError(
            `O produto '${product.name}' está pausado/indisponível no momento.`
          );
        }

        let kdsStationId: string | null = null;
        if (product.categoryId) {
          const [cat] = await tx
            .select({ kdsStationId: catalogCategories.kdsStationId })
            .from(catalogCategories)
            .where(
              and(
                eq(catalogCategories.id, product.categoryId),
                eq(catalogCategories.tenantId, tenantId)
              )
            )
            .limit(1);
          kdsStationId = cat?.kdsStationId ?? null;
        }

        // Resolver modificadores e validar regras de grupo (snapshots imutáveis)
        const requestedMods = input.modifiers ?? [];
        const productGroups = await tx
          .select({
            id: catalogModifierGroups.id,
            name: catalogModifierGroups.name,
            minSelect: catalogModifierGroups.minSelect,
            maxSelect: catalogModifierGroups.maxSelect,
            allowRepeat: catalogModifierGroups.allowRepeat,
          })
          .from(catalogProductModifierGroups)
          .innerJoin(
            catalogModifierGroups,
            and(
              eq(catalogProductModifierGroups.modifierGroupId, catalogModifierGroups.id),
              eq(catalogModifierGroups.tenantId, tenantId),
              eq(catalogModifierGroups.isActive, true),
              isNull(catalogModifierGroups.deletedAt)
            )
          )
          .where(
            and(
              eq(catalogProductModifierGroups.tenantId, tenantId),
              eq(catalogProductModifierGroups.productId, product.id)
            )
          );

        if (productGroups.length === 0 && requestedMods.length > 0) {
          throw new AppError(
            "Este produto não aceita adicionais.",
            400,
            "MODIFIER_NOT_ALLOWED"
          );
        }

        const groupMap = new Map(productGroups.map((g) => [g.id, g]));
        const selectedQtyByGroup = new Map<string, number>();
        const seenOptionIds = new Set<string>();

        let modifiersTotalCents = 0;
        const modSnapshots: Array<{
          modifierOptionId: string;
          nameSnapshot: string;
          priceDeltaCents: number;
          quantity: number;
        }> = [];

        if (requestedMods.length > 0) {
          const optionIds = Array.from(
            new Set(requestedMods.map((m) => m.modifierOptionId))
          );
          const options = await tx
            .select()
            .from(catalogModifierOptions)
            .where(
              and(
                eq(catalogModifierOptions.tenantId, tenantId),
                inArray(catalogModifierOptions.id, optionIds),
                eq(catalogModifierOptions.isActive, true)
              )
            );
          const optMap = new Map(options.map((o) => [o.id, o]));

          for (const reqMod of requestedMods) {
            const opt = optMap.get(reqMod.modifierOptionId);
            if (!opt) {
              throw new NotFoundError("Opção de modificador não encontrada ou inativa.");
            }
            if (!opt.isAvailable) {
              throw new ConflictError(`Adicional '${opt.name}' indisponível no momento.`);
            }
            const group = groupMap.get(opt.groupId);
            if (!group) {
              throw new AppError(
                `O adicional '${opt.name}' não pertence a este produto.`,
                400,
                "MODIFIER_NOT_ALLOWED"
              );
            }
            const qty = Math.max(1, Math.round(reqMod.quantity ?? 1));
            if (!group.allowRepeat && (qty > 1 || seenOptionIds.has(opt.id))) {
              throw new AppError(
                `O grupo '${group.name}' não permite repetir o adicional '${opt.name}'.`,
                400,
                "MODIFIER_REPEAT_NOT_ALLOWED"
              );
            }
            seenOptionIds.add(opt.id);
            selectedQtyByGroup.set(
              group.id,
              (selectedQtyByGroup.get(group.id) ?? 0) + qty
            );

            modifiersTotalCents += opt.priceDeltaCents * qty;
            modSnapshots.push({
              modifierOptionId: opt.id,
              nameSnapshot: opt.name,
              priceDeltaCents: opt.priceDeltaCents,
              quantity: qty,
            });
          }
        }

        for (const group of productGroups) {
          const selectedCount = selectedQtyByGroup.get(group.id) ?? 0;
          if (group.minSelect > 0 && selectedCount < group.minSelect) {
            throw new AppError(
              `Selecione ao menos ${group.minSelect} opção(ões) no grupo '${group.name}'.`,
              400,
              "MODIFIER_MIN_SELECT"
            );
          }
          if (group.maxSelect > 0 && selectedCount > group.maxSelect) {
            throw new AppError(
              `Selecione no máximo ${group.maxSelect} opção(ões) no grupo '${group.name}'.`,
              400,
              "MODIFIER_MAX_SELECT"
            );
          }
        }

        const lineTotalCents = calculateLineTotalCents({
          unitPriceCents: product.priceCents,
          quantityMillis,
          modifiersTotalCents,
          discountCents: 0,
        });

        const [insertedItem] = await tx
          .insert(orderItems)
          .values({
            tenantId,
            orderId: orderRow.id,
            productId: product.id,
            kdsStationId,
            productNameSnapshot: product.name,
            skuSnapshot: product.sku,
            ncmSnapshot: product.ncm,
            cfopSnapshot: product.cfopDefault,
            csosnSnapshot: product.csosnCst,
            unitSnapshot: product.unit,
            unitPriceCents: product.priceCents,
            quantityMillis,
            modifiersTotalCents,
            discountCents: 0,
            lineTotalCents,
            loyaltyEligible: product.loyaltyEligible,
            isAlcoholic: product.isAlcoholic,
            notes: input.notes?.trim() || null,
            seatLabel: input.seatLabel?.trim() || null,
            kdsStatus: "pending",
            addedBy: user.tenantUserId,
            idempotencyKey: idempKey,
          })
          .returning();

        if (modSnapshots.length > 0) {
          await tx.insert(orderItemModifiers).values(
            modSnapshots.map((m) => ({
              tenantId,
              orderItemId: insertedItem.id,
              modifierOptionId: m.modifierOptionId,
              nameSnapshot: m.nameSnapshot,
              priceDeltaCents: m.priceDeltaCents,
              quantity: m.quantity,
            }))
          );
        }

        // Reserva/baixa atômica de estoque se produto controla inventário (bloqueia saldo negativo)
        if (product.trackInventory) {
          const [updatedProduct] = await tx
            .update(catalogProducts)
            .set({
              stockQuantityMillis: sql`${catalogProducts.stockQuantityMillis} - ${quantityMillis}`,
              version: sql`${catalogProducts.version} + 1`,
              updatedAt: new Date().toISOString(),
            })
            .where(
              and(
                eq(catalogProducts.id, product.id),
                eq(catalogProducts.tenantId, tenantId),
                gte(catalogProducts.stockQuantityMillis, quantityMillis)
              )
            )
            .returning({ stockQuantityMillis: catalogProducts.stockQuantityMillis });
          if (!updatedProduct) {
            throw new ConflictError(`Estoque insuficiente para '${product.name}'.`);
          }
          const balanceAfterMillis = Number(updatedProduct.stockQuantityMillis);

          await tx.insert(inventoryMovements).values({
            tenantId,
            productId: product.id,
            orderId: orderRow.id,
            deltaMillis: -quantityMillis,
            balanceAfterMillis,
            reason: "sale",
            operatorId: user.tenantUserId,
            idempotencyKey: idempKey ? `${idempKey}:inv` : null,
          });
        }

        await this.recalculateOrderTotalsInTx(tx, tenantId, orderRow);

        await tx.insert(orderEvents).values({
          tenantId,
          orderId: orderRow.id,
          eventType: "ITEM_ADDED",
          actorId: user.tenantUserId,
          terminalId: orderRow.terminalId,
          payload: {
            orderItemId: insertedItem.id,
            productId: product.id,
            productName: product.name,
            quantityMillis,
            lineTotalCents,
          },
        });

        return { replayed: false, itemId: insertedItem.id };
      });
    } catch (err) {
      if (idempKey && isPgUniqueViolation(err)) {
        const [existingItem] = await db
          .select({ id: orderItems.id, orderId: orderItems.orderId })
          .from(orderItems)
          .where(
            and(
              eq(orderItems.tenantId, tenantId),
              eq(orderItems.idempotencyKey, idempKey)
            )
          )
          .limit(1);
        if (existingItem) {
          if (existingItem.orderId !== orderId) {
            throw new ConflictError(
              "A chave Idempotency-Key já foi usada em outro pedido."
            );
          }
          return {
            replayed: true,
            itemId: existingItem.id,
            order: await this.getOrderById(tenantId, existingItem.orderId),
          };
        }
      }
      throw err;
    }

    return {
      replayed: added.replayed,
      itemId: added.itemId,
      order: await this.getOrderById(tenantId, orderId),
    };
  }

  async updateItem(
    user: AuthenticatedUser,
    orderId: string,
    itemId: string,
    input: UpdateOrderItemInput
  ) {
    const tenantId = user.tenantId;

    await db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!orderRow) {
        throw new NotFoundError("Pedido não encontrado.");
      }
      assertOrderMutable(orderRow.status);
      assertOrderNoLoyaltyApplied(orderRow);

      const [item] = await tx
        .select()
        .from(orderItems)
        .where(
          and(
            eq(orderItems.id, itemId),
            eq(orderItems.orderId, orderId),
            eq(orderItems.tenantId, tenantId)
          )
        )
        .limit(1);

      if (!item) {
        throw new NotFoundError("Item não encontrado neste pedido.");
      }
      if (item.kdsStatus !== "pending") {
        throw new ConflictError(
          "Apenas itens ainda não enviados à cozinha (status 'pending') podem ser editados.",
          // Note: ConflictError ignores code; kept readable
        );
      }

      const nextQty =
        input.quantityMillis !== undefined
          ? Math.round(input.quantityMillis)
          : item.quantityMillis;
      if (!Number.isInteger(nextQty) || nextQty <= 0) {
        throw new AppError("A quantidade deve ser um inteiro positivo.", 400);
      }

      const qtyDiff = nextQty - item.quantityMillis;
      if (qtyDiff !== 0 && item.productId) {
        const [product] = await tx
          .select()
          .from(catalogProducts)
          .where(
            and(
              eq(catalogProducts.id, item.productId),
              eq(catalogProducts.tenantId, tenantId)
            )
          )
          .for("update");

        if (qtyDiff > 0) {
          if (!product || product.deletedAt) {
            throw new NotFoundError("Produto não encontrado no catálogo.");
          }
          if (!product.isActive) {
            throw new ConflictError(`O produto '${product.name}' está inativo.`);
          }
          if (!product.isAvailable) {
            throw new ConflictError(
              `O produto '${product.name}' está pausado/indisponível no momento.`
            );
          }
        }

        if (product?.trackInventory) {
          const [updatedProduct] = await tx
            .update(catalogProducts)
            .set({
              stockQuantityMillis: sql`${catalogProducts.stockQuantityMillis} - ${qtyDiff}`,
              version: sql`${catalogProducts.version} + 1`,
              updatedAt: new Date().toISOString(),
            })
            .where(
              and(
                eq(catalogProducts.id, product.id),
                eq(catalogProducts.tenantId, tenantId),
                ...(qtyDiff > 0 ? [gte(catalogProducts.stockQuantityMillis, qtyDiff)] : [])
              )
            )
            .returning({ stockQuantityMillis: catalogProducts.stockQuantityMillis });
          if (!updatedProduct) {
            throw new ConflictError(`Estoque insuficiente para '${product.name}'.`);
          }
          const balanceAfterMillis = Number(updatedProduct.stockQuantityMillis);

          await tx.insert(inventoryMovements).values({
            tenantId,
            productId: product.id,
            orderId: orderRow.id,
            deltaMillis: -qtyDiff,
            balanceAfterMillis,
            reason: qtyDiff > 0 ? "sale" : "sale_reversal",
            operatorId: user.tenantUserId,
            notes: `Ajuste de quantidade no item ${item.id}`,
          });
        }
      }

      const nextLineTotal = calculateLineTotalCents({
        unitPriceCents: item.unitPriceCents,
        quantityMillis: nextQty,
        modifiersTotalCents: item.modifiersTotalCents,
        discountCents: item.discountCents,
      });

      await tx
        .update(orderItems)
        .set({
          quantityMillis: nextQty,
          lineTotalCents: nextLineTotal,
          notes:
            input.notes !== undefined ? input.notes?.trim() || null : item.notes,
          seatLabel:
            input.seatLabel !== undefined
              ? input.seatLabel?.trim() || null
              : item.seatLabel,
        })
        .where(
          and(eq(orderItems.id, item.id), eq(orderItems.tenantId, tenantId))
        );

      await this.recalculateWithDiscountGuardInTx(
        tx,
        tenantId,
        orderRow,
        user,
        false
      );

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: orderRow.id,
        eventType: "ITEM_UPDATED",
        actorId: user.tenantUserId,
        terminalId: orderRow.terminalId,
        payload: {
          orderItemId: item.id,
          oldQuantityMillis: item.quantityMillis,
          newQuantityMillis: nextQty,
          lineTotalCents: nextLineTotal,
        },
      });
    });

    return this.getOrderById(tenantId, orderId);
  }

  async removeItem(
    user: AuthenticatedUser,
    orderId: string,
    itemId: string,
    input: RemoveOrderItemInput,
    ipAddress?: string
  ) {
    const tenantId = user.tenantId;
    let postKitchenBroadcast: {
      ticketIds: string[];
      orderNumber: number;
      itemName: string;
      wasProduced: boolean;
    } | null = null;

    await db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!orderRow) {
        throw new NotFoundError("Pedido não encontrado.");
      }
      assertOrderMutable(orderRow.status);
      assertOrderNoLoyaltyApplied(orderRow);

      const [item] = await tx
        .select()
        .from(orderItems)
        .where(
          and(
            eq(orderItems.id, itemId),
            eq(orderItems.orderId, orderId),
            eq(orderItems.tenantId, tenantId)
          )
        )
        .limit(1);

      if (!item) {
        throw new NotFoundError("Item não encontrado neste pedido.");
      }
      if (item.kdsStatus === "canceled") {
        throw new ConflictError("Este item já foi cancelado.");
      }

      const isPostKitchen = item.kdsStatus !== "pending";
      let supervisorId: string | null = null;
      const cleanReason = input.reason?.trim() || "";
      const effectiveWasProduced = isPostKitchen
        ? Boolean(input.wasProduced) || Boolean(item.wasProduced)
        : false;

      if (isPostKitchen) {
        if (cleanReason.length < 5) {
          throw new AppError(
            "Cancelamento após envio à cozinha exige motivo com pelo menos 5 caracteres.",
            400,
            "REASON_REQUIRED"
          );
        }
        if (!input.supervisorPin) {
          throw new AppError(
            "Cancelamento após envio à cozinha exige PIN de supervisor.",
            403,
            "SUPERVISOR_PIN_REQUIRED"
          );
        }
        const supervisor = await verifySupervisorPin(
          tenantId,
          input.supervisorPin,
          SUPERVISOR_ROLES,
          tx
        );
        supervisorId = supervisor.id;
      }

      const nowIso = new Date().toISOString();

      // Ordem canônica: kds_tickets (ORDER BY id ASC) -> kds_ticket_items -> order_items -> catalog_products
      let lockedTicketIds: string[] = [];
      if (isPostKitchen) {
        const relatedTicketRows = await tx
          .select({ ticketId: kdsTicketItems.ticketId })
          .from(kdsTicketItems)
          .where(
            and(
              eq(kdsTicketItems.tenantId, tenantId),
              eq(kdsTicketItems.orderItemId, item.id)
            )
          );
        const candidateTicketIds = Array.from(
          new Set(relatedTicketRows.map((r) => r.ticketId))
        ).sort();
        if (candidateTicketIds.length > 0) {
          const lockedTickets = await tx
            .select({ id: kdsTickets.id })
            .from(kdsTickets)
            .where(
              and(
                eq(kdsTickets.tenantId, tenantId),
                inArray(kdsTickets.id, candidateTicketIds)
              )
            )
            .orderBy(asc(kdsTickets.id))
            .for("update");
          lockedTicketIds = lockedTickets.map((t) => t.id);
        }

        const updatedTicketItems = await tx
          .update(kdsTicketItems)
          .set({ status: "canceled" })
          .where(
            and(
              eq(kdsTicketItems.tenantId, tenantId),
              eq(kdsTicketItems.orderItemId, item.id)
            )
          )
          .returning({ ticketId: kdsTicketItems.ticketId });

        const affectedTicketIds =
          lockedTicketIds.length > 0
            ? lockedTicketIds
            : Array.from(new Set(updatedTicketItems.map((ti) => ti.ticketId))).sort();

        for (const tId of affectedTicketIds) {
          const remaining = await tx
            .select({ id: kdsTicketItems.id })
            .from(kdsTicketItems)
            .where(
              and(
                eq(kdsTicketItems.ticketId, tId),
                sql`${kdsTicketItems.status} <> 'canceled'`
              )
            )
            .limit(1);

          const ticketUpdate =
            remaining.length === 0
              ? {
                  status: "canceled" as const,
                  version: sql`${kdsTickets.version} + 1`,
                }
              : {
                  version: sql`${kdsTickets.version} + 1`,
                };
          await tx
            .update(kdsTickets)
            .set(ticketUpdate)
            .where(and(eq(kdsTickets.id, tId), eq(kdsTickets.tenantId, tenantId)));
        }

        postKitchenBroadcast = {
          ticketIds: affectedTicketIds,
          orderNumber: orderRow.orderNumber,
          itemName: item.productNameSnapshot,
          wasProduced: effectiveWasProduced,
        };
      }

      await tx
        .update(orderItems)
        .set({
          kdsStatus: "canceled",
          wasProduced: effectiveWasProduced,
          canceledBy: supervisorId ?? user.tenantUserId,
          cancelReason: cleanReason || "Removido antes do envio à cozinha",
          canceledAt: nowIso,
        })
        .where(and(eq(orderItems.id, item.id), eq(orderItems.tenantId, tenantId)));

      // Restaura estoque somente se o item NÃO foi produzido
      if (!effectiveWasProduced && item.productId) {
        const [product] = await tx
          .select()
          .from(catalogProducts)
          .where(
            and(
              eq(catalogProducts.id, item.productId),
              eq(catalogProducts.tenantId, tenantId)
            )
          )
          .for("update");

        if (product?.trackInventory) {
          const balanceAfterMillis =
            Number(product.stockQuantityMillis) + item.quantityMillis;
          await tx
            .update(catalogProducts)
            .set({
              stockQuantityMillis: balanceAfterMillis,
              version: sql`${catalogProducts.version} + 1`,
              updatedAt: nowIso,
            })
            .where(
              and(
                eq(catalogProducts.id, product.id),
                eq(catalogProducts.tenantId, tenantId)
              )
            );

          await tx.insert(inventoryMovements).values({
            tenantId,
            productId: product.id,
            orderId: orderRow.id,
            deltaMillis: item.quantityMillis,
            balanceAfterMillis,
            reason: "sale_reversal",
            operatorId: supervisorId ?? user.tenantUserId,
            notes: `Cancelamento do item ${item.id}: ${cleanReason || "pré-envio"}`,
          });
        }
      }

      await this.recalculateWithDiscountGuardInTx(
        tx,
        tenantId,
        orderRow,
        user,
        Boolean(supervisorId)
      );

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: orderRow.id,
        eventType: "ITEM_CANCELED",
        actorId: user.tenantUserId,
        supervisorId,
        terminalId: orderRow.terminalId,
        payload: {
          orderItemId: item.id,
          productName: item.productNameSnapshot,
          lineTotalCents: item.lineTotalCents,
          isPostKitchen,
          wasProduced: effectiveWasProduced,
          reason: cleanReason || null,
        },
      });

      if (isPostKitchen) {
        await logAuditEvent({
          tenantId,
          operatorId: supervisorId ?? user.authUserId,
          action: "PDV_CANCEL_ITEM",
          entityType: "ORDER_ITEM",
          entityId: item.id,
          metadata: {
            orderId: orderRow.id,
            orderNumber: orderRow.orderNumber,
            productName: item.productNameSnapshot,
            lineTotalCents: item.lineTotalCents,
            wasProduced: effectiveWasProduced,
            reason: cleanReason,
            requestedBy: user.tenantUserId,
            approvedBy: supervisorId,
          },
          ipAddress,
          tx,
        });
      }
    });

    if (postKitchenBroadcast) {
      const b = postKitchenBroadcast as {
        ticketIds: string[];
        orderNumber: number;
        itemName: string;
        wasProduced: boolean;
      };
      void pdvBroadcaster.notifyKds(tenantId, "ticket.item_canceled", {
        orderId,
        orderNumber: b.orderNumber,
        itemId,
        itemName: b.itemName,
        ticketIds: b.ticketIds,
        wasProduced: b.wasProduced,
      });
    }

    return this.getOrderById(tenantId, orderId);
  }

  async fireOrderToKds(user: AuthenticatedUser, orderId: string) {
    const tenantId = user.tenantId;

    const fireResult = await db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!orderRow) {
        throw new NotFoundError("Pedido não encontrado.");
      }
      assertOrderMutable(orderRow.status);

      return this.firePendingItemsInTx(tx, {
        tenantId,
        order: orderRow,
        actorId: user.tenantUserId,
        terminalId: orderRow.terminalId,
      });
    });

    if (fireResult.createdTickets.length > 0) {
      void pdvBroadcaster.notifyKds(tenantId, "ticket.fired", {
        orderId,
        tickets: fireResult.createdTickets,
      });
    }

    return {
      firedCount: fireResult.firedCount,
      tickets: fireResult.createdTickets,
      order: await this.getOrderById(tenantId, orderId),
    };
  }

  async updateDiscount(
    user: AuthenticatedUser,
    orderId: string,
    input: UpdateDiscountInput,
    ipAddress?: string
  ) {
    const tenantId = user.tenantId;
    const discountCents = Math.round(input.discountCents);

    if (!Number.isInteger(discountCents) || discountCents < 0) {
      throw new AppError("O desconto deve ser um valor inteiro em centavos não negativo.", 400);
    }

    await db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!orderRow) {
        throw new NotFoundError("Pedido não encontrado.");
      }
      assertOrderMutable(orderRow.status);
      assertOrderNoLoyaltyApplied(orderRow);

      if (
        input.expectedVersion !== undefined &&
        orderRow.version !== input.expectedVersion
      ) {
        throw new ConflictError(
          "O pedido foi atualizado por outro terminal. Recarregue antes de aplicar o desconto."
        );
      }

      if (discountCents > orderRow.subtotalCents) {
        throw new AppError(
          "O desconto não pode ser maior que o subtotal do pedido.",
          400
        );
      }

      const appliedBps =
        orderRow.subtotalCents > 0
          ? Math.round((discountCents * 10000) / orderRow.subtotalCents)
          : 0;
      const maxAllowedBps = user.maxDiscountBps ?? 0;

      let approvedBy: string | null = orderRow.discountApprovedBy;
      let supervisorOverride = false;

      if (discountCents > 0 && appliedBps > maxAllowedBps) {
        if (!input.supervisorPin) {
          throw new AppError(
            `Este desconto (${(appliedBps / 100).toFixed(2)}%) excede seu limite permitido (${(maxAllowedBps / 100).toFixed(2)}%). Informe o PIN de supervisor.`,
            403,
            "SUPERVISOR_PIN_REQUIRED"
          );
        }
        const supervisor = await verifySupervisorPin(
          tenantId,
          input.supervisorPin,
          SUPERVISOR_ROLES,
          tx
        );
        approvedBy = supervisor.id;
        supervisorOverride = true;
      }

      await tx
        .update(orders)
        .set({
          discountReason: input.reason?.trim() || null,
          discountApprovedBy: discountCents > 0 ? approvedBy : null,
        })
        .where(and(eq(orders.id, orderRow.id), eq(orders.tenantId, tenantId)));

      await this.recalculateOrderTotalsInTx(tx, tenantId, orderRow, {
        discountCents,
      });

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: orderRow.id,
        eventType: "DISCOUNT_APPLIED",
        actorId: user.tenantUserId,
        supervisorId: supervisorOverride ? approvedBy : null,
        terminalId: orderRow.terminalId,
        payload: {
          discountCents,
          appliedBps,
          reason: input.reason?.trim() || null,
          supervisorOverride,
        },
      });

      if (supervisorOverride) {
        await logAuditEvent({
          tenantId,
          operatorId: approvedBy ?? user.authUserId,
          action: "PDV_DISCOUNT_OVERRIDE",
          entityType: "ORDER",
          entityId: orderRow.id,
          metadata: {
            orderNumber: orderRow.orderNumber,
            subtotalCents: orderRow.subtotalCents,
            discountCents,
            appliedBps,
            reason: input.reason?.trim() || null,
            requestedBy: user.tenantUserId,
            approvedBy,
          },
          ipAddress,
          tx,
        });
      }
    });

    return this.getOrderById(tenantId, orderId);
  }

  async updateServiceFee(
    user: AuthenticatedUser,
    orderId: string,
    input: UpdateServiceFeeInput
  ) {
    const tenantId = user.tenantId;

    await db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!orderRow) {
        throw new NotFoundError("Pedido não encontrado.");
      }
      assertOrderMutable(orderRow.status);
      assertOrderNoLoyaltyApplied(orderRow);

      let nextBps = 0;
      if (input.enabled) {
        if (input.serviceFeeBps !== undefined) {
          nextBps = Math.max(0, Math.min(3000, Math.round(input.serviceFeeBps)));
        } else {
          const tenant = await tx.query.tenants.findFirst({
            where: eq(tenants.id, tenantId),
            columns: { defaultServiceFeeBps: true },
          });
          nextBps = tenant?.defaultServiceFeeBps ?? 1000;
        }
      }

      const updated = await this.recalculateOrderTotalsInTx(tx, tenantId, orderRow, {
        serviceFeeBps: nextBps,
      });

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: orderRow.id,
        eventType: "SERVICE_FEE_UPDATED",
        actorId: user.tenantUserId,
        terminalId: orderRow.terminalId,
        payload: {
          enabled: input.enabled,
          serviceFeeBps: nextBps,
          serviceFeeCents: updated.serviceFeeCents,
        },
      });
    });

    return this.getOrderById(tenantId, orderId);
  }

  async updateDeliveryStatus(
    user: AuthenticatedUser,
    orderId: string,
    input: UpdateDeliveryStatusInput
  ) {
    const tenantId = user.tenantId;

    await db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .for("update");

      if (!orderRow) {
        throw new NotFoundError("Pedido não encontrado.");
      }

      const nextDeliveryInfo = {
        ...(orderRow.deliveryInfo || {}),
        ...(input.driverName?.trim()
          ? { driverName: input.driverName.trim() }
          : {}),
        lastStatusUpdatedAt: new Date().toISOString(),
      };

      await tx
        .update(orders)
        .set({
          deliveryStatus: input.deliveryStatus,
          deliveryInfo: nextDeliveryInfo,
          version: sql`${orders.version} + 1`,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(orders.id, orderRow.id), eq(orders.tenantId, tenantId)));

      await tx.insert(orderEvents).values({
        tenantId,
        orderId: orderRow.id,
        eventType: "DELIVERY_STATUS_UPDATED",
        actorId: user.tenantUserId,
        terminalId: orderRow.terminalId,
        payload: {
          deliveryStatus: input.deliveryStatus,
          driverName: input.driverName?.trim() || null,
        },
      });
    });

    return this.getOrderById(tenantId, orderId);
  }

  // ---------------------------------------------------------------------------
  // Checkout ACID Multi-Tender + Cashback/Pontos
  // ---------------------------------------------------------------------------

  async checkout(
    user: AuthenticatedUser,
    orderId: string,
    input: CheckoutOrderInput,
    idempotencyKeyHeader?: string | null,
    ipAddress?: string
  ): Promise<{ statusCode: number; replayed: boolean; body: Record<string, unknown> }> {
    const tenantId = user.tenantId;
    const requestHash = sha256Hex({ orderId, input });
    const idempKey = idempotencyKeyHeader?.trim() || null;

    let normalizedCustomerDocument: string | null = null;
    if (input.customerDocument && input.customerDocument.trim().length > 0) {
      const cpfValidation = validateAndCleanCPF(input.customerDocument);
      if (!cpfValidation.isValid) {
        throw new AppError(
          cpfValidation.error || "CPF inválido.",
          400,
          "INVALID_CPF"
        );
      }
      normalizedCustomerDocument = cpfValidation.cleaned;
    }

    if (idempKey) {
      const [existing] = await db
        .select()
        .from(idempotencyRecords)
        .where(
          and(
            eq(idempotencyRecords.tenantId, tenantId),
            eq(idempotencyRecords.key, idempKey),
            gt(idempotencyRecords.expiresAt, new Date().toISOString())
          )
        )
        .limit(1);

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            "A chave Idempotency-Key já foi usada com parâmetros diferentes.",
            422,
            "IDEMPOTENCY_KEY_REUSE_MISMATCH"
          );
        }
        return {
          statusCode: existing.responseStatus,
          replayed: true,
          body: existing.responseBody,
        };
      }
    }

    // Pré-leitura sem lock apenas para descobrir tableId e respeitar ordem canônica de locks
    const [orderMeta] = await db
      .select({
        id: orders.id,
        tableId: orders.tableId,
      })
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
      .limit(1);

    if (!orderMeta) {
      throw new NotFoundError("Pedido não encontrado.");
    }

    let tableHint: string | null = orderMeta.tableId;
    const maxRetries = 2;

    let postCommit:
      | {
          replayed: true;
          statusCode: number;
          body: Record<string, unknown>;
        }
      | {
          replayed: false;
          tableFreedId: string | null;
          firedTickets: Array<{
            id: string;
            stationId: string;
            orderNumber: number;
            itemCount: number;
          }>;
          shiftUpdated: { terminalId: string; shiftId: string; updatedAt: string } | null;
          deferredNotifications: PdvDeferredNotification[];
          responseBody: Record<string, unknown>;
        }
      | undefined;

    try {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          postCommit = await db.transaction(async (tx) => {
            // 1. LOCK cash_shifts FOR UPDATE
            const [shift] = await tx
              .select()
              .from(cashShifts)
              .where(
                and(
                  eq(cashShifts.id, input.cashShiftId),
                  eq(cashShifts.tenantId, tenantId)
                )
              )
              .for("update");

            if (!shift) {
              throw new NotFoundError("Turno de caixa não encontrado.");
            }
            if (shift.status !== "open") {
              throw new ConflictError(
                "O turno de caixa selecionado não está aberto. Abra um turno antes de finalizar a venda."
              );
            }

            // 2. LOCK dining_tables FOR UPDATE (se houver mesa)
            let lockedTable: typeof diningTables.$inferSelect | null = null;
            if (tableHint) {
              const [tbl] = await tx
                .select()
                .from(diningTables)
                .where(
                  and(
                    eq(diningTables.id, tableHint),
                    eq(diningTables.tenantId, tenantId)
                  )
                )
                .for("update");
              lockedTable = tbl ?? null;
            }

            // 3. LOCK orders FOR UPDATE
            const [lockedOrder] = await tx
              .select()
              .from(orders)
              .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
              .for("update");

            if (!lockedOrder) {
              throw new NotFoundError("Pedido não encontrado.");
            }

            // Se a mesa vinculada mudou entre a pré-leitura e o lock, refaz o ciclo na ordem canônica
            if (
              lockedOrder.tableId !== (lockedTable?.id ?? null) &&
              !(lockedOrder.tableId === tableHint && lockedTable === null)
            ) {
              throw new RetryTableLockError(lockedOrder.tableId);
            }

            const nowIso = new Date().toISOString();

            // Checagem de idempotência dentro da transação (antes de checar status 'paid')
            if (idempKey) {
              await tx
                .delete(idempotencyRecords)
                .where(
                  and(
                    eq(idempotencyRecords.tenantId, tenantId),
                    eq(idempotencyRecords.key, idempKey),
                    lte(idempotencyRecords.expiresAt, nowIso)
                  )
                );

              const [activeIdemp] = await tx
                .select()
                .from(idempotencyRecords)
                .where(
                  and(
                    eq(idempotencyRecords.tenantId, tenantId),
                    eq(idempotencyRecords.key, idempKey),
                    gt(idempotencyRecords.expiresAt, nowIso)
                  )
                )
                .limit(1);

              if (activeIdemp) {
                if (activeIdemp.requestHash !== requestHash) {
                  throw new AppError(
                    "A chave Idempotency-Key já foi usada com parâmetros diferentes.",
                    422,
                    "IDEMPOTENCY_KEY_REUSE_MISMATCH"
                  );
                }
                return {
                  replayed: true as const,
                  statusCode: activeIdemp.responseStatus,
                  body: activeIdemp.responseBody,
                };
              }
            }

            if (lockedOrder.status !== "open" && lockedOrder.status !== "partially_paid") {
              throw new ConflictError(
                `O pedido #${lockedOrder.orderNumber} já está com status '${lockedOrder.status}'.`
              );
            }

            // Re-valida itens ativos e totais
            const activeItems = await tx
              .select({
                lineTotalCents: orderItems.lineTotalCents,
                loyaltyEligible: orderItems.loyaltyEligible,
              })
              .from(orderItems)
              .where(
                and(
                  eq(orderItems.tenantId, tenantId),
                  eq(orderItems.orderId, lockedOrder.id),
                  sql`${orderItems.kdsStatus} <> 'canceled'`
                )
              );

            if (activeItems.length === 0) {
              throw new AppError("Não é possível fechar um pedido sem itens ativos.", 400);
            }

            const totals = calculateOrderTotals({
              items: activeItems,
              orderDiscountCents: lockedOrder.discountCents,
              serviceFeeBps: lockedOrder.serviceFeeBps,
              deliveryFeeCents: lockedOrder.deliveryFeeCents,
            });

            if (totals.totalCents < lockedOrder.paidCents) {
              throw new ConflictError("Total do pedido inferior ao valor já pago.");
            }

            const remainingDueCents = Math.max(0, totals.totalCents - lockedOrder.paidCents);
            const cashbackRedeemCents = Math.max(
              0,
              Math.round(input.cashbackRedeemCents ?? 0)
            );
            const paymentsSumCents = input.payments.reduce(
              (sum, p) => sum + Math.round(p.amountCents),
              0
            );
            const totalAppliedCents = paymentsSumCents + cashbackRedeemCents;

            if (totalAppliedCents <= 0 && remainingDueCents > 0) {
              throw new AppError("Informe ao menos uma forma de pagamento.", 400);
            }
            if (totalAppliedCents > remainingDueCents) {
              throw new AppError(
                `O valor pago (${totalAppliedCents}¢) excede o saldo devedor (${remainingDueCents}¢).`,
                400,
                "OVERPAYMENT_NOT_ALLOWED"
              );
            }

            const allowPartial = Boolean(input.allowPartial);
            if (!allowPartial && totalAppliedCents < remainingDueCents) {
              throw new AppError(
                `Valor insuficiente para quitar o pedido. Saldo restante: ${remainingDueCents}¢, informado: ${totalAppliedCents}¢.`,
                400,
                "UNDERPAYMENT_NOT_ALLOWED"
              );
            }

            const isFullPayment = totalAppliedCents === remainingDueCents;

            if (cashbackRedeemCents > 0 && !isFullPayment) {
              throw new AppError(
                "Resgate de cashback exige quitação integral do pedido.",
                400,
                "CASHBACK_REQUIRES_FULL_PAYMENT"
              );
            }
            if (cashbackRedeemCents > 0 && lockedOrder.cashbackRedemptionId) {
              throw new ConflictError(
                "Este pedido já possui um resgate de cashback aplicado."
              );
            }

            // 4. catalog_products já foi baixado na adição dos itens; lock apenas se houvesse reserva aqui.
            // 5. LOCK customers (inside pdvLoyaltyBridge.applyAtCheckoutInTx)
            const shouldInvokeBridge =
              !lockedOrder.cashbackLotId &&
              !lockedOrder.loyaltyPointsTxId &&
              !lockedOrder.cashbackRedemptionId &&
              isFullPayment;

            const loyaltyRes = shouldInvokeBridge
              ? await pdvLoyaltyBridge.applyAtCheckoutInTx(tx, {
                  tenantId,
                  orderId: lockedOrder.id,
                  document:
                    normalizedCustomerDocument ??
                    lockedOrder.customerDocumentSnapshot ??
                    null,
                  customerName:
                    input.customerName ?? lockedOrder.customerNameSnapshot ?? null,
                  lgpdConsent: input.lgpdConsent,
                  eligibleLoyaltyCents: totals.eligibleLoyaltyCents,
                  cashbackRedeemCents,
                  hybridEarnChoice: input.hybridEarnChoice,
                  pinCode: input.customerPinCode ?? null,
                  operatorId: user.tenantUserId,
                  authUserId: user.authUserId,
                  ipAddress,
                })
              : {
                  customerId: lockedOrder.customerId,
                  customerDocument:
                    normalizedCustomerDocument ??
                    lockedOrder.customerDocumentSnapshot,
                  customerName:
                    input.customerName?.trim() || lockedOrder.customerNameSnapshot,
                  cashbackLotId: lockedOrder.cashbackLotId,
                  cashbackRedemptionId: lockedOrder.cashbackRedemptionId,
                  loyaltyPointsTxId: lockedOrder.loyaltyPointsTxId,
                  pointsEarned: 0,
                  cashbackEarnedCents: 0,
                  cashbackRedeemedCents: 0,
                  deferredNotifications: [] as PdvDeferredNotification[],
                };

            let totalChangeCents = 0;
            let runningExpectedCashCents = shift.expectedCashCents;
            let cashMovementOccurred = false;
            const createdPayments: Array<typeof salePayments.$inferSelect> = [];

            // Inserir pagamentos monetários
            for (let idx = 0; idx < input.payments.length; idx++) {
              const p = input.payments[idx];
              const amountCents = Math.round(p.amountCents);
              if (!Number.isInteger(amountCents) || amountCents <= 0) {
                throw new AppError("Valor de pagamento inválido.", 400);
              }

              let tenderedCents = amountCents;
              let changeCents = 0;

              if (p.method === "cash") {
                tenderedCents =
                  p.tenderedCents !== undefined
                    ? Math.round(p.tenderedCents)
                    : amountCents;
                changeCents = calculateChangeCents(amountCents, tenderedCents);
                totalChangeCents += changeCents;
              }

              const payIdemp = idempKey ? `${idempKey}:p:${idx}` : null;
              const [paymentRow] = await tx
                .insert(salePayments)
                .values({
                  tenantId,
                  orderId: lockedOrder.id,
                  cashShiftId: shift.id,
                  method: p.method,
                  status: "captured",
                  amountCents,
                  tenderedCents,
                  changeCents,
                  fiscalTreatment: "payment",
                  cardBrand: p.cardBrand?.trim() || null,
                  installments: p.installments ?? 1,
                  nsu: p.nsu?.trim() || null,
                  authCode: p.authCode?.trim() || null,
                  acquirer: p.acquirer?.trim() || null,
                  providerRef: p.providerRef?.trim() || null,
                  operatorId: user.tenantUserId,
                  idempotencyKey: payIdemp,
                  paidAt: nowIso,
                })
                .returning();

              createdPayments.push(paymentRow);

              // Somente dinheiro físico gera cash_movement na gaveta
              if (p.method === "cash") {
                runningExpectedCashCents += amountCents;
                cashMovementOccurred = true;
                await tx.insert(cashMovements).values({
                  tenantId,
                  cashShiftId: shift.id,
                  orderId: lockedOrder.id,
                  paymentId: paymentRow.id,
                  type: "sale_cash_in",
                  amountCents,
                  balanceAfterCents: runningExpectedCashCents,
                  reason: `Venda pedido #${lockedOrder.orderNumber}`,
                  operatorId: user.tenantUserId,
                  idempotencyKey: idempKey ? `${idempKey}:cm:${idx}` : null,
                });
              }
            }

            // Inserir linha de cashback como desconto (fiscalTreatment = 'discount')
            if (cashbackRedeemCents > 0) {
              if (loyaltyRes.cashbackRedeemedCents !== cashbackRedeemCents) {
                throw new AppError(
                  "Falha ao debitar o valor solicitado de cashback.",
                  400,
                  "CASHBACK_DEBIT_MISMATCH"
                );
              }
              const [cbPaymentRow] = await tx
                .insert(salePayments)
                .values({
                  tenantId,
                  orderId: lockedOrder.id,
                  cashShiftId: shift.id,
                  method: "cashback",
                  status: "captured",
                  amountCents: loyaltyRes.cashbackRedeemedCents,
                  tenderedCents: loyaltyRes.cashbackRedeemedCents,
                  changeCents: 0,
                  fiscalTreatment: "discount",
                  cashbackRedemptionId: loyaltyRes.cashbackRedemptionId,
                  operatorId: user.tenantUserId,
                  idempotencyKey: idempKey ? `${idempKey}:cb` : null,
                  paidAt: nowIso,
                })
                .returning();
              createdPayments.push(cbPaymentRow);
            }

            if (cashMovementOccurred) {
              await tx
                .update(cashShifts)
                .set({
                  expectedCashCents: runningExpectedCashCents,
                  version: sql`${cashShifts.version} + 1`,
                })
                .where(
                  and(eq(cashShifts.id, shift.id), eq(cashShifts.tenantId, tenantId))
                );
            }

            // Disparo automático para KDS (default true para counter/takeout/delivery)
            const shouldFirePending =
              input.firePendingToKds !== undefined
                ? input.firePendingToKds
                : lockedOrder.channel === "counter" ||
                  lockedOrder.channel === "takeout" ||
                  lockedOrder.channel === "delivery";

            let firedTickets: Array<{
              id: string;
              stationId: string;
              orderNumber: number;
              itemCount: number;
            }> = [];
            if (shouldFirePending) {
              const fireRes = await this.firePendingItemsInTx(tx, {
                tenantId,
                order: lockedOrder,
                actorId: user.tenantUserId,
                terminalId: shift.terminalId,
                tableLabelSnapshot: lockedTable
                  ? lockedTable.label || `Mesa ${lockedTable.code}`
                  : null,
              });
              firedTickets = fireRes.createdTickets;
            }

            const nextPaidCents = lockedOrder.paidCents + totalAppliedCents;
            const nextChangeCents = lockedOrder.changeCents + totalChangeCents;
            const nextStatus = isFullPayment ? "paid" : "partially_paid";

            const [updatedOrder] = await tx
              .update(orders)
              .set({
                subtotalCents: totals.subtotalCents,
                discountCents: totals.discountCents,
                serviceFeeCents: totals.serviceFeeCents,
                deliveryFeeCents: totals.deliveryFeeCents,
                totalCents: totals.totalCents,
                eligibleLoyaltyCents: totals.eligibleLoyaltyCents,
                paidCents: nextPaidCents,
                changeCents: nextChangeCents,
                cashShiftId: shift.id,
                terminalId: shift.terminalId,
                customerId: loyaltyRes.customerId ?? lockedOrder.customerId,
                customerDocumentSnapshot:
                  loyaltyRes.customerDocument ?? lockedOrder.customerDocumentSnapshot,
                customerNameSnapshot:
                  loyaltyRes.customerName ?? lockedOrder.customerNameSnapshot,
                loyaltyPointsTxId:
                  loyaltyRes.loyaltyPointsTxId ?? lockedOrder.loyaltyPointsTxId,
                cashbackLotId: loyaltyRes.cashbackLotId ?? lockedOrder.cashbackLotId,
                cashbackRedemptionId:
                  loyaltyRes.cashbackRedemptionId ?? lockedOrder.cashbackRedemptionId,
                status: nextStatus,
                closedAt: isFullPayment ? nowIso : lockedOrder.closedAt,
                closedBy: isFullPayment ? user.tenantUserId : lockedOrder.closedBy,
                version: sql`${orders.version} + 1`,
                updatedAt: nowIso,
              })
              .where(
                and(eq(orders.id, lockedOrder.id), eq(orders.tenantId, tenantId))
              )
              .returning();

            // Libera mesa quando pedido é quitado integralmente
            let tableFreedId: string | null = null;
            if (isFullPayment && lockedTable && lockedTable.currentOrderId === lockedOrder.id) {
              await tx
                .update(diningTables)
                .set({
                  status: "free",
                  currentOrderId: null,
                  version: sql`${diningTables.version} + 1`,
                  updatedAt: nowIso,
                })
                .where(
                  and(
                    eq(diningTables.id, lockedTable.id),
                    eq(diningTables.tenantId, tenantId)
                  )
                );
              tableFreedId = lockedTable.id;
            }

            await tx.insert(orderEvents).values({
              tenantId,
              orderId: lockedOrder.id,
              eventType: isFullPayment ? "ORDER_PAID" : "PARTIAL_PAYMENT",
              actorId: user.tenantUserId,
              terminalId: shift.terminalId,
              payload: {
                totalCents: totals.totalCents,
                appliedCents: totalAppliedCents,
                paidCents: nextPaidCents,
                changeCents: totalChangeCents,
                cashbackRedeemCents,
                cashbackEarnedCents: loyaltyRes.cashbackEarnedCents,
                pointsEarned: loyaltyRes.pointsEarned,
                paymentsCount: createdPayments.length,
              },
            });

            await logAuditEvent({
              tenantId,
              operatorId: user.authUserId,
              action: "PDV_CHECKOUT",
              entityType: "ORDER",
              entityId: lockedOrder.id,
              metadata: {
                orderNumber: lockedOrder.orderNumber,
                cashShiftId: shift.id,
                status: nextStatus,
                totalCents: totals.totalCents,
                appliedCents: totalAppliedCents,
                cashbackRedeemCents,
                cashbackEarnedCents: loyaltyRes.cashbackEarnedCents,
                pointsEarned: loyaltyRes.pointsEarned,
                customerId: loyaltyRes.customerId,
              },
              ipAddress,
              tx,
            });

            const responsePayload: Record<string, unknown> = {
              order: updatedOrder,
              payments: createdPayments,
              changeCents: totalChangeCents,
              remainingDueCents: Math.max(0, totals.totalCents - nextPaidCents),
              loyalty: {
                customerId: loyaltyRes.customerId,
                customerDocument: loyaltyRes.customerDocument,
                customerName: loyaltyRes.customerName,
                pointsEarned: loyaltyRes.pointsEarned,
                loyaltyPointsTxId: loyaltyRes.loyaltyPointsTxId,
                cashbackEarnedCents: loyaltyRes.cashbackEarnedCents,
                cashbackLotId: loyaltyRes.cashbackLotId,
                cashbackRedeemedCents: loyaltyRes.cashbackRedeemedCents,
                cashbackRedemptionId: loyaltyRes.cashbackRedemptionId,
              },
              firedTickets,
            };

            if (idempKey) {
              const expiresAt = new Date(
                Date.now() + 24 * 60 * 60 * 1000
              ).toISOString();
              await tx.insert(idempotencyRecords).values({
                tenantId,
                key: idempKey,
                requestHash,
                responseStatus: 200,
                responseBody: responsePayload,
                expiresAt,
              });
            }

            return {
              replayed: false as const,
              tableFreedId,
              firedTickets,
              shiftUpdated: cashMovementOccurred
                ? {
                    terminalId: shift.terminalId,
                    shiftId: shift.id,
                    updatedAt: nowIso,
                  }
                : null,
              deferredNotifications: loyaltyRes.deferredNotifications,
              responseBody: responsePayload,
            };
          });
          break;
        } catch (err) {
          if (err instanceof RetryTableLockError) {
            if (attempt >= maxRetries) {
              throw new ConflictError(
                "A mesa vinculada ao pedido foi alterada simultaneamente. Tente novamente."
              );
            }
            tableHint = err.nextTableId;
            continue;
          }
          throw err;
        }
      }
    } catch (err) {
      // Corrida simultânea com a mesma Idempotency-Key
      if (idempKey && isPgUniqueViolation(err)) {
        const [existing] = await db
          .select()
          .from(idempotencyRecords)
          .where(
            and(
              eq(idempotencyRecords.tenantId, tenantId),
              eq(idempotencyRecords.key, idempKey)
            )
          )
          .limit(1);
        if (existing && new Date(existing.expiresAt).getTime() > Date.now()) {
          if (existing.requestHash !== requestHash) {
            throw new AppError(
              "A chave Idempotency-Key já foi usada com parâmetros diferentes.",
              422,
              "IDEMPOTENCY_KEY_REUSE_MISMATCH"
            );
          }
          return {
            statusCode: existing.responseStatus,
            replayed: true,
            body: existing.responseBody,
          };
        }
      }
      throw err;
    }

    if (!postCommit) {
      throw new ConflictError(
        "Não foi possível concluir o checkout devido a alterações simultâneas no pedido."
      );
    }

    if (postCommit.replayed) {
      return {
        statusCode: postCommit.statusCode,
        replayed: true,
        body: postCommit.body,
      };
    }

    // Efeitos pós-COMMIT (estritamente non-blocking / fail-soft)
    if (postCommit.tableFreedId) {
      void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
        tableId: postCommit.tableFreedId,
        status: "free",
        currentOrderId: null,
      });
    }
    if (postCommit.firedTickets.length > 0) {
      void pdvBroadcaster.notifyKds(tenantId, "ticket.fired", {
        orderId,
        tickets: postCommit.firedTickets,
      });
    }
    if (postCommit.shiftUpdated) {
      void pdvBroadcaster.notifyShift(
        tenantId,
        postCommit.shiftUpdated.terminalId,
        "shift.updated",
        {
          shiftId: postCommit.shiftUpdated.shiftId,
          eventType: "sale",
          updatedAt: postCommit.shiftUpdated.updatedAt,
        }
      );
    }
    if (postCommit.deferredNotifications.length > 0) {
      pdvLoyaltyBridge.dispatchDeferredNotifications(
        postCommit.deferredNotifications
      );
    }

    return {
      statusCode: 200,
      replayed: false,
      body: postCommit.responseBody,
    };
  }

  // ---------------------------------------------------------------------------
  // Cancelamento / Estorno Atômico 4 Vias
  // ---------------------------------------------------------------------------

  async cancelOrder(
    user: AuthenticatedUser,
    orderId: string,
    input: CancelOrderInput,
    ipAddress?: string
  ) {
    const tenantId = user.tenantId;
    const cleanReason = input.reason?.trim() || "";

    if (cleanReason.length < 5) {
      throw new AppError(
        "Informe uma justificativa válida (mínimo 5 caracteres) para cancelar o pedido.",
        400,
        "REASON_REQUIRED"
      );
    }

    const supervisor = await verifySupervisorPin(
      tenantId,
      input.supervisorPin,
      SUPERVISOR_ROLES
    );

    // Pré-leitura sem lock para determinar ordem canônica
    const [orderMeta] = await db
      .select({
        id: orders.id,
        tableId: orders.tableId,
        terminalId: orders.terminalId,
      })
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
      .limit(1);

    if (!orderMeta) {
      throw new NotFoundError("Pedido não encontrado.");
    }

    let candidateRefundShiftId = input.refundCashShiftId?.trim() || null;
    if (!candidateRefundShiftId && orderMeta.terminalId) {
      const [openShift] = await db
        .select({ id: cashShifts.id })
        .from(cashShifts)
        .where(
          and(
            eq(cashShifts.tenantId, tenantId),
            eq(cashShifts.terminalId, orderMeta.terminalId),
            eq(cashShifts.status, "open")
          )
        )
        .limit(1);
      candidateRefundShiftId = openShift?.id ?? null;
    }

    let tableHint: string | null = orderMeta.tableId;
    const maxRetries = 2;
    let postCommit:
      | {
          tableFreedId: string | null;
          canceledTicketIds: string[];
          shiftUpdated: { terminalId: string; shiftId: string; updatedAt: string } | null;
          refunds: Array<typeof saleRefunds.$inferSelect>;
          restockedCount: number;
          loyaltyReversal: Awaited<ReturnType<typeof pdvLoyaltyBridge.reverseOrderBenefitsInTx>>;
        }
      | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        postCommit = await db.transaction(async (tx) => {
          // 1. LOCK cash_shifts (se houver turno candidato para estorno em dinheiro)
          let openRefundShift: typeof cashShifts.$inferSelect | null = null;
          if (candidateRefundShiftId) {
            const [shiftRow] = await tx
              .select()
              .from(cashShifts)
              .where(
                and(
                  eq(cashShifts.id, candidateRefundShiftId),
                  eq(cashShifts.tenantId, tenantId)
                )
              )
              .for("update");
            if (input.refundCashShiftId && (!shiftRow || shiftRow.status !== "open")) {
              throw new ConflictError(
                "O turno informado para estorno em dinheiro não está aberto. Turnos fechados nunca são reabertos."
              );
            }
            if (shiftRow && shiftRow.status === "open") {
              openRefundShift = shiftRow;
            }
          }

          // 2. LOCK dining_tables
          let lockedTable: typeof diningTables.$inferSelect | null = null;
          if (tableHint) {
            const [tbl] = await tx
              .select()
              .from(diningTables)
              .where(
                and(
                  eq(diningTables.id, tableHint),
                  eq(diningTables.tenantId, tenantId)
                )
              )
              .for("update");
            lockedTable = tbl ?? null;
          }

          // 3. LOCK orders
          const [lockedOrder] = await tx
            .select()
            .from(orders)
            .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
            .for("update");

          if (!lockedOrder) {
            throw new NotFoundError("Pedido não encontrado.");
          }

          // Se a mesa vinculada mudou entre a pré-leitura e o lock, refaz o ciclo na ordem canônica
          if (
            lockedOrder.tableId !== (lockedTable?.id ?? null) &&
            !(lockedOrder.tableId === tableHint && lockedTable === null)
          ) {
            throw new RetryTableLockError(lockedOrder.tableId);
          }

          if (lockedOrder.status === "canceled") {
            throw new ConflictError("Este pedido já foi cancelado.");
          }

          const nowIso = new Date().toISOString();

          // 4. Ordem canônica: LOCK kds_tickets (ORDER BY id ASC) -> kds_ticket_items -> kds_tickets
          const activeTickets = await tx
            .select({ id: kdsTickets.id })
            .from(kdsTickets)
            .where(
              and(
                eq(kdsTickets.tenantId, tenantId),
                eq(kdsTickets.orderId, lockedOrder.id),
                sql`${kdsTickets.status} NOT IN ('bumped', 'canceled')`
              )
            )
            .orderBy(asc(kdsTickets.id))
            .for("update");
          const canceledTicketIds = activeTickets.map((t) => t.id);

          if (canceledTicketIds.length > 0) {
            await tx
              .update(kdsTicketItems)
              .set({ status: "canceled" })
              .where(
                and(
                  eq(kdsTicketItems.tenantId, tenantId),
                  inArray(kdsTicketItems.ticketId, canceledTicketIds),
                  sql`${kdsTicketItems.status} NOT IN ('bumped', 'canceled')`
                )
              );
            await tx
              .update(kdsTickets)
              .set({
                status: "canceled",
                version: sql`${kdsTickets.version} + 1`,
              })
              .where(
                and(
                  eq(kdsTickets.tenantId, tenantId),
                  inArray(kdsTickets.id, canceledTicketIds)
                )
              );
          }

          // 5. LOCK catalog_products (ordenados ASC para evitar deadlocks)
          const orderItemsList = await tx
            .select()
            .from(orderItems)
            .where(
              and(
                eq(orderItems.tenantId, tenantId),
                eq(orderItems.orderId, lockedOrder.id)
              )
            );

          const itemsToRestock = orderItemsList.filter(
            (i) => i.kdsStatus !== "canceled" && !i.wasProduced && Boolean(i.productId)
          );
          const uniqueProductIds = Array.from(
            new Set(itemsToRestock.map((i) => i.productId!))
          ).sort();

          let restockedCount = 0;
          if (uniqueProductIds.length > 0) {
            const lockedProducts = await tx
              .select()
              .from(catalogProducts)
              .where(
                and(
                  eq(catalogProducts.tenantId, tenantId),
                  inArray(catalogProducts.id, uniqueProductIds)
                )
              )
              .orderBy(asc(catalogProducts.id))
              .for("update");
            const prodMap = new Map(lockedProducts.map((p) => [p.id, p]));

            for (const item of itemsToRestock) {
              const prod = prodMap.get(item.productId!);
              if (!prod || !prod.trackInventory) continue;

              const balanceAfterMillis =
                Number(prod.stockQuantityMillis) + item.quantityMillis;
              prod.stockQuantityMillis = balanceAfterMillis;

              await tx
                .update(catalogProducts)
                .set({
                  stockQuantityMillis: balanceAfterMillis,
                  version: sql`${catalogProducts.version} + 1`,
                  updatedAt: nowIso,
                })
                .where(
                  and(
                    eq(catalogProducts.id, prod.id),
                    eq(catalogProducts.tenantId, tenantId)
                  )
                );

              await tx.insert(inventoryMovements).values({
                tenantId,
                productId: prod.id,
                orderId: lockedOrder.id,
                deltaMillis: item.quantityMillis,
                balanceAfterMillis,
                reason: "sale_reversal",
                operatorId: supervisor.id,
                notes: `Cancelamento do pedido #${lockedOrder.orderNumber}: ${cleanReason}`,
              });
              restockedCount += 1;
            }
          }

          // Estorno financeiro (sale_payments capturados -> sale_refunds)
          const capturedPayments = await tx
            .select()
            .from(salePayments)
            .where(
              and(
                eq(salePayments.tenantId, tenantId),
                eq(salePayments.orderId, lockedOrder.id),
                eq(salePayments.status, "captured")
              )
            );

          const createdRefunds: Array<typeof saleRefunds.$inferSelect> = [];
          let runningExpectedCash = openRefundShift?.expectedCashCents ?? 0;
          let cashRefundOccurred = false;

          for (const payment of capturedPayments) {
            const isCash = payment.method === "cash";
            let canCashRefundInShift = Boolean(isCash && openRefundShift);

            if (canCashRefundInShift && runningExpectedCash < payment.amountCents) {
              if (input.refundCashShiftId) {
                throw new AppError(
                  "Saldo insuficiente em dinheiro no caixa para o estorno.",
                  400,
                  "INSUFFICIENT_CASH_BALANCE"
                );
              }
              canCashRefundInShift = false;
            }

            const refundStatus = isCash
              ? canCashRefundInShift
                ? "completed"
                : "manual_required"
              : "completed";

            const [refundRow] = await tx
              .insert(saleRefunds)
              .values({
                tenantId,
                orderId: lockedOrder.id,
                paymentId: payment.id,
                cashShiftId: canCashRefundInShift ? (openRefundShift?.id ?? null) : null,
                amountCents: payment.amountCents,
                refundMethod: payment.method,
                status: refundStatus,
                reason: cleanReason,
                operatorId: user.tenantUserId,
                supervisorId: supervisor.id,
                completedAt: refundStatus === "completed" ? nowIso : null,
              })
              .returning();

            createdRefunds.push(refundRow);

            await tx
              .update(salePayments)
              .set({ status: "refunded" })
              .where(
                and(
                  eq(salePayments.id, payment.id),
                  eq(salePayments.tenantId, tenantId)
                )
              );

            if (canCashRefundInShift && openRefundShift) {
              await cashRegisterService.appendCashMovementInTx(tx, {
                tenantId,
                cashShiftId: openRefundShift.id,
                orderId: lockedOrder.id,
                paymentId: payment.id,
                refundId: refundRow.id,
                type: "refund_cash_out",
                amountCents: payment.amountCents,
                reason: `Estorno pedido #${lockedOrder.orderNumber}: ${cleanReason}`,
                operatorId: user.tenantUserId,
                supervisorId: supervisor.id,
              });
              runningExpectedCash -= payment.amountCents;
              cashRefundOccurred = true;
            }
          }

          // 5. Estorno ACID de Cashback/Pontos (lock customers dentro do bridge)
          const loyaltyReversal = await pdvLoyaltyBridge.reverseOrderBenefitsInTx(
            tx,
            {
              tenantId,
              order: {
                id: lockedOrder.id,
                cashbackLotId: lockedOrder.cashbackLotId,
                cashbackRedemptionId: lockedOrder.cashbackRedemptionId,
                loyaltyPointsTxId: lockedOrder.loyaltyPointsTxId,
              },
              reason: cleanReason,
              operatorId: supervisor.id,
              authUserId: user.authUserId,
              ipAddress,
            }
          );

          // Liberar mesa se vinculada
          let tableFreedId: string | null = null;
          if (lockedTable && lockedTable.currentOrderId === lockedOrder.id) {
            await tx
              .update(diningTables)
              .set({
                status: "free",
                currentOrderId: null,
                version: sql`${diningTables.version} + 1`,
                updatedAt: nowIso,
              })
              .where(
                and(
                  eq(diningTables.id, lockedTable.id),
                  eq(diningTables.tenantId, tenantId)
                )
              );
            tableFreedId = lockedTable.id;
          }

          await tx
            .update(orders)
            .set({
              status: "canceled",
              canceledBy: supervisor.id,
              cancelReason: cleanReason,
              canceledAt: nowIso,
              version: sql`${orders.version} + 1`,
              updatedAt: nowIso,
            })
            .where(
              and(eq(orders.id, lockedOrder.id), eq(orders.tenantId, tenantId))
            );

          await tx.insert(orderEvents).values({
            tenantId,
            orderId: lockedOrder.id,
            eventType: "ORDER_CANCELED",
            actorId: user.tenantUserId,
            supervisorId: supervisor.id,
            terminalId: lockedOrder.terminalId,
            payload: {
              totalCents: lockedOrder.totalCents,
              previousStatus: lockedOrder.status,
              reason: cleanReason,
              refundsCount: createdRefunds.length,
              restockedCount,
              canceledTicketsCount: canceledTicketIds.length,
              loyaltyReversal: {
                cashbackLotReversed: loyaltyReversal.cashbackLotReversed,
                cashbackClawbackCents: loyaltyReversal.cashbackClawbackCents,
                cashbackUnrecoveredCents: loyaltyReversal.cashbackUnrecoveredCents,
                cashbackRedemptionReversed: loyaltyReversal.cashbackRedemptionReversed,
                cashbackRestoredCents: loyaltyReversal.cashbackRestoredCents,
                pointsTxReversed: loyaltyReversal.pointsTxReversed,
                pointsClawback: loyaltyReversal.pointsClawback,
              },
            },
          });

          await logAuditEvent({
            tenantId,
            operatorId: supervisor.id,
            action: "PDV_CANCEL_ORDER",
            entityType: "ORDER",
            entityId: lockedOrder.id,
            metadata: {
              orderNumber: lockedOrder.orderNumber,
              previousStatus: lockedOrder.status,
              totalCents: lockedOrder.totalCents,
              reason: cleanReason,
              requestedBy: user.tenantUserId,
              approvedBy: supervisor.id,
              refundsCount: createdRefunds.length,
              restockedCount,
              loyaltyNotes: loyaltyReversal.notes,
            },
            ipAddress,
            tx,
          });

          return {
            tableFreedId,
            canceledTicketIds,
            shiftUpdated:
              cashRefundOccurred && openRefundShift
                ? {
                    terminalId: openRefundShift.terminalId,
                    shiftId: openRefundShift.id,
                    updatedAt: nowIso,
                  }
                : null,
            refunds: createdRefunds,
            restockedCount,
            loyaltyReversal,
          };
        });
        break;
      } catch (err) {
        if (err instanceof RetryTableLockError) {
          if (attempt >= maxRetries) {
            throw new ConflictError(
              "A mesa vinculada ao pedido foi alterada simultaneamente. Tente novamente."
            );
          }
          tableHint = err.nextTableId;
          continue;
        }
        throw err;
      }
    }

    if (!postCommit) {
      throw new ConflictError(
        "Não foi possível cancelar o pedido devido a alterações simultâneas."
      );
    }

    if (postCommit.tableFreedId) {
      void pdvBroadcaster.notifyTables(tenantId, "table.updated", {
        tableId: postCommit.tableFreedId,
        status: "free",
        currentOrderId: null,
      });
    }
    if (postCommit.canceledTicketIds.length > 0) {
      void pdvBroadcaster.notifyKds(tenantId, "ticket.canceled", {
        orderId,
        ticketIds: postCommit.canceledTicketIds,
      });
    }
    if (postCommit.shiftUpdated) {
      void pdvBroadcaster.notifyShift(
        tenantId,
        postCommit.shiftUpdated.terminalId,
        "shift.updated",
        {
          shiftId: postCommit.shiftUpdated.shiftId,
          eventType: "refund",
          updatedAt: postCommit.shiftUpdated.updatedAt,
        }
      );
    }
    if (postCommit.loyaltyReversal.deferredNotifications.length > 0) {
      pdvLoyaltyBridge.dispatchDeferredNotifications(
        postCommit.loyaltyReversal.deferredNotifications
      );
    }

    return {
      order: await this.getOrderById(tenantId, orderId),
      refunds: postCommit.refunds,
      restockedCount: postCommit.restockedCount,
      loyaltyReversal: {
        cashbackLotReversed: postCommit.loyaltyReversal.cashbackLotReversed,
        cashbackClawbackCents: postCommit.loyaltyReversal.cashbackClawbackCents,
        cashbackUnrecoveredCents:
          postCommit.loyaltyReversal.cashbackUnrecoveredCents,
        cashbackRedemptionReversed:
          postCommit.loyaltyReversal.cashbackRedemptionReversed,
        cashbackRestoredCents: postCommit.loyaltyReversal.cashbackRestoredCents,
        cashbackExtendedLotsCount:
          postCommit.loyaltyReversal.cashbackExtendedLotsCount,
        pointsTxReversed: postCommit.loyaltyReversal.pointsTxReversed,
        pointsClawback: postCommit.loyaltyReversal.pointsClawback,
        notes: postCommit.loyaltyReversal.notes,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Delta Sync (Reconnect catch-up)
  // ---------------------------------------------------------------------------

  async getSyncDelta(tenantId: string, sinceParam?: string) {
    const serverTime = new Date().toISOString();
    let sinceDate = new Date(Date.now() - 15 * 60 * 1000);
    if (sinceParam) {
      const parsed = new Date(sinceParam);
      if (Number.isNaN(parsed.getTime())) {
        throw new AppError("Parâmetro 'since' inválido. Informe uma data ISO.", 400);
      }
      sinceDate = parsed;
    }
    const sinceIso = sinceDate.toISOString();

    const [tables, tickets, productsAvailability, openOrders] = await Promise.all([
      db
        .select({
          id: diningTables.id,
          areaId: diningTables.areaId,
          code: diningTables.code,
          label: diningTables.label,
          status: diningTables.status,
          currentOrderId: diningTables.currentOrderId,
          version: diningTables.version,
          updatedAt: diningTables.updatedAt,
        })
        .from(diningTables)
        .where(
          and(
            eq(diningTables.tenantId, tenantId),
            isNull(diningTables.deletedAt),
            gt(diningTables.updatedAt, sinceIso)
          )
        )
        .orderBy(asc(diningTables.code)),
      db
        .select()
        .from(kdsTickets)
        .where(
          and(
            eq(kdsTickets.tenantId, tenantId),
            sql`COALESCE(${kdsTickets.bumpedAt}, ${kdsTickets.readyAt}, ${kdsTickets.startedAt}, ${kdsTickets.firedAt}) >= ${sinceIso}::timestamptz`
          )
        )
        .orderBy(desc(kdsTickets.firedAt))
        .limit(100),
      db
        .select({
          id: catalogProducts.id,
          isAvailable: catalogProducts.isAvailable,
          isActive: catalogProducts.isActive,
          stockQuantityMillis: catalogProducts.stockQuantityMillis,
          priceCents: catalogProducts.priceCents,
          version: catalogProducts.version,
          updatedAt: catalogProducts.updatedAt,
        })
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.tenantId, tenantId),
            isNull(catalogProducts.deletedAt),
            gt(catalogProducts.updatedAt, sinceIso)
          )
        ),
      db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          channel: orders.channel,
          tableId: orders.tableId,
          comandaCode: orders.comandaCode,
          customerLabel: orders.customerLabel,
          status: orders.status,
          totalCents: orders.totalCents,
          paidCents: orders.paidCents,
          version: orders.version,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .where(
          and(
            eq(orders.tenantId, tenantId),
            inArray(orders.status, ["open", "partially_paid"]),
            gt(orders.updatedAt, sinceIso)
          )
        )
        .orderBy(desc(orders.updatedAt)),
    ]);

    return {
      serverTime,
      since: sinceIso,
      tables,
      kdsTickets: tickets,
      productsAvailability,
      openOrders,
    };
  }
}

export const pdvOrdersService = new PdvOrdersService();
