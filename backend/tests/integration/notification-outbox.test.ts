import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../src/infra/database/db.js";
import {
  consumerProfiles,
  customers,
  notificationCampaigns,
  notificationOutbox,
  notifications,
  tenants,
} from "../../src/infra/database/schema.js";
import type {
  INotificationChannel,
  NotificationChannelName,
} from "../../src/infra/notifications/channels/channel.interface.js";
import { outboxService } from "../../src/modules/notificacoes/outbox.service.js";

const TENANT_ID = "ffffffff-ffff-4000-8000-000000000001";
const PROFILE_ID = "ffffffff-ffff-4000-8000-000000000021";

/** Só os avisos deste arquivo: outros testes rodam ao mesmo tempo e também enchem a fila. */
async function tenantOutboxIds() {
  const rows = await db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(eq(notificationOutbox.tenantId, TENANT_ID));
  return rows.map((row) => row.id);
}

describe("Transactional Notification Outbox Integration", () => {
  const cleanupTestData = async () => {
    await db.delete(notificationOutbox).where(eq(notificationOutbox.tenantId, TENANT_ID));
    await db.delete(notifications).where(eq(notifications.tenantId, TENANT_ID));
    await db.delete(notificationCampaigns).where(eq(notificationCampaigns.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.consumerProfileId, PROFILE_ID));
    await db.delete(tenants).where(eq(tenants.id, TENANT_ID));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID));
  };

  beforeAll(async () => {
    await cleanupTestData();

    await db.insert(tenants).values({
      id: TENANT_ID,
      name: "Bistrô Outbox Teste",
      slug: "bistro-outbox-test-ci",
      isActive: true,
    });

    await db.insert(consumerProfiles).values({
      id: PROFILE_ID,
      document: "55544433322",
      name: "Mariana Outbox",
      contactEmail: "mariana.outbox@example.com",
      phone: "+5511998765432",
      whatsappOptIn: true,
      lgpdConsent: true,
    });

    await db.insert(customers).values({
      tenantId: TENANT_ID,
      consumerProfileId: PROFILE_ID,
    });
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it("enqueues with dedupeKey idempotency and delivers happy-path batch updating notifications.emailSent", async () => {
    const [campaign] = await db
      .insert(notificationCampaigns)
      .values({
        tenantId: TENANT_ID,
        title: "Campanha Outbox",
        message: "Olá!",
        segment: "all",
        sendEmail: true,
        recipientsCount: 1,
      })
      .returning();

    const [notif] = await db
      .insert(notifications)
      .values({
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        campaignId: campaign.id,
        type: "CUSTOM_CAMPAIGN",
        title: "Campanha Outbox",
        body: "Olá!",
        emailSent: false,
      })
      .returning();

    const inserted1 = await outboxService.enqueue([
      {
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        campaignId: campaign.id,
        notificationId: notif.id,
        channel: "email",
        recipientAddress: "mariana.outbox@example.com",
        subject: "Campanha Outbox",
        dedupeKey: `outbox-test:${notif.id}`,
        payload: { templateParams: { title: "Campanha Outbox" } },
      },
    ]);
    expect(inserted1).toBe(1);

    // Segundo enqueue com mesma dedupeKey deve ser ignorado
    const inserted2 = await outboxService.enqueue([
      {
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        campaignId: campaign.id,
        notificationId: notif.id,
        channel: "email",
        recipientAddress: "mariana.outbox@example.com",
        subject: "Campanha Outbox",
        dedupeKey: `outbox-test:${notif.id}`,
        payload: { templateParams: { title: "Campanha Outbox" } },
      },
    ]);
    expect(inserted2).toBe(0);

    const mockEmailChannel: INotificationChannel = {
      channel: "email",
      isConfigured: () => true,
      send: async (m) => ({
        id: m.id,
        success: true,
        retryable: false,
        providerMessageId: "mock-email-1",
      }),
      sendBatch: async (msgs) =>
        msgs.map((m) => ({
          id: m.id,
          success: true,
          retryable: false,
          providerMessageId: "mock-email-1",
        })),
    };

    const res = await outboxService.processPendingBatch({
      ids: await tenantOutboxIds(),
      limit: 10,
      campaignId: campaign.id,
      channels: new Map<NotificationChannelName, INotificationChannel>([
        ["email", mockEmailChannel],
      ]),
    });

    expect(res).toEqual({ claimed: 1, sent: 1, retried: 0, deadLettered: 0 });

    const [updatedNotif] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notif.id));
    expect(updatedNotif.emailSent).toBe(true);

    const [updatedCampaign] = await db
      .select()
      .from(notificationCampaigns)
      .where(eq(notificationCampaigns.id, campaign.id));
    expect(updatedCampaign.emailSentCount).toBe(1);
  }, 15000);

  it("handles retryable failures with backoff and transitions permanent failures to dead_letter", async () => {
    await db.delete(notificationOutbox).where(eq(notificationOutbox.tenantId, TENANT_ID));

    await outboxService.enqueue([
      {
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        channel: "whatsapp",
        recipientAddress: "+5511998765432",
        payload: { templateName: "t1", bodyParams: ["a"] },
        maxAttempts: 3,
      },
      {
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        channel: "sms",
        recipientAddress: "+5511998765432",
        payload: { text: "Oi" },
        maxAttempts: 3,
      },
    ]);

    const mockWhatsappTransientFail: INotificationChannel = {
      channel: "whatsapp",
      isConfigured: () => true,
      send: async (m) => ({
        id: m.id,
        success: false,
        retryable: true,
        error: "META_HTTP_503",
      }),
    };

    const mockSmsPermanentFail: INotificationChannel = {
      channel: "sms",
      isConfigured: () => true,
      send: async (m) => ({
        id: m.id,
        success: false,
        retryable: false,
        error: "ZENVIA_HTTP_400",
      }),
    };

    const res = await outboxService.processPendingBatch({
      ids: await tenantOutboxIds(),
      limit: 10,
      channels: new Map<NotificationChannelName, INotificationChannel>([
        ["whatsapp", mockWhatsappTransientFail],
        ["sms", mockSmsPermanentFail],
      ]),
    });

    expect(res).toEqual({ claimed: 2, sent: 0, retried: 1, deadLettered: 1 });

    const rows = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.tenantId, TENANT_ID));

    const waRow = rows.find((r) => r.channel === "whatsapp")!;
    const smsRow = rows.find((r) => r.channel === "sms")!;

    expect(waRow.status).toBe("pending");
    expect(waRow.attempts).toBe(1);
    expect(waRow.lastError).toBe("META_HTTP_503");
    expect(new Date(waRow.nextAttemptAt).getTime()).toBeGreaterThan(Date.now() + 30_000);

    expect(smsRow.status).toBe("dead_letter");
    expect(smsRow.attempts).toBe(1);
    expect(smsRow.lastError).toBe("ZENVIA_HTTP_400");
  }, 15000);

  it("prevents duplicate deliveries across concurrent workers using FOR UPDATE SKIP LOCKED", async () => {
    await db.delete(notificationOutbox).where(eq(notificationOutbox.tenantId, TENANT_ID));

    await outboxService.enqueue([1, 2, 3, 4].map((idx) => ({
      tenantId: TENANT_ID,
      consumerProfileId: PROFILE_ID,
      channel: "sms" as const,
      recipientAddress: `+551199876540${idx}`,
      payload: { text: `Mensagem ${idx}` },
    })));

    const deliveredIds: string[] = [];
    const slowSmsMock: INotificationChannel = {
      channel: "sms",
      isConfigured: () => true,
      send: async (m) => {
        await new Promise((resolve) => setTimeout(resolve, 60));
        deliveredIds.push(m.id);
        return {
          id: m.id,
          success: true,
          retryable: false,
          providerMessageId: `zenvia-${m.id}`,
        };
      },
    };

    const channels = new Map<NotificationChannelName, INotificationChannel>([
      ["sms", slowSmsMock],
    ]);

    const [worker1, worker2] = await Promise.all([
      outboxService.processPendingBatch({
      ids: await tenantOutboxIds(), limit: 2, channels }),
      outboxService.processPendingBatch({
      ids: await tenantOutboxIds(), limit: 2, channels }),
    ]);

    expect(worker1.claimed + worker2.claimed).toBe(4);
    expect(worker1.sent + worker2.sent).toBe(4);
    expect(new Set(deliveredIds).size).toBe(4);
  }, 15000);

  it("supports scoped ids filtering and promotes queued campaigns to sent when drained", async () => {
    await db.delete(notificationOutbox).where(eq(notificationOutbox.tenantId, TENANT_ID));

    const [queuedCampaign] = await db
      .insert(notificationCampaigns)
      .values({
        tenantId: TENANT_ID,
        title: "Campanha em Fila",
        message: "Mensagem",
        segment: "all",
        sendEmail: true,
        recipientsCount: 2,
        status: "queued",
      })
      .returning();

    const insertedIds = await outboxService.enqueueReturningIds([
      {
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        campaignId: queuedCampaign.id,
        channel: "email",
        recipientAddress: "item1@example.com",
        subject: "Item 1",
        payload: { templateParams: { title: "Item 1" } },
      },
      {
        tenantId: TENANT_ID,
        consumerProfileId: PROFILE_ID,
        campaignId: queuedCampaign.id,
        channel: "email",
        recipientAddress: "item2@example.com",
        subject: "Item 2",
        payload: { templateParams: { title: "Item 2" } },
      },
    ]);
    expect(insertedIds).toHaveLength(2);

    const okEmailMock: INotificationChannel = {
      channel: "email",
      isConfigured: () => true,
      send: async (m) => ({
        id: m.id,
        success: true,
        retryable: false,
        providerMessageId: `mock-${m.id}`,
      }),
      sendBatch: async (msgs) =>
        msgs.map((m) => ({
          id: m.id,
          success: true,
          retryable: false,
          providerMessageId: `mock-${m.id}`,
        })),
    };
    const channels = new Map<NotificationChannelName, INotificationChannel>([
      ["email", okEmailMock],
    ]);

    // P1-1: Processar apenas insertedIds[0] não deve consumir insertedIds[1], mantendo campanha 'queued'
    const firstPass = await outboxService.processPendingBatch({
      ids: await tenantOutboxIds(),
      limit: 10,
      ids: [insertedIds[0]],
      channels,
    });
    expect(firstPass.claimed).toBe(1);
    expect(firstPass.sent).toBe(1);

    const [midCampaign] = await db
      .select()
      .from(notificationCampaigns)
      .where(eq(notificationCampaigns.id, queuedCampaign.id));
    expect(midCampaign.status).toBe("queued");

    // P1-2: Processar o restante promove automaticamente a campanha de 'queued' para 'sent'
    const secondPass = await outboxService.processPendingBatch({
      ids: await tenantOutboxIds(),
      limit: 10,
      campaignId: queuedCampaign.id,
      channels,
    });
    expect(secondPass.claimed).toBe(1);
    expect(secondPass.sent).toBe(1);

    const [finalCampaign] = await db
      .select()
      .from(notificationCampaigns)
      .where(eq(notificationCampaigns.id, queuedCampaign.id));
    expect(finalCampaign.status).toBe("sent");
    expect(finalCampaign.emailSentCount).toBe(2);
  }, 15000);
});
