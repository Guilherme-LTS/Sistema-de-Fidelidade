import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../src/infra/database/db.js";
import {
  cashbackLedger,
  cashbackLots,
  cashbackRedemptionItems,
  cashbackRedemptions,
  consumerProfiles,
  customers,
  tenants,
  transactions,
} from "../../src/infra/database/schema.js";
import { cashbackService } from "../../src/modules/cashback/cashback.service.js";
import { DEFAULT_CASHBACK_SETTINGS } from "../../src/modules/cashback/cashback.calculator.js";
import { transacoesService } from "../../src/modules/transacoes/transacoes.service.js";

const TENANT_A = "dddddddd-1111-4000-8000-000000000001";
const TENANT_B = "dddddddd-2222-4000-8000-000000000002";
const OPERATOR_A = "eeeeeeee-1111-4000-8000-000000000001";
// CPF válido sintético exclusivo desta suíte (não colide com registros de dev/produção)
const CPF_TEST = "39053344705";

async function cleanup() {
  await db.execute(sql`DELETE FROM transactions WHERE tenant_id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`);
  await db.execute(sql`DELETE FROM tenants WHERE id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`);
  await db.execute(sql`
    DELETE FROM consumer_profiles
    WHERE document = ${CPF_TEST}
      AND NOT EXISTS (
        SELECT 1 FROM customers c WHERE c.consumer_profile_id = consumer_profiles.id
      )
  `);
}

async function seedTenant(id: string, loyaltyEnabled: boolean, cashbackEnabled: boolean) {
  await db
    .insert(tenants)
    .values({
      id,
      name: `Cashback Test ${id.slice(-1)}`,
      slug: `cb-test-${id.slice(-4)}`,
      isActive: true,
      loyaltyEnabled,
      cashbackEnabled,
      pointsConversionReal: "1.00",
      loyaltyGracePeriodDays: 0,
      loyaltyExpirationDays: 90,
    })
    .onConflictDoUpdate({
      target: tenants.id,
      set: {
        loyaltyEnabled,
        cashbackEnabled,
        isActive: true,
      },
    });
}

