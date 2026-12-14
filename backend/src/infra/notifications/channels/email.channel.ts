import { env } from "../../../config/env.js";
import { EmailService } from "../../email/email.service.js";
import type { NotificationEmailTemplateParams } from "../../email/templates/notification.js";
import type {
  ChannelDeliveryResult,
  ChannelMessage,
  INotificationChannel,
} from "./channel.interface.js";

export class EmailChannel implements INotificationChannel {
  readonly channel = "email" as const;

  isConfigured(): boolean {
    return Boolean(env.RESEND_API_KEY) && env.NODE_ENV !== "test";
  }

  async send(msg: ChannelMessage): Promise<ChannelDeliveryResult> {
    if (!this.isConfigured()) {
      return {
        id: msg.id,
        success: false,
        retryable: false,
        error: env.NODE_ENV === "test" ? "TEST_ENV_DISABLED" : "RESEND_NOT_CONFIGURED",
      };
    }

    const templateParams = msg.payload?.templateParams as NotificationEmailTemplateParams | undefined;
    if (!templateParams) {
      return {
        id: msg.id,
        success: false,
        retryable: false,
        error: "MISSING_TEMPLATE_PARAMS",
      };
    }

    const res = await EmailService.getInstance().sendConsumerNotificationDetailed(
      msg.recipientAddress,
      msg.subject || templateParams.title,
      templateParams
    );

    return {
      id: msg.id,
      success: res.ok,
      retryable: !res.ok,
      providerMessageId: res.id || (res.ok ? `resend:${msg.id}` : null),
      error: res.ok ? null : "RESEND_SEND_FAILED",
    };
  }

  async sendBatch(msgs: ChannelMessage[]): Promise<ChannelDeliveryResult[]> {
    if (msgs.length === 0) return [];

    if (!this.isConfigured()) {
      const reason = env.NODE_ENV === "test" ? "TEST_ENV_DISABLED" : "RESEND_NOT_CONFIGURED";
      return msgs.map((m) => ({
        id: m.id,
        success: false,
        retryable: false,
        error: reason,
      }));
    }

    const validItems: Array<{
      msgId: string;
      to: string;
      subject: string;
      templateParams: NotificationEmailTemplateParams;
    }> = [];
    const resultsMap = new Map<string, ChannelDeliveryResult>();

    for (const msg of msgs) {
      const templateParams = msg.payload?.templateParams as NotificationEmailTemplateParams | undefined;
      if (!templateParams) {
        resultsMap.set(msg.id, {
          id: msg.id,
          success: false,
          retryable: false,
          error: "MISSING_TEMPLATE_PARAMS",
        });
        continue;
      }
      validItems.push({
        msgId: msg.id,
        to: msg.recipientAddress,
        subject: msg.subject || templateParams.title,
        templateParams,
      });
    }

    if (validItems.length > 0) {
      const batchResults = await EmailService.getInstance().sendConsumerNotificationBatchDetailed(
        validItems.map(({ to, subject, templateParams }) => ({ to, subject, templateParams }))
      );

      for (const entry of batchResults) {
        const item = validItems[entry.index];
        if (!item) continue;
        resultsMap.set(item.msgId, {
          id: item.msgId,
          success: entry.ok,
          retryable: !entry.ok,
          providerMessageId: entry.id || (entry.ok ? `resend-batch:${item.msgId}` : null),
          error: entry.ok ? null : "RESEND_BATCH_DELIVERY_FAILED",
        });
      }
    }

    return msgs.map(
      (m) =>
        resultsMap.get(m.id) || {
          id: m.id,
          success: false,
          retryable: true,
          error: "UNKNOWN_BATCH_ERROR",
        }
    );
  }
}
