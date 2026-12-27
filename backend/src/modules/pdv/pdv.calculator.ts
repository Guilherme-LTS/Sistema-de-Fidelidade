import { AppError } from "../../shared/errors/app-error.js";

export interface LineTotalInput {
  unitPriceCents: number;
  quantityMillis: number;
  modifiersTotalCents?: number;
  discountCents?: number;
}

export interface OrderTotalItemInput {
  lineTotalCents: number;
  loyaltyEligible: boolean;
}

export interface OrderTotalsInput {
  items: OrderTotalItemInput[];
  orderDiscountCents?: number;
  serviceFeeBps?: number;
  deliveryFeeCents?: number;
}

export interface OrderTotalsResult {
  subtotalCents: number;
  discountCents: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  eligibleLoyaltyCents: number;
}

export interface ScaleBarcodeConfig {
  pluLength?: 4 | 5;
  mode?: "weight" | "price";
  productUnit?: string;
}

export interface ScaleBarcodeResult {
  isScaleBarcode: boolean;
  plu?: string;
  weightGrams?: number;
  quantityMillis?: number;
  totalPriceCents?: number;
}

export interface ExpectedCashInput {
  openingFloatCents: number;
  cashSalesNetCents: number;
  suppliesCents: number;
  bleedsCents: number;
  expensesCents: number;
  cashRefundsCents: number;
}

/**
 * Calcula o total de uma linha do pedido em centavos inteiros BRL.
 * quantityMillis: 1000 = 1 unidade/kg/L; 750 = 0,750 kg (750g).
 */
export function calculateLineTotalCents({
  unitPriceCents,
  quantityMillis,
  modifiersTotalCents = 0,
  discountCents = 0,
}: LineTotalInput): number {
  const base = Math.round((unitPriceCents * quantityMillis) / 1000);
  const mods = Math.round((modifiersTotalCents * quantityMillis) / 1000);
  return Math.max(0, base + mods - discountCents);
}

/**
 * Calcula os totais consolidados de um pedido em centavos inteiros BRL.
 * ADR-08: eligibleLoyaltyCents considera apenas itens elegíveis menos a fração
 * proporcional do desconto global — NUNCA inclui taxa de serviço nem frete.
 */
export function calculateOrderTotals({
  items,
  orderDiscountCents = 0,
  serviceFeeBps = 0,
  deliveryFeeCents = 0,
}: OrderTotalsInput): OrderTotalsResult {
  let subtotalCents = 0;
  let eligibleRawCents = 0;

  for (const item of items) {
    const line = Math.max(0, Math.round(item.lineTotalCents));
    subtotalCents += line;
    if (item.loyaltyEligible) {
      eligibleRawCents += line;
    }
  }

  const clampedDiscount = Math.min(Math.max(0, Math.round(orderDiscountCents)), subtotalCents);
  const netSubtotal = subtotalCents - clampedDiscount;
  const normalizedServiceBps = Math.max(0, Math.round(serviceFeeBps));
  const serviceFeeCents = Math.round((netSubtotal * normalizedServiceBps) / 10000);
  const normalizedDeliveryCents = Math.max(0, Math.round(deliveryFeeCents));
  const totalCents = netSubtotal + serviceFeeCents + normalizedDeliveryCents;

  let eligibleLoyaltyCents = 0;
  if (subtotalCents > 0 && eligibleRawCents > 0) {
    const proportionalDiscount =
      clampedDiscount > 0 ? Math.round((clampedDiscount * eligibleRawCents) / subtotalCents) : 0;
    eligibleLoyaltyCents = Math.max(0, eligibleRawCents - proportionalDiscount);
  }

  return {
    subtotalCents,
    discountCents: clampedDiscount,
    serviceFeeCents,
    deliveryFeeCents: normalizedDeliveryCents,
    totalCents,
    eligibleLoyaltyCents,
  };
}

