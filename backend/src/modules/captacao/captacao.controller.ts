import { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "../../shared/errors/app-error.js";
import { successResponse } from "../../shared/http/response.js";
import { captacaoService } from "./captacao.service.js";

const updateBonusConfigSchema = z.object({
  emailCaptureEnabled: z.boolean(),
  emailCaptureBonusPoints: z.number().int().min(0).max(1000),
  phoneCaptureEnabled: z.boolean(),
  phoneCaptureBonusPoints: z.number().int().min(0).max(1000),
  reviewCaptureEnabled: z.boolean(),
  reviewCaptureBonusPoints: z.number().int().min(0).max(1000),
  reviewCooldownDays: z.number().int().min(1).max(365),
  requirePurchaseBeforeBonus: z.boolean(),
});

const requestOtpSchema = z.object({
  tenantSlug: z.string().min(1).max(255),
  cpf: z.string().min(11).max(20),
  email: z.string().trim().email("E-mail inválido.").max(255),
  name: z.string().trim().min(2).max(120).optional(),
  lgpdConsent: z.boolean().optional(),
});

const verifyOtpSchema = z.object({
  tenantSlug: z.string().min(1).max(255),
  cpf: z.string().min(11).max(20),
  email: z.string().trim().email("E-mail inválido.").max(255),
  code: z.string().trim().regex(/^\d{6}$/, "O código deve conter exatamente 6 dígitos numéricos."),
});

const capturePhoneSchema = z.object({
  tenantSlug: z.string().min(1).max(255),
  cpf: z.string().min(11).max(20),
  phone: z.string().trim().min(10).max(25),
  whatsappOptIn: z.boolean(),
  smsOptIn: z.boolean().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  lgpdConsent: z.boolean().optional(),
});

const submitReviewSchema = z.object({
  tenantSlug: z.string().min(1).max(255),
  cpf: z.string().min(11).max(20),
  rating: z.number().int().min(1, "Nota mínima é 1 estrela.").max(5, "Nota máxima é 5 estrelas."),
  comment: z.string().trim().max(500).optional(),
  phone: z.string().trim().max(25).optional(),
  whatsappOptIn: z.boolean().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  lgpdConsent: z.boolean().optional(),
});

export class CaptacaoController {
  // ---------------------------------------------------------------------------
  // B2B Admin
  // ---------------------------------------------------------------------------

  async getBonusConfig(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = request.user?.tenantId;
    if (!tenantId) {
      throw new AppError("Tenant não identificado.", 401);
    }

    const config = await captacaoService.getBonusSettings(tenantId);
    return reply.send(successResponse(config));
  }

  async updateBonusConfig(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = request.user?.tenantId;
    if (!tenantId) {
      throw new AppError("Tenant não identificado.", 401);
    }

    const parsed = updateBonusConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message || "Dados de bônus inválidos.", 400);
    }

    const updated = await captacaoService.updateBonusSettings(
      tenantId,
      parsed.data,
      request.user?.authUserId,
      request.ip
    );

    return reply.send(successResponse(updated));
  }

  async listReviews(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = request.user?.tenantId;
    if (!tenantId) {
      throw new AppError("Tenant não identificado.", 401);
    }

    const querySchema = z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    });
    const parsedQuery = querySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      throw new AppError("Parâmetros de paginação inválidos.", 400);
    }

    const result = await captacaoService.listReviews(
      tenantId,
      parsedQuery.data.page,
      parsedQuery.data.limit
    );
    return reply.send(successResponse(result));
  }

  // ---------------------------------------------------------------------------
  // Público (B2C sem senha)
  // ---------------------------------------------------------------------------

  async getPublicBonusOffers(request: FastifyRequest, reply: FastifyReply) {
    const paramsSchema = z.object({
      slug: z.string().min(1).max(255),
    });
    const parsed = paramsSchema.safeParse(request.params);
    if (!parsed.success) {
      throw new AppError("Slug inválido.", 400);
    }

    const data = await captacaoService.getPublicBonusOffers(parsed.data.slug);
    return reply.send(successResponse(data));
  }

  async requestEmailOtp(request: FastifyRequest, reply: FastifyReply) {
    const parsed = requestOtpSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message || "Dados inválidos.", 400);
    }

    const result = await captacaoService.requestEmailOtp({
      ...parsed.data,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
    return reply.send(successResponse(result));
  }

  async verifyEmailOtp(request: FastifyRequest, reply: FastifyReply) {
    const parsed = verifyOtpSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message || "Código inválido.", 400);
    }

    const result = await captacaoService.verifyEmailOtp(parsed.data);
    return reply.send(successResponse(result));
  }

  async capturePhone(request: FastifyRequest, reply: FastifyReply) {
    const parsed = capturePhoneSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message || "Dados de telefone inválidos.", 400);
    }

    const result = await captacaoService.capturePhone({
      ...parsed.data,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
    return reply.send(successResponse(result));
  }

  async submitReview(request: FastifyRequest, reply: FastifyReply) {
    const parsed = submitReviewSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message || "Dados de avaliação inválidos.", 400);
    }

    const result = await captacaoService.submitReview({
      ...parsed.data,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
    return reply.status(201).send(successResponse(result));
  }
}

export const captacaoController = new CaptacaoController();
