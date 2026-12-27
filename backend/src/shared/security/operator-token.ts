import crypto from "node:crypto";
import { env } from "../../config/env.js";
import type { TeamRole } from "./roles.js";

const OPERATOR_TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8 hours

export interface OperatorTokenInput {
  tenantId: string;
  tenantUserId: string;
  role: TeamRole;
  maxDiscountBps: number;
  name: string;
}

export interface OperatorTokenPayload extends OperatorTokenInput {
  iat: number;
  exp: number;
}

function getOperatorTokenSecret(): string {
  return env.OTP_SECRET || env.SUPABASE_SECRET_KEY || "dev-operator-token-secret";
}

function signSegment(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getOperatorTokenSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function signOperatorToken(payload: OperatorTokenInput): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload: OperatorTokenPayload = {
    tenantId: payload.tenantId,
    tenantUserId: payload.tenantUserId,
    role: payload.role,
    maxDiscountBps: payload.maxDiscountBps,
    name: payload.name,
    iat: nowSec,
    exp: nowSec + OPERATOR_TOKEN_TTL_SECONDS,
  };

  const encodedPayload = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const signature = signSegment(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifyOperatorToken(
  token: string,
  expectedTenantId: string
): OperatorTokenPayload | null {
  if (!token || !expectedTenantId) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  try {
    const expectedSig = signSegment(encodedPayload);
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");

    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const decoded = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as Partial<OperatorTokenPayload>;

    if (
      typeof decoded.tenantId !== "string" ||
      decoded.tenantId !== expectedTenantId ||
      typeof decoded.tenantUserId !== "string" ||
      !decoded.tenantUserId ||
      typeof decoded.role !== "string" ||
      typeof decoded.name !== "string" ||
      typeof decoded.maxDiscountBps !== "number" ||
      typeof decoded.exp !== "number"
    ) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (decoded.exp <= nowSec) {
      return null;
    }

    return decoded as OperatorTokenPayload;
  } catch {
    return null;
  }
}
