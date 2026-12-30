import { whatsappAutorizadoSql } from "../clientes/whatsapp-cliente.service.js";
import { eq, and, desc, sql, isNull, gte, count } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import {
  tenants,
  customers,
  consumerProfiles,
  rewards,
  tenantNotificationSettings,
  consumerNotificationPreferences,
  notificationCampaigns,
  notifications,
  tenantCashbackSettings,
} from "../../infra/database/schema.js";
import { AppError, NotFoundError } from "../../shared/errors/app-error.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { EmailService } from "../../infra/email/email.service.js";
import { env } from "../../config/env.js";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  renderNotificationTemplate,
} from "./template-engine.js";
import { outboxService, type OutboxEnqueueItem } from "./outbox.service.js";
import { createUnsubscribeToken, verifyUnsubscribeToken } from "./unsubscribe-token.js";
import { formatCentsBrl } from "../cashback/cashback.calculator.js";

/** Liga o aviso de pontos ganhos ao lançamento, para ele sair se o lançamento for desfeito. */
export const chaveAvisoPontos = (transactionId: number) => `points-earned:${transactionId}`;

/** `dia` no formato AAAA-MM-DD: o mesmo prêmio só é avisado uma vez por dia. */
export const chaveAvisoPremio = (tenantId: string, rewardId: number, dia: string) =>
  `reward-unlocked:${tenantId}:${rewardId}:${dia}`;

/** Chave do e-mail na fila. Leva o cliente porque a chave é única no banco inteiro. */
export const chaveEmailNaFila = (consumerProfileId: string, dedupeKey: string) =>
  `${consumerProfileId}:${dedupeKey}:email`;

export type NotificationSegment = "all" | "with_points" | "active_30d" | "inactive_30d";

export type TenantNotificationSettingsInput = {
  pointsEarnedEnabled: boolean;
  pointsEarnedEmail: boolean;
  pointsEarnedTitle: string;
  pointsEarnedBody: string;
  rewardUnlockedEnabled: boolean;
  rewardUnlockedEmail: boolean;
  rewardUnlockedTitle: string;
  rewardUnlockedBody: string;
  rewardRedeemedEnabled: boolean;
  rewardRedeemedEmail: boolean;
  rewardRedeemedTitle: string;
  rewardRedeemedBody: string;
  pointsExpiringEnabled: boolean;
  pointsExpiringEmail: boolean;
  pointsExpiringDaysBefore: number;
  pointsExpiringTitle: string;
  pointsExpiringBody: string;
};

export type ConsumerPreferencesInput = {
  inAppEnabled: boolean;
  emailPointsEarned: boolean;
  emailRewardUnlocked: boolean;
  emailRewardRedeemed: boolean;
  emailPointsExpiring: boolean;
  emailPromotions: boolean;
  whatsappOptIn?: boolean;
  smsOptIn?: boolean;
};

export type SendCampaignInput = {
  title: string;
  message: string;
  segment: NotificationSegment;
  sendEmail: boolean;
  ctaLabel?: string | null;
};

const MAX_CAMPAIGNS_PER_24H = 5;

const DEFAULT_CONSUMER_PREFERENCES: ConsumerPreferencesInput = {
  inAppEnabled: true,
  emailPointsEarned: true,
  emailRewardUnlocked: true,
  emailRewardRedeemed: true,
  emailPointsExpiring: true,
  emailPromotions: true,
  whatsappOptIn: false,
  smsOptIn: false,
};

function getConsumerPortalBaseUrl(): string {
  // O portal do consumidor sempre vive em www.usepontus.com.br (no-op para localhost)
  return env.FRONTEND_URL.replace("://app.", "://www.");
}

function buildPublicUnsubscribeUrl(consumerProfileId: string): string {
  const configuredBase = env.API_BASE_URL?.replace(/\/$/, "");
  const apiBase =
    configuredBase ||
    (env.NODE_ENV === "production"
      ? "https://api.usepontus.com.br"
      : `http://localhost:${env.PORT}`);
  const token = createUnsubscribeToken(consumerProfileId);
  return `${apiBase}/public/notificacoes/unsubscribe?token=${encodeURIComponent(token)}`;
}

