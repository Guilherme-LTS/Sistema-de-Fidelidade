import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  cashShifts,
  catalogProducts,
  consumerProfiles,
  customers,
  diningTables,
  posTerminals,
  tenantCashbackSettings,
  tenantFeatureTrials,
  tenants,
  tenantUsers,
  transactions,
} from "../../src/infra/database/schema.js";
import {
  hashPinAsync,
  resetPinLockoutForTests,
  verifySupervisorPin,
} from "../../src/shared/security/pin.js";
import { DEFAULT_CASHBACK_SETTINGS } from "../../src/modules/cashback/cashback.calculator.js";
import { DashboardService } from "../../src/modules/dashboard/dashboard.service.js";
import { clientesService } from "../../src/modules/clientes/clientes.service.js";
import { captacaoService } from "../../src/modules/captacao/captacao.service.js";

const dashboardService = new DashboardService();

const TENANT_ID = "f1f1f1f1-1111-4000-8000-000000000001";
const TENANT_EXPIRED = "f1f1f1f1-2222-4000-8000-000000000002";

const ADMIN_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000001";
const MANAGER_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000002";
const OPERATOR_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000003";
const WAITER_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000004";
const KITCHEN_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000005";
const NOVATO_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000006";
const EXPIRED_ADMIN_AUTH = "f1f1f1f1-aaaa-4000-8000-000000000007";

const ADMIN_TU = "f1f1f1f1-bbbb-4000-8000-000000000001";
const MANAGER_TU = "f1f1f1f1-bbbb-4000-8000-000000000002";
const OPERATOR_TU = "f1f1f1f1-bbbb-4000-8000-000000000003";
const WAITER_TU = "f1f1f1f1-bbbb-4000-8000-000000000004";
const KITCHEN_TU = "f1f1f1f1-bbbb-4000-8000-000000000005";
const EXPIRED_ADMIN_TU = "f1f1f1f1-bbbb-4000-8000-000000000007";

const TOKENS: Record<string, { id: string; email: string }> = {
  "p0-admin-tok": { id: ADMIN_AUTH, email: "p0-admin@pontus.test" },
  "p0-manager-tok": { id: MANAGER_AUTH, email: "p0-manager@pontus.test" },
  "p0-operator-tok": { id: OPERATOR_AUTH, email: "p0-operator@pontus.test" },
  "p0-waiter-tok": { id: WAITER_AUTH, email: "p0-waiter@pontus.test" },
  "p0-kitchen-tok": { id: KITCHEN_AUTH, email: "p0-kitchen@pontus.test" },
  "p0-novato-tok": { id: NOVATO_AUTH, email: "p0-novato@pontus.test" },
  "p0-expired-tok": { id: EXPIRED_ADMIN_AUTH, email: "p0-expired@pontus.test" },
};

const TEST_CPF = "39053344705";

function headers(token: string, tenantId?: string) {
  return {
    authorization: `Bearer ${token}`,
    ...(tenantId ? { "x-tenant-id": tenantId } : {}),
  };
}

async function cleanup() {
  const tf = sql`IN (${TENANT_ID}::uuid, ${TENANT_EXPIRED}::uuid)`;
  await db.execute(sql`DELETE FROM kds_ticket_items WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM kds_tickets WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM order_item_modifiers WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM order_events WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM order_items WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM sale_refunds WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM cash_movements WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM sale_payments WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM inventory_movements WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM idempotency_records WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM orders WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM dining_tables WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM dining_areas WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM cash_shifts WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM pos_terminals WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM catalog_products WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM catalog_categories WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM kds_stations WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_sequences WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM cashback_redemption_items WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM cashback_ledger WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM cashback_redemptions WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM cashback_lots WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_cashback_settings WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM transactions WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM customers WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_feature_trials WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_entitlements WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM audit_logs WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenants WHERE id ${tf}`);
  await db.execute(sql`
    DELETE FROM consumer_profiles
    WHERE document = ${TEST_CPF}
      AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.consumer_profile_id = consumer_profiles.id)
  `);
}

