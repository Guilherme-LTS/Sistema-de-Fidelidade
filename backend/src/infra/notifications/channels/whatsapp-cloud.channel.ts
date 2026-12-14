import { env } from "../../../config/env.js";
import type {
  ChannelDeliveryResult,
  ChannelMessage,
  INotificationChannel,
} from "./channel.interface.js";

export interface WhatsAppTemplatePayload {
  messaging_product: "whatsapp";
  recipient_type: "individual";
  to: string;
  type: "template";
  template: {
    name: string;
    language: {
      code: string;
    };
    components: Array<{
      type: "body";
      parameters: Array<{ type: "text"; text: string }>;
    }>;
  };
}

/**
 * Monta payload oficial da Meta Cloud API (templates aprovados, sem uso de APIs não-oficiais).
 */
export function buildWhatsAppTemplatePayload(
  toE164: string,
  templateName: string,
  bodyParams: string[],
  languageCode = "pt_BR"
): WhatsAppTemplatePayload {
  const digitsOnly = toE164.replace(/\D/g, "");
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: digitsOnly,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components: bodyParams.length > 0
        ? [
            {
              type: "body",
              parameters: bodyParams.map((text) => ({
                type: "text" as const,
                text: String(text).slice(0, 1024),
              })),
            },
          ]
        : [],
    },
  };
}

/**
 * Adaptador oficial para WhatsApp Business Platform (Meta Cloud API).
 */
export class WhatsAppCloudChannel implements INotificationChannel {
  readonly channel = "whatsapp" as const;

  isConfigured(): boolean {
    return Boolean(env.META_WHATSAPP_ACCESS_TOKEN && env.META_WHATSAPP_PHONE_NUMBER_ID);
  }

  async send(msg: ChannelMessage): Promise<ChannelDeliveryResult> {
    if (!this.isConfigured()) {
      return {
        id: msg.id,
        success: false,
        retryable: false,
        error: "META_WHATSAPP_NOT_CONFIGURED",
      };
    }

    const templateName = String(msg.payload?.templateName || "pontus_notificacao_geral");
    const languageCode = String(msg.payload?.languageCode || "pt_BR");
    const bodyParams = Array.isArray(msg.payload?.bodyParams)
      ? msg.payload.bodyParams.map((p) => String(p))
      : [String(msg.payload?.body || msg.subject || "")];

    const bodyPayload = buildWhatsAppTemplatePayload(
      msg.recipientAddress,
      templateName,
      bodyParams,
      languageCode
    );

    const apiVersion = env.META_WHATSAPP_API_VERSION || "v21.0";
    const endpoint = `https://graph.facebook.com/${apiVersion}/${env.META_WHATSAPP_PHONE_NUMBER_ID}/messages`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.META_WHATSAPP_ACCESS_TOKEN}`,
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(10_000),
      });

      const data = (await response.json().catch(() => null)) as
        | { messages?: Array<{ id?: string }>; error?: { message?: string } }
        | null;

      if (response.ok) {
        return {
          id: msg.id,
          success: true,
          retryable: false,
          providerMessageId: data?.messages?.[0]?.id || `meta-wa:${msg.id}`,
        };
      }

      const isTransient = response.status === 429 || response.status >= 500;
      return {
        id: msg.id,
        success: false,
        retryable: isTransient,
        error: data?.error?.message || `META_HTTP_${response.status}`,
      };
    } catch (err) {
      return {
        id: msg.id,
        success: false,
        retryable: true,
        error: err instanceof Error ? err.message : "META_NETWORK_ERROR",
      };
    }
  }
}
