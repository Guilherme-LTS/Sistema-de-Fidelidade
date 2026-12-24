import { env } from "../../../config/env.js";
import type {
  ChannelDeliveryResult,
  ChannelMessage,
  INotificationChannel,
} from "./channel.interface.js";

/**
 * Normaliza texto em português para GSM-7 puro (máx. 160 caracteres por padrão),
 * removendo acentos e símbolos que forçariam UCS-2 (que reduz 1 SMS para 70 chars).
 */
export function normalizeSmsTextGsm7(text: string, maxLength = 160): string {
  const cleaned = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’`]/g, "'")
    .replace(/[—–]/g, "-")
    // Remove caracteres da tabela estendida GSM-7 (custam 2 septets cada) e fora do ASCII básico
    .replace(/[\^\\{}[~\]|]/g, "")
    .replace(/[^\x20-\x7E\n\r]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxLength) {
    return cleaned;
  }

  return `${cleaned.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

/**
 * Adaptador oficial para envio de SMS transacional via Zenvia API v2.
 */
export class SmsChannel implements INotificationChannel {
  readonly channel = "sms" as const;

  isConfigured(): boolean {
    return Boolean(env.ZENVIA_API_TOKEN && env.ZENVIA_SMS_FROM);
  }

  async send(msg: ChannelMessage): Promise<ChannelDeliveryResult> {
    if (!this.isConfigured()) {
      return {
        id: msg.id,
        success: false,
        retryable: false,
        error: "ZENVIA_SMS_NOT_CONFIGURED",
      };
    }

    const rawText = String(msg.payload?.text || msg.payload?.body || msg.subject || "");
    const text = normalizeSmsTextGsm7(rawText, 160);
    if (!text) {
      return {
        id: msg.id,
        success: false,
        retryable: false,
        error: "EMPTY_SMS_BODY",
      };
    }

    const toDigits = msg.recipientAddress.replace(/\D/g, "");

    try {
      const response = await fetch("https://api.zenvia.com/v2/channels/sms/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-TOKEN": env.ZENVIA_API_TOKEN!,
        },
        body: JSON.stringify({
          from: env.ZENVIA_SMS_FROM,
          to: toDigits,
          contents: [{ type: "text", text }],
        }),
        signal: AbortSignal.timeout(10_000),
      });

      const data = (await response.json().catch(() => null)) as
        | { id?: string; message?: string }
        | null;

      if (response.ok) {
        return {
          id: msg.id,
          success: true,
          retryable: false,
          providerMessageId: data?.id || `zenvia:${msg.id}`,
        };
      }

      const isTransient = response.status === 429 || response.status >= 500;
      return {
        id: msg.id,
        success: false,
        retryable: isTransient,
        error: data?.message || `ZENVIA_HTTP_${response.status}`,
      };
    } catch (err) {
      return {
        id: msg.id,
        success: false,
        retryable: true,
        error: err instanceof Error ? err.message : "ZENVIA_NETWORK_ERROR",
      };
    }
  }
}
