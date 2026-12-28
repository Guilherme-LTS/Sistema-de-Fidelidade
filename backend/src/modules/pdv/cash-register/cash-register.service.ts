import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import {
  cashMovements,
  cashShifts,
  orders,
  posTerminals,
  salePayments,
  saleRefunds,
  tenantUsers,
} from "../../../infra/database/schema.js";
import { logAuditEvent } from "../../../shared/audit.service.js";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../shared/errors/app-error.js";
import { verifySupervisorPin } from "../../../shared/security/pin.js";
import { SUPERVISOR_ROLES, type TeamRole } from "../../../shared/security/roles.js";
import { calculateExpectedCashCents } from "../pdv.calculator.js";
import { pdvBroadcaster } from "../realtime.broadcaster.js";

const PIN_REQUIRED_MOVEMENT_THRESHOLD_CENTS = 20_000; // R$ 200,00

type CashMovementType =
  | "opening_float"
  | "sale_cash_in"
  | "change_out"
  | "supply_in"
  | "bleed_out"
  | "expense_out"
  | "refund_cash_out"
  | "closing_variance";

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function isSupervisor(role: TeamRole): boolean {
  return SUPERVISOR_ROLES.includes(role);
}

function getMovementSignedDelta(type: CashMovementType, amountCents: number): number {
  const abs = Math.abs(Math.round(amountCents));
  switch (type) {
    case "opening_float":
    case "sale_cash_in":
    case "supply_in":
      return abs;
    case "change_out":
    case "bleed_out":
    case "expense_out":
    case "refund_cash_out":
      return -abs;
    case "closing_variance":
      return Math.round(amountCents);
  }
}

export interface CreateTerminalInput {
  code: string;
  name: string;
  terminalType?: "counter" | "waiter_mobile" | "kds_screen" | "totem";
  printerConfig?: Record<string, unknown> | null;
  isActive?: boolean;
}

export interface UpdateTerminalInput {
  code?: string;
  name?: string;
  terminalType?: "counter" | "waiter_mobile" | "kds_screen" | "totem";
  printerConfig?: Record<string, unknown> | null;
  isActive?: boolean;
}

export interface OpenShiftInput {
  terminalId: string;
  openingFloatCents: number;
  bleedAlertLimitCents?: number | null;
}

export interface RecordMovementInput {
  type: "supply_in" | "bleed_out" | "expense_out";
  amountCents: number;
  reason: string;
  supervisorPin?: string;
  idempotencyKey?: string | null;
}

export interface CloseShiftInput {
  countedCashCents: number;
  declaredByMethod?: Record<string, number>;
  notes?: string | null;
}

export interface AppendCashMovementInput {
  tenantId: string;
  cashShiftId: string;
  type: CashMovementType;
  amountCents: number;
  operatorId: string;
  supervisorId?: string | null;
  orderId?: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  reason?: string | null;
  idempotencyKey?: string | null;
}

