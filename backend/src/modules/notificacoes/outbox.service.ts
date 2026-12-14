import { eq, inArray, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import {
  notificationCampaigns,
  notificationOutbox,
  notifications,
} from "../../infra/database/schema.js";
import type {
  ChannelDeliveryResult,
  ChannelMessage,
  INotificationChannel,
  NotificationChannelName,
} from "../../infra/notifications/channels/channel.interface.js";
import { EmailChannel } from "../../infra/notifications/channels/email.channel.js";
import { SmsChannel } from "../../infra/notifications/channels/sms.channel.js";
import { WhatsAppCloudChannel } from "../../infra/notifications/channels/whatsapp-cloud.channel.js";

export interface OutboxEnqueueItem {
  tenantId: string;
  consumerProfileId: string;
  campaignId?: string | null;
  notificationId?: string | null;
  channel: NotificationChannelName;
  recipientAddress: string;
  subject?: string | null;
  payload: Record<string, unknown>;
  maxAttempts?: number;
  dedupeKey?: string | null;
}

export interface ProcessOutboxResult {
  claimed: number;
  sent: number;
  retried: number;
  deadLettered: number;
}

const BACKOFF_MINUTES_BY_ATTEMPT: Record<number, number> = {
  1: 1,
  2: 5,
  3: 15,
};

/**
 * Calcula próximo timestamp de tentativa usando backoff exponencial (1m -> 5m -> 15m -> 60m).
 */
export function computeNextAttemptAt(nextAttempts: number, now = new Date()): Date {
  const delayMinutes = BACKOFF_MINUTES_BY_ATTEMPT[nextAttempts] ?? 60;
  return new Date(now.getTime() + delayMinutes * 60 * 1000);
}

type ClaimedOutboxRow = {
  id: string;
  tenant_id: string;
  consumer_profile_id: string;
  campaign_id: string | null;
  notification_id: string | null;
  channel: NotificationChannelName;
  recipient_address: string;
  subject: string | null;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
};

export class OutboxService {
  private readonly defaultChannels: Map<NotificationChannelName, INotificationChannel>;

  constructor() {
    this.defaultChannels = new Map<NotificationChannelName, INotificationChannel>([
      ["email", new EmailChannel()],
      ["whatsapp", new WhatsAppCloudChannel()],
      ["sms", new SmsChannel()],
    ]);
  }

  async enqueue(items: OutboxEnqueueItem[]): Promise<number> {
    if (items.length === 0) return 0;

    let insertedTotal = 0;
    const CHUNK_SIZE = 500;

    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE);
      const inserted = await db
        .insert(notificationOutbox)
        .values(
          chunk.map((item) => ({
            tenantId: item.tenantId,
            consumerProfileId: item.consumerProfileId,
            campaignId: item.campaignId || null,
            notificationId: item.notificationId || null,
            channel: item.channel,
            recipientAddress: item.recipientAddress,
            subject: item.subject || null,
            payload: item.payload,
            status: "pending",
            attempts: 0,
            maxAttempts: item.maxAttempts ?? 4,
            dedupeKey: item.dedupeKey || null,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: notificationOutbox.id });

      insertedTotal += inserted.length;
    }

    return insertedTotal;
  }

  async processPendingBatch(options?: {
    limit?: number;
    campaignId?: string;
    channels?: Map<NotificationChannelName, INotificationChannel>;
  }): Promise<ProcessOutboxResult> {
    const limit = Math.max(1, Math.min(500, options?.limit ?? 100));
    const channels = options?.channels ?? this.defaultChannels;

    // 1. Transação curta: recupera locks expirados (>10 min) e reserva lote com FOR UPDATE SKIP LOCKED
    const claimedRows = await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE notification_outbox
        SET status = 'pending', locked_at = NULL, updated_at = NOW()
        WHERE status = 'processing'
          AND locked_at < NOW() - INTERVAL '10 minutes'
      `);

      const campaignFilter = options?.campaignId
        ? sql`AND campaign_id = ${options.campaignId}::uuid`
        : sql``;

      const res = await tx.execute<ClaimedOutboxRow>(sql`
        WITH candidates AS (
          SELECT id
          FROM notification_outbox
          WHERE status = 'pending'
            AND next_attempt_at <= NOW()
            ${campaignFilter}
          ORDER BY next_attempt_at ASC, created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE notification_outbox o
        SET status = 'processing', locked_at = NOW(), updated_at = NOW()
        FROM candidates
        WHERE o.id = candidates.id
        RETURNING
          o.id,
          o.tenant_id,
          o.consumer_profile_id,
          o.campaign_id,
          o.notification_id,
          o.channel,
          o.recipient_address,
          o.subject,
          o.payload,
          o.attempts,
          o.max_attempts
      `);

      return res.rows;
    });

    if (claimedRows.length === 0) {
      return { claimed: 0, sent: 0, retried: 0, deadLettered: 0 };
    }

    // 2. Despacha fora da transação de banco agrupando por canal
    const byChannel = new Map<NotificationChannelName, ClaimedOutboxRow[]>();
    for (const row of claimedRows) {
      const list = byChannel.get(row.channel) || [];
      list.push(row);
      byChannel.set(row.channel, list);
    }

    const rowById = new Map(claimedRows.map((r) => [r.id, r]));
    const allResults: ChannelDeliveryResult[] = [];

    for (const [channelName, rows] of byChannel.entries()) {
      const adapter = channels.get(channelName);
      if (!adapter) {
        for (const r of rows) {
          allResults.push({
            id: r.id,
            success: false,
            retryable: false,
            error: `UNSUPPORTED_CHANNEL_${channelName}`,
          });
        }
        continue;
      }

      const msgs: ChannelMessage[] = rows.map((r) => ({
        id: r.id,
        recipientAddress: r.recipient_address,
        subject: r.subject,
        payload: r.payload,
      }));

      if (adapter.sendBatch) {
        try {
          const batchRes = await adapter.sendBatch(msgs);
          allResults.push(...batchRes);
        } catch (err) {
          const msgError = err instanceof Error ? err.message : "BATCH_SEND_EXCEPTION";
          for (const m of msgs) {
            allResults.push({
              id: m.id,
              success: false,
              retryable: true,
              error: msgError,
            });
          }
        }
      } else {
        for (const m of msgs) {
          try {
            allResults.push(await adapter.send(m));
          } catch (err) {
            allResults.push({
              id: m.id,
              success: false,
              retryable: true,
              error: err instanceof Error ? err.message : "CHANNEL_SEND_EXCEPTION",
            });
          }
        }
      }
    }

    // 3. Persiste resultados (sent, pending com backoff ou dead_letter) e sincroniza notificações/campanhas
    let sent = 0;
    let retried = 0;
    let deadLettered = 0;
    const sentEmailNotificationIds: string[] = [];
    const sentEmailCampaignCounts = new Map<string, number>();
    const nowIso = new Date().toISOString();

    for (const res of allResults) {
      const row = rowById.get(res.id);
      if (!row) continue;

      const nextAttempts = row.attempts + 1;

      if (res.success) {
        sent += 1;
        await db
          .update(notificationOutbox)
          .set({
            status: "sent",
            attempts: nextAttempts,
            sentAt: nowIso,
            lockedAt: null,
            providerMessageId: res.providerMessageId || null,
            lastError: null,
            updatedAt: nowIso,
          })
          .where(eq(notificationOutbox.id, row.id));

        if (row.channel === "email") {
          if (row.notification_id) {
            sentEmailNotificationIds.push(row.notification_id);
          }
          if (row.campaign_id) {
            sentEmailCampaignCounts.set(
              row.campaign_id,
              (sentEmailCampaignCounts.get(row.campaign_id) ?? 0) + 1
            );
          }
        }
      } else if (res.retryable && nextAttempts < row.max_attempts) {
        retried += 1;
        const nextAttemptAt = computeNextAttemptAt(nextAttempts).toISOString();
        await db
          .update(notificationOutbox)
          .set({
            status: "pending",
            attempts: nextAttempts,
            nextAttemptAt,
            lockedAt: null,
            lastError: res.error || "TRANSIENT_FAILURE",
            updatedAt: nowIso,
          })
          .where(eq(notificationOutbox.id, row.id));
      } else {
        deadLettered += 1;
        await db
          .update(notificationOutbox)
          .set({
            status: "dead_letter",
            attempts: nextAttempts,
            lockedAt: null,
            lastError: res.error || "MAX_ATTEMPTS_REACHED",
            updatedAt: nowIso,
          })
          .where(eq(notificationOutbox.id, row.id));
      }
    }

    if (sentEmailNotificationIds.length > 0) {
      await db
        .update(notifications)
        .set({ emailSent: true })
        .where(inArray(notifications.id, sentEmailNotificationIds));
    }

    for (const [campaignId, countIncrement] of sentEmailCampaignCounts.entries()) {
      await db
        .update(notificationCampaigns)
        .set({
          emailSentCount: sql`${notificationCampaigns.emailSentCount} + ${countIncrement}`,
        })
        .where(eq(notificationCampaigns.id, campaignId));
    }

    return {
      claimed: claimedRows.length,
      sent,
      retried,
      deadLettered,
    };
  }
}

export const outboxService = new OutboxService();