/**
 * Calcula o troco em centavos. Lança erro se o valor entregue for inferior ao aplicado.
 */
export function calculateChangeCents(amountAppliedCents: number, tenderedCents: number): number {
  const applied = Math.round(amountAppliedCents);
  const tendered = Math.round(tenderedCents);

  if (tendered < applied) {
    throw new AppError(
      "O valor entregue não pode ser inferior ao valor aplicado.",
      400,
      "INSUFFICIENT_TENDERED_AMOUNT"
    );
  }

  return tendered - applied;
}

/**
 * Divide um total em centavos em partes iguais com soma exata.
 * O resto (+1 centavo) é distribuído nas primeiras parcelas.
 */
export function splitEqualCents(totalCents: number, parts: number): number[] {
  const normalizedTotal = Math.round(totalCents);
  const normalizedParts = Math.trunc(parts);

  if (!Number.isFinite(normalizedTotal) || normalizedTotal < 0) {
    throw new AppError("Valor total inválido para divisão.", 400, "INVALID_SPLIT_TOTAL");
  }
  if (!Number.isFinite(normalizedParts) || normalizedParts < 1) {
    throw new AppError("Número de parcelas deve ser pelo menos 1.", 400, "INVALID_SPLIT_PARTS");
  }

  const base = Math.floor(normalizedTotal / normalizedParts);
  const remainder = normalizedTotal - base * normalizedParts;

  return Array.from({ length: normalizedParts }, (_, index) =>
    index < remainder ? base + 1 : base
  );
}

/**
 * Valida dígito verificador EAN-13.
 */
function hasValidEan13CheckDigit(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const num = Number(digits[i]);
    sum += i % 2 === 0 ? num : num * 3;
  }
  const expectedCheck = (10 - (sum % 10)) % 10;
  return expectedCheck === Number(digits[12]);
}

/**
 * Decodifica códigos de barras EAN-13 de balança (prefixo '2').
 * Padrão BR: 2 + PLU (4 ou 5 dígitos) + valor (peso em gramas ou preço em centavos) + DV.
 * Default: pluLength = 5, mode = "weight".
 */
export function parseScaleEan13Barcode(
  barcode: string,
  config: ScaleBarcodeConfig = {}
): ScaleBarcodeResult {
  const cleaned = barcode.trim();
  if (!/^2\d{12}$/.test(cleaned)) {
    return { isScaleBarcode: false };
  }

  if (!hasValidEan13CheckDigit(cleaned)) {
    return { isScaleBarcode: false };
  }

  const pluLength = config.pluLength ?? 5;
  const mode = config.mode ?? "weight";

  const plu = cleaned.slice(1, 1 + pluLength);
  const valueStr = cleaned.slice(1 + pluLength, 12);
  const parsedValue = Number.parseInt(valueStr, 10);

  if (!Number.isFinite(parsedValue) || parsedValue < 0) {
    return { isScaleBarcode: false };
  }

  if (mode === "price") {
    return {
      isScaleBarcode: true,
      plu,
      totalPriceCents: parsedValue,
    };
  }

  const quantityMillis =
    config.productUnit?.toUpperCase() === "G" ? parsedValue * 1000 : parsedValue;

  return {
    isScaleBarcode: true,
    plu,
    weightGrams: parsedValue,
    quantityMillis,
  };
}

/**
 * Calcula o saldo esperado em dinheiro na gaveta ao longo ou no fechamento do turno.
 */
export function calculateExpectedCashCents({
  openingFloatCents,
  cashSalesNetCents,
  suppliesCents,
  bleedsCents,
  expensesCents,
  cashRefundsCents,
}: ExpectedCashInput): number {
  return (
    Math.round(openingFloatCents) +
    Math.round(cashSalesNetCents) +
    Math.round(suppliesCents) -
    Math.round(bleedsCents) -
    Math.round(expensesCents) -
    Math.round(cashRefundsCents)
  );
}