describe("Cashback Closed-Loop Ledger & Concurrency Integration", () => {
  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
  });

  it("respeita os 4 modos de operação (pontos, cashback, híbrido, desativado)", async () => {
    // 1. Somente Pontos (loyalty=true, cashback=false)
    await seedTenant(TENANT_A, true, false);
    const pointsOnlyOrder = await cashbackService.processOrder({
      tenantId: TENANT_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      lgpdConsentimento: true,
    });
    expect(pointsOnlyOrder.cashbackEarnedCents).toBe(0);
    expect(pointsOnlyOrder.pointsEarned).toBe(100);

    // 2. Somente Cashback (loyalty=false, cashback=true) -> transacoesService bloqueia pontos novos com 403
    await db
      .update(tenants)
      .set({ loyaltyEnabled: false, cashbackEnabled: true })
      .where(eq(tenants.id, TENANT_A));

    await expect(
      transacoesService.lancarPontos({
        tenantId: TENANT_A,
        authUserId: OPERATOR_A,
        document: CPF_TEST,
        valor: 50,
      })
    ).rejects.toThrowError(/desativado/i);

    const cbOnlyOrder = await cashbackService.processOrder({
      tenantId: TENANT_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
    });
    expect(cbOnlyOrder.cashbackEarnedCents).toBe(500);
    expect(cbOnlyOrder.pointsEarned).toBe(0);

    // 3. Híbrido 'both' (loyalty=true, cashback=true) -> ambos sobre netPaidCents
    await db
      .update(tenants)
      .set({ loyaltyEnabled: true, cashbackEnabled: true })
      .where(eq(tenants.id, TENANT_A));

    const hybridBoth = await cashbackService.processOrder({
      tenantId: TENANT_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      redeemCents: 500, // net = R$ 95,00 (9500)
    });
    expect(hybridBoth.netPaidCents).toBe(9500);
    expect(hybridBoth.cashbackEarnedCents).toBe(475); // 5% de 9500
    expect(hybridBoth.pointsEarned).toBe(95); // R$ 95,00 / 1,00

    // 3b. Híbrido 'choose_at_checkout' escolhendo pontos
    await cashbackService.updateSettings(TENANT_A, {
      ...DEFAULT_CASHBACK_SETTINGS,
      hybridEarnMode: "choose_at_checkout",
    });
    const hybridChoice = await cashbackService.processOrder({
      tenantId: TENANT_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 5000,
      earnBenefit: "points",
    });
    expect(hybridChoice.cashbackEarnedCents).toBe(0);
    expect(hybridChoice.pointsEarned).toBe(50);

    // 4. Nenhum módulo ativo -> bloqueia novo crédito com 403 PROGRAM_DISABLED
    await db
      .update(tenants)
      .set({ loyaltyEnabled: false, cashbackEnabled: false })
      .where(eq(tenants.id, TENANT_A));

    await expect(
      cashbackService.processOrder({
        tenantId: TENANT_A,
        authUserId: OPERATOR_A,
        document: CPF_TEST,
        grossOrderCents: 5000,
      })
    ).rejects.toThrowError(/Nenhum programa de benefícios/i);

    // Mas permite resgate de saldo válido legado (CDC)!
    const legacyRedeem = await cashbackService.processOrder({
      tenantId: TENANT_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 5000,
      redeemCents: 200,
    });
    expect(legacyRedeem.redeemedCents).toBe(200);
    expect(legacyRedeem.cashbackEarnedCents).toBe(0);
    expect(legacyRedeem.pointsEarned).toBe(0);
  }, 25000);

  it("impede double-spend em resgates concorrentes com lock FOR UPDATE", async () => {
    await seedTenant(TENANT_A, false, true);
    await cashbackService.updateSettings(TENANT_A, {
      ...DEFAULT_CASHBACK_SETTINGS,
      rateBps: 1000, // 10%
      maxRedemptionPercentBps: 10000, // permite abater 100% para testar disputa do saldo inteiro
      earnOnRedemptionOrder: "none",
    });

    // Credita R$ 10,00 (1000 centavos)
    await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      lgpdConsentimento: true,
    });

    // Duas tentativas simultâneas de gastar todos os 1000 centavos com chaves diferentes
    const results = await Promise.allSettled([
      cashbackService.processOrder({
        tenantId: TENANT_A,
        operatorId: OPERATOR_A,
        authUserId: OPERATOR_A,
        document: CPF_TEST,
        grossOrderCents: 5000,
        redeemCents: 1000,
        idempotencyKey: "race-1",
      }),
      cashbackService.processOrder({
        tenantId: TENANT_A,
        operatorId: OPERATOR_A,
        authUserId: OPERATOR_A,
        document: CPF_TEST,
        grossOrderCents: 5000,
        redeemCents: 1000,
        idempotencyKey: "race-2",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const wallet = await cashbackService.getCustomerWallet(TENANT_A, CPF_TEST);
    expect(wallet.availableCents).toBe(0);
  }, 25000);

  it("garante idempotência por idempotencyKey sem duplicar lançamento", async () => {
    await seedTenant(TENANT_A, false, true);

    const first = await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      idempotencyKey: "idem-key-001",
      lgpdConsentimento: true,
    });
    const second = await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      idempotencyKey: "idem-key-001",
      lgpdConsentimento: true,
    });

    expect(first.idempotentReplay).toBe(false);
    expect(second.idempotentReplay).toBe(true);
    expect(second.lotId).toBe(first.lotId);

    const wallet = await cashbackService.getCustomerWallet(TENANT_A, CPF_TEST);
    expect(wallet.availableCents).toBe(500);
  }, 25000);

  it("consome lotes estritamente em ordem FIFO e registra cashback_redemption_items", async () => {
    await seedTenant(TENANT_A, false, true);
    await cashbackService.updateSettings(TENANT_A, {
      ...DEFAULT_CASHBACK_SETTINGS,
      maxRedemptionPercentBps: 10000,
      earnOnRedemptionOrder: "none",
    });

    // Cria cliente e 2 lotes com vencimentos diferentes
    await cashbackService.processOrder({
      tenantId: TENANT_A,
      document: CPF_TEST,
      grossOrderCents: 10000, // 500 centavos (lote mais novo, ajustaremos para vencer depois)
      lgpdConsentimento: true,
    });
    const [profile] = await db
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, CPF_TEST));
    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, TENANT_A), eq(customers.consumerProfileId, profile.id)));

    const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const later = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    await db
      .update(cashbackLots)
      .set({ expiresAt: later })
      .where(eq(cashbackLots.tenantId, TENANT_A));

    const [lotSoon] = await db
      .insert(cashbackLots)
      .values({
        tenantId: TENANT_A,
        customerId: customer.id,
        source: "purchase",
        grossOrderCents: 6000,
        netOrderCents: 6000,
        rateBpsApplied: 500,
        amountCents: 300,
        remainingCents: 300,
        status: "active",
        availableAt: new Date(Date.now() - 1000).toISOString(),
        expiresAt: soon,
      })
      .returning();

    // Resgata 400 centavos -> deve zerar lotSoon (300) e tirar 100 do lote mais distante
    const redeemRes = await cashbackService.processOrder({
      tenantId: TENANT_A,
      document: CPF_TEST,
      grossOrderCents: 5000,
      redeemCents: 400,
    });

    const items = await db
      .select()
      .from(cashbackRedemptionItems)
      .where(eq(cashbackRedemptionItems.redemptionId, redeemRes.redemptionId!));

    expect(items.length).toBe(2);
    const soonItem = items.find((i) => i.lotId === lotSoon.id);
    expect(soonItem?.deductedCents).toBe(300);

    const [updatedSoon] = await db
      .select()
      .from(cashbackLots)
      .where(eq(cashbackLots.id, lotSoon.id));
    expect(updatedSoon.status).toBe("consumed");
    expect(updatedSoon.remainingCents).toBe(0);
  }, 25000);

  it("estorna crédito parcialmente consumido sem saldo negativo e não ressuscita lote reversed ao estornar resgate", async () => {
    await seedTenant(TENANT_A, false, true);
    await cashbackService.updateSettings(TENANT_A, {
      ...DEFAULT_CASHBACK_SETTINGS,
      rateBps: 1000,
      maxRedemptionPercentBps: 10000,
      earnOnRedemptionOrder: "none",
    });

    // Lote 1: 1000 centavos
    const earn1 = await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      lgpdConsentimento: true,
    });

    // Consome 400 centavos do Lote 1
    const redeem = await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 5000,
      redeemCents: 400,
    });

    // Estorna Lote 1 (tinha 600 restantes, 400 já consumidos -> unrecoveredCents = 400)
    const revLot = await cashbackService.reverseCreditLot(
      TENANT_A,
      earn1.lotId!,
      "Cancelamento parcial de compra",
      OPERATOR_A
    );
    expect(revLot.clawbackCents).toBe(600);
    expect(revLot.unrecoveredCents).toBe(400);
    expect(revLot.balanceAfterCents).toBe(0);

    // P0-10: Estornar o resgate que consumiu um lote já REVERSED NÃO pode ressuscitar o lote (dinheiro grátis)
    const revRedeem = await cashbackService.reverseRedemption(
      TENANT_A,
      redeem.redemptionId!,
      "Devolução do pedido no caixa",
      OPERATOR_A
    );
    expect(revRedeem.restoredCents).toBe(0);

    const [lotAfter] = await db
      .select()
      .from(cashbackLots)
      .where(eq(cashbackLots.id, earn1.lotId!));
    expect(lotAfter.status).toBe("reversed");
    expect(lotAfter.remainingCents).toBe(0);

    const wallet = await cashbackService.getCustomerWallet(TENANT_A, CPF_TEST);
    expect(wallet.availableCents).toBe(0);
  }, 25000);

  it("restaura resgate de lote expirado (não estornado) prorrogando +7 dias", async () => {
    await seedTenant(TENANT_A, false, true);
    await cashbackService.updateSettings(TENANT_A, {
      ...DEFAULT_CASHBACK_SETTINGS,
      rateBps: 1000,
      maxRedemptionPercentBps: 10000,
      earnOnRedemptionOrder: "none",
    });

    const earn = await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 10000,
      lgpdConsentimento: true,
    });

    const redeem = await cashbackService.processOrder({
      tenantId: TENANT_A,
      operatorId: OPERATOR_A,
      authUserId: OPERATOR_A,
      document: CPF_TEST,
      grossOrderCents: 5000,
      redeemCents: 400,
    });

    const pastIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    await db
      .update(cashbackLots)
      .set({ expiresAt: pastIso, status: "expired" })
      .where(eq(cashbackLots.id, earn.lotId!));

    const revRedeem = await cashbackService.reverseRedemption(
      TENANT_A,
      redeem.redemptionId!,
      "Devolução de pedido com lote expirado",
      OPERATOR_A
    );
    expect(revRedeem.restoredCents).toBe(400);
    expect(revRedeem.extendedLotsCount).toBe(1);

    const [restoredLot] = await db
      .select()
      .from(cashbackLots)
      .where(eq(cashbackLots.id, earn.lotId!));
    expect(restoredLot.status).toBe("active");
    expect(restoredLot.remainingCents).toBe(1000);
    expect(new Date(restoredLot.expiresAt).getTime()).toBeGreaterThan(
      Date.now() + 5 * 24 * 60 * 60 * 1000
    );
  }, 25000);

  it("expira lotes vencidos via cron e preserva isolamento multi-tenant", async () => {
    await seedTenant(TENANT_A, false, true);
    await seedTenant(TENANT_B, false, true);

    const earnA = await cashbackService.processOrder({
      tenantId: TENANT_A,
      document: CPF_TEST,
      grossOrderCents: 10000, // 500 centavos
      lgpdConsentimento: true,
    });

    // Tenant B não pode ler nem estornar lote do Tenant A
    const walletB = await cashbackService.getCustomerWallet(TENANT_B, CPF_TEST);
    expect(walletB.availableCents).toBe(0);

    await expect(
      cashbackService.reverseCreditLot(TENANT_B, earnA.lotId!, "Tentativa indevida", OPERATOR_A)
    ).rejects.toThrowError(/não encontrado/i);

    // Move expires_at do lote A para o passado e executa expireOverdueLots
    await db
      .update(cashbackLots)
      .set({ expiresAt: new Date(Date.now() - 60 * 1000).toISOString() })
      .where(eq(cashbackLots.id, earnA.lotId!));

    const expStats = await cashbackService.expireOverdueLots();
    expect(expStats.lotsExpired).toBeGreaterThanOrEqual(1);
    expect(expStats.totalExpiredCents).toBeGreaterThanOrEqual(500);

    const walletAAfter = await cashbackService.getCustomerWallet(TENANT_A, CPF_TEST);
    expect(walletAAfter.availableCents).toBe(0);

    const [expEntry] = await db
      .select()
      .from(cashbackLedger)
      .where(
        and(
          eq(cashbackLedger.tenantId, TENANT_A),
          eq(cashbackLedger.lotId, earnA.lotId!),
          eq(cashbackLedger.entryType, "DEBIT_EXPIRATION")
        )
      );
    expect(expEntry).toBeDefined();
    expect(expEntry.deltaCents).toBe(-500);

    // Confirma métricas ROI
    const metrics = await cashbackService.getRoiMetrics(TENANT_A, 30);
    expect(metrics.issuedCents).toBe(500);
    expect(metrics.expiredCents).toBe(500);

    // Verifica que nenhuma tabela vazou transação de pontos
    const txCount = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.tenantId, TENANT_A));
    expect(txCount.length).toBe(0);
    const redCount = await db
      .select({ id: cashbackRedemptions.id })
      .from(cashbackRedemptions)
      .where(eq(cashbackRedemptions.tenantId, TENANT_A));
    expect(redCount.length).toBe(0);
  }, 25000);
});
