export type EarnOnRedemptionOrder = "net_paid_only" | "none";
export type HybridEarnMode = "both" | "choose_at_checkout";

export interface CashbackSettingsDto {
  rateBps: number;
  minPurchaseCents: number;
  gracePeriodDays: number;
  expirationDays: number;
  minRedemptionCents: number;
  minOrderForRedemptionCents: number;
  maxRedemptionPercentBps: number;
  earnOnRedemptionOrder: EarnOnRedemptionOrder;
  hybridEarnMode: HybridEarnMode;
  allowCombinedRedemption: boolean;
  requirePinAboveCents: number | null;
  expiringReminderDays: number;
  regulationNotes: string | null;
}

export const DEFAULT_CASHBACK_SETTINGS: CashbackSettingsDto = {
  rateBps: 500, // 5.00%
  minPurchaseCents: 0,
  gracePeriodDays: 0,
  expirationDays: 45,
  minRedemptionCents: 100, // R$ 1,00
  minOrderForRedemptionCents: 0,
  maxRedemptionPercentBps: 3000, // 30.00%
  earnOnRedemptionOrder: "net_paid_only",
  hybridEarnMode: "both",
  allowCombinedRedemption: false,
  requirePinAboveCents: null,
  expiringReminderDays: 7,
  regulationNotes: null,
};

/**
 * Converte um valor em Reais (number ou string pt-BR/en-US) para centavos inteiros
 * sem acumular erro de ponto flutuante.
 */
export function parseReaisToCents(input: number | string): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) {
      throw new Error("Valor em reais inválido.");
    }
    return parseReaisToCents(input.toFixed(2));
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Valor em reais inválido.");
  }

  // Aceita "1.234,56", "1234,56", "1234.56", "R$ 12,50"
  let cleaned = trimmed.replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (cleaned.includes(",") && cleaned.includes(".")) {
    // Assume formato pt-BR: ponto é milhar, vírgula é decimal
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    cleaned = cleaned.replace(",", ".");
  }

  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Valor em reais inválido.");
  }

  const [reaisPart, fracPart = ""] = cleaned.split(".");
  const centsPart = fracPart.padEnd(2, "0");
  const cents = Number(reaisPart) * 100 + Number(centsPart);
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new Error("Valor em reais fora do limite permitido.");
  }
  return cents;
}

/**
 * Formata centavos inteiros para string monetária brasileira (ex: 1250 -> "R$ 12,50").
 */
export function formatCentsBrl(cents: number): string {
  const safe = Math.trunc(cents);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const reais = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedReais = reais.toLocaleString("pt-BR");
  return `${negative ? "-" : ""}R$ ${formattedReais},${String(rem).padStart(2, "0")}`;
}

/**
 * Calcula o cashback ganho em centavos inteiros (arredondamento conservador para baixo).
 * Usa exclusivamente aritmética inteira com bps (100 bps = 1%).
 */
export function calculateCashbackEarn(
  netOrderCents: number,
  settings: Pick<CashbackSettingsDto, "rateBps" | "minPurchaseCents" | "earnOnRedemptionOrder">,
  hadRedemption: boolean
): number {
  if (!Number.isInteger(netOrderCents) || netOrderCents <= 0) {
    return 0;
  }

  if (hadRedemption && settings.earnOnRedemptionOrder === "none") {
    return 0;
  }

  if (netOrderCents < settings.minPurchaseCents) {
    return 0;
  }

  return Math.floor((netOrderCents * settings.rateBps) / 10000);
}

export interface RedemptionCapResult {
  eligible: boolean;
  maxAllowedCents: number;
  percentCapCents: number;
  reason: string | null;
}

/**
 * Calcula o limite máximo permitido para resgate de cashback em uma compra.
 */
export function calculateRedemptionCap(
  grossOrderCents: number,
  availableCents: number,
  settings: Pick<
    CashbackSettingsDto,
    "minRedemptionCents" | "minOrderForRedemptionCents" | "maxRedemptionPercentBps"
  >
): RedemptionCapResult {
  if (!Number.isInteger(grossOrderCents) || grossOrderCents <= 0) {
    return {
      eligible: false,
      maxAllowedCents: 0,
      percentCapCents: 0,
      reason: "O valor da compra deve ser maior que zero.",
    };
  }

  const percentCapCents = Math.floor((grossOrderCents * settings.maxRedemptionPercentBps) / 10000);

  if (grossOrderCents < settings.minOrderForRedemptionCents) {
    return {
      eligible: false,
      maxAllowedCents: 0,
      percentCapCents,
      reason: `Pedido mínimo para usar cashback: ${formatCentsBrl(settings.minOrderForRedemptionCents)}.`,
    };
  }

  const safeAvailable = Math.max(0, Math.trunc(availableCents));
  const rawMax = Math.min(safeAvailable, percentCapCents, grossOrderCents);

  if (safeAvailable < settings.minRedemptionCents) {
    return {
      eligible: false,
      maxAllowedCents: 0,
      percentCapCents,
      reason: `Saldo mínimo para resgate é ${formatCentsBrl(settings.minRedemptionCents)}.`,
    };
  }

  if (rawMax < settings.minRedemptionCents) {
    return {
      eligible: false,
      maxAllowedCents: 0,
      percentCapCents,
      reason: `O teto máximo desta compra (${formatCentsBrl(percentCapCents)}) é menor que o resgate mínimo (${formatCentsBrl(settings.minRedemptionCents)}).`,
    };
  }

  return {
    eligible: true,
    maxAllowedCents: rawMax,
    percentCapCents,
    reason: null,
  };
}

/**
 * Calcula pontos de fidelidade a partir do valor líquido efetivamente pago (em centavos).
 * Evita float drift convertendo `pointsConversionReal` para centavos antes da divisão inteira.
 */
export function calculatePointsFromNetCents(
  netOrderCents: number,
  pointsConversionReal: number
): number {
  if (!Number.isInteger(netOrderCents) || netOrderCents <= 0) {
    return 0;
  }
  const divisorCents = Math.max(1, Math.round(pointsConversionReal * 100));
  return Math.floor(netOrderCents / divisorCents);
}
