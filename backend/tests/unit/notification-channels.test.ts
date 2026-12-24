import { describe, it, expect } from "vitest";
import {
  SmsChannel,
  normalizeSmsTextGsm7,
} from "../../src/infra/notifications/channels/sms.channel.js";
import {
  WhatsAppCloudChannel,
  buildWhatsAppTemplatePayload,
} from "../../src/infra/notifications/channels/whatsapp-cloud.channel.js";
import { computeNextAttemptAt } from "../../src/modules/notificacoes/outbox.service.js";
import {
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../../src/modules/notificacoes/unsubscribe-token.js";

describe("Multi-Channel Notification Adapters & Outbox Backoff", () => {
  it("normalizes Portuguese SMS text into GSM-7 ASCII and enforces 160-char ceiling", () => {
    const raw =
      "Olá! Você ganhou 50 pontos no “Açaí & Café” — aproveite já para resgatar seu prêmio!";
    const normalized = normalizeSmsTextGsm7(raw);

    expect(normalized).toBe(
      'Ola! Voce ganhou 50 pontos no "Acai & Cafe" - aproveite ja para resgatar seu premio!'
    );
    // Garante somente caracteres ASCII imprimíveis (sem forçar UCS-2)
    expect(/^[\x20-\x7E]+$/.test(normalized)).toBe(true);

    const extended = "Cupom `VIP` {10%} [hoje] ^ ~ | \\ ok";
    const normalizedExt = normalizeSmsTextGsm7(extended);
    expect(normalizedExt).toBe("Cupom 'VIP' 10% hoje ok");
    expect(/[`^\\{}[~\]|]/.test(normalizedExt)).toBe(false);

    const longInput = "A".repeat(220);
    const truncated = normalizeSmsTextGsm7(longInput, 160);
    expect(truncated.length).toBeLessThanOrEqual(160);
    expect(truncated.endsWith("...")).toBe(true);
  });

  it("computes exponential backoff intervals (1m -> 5m -> 15m -> 60m)", () => {
    const base = new Date("2026-12-14T00:00:00.000Z");

    expect(computeNextAttemptAt(1, base).toISOString()).toBe("2026-12-14T00:01:00.000Z");
    expect(computeNextAttemptAt(2, base).toISOString()).toBe("2026-12-14T00:05:00.000Z");
    expect(computeNextAttemptAt(3, base).toISOString()).toBe("2026-12-14T00:15:00.000Z");
    expect(computeNextAttemptAt(4, base).toISOString()).toBe("2026-12-14T01:00:00.000Z");
  });

  it("builds official Meta Cloud API template payload and fails safely when unconfigured", async () => {
    const payload = buildWhatsAppTemplatePayload(
      "+55 (11) 99999-8888",
      "pontus_pontos_ganhos",
      ["Guilherme", "25", "Pontus"]
    );

    expect(payload).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "5511999998888",
      type: "template",
      template: {
        name: "pontus_pontos_ganhos",
        language: { code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "Guilherme" },
              { type: "text", text: "25" },
              { type: "text", text: "Pontus" },
            ],
          },
        ],
      },
    });

    const channel = new WhatsAppCloudChannel();
    if (!channel.isConfigured()) {
      const res = await channel.send({
        id: "msg-wa-1",
        recipientAddress: "+5511999998888",
        payload: { templateName: "pontus_pontos_ganhos", bodyParams: ["Teste"] },
      });
      expect(res.success).toBe(false);
      expect(res.retryable).toBe(false);
      expect(res.error).toBe("META_WHATSAPP_NOT_CONFIGURED");
    }
  });

  it("fails SMS safely without crashing when Zenvia env vars are absent", async () => {
    const channel = new SmsChannel();
    if (!channel.isConfigured()) {
      const res = await channel.send({
        id: "msg-sms-1",
        recipientAddress: "+5511999998888",
        payload: { text: "Você ganhou 10 pontos!" },
      });
      expect(res.success).toBe(false);
      expect(res.retryable).toBe(false);
      expect(res.error).toBe("ZENVIA_SMS_NOT_CONFIGURED");
    }
  });

  it("signs and verifies LGPD unsubscribe HMAC tokens cleanly", () => {
    const profileId = "11111111-1111-4000-8000-000000000099";
    const token = createUnsubscribeToken(profileId);
    expect(verifyUnsubscribeToken(token)).toBe(profileId);

    const [payload, sig] = token.split(".");
    const tampered = `${payload}.${sig.slice(0, -2)}AA`;
    expect(verifyUnsubscribeToken(tampered)).toBeNull();
    expect(verifyUnsubscribeToken("invalid-token")).toBeNull();
  });
});
