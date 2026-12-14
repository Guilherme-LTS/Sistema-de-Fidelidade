import { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { notificacoesService } from "./notificacoes.service.js";
import { successResponse } from "../../shared/http/response.js";
import { AppError } from "../../shared/errors/app-error.js";

const tenantSettingsSchema = z.object({
  pointsEarnedEnabled: z.boolean(),
  pointsEarnedEmail: z.boolean(),
  pointsEarnedTitle: z.string().trim().min(3, "Título muito curto").max(160),
  pointsEarnedBody: z.string().trim().min(5, "Mensagem muito curta").max(1000),
  rewardUnlockedEnabled: z.boolean(),
  rewardUnlockedEmail: z.boolean(),
  rewardUnlockedTitle: z.string().trim().min(3, "Título muito curto").max(160),
  rewardUnlockedBody: z.string().trim().min(5, "Mensagem muito curta").max(1000),
  rewardRedeemedEnabled: z.boolean(),
  rewardRedeemedEmail: z.boolean(),
  rewardRedeemedTitle: z.string().trim().min(3, "Título muito curto").max(160),
  rewardRedeemedBody: z.string().trim().min(5, "Mensagem muito curta").max(1000),
  pointsExpiringEnabled: z.boolean(),
  pointsExpiringEmail: z.boolean(),
  pointsExpiringDaysBefore: z.coerce.number().int().min(1).max(60),
  pointsExpiringTitle: z.string().trim().min(3, "Título muito curto").max(160),
  pointsExpiringBody: z.string().trim().min(5, "Mensagem muito curta").max(1000),
});

const sendCampaignSchema = z.object({
  title: z.string().trim().min(3, "Informe um título com pelo menos 3 caracteres.").max(160),
  message: z.string().trim().min(5, "Informe uma mensagem com pelo menos 5 caracteres.").max(1200),
  segment: z.enum(["all", "with_points", "active_30d", "inactive_30d"]),
  sendEmail: z.boolean().default(false),
  ctaLabel: z.string().trim().max(80).optional().nullable(),
});

const sendTestEmailSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(1200),
  ctaLabel: z.string().trim().max(80).optional().nullable(),
  badgeText: z.string().trim().max(60).optional(),
});

const consumerPreferencesSchema = z.object({
  inAppEnabled: z.boolean(),
  emailPointsEarned: z.boolean(),
  emailRewardUnlocked: z.boolean(),
  emailRewardRedeemed: z.boolean(),
  emailPointsExpiring: z.boolean(),
  emailPromotions: z.boolean(),
});

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const uuidParamSchema = z.object({
  id: z.string().uuid("ID de notificação inválido."),
});

export class NotificacoesController {
  // B2B Admin
  async getConfig(request: FastifyRequest, _reply: FastifyReply) {
    const data = await notificacoesService.getTenantSettings(request.user!.tenantId);
    return successResponse(data);
  }

  async updateConfig(request: FastifyRequest, _reply: FastifyReply) {
    const body = tenantSettingsSchema.parse(request.body);
    const data = await notificacoesService.updateTenantSettings(
      request.user!.tenantId,
      body,
      request.user!.authUserId,
      request.ip
    );
    return successResponse(data, "Configurações de notificações atualizadas com sucesso.");
  }

  async getSegmentStats(request: FastifyRequest, _reply: FastifyReply) {
    const data = await notificacoesService.getSegmentStats(request.user!.tenantId);
    return successResponse(data);
  }

  async listCampaigns(request: FastifyRequest, _reply: FastifyReply) {
    const data = await notificacoesService.listCampaigns(request.user!.tenantId);
    return successResponse(data);
  }

  async sendCampaign(request: FastifyRequest, reply: FastifyReply) {
    const body = sendCampaignSchema.parse(request.body);
    const campaign = await notificacoesService.sendCampaign(
      request.user!.tenantId,
      body,
      request.user!.authUserId,
      request.ip
    );
    return reply
      .status(201)
      .send(successResponse(campaign, "Campanha enviada com sucesso!"));
  }

  async sendTestEmail(request: FastifyRequest, _reply: FastifyReply) {
    const adminEmail = request.user?.email;
    if (!adminEmail) {
      throw new AppError("Sua conta não possui um e-mail cadastrado para receber o teste.", 400);
    }
    const body = sendTestEmailSchema.parse(request.body);
    const result = await notificacoesService.sendTestEmailToAdmin(
      request.user!.tenantId,
      adminEmail,
      body
    );
    return successResponse(result, `E-mail de teste enviado para ${adminEmail}.`);
  }

  // B2C Consumer
  async listConsumer(request: FastifyRequest, _reply: FastifyReply) {
    const { page, limit } = paginationQuerySchema.parse(request.query);
    const data = await notificacoesService.listConsumerNotifications(
      request.consumer!.authUserId,
      page,
      limit
    );
    return successResponse(data);
  }

  async markAsRead(request: FastifyRequest, _reply: FastifyReply) {
    const { id } = uuidParamSchema.parse(request.params);
    const data = await notificacoesService.markAsRead(request.consumer!.authUserId, id);
    return successResponse(data);
  }

  async markAllAsRead(request: FastifyRequest, _reply: FastifyReply) {
    await notificacoesService.markAllAsRead(request.consumer!.authUserId);
    return successResponse({ success: true }, "Todas as notificações foram marcadas como lidas.");
  }

  async getConsumerPreferences(request: FastifyRequest, _reply: FastifyReply) {
    const data = await notificacoesService.getConsumerPreferences(request.consumer!.authUserId);
    return successResponse(data);
  }

  async updateConsumerPreferences(request: FastifyRequest, _reply: FastifyReply) {
    const body = consumerPreferencesSchema.parse(request.body);
    const data = await notificacoesService.updateConsumerPreferences(
      request.consumer!.authUserId,
      body
    );
    return successResponse(data, "Preferências de notificação atualizadas.");
  }
}

export const notificacoesController = new NotificacoesController();
