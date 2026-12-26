import { describe, expect, it } from "vitest";
import {
  calculateChangeCents,
  calculateExpectedCashCents,
  calculateLineTotalCents,
  calculateOrderTotals,
  parseScaleEan13Barcode,
  splitEqualCents,
} from "../../src/modules/pdv/pdv.calculator.js";

/**
 * Helper puro para gerar um código EAN-13 válido a partir dos 12 primeiros dígitos.
 */
function withEan13CheckDigit(first12: string): string {
  if (!/^\d{12}$/.test(first12)) {
    throw new Error(`Prefixo EAN-13 inválido: ${first12}`);
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const n = Number(first12[i]);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const dv = (10 - (sum % 10)) % 10;
  return `${first12}${dv}`;
}

describe("PDV Calculator (Unit)", () => {
  describe("calculateLineTotalCents", () => {
    it("calcula unidades inteiras corretamente", () => {
      // 2x R$ 25,00 = R$ 50,00
      expect(
        calculateLineTotalCents({ unitPriceCents: 2500, quantityMillis: 2000 })
      ).toBe(5000);
    });

    it("calcula itens fracionados por KG (350g de R$ 89,90/kg)", () => {
      // 8990 * 350 / 1000 = 3146.5 -> Math.round = 3147 centavos
      expect(
        calculateLineTotalCents({ unitPriceCents: 8990, quantityMillis: 350 })
      ).toBe(3147);
    });

    it("soma modificadores proporcionalmente à quantidade", () => {
      // Base: R$ 30,00 + adicional R$ 5,00 = R$ 35,00 x 2 = R$ 70,00
      expect(
        calculateLineTotalCents({
          unitPriceCents: 3000,
          quantityMillis: 2000,
          modifiersTotalCents: 500,
        })
      ).toBe(7000);

      // Peso fracionado com adicional por kg: (8000 + 1000) * 0.5 = 4500
      expect(
        calculateLineTotalCents({
          unitPriceCents: 8000,
          quantityMillis: 500,
          modifiersTotalCents: 1000,
        })
      ).toBe(4500);
    });

    it("subtrai desconto da linha e faz clamp em 0 quando desconto excede o total", () => {
      expect(
        calculateLineTotalCents({
          unitPriceCents: 2000,
          quantityMillis: 1000,
          modifiersTotalCents: 500,
          discountCents: 300,
        })
      ).toBe(2200);

      expect(
        calculateLineTotalCents({
          unitPriceCents: 1000,
          quantityMillis: 1000,
          discountCents: 2500,
        })
      ).toBe(0);
    });
  });

  describe("calculateOrderTotals (ADR-08)", () => {
    it("EXCLUI serviceFeeCents (10%) e deliveryFeeCents de eligibleLoyaltyCents", () => {
      const result = calculateOrderTotals({
        items: [
          { lineTotalCents: 5000, loyaltyEligible: true },
          { lineTotalCents: 5000, loyaltyEligible: true },
        ],
        serviceFeeBps: 1000, // 10% = 1000¢
        deliveryFeeCents: 800, // R$ 8,00
      });

      expect(result.subtotalCents).toBe(10000);
      expect(result.discountCents).toBe(0);
      expect(result.serviceFeeCents).toBe(1000);
      expect(result.deliveryFeeCents).toBe(800);
      expect(result.totalCents).toBe(11800);
      // ADR-08: somente itens elegíveis, nunca taxa de serviço nem frete
      expect(result.eligibleLoyaltyCents).toBe(10000);
    });

    it("aloca desconto global proporcionalmente entre itens elegíveis e não elegíveis", () => {
      // Subtotal = 10000 (7000 elegível + 3000 não elegível)
      // Desconto global = 1000 (10%) -> 700 abatidos da base elegível -> 6300
      const result = calculateOrderTotals({
        items: [
          { lineTotalCents: 7000, loyaltyEligible: true },
          { lineTotalCents: 3000, loyaltyEligible: false },
        ],
        orderDiscountCents: 1000,
        serviceFeeBps: 1000, // 10% sobre subtotal líquido (9000) = 900
        deliveryFeeCents: 500,
      });

      expect(result.subtotalCents).toBe(10000);
      expect(result.discountCents).toBe(1000);
      expect(result.serviceFeeCents).toBe(900);
      expect(result.deliveryFeeCents).toBe(500);
      expect(result.totalCents).toBe(10400);
      expect(result.eligibleLoyaltyCents).toBe(6300);
    });

    it("retorna eligibleLoyaltyCents = 0 quando nenhum item é elegível", () => {
      const result = calculateOrderTotals({
        items: [{ lineTotalCents: 4000, loyaltyEligible: false }],
        serviceFeeBps: 1000,
        deliveryFeeCents: 700,
      });

      expect(result.totalCents).toBe(5100);
      expect(result.eligibleLoyaltyCents).toBe(0);
    });

    it("faz clamp do desconto global no subtotal", () => {
      const result = calculateOrderTotals({
        items: [{ lineTotalCents: 2000, loyaltyEligible: true }],
        orderDiscountCents: 9999,
        serviceFeeBps: 1000,
        deliveryFeeCents: 500,
      });

      expect(result.discountCents).toBe(2000);
      expect(result.serviceFeeCents).toBe(0);
      expect(result.totalCents).toBe(500);
      expect(result.eligibleLoyaltyCents).toBe(0);
    });
  });

  describe("calculateChangeCents", () => {
    it("retorna 0 para pagamento exato", () => {
      expect(calculateChangeCents(5000, 5000)).toBe(0);
    });

    it("calcula troco corretamente quando valor entregue é maior", () => {
      expect(calculateChangeCents(3750, 10000)).toBe(6250);
    });

    it("lança erro quando valor entregue é inferior ao valor aplicado", () => {
      expect(() => calculateChangeCents(5000, 4999)).toThrowError(
        /não pode ser inferior/i
      );
    });
  });

  describe("splitEqualCents", () => {
    it("divide valores ímpares garantindo soma exata (1000 / 3 = [334, 333, 333])", () => {
      const parts = splitEqualCents(1000, 3);
      expect(parts).toEqual([334, 333, 333]);
      expect(parts.reduce((acc, v) => acc + v, 0)).toBe(1000);
    });

    it("distribui o resto +1¢ nas primeiras parcelas e mantém soma exata", () => {
      const parts = splitEqualCents(1001, 4);
      expect(parts).toEqual([251, 250, 250, 250]);
      expect(parts.reduce((acc, v) => acc + v, 0)).toBe(1001);
    });

    it("trata divisão em 1 parte e total zero", () => {
      expect(splitEqualCents(1234, 1)).toEqual([1234]);
      expect(splitEqualCents(0, 3)).toEqual([0, 0, 0]);
    });

    it("lança erro para parâmetros inválidos", () => {
      expect(() => splitEqualCents(-100, 2)).toThrowError();
      expect(() => splitEqualCents(1000, 0)).toThrowError();
    });
  });

  describe("parseScaleEan13Barcode", () => {
    it("decodifica código de barras EAN-13 de balança válido em modo peso", () => {
      // Prefixo 2 + PLU 00123 (5 dígitos) + 00450g (6 dígitos) + DV
      const barcode = withEan13CheckDigit("200123000450");
      const parsed = parseScaleEan13Barcode(barcode);

      expect(parsed).toEqual({
        isScaleBarcode: true,
        plu: "00123",
        weightGrams: 450,
        quantityMillis: 450,
      });
    });

    it("decodifica código de barras EAN-13 de balança válido em modo preço", () => {
      // Prefixo 2 + PLU 0456 (4 dígitos) + 0002990 (7 dígitos = R$ 29,90) + DV
      const barcode = withEan13CheckDigit("204560002990");
      const parsed = parseScaleEan13Barcode(barcode, {
        pluLength: 4,
        mode: "price",
      });

      expect(parsed).toEqual({
        isScaleBarcode: true,
        plu: "0456",
        totalPriceCents: 2990,
      });
    });

    it("rejeita código de barras com dígito verificador inválido", () => {
      const valid = withEan13CheckDigit("200123000450");
      const badCheck = String((Number(valid[12]) + 1) % 10);
      const invalid = `${valid.slice(0, 12)}${badCheck}`;

      expect(parseScaleEan13Barcode(invalid)).toEqual({
        isScaleBarcode: false,
      });
    });

    it("identifica código EAN-13 comercial (prefixo 789) como não sendo balança", () => {
      const commercial = withEan13CheckDigit("789100010010");
      expect(parseScaleEan13Barcode(commercial)).toEqual({
        isScaleBarcode: false,
      });
    });
  });

  describe("calculateExpectedCashCents", () => {
    it("calcula o esperado em gaveta: fundo + vendas dinheiro + suprimentos - sangrias - despesas - estornos", () => {
      const expected = calculateExpectedCashCents({
        openingFloatCents: 20000, // R$ 200,00
        cashSalesNetCents: 15500, // R$ 155,00
        suppliesCents: 5000, // + R$ 50,00
        bleedsCents: 8000, // - R$ 80,00
        expensesCents: 1500, // - R$ 15,00
        cashRefundsCents: 2000, // - R$ 20,00
      });

      expect(expected).toBe(29000);
    });
  });
});
