import { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { successResponse } from "../../shared/http/response.js";
import { cashbackService } from "./cashback.service.js";

const settingsSchema = z.object({
  rateBps: z.number().int().min(10, "Taxa mínima: 0,1%.").max(5000, "Taxa máxima: 50%."),
  minPurchaseCents: z.number().int().min(0),
  gracePeriodDays: z.number().int().min(0).max(30),
  expirationDays: z.number().int().min(7, "Validade mínima: 7 dias.").max(365, "Validade máxima: 365 dias."),
  minRedemptionCents: z.number().int().min(0),
  minOrderForRedemptionCents: z.number().int().min(0),
  maxRedemptionPercentBps: z.number().int().min(500, "Teto mínimo: 5%.").max(10000, "Teto máximo: 100%."),
  earnOnRedemptionOrder: z.enum(["net_paid_only", "none"]),
  hybridEarnMode: z.enum(["both", "choose_at_checkout"]),
  allowCombinedRedemption: z.boolean(),
  requirePinAboveCents: z.number().int().positive().nullable(),
  expiringReminderDays: z.number().int().min(1).max(30),
  regulationNotes: z.string().max(4000).nullable().optional().transform((v) => v ?? null),
});

const orderSchema = z.object({
  document: z.string().min(11, "CPF é obrigatório."),
  grossOrderCents: z.number().int().positive("Valor da compra deve ser maior que zero."),
  redeemCents: z.number().int().min(0).optional(),
  earnBenefit: z.enum(["cashback", "points"]).optional(),
  externalOrderRef: z.string().max(120).nullable().optional(),
  idempotencyKey: z.string().max(120).nullable().optional(),
  pinCode: z.string().max(10).nullable().optional(),
  nome: z.string().max(255).optional(),
  lgpdConsentimento: z.boolean().optional(),
});

const pinRequestSchema = z.object({
  document: z.string().min(11, "CPF é obrigatório."),
});

const reverseSchema = z.object({
  reason: z.string().trim().min(5, "Informe o motivo (mínimo 5 caracteres).").max(500),
});

const adjustSchema = z.object({
  document: z.string().min(11, "CPF é obrigatório."),
  deltaCents: z.number().int().refine((v) => v !== 0, "O ajuste deve ser diferente de zero."),
  reason: z.string().trim().min(5, "Informe a justificativa (mínimo 5 caracteres).").max(500),
});

const ledgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  entryType: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

const metricsQuerySchema = z.object({
  period: z.coerce.number().int().min(1).max(365).default(30),
});

export class CashbackController {
  async getConfig(request: FastifyRequest, _reply: FastifyReply) {
    const data = await cashbackService.getSettings(request.user!.tenantId);
    return successResponse(data);
  }

  async updateConfig(request: FastifyRequest, _reply: FastifyReply) {
    const body = settingsSchema.parse(request.body);
    const data = await cashbackService.updateSettings(
      request.user!.tenantId,
      body,
      request.user!.authUserId,
      request.ip
    );
    return successResponse(data, "Configurações de cashback atualizadas com sucesso.");
  }

  async getWallet(request: FastifyRequest, _reply: FastifyReply) {
    const { cpf } = z.object({ cpf: z.string().min(1) }).parse(request.params);
    const data = await cashbackService.getCustomerWallet(request.user!.tenantId, cpf);
    return successResponse(data);
  }

  async requestPin(request: FastifyRequest, _reply: FastifyReply) {
    const body = pinRequestSchema.parse(request.body);
    const data = await cashbackService.requestRedemptionPin(request.user!.tenantId, body.document);
    return successResponse(data, "Código PIN enviado para o e-mail verificado do cliente.");
  }

  async processOrder(request: FastifyRequest, _reply: FastifyReply) {
    const body = orderSchema.parse(request.body);
    const data = await cashbackService.processOrder({
      tenantId: request.user!.tenantId,
      operatorId: request.user!.tenantUserId,
      authUserId: request.user!.authUserId,
      ...body,
      ipAddress: request.ip,
    });
    return successResponse(
      data,
      data.idempotentReplay ? "Operação já processada anteriormente." : "Movimentação registrada com sucesso."
    );
  }

  async listLedger(request: FastifyRequest, _reply: FastifyReply) {
    const query = ledgerQuerySchema.parse(request.query);
    const data = await cashbackService.listLedger(request.user!.tenantId, query);
    return successResponse(data);
  }

  async getMetrics(request: FastifyRequest, _reply: FastifyReply) {
    const query = metricsQuerySchema.parse(request.query);
    const data = await cashbackService.getRoiMetrics(request.user!.tenantId, query.period);
    return successResponse(data);
  }

  async reverseLot(request: FastifyRequest, _reply: FastifyReply) {
    const { id } = z.object({ id: z.string().uuid("ID de lote inválido.") }).parse(request.params);
    const body = reverseSchema.parse(request.body);
    const data = await cashbackService.reverseCreditLot(
      request.user!.tenantId,
      id,
      body.reason,
      request.user!.authUserId,
      request.ip
    );
    return successResponse(data, "Lote de cashback estornado com sucesso.");
  }

  async reverseRedemption(request: FastifyRequest, _reply: FastifyReply) {
    const { id } = z.object({ id: z.string().uuid("ID de resgate inválido.") }).parse(request.params);
    const body = reverseSchema.parse(request.body);
    const data = await cashbackService.reverseRedemption(
      request.user!.tenantId,
      id,
      body.reason,
      request.user!.authUserId,
      request.ip
    );
    return successResponse(data, "Resgate de cashback estornado e saldo restaurado com sucesso.");
  }

  async manualAdjust(request: FastifyRequest, _reply: FastifyReply) {
    const body = adjustSchema.parse(request.body);
    const data = await cashbackService.manualAdjust(request.user!.tenantId, {
      ...body,
      operatorId: request.user!.authUserId,
      ipAddress: request.ip,
    });
    return successResponse(data, "Ajuste manual de cashback realizado com sucesso.");
  }
}

export const cashbackController = new CashbackController();
