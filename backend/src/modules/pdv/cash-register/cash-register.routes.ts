import { FastifyInstance } from "fastify";
import { z } from "zod";
import { successResponse } from "../../../shared/http/response.js";
import { requireAuth } from "../../../shared/security/require-auth.js";
import { requirePdvEnabled } from "../../../shared/security/require-entitlement.js";
import { requireRole } from "../../../shared/security/require-role.js";
import {
  requireSubscription,
  requireSubscriptionOrClosingOnly,
} from "../../../shared/security/require-subscription.js";
import { cashRegisterService } from "./cash-register.service.js";

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const createTerminalSchema = z.object({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(80),
  terminalType: z.enum(["counter", "waiter_mobile", "kds_screen", "totem"]).optional(),
  printerConfig: z.record(z.unknown()).nullable().optional(),
  isActive: z.boolean().optional(),
});

const updateTerminalSchema = createTerminalSchema.partial();

const currentShiftQuerySchema = z.object({
  terminalId: z.string().uuid(),
  includeExpected: z.enum(["true", "false"]).optional(),
});

const listShiftsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  terminalId: z.string().uuid().optional(),
  status: z.enum(["open", "closing", "closed"]).optional(),
});

const openShiftSchema = z.object({
  terminalId: z.string().uuid(),
  openingFloatCents: z.number().int().min(0),
  bleedAlertLimitCents: z.number().int().min(0).nullable().optional(),
});

const movementSchema = z.object({
  type: z.enum(["supply_in", "bleed_out", "expense_out"]),
  amountCents: z.number().int().positive(),
  reason: z.string().trim().min(2).max(500),
  supervisorPin: z.string().regex(/^\d{4,6}$/).optional(),
});

const closeShiftSchema = z.object({
  countedCashCents: z.number().int().min(0),
  declaredByMethod: z.record(z.number().int().min(0)).optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function cashRegisterRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  app.addHook("preHandler", requirePdvEnabled);

  const managerWriteGuard = [requireSubscription, requireRole(["admin", "gerente"])];

  // Terminais
  app.get("/terminals", async (request) => {
    const data = await cashRegisterService.listTerminals(request.user!.tenantId);
    return successResponse(data);
  });

  app.post("/terminals", { preHandler: managerWriteGuard }, async (request, reply) => {
    const body = createTerminalSchema.parse(request.body);
    const data = await cashRegisterService.createTerminal(
      request.user!.tenantId,
      request.user!.tenantUserId,
      body
    );
    return reply.status(201).send(successResponse(data, "Terminal criado com sucesso."));
  });

  app.patch("/terminals/:id", { preHandler: managerWriteGuard }, async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const body = updateTerminalSchema.parse(request.body);
    const data = await cashRegisterService.updateTerminal(
      request.user!.tenantId,
      request.user!.tenantUserId,
      id,
      body
    );
    return successResponse(data, "Terminal atualizado com sucesso.");
  });

  // Turnos de caixa
  app.get("/cash-shifts/current", async (request) => {
    const query = currentShiftQuerySchema.parse(request.query);
    const data = await cashRegisterService.getCurrentShift(
      request.user!.tenantId,
      query.terminalId,
      request.user!.role,
      query.includeExpected === "true"
    );
    return successResponse(data);
  });

  app.get("/cash-shifts", async (request) => {
    const query = listShiftsQuerySchema.parse(request.query);
    const data = await cashRegisterService.listShifts(
      request.user!.tenantId,
      request.user!.tenantUserId,
      request.user!.role,
      query
    );
    return successResponse(data);
  });

  app.get("/cash-shifts/:id/summary", async (request) => {
    const { id } = idParamSchema.parse(request.params);
    const data = await cashRegisterService.getShiftSummary(
      request.user!.tenantId,
      id,
      request.user!.tenantUserId,
      request.user!.role
    );
    return successResponse(data);
  });

  app.post(
    "/cash-shifts/open",
    { preHandler: [requireSubscription, requireRole(["admin", "gerente", "operador"])] },
    async (request, reply) => {
      const body = openShiftSchema.parse(request.body);
      const data = await cashRegisterService.openShift(
        request.user!.tenantId,
        request.user!.tenantUserId,
        body
      );
      return reply.status(201).send(successResponse(data, "Turno de caixa aberto com sucesso."));
    }
  );

  app.post(
    "/cash-shifts/:id/movements",
    { preHandler: [requireSubscription, requireRole(["admin", "gerente", "operador"])] },
    async (request, reply) => {
      const { id } = idParamSchema.parse(request.params);
      const body = movementSchema.parse(request.body);
      const idempotencyKeyHeader = request.headers["idempotency-key"];
      const idempotencyKey =
        typeof idempotencyKeyHeader === "string" && idempotencyKeyHeader.trim().length > 0
          ? idempotencyKeyHeader.trim().slice(0, 120)
          : undefined;
      const data = await cashRegisterService.recordMovement(
        request.user!.tenantId,
        id,
        request.user!.tenantUserId,
        request.user!.role,
        { ...body, idempotencyKey }
      );
      return reply
        .status(201)
        .send(successResponse(data, "Movimentação de caixa registrada com sucesso."));
    }
  );

  // Fechamento Cego: permite encerrar turno mesmo com assinatura vencida
  app.post(
    "/cash-shifts/:id/close",
    {
      preHandler: [
        requireSubscriptionOrClosingOnly,
        requireRole(["admin", "gerente", "operador"]),
      ],
    },
    async (request) => {
      const { id } = idParamSchema.parse(request.params);
      const body = closeShiftSchema.parse(request.body);
      const data = await cashRegisterService.closeShift(
        request.user!.tenantId,
        id,
        request.user!.tenantUserId,
        request.user!.role,
        body
      );
      return successResponse(data, "Turno de caixa fechado com sucesso.");
    }
  );
}
