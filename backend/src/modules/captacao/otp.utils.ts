import crypto from "node:crypto";
import { env } from "../../config/env.js";

/**
 * Gera código numérico seguro de N dígitos via crypto.randomInt.
 */
export function generateNumericOtp(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += crypto.randomInt(0, 10).toString();
  }
  return code;
}

/**
 * Hash SHA-256 com salt determinístico vinculado ao perfil + alvo + segredo da aplicação.
 */
export function hashOtpCode(code: string, consumerProfileId: string, targetEmail: string): string {
  const pepper = process.env.CRON_SECRET || env.SUPABASE_SECRET_KEY || "pontus-otp-fallback-pepper";
  const normalized = `${pepper}:${consumerProfileId}:${targetEmail.trim().toLowerCase()}:${code.trim()}`;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

/**
 * Comparação em tempo constante contra timing attacks.
 */
export function verifyOtpHash(
  code: string,
  consumerProfileId: string,
  targetEmail: string,
  expectedHash: string
): boolean {
  const candidate = hashOtpCode(code, consumerProfileId, targetEmail);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

/**
 * Normaliza telefone brasileiro para E.164 (+55DDDNÚMERO) com validação de DDD e comprimento.
 */
export function normalizeBrazilianPhone(raw: string): {
  isValid: boolean;
  e164: string;
  error?: string;
} {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }

  if (digits.length !== 10 && digits.length !== 11) {
    return {
      isValid: false,
      e164: "",
      error: "Telefone inválido. Informe DDD + número (ex: (11) 99999-9999).",
    };
  }

  const ddd = Number(digits.slice(0, 2));
  if (Number.isNaN(ddd) || ddd < 11 || ddd > 99) {
    return {
      isValid: false,
      e164: "",
      error: "DDD inválido. Informe um DDD brasileiro válido.",
    };
  }

  // Celulares de 11 dígitos devem começar com 9 após o DDD
  if (digits.length === 11 && digits[2] !== "9") {
    return {
      isValid: false,
      e164: "",
      error: "Número de celular inválido (deve iniciar com 9 após o DDD).",
    };
  }

  // Rejeita sequências repetidas óbvias (ex: 11999999999)
  if (/^(\d)\1+$/.test(digits.slice(2))) {
    return {
      isValid: false,
      e164: "",
      error: "Telefone inválido.",
    };
  }

  return {
    isValid: true,
    e164: `+55${digits}`,
  };
}

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const [local, domain] = trimmed.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (local.length < 8) return "***";
  const ddd = local.slice(0, 2);
  const tail = local.slice(-4);
  return `(${ddd}) *****-${tail}`;
}
