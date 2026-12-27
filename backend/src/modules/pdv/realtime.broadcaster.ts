import { env } from "../../config/env.js";
import { logger } from "../../infra/logger/logger.js";

const BROADCAST_TIMEOUT_MS = 2000;

function resolveTopic(channelSuffix: string, payload: Record<string, unknown>): string {
  if (channelSuffix.startsWith("pdv:tenant:")) {
    return channelSuffix;
  }
  const tenantId = typeof payload.tenantId === "string" ? payload.tenantId : null;
  if (tenantId) {
    return `pdv:tenant:${tenantId}:${channelSuffix}`;
  }
  return `pdv:${channelSuffix}`;
}

export const pdvBroadcaster = {
  /**
   * Publica um evento no Supabase Realtime via HTTP Broadcast API.
   * Estritamente fail-soft: falhas de rede ou timeout apenas geram log de aviso
   * para nunca interromper uma venda, abertura de mesa ou fechamento de caixa.
   */
  async broadcast(
    channelSuffix: string,
    event: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    if (env.NODE_ENV === "test") {
      return;
    }

    const baseUrl = env.SUPABASE_URL?.replace(/\/$/, "");
    const secretKey = env.SUPABASE_SECRET_KEY;
    if (!baseUrl || !secretKey) {
      return;
    }

    const topic = resolveTopic(channelSuffix, payload);
    const endpoint = `${baseUrl}/realtime/v1/api/broadcast`;

    try {
      const headers: Record<string, string> = {
        apikey: secretKey,
        "Content-Type": "application/json",
      };
      if (secretKey.split(".").length === 3) {
        headers.Authorization = `Bearer ${secretKey}`;
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          messages: [
            {
              topic,
              event,
              payload: {
                ...payload,
                sentAt: new Date().toISOString(),
              },
            },
          ],
        }),
        signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
      });

      if (!response.ok) {
        const bodyPreview = await response.text().catch(() => "");
        logger.warn(
          {
            topic,
            event,
            status: response.status,
            bodyPreview: bodyPreview.slice(0, 300),
          },
          "[PDV Broadcaster] Realtime broadcast returned non-OK status"
        );
      }
    } catch (err) {
      logger.warn(
        {
          topic,
          event,
          err: err instanceof Error ? err.message : String(err),
        },
        "[PDV Broadcaster] Failed to broadcast realtime event (ignored)"
      );
    }
  },

  async notifyKds(
    tenantId: string,
    event: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.broadcast(`pdv:tenant:${tenantId}:kds`, event, { ...payload, tenantId });
  },

  async notifyTables(
    tenantId: string,
    event: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.broadcast(`pdv:tenant:${tenantId}:tables`, event, { ...payload, tenantId });
  },

  async notifyShift(
    tenantId: string,
    terminalId: string,
    event: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.broadcast(`pdv:tenant:${tenantId}:shift:${terminalId}`, event, {
      ...payload,
      tenantId,
      terminalId,
    });
  },

  async notifyCatalog(
    tenantId: string,
    event: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.broadcast(`pdv:tenant:${tenantId}:catalog`, event, { ...payload, tenantId });
  },
};
