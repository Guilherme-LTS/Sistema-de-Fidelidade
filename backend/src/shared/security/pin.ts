import crypto from "node:crypto";
import { promisify } from "node:util";
import { and, asc, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { tenantUsers } from "../../infra/database/schema.js";
import { AppError, ConflictError, ForbiddenError } from "../errors/app-error.js";
import { logAuditEvent } from "../audit.service.js";
import { ALL_ACTIVE_TEAM_ROLES, SUPERVISOR_ROLES, type TeamRole } from "./roles.js";

const PIN_REGEX = /^\d{4,6}$/;
const REPEATED_PIN_REGEX = /^(\d)\1+$/;
const WEAK_PIN_SEQUENCES = new Set([
  "0123",
  "1234",
  "2345",
  "3456",
  "4567",
  "5678",
  "6789",
  "9876",
  "8765",
  "7654",
  "6543",
  "5432",
  "4321",
  "3210",
  "012345",
  "123456",
  "654321",
  "543210",
  "432109",
  "321098",
  "210987",
  "987654",
]);

export function assertStrongPin(pin: string): void {
  const normalized = pin.trim();
  if (!PIN_REGEX.test(normalized)) {
    throw new AppError("O PIN deve conter entre 4 e 6 dígitos numéricos.", 400, "INVALID_PIN_FORMAT");
  }
  if (REPEATED_PIN_REGEX.test(normalized) || WEAK_PIN_SEQUENCES.has(normalized)) {
    throw new AppError(
      "PIN muito fraco. Evite dígitos repetidos ou sequências óbvias.",
      400,
      "WEAK_PIN"
    );
  }
}

export async function assertPinUniqueInTenant(
  tenantId: string,
  pin: string,
  excludeTenantUserId?: string,
  tx?: any
): Promise<void> {
  const executor = tx || db;
  const conditions = [
    eq(tenantUsers.tenantId, tenantId),
    eq(tenantUsers.isActive, true),
    eq(tenantUsers.status, "active"),
    isNull(tenantUsers.deletedAt),
    isNotNull(tenantUsers.pinHash),
  ];

  if (excludeTenantUserId) {
    conditions.push(ne(tenantUsers.id, excludeTenantUserId));
  }

  const candidates = await executor
    .select({
      id: tenantUsers.id,
      pinHash: tenantUsers.pinHash,
    })
    .from(tenantUsers)
    .where(and(...conditions))
    .orderBy(asc(tenantUsers.createdAt), asc(tenantUsers.id));

  for (const candidate of candidates) {
    if (await verifyPinAsync(pin, candidate.pinHash)) {
      throw new ConflictError(
        "Este PIN já está em uso por outro colaborador ativo. Escolha outro PIN."
      );
    }
  }
}
const SCRYPT_KEYLEN = 64;
const scryptAsync = promisify(crypto.scrypt);

const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

interface PinLockoutEntry {
  failures: number;
  lockedUntil: number;
}

const pinLockoutMap = new Map<string, PinLockoutEntry>();

export function resetPinLockoutForTests(): void {
  pinLockoutMap.clear();
}

function getLockoutKey(tenantId: string, scope: "supervisor" | "operator"): string {
  return `${tenantId}:${scope}`;
}

function assertPinNotLocked(tenantId: string, scope: "supervisor" | "operator"): void {
  const key = getLockoutKey(tenantId, scope);
  const entry = pinLockoutMap.get(key);
  if (!entry) return;
  const now = Date.now();
  if (entry.lockedUntil > now) {
    throw new AppError(
      "Muitas tentativas incorretas de PIN. Aguarde 15 minutos.",
      429,
      "PIN_LOCKED"
    );
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    pinLockoutMap.delete(key);
  }
}

function recordPinFailure(tenantId: string, scope: "supervisor" | "operator"): void {
  const key = getLockoutKey(tenantId, scope);
  const now = Date.now();
  const prev = pinLockoutMap.get(key);
  const failures =
    prev && (prev.lockedUntil === 0 || prev.lockedUntil > now) ? prev.failures + 1 : 1;
  const isNowLocked = failures >= MAX_PIN_ATTEMPTS;
  const lockedUntil = isNowLocked ? now + LOCKOUT_MS : 0;
  pinLockoutMap.set(key, { failures, lockedUntil });

  void logAuditEvent({
    tenantId,
    action: (isNowLocked ? "PIN_LOCKOUT" : "PIN_VERIFY_FAILED") as any,
    entityType: "PIN",
    metadata: {
      scope,
      failures,
      lockedUntil: isNowLocked ? new Date(lockedUntil).toISOString() : null,
    },
    status: "FALHA",
  }).catch(() => {});
}

function clearPinFailures(tenantId: string, scope: "supervisor" | "operator"): void {
  pinLockoutMap.delete(getLockoutKey(tenantId, scope));
}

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

export async function hashPinAsync(pin: string): Promise<string> {
  const normalized = pin.trim();
  if (!PIN_REGEX.test(normalized)) {
    throw new AppError("O PIN deve conter entre 4 e 6 dígitos numéricos.", 400, "INVALID_PIN_FORMAT");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(normalized, salt, SCRYPT_KEYLEN)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPinAsync(
  pin: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash || !pin) return false;
  const normalized = pin.trim();
  if (!PIN_REGEX.test(normalized)) return false;

  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;

  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const derived = (await scryptAsync(normalized, salt, SCRYPT_KEYLEN)) as Buffer;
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
  tx?: any,
  staffUserId?: string
): Promise<VerifiedStaffMember> {
  assertPinNotLocked(tenantId, "supervisor");

  const executor = tx || db;
  const conditions = [
    eq(tenantUsers.tenantId, tenantId),
    eq(tenantUsers.isActive, true),
    eq(tenantUsers.status, "active"),
    isNull(tenantUsers.deletedAt),
    isNotNull(tenantUsers.pinHash),
    inArray(tenantUsers.role, allowedRoles),
  ];

  if (staffUserId) {
    conditions.push(eq(tenantUsers.id, staffUserId));
  }

  const candidates = await executor
    .select({
      id: tenantUsers.id,
      name: tenantUsers.name,
      role: tenantUsers.role,
      pinHash: tenantUsers.pinHash,
      maxDiscountBps: tenantUsers.maxDiscountBps,
    })
    .from(tenantUsers)
    .where(and(...conditions))
    .orderBy(asc(tenantUsers.createdAt), asc(tenantUsers.id));

  for (const candidate of candidates) {
    if (await verifyPinAsync(pin, candidate.pinHash)) {
      clearPinFailures(tenantId, "supervisor");
      return {
        id: candidate.id,
        name: candidate.name,
        role: candidate.role as TeamRole,
        maxDiscountBps: candidate.maxDiscountBps,
      };
    }
  }

  recordPinFailure(tenantId, "supervisor");
  throw new ForbiddenError("PIN de supervisor inválido.");
}

export async function verifyOperatorPin(
  tenantId: string,
  pin: string,
  tx?: any,
  staffUserId?: string
): Promise<VerifiedStaffMember> {
  assertPinNotLocked(tenantId, "operator");

  const executor = tx || db;
  const conditions = [
    eq(tenantUsers.tenantId, tenantId),
    eq(tenantUsers.isActive, true),
    eq(tenantUsers.status, "active"),
    isNull(tenantUsers.deletedAt),
    isNotNull(tenantUsers.pinHash),
    inArray(tenantUsers.role, ALL_ACTIVE_TEAM_ROLES),
  ];

  if (staffUserId) {
    conditions.push(eq(tenantUsers.id, staffUserId));
  }

  const candidates = await executor
    .select({
      id: tenantUsers.id,
      name: tenantUsers.name,
      role: tenantUsers.role,
      pinHash: tenantUsers.pinHash,
      maxDiscountBps: tenantUsers.maxDiscountBps,
    })
    .from(tenantUsers)
    .where(and(...conditions))
    .orderBy(asc(tenantUsers.createdAt), asc(tenantUsers.id));

  for (const candidate of candidates) {
    if (await verifyPinAsync(pin, candidate.pinHash)) {
      clearPinFailures(tenantId, "operator");
      return {
        id: candidate.id,
        name: candidate.name,
        role: candidate.role as TeamRole,
        maxDiscountBps: candidate.maxDiscountBps,
      };
    }
  }

  recordPinFailure(tenantId, "operator");
  throw new ForbiddenError("PIN de operador inválido.");
}
