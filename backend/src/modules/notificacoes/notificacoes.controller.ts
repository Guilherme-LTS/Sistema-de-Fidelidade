import { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { notificacoesService } from "./notificacoes.service.js";
import { verifyUnsubscribeToken } from "./unsubscribe-token.js";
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
  whatsappOptIn: z.boolean().optional(),
  smsOptIn: z.boolean().optional(),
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

  // Público LGPD 1-clique sem exigir login: GET renderiza confirmação (protege contra scanners de link)
  async renderUnsubscribeConfirm(request: FastifyRequest, reply: FastifyReply) {
    const rawQuery = (request.query || {}) as Record<string, unknown>;
    const token = typeof rawQuery.token === "string" ? rawQuery.token.trim() : "";

    if (!token || !verifyUnsubscribeToken(token)) {
      return reply.status(400).send({
        success: false,
        error: { message: "Token de descadastro inválido ou expirado.", code: "INVALID_TOKEN" },
      });
    }

    const safeTokenAttr = token.replace(/[^A-Za-z0-9._-]/g, "");

    return reply
      .type("text/html; charset=utf-8")
      .send(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Confirmar descadastro — Pontus</title>
</head>
<body style="margin:0;padding:32px 16px;background:#F4FAF6;font-family:Inter,system-ui,sans-serif;color:#0D1F16;">
  <div style="max-width:480px;margin:48px auto;background:#FFFFFF;border:1px solid #D1E3D8;border-radius:16px;padding:32px;text-align:center;">
    <div style="font-size:22px;font-weight:700;color:#006323;margin-bottom:16px;">Pont<span style="color:#E8762C;">us</span></div>
    <h1 style="font-size:20px;margin:0 0 12px 0;">Parar de receber e-mails promocionais?</h1>
    <p style="font-size:14px;line-height:1.6;color:#334E3E;margin:0 0 24px 0;">
      Clique no botão abaixo para confirmar que deseja cancelar o recebimento de campanhas promocionais pela plataforma Pontus.
    </p>
    <form method="POST" action="/public/notificacoes/unsubscribe">
      <input type="hidden" name="token" value="${safeTokenAttr}" />
      <button type="submit" style="background:#006323;color:#FFFFFF;border:none;border-radius:10px;padding:12px 24px;font-size:14px;font-weight:600;cursor:pointer;">
        Confirmar descadastro
      </button>
    </form>
  </div>
</body>
</html>`);
  }

  // POST efetua a mutação LGPD (compatível com form HTML, JSON e RFC 8058 List-Unsubscribe-Post)
  async unsubscribeByToken(request: FastifyRequest, reply: FastifyReply) {
    const tokenSchema = z.object({
      token: z.string().min(10, "Token de descadastro inválido."),
    });
    const rawQuery = (request.query || {}) as Record<string, unknown>;
    const rawBody = (request.body || {}) as Record<string, unknown>;
    const parsed = tokenSchema.safeParse({
      token: rawBody.token || rawQuery.token || "",
    });
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: { message: "Token de descadastro ausente ou inválido.", code: "INVALID_TOKEN" },
      });
    }

    const ok = await notificacoesService.unsubscribePromotionsByToken(parsed.data.token);
    if (!ok) {
      return reply.status(400).send({
        success: false,
        error: { message: "Token de descadastro inválido ou expirado.", code: "INVALID_TOKEN" },
      });
    }

    const accept = String(request.headers.accept || "");
    if (accept.includes("application/json")) {
      return reply.send(
        successResponse({ unsubscribed: true }, "Descadastro realizado com sucesso.")
      );
    }

    return reply
      .type("text/html; charset=utf-8")
      .send(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Descadastro confirmado — Pontus</title>
</head>
<body style="margin:0;padding:32px 16px;background:#F4FAF6;font-family:Inter,system-ui,sans-serif;color:#0D1F16;">
  <div style="max-width:480px;margin:48px auto;background:#FFFFFF;border:1px solid #D1E3D8;border-radius:16px;padding:32px;text-align:center;">
    <div style="font-size:22px;font-weight:700;color:#006323;margin-bottom:16px;">Pont<span style="color:#E8762C;">us</span></div>
    <h1 style="font-size:20px;margin:0 0 12px 0;">Descadastro confirmado</h1>
    <p style="font-size:14px;line-height:1.6;color:#334E3E;margin:0;">
      Você não receberá mais e-mails promocionais de campanhas da plataforma Pontus. Você ainda pode gerenciar suas preferências a qualquer momento em seu painel.
    </p>
  </div>
</body>
</html>`);
  }
}

export const notificacoesController = new NotificacoesController();
