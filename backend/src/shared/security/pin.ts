import crypto from "node:crypto";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { tenantUsers } from "../../infra/database/schema.js";
import { AppError, ForbiddenError } from "../errors/app-error.js";
import { ALL_ACTIVE_TEAM_ROLES, SUPERVISOR_ROLES, type TeamRole } from "./roles.js";

const PIN_REGEX = /^\d{4,6}$/;
const SCRYPT_KEYLEN = 64;

export function hashPin(pin: string): string {
  const normalized = pin.trim();
  if (!PIN_REGEX.test(normalized)) {
    throw new AppError("O PIN deve conter entre 4 e 6 dígitos numéricos.", 400, "INVALID_PIN_FORMAT");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(normalized, salt, SCRYPT_KEYLEN).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !pin) return false;
  const normalized = pin.trim();
  if (!PIN_REGEX.test(normalized)) return false;

  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;

  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const derived = crypto.scryptSync(normalized, salt, SCRYPT_KEYLEN);
    const storedBuf = Buffer.from(keyHex, "hex");
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export interface VerifiedStaffMember {
  id: string;
  name: string;
  role: TeamRole;
  maxDiscountBps: number;
}

export async function verifySupervisorPin(
  tenantId: string,
  pin: string,
  allowedRoles: TeamRole[] = SUPERVISOR_ROLES,
  tx?: any
): Promise<VerifiedStaffMember> {
  const executor = tx || db;
  const candidates = await executor
    .select({
      id: tenantUsers.id,
      name: tenantUsers.name,
      role: tenantUsers.role,
      pinHash: tenantUsers.pinHash,
      maxDiscountBps: tenantUsers.maxDiscountBps,
    })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, tenantId),
        eq(tenantUsers.isActive, true),
        eq(tenantUsers.status, "active"),
        isNull(tenantUsers.deletedAt),
        isNotNull(tenantUsers.pinHash),
        inArray(tenantUsers.role, allowedRoles)
      )
    );

  for (const candidate of candidates) {
    if (verifyPin(pin, candidate.pinHash)) {
      return {
        id: candidate.id,
        name: candidate.name,
        role: candidate.role as TeamRole,
        maxDiscountBps: candidate.maxDiscountBps,
      };
    }
  }

  throw new ForbiddenError("PIN de supervisor inválido.");
}

export async function verifyOperatorPin(
  tenantId: string,
  pin: string,
  tx?: any
): Promise<VerifiedStaffMember> {
  const executor = tx || db;
  const candidates = await executor
    .select({
      id: tenantUsers.id,
      name: tenantUsers.name,
      role: tenantUsers.role,
      pinHash: tenantUsers.pinHash,
      maxDiscountBps: tenantUsers.maxDiscountBps,
    })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, tenantId),
        eq(tenantUsers.isActive, true),
        eq(tenantUsers.status, "active"),
        isNull(tenantUsers.deletedAt),
        isNotNull(tenantUsers.pinHash),
        inArray(tenantUsers.role, ALL_ACTIVE_TEAM_ROLES)
      )
    );

  for (const candidate of candidates) {
    if (verifyPin(pin, candidate.pinHash)) {
      return {
        id: candidate.id,
        name: candidate.name,
        role: candidate.role as TeamRole,
        maxDiscountBps: candidate.maxDiscountBps,
      };
    }
  }

  throw new ForbiddenError("PIN de operador inválido.");
}
