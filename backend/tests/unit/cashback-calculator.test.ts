import { describe, it, expect } from "vitest";
import {
  calculateCashbackEarn,
  calculatePointsFromNetCents,
  calculateRedemptionCap,
  DEFAULT_CASHBACK_SETTINGS,
  formatCentsBrl,
  parseReaisToCents,
} from "../../src/modules/cashback/cashback.calculator.js";

describe("Cashback Calculator (inteiro centavos & bps)", () => {
  it("converte strings BRL/EN e números para centavos inteiros sem erro de float", () => {
    expect(parseReaisToCents("R$ 33,33")).toBe(3333);
    expect(parseReaisToCents("1.234,56")).toBe(123456);
    expect(parseReaisToCents("100.5")).toBe(10050);
    expect(parseReaisToCents(19.99)).toBe(1999);
    expect(parseReaisToCents("0")).toBe(0);
    expect(() => parseReaisToCents(-10)).toThrow();
    expect(() => parseReaisToCents("abc")).toThrow();
  });

  it("formata centavos inteiros em BRL corretamente", () => {
    expect(formatCentsBrl(0)).toBe("R$ 0,00");
    expect(formatCentsBrl(5)).toBe("R$ 0,05");
    expect(formatCentsBrl(1250)).toBe("R$ 12,50");
    expect(formatCentsBrl(123456)).toBe("R$ 1.234,56");
    expect(formatCentsBrl(-500)).toBe("-R$ 5,00");
  });

  it("calcula cashback com arredondamento conservador para baixo (zero float drift)", () => {
    // R$ 33,33 * 5% = 166,65 centavos -> floor = 166 centavos (R$ 1,66)
    expect(
      calculateCashbackEarn(3333, DEFAULT_CASHBACK_SETTINGS, false)
    ).toBe(166);

    // R$ 100,00 * 7,5% (750 bps) = 750 centavos
    expect(
      calculateCashbackEarn(
        10000,
        { ...DEFAULT_CASHBACK_SETTINGS, rateBps: 750 },
        false
      )
    ).toBe(750);
  });

  it("respeita pedido mínimo para acúmulo e política anti-corrente", () => {
    const settings = {
      ...DEFAULT_CASHBACK_SETTINGS,
      minPurchaseCents: 5000,
      earnOnRedemptionOrder: "none" as const,
    };

    expect(calculateCashbackEarn(4999, settings, false)).toBe(0);
    expect(calculateCashbackEarn(5000, settings, false)).toBe(250);
    // Com resgate e modo 'none', cashback ganho é zero
    expect(calculateCashbackEarn(10000, settings, true)).toBe(0);
    // Com resgate e modo 'net_paid_only', calcula sobre valor líquido
    expect(
      calculateCashbackEarn(
        7000,
        { ...settings, earnOnRedemptionOrder: "net_paid_only" },
        true
      )
    ).toBe(350);
  });

  it("aplica teto percentual, saldo disponível e mínimos no resgate", () => {
    const settings = {
      minRedemptionCents: 500, // R$ 5,00
      minOrderForRedemptionCents: 3000, // R$ 30,00
      maxRedemptionPercentBps: 3000, // 30%
    };

    // Pedido abaixo do mínimo
    const tooSmallOrder = calculateRedemptionCap(2000, 5000, settings);
    expect(tooSmallOrder.eligible).toBe(false);
    expect(tooSmallOrder.maxAllowedCents).toBe(0);

    // Pedido de R$ 100,00 com saldo de R$ 50,00 -> teto 30% = R$ 30,00
    const capped = calculateRedemptionCap(10000, 5000, settings);
    expect(capped.eligible).toBe(true);
    expect(capped.maxAllowedCents).toBe(3000);
    expect(capped.percentCapCents).toBe(3000);

    // Saldo menor que mínimo de resgate
    const lowBalance = calculateRedemptionCap(10000, 499, settings);
    expect(lowBalance.eligible).toBe(false);

    // Teto da compra (R$ 30,00 * 10% = R$ 3,00) < mínimo de resgate (R$ 5,00)
    const capBelowMin = calculateRedemptionCap(3000, 1000, {
      ...settings,
      maxRedemptionPercentBps: 1000,
    });
    expect(capBelowMin.eligible).toBe(false);
  });

  it("calcula pontos híbridos com base no valor líquido pago em centavos", () => {
    expect(calculatePointsFromNetCents(7599, 1.0)).toBe(75);
    expect(calculatePointsFromNetCents(10000, 2.5)).toBe(40);
    expect(calculatePointsFromNetCents(0, 1.0)).toBe(0);
  });
});