describe("PDV P0 Regression Suite", () => {
  let terminalId = "";
  let shiftId = "";
  let productId = "";
  let tableId = "";
  let customerId = 0;

  beforeAll(async () => {
    await app.ready();
    resetPinLockoutForTests();
    await cleanup();

    vi.spyOn(supabaseAuthGateway, "getUser").mockImplementation(async (token: string) => {
      const matched = TOKENS[token];
      if (!matched) {
        return null;
      }
      return {
        id: matched.id,
        email: matched.email,
        user_metadata: {},
      } as any;
    });

    const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const expiredTrialEnd = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const adminPinHash = await hashPinAsync("2468");
    const managerPinHash = await hashPinAsync("1357");

    await db.insert(tenants).values([
      {
        id: TENANT_ID,
        name: "Pontus P0 Main",
        slug: "pontus-p0-main",
        isActive: true,
        loyaltyEnabled: true,
        cashbackEnabled: true,
        pdvEnabled: true,
        subscriptionStatus: "active",
        subscriptionCurrentPeriodEnd: periodEnd,
      },
      {
        id: TENANT_EXPIRED,
        name: "Pontus P0 Expired",
        slug: "pontus-p0-expired",
        isActive: true,
        loyaltyEnabled: true,
        cashbackEnabled: false,
        pdvEnabled: true,
        subscriptionStatus: "active",
        subscriptionCurrentPeriodEnd: periodEnd,
      },
    ]);

    await db.insert(tenantFeatureTrials).values({
      tenantId: TENANT_EXPIRED,
      featureCode: "pdv",
      startsAt: new Date(Date.now() - 16 * 86_400_000).toISOString(),
      endsAt: expiredTrialEnd,
    });

    await db.insert(tenantCashbackSettings).values({
      tenantId: TENANT_ID,
      ...DEFAULT_CASHBACK_SETTINGS,
      rateBps: 1000,
      minRedemptionCents: 100,
      minOrderForRedemptionCents: 100,
      maxRedemptionPercentBps: 10000,
    });

    await db.insert(tenantUsers).values([
      { id: ADMIN_TU, tenantId: TENANT_ID, userId: ADMIN_AUTH, name: "Admin P0", role: "admin", isActive: true, status: "active", pinHash: adminPinHash, maxDiscountBps: 10000 },
      { id: MANAGER_TU, tenantId: TENANT_ID, userId: MANAGER_AUTH, name: "Gerente P0", role: "gerente", isActive: true, status: "active", pinHash: managerPinHash, maxDiscountBps: 5000 },
      { id: OPERATOR_TU, tenantId: TENANT_ID, userId: OPERATOR_AUTH, name: "Operador P0", role: "operador", isActive: true, status: "active", maxDiscountBps: 500 },
      { id: WAITER_TU, tenantId: TENANT_ID, userId: WAITER_AUTH, name: "Garcom P0", role: "garcom", isActive: true, status: "active", maxDiscountBps: 0 },
      { id: KITCHEN_TU, tenantId: TENANT_ID, userId: KITCHEN_AUTH, name: "Cozinha P0", role: "cozinha", isActive: true, status: "active", maxDiscountBps: 0 },
      { id: EXPIRED_ADMIN_TU, tenantId: TENANT_EXPIRED, userId: EXPIRED_ADMIN_AUTH, name: "Admin Exp", role: "admin", isActive: true, status: "active", maxDiscountBps: 10000 },
    ]);

    const [term] = await db
      .insert(posTerminals)
      .values({ tenantId: TENANT_ID, code: "CX-P0", name: "Caixa P0", terminalType: "counter", isActive: true })
      .returning();
    terminalId = term.id;

    const [shift] = await db
      .insert(cashShifts)
      .values({
        tenantId: TENANT_ID,
        terminalId,
        openedBy: OPERATOR_TU,
        status: "open",
        openingFloatCents: 10000,
        expectedCashCents: 10000,
      })
      .returning();
    shiftId = shift.id;

    const [prod] = await db
      .insert(catalogProducts)
      .values({
        tenantId: TENANT_ID,
        name: "Prato P0",
        priceCents: 5000,
        unit: "UN",
        trackInventory: false,
        isActive: true,
        isAvailable: true,
        loyaltyEligible: true,
      })
      .returning();
    productId = prod.id;

    const [tbl] = await db
      .insert(diningTables)
      .values({ tenantId: TENANT_ID, code: "M99", label: "Mesa 99", capacity: 4, status: "free" })
      .returning();
    tableId = tbl.id;

    const [profile] = await db
      .insert(consumerProfiles)
      .values({ document: TEST_CPF, name: "Cliente P0" })
      .onConflictDoNothing()
      .returning();
    const resolvedProfile =
      profile ??
      (await db.query.consumerProfiles.findFirst({
        where: eq(consumerProfiles.document, TEST_CPF),
      }));

    const [cust] = await db
      .insert(customers)
      .values({ tenantId: TENANT_ID, consumerProfileId: resolvedProfile!.id })
      .returning();
    customerId = cust.id;
  }, 30000);

  afterAll(async () => {
    resetPinLockoutForTests();
    vi.restoreAllMocks();
    await cleanup();
  }, 30000);

  it("P0-01: gerente é bloqueado (403) ao tentar alterar PIN de admin", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/usuarios/${ADMIN_TU}/pin`,
      headers: headers("p0-manager-tok", TENANT_ID),
      payload: { pin: "8888" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("P0-03: GET /usuarios omite pinHash e expõe hasPin; DELETE item rejeita supervisorPin na URL", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/usuarios",
      headers: headers("p0-admin-tok", TENANT_ID),
    });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json().data;
    const adminRow = list.find((u: any) => u.id === ADMIN_TU);
    expect(adminRow).toBeDefined();
    expect(adminRow.pinHash).toBeUndefined();
    expect(adminRow.hasPin).toBe(true);

    const delRes = await app.inject({
      method: "DELETE",
      url: "/pdv/orders/00000000-0000-4000-8000-000000000001/items/00000000-0000-4000-8000-000000000002?supervisorPin=2468",
      headers: headers("p0-operator-tok", TENANT_ID),
    });
    expect(delRes.statusCode).toBe(400);
    expect(delRes.json().error?.code).toBe("PIN_IN_QUERY_FORBIDDEN");
  });

  it("P0-04: cozinha/garcom bloqueados em checkout/cancel/discount; ?x=/auth/me não burla gate de novato", async () => {
    for (const tok of ["p0-kitchen-tok", "p0-waiter-tok"]) {
      const checkoutRes = await app.inject({
        method: "POST",
        url: "/pdv/orders/00000000-0000-4000-8000-000000000001/checkout",
        headers: headers(tok, TENANT_ID),
        payload: { cashShiftId: shiftId, payments: [] },
      });
      expect(checkoutRes.statusCode).toBe(403);

      const discountRes = await app.inject({
        method: "PATCH",
        url: "/pdv/orders/00000000-0000-4000-8000-000000000001/discount",
        headers: headers(tok, TENANT_ID),
        payload: { discountCents: 100 },
      });
      expect(discountRes.statusCode).toBe(403);
    }

    const novatoBypass = await app.inject({
      method: "GET",
      url: "/configuracoes/restaurante?x=/auth/me",
      headers: headers("p0-novato-tok"),
    });
    expect(novatoBypass.statusCode).toBe(403);
  });

  it("P0-05: trial PDV expirado bloqueia updateModulos(pdvEnabled=true) e requirePdvEnabled com 402", async () => {
    const modRes = await app.inject({
      method: "PUT",
      url: "/configuracoes/modulos",
      headers: headers("p0-expired-tok", TENANT_EXPIRED),
      payload: { loyaltyEnabled: true, cashbackEnabled: false, pdvEnabled: true },
    });
    expect(modRes.statusCode).toBe(402);
    expect(modRes.json().error?.code).toBe("PDV_ENTITLEMENT_REQUIRED");

    const pdvRes = await app.inject({
      method: "GET",
      url: "/pdv/catalog",
      headers: headers("p0-expired-tok", TENANT_EXPIRED),
    });
    expect(pdvRes.statusCode).toBe(402);
    expect(pdvRes.json().error?.code).toBe("PDV_ENTITLEMENT_REQUIRED");
  });

  it("P0-06: supply_in não expõe balanceAfterCents para operador", async () => {
    const movRes = await app.inject({
      method: "POST",
      url: `/pdv/cash-shifts/${shiftId}/movements`,
      headers: headers("p0-operator-tok", TENANT_ID),
      payload: { type: "supply_in", amountCents: 1, reason: "Teste blind close" },
    });
    expect(movRes.statusCode).toBe(201);
    expect(movRes.json().data.balanceAfterCents).toBeUndefined();
  });

  it("P0-07, P0-08 e P0-15: sequência diária única, bloqueio cashback parcial e totalCents < paidCents", async () => {
    const ordRes = await app.inject({
      method: "POST",
      url: "/pdv/orders",
      headers: headers("p0-operator-tok", TENANT_ID),
      payload: { channel: "counter", terminalId, cashShiftId: shiftId },
    });
    expect(ordRes.statusCode).toBe(201);
    const counterOrder = ordRes.json().data;

    // P0-15: abrir mesa gera orderNumber estritamente sequencial (sem colisão com balcão)
    const tableRes = await app.inject({
      method: "POST",
      url: `/pdv/tables/${tableId}/open`,
      headers: headers("p0-operator-tok", TENANT_ID),
      payload: { guestCount: 2, terminalId },
    });
    expect(tableRes.statusCode).toBe(201);
    const tableOrder = tableRes.json().data.order;
    expect(tableOrder.orderNumber).toBe(counterOrder.orderNumber + 1);

    // Adiciona 2x Prato P0 (total = 10000¢)
    const addRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrder.id}/items`,
      headers: headers("p0-operator-tok", TENANT_ID),
      payload: { productId, quantityMillis: 2000 },
    });
    expect(addRes.statusCode).toBe(201);
    const itemId = addRes.json().data.items[0].id;

    // P0-07: cashback em pagamento parcial deve ser bloqueado (400)
    const partialCbRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrder.id}/checkout`,
      headers: headers("p0-operator-tok", TENANT_ID),
      payload: {
        cashShiftId: shiftId,
        allowPartial: true,
        customerDocument: TEST_CPF,
        cashbackRedeemCents: 100,
        payments: [{ method: "cash", amountCents: 1000 }],
      },
    });
    expect(partialCbRes.statusCode).toBe(400);
    expect(partialCbRes.json().error?.code).toBe("CASHBACK_REQUIRES_FULL_PAYMENT");

    // Pagamento parcial válido em dinheiro (8000¢ de 10000¢)
    const partialOkRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrder.id}/checkout`,
      headers: headers("p0-operator-tok", TENANT_ID),
      payload: {
        cashShiftId: shiftId,
        allowPartial: true,
        payments: [{ method: "cash", amountCents: 8000 }],
      },
    });
    expect(partialOkRes.statusCode).toBe(200);
    expect(partialOkRes.json().data.order.status).toBe("partially_paid");

    // P0-08: remover item (mesmo com PIN válido no cabeçalho X-Supervisor-Pin — P0-03)
    // derrubando total (0¢) abaixo do já pago (8000¢) deve falhar com 409
    const dropRes = await app.inject({
      method: "DELETE",
      url: `/pdv/orders/${counterOrder.id}/items/${itemId}`,
      headers: {
        ...headers("p0-operator-tok", TENANT_ID),
        "x-supervisor-pin": "2468",
      },
      payload: { reason: "Tentativa de reduzir abaixo do pago" },
    });
    expect(dropRes.statusCode).toBe(409);
  }, 25000);

  it("P0-13: dashboard, clientes e captação ignoram transactions.status = 'reversed'", async () => {
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 30 * 86_400_000).toISOString();

    await db.insert(transactions).values({
      tenantId: TENANT_ID,
      customerId,
      amountSpent: "100.00",
      amountSpentCents: 10000,
      pointsEarned: 100,
      remainingPoints: 0,
      status: "reversed",
      source: "purchase",
      availableAt: nowIso,
      expiresAt: expIso,
      reversedAt: nowIso,
      reversalReason: "Pedido cancelado P0",
    });

    const stats = await dashboardService.getDashboardStats(TENANT_ID, 30);
    expect(stats.pontos.emitidos).toBe(0);

    const saldo = await clientesService.consultarSaldo(TENANT_ID, TEST_CPF);
    expect(saldo.cliente.pontosDisponiveis).toBe(0);
    expect(saldo.extrato.filter((e: any) => e.tipo === "credito").length).toBe(0);

    const hasPurchase = await (captacaoService as any).hasPurchaseTransaction(db, TENANT_ID, customerId);
    expect(hasPurchase).toBe(false);

    // Verifica constraint P0-11 no Postgres
    await expect(
      db.execute(sql`
        INSERT INTO transactions (tenant_id, customer_id, amount_spent, amount_spent_cents, points_earned, remaining_points, status, available_at, expires_at)
        VALUES (${TENANT_ID}, ${customerId}, 10.00, 1000, 10, -5, 'active', ${nowIso}, ${expIso})
      `)
    ).rejects.toThrow();

    await db.delete(transactions).where(eq(transactions.tenantId, TENANT_ID));
  }, 20000);

  it("P0-02: lockout de PIN após 5 tentativas falhas (429 PIN_LOCKED)", async () => {
    resetPinLockoutForTests();
    for (let i = 0; i < 5; i++) {
      await expect(verifySupervisorPin(TENANT_ID, "0000")).rejects.toMatchObject({
        statusCode: 403,
      });
    }
    await expect(verifySupervisorPin(TENANT_ID, "2468")).rejects.toMatchObject({
      statusCode: 429,
      code: "PIN_LOCKED",
    });
    resetPinLockoutForTests();
  });
});