function getIsoYearWeek(date: Date): string {
  const temp = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((temp.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export class NotificacoesService {
  // ---------------------------------------------------------------------------
  // B2B: Configurações de Notificações Automáticas do Restaurante
  // ---------------------------------------------------------------------------

  async getTenantSettings(tenantId: string): Promise<TenantNotificationSettingsInput> {
    const existing = await db.query.tenantNotificationSettings.findFirst({
      where: eq(tenantNotificationSettings.tenantId, tenantId),
    });

    if (!existing) {
      return { ...DEFAULT_NOTIFICATION_SETTINGS };
    }

    return {
      pointsEarnedEnabled: existing.pointsEarnedEnabled,
      pointsEarnedEmail: existing.pointsEarnedEmail,
      pointsEarnedTitle: existing.pointsEarnedTitle,
      pointsEarnedBody: existing.pointsEarnedBody,
      rewardUnlockedEnabled: existing.rewardUnlockedEnabled,
      rewardUnlockedEmail: existing.rewardUnlockedEmail,
      rewardUnlockedTitle: existing.rewardUnlockedTitle,
      rewardUnlockedBody: existing.rewardUnlockedBody,
      rewardRedeemedEnabled: existing.rewardRedeemedEnabled,
      rewardRedeemedEmail: existing.rewardRedeemedEmail,
      rewardRedeemedTitle: existing.rewardRedeemedTitle,
      rewardRedeemedBody: existing.rewardRedeemedBody,
      pointsExpiringEnabled: existing.pointsExpiringEnabled,
      pointsExpiringEmail: existing.pointsExpiringEmail,
      pointsExpiringDaysBefore: existing.pointsExpiringDaysBefore,
      pointsExpiringTitle: existing.pointsExpiringTitle,
      pointsExpiringBody: existing.pointsExpiringBody,
    };
  }

  async updateTenantSettings(
    tenantId: string,
    input: TenantNotificationSettingsInput,
    operatorId?: string,
    ipAddress?: string
  ): Promise<TenantNotificationSettingsInput> {
    const now = new Date().toISOString();

    await db
      .insert(tenantNotificationSettings)
      .values({
        tenantId,
        ...input,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: tenantNotificationSettings.tenantId,
        set: {
          ...input,
          updatedAt: now,
        },
      });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_NOTIFICATION_CONFIG",
      entityType: "NOTIFICATION_SETTINGS",
      entityId: tenantId,
      metadata: {
        pointsEarnedEnabled: input.pointsEarnedEnabled,
        rewardUnlockedEnabled: input.rewardUnlockedEnabled,
        rewardRedeemedEnabled: input.rewardRedeemedEnabled,
        pointsExpiringEnabled: input.pointsExpiringEnabled,
        pointsExpiringDaysBefore: input.pointsExpiringDaysBefore,
      },
      ipAddress,
    });

    return input;
  }

  // ---------------------------------------------------------------------------
  // B2B: Campanhas Personalizadas & Segmentação
  // ---------------------------------------------------------------------------

  private async resolveSegmentRecipients(tenantId: string, segment: NotificationSegment) {
    const nowIso = new Date().toISOString();
    const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const segmentFilter =
      segment === "with_points"
        ? sql`WHERE pontos_disponiveis > 0`
        : segment === "active_30d"
          ? sql`WHERE COALESCE(is_active_30d, false) = true`
          : segment === "inactive_30d"
            ? sql`WHERE COALESCE(is_active_30d, false) = false`
            : sql``;

    const res = await db.execute<{
      consumer_profile_id: string;
      auth_user_id: string | null;
      contact_email: string | null;
      email_opt_in: boolean;
      name: string | null;
      pontos_disponiveis: number;
    }>(sql`
      WITH customer_balances AS (
        SELECT
          cp.id AS consumer_profile_id,
          cp.auth_user_id,
          cp.contact_email,
          cp.email_opt_in,
          cp.name,
          COALESCE(SUM(CASE
            WHEN tr.available_at <= ${nowIso}::timestamptz AND tr.expires_at > ${nowIso}::timestamptz
            THEN tr.remaining_points ELSE 0
          END), 0)::int AS pontos_disponiveis,
          BOOL_OR(tr.created_at >= ${thirtyDaysAgoIso}::timestamptz) AS is_active_30d
        FROM customers c
        INNER JOIN consumer_profiles cp ON c.consumer_profile_id = cp.id
        LEFT JOIN transactions tr ON tr.customer_id = c.id AND tr.tenant_id = ${tenantId}
        WHERE c.tenant_id = ${tenantId}
          AND c.deleted_at IS NULL
          AND cp.deleted_at IS NULL
        GROUP BY cp.id, cp.auth_user_id, cp.contact_email, cp.email_opt_in, cp.name
      )
      SELECT
        consumer_profile_id,
        auth_user_id,
        contact_email,
        email_opt_in,
        name,
        pontos_disponiveis
      FROM customer_balances
      ${segmentFilter}
    `);

    return res.rows;
  }

  private async fetchEmailsByAuthUserIds(authUserIds: string[]): Promise<Map<string, string>> {
    const emailMap = new Map<string, string>();
    const uniqueIds = Array.from(new Set(authUserIds.filter(Boolean)));
    if (uniqueIds.length === 0) return emailMap;

    try {
      const res = await db.execute<{ id: string; email: string | null }>(
        sql`SELECT id, email FROM auth.users WHERE id IN (${sql.join(
          uniqueIds.map((uid) => sql`${uid}::uuid`),
          sql`, `
        )})`
      );
      for (const row of res.rows) {
        if (row.email) {
          emailMap.set(row.id, row.email);
        }
      }
    } catch (err) {
      console.error("[Notificacoes] Falha ao consultar e-mails em auth.users:", err);
    }
    return emailMap;
  }

  async getSegmentStats(tenantId: string) {
    const nowIso = new Date().toISOString();
    const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const { rows } = await db.execute<{
      all_count: number;
      with_points_count: number;
      active_30d_count: number;
      inactive_30d_count: number;
      with_email_count: number;
      with_whatsapp_count: number;
    }>(sql`
      WITH customer_summary AS (
        SELECT
          c.id,
          (
            (cp.contact_email IS NOT NULL OR cp.auth_user_id IS NOT NULL)
            AND COALESCE(
              cnp.email_promotions,
              CASE WHEN cp.auth_user_id IS NULL THEN cp.email_opt_in ELSE true END
            ) = true
          ) AS has_email,
          (${whatsappAutorizadoSql("c", "cp")} IS NOT NULL) AS has_whatsapp,
          COALESCE(SUM(CASE
            WHEN tr.available_at <= ${nowIso}::timestamptz AND tr.expires_at > ${nowIso}::timestamptz
            THEN tr.remaining_points ELSE 0
          END), 0)::int AS pontos_disponiveis,
          BOOL_OR(tr.created_at >= ${thirtyDaysAgoIso}::timestamptz) AS is_active_30d
        FROM customers c
        INNER JOIN consumer_profiles cp ON c.consumer_profile_id = cp.id
        LEFT JOIN consumer_notification_preferences cnp ON cnp.consumer_profile_id = cp.id
        LEFT JOIN transactions tr ON tr.customer_id = c.id AND tr.tenant_id = ${tenantId}
        WHERE c.tenant_id = ${tenantId}
          AND c.deleted_at IS NULL
          AND cp.deleted_at IS NULL
        GROUP BY c.id, cp.contact_email, cp.auth_user_id, cp.email_opt_in, cnp.email_promotions, cp.phone, cp.whatsapp_opt_in
      )
      SELECT
        COUNT(*)::int AS all_count,
        COUNT(*) FILTER (WHERE pontos_disponiveis > 0)::int AS with_points_count,
        COUNT(*) FILTER (WHERE COALESCE(is_active_30d, false) = true)::int AS active_30d_count,
        COUNT(*) FILTER (WHERE COALESCE(is_active_30d, false) = false)::int AS inactive_30d_count,
        COUNT(*) FILTER (WHERE has_email)::int AS with_email_count,
        COUNT(*) FILTER (WHERE has_whatsapp)::int AS with_whatsapp_count
      FROM customer_summary
    `);

    const stats = rows[0];
    const totalCustomers = stats?.all_count ?? 0;
    return {
      all: totalCustomers,
      with_points: stats?.with_points_count ?? 0,
      active_30d: stats?.active_30d_count ?? 0,
      inactive_30d: stats?.inactive_30d_count ?? 0,
      reach: {
        totalCustomers,
        withEmail: stats?.with_email_count ?? 0,
        withPhoneWhatsapp: stats?.with_whatsapp_count ?? 0,
      },
    };
  }

  async listCampaigns(tenantId: string) {
    return db
      .select()
      .from(notificationCampaigns)
      .where(eq(notificationCampaigns.tenantId, tenantId))
      .orderBy(desc(notificationCampaigns.createdAt))
      .limit(30);
  }

  async sendCampaign(
    tenantId: string,
    input: SendCampaignInput,
    operatorId?: string,
    ipAddress?: string
  ) {
    // Anti-spam: limite de 5 campanhas por tenant nas últimas 24h
    const last24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [{ totalRecent }] = await db
      .select({ totalRecent: count() })
      .from(notificationCampaigns)
      .where(
        and(
          eq(notificationCampaigns.tenantId, tenantId),
          gte(notificationCampaigns.createdAt, last24hIso)
        )
      );

    if (totalRecent >= MAX_CAMPAIGNS_PER_24H) {
      throw new AppError(
        `Limite diário atingido. Você pode enviar no máximo ${MAX_CAMPAIGNS_PER_24H} campanhas personalizadas a cada 24 horas.`,
        429
      );
    }

    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
      columns: { id: true, name: true, slug: true, logoUrl: true, pointName: true },
    });

    if (!tenant) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    const recipients = await this.resolveSegmentRecipients(tenantId, input.segment);
    if (recipients.length === 0) {
      throw new AppError("Nenhum cliente encontrado no segmento selecionado.", 400);
    }

    const profileIds = recipients.map((r) => r.consumer_profile_id);
    const prefsRows = await db
      .select()
      .from(consumerNotificationPreferences)
      .where(sql`${consumerNotificationPreferences.consumerProfileId} IN (${sql.join(
        profileIds.map((pid) => sql`${pid}::uuid`),
        sql`, `
      )})`);

    const prefsMap = new Map(prefsRows.map((p) => [p.consumerProfileId, p]));

    const [campaign] = await db
      .insert(notificationCampaigns)
      .values({
        tenantId,
        createdBy: operatorId || null,
        title: input.title,
        message: input.message,
        segment: input.segment,
        sendEmail: input.sendEmail,
        ctaLabel: input.ctaLabel?.trim() || null,
        recipientsCount: recipients.length,
        inAppSentCount: 0,
        emailSentCount: 0,
        // Inicia como 'queued' quando há envio de e-mail para evitar race condition com o worker cron
        status: input.sendEmail ? "queued" : "sent",
      })
      .returning();

    const baseUrl = getConsumerPortalBaseUrl();
    const ctaUrl = tenant.slug ? `${baseUrl}/painel/${tenant.slug}` : `${baseUrl}/painel`;

    const notificationsToInsert: Array<typeof notifications.$inferInsert> = [];
    const emailJobs: Array<{
      consumerProfileId: string;
      authUserId: string | null;
      contactEmail: string | null;
      title: string;
      body: string;
      preferencesUrl: string;
    }> = [];

    for (const r of recipients) {
      const pref = prefsMap.get(r.consumer_profile_id);
      const allowInApp = pref ? pref.inAppEnabled : true;
      const allowEmail = pref
        ? pref.emailPromotions
        : r.auth_user_id
          ? true
          : r.email_opt_in;

      const vars = {
        nome: r.name,
        saldo: r.pontos_disponiveis,
        pontos: r.pontos_disponiveis,
        moeda: tenant.pointName || "pontos",
        restaurante: tenant.name,
      };

      const renderedTitle = renderNotificationTemplate(input.title, vars).slice(0, 200);
      const renderedBody = renderNotificationTemplate(input.message, vars);

      if (allowInApp) {
        notificationsToInsert.push({
          tenantId,
          consumerProfileId: r.consumer_profile_id,
          campaignId: campaign.id,
          type: "CUSTOM_CAMPAIGN",
          title: renderedTitle,
          body: renderedBody,
          metadata: {
            tenantSlug: tenant.slug,
            tenantName: tenant.name,
            tenantLogo: tenant.logoUrl,
            ctaLabel: input.ctaLabel?.trim() || null,
          },
          isRead: false,
          emailSent: false,
        });
      }

      if (input.sendEmail && allowEmail && (r.contact_email || r.auth_user_id)) {
        emailJobs.push({
          consumerProfileId: r.consumer_profile_id,
          authUserId: r.auth_user_id,
          contactEmail: r.contact_email,
          title: renderedTitle,
          body: renderedBody,
          preferencesUrl: r.auth_user_id
            ? `${baseUrl}/perfil`
            : buildPublicUnsubscribeUrl(r.consumer_profile_id),
        });
      }
    }

    // Bulk insert das notificações in-app
    const notificationIdByProfile = new Map<string, string>();
    if (notificationsToInsert.length > 0) {
      const insertedNotifs = await db
        .insert(notifications)
        .values(notificationsToInsert)
        .returning({
          id: notifications.id,
          consumerProfileId: notifications.consumerProfileId,
        });
      for (const n of insertedNotifs) {
        notificationIdByProfile.set(n.consumerProfileId, n.id);
      }
    }

    // Enfileira e-mails no Outbox Transacional (suporta qualquer volume; cron drena lotes restantes)
    let emailSentCount = 0;
    let hasQueuedEmails = false;
    if (emailJobs.length > 0) {
      const authIdsToLookup = emailJobs
        .filter((j) => !j.contactEmail && j.authUserId)
        .map((j) => j.authUserId as string);
      const emailMap = await this.fetchEmailsByAuthUserIds(authIdsToLookup);

      const outboxItems: OutboxEnqueueItem[] = [];
      for (const job of emailJobs) {
        const to = job.contactEmail || (job.authUserId ? emailMap.get(job.authUserId) : undefined);
        if (!to) continue;
        outboxItems.push({
          tenantId,
          consumerProfileId: job.consumerProfileId,
          campaignId: campaign.id,
          notificationId: notificationIdByProfile.get(job.consumerProfileId) || null,
          channel: "email",
          recipientAddress: to,
          subject: job.title,
          dedupeKey: `campaign:${campaign.id}:${job.consumerProfileId}:email`,
          payload: {
            templateParams: {
              tenantName: tenant.name,
              badgeText: "Novidade para você",
              title: job.title,
              body: job.body,
              ctaLabel: input.ctaLabel?.trim() || "Acessar meus benefícios",
              ctaUrl,
              preferencesUrl: job.preferencesUrl,
              accentColor: "accent" as const,
            },
          },
        });
      }

      if (outboxItems.length > 0) {
        hasQueuedEmails = true;
        await outboxService.enqueue(outboxItems);
        if (env.NODE_ENV !== "test") {
          const outboxRes = await outboxService.processPendingBatch({
            limit: 100,
            campaignId: campaign.id,
          });
          emailSentCount = outboxRes.sent;
        }
      }
    }

    // Não sobrescreve status='queued' após processPendingBatch para evitar race condition com o worker cron;
    // apenas finaliza como 'sent' caso nenhum e-mail tenha sido efetivamente enfileirado no outbox.
    const [updatedCampaign] = await db
      .update(notificationCampaigns)
      .set({
        inAppSentCount: notificationsToInsert.length,
        ...(!hasQueuedEmails && campaign.status === "queued" ? { status: "sent" } : {}),
      })
      .where(eq(notificationCampaigns.id, campaign.id))
      .returning();

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "SEND_NOTIFICATION_CAMPAIGN",
      entityType: "NOTIFICATION_CAMPAIGN",
      entityId: campaign.id,
      metadata: {
        title: input.title,
        segment: input.segment,
        recipientsCount: recipients.length,
        inAppSentCount: notificationsToInsert.length,
        emailSentCount,
      },
      ipAddress,
    });

    return updatedCampaign;
  }

  async sendTestEmailToAdmin(
    tenantId: string,
    adminEmail: string,
    payload: { title: string; body: string; ctaLabel?: string | null; badgeText?: string }
  ) {
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
      columns: { name: true, slug: true, pointName: true },
    });

    if (!tenant) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    const vars = {
      nome: "Maria",
      pontos: 25,
      saldo: 120,
      moeda: tenant.pointName || "pontos",
      restaurante: tenant.name,
      premio: "Sobremesa Especial",
      dias: 7,
    };

    const renderedTitle = renderNotificationTemplate(payload.title, vars);
    const renderedBody = renderNotificationTemplate(payload.body, vars);
    const baseUrl = getConsumerPortalBaseUrl();
    const ctaUrl = tenant.slug ? `${baseUrl}/painel/${tenant.slug}` : `${baseUrl}/painel`;

    const sent = await EmailService.getInstance().sendConsumerNotification(
      adminEmail,
      `[Teste] ${renderedTitle}`,
      {
        tenantName: tenant.name,
        badgeText: payload.badgeText || "Prévia de Notificação",
        title: renderedTitle,
        body: renderedBody,
        ctaLabel: payload.ctaLabel?.trim() || "Ver meus pontos",
        ctaUrl,
        preferencesUrl: `${baseUrl}/perfil`,
        accentColor: "primary",
      }
    );

    if (!sent && env.NODE_ENV !== "test") {
      throw new AppError("Não foi possível enviar o e-mail de teste pelo Resend. Verifique a RESEND_API_KEY e o domínio.", 502);
    }

    return { sentTo: adminEmail, renderedTitle, renderedBody };
  }

  // ---------------------------------------------------------------------------
  // B2C: Inbox e Preferências LGPD do Consumidor
  // ---------------------------------------------------------------------------

  private async getConsumerProfileByAuthId(authUserId: string) {
    const [profile] = await db
      .select()
      .from(consumerProfiles)
      .where(and(eq(consumerProfiles.authUserId, authUserId), isNull(consumerProfiles.deletedAt)))
      .limit(1);

    if (!profile) {
      throw new NotFoundError("Perfil de consumidor não encontrado.");
    }
    return profile;
  }

  async listConsumerNotifications(authUserId: string, page = 1, limit = 20) {
    const profile = await this.getConsumerProfileByAuthId(authUserId);
    const offset = (page - 1) * limit;

    const [items, [{ unreadCount }], [{ total }]] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(eq(notifications.consumerProfileId, profile.id))
        .orderBy(desc(notifications.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ unreadCount: count() })
        .from(notifications)
        .where(
          and(
            eq(notifications.consumerProfileId, profile.id),
            eq(notifications.isRead, false)
          )
        ),
      db
        .select({ total: count() })
        .from(notifications)
        .where(eq(notifications.consumerProfileId, profile.id)),
    ]);

    return {
      items,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async markAsRead(authUserId: string, notificationId: string) {
    const profile = await this.getConsumerProfileByAuthId(authUserId);
    const now = new Date().toISOString();

    const [updated] = await db
      .update(notifications)
      .set({ isRead: true, readAt: now })
      .where(
        and(
          eq(notifications.id, notificationId),
          eq(notifications.consumerProfileId, profile.id)
        )
      )
      .returning();

    if (!updated) {
      throw new NotFoundError("Notificação não encontrada.");
    }

    return updated;
  }

  async markAllAsRead(authUserId: string) {
    const profile = await this.getConsumerProfileByAuthId(authUserId);
    const now = new Date().toISOString();

    await db
      .update(notifications)
      .set({ isRead: true, readAt: now })
      .where(
        and(
          eq(notifications.consumerProfileId, profile.id),
          eq(notifications.isRead, false)
        )
      );

    return { success: true };
  }

  async getConsumerPreferences(authUserId: string): Promise<ConsumerPreferencesInput> {
    const profile = await this.getConsumerProfileByAuthId(authUserId);
    const existing = await db.query.consumerNotificationPreferences.findFirst({
      where: eq(consumerNotificationPreferences.consumerProfileId, profile.id),
    });

    if (!existing) {
      return {
        ...DEFAULT_CONSUMER_PREFERENCES,
        whatsappOptIn: Boolean(profile.whatsappOptIn),
        smsOptIn: Boolean(profile.smsOptIn),
      };
    }

    return {
      inAppEnabled: existing.inAppEnabled,
      emailPointsEarned: existing.emailPointsEarned,
      emailRewardUnlocked: existing.emailRewardUnlocked,
      emailRewardRedeemed: existing.emailRewardRedeemed,
      emailPointsExpiring: existing.emailPointsExpiring,
      emailPromotions: existing.emailPromotions,
      whatsappOptIn: Boolean(profile.whatsappOptIn),
      smsOptIn: Boolean(profile.smsOptIn),
    };
  }

  async updateConsumerPreferences(
    authUserId: string,
    input: ConsumerPreferencesInput
  ): Promise<ConsumerPreferencesInput> {
    const profile = await this.getConsumerProfileByAuthId(authUserId);
    const now = new Date().toISOString();

    const { whatsappOptIn, smsOptIn, ...emailInAppPrefs } = input;

    await db
      .insert(consumerNotificationPreferences)
      .values({
        consumerProfileId: profile.id,
        ...emailInAppPrefs,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: consumerNotificationPreferences.consumerProfileId,
        set: {
          ...emailInAppPrefs,
          updatedAt: now,
        },
      });

    if (typeof whatsappOptIn === "boolean" || typeof smsOptIn === "boolean") {
      await db
        .update(consumerProfiles)
        .set({
          ...(typeof whatsappOptIn === "boolean"
            ? {
                whatsappOptIn,
                whatsappOptInAt: whatsappOptIn ? now : null,
              }
            : {}),
          ...(typeof smsOptIn === "boolean" ? { smsOptIn } : {}),
          updatedAt: now,
        })
        .where(eq(consumerProfiles.id, profile.id));
    }

    return {
      ...emailInAppPrefs,
      whatsappOptIn:
        typeof whatsappOptIn === "boolean" ? whatsappOptIn : Boolean(profile.whatsappOptIn),
      smsOptIn: typeof smsOptIn === "boolean" ? smsOptIn : Boolean(profile.smsOptIn),
    };
  }

  async unsubscribePromotionsByToken(token: string): Promise<boolean> {
    const consumerProfileId = verifyUnsubscribeToken(token);
    if (!consumerProfileId) {
      return false;
    }

    const [profile] = await db
      .select({ id: consumerProfiles.id })
      .from(consumerProfiles)
      .where(and(eq(consumerProfiles.id, consumerProfileId), isNull(consumerProfiles.deletedAt)))
      .limit(1);

    if (!profile) {
      return false;
    }

    const now = new Date().toISOString();
    await Promise.all([
      db
        .insert(consumerNotificationPreferences)
        .values({
          consumerProfileId: profile.id,
          inAppEnabled: DEFAULT_CONSUMER_PREFERENCES.inAppEnabled,
          emailPointsEarned: DEFAULT_CONSUMER_PREFERENCES.emailPointsEarned,
          emailRewardUnlocked: DEFAULT_CONSUMER_PREFERENCES.emailRewardUnlocked,
          emailRewardRedeemed: DEFAULT_CONSUMER_PREFERENCES.emailRewardRedeemed,
          emailPointsExpiring: DEFAULT_CONSUMER_PREFERENCES.emailPointsExpiring,
          emailPromotions: false,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: consumerNotificationPreferences.consumerProfileId,
          set: {
            emailPromotions: false,
            updatedAt: now,
          },
        }),
      db
        .update(consumerProfiles)
        .set({ emailOptIn: false, updatedAt: now })
        .where(eq(consumerProfiles.id, profile.id)),
    ]);

    return true;
  }

  // ---------------------------------------------------------------------------
  // Gatilhos Automáticos (Non-blocking: chamados por Transações, Resgates e Cron)
  // ---------------------------------------------------------------------------

  private async dispatchSingleNotification(params: {
    tenantId: string;
    tenantName: string;
    tenantSlug: string | null;
    tenantLogo: string | null;
    consumerProfileId: string;
    authUserId: string | null;
    contactEmail?: string | null;
    type:
      | "POINTS_EARNED"
      | "REWARD_UNLOCKED"
      | "REWARD_REDEEMED"
      | "POINTS_EXPIRING"
      | "CASHBACK_EARNED"
      | "CASHBACK_REDEEMED"
      | "CASHBACK_EXPIRING"
      | "CASHBACK_REVERSED";
    title: string;
    body: string;
    badgeText: string;
    accentColor: "primary" | "accent";
    shouldSendInApp: boolean;
    shouldSendEmail: boolean;
    flushInline?: boolean;
    dedupeKey?: string;
    metadataExtra?: { points?: number; rewardName?: string; amountCents?: number; balanceCents?: number };
  }) {
    let createdId: string | null = null;

    if (params.shouldSendInApp) {
      const inserted = await db
        .insert(notifications)
        .values({
          tenantId: params.tenantId,
          consumerProfileId: params.consumerProfileId,
          type: params.type,
          title: params.title.slice(0, 200),
          body: params.body,
          dedupeKey: params.dedupeKey || null,
          metadata: {
            tenantSlug: params.tenantSlug,
            tenantName: params.tenantName,
            tenantLogo: params.tenantLogo,
            ...params.metadataExtra,
          },
          isRead: false,
          emailSent: false,
        })
        .onConflictDoNothing()
        .returning({ id: notifications.id });

      if (params.dedupeKey && inserted.length === 0) {
        // Já disparado anteriormente para essa chave de idempotência
        return { inserted: false, emailSent: false, outboxId: null as string | null };
      }

      createdId = inserted[0]?.id || null;
    }

    let emailSent = false;
    let outboxId: string | null = null;
    if (params.shouldSendEmail && (params.contactEmail || params.authUserId)) {
      let to: string | undefined = params.contactEmail || undefined;
      if (!to && params.authUserId) {
        const emailMap = await this.fetchEmailsByAuthUserIds([params.authUserId]);
        to = emailMap.get(params.authUserId);
      }
      if (to) {
        const baseUrl = getConsumerPortalBaseUrl();
        const ctaUrl = params.tenantSlug
          ? `${baseUrl}/painel/${params.tenantSlug}`
          : `${baseUrl}/painel`;
        const preferencesUrl = params.authUserId
          ? `${baseUrl}/perfil`
          : buildPublicUnsubscribeUrl(params.consumerProfileId);

        const insertedIds = await outboxService.enqueueReturningIds([
          {
            tenantId: params.tenantId,
            consumerProfileId: params.consumerProfileId,
            notificationId: createdId,
            channel: "email",
            recipientAddress: to,
            subject: params.title,
            // Escopo obrigatório por consumerProfileId (idx_notification_outbox_dedupe_unique é global)
            dedupeKey: params.dedupeKey
              ? chaveEmailNaFila(params.consumerProfileId, params.dedupeKey)
              : null,
            payload: {
              templateParams: {
                tenantName: params.tenantName,
                badgeText: params.badgeText,
                title: params.title,
                body: params.body,
                ctaLabel: "Ver no meu painel",
                ctaUrl,
                preferencesUrl,
                accentColor: params.accentColor,
              },
            },
          },
        ]);

        outboxId = insertedIds[0] || null;

        if (insertedIds.length > 0 && params.flushInline !== false && env.NODE_ENV !== "test") {
          const batchRes = await outboxService.processPendingBatch({
            limit: insertedIds.length,
            ids: insertedIds,
          });
          emailSent = batchRes.sent > 0;
        }
      }
    }

    return { inserted: Boolean(createdId), emailSent, outboxId };
  }

  async notifyPointsEarned(input: {
    tenantId: string;
    customerId: number;
    pointsEarned: number;
    transactionId?: number;
  }) {
    const [tenant, settings, customerRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, input.tenantId),
        columns: { id: true, name: true, slug: true, logoUrl: true, pointName: true },
      }),
      this.getTenantSettings(input.tenantId),
      db
        .select({
          customerId: customers.id,
          profileId: consumerProfiles.id,
          authUserId: consumerProfiles.authUserId,
          contactEmail: consumerProfiles.contactEmail,
          name: consumerProfiles.name,
        })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, input.tenantId)))
        .limit(1),
    ]);

    const customer = customerRow[0];
    if (!tenant || !customer) return;

    const pref = await db.query.consumerNotificationPreferences.findFirst({
      where: eq(consumerNotificationPreferences.consumerProfileId, customer.profileId),
    });

    const allowInApp = pref ? pref.inAppEnabled : true;
    const nowIso = new Date().toISOString();

    const { rows: balanceRows } = await db.execute<{ saldo: number }>(sql`
      SELECT COALESCE(SUM(remaining_points), 0)::int AS saldo
      FROM transactions
      WHERE customer_id = ${customer.customerId}
        AND tenant_id = ${tenant.id}
        AND available_at <= ${nowIso}::timestamptz
        AND expires_at > ${nowIso}::timestamptz
        AND remaining_points > 0
    `);
    const currentBalance = balanceRows[0]?.saldo || 0;
    const previousBalance = Math.max(0, currentBalance - input.pointsEarned);
    const moeda = tenant.pointName || "pontos";

    // 1. Notificação de Pontos Ganhos
    if (settings.pointsEarnedEnabled) {
      const vars = {
        nome: customer.name,
        pontos: input.pointsEarned,
        saldo: currentBalance,
        moeda,
        restaurante: tenant.name,
      };
      const title = renderNotificationTemplate(settings.pointsEarnedTitle, vars);
      const body = renderNotificationTemplate(settings.pointsEarnedBody, vars);
      const allowEmail = settings.pointsEarnedEmail && (pref ? pref.emailPointsEarned : true);

      await this.dispatchSingleNotification({
        tenantId: tenant.id,
        tenantName: tenant.name,
        tenantSlug: tenant.slug,
        tenantLogo: tenant.logoUrl,
        consumerProfileId: customer.profileId,
        authUserId: customer.authUserId,
        contactEmail: customer.contactEmail,
        type: "POINTS_EARNED",
        title,
        body,
        badgeText: "Pontos creditados",
        accentColor: "primary",
        shouldSendInApp: allowInApp,
        shouldSendEmail: allowEmail,
        dedupeKey: input.transactionId ? chaveAvisoPontos(input.transactionId) : undefined,
        metadataExtra: { points: input.pointsEarned },
      });
    }

    // 2. Notificação de Prêmio Recém-Desbloqueado
    if (settings.rewardUnlockedEnabled && currentBalance > previousBalance) {
      const activeRewards = await db
        .select({ id: rewards.id, name: rewards.name, pointsCost: rewards.pointsCost })
        .from(rewards)
        .where(
          and(
            eq(rewards.tenantId, tenant.id),
            eq(rewards.isActive, true),
            isNull(rewards.deletedAt)
          )
        );

      const newlyUnlocked = activeRewards
        .filter((r) => r.pointsCost > previousBalance && r.pointsCost <= currentBalance)
        .sort((a, b) => b.pointsCost - a.pointsCost)[0];

      if (newlyUnlocked) {
        const todayStr = nowIso.slice(0, 10);
        const vars = {
          nome: customer.name,
          pontos: newlyUnlocked.pointsCost,
          saldo: currentBalance,
          moeda,
          restaurante: tenant.name,
          premio: newlyUnlocked.name,
        };
        const title = renderNotificationTemplate(settings.rewardUnlockedTitle, vars);
        const body = renderNotificationTemplate(settings.rewardUnlockedBody, vars);
        const allowEmail = settings.rewardUnlockedEmail && (pref ? pref.emailRewardUnlocked : true);

        await this.dispatchSingleNotification({
          tenantId: tenant.id,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          tenantLogo: tenant.logoUrl,
          consumerProfileId: customer.profileId,
          authUserId: customer.authUserId,
          contactEmail: customer.contactEmail,
          type: "REWARD_UNLOCKED",
          title,
          body,
          badgeText: "Prêmio desbloqueado!",
          accentColor: "accent",
          shouldSendInApp: allowInApp,
          shouldSendEmail: allowEmail,
          dedupeKey: chaveAvisoPremio(tenant.id, newlyUnlocked.id, todayStr),
          metadataExtra: { rewardName: newlyUnlocked.name, points: newlyUnlocked.pointsCost },
        });
      }
    }
  }

  async notifyRewardRedeemed(input: {
    tenantId: string;
    customerId: number;
    rewardName: string;
    pointsSpent: number;
  }) {
    const [tenant, settings, customerRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, input.tenantId),
        columns: { id: true, name: true, slug: true, logoUrl: true, pointName: true },
      }),
      this.getTenantSettings(input.tenantId),
      db
        .select({
          profileId: consumerProfiles.id,
          authUserId: consumerProfiles.authUserId,
          contactEmail: consumerProfiles.contactEmail,
          name: consumerProfiles.name,
        })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, input.tenantId)))
        .limit(1),
    ]);

    const customer = customerRow[0];
    if (!tenant || !customer || !settings.rewardRedeemedEnabled) return;

    const pref = await db.query.consumerNotificationPreferences.findFirst({
      where: eq(consumerNotificationPreferences.consumerProfileId, customer.profileId),
    });

    const allowInApp = pref ? pref.inAppEnabled : true;
    const allowEmail = settings.rewardRedeemedEmail && (pref ? pref.emailRewardRedeemed : true);

    const vars = {
      nome: customer.name,
      pontos: input.pointsSpent,
      moeda: tenant.pointName || "pontos",
      restaurante: tenant.name,
      premio: input.rewardName,
    };

    await this.dispatchSingleNotification({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantLogo: tenant.logoUrl,
      consumerProfileId: customer.profileId,
      authUserId: customer.authUserId,
      contactEmail: customer.contactEmail,
      type: "REWARD_REDEEMED",
      title: renderNotificationTemplate(settings.rewardRedeemedTitle, vars),
      body: renderNotificationTemplate(settings.rewardRedeemedBody, vars),
      badgeText: "Resgate confirmado",
      accentColor: "accent",
      shouldSendInApp: allowInApp,
      shouldSendEmail: allowEmail,
      metadataExtra: { rewardName: input.rewardName, points: input.pointsSpent },
    });
  }

  async processExpiringPointsReminders(onlyTenantId?: string) {
    const now = new Date();
    const nowIso = now.toISOString();
    const yearWeek = getIsoYearWeek(now);

    const activeTenants = await db
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        logoUrl: tenants.logoUrl,
        pointName: tenants.pointName,
      })
      .from(tenants)
      .where(
        onlyTenantId
          ? and(eq(tenants.isActive, true), eq(tenants.id, onlyTenantId))
          : eq(tenants.isActive, true)
      );

    const allSettings = await db.select().from(tenantNotificationSettings);
    const settingsMap = new Map(allSettings.map((s) => [s.tenantId, s]));

    let notificationsCreated = 0;
    let emailsSent = 0;
    const queuedOutboxIds: string[] = [];

    for (const tenant of activeTenants) {
      const customSettings = settingsMap.get(tenant.id);
      const settings: TenantNotificationSettingsInput = customSettings
        ? {
            pointsEarnedEnabled: customSettings.pointsEarnedEnabled,
            pointsEarnedEmail: customSettings.pointsEarnedEmail,
            pointsEarnedTitle: customSettings.pointsEarnedTitle,
            pointsEarnedBody: customSettings.pointsEarnedBody,
            rewardUnlockedEnabled: customSettings.rewardUnlockedEnabled,
            rewardUnlockedEmail: customSettings.rewardUnlockedEmail,
            rewardUnlockedTitle: customSettings.rewardUnlockedTitle,
            rewardUnlockedBody: customSettings.rewardUnlockedBody,
            rewardRedeemedEnabled: customSettings.rewardRedeemedEnabled,
            rewardRedeemedEmail: customSettings.rewardRedeemedEmail,
            rewardRedeemedTitle: customSettings.rewardRedeemedTitle,
            rewardRedeemedBody: customSettings.rewardRedeemedBody,
            pointsExpiringEnabled: customSettings.pointsExpiringEnabled,
            pointsExpiringEmail: customSettings.pointsExpiringEmail,
            pointsExpiringDaysBefore: customSettings.pointsExpiringDaysBefore,
            pointsExpiringTitle: customSettings.pointsExpiringTitle,
            pointsExpiringBody: customSettings.pointsExpiringBody,
          }
        : { ...DEFAULT_NOTIFICATION_SETTINGS };

      if (!settings.pointsExpiringEnabled) continue;

      const daysBefore = Math.max(1, Math.min(60, settings.pointsExpiringDaysBefore || 7));
      const limitDateIso = new Date(now.getTime() + daysBefore * 24 * 60 * 60 * 1000).toISOString();

      const { rows } = await db.execute<{
        profile_id: string;
        auth_user_id: string | null;
        contact_email: string | null;
        name: string | null;
        expiring_points: number;
      }>(sql`
        SELECT
          cp.id AS profile_id,
          cp.auth_user_id,
          cp.contact_email,
          cp.name,
          SUM(tr.remaining_points)::int AS expiring_points
        FROM transactions tr
        INNER JOIN customers c ON tr.customer_id = c.id
        INNER JOIN consumer_profiles cp ON c.consumer_profile_id = cp.id
        WHERE tr.tenant_id = ${tenant.id}
          AND c.deleted_at IS NULL
          AND cp.deleted_at IS NULL
          AND tr.remaining_points > 0
          AND tr.available_at <= ${nowIso}::timestamptz
          AND tr.expires_at > ${nowIso}::timestamptz
          AND tr.expires_at <= ${limitDateIso}::timestamptz
        GROUP BY cp.id, cp.auth_user_id, cp.contact_email, cp.name
        HAVING SUM(tr.remaining_points) > 0
      `);

      if (rows.length === 0) continue;

      const rowProfileIds = rows.map((r) => r.profile_id);
      const prefsRows = await db
        .select()
        .from(consumerNotificationPreferences)
        .where(
          sql`${consumerNotificationPreferences.consumerProfileId} IN (${sql.join(
            rowProfileIds.map((pid) => sql`${pid}::uuid`),
            sql`, `
          )})`
        );
      const prefsMap = new Map(prefsRows.map((p) => [p.consumerProfileId, p]));

      for (const row of rows) {
        const pref = prefsMap.get(row.profile_id);

        const allowInApp = pref ? pref.inAppEnabled : true;
        const allowEmail = settings.pointsExpiringEmail && (pref ? pref.emailPointsExpiring : true);
        if (!allowInApp && !allowEmail) continue;

        const vars = {
          nome: row.name,
          pontos: row.expiring_points,
          moeda: tenant.pointName || "pontos",
          restaurante: tenant.name,
          dias: daysBefore,
        };

        const result = await this.dispatchSingleNotification({
          tenantId: tenant.id,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          tenantLogo: tenant.logoUrl,
          consumerProfileId: row.profile_id,
          authUserId: row.auth_user_id,
          contactEmail: row.contact_email,
          type: "POINTS_EXPIRING",
          title: renderNotificationTemplate(settings.pointsExpiringTitle, vars),
          body: renderNotificationTemplate(settings.pointsExpiringBody, vars),
          badgeText: "Aviso de expiração",
          accentColor: "accent",
          shouldSendInApp: allowInApp,
          shouldSendEmail: allowEmail,
          flushInline: false,
          dedupeKey: `expiring:${tenant.id}:${yearWeek}`,
          metadataExtra: { points: row.expiring_points },
        });

        if (result.inserted) notificationsCreated += 1;
        if (result.outboxId) queuedOutboxIds.push(result.outboxId);
      }
    }

    // Drena os e-mails de expiração enfileirados em lotes únicos (sem N chamadas ao worker)
    if (queuedOutboxIds.length > 0 && env.NODE_ENV !== "test") {
      for (let i = 0; i < queuedOutboxIds.length; i += 100) {
        const chunk = queuedOutboxIds.slice(i, i + 100);
        const batchRes = await outboxService.processPendingBatch({
          limit: chunk.length,
          ids: chunk,
        });
        emailsSent += batchRes.sent;
      }
    }

    return { notificationsCreated, emailsSent };
  }

  // ---------------------------------------------------------------------------
  // Gatilhos Automáticos de Cashback Closed-Loop
  // ---------------------------------------------------------------------------

  async notifyCashbackEarned(input: {
    tenantId: string;
    customerId: number;
    amountCents: number;
    balanceCents: number;
  }) {
    if (input.amountCents <= 0) return;

    const [tenant, customerRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, input.tenantId),
        columns: { id: true, name: true, slug: true, logoUrl: true },
      }),
      db
        .select({
          profileId: consumerProfiles.id,
          authUserId: consumerProfiles.authUserId,
          contactEmail: consumerProfiles.contactEmail,
          name: consumerProfiles.name,
        })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, input.tenantId)))
        .limit(1),
    ]);

    const customer = customerRow[0];
    if (!tenant || !customer) return;

    const pref = await db.query.consumerNotificationPreferences.findFirst({
      where: eq(consumerNotificationPreferences.consumerProfileId, customer.profileId),
    });

    const allowInApp = pref ? pref.inAppEnabled : true;
    const allowEmail = pref ? pref.emailPointsEarned : true;
    const valorCashback = formatCentsBrl(input.amountCents);
    const saldoCashback = formatCentsBrl(input.balanceCents);
    const firstName = customer.name?.trim() ? customer.name.trim().split(/\s+/)[0] : "Cliente";

    await this.dispatchSingleNotification({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantLogo: tenant.logoUrl,
      consumerProfileId: customer.profileId,
      authUserId: customer.authUserId,
      contactEmail: customer.contactEmail,
      type: "CASHBACK_EARNED",
      title: `Você ganhou ${valorCashback} de cashback!`,
      body: `Olá ${firstName}! Sua compra em ${tenant.name} gerou ${valorCashback} de cashback. Saldo disponível: ${saldoCashback}.`,
      badgeText: "Cashback creditado",
      accentColor: "primary",
      shouldSendInApp: allowInApp,
      shouldSendEmail: allowEmail,
      metadataExtra: { amountCents: input.amountCents, balanceCents: input.balanceCents },
    });
  }

  async notifyCashbackRedeemed(input: {
    tenantId: string;
    customerId: number;
    redeemedCents: number;
    netPaidCents: number;
    balanceCents: number;
  }) {
    if (input.redeemedCents <= 0) return;

    const [tenant, customerRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, input.tenantId),
        columns: { id: true, name: true, slug: true, logoUrl: true },
      }),
      db
        .select({
          profileId: consumerProfiles.id,
          authUserId: consumerProfiles.authUserId,
          contactEmail: consumerProfiles.contactEmail,
          name: consumerProfiles.name,
        })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, input.tenantId)))
        .limit(1),
    ]);

    const customer = customerRow[0];
    if (!tenant || !customer) return;

    const pref = await db.query.consumerNotificationPreferences.findFirst({
      where: eq(consumerNotificationPreferences.consumerProfileId, customer.profileId),
    });

    const allowInApp = pref ? pref.inAppEnabled : true;
    const allowEmail = pref ? pref.emailRewardRedeemed : true;
    const valorUsado = formatCentsBrl(input.redeemedCents);
    const saldoRestante = formatCentsBrl(input.balanceCents);
    const firstName = customer.name?.trim() ? customer.name.trim().split(/\s+/)[0] : "Cliente";

    await this.dispatchSingleNotification({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantLogo: tenant.logoUrl,
      consumerProfileId: customer.profileId,
      authUserId: customer.authUserId,
      contactEmail: customer.contactEmail,
      type: "CASHBACK_REDEEMED",
      title: `Cashback utilizado: ${valorUsado}`,
      body: `Olá ${firstName}, você utilizou ${valorUsado} do seu cashback em ${tenant.name}. Saldo restante: ${saldoRestante}.`,
      badgeText: "Cashback utilizado",
      accentColor: "accent",
      shouldSendInApp: allowInApp,
      shouldSendEmail: allowEmail,
      metadataExtra: { amountCents: input.redeemedCents, balanceCents: input.balanceCents },
    });
  }

  async notifyCashbackReversed(input: {
    tenantId: string;
    customerId: number;
    amountCents: number;
    balanceCents: number;
    kind: "credit_reversal" | "redemption_restore";
    reason: string;
  }) {
    if (input.amountCents <= 0) return;

    const [tenant, customerRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, input.tenantId),
        columns: { id: true, name: true, slug: true, logoUrl: true },
      }),
      db
        .select({
          profileId: consumerProfiles.id,
          authUserId: consumerProfiles.authUserId,
          contactEmail: consumerProfiles.contactEmail,
          name: consumerProfiles.name,
        })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(and(eq(customers.id, input.customerId), eq(customers.tenantId, input.tenantId)))
        .limit(1),
    ]);

    const customer = customerRow[0];
    if (!tenant || !customer) return;

    const pref = await db.query.consumerNotificationPreferences.findFirst({
      where: eq(consumerNotificationPreferences.consumerProfileId, customer.profileId),
    });

    const allowInApp = pref ? pref.inAppEnabled : true;
    const allowEmail = pref ? pref.emailRewardRedeemed : true;
    const valor = formatCentsBrl(input.amountCents);
    const saldo = formatCentsBrl(input.balanceCents);
    const firstName = customer.name?.trim() ? customer.name.trim().split(/\s+/)[0] : "Cliente";

    const title =
      input.kind === "redemption_restore"
        ? `Cashback restaurado: ${valor}`
        : `Estorno de cashback: ${valor}`;
    const body =
      input.kind === "redemption_restore"
        ? `Olá ${firstName}, um resgate em ${tenant.name} foi estornado e ${valor} voltou para sua carteira. Saldo atual: ${saldo}.`
        : `Olá ${firstName}, um crédito de ${valor} em ${tenant.name} foi estornado (${input.reason}). Saldo atual: ${saldo}.`;

    await this.dispatchSingleNotification({
      tenantId: tenant.id,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantLogo: tenant.logoUrl,
      consumerProfileId: customer.profileId,
      authUserId: customer.authUserId,
      contactEmail: customer.contactEmail,
      type: "CASHBACK_REVERSED",
      title,
      body,
      badgeText: "Estorno de cashback",
      accentColor: input.kind === "redemption_restore" ? "primary" : "accent",
      shouldSendInApp: allowInApp,
      shouldSendEmail: allowEmail,
      metadataExtra: { amountCents: input.amountCents, balanceCents: input.balanceCents },
    });
  }

  async processExpiringCashbackReminders(onlyTenantId?: string) {
    const now = new Date();
    const nowIso = now.toISOString();
    const yearWeek = getIsoYearWeek(now);

    const activeTenants = await db
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        logoUrl: tenants.logoUrl,
      })
      .from(tenants)
      .where(
        onlyTenantId
          ? and(eq(tenants.isActive, true), eq(tenants.id, onlyTenantId))
          : eq(tenants.isActive, true)
      );

    const allCbSettings = await db.select().from(tenantCashbackSettings);
    const cbSettingsMap = new Map(allCbSettings.map((s) => [s.tenantId, s]));

    let notificationsCreated = 0;
    let emailsSent = 0;
    const queuedOutboxIds: string[] = [];

    for (const tenant of activeTenants) {
      const cbSettings = cbSettingsMap.get(tenant.id);
      const daysBefore = Math.max(1, Math.min(30, cbSettings?.expiringReminderDays ?? 7));
      const limitDateIso = new Date(now.getTime() + daysBefore * 24 * 60 * 60 * 1000).toISOString();

      const { rows } = await db.execute<{
        profile_id: string;
        auth_user_id: string | null;
        contact_email: string | null;
        name: string | null;
        expiring_cents: number;
      }>(sql`
        SELECT
          cp.id AS profile_id,
          cp.auth_user_id,
          cp.contact_email,
          cp.name,
          SUM(cl.remaining_cents)::int AS expiring_cents
        FROM cashback_lots cl
        INNER JOIN customers c ON cl.customer_id = c.id
        INNER JOIN consumer_profiles cp ON c.consumer_profile_id = cp.id
        WHERE cl.tenant_id = ${tenant.id}
          AND c.deleted_at IS NULL
          AND cp.deleted_at IS NULL
          AND cl.status = 'active'
          AND cl.remaining_cents > 0
          AND cl.available_at <= ${nowIso}::timestamptz
          AND cl.expires_at > ${nowIso}::timestamptz
          AND cl.expires_at <= ${limitDateIso}::timestamptz
        GROUP BY cp.id, cp.auth_user_id, cp.contact_email, cp.name
        HAVING SUM(cl.remaining_cents) > 0
      `);

      if (rows.length === 0) continue;

      const rowProfileIds = rows.map((r) => r.profile_id);
      const prefsRows = await db
        .select()
        .from(consumerNotificationPreferences)
        .where(
          sql`${consumerNotificationPreferences.consumerProfileId} IN (${sql.join(
            rowProfileIds.map((pid) => sql`${pid}::uuid`),
            sql`, `
          )})`
        );
      const prefsMap = new Map(prefsRows.map((p) => [p.consumerProfileId, p]));

      for (const row of rows) {
        const pref = prefsMap.get(row.profile_id);
        const allowInApp = pref ? pref.inAppEnabled : true;
        const allowEmail = pref ? pref.emailPointsExpiring : true;
        if (!allowInApp && !allowEmail) continue;

        const firstName = row.name?.trim() ? row.name.trim().split(/\s+/)[0] : "Cliente";
        const expiringFormatted = formatCentsBrl(row.expiring_cents);

        const result = await this.dispatchSingleNotification({
          tenantId: tenant.id,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          tenantLogo: tenant.logoUrl,
          consumerProfileId: row.profile_id,
          authUserId: row.auth_user_id,
          contactEmail: row.contact_email,
          type: "CASHBACK_EXPIRING",
          title: `Seu cashback de ${expiringFormatted} está vencendo!`,
          body: `Atenção ${firstName}! Você tem ${expiringFormatted} em cashback em ${tenant.name} que expira nos próximos ${daysBefore} dias.`,
          badgeText: "Cashback a expirar",
          accentColor: "accent",
          shouldSendInApp: allowInApp,
          shouldSendEmail: allowEmail,
          flushInline: false,
          dedupeKey: `cashback-expiring:${tenant.id}:${yearWeek}`,
          metadataExtra: { amountCents: row.expiring_cents },
        });

        if (result.inserted) notificationsCreated += 1;
        if (result.outboxId) queuedOutboxIds.push(result.outboxId);
      }
    }

    if (queuedOutboxIds.length > 0 && env.NODE_ENV !== "test") {
      for (let i = 0; i < queuedOutboxIds.length; i += 100) {
        const chunk = queuedOutboxIds.slice(i, i + 100);
        const batchRes = await outboxService.processPendingBatch({
          limit: chunk.length,
          ids: chunk,
        });
        emailsSent += batchRes.sent;
      }
    }

    return { notificationsCreated, emailsSent };
  }
}

export const notificacoesService = new NotificacoesService();