export const cashRegisterService = {
  async listTerminals(tenantId: string) {
    const existing = await db
      .select()
      .from(posTerminals)
      .where(and(eq(posTerminals.tenantId, tenantId), isNull(posTerminals.deletedAt)))
      .orderBy(asc(posTerminals.code));

    if (existing.length > 0) {
      return existing;
    }

    // Onboarding sem atrito: garante o terminal padrão CX-01
    try {
      const [created] = await db
        .insert(posTerminals)
        .values({
          tenantId,
          code: "CX-01",
          name: "Caixa Principal",
          terminalType: "counter",
          isActive: true,
        })
        .returning();
      return [created];
    } catch (err) {
      if (isUniqueViolation(err)) {
        return await db
          .select()
          .from(posTerminals)
          .where(and(eq(posTerminals.tenantId, tenantId), isNull(posTerminals.deletedAt)))
          .orderBy(asc(posTerminals.code));
      }
      throw err;
    }
  },

  async createTerminal(tenantId: string, operatorId: string, input: CreateTerminalInput) {
    try {
      const [created] = await db
        .insert(posTerminals)
        .values({
          tenantId,
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          terminalType: input.terminalType ?? "counter",
          printerConfig: input.printerConfig ?? null,
          isActive: input.isActive ?? true,
        })
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "pos_terminal",
        entityId: created.id,
        metadata: { op: "create", code: created.code, name: created.name },
      });

      return created;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe um terminal ativo com este código.");
      }
      throw err;
    }
  },

  async updateTerminal(
    tenantId: string,
    operatorId: string,
    terminalId: string,
    input: UpdateTerminalInput
  ) {
    const [existing] = await db
      .select()
      .from(posTerminals)
      .where(
        and(
          eq(posTerminals.id, terminalId),
          eq(posTerminals.tenantId, tenantId),
          isNull(posTerminals.deletedAt)
        )
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Terminal não encontrado.");
    }

    try {
      const [updated] = await db
        .update(posTerminals)
        .set({
          ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.terminalType !== undefined ? { terminalType: input.terminalType } : {}),
          ...(input.printerConfig !== undefined ? { printerConfig: input.printerConfig } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(posTerminals.id, terminalId), eq(posTerminals.tenantId, tenantId)))
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "PDV_CATALOG_UPDATE",
        entityType: "pos_terminal",
        entityId: updated.id,
        metadata: { op: "update", changes: input },
      });

      return updated;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe um terminal ativo com este código.");
      }
      throw err;
    }
  },

  async getCurrentShift(
    tenantId: string,
    terminalId: string,
    userRole: TeamRole,
    includeExpected = false
  ) {
    const [shift] = await db
      .select()
      .from(cashShifts)
      .where(
        and(
          eq(cashShifts.tenantId, tenantId),
          eq(cashShifts.terminalId, terminalId),
          inArray(cashShifts.status, ["open", "closing"])
        )
      )
      .limit(1);

    if (!shift) {
      return null;
    }

    const [[movementAgg], [operator]] = await Promise.all([
      db
        .select({ count: count() })
        .from(cashMovements)
        .where(and(eq(cashMovements.tenantId, tenantId), eq(cashMovements.cashShiftId, shift.id))),
      db
        .select({ id: tenantUsers.id, name: tenantUsers.name, role: tenantUsers.role })
        .from(tenantUsers)
        .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.id, shift.openedBy)))
        .limit(1),
    ]);

    const canExposeExpected = includeExpected && isSupervisor(userRole);
    const { expectedCashCents, ...safeShift } = shift;

    return {
      ...safeShift,
      ...(canExposeExpected ? { expectedCashCents } : {}),
      movementCount: Number(movementAgg?.count ?? 0),
      operator: operator ?? { id: shift.openedBy, name: "Operador", role: "operador" },
    };
  },

  async listShifts(
    tenantId: string,
    userId: string,
    userRole: TeamRole,
    params: { page?: number; limit?: number; terminalId?: string; status?: "open" | "closing" | "closed" }
  ) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 20));
    const offset = (page - 1) * limit;
    const supervisor = isSupervisor(userRole);

    const conditions = [eq(cashShifts.tenantId, tenantId)];
    if (!supervisor) {
      conditions.push(eq(cashShifts.openedBy, userId));
    }
    if (params.terminalId) {
      conditions.push(eq(cashShifts.terminalId, params.terminalId));
    }
    if (params.status) {
      conditions.push(eq(cashShifts.status, params.status));
    }

    const whereClause = and(...conditions);

    const [rows, [totalRow]] = await Promise.all([
      db
        .select()
        .from(cashShifts)
        .where(whereClause)
        .orderBy(desc(cashShifts.openedAt))
        .limit(limit)
        .offset(offset),
      db.select({ total: count() }).from(cashShifts).where(whereClause),
    ]);

    const items = rows.map((shift) => {
      if (supervisor || shift.status === "closed") {
        return shift;
      }
      const blindShift: Partial<typeof shift> = { ...shift };
      delete blindShift.expectedCashCents;
      delete blindShift.varianceCents;
      delete blindShift.closingTotalsByMethod;
      return blindShift;
    });

    const total = Number(totalRow?.total ?? 0);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async getShiftSummary(tenantId: string, shiftId: string, userId: string, userRole: TeamRole) {
    const [shift] = await db
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.id, shiftId), eq(cashShifts.tenantId, tenantId)))
      .limit(1);

    if (!shift) {
      throw new NotFoundError("Turno de caixa não encontrado.");
    }

    if (!isSupervisor(userRole)) {
      if (shift.openedBy !== userId) {
        throw new ForbiddenError("Você não tem permissão para visualizar este turno.");
      }
      if (shift.status !== "closed") {
        throw new ForbiddenError(
          "O resumo detalhado só fica disponível para o operador após o fechamento cego do caixa."
        );
      }
    }

    const [payments, refunds, movements, shiftOrders] = await Promise.all([
      db
        .select()
        .from(salePayments)
        .where(
          and(
            eq(salePayments.tenantId, tenantId),
            eq(salePayments.cashShiftId, shiftId),
            inArray(salePayments.status, ["captured", "refunded"])
          )
        ),
      db
        .select()
        .from(saleRefunds)
        .where(
          and(
            eq(saleRefunds.tenantId, tenantId),
            eq(saleRefunds.cashShiftId, shiftId),
            eq(saleRefunds.status, "completed")
          )
        ),
      db
        .select()
        .from(cashMovements)
        .where(and(eq(cashMovements.tenantId, tenantId), eq(cashMovements.cashShiftId, shiftId)))
        .orderBy(asc(cashMovements.createdAt)),
      db
        .select({
          status: orders.status,
          totalCents: orders.totalCents,
          discountCents: orders.discountCents,
        })
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), eq(orders.cashShiftId, shiftId))),
    ]);

    const totalsByMethod: Record<string, number> = {};
    let cashbackTotalCents = 0;
    let cashSalesNetCents = 0;

    for (const payment of payments) {
      totalsByMethod[payment.method] = (totalsByMethod[payment.method] ?? 0) + payment.amountCents;
      if (payment.method === "cashback" && payment.status === "captured") {
        cashbackTotalCents += payment.amountCents;
      }
      if (payment.method === "cash") {
        cashSalesNetCents += payment.amountCents;
      }
    }

    const refundsByMethod: Record<string, number> = {};
    let cashRefundsFromRefundTableCents = 0;
    for (const refund of refunds) {
      refundsByMethod[refund.refundMethod] =
        (refundsByMethod[refund.refundMethod] ?? 0) + refund.amountCents;
      if (refund.refundMethod === "cash") {
        cashRefundsFromRefundTableCents += refund.amountCents;
      }
    }

    let suppliesCents = 0;
    let bleedsCents = 0;
    let expensesCents = 0;
    let cashSalesInCents = 0;
    let changeOutCents = 0;
    let cashRefundsOutCents = 0;

    for (const mov of movements) {
      const absAmount = Math.abs(mov.amountCents);
      switch (mov.type) {
        case "supply_in":
          suppliesCents += absAmount;
          break;
        case "bleed_out":
          bleedsCents += absAmount;
          break;
        case "expense_out":
          expensesCents += absAmount;
          break;
        case "sale_cash_in":
          cashSalesInCents += absAmount;
          break;
        case "change_out":
          changeOutCents += absAmount;
          break;
        case "refund_cash_out":
          cashRefundsOutCents += absAmount;
          break;
      }
    }

    const effectiveCashRefundsCents = Math.max(cashRefundsOutCents, cashRefundsFromRefundTableCents);
    const effectiveCashSalesNetCents =
      cashSalesInCents > 0 || changeOutCents > 0
        ? cashSalesInCents - changeOutCents
        : cashSalesNetCents;

    const expectedCashCents = calculateExpectedCashCents({
      openingFloatCents: shift.openingFloatCents,
      cashSalesNetCents: effectiveCashSalesNetCents,
      suppliesCents,
      bleedsCents,
      expensesCents,
      cashRefundsCents: effectiveCashRefundsCents,
    });

    const netTotalsByMethod: Record<string, number> = { ...totalsByMethod };
    for (const [method, refunded] of Object.entries(refundsByMethod)) {
      netTotalsByMethod[method] = (netTotalsByMethod[method] ?? 0) - refunded;
    }

    const grossSalesCents = Object.entries(netTotalsByMethod)
      .filter(([method]) => method !== "cashback")
      .reduce((acc, [, val]) => acc + val, 0);

    const totalRefundsCents = Object.values(refundsByMethod).reduce((acc, val) => acc + val, 0);

    let ordersCount = 0;
    let canceledOrdersCount = 0;
    let totalSalesCents = 0;
    let totalDiscountsCents = 0;
    for (const order of shiftOrders) {
      if (order.status === "paid") {
        ordersCount += 1;
        totalSalesCents += order.totalCents;
        totalDiscountsCents += order.discountCents;
      } else if (order.status === "canceled" || order.status === "refunded") {
        canceledOrdersCount += 1;
      }
    }

    return {
      shift,
      totalsByMethod,
      netTotalsByMethod,
      refundsByMethod,
      cashbackCents: cashbackTotalCents,
      grossSalesWithoutCashbackCents: grossSalesCents,
      totalRefundsCents,
      ordersCount,
      canceledOrdersCount,
      totalSalesCents,
      totalDiscountsCents,
      totalCashbackRedeemedCents: cashbackTotalCents,
      movementsSummary: {
        openingFloatCents: shift.openingFloatCents,
        suppliesCents,
        bleedsCents,
        expensesCents,
        cashSalesInCents,
        changeOutCents,
        cashSalesNetCents: effectiveCashSalesNetCents,
        cashRefundsOutCents: effectiveCashRefundsCents,
      },
      expectedCashCents,
      countedCashCents: shift.countedCashCents,
      varianceCents: shift.varianceCents,
      declaredByMethod: shift.closingDeclaredByMethod,
      movements,
    };
  },

  async openShift(tenantId: string, operatorId: string, input: OpenShiftInput) {
    try {
      const result = await db.transaction(async (tx) => {
        const [terminal] = await tx
          .select()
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

        const [existingOpen] = await tx
          .select({ id: cashShifts.id })
          .from(cashShifts)
          .where(
            and(
              eq(cashShifts.tenantId, tenantId),
              eq(cashShifts.terminalId, input.terminalId),
              inArray(cashShifts.status, ["open", "closing"])
            )
          )
          .limit(1);

        if (existingOpen) {
          throw new ConflictError("Já existe um turno de caixa aberto para este terminal.");
        }

        const openingFloat = Math.round(input.openingFloatCents);
        const [shift] = await tx
          .insert(cashShifts)
          .values({
            tenantId,
            terminalId: input.terminalId,
            openedBy: operatorId,
            status: "open",
            openingFloatCents: openingFloat,
            expectedCashCents: openingFloat,
            bleedAlertLimitCents: input.bleedAlertLimitCents ?? null,
          })
          .returning();

        if (openingFloat > 0) {
          await tx.insert(cashMovements).values({
            tenantId,
            cashShiftId: shift.id,
            type: "opening_float",
            amountCents: openingFloat,
            balanceAfterCents: openingFloat,
            reason: "Fundo de troco inicial",
            operatorId,
          });
        }

        await logAuditEvent({
          tenantId,
          operatorId,
          action: "OPEN_CASH_SHIFT",
          entityType: "cash_shift",
          entityId: shift.id,
          metadata: {
            terminalId: input.terminalId,
            openingFloatCents: openingFloat,
            bleedAlertLimitCents: input.bleedAlertLimitCents ?? null,
          },
          tx,
        });

        return shift;
      });

      void pdvBroadcaster.notifyShift(tenantId, result.terminalId, "shift.opened", {
        shiftId: result.id,
        openedBy: operatorId,
      });

      return result;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("Já existe um turno de caixa aberto para este terminal.");
      }
      throw err;
    }
  },

  async recordMovement(
    tenantId: string,
    shiftId: string,
    operatorId: string,
    operatorRole: TeamRole,
    input: RecordMovementInput
  ) {
    const result = await db.transaction(async (tx) => {
      const shift = await this.assertOpenShiftAndLockInTx(tx, tenantId, shiftId);

      if (!isSupervisor(operatorRole) && shift.openedBy !== operatorId) {
        throw new ForbiddenError(
          "Você não tem permissão para registrar movimentações no turno de outro operador."
        );
      }

      if (input.idempotencyKey) {
        const [existingMovement] = await tx
          .select()
          .from(cashMovements)
          .where(
            and(
              eq(cashMovements.tenantId, tenantId),
              eq(cashMovements.idempotencyKey, input.idempotencyKey)
            )
          )
          .limit(1);
        if (existingMovement) {
          if (existingMovement.cashShiftId !== shiftId) {
            throw new ConflictError("Chave de idempotência já utilizada em outro turno de caixa.");
          }
          return { shiftTerminalId: shift.terminalId, movement: existingMovement, replayed: true };
        }
      }

      const isOutflow = input.type === "bleed_out" || input.type === "expense_out";
      const requiresPin =
        isOutflow &&
        (operatorRole === "operador" || input.amountCents > PIN_REQUIRED_MOVEMENT_THRESHOLD_CENTS);

      let supervisorId: string | null = null;
      if (requiresPin) {
        if (!input.supervisorPin) {
          throw new ForbiddenError(
            "PIN de supervisor obrigatório para sangria ou despesa (operador ou valor acima de R$ 200,00)."
          );
        }
        const supervisor = await verifySupervisorPin(
          tenantId,
          input.supervisorPin,
          SUPERVISOR_ROLES,
          tx
        );
        supervisorId = supervisor.id;
      } else if (input.supervisorPin) {
        const supervisor = await verifySupervisorPin(
          tenantId,
          input.supervisorPin,
          SUPERVISOR_ROLES,
          tx
        );
        supervisorId = supervisor.id;
      }

      if (isOutflow && input.amountCents > shift.expectedCashCents) {
        throw new AppError(
          "Saldo insuficiente em dinheiro no caixa para esta retirada.",
          400,
          "INSUFFICIENT_CASH_BALANCE"
        );
      }

      const movement = await this.appendCashMovementInTx(tx, {
        tenantId,
        cashShiftId: shiftId,
        type: input.type,
        amountCents: input.amountCents,
        operatorId,
        supervisorId,
        reason: input.reason.trim(),
        idempotencyKey: input.idempotencyKey ?? null,
      });

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "CASH_MOVEMENT",
        entityType: "cash_movement",
        entityId: movement.id,
        metadata: {
          shiftId,
          type: input.type,
          amountCents: input.amountCents,
          reason: input.reason.trim(),
          supervisorId,
        },
        tx,
      });

      return { shiftTerminalId: shift.terminalId, movement, replayed: false };
    });

    if (!result.replayed) {
      void pdvBroadcaster.notifyShift(tenantId, result.shiftTerminalId, "shift.movement_recorded", {
        shiftId,
        movementId: result.movement.id,
        type: result.movement.type,
      });
    }

    if (!isSupervisor(operatorRole)) {
      const safeMovement: Partial<typeof result.movement> = { ...result.movement };
      delete safeMovement.balanceAfterCents;
      return safeMovement;
    }

    return result.movement;
  },

  async closeShift(
    tenantId: string,
    shiftId: string,
    operatorId: string,
    operatorRole: TeamRole,
    input: CloseShiftInput
  ) {
    const reconciliation = await db.transaction(async (tx) => {
      const shift = await this.assertOpenShiftAndLockInTx(tx, tenantId, shiftId, true);

      if (!isSupervisor(operatorRole) && shift.openedBy !== operatorId) {
        throw new ForbiddenError("Você não tem permissão para fechar o turno de outro operador.");
      }

      const [payments, refunds, movements, shiftOrders] = await Promise.all([
        tx
          .select()
          .from(salePayments)
          .where(
            and(
              eq(salePayments.tenantId, tenantId),
              eq(salePayments.cashShiftId, shiftId),
              inArray(salePayments.status, ["captured", "refunded"])
            )
          ),
        tx
          .select()
          .from(saleRefunds)
          .where(
            and(
              eq(saleRefunds.tenantId, tenantId),
              eq(saleRefunds.cashShiftId, shiftId),
              eq(saleRefunds.status, "completed")
            )
          ),
        tx
          .select()
          .from(cashMovements)
          .where(and(eq(cashMovements.tenantId, tenantId), eq(cashMovements.cashShiftId, shiftId))),
        tx
          .select({
            status: orders.status,
            totalCents: orders.totalCents,
            discountCents: orders.discountCents,
          })
          .from(orders)
          .where(and(eq(orders.tenantId, tenantId), eq(orders.cashShiftId, shiftId))),
      ]);

      const totalsByMethod: Record<string, number> = {};
      let cashSalesFromPaymentsCents = 0;
      let cashbackCents = 0;

      for (const payment of payments) {
        totalsByMethod[payment.method] =
          (totalsByMethod[payment.method] ?? 0) + payment.amountCents;
        if (payment.method === "cashback" && payment.status === "captured") {
          cashbackCents += payment.amountCents;
        }
        if (payment.method === "cash") {
          cashSalesFromPaymentsCents += payment.amountCents;
        }
      }

      const refundsByMethod: Record<string, number> = {};
      let cashRefundsFromRefundsCents = 0;
      for (const refund of refunds) {
        refundsByMethod[refund.refundMethod] =
          (refundsByMethod[refund.refundMethod] ?? 0) + refund.amountCents;
        if (refund.refundMethod === "cash") {
          cashRefundsFromRefundsCents += refund.amountCents;
        }
      }

      const netTotalsByMethod: Record<string, number> = { ...totalsByMethod };
      for (const [method, refunded] of Object.entries(refundsByMethod)) {
        netTotalsByMethod[method] = (netTotalsByMethod[method] ?? 0) - refunded;
      }

      let suppliesCents = 0;
      let bleedsCents = 0;
      let expensesCents = 0;
      let cashSalesInCents = 0;
      let changeOutCents = 0;
      let cashRefundsOutCents = 0;

      for (const mov of movements) {
        const absAmount = Math.abs(mov.amountCents);
        switch (mov.type) {
          case "supply_in":
            suppliesCents += absAmount;
            break;
          case "bleed_out":
            bleedsCents += absAmount;
            break;
          case "expense_out":
            expensesCents += absAmount;
            break;
          case "sale_cash_in":
            cashSalesInCents += absAmount;
            break;
          case "change_out":
            changeOutCents += absAmount;
            break;
          case "refund_cash_out":
            cashRefundsOutCents += absAmount;
            break;
        }
      }

      const effectiveCashSalesNetCents =
        cashSalesInCents > 0 || changeOutCents > 0
          ? cashSalesInCents - changeOutCents
          : cashSalesFromPaymentsCents;
      const effectiveCashRefundsCents = Math.max(cashRefundsOutCents, cashRefundsFromRefundsCents);

      const expectedCashCents = calculateExpectedCashCents({
        openingFloatCents: shift.openingFloatCents,
        cashSalesNetCents: effectiveCashSalesNetCents,
        suppliesCents,
        bleedsCents,
        expensesCents,
        cashRefundsCents: effectiveCashRefundsCents,
      });

      const countedCashCents = Math.round(input.countedCashCents);
      const varianceCents = countedCashCents - expectedCashCents;
      const closedAt = new Date().toISOString();

      if (varianceCents !== 0) {
        await tx.insert(cashMovements).values({
          tenantId,
          cashShiftId: shiftId,
          type: "closing_variance",
          amountCents: varianceCents,
          balanceAfterCents: countedCashCents,
          reason: input.notes?.trim() || "Diferença apurada no fechamento cego",
          operatorId,
        });
      }

      const [closedShift] = await tx
        .update(cashShifts)
        .set({
          status: "closed",
          expectedCashCents,
          countedCashCents,
          varianceCents,
          closingTotalsByMethod: netTotalsByMethod,
          closingDeclaredByMethod: input.declaredByMethod ?? null,
          notes: input.notes?.trim() || null,
          closedBy: operatorId,
          closedAt,
          version: sql`${cashShifts.version} + 1`,
        })
        .where(and(eq(cashShifts.id, shiftId), eq(cashShifts.tenantId, tenantId)))
        .returning();

      await logAuditEvent({
        tenantId,
        operatorId,
        action: "CLOSE_CASH_SHIFT",
        entityType: "cash_shift",
        entityId: shiftId,
        metadata: {
          expectedCashCents,
          countedCashCents,
          varianceCents,
          totalsByMethod: netTotalsByMethod,
          declaredByMethod: input.declaredByMethod ?? null,
        },
        tx,
      });

      let ordersCount = 0;
      let canceledOrdersCount = 0;
      let totalSalesCents = 0;
      let totalDiscountsCents = 0;
      for (const order of shiftOrders) {
        if (order.status === "paid") {
          ordersCount += 1;
          totalSalesCents += order.totalCents;
          totalDiscountsCents += order.discountCents;
        } else if (order.status === "canceled" || order.status === "refunded") {
          canceledOrdersCount += 1;
        }
      }

      return {
        shift: closedShift,
        totalsByMethod,
        netTotalsByMethod,
        refundsByMethod,
        cashbackCents,
        ordersCount,
        canceledOrdersCount,
        totalSalesCents,
        totalDiscountsCents,
        totalCashbackRedeemedCents: cashbackCents,
        expectedCashCents,
        countedCashCents,
        varianceCents,
        declaredByMethod: input.declaredByMethod ?? null,
      };
    });

    void pdvBroadcaster.notifyShift(tenantId, reconciliation.shift.terminalId, "shift.closed", {
      shiftId: reconciliation.shift.id,
      closedBy: operatorId,
      closedAt: reconciliation.shift.closedAt,
    });

    return reconciliation;
  },

  /**
   * Trava um turno de caixa com FOR UPDATE e garante que está aberto para operações.
   */
  async assertOpenShiftAndLockInTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    tenantId: string,
    shiftId: string,
    allowClosing = false
  ) {
    const [shift] = await tx
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.id, shiftId), eq(cashShifts.tenantId, tenantId)))
      .for("update");

    if (!shift) {
      throw new NotFoundError("Turno de caixa não encontrado.");
    }

    const isAllowed = allowClosing
      ? shift.status === "open" || shift.status === "closing"
      : shift.status === "open";

    if (!isAllowed) {
      throw new AppError(
        "O turno de caixa não está aberto para movimentações.",
        409,
        "CASH_SHIFT_NOT_OPEN"
      );
    }

    return shift;
  },

  /**
   * Registra uma movimentação de caixa e atualiza expected_cash_cents atomicamente.
   * Suporta idempotência via idempotencyKey.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async appendCashMovementInTx(tx: any, input: AppendCashMovementInput) {
    if (input.idempotencyKey) {
      const [existing] = await tx
        .select()
        .from(cashMovements)
        .where(
          and(
            eq(cashMovements.tenantId, input.tenantId),
            eq(cashMovements.idempotencyKey, input.idempotencyKey)
          )
        )
        .limit(1);
      if (existing) {
        return existing;
      }
    }

    const [shift] = await tx
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.id, input.cashShiftId), eq(cashShifts.tenantId, input.tenantId)))
      .for("update");

    if (!shift) {
      throw new NotFoundError("Turno de caixa não encontrado.");
    }

    if (shift.status !== "open" && input.type !== "closing_variance") {
      throw new AppError(
        "O turno de caixa não está aberto para movimentações.",
        409,
        "CASH_SHIFT_NOT_OPEN"
      );
    }

    const signedDelta = getMovementSignedDelta(input.type, input.amountCents);
    const storedAmount =
      input.type === "closing_variance"
        ? Math.round(input.amountCents)
        : Math.abs(Math.round(input.amountCents));
    const balanceAfterCents = shift.expectedCashCents + signedDelta;

    const [movement] = await tx
      .insert(cashMovements)
      .values({
        tenantId: input.tenantId,
        cashShiftId: input.cashShiftId,
        orderId: input.orderId ?? null,
        paymentId: input.paymentId ?? null,
        refundId: input.refundId ?? null,
        type: input.type,
        amountCents: storedAmount,
        balanceAfterCents,
        reason: input.reason ?? null,
        operatorId: input.operatorId,
        supervisorId: input.supervisorId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      })
      .returning();

    if (input.type !== "closing_variance") {
      await tx
        .update(cashShifts)
        .set({
          expectedCashCents: balanceAfterCents,
          version: sql`${cashShifts.version} + 1`,
        })
        .where(and(eq(cashShifts.id, input.cashShiftId), eq(cashShifts.tenantId, input.tenantId)));
    }

    return movement;
  },
};
