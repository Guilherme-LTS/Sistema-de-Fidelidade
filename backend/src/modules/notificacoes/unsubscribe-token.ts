import crypto from "node:crypto";
import { env } from "../../config/env.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getUnsubscribeSecret(): string {
  return env.OTP_SECRET || env.CRON_SECRET || "pontus-unsub-dev-secret";
}

/**
 * Gera token assinado por HMAC-SHA256 para descadastro LGPD sem login/senha.
 */
export function createUnsubscribeToken(consumerProfileId: string): string {
  const payload = Buffer.from(consumerProfileId, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getUnsubscribeSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

/**
 * Valida assinatura HMAC-SHA256 em tempo constante e retorna o consumerProfileId ou null.
 */
export function verifyUnsubscribeToken(token: string): string | null {
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getUnsubscribeSecret())
    .update(payload)
    .digest("base64url");

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  let decoded: string;
  try {
    decoded = Buffer.from(payload, "base64url").toString("utf8");
  } catch {
    return null;
  }

  return UUID_REGEX.test(decoded) ? decoded : null;
}
