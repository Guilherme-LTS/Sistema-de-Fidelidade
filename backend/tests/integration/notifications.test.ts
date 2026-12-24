import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../src/infra/database/db.js";
import {
  tenants,
  consumerProfiles,
  customers,
  rewards,
  transactions,
  notifications,
  notificationCampaigns,
  notificationOutbox,
} from "../../src/infra/database/schema.js";
import { notificacoesService } from "../../src/modules/notificacoes/notificacoes.service.js";
import { DEFAULT_NOTIFICATION_SETTINGS } from "../../src/modules/notificacoes/template-engine.js";

const TENANT_ID = "dddddddd-dddd-4000-8000-000000000001";
const CONSUMER_AUTH_1 = "dddddddd-dddd-4000-8000-000000000011";
const CONSUMER_AUTH_2 = "dddddddd-dddd-4000-8000-000000000012";
const PROFILE_ID_1 = "dddddddd-dddd-4000-8000-000000000021";
const PROFILE_ID_2 = "dddddddd-dddd-4000-8000-000000000022";

describe("Notifications System Integration", () => {
  let customerId1: number;
  let customerId2: number;

  const cleanupTestData = async () => {
    await db.delete(notificationOutbox).where(eq(notificationOutbox.tenantId, TENANT_ID));
    await db.delete(notifications).where(eq(notifications.tenantId, TENANT_ID));
    await db.delete(notificationCampaigns).where(eq(notificationCampaigns.tenantId, TENANT_ID));
    await db.delete(transactions).where(eq(transactions.tenantId, TENANT_ID));
    await db.delete(rewards).where(eq(rewards.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.consumerProfileId, PROFILE_ID_1));
    await db.delete(customers).where(eq(customers.consumerProfileId, PROFILE_ID_2));
    await db.delete(customers).where(eq(customers.consumerProfileId, "dddddddd-dddd-4000-8000-000000000023"));
    await db.delete(tenants).where(eq(tenants.id, TENANT_ID));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID_1));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID_2));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, "dddddddd-dddd-4000-8000-000000000023"));
  };

  beforeAll(async () => {
    // Cleanup previo caso haja sobra de execução interrompida
    await cleanupTestData();

    await db.insert(tenants).values({
      id: TENANT_ID,
      name: "Bistrô Notificações Teste",
      slug: "bistro-notif-test-ci",
      pointName: "Estrelas",
      isActive: true,
    });

    await db.insert(consumerProfiles).values([
      {
        id: PROFILE_ID_1,
        authUserId: CONSUMER_AUTH_1,
        document: "99988877766",
        name: "Ana Carolina Teste",
        lgpdConsent: true,
      },
      {
        id: PROFILE_ID_2,
        authUserId: CONSUMER_AUTH_2,
        document: "99988877755",
        name: "Bruno OptOut Teste",
        lgpdConsent: true,
      },
    ]);

    const [c1, c2] = await db
      .insert(customers)
      .values([
        { tenantId: TENANT_ID, consumerProfileId: PROFILE_ID_1 },
        { tenantId: TENANT_ID, consumerProfileId: PROFILE_ID_2 },
      ])
      .returning();

    customerId1 = c1.id;
    customerId2 = c2.id;

    await db.insert(rewards).values({
      tenantId: TENANT_ID,
      name: "Sobremesa da Casa",
      pointsCost: 50,
      isActive: true,
    });
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it("returns default settings and persists custom tenant notification settings", async () => {
    const defaults = await notificacoesService.getTenantSettings(TENANT_ID);
    expect(defaults.pointsEarnedEnabled).toBe(true);
    expect(defaults.pointsExpiringDaysBefore).toBe(7);

    const updated = await notificacoesService.updateTenantSettings(TENANT_ID, {
      ...DEFAULT_NOTIFICATION_SETTINGS,
      pointsEarnedTitle: "Valeu {{nome}}! +{{pontos}} {{moeda}}!",
      pointsExpiringDaysBefore: 10,
    });

    expect(updated.pointsEarnedTitle).toBe("Valeu {{nome}}! +{{pontos}} {{moeda}}!");
    expect(updated.pointsExpiringDaysBefore).toBe(10);

    const fetched = await notificacoesService.getTenantSettings(TENANT_ID);
    expect(fetched.pointsEarnedTitle).toBe("Valeu {{nome}}! +{{pontos}} {{moeda}}!");
    expect(fetched.pointsExpiringDaysBefore).toBe(10);
  });

  it("creates POINTS_EARNED and REWARD_UNLOCKED when balance crosses reward threshold", async () => {
    const now = new Date();
    const in5Days = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString();

    await db.insert(transactions).values({
      customerId: customerId1,
      tenantId: TENANT_ID,
      amountSpent: "60.00",
      pointsEarned: 60,
      remainingPoints: 60,
      availableAt: new Date(now.getTime() - 1000).toISOString(),
      expiresAt: in5Days,
    });

    await notificacoesService.notifyPointsEarned({
      tenantId: TENANT_ID,
      customerId: customerId1,
      pointsEarned: 60,
    });

    const inbox = await notificacoesService.listConsumerNotifications(CONSUMER_AUTH_1);
    const types = inbox.items.map((n) => n.type);

    expect(types).toContain("POINTS_EARNED");
    expect(types).toContain("REWARD_UNLOCKED");
    expect(inbox.unreadCount).toBe(2);

    const pointsNotif = inbox.items.find((n) => n.type === "POINTS_EARNED");
    expect(pointsNotif?.title).toBe("Valeu Ana! +60 estrelas!");

    const rewardNotif = inbox.items.find((n) => n.type === "REWARD_UNLOCKED");
    expect(rewardNotif?.body).toContain("Sobremesa da Casa");
  });

  it("creates REWARD_REDEEMED notification and allows consumer to mark read (with IDOR protection)", async () => {
    await notificacoesService.notifyRewardRedeemed({
      tenantId: TENANT_ID,
      customerId: customerId1,
      rewardName: "Sobremesa da Casa",
      pointsSpent: 50,
    });

    const inbox1 = await notificacoesService.listConsumerNotifications(CONSUMER_AUTH_1);
    const redeemed = inbox1.items.find((n) => n.type === "REWARD_REDEEMED");
    expect(redeemed).toBeDefined();

    // Consumer 2 tentando marcar notificação do Consumer 1 como lida deve falhar com 404 (proteção IDOR)
    await expect(
      notificacoesService.markAsRead(CONSUMER_AUTH_2, redeemed!.id)
    ).rejects.toThrow("Notificação não encontrada.");

    // Consumer 1 marca a própria notificação como lida
    const marked = await notificacoesService.markAsRead(CONSUMER_AUTH_1, redeemed!.id);
    expect(marked.isRead).toBe(true);

    // Marcar todas como lidas
    await notificacoesService.markAllAsRead(CONSUMER_AUTH_1);
    const afterAll = await notificacoesService.listConsumerNotifications(CONSUMER_AUTH_1);
    expect(afterAll.unreadCount).toBe(0);
  });

  it("respects LGPD consumer opt-out preferences on custom campaigns and tracks segment stats", async () => {
    // Consumer 2 desativa notificações In-App
    await notificacoesService.updateConsumerPreferences(CONSUMER_AUTH_2, {
      inAppEnabled: false,
      emailPointsEarned: false,
      emailRewardUnlocked: false,
      emailRewardRedeemed: false,
      emailPointsExpiring: false,
      emailPromotions: false,
    });

    const stats = await notificacoesService.getSegmentStats(TENANT_ID);
    expect(stats.all).toBe(2);
    expect(stats.with_points).toBe(1);
    expect(stats.active_30d).toBe(1);
    expect(stats.inactive_30d).toBe(1);

    const campaign = await notificacoesService.sendCampaign(TENANT_ID, {
      title: "Sextou em {{restaurante}}!",
      message: "Olá {{nome}}, venha aproveitar seus {{saldo}} {{moeda}}!",
      segment: "all",
      sendEmail: false,
      ctaLabel: "Ver benefícios",
    });

    expect(campaign.recipientsCount).toBe(2);
    expect(campaign.inAppSentCount).toBe(1); // Consumer 2 fez opt-out!

    const inbox2 = await notificacoesService.listConsumerNotifications(CONSUMER_AUTH_2);
    expect(inbox2.items.length).toBe(0);

    const campaigns = await notificacoesService.listCampaigns(TENANT_ID);
    expect(campaigns.some((c) => c.id === campaign.id)).toBe(true);

    // Cleanup da campanha para não afetar contagem
    expect(customerId2).toBeGreaterThan(0);
    await db.delete(notificationCampaigns).where(eq(notificationCampaigns.id, campaign.id));
  });

  it("sends expiring points reminder once and deduplicates on repeated cron runs", async () => {
    // Primeiro disparo de cron: customer1 tem 60 pontos expirando em 5 dias (settings exige <= 10 dias)
    const run1 = await notificacoesService.processExpiringPointsReminders(TENANT_ID);
    expect(run1.notificationsCreated).toBe(1);

    // Segundo disparo imediato na mesma semana: deve ser idempotente (não duplicar para customer1)
    const beforeCount = (
      await db
        .select()
        .from(notifications)
        .where(eq(notifications.consumerProfileId, PROFILE_ID_1))
    ).filter((n) => n.type === "POINTS_EXPIRING").length;

    const run2 = await notificacoesService.processExpiringPointsReminders(TENANT_ID);
    expect(run2.notificationsCreated).toBe(0);

    const afterCount = (
      await db
        .select()
        .from(notifications)
        .where(eq(notifications.consumerProfileId, PROFILE_ID_1))
    ).filter((n) => n.type === "POINTS_EXPIRING").length;

    expect(beforeCount).toBe(1);
    expect(afterCount).toBe(1);

    // P0-1 Regression: 2 clientes diferentes no mesmo tenant com pontos expirando na mesma semana
    // devem gerar 2 linhas distintas na fila notification_outbox (sem colisão global de dedupe_key)
    await db
      .update(consumerProfiles)
      .set({ contactEmail: "ana.expiring@example.com" })
      .where(eq(consumerProfiles.id, PROFILE_ID_1));
    await db
      .update(consumerProfiles)
      .set({ contactEmail: "bruno.expiring@example.com" })
      .where(eq(consumerProfiles.id, PROFILE_ID_2));

    // Reativa preferências do Consumer 2 e adiciona lote prestes a vencer para ambos
    await notificacoesService.updateConsumerPreferences(CONSUMER_AUTH_2, {
      inAppEnabled: true,
      emailPointsEarned: true,
      emailRewardUnlocked: true,
      emailRewardRedeemed: true,
      emailPointsExpiring: true,
      emailPromotions: true,
    });

    const now = new Date();
    await db.insert(transactions).values({
      tenantId: TENANT_ID,
      customerId: customerId2,
      amountSpent: "40.00",
      pointsEarned: 40,
      remainingPoints: 40,
      source: "purchase",
      availableAt: new Date(now.getTime() - 24 * 3600 * 1000).toISOString(),
      expiresAt: new Date(now.getTime() + 4 * 24 * 3600 * 1000).toISOString(),
    });

    // Limpa notificações/outbox anteriores de expiração para testar os 2 clientes juntos na mesma semana
    await db.delete(notificationOutbox).where(eq(notificationOutbox.tenantId, TENANT_ID));
    await db.delete(notifications).where(eq(notifications.tenantId, TENANT_ID));

    const multiRun1 = await notificacoesService.processExpiringPointsReminders(TENANT_ID);
    expect(multiRun1.notificationsCreated).toBe(2);

    const outboxRows = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.tenantId, TENANT_ID));
    expect(outboxRows.length).toBe(2);
    expect(new Set(outboxRows.map((r) => r.recipientAddress))).toEqual(
      new Set(["ana.expiring@example.com", "bruno.expiring@example.com"])
    );

    // P1 Regression: opt-out via consumer_profiles.email_opt_in = false (without prefs row) must exclude from reach and campaign email outbox
    const LEAD_OPTOUT_PROFILE = "dddddddd-dddd-4000-8000-000000000023";
    await db.delete(notificationOutbox).where(eq(notificationOutbox.consumerProfileId, LEAD_OPTOUT_PROFILE));
    await db.delete(notifications).where(eq(notifications.consumerProfileId, LEAD_OPTOUT_PROFILE));
    await db.delete(customers).where(eq(customers.consumerProfileId, LEAD_OPTOUT_PROFILE));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, LEAD_OPTOUT_PROFILE));

    await db.insert(consumerProfiles).values({
      id: LEAD_OPTOUT_PROFILE,
      document: "99988877744",
      name: "Lead Email OptOut",
      contactEmail: "lead-optout@example.com",
      emailVerifiedAt: new Date().toISOString(),
      emailOptIn: false,
      lgpdConsent: true,
    });
    await db.insert(customers).values({
      tenantId: TENANT_ID,
      consumerProfileId: LEAD_OPTOUT_PROFILE,
    });

    const statsAfterOptOut = await notificacoesService.getSegmentStats(TENANT_ID);
    expect(statsAfterOptOut.reach.withEmail).toBe(2); // ana + bruno (lead-optout excluded!)

    // Campaign with sendEmail=true sends only to eligible emails, starts as queued, never duplicates opted-out lead
    const emailCampaign = await notificacoesService.sendCampaign(TENANT_ID, {
      title: "Campanha Email Outbox",
      message: "Testando fila e opt-out LGPD.",
      segment: "all",
      sendEmail: true,
    });
    expect(emailCampaign.status).toBe("queued");

    const campaignOutbox = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.campaignId, emailCampaign.id));
    expect(campaignOutbox.map((r) => r.recipientAddress)).not.toContain("lead-optout@example.com");

    // Cleanup extra profile/campaign
    await db.delete(notificationOutbox).where(eq(notificationOutbox.campaignId, emailCampaign.id));
    await db.delete(notifications).where(eq(notifications.campaignId, emailCampaign.id));
    await db.delete(notificationCampaigns).where(eq(notificationCampaigns.id, emailCampaign.id));
    await db.delete(customers).where(eq(customers.consumerProfileId, LEAD_OPTOUT_PROFILE));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, LEAD_OPTOUT_PROFILE));

    const multiRun2 = await notificacoesService.processExpiringPointsReminders(TENANT_ID);
    expect(multiRun2.notificationsCreated).toBe(0);
    const outboxRowsAfter = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.tenantId, TENANT_ID));
    expect(outboxRowsAfter.length).toBe(2);
  }, 15000);
});
