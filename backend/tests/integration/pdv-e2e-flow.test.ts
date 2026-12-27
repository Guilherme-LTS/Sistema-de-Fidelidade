import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  cashbackLots,
  cashbackRedemptions,
  cashMovements,
  cashShifts,
  catalogProducts,
  consumerProfiles,
  customers,
  diningTables,
  inventoryMovements,
  kdsTickets,
  orders,
  salePayments,
  saleRefunds,
  tenants,
  tenantUsers,
} from "../../src/infra/database/schema.js";
import { hashPin } from "../../src/shared/security/pin.js";
import { cashbackService } from "../../src/modules/cashback/cashback.service.js";
import { DEFAULT_CASHBACK_SETTINGS } from "../../src/modules/cashback/cashback.calculator.js";

const TENANT_MAIN = "f0f0f0f0-1111-4000-8000-000000000001";
const TENANT_DISABLED = "f0f0f0f0-2222-4000-8000-000000000002";

const MANAGER_AUTH_ID = "f0f0f0f0-aaaa-4000-8000-000000000001";
const OPERATOR_AUTH_ID = "f0f0f0f0-aaaa-4000-8000-000000000002";
const DISABLED_AUTH_ID = "f0f0f0f0-aaaa-4000-8000-000000000003";

const MANAGER_TU_ID = "f0f0f0f0-bbbb-4000-8000-000000000001";
const OPERATOR_TU_ID = "f0f0f0f0-bbbb-4000-8000-000000000002";
const DISABLED_TU_ID = "f0f0f0f0-bbbb-4000-8000-000000000003";

const MANAGER_TOKEN = "pdv-e2e-manager-token";
const OPERATOR_TOKEN = "pdv-e2e-operator-token";
const DISABLED_TOKEN = "pdv-e2e-disabled-token";

const MANAGER_PIN = "1234";
const WRONG_PIN = "9999";

// CPF válido sintético exclusivo desta suíte
const TEST_CPF = "52998224725";

function authHeader(token: string, tenantId: string) {
  return {
    authorization: `Bearer ${token}`,
    "x-tenant-id": tenantId,
  };
}

async function cleanup() {
  const tenantFilter = sql`IN (${TENANT_MAIN}::uuid, ${TENANT_DISABLED}::uuid)`;

  // Ordem estrita filho -> pai por causa das FKs RESTRICT
  await db.execute(sql`DELETE FROM kds_ticket_items WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM kds_tickets WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM order_item_modifiers WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM order_events WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM order_items WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM sale_refunds WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM cash_movements WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM sale_payments WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM inventory_movements WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM idempotency_records WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM orders WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM dining_tables WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM dining_areas WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM cash_shifts WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM pos_terminals WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM catalog_product_modifier_groups WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM catalog_modifier_options WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM catalog_modifier_groups WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM catalog_products WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM catalog_categories WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM kds_stations WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenant_sequences WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM cashback_redemption_items WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM cashback_ledger WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM cashback_redemptions WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM cashback_lots WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenant_cashback_settings WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM notifications WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM notification_outbox WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM transactions WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM customers WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenant_feature_trials WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenant_entitlements WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenant_subscription_items WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM audit_logs WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id ${tenantFilter}`);
  await db.execute(sql`DELETE FROM tenants WHERE id ${tenantFilter}`);
  await db.execute(sql`
    DELETE FROM consumer_profiles
    WHERE document = ${TEST_CPF}
      AND NOT EXISTS (
        SELECT 1 FROM customers c WHERE c.consumer_profile_id = consumer_profiles.id
      )
  `);
}

describe("PDV End-to-End Integration Flow", () => {
  // Estado compartilhado ao longo do fluxo sequencial realista
  let stationId = "";
  let categoryId = "";
  let reqGroupId = "";
  let optGroupId = "";
  let reqOptionId = "";
  let productId = "";
  let terminalId = "";
  let shiftId = "";
  let table1Id = "";
  let table2Id = "";
  let customerId = 0;
  let counterOrderId = "";
  let kdsTicketId = "";
  let paidReportOrderId = "";

  const managerPinHash = hashPin(MANAGER_PIN);

  beforeAll(async () => {
    await app.ready();
    await cleanup();

    // Mock do gateway Supabase Auth
    vi.spyOn(supabaseAuthGateway, "getUser").mockImplementation(async (token: string) => {
      if (token === MANAGER_TOKEN) {
        return {
          id: MANAGER_AUTH_ID,
          email: "manager.pdv@example.com",
          user_metadata: { name: "Gerente PDV" },
        } as any;
      }
      if (token === OPERATOR_TOKEN) {
        return {
          id: OPERATOR_AUTH_ID,
          email: "operator.pdv@example.com",
          user_metadata: { name: "Operador PDV" },
        } as any;
      }
      if (token === DISABLED_TOKEN) {
        return {
          id: DISABLED_AUTH_ID,
          email: "disabled.pdv@example.com",
          user_metadata: { name: "Admin Sem PDV" },
        } as any;
      }
      return null;
    });

    // Seed tenants
    await db.insert(tenants).values([
      {
        id: TENANT_MAIN,
        name: "Bistrô PDV E2E",
        slug: "bistro-pdv-e2e",
        isActive: true,
        pdvEnabled: true,
        loyaltyEnabled: true,
        cashbackEnabled: true,
        pointsConversionReal: "1.00",
        defaultServiceFeeBps: 1000,
        subscriptionStatus: "active",
      },
      {
        id: TENANT_DISABLED,
        name: "Bistrô Sem PDV",
        slug: "bistro-sem-pdv-e2e",
        isActive: true,
        pdvEnabled: false,
        subscriptionStatus: "active",
      },
    ]);

    // Seed staff (gerente com PIN, operador sem PIN, admin do tenant sem PDV)
    await db.insert(tenantUsers).values([
      {
        id: MANAGER_TU_ID,
        tenantId: TENANT_MAIN,
        userId: MANAGER_AUTH_ID,
        name: "Gerente PDV",
        role: "gerente",
        status: "active",
        isActive: true,
        pinHash: managerPinHash,
        maxDiscountBps: 2000,
      },
      {
        id: OPERATOR_TU_ID,
        tenantId: TENANT_MAIN,
        userId: OPERATOR_AUTH_ID,
        name: "Operador PDV",
        role: "operador",
        status: "active",
        isActive: true,
        pinHash: null,
        maxDiscountBps: 0,
      },
      {
        id: DISABLED_TU_ID,
        tenantId: TENANT_DISABLED,
        userId: DISABLED_AUTH_ID,
        name: "Admin Sem PDV",
        role: "admin",
        status: "active",
        isActive: true,
      },
    ]);

    // Configurações de cashback explícitas para o tenant principal
    await cashbackService.updateSettings(TENANT_MAIN, {
      ...DEFAULT_CASHBACK_SETTINGS,
      rateBps: 500, // 5%
      minRedemptionCents: 100,
      maxRedemptionPercentBps: 3000, // 30% -> em R$ 50,00 permite até R$ 15,00 (1000¢ ok)
      earnOnRedemptionOrder: "net_paid_only",
      hybridEarnMode: "both",
    });

    // Seed cliente com saldo inicial de R$ 20,00 (2000 centavos) de cashback
    const [profile] = await db
      .insert(consumerProfiles)
      .values({
        document: TEST_CPF,
        name: "Cliente Teste PDV",
        lgpdConsent: true,
        consentDate: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: consumerProfiles.document,
        set: { name: "Cliente Teste PDV", lgpdConsent: true },
      })
      .returning();

    await db
      .insert(customers)
      .values({
        tenantId: TENANT_MAIN,
        consumerProfileId: profile.id,
      })
      .onConflictDoNothing();

    const [customer] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, TENANT_MAIN),
          eq(customers.consumerProfileId, profile.id)
        )
      );
    customerId = customer.id;

    await db.insert(cashbackLots).values({
      tenantId: TENANT_MAIN,
      customerId,
      source: "manual_adjustment",
      grossOrderCents: 0,
      netOrderCents: 0,
      rateBpsApplied: 0,
      amountCents: 2000,
      remainingCents: 2000,
      status: "active",
      availableAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    });
  }, 30000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanup();
  }, 30000);

  it("1. bloqueia tenant com pdvEnabled=false com 403 PDV_MODULE_DISABLED", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/pdv/catalog",
      headers: authHeader(DISABLED_TOKEN, TENANT_DISABLED),
    });

    expect(res.statusCode).toBe(403);
    const body = res.json();
    expect(body.error?.code).toBe("PDV_MODULE_DISABLED");
  });

  it("2. cria estação KDS, categoria, modificadores, produto com estoque e valida Modo 86", async () => {
    // Estação KDS
    const stationRes = await app.inject({
      method: "POST",
      url: "/pdv/kds/stations",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: { name: "Cozinha Quente", slug: "cozinha-quente" },
    });
    expect(stationRes.statusCode).toBe(201);
    stationId = stationRes.json().data.id;

    // Categoria vinculada à estação KDS
    const catRes = await app.inject({
      method: "POST",
      url: "/pdv/catalog/categories",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: { name: "Pratos Principais", color: "#006323", kdsStationId: stationId },
    });
    expect(catRes.statusCode).toBe(201);
    categoryId = catRes.json().data.id;

    // Grupo obrigatório (minSelect: 1, maxSelect: 1)
    const reqGrpRes = await app.inject({
      method: "POST",
      url: "/pdv/catalog/modifier-groups",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: {
        name: "Ponto da Carne",
        minSelect: 1,
        maxSelect: 1,
        options: [
          { name: "Ao Ponto", priceDeltaCents: 0 },
          { name: "Bem Passada", priceDeltaCents: 0 },
        ],
      },
    });
    expect(reqGrpRes.statusCode).toBe(201);
    reqGroupId = reqGrpRes.json().data.id;
    reqOptionId = reqGrpRes.json().data.options[0].id;

    // Grupo opcional (minSelect: 0, maxSelect: 2)
    const optGrpRes = await app.inject({
      method: "POST",
      url: "/pdv/catalog/modifier-groups",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: {
        name: "Adicionais",
        minSelect: 0,
        maxSelect: 2,
        options: [
          { name: "Bacon Crocante", priceDeltaCents: 500 },
          { name: "Queijo Extra", priceDeltaCents: 400 },
        ],
      },
    });
    expect(optGrpRes.statusCode).toBe(201);
    optGroupId = optGrpRes.json().data.id;

    // Produto com controle de estoque (10000 millis = 10 unidades)
    const prodRes = await app.inject({
      method: "POST",
      url: "/pdv/catalog/products",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: {
        categoryId,
        name: "Hambúrguer Artesanal",
        unit: "UN",
        priceCents: 5000,
        trackInventory: true,
        stockQuantityMillis: 10000,
        loyaltyEligible: true,
        modifierGroupIds: [reqGroupId, optGroupId],
      },
    });
    expect(prodRes.statusCode).toBe(201);
    productId = prodRes.json().data.id;
    expect(Number(prodRes.json().data.stockQuantityMillis)).toBe(10000);

    // Pausa o produto (Modo 86)
    const pauseRes = await app.inject({
      method: "PATCH",
      url: `/pdv/catalog/products/${productId}/availability`,
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: { isAvailable: false },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.json().data.isAvailable).toBe(false);

    // Confirma que produto pausado aparece como indisponível no snapshot
    const snapRes = await app.inject({
      method: "GET",
      url: "/pdv/catalog",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
    });
    expect(snapRes.statusCode).toBe(200);
    const found = snapRes.json().data.products.find((p: any) => p.id === productId);
    expect(found?.isAvailable).toBe(false);

    // Reativa o produto para os próximos passos
    const resumeRes = await app.inject({
      method: "PATCH",
      url: `/pdv/catalog/products/${productId}/availability`,
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: { isAvailable: true },
    });
    expect(resumeRes.statusCode).toBe(200);
    expect(resumeRes.json().data.isAvailable).toBe(true);
  }, 25000);

  it("3. gerencia ciclo de caixa, impede turno duplicado, valida PIN na sangria e oculta esperado do operador", async () => {
    // Auto-provisionamento do terminal padrão CX-01
    const termRes = await app.inject({
      method: "GET",
      url: "/pdv/terminals",
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
    });
    expect(termRes.statusCode).toBe(200);
    const terminals = termRes.json().data;
    expect(terminals.length).toBeGreaterThanOrEqual(1);
    const defaultTerminal = terminals.find((t: any) => t.code === "CX-01");
    expect(defaultTerminal).toBeDefined();
    terminalId = defaultTerminal.id;

    // Abre turno com fundo de troco R$ 200,00 (20000¢)
    const openRes = await app.inject({
      method: "POST",
      url: "/pdv/cash-shifts/open",
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { terminalId, openingFloatCents: 20000 },
    });
    expect(openRes.statusCode).toBe(201);
    shiftId = openRes.json().data.id;

    // Tentativa de abrir turno duplicado no mesmo terminal deve falhar com 409
    const dupRes = await app.inject({
      method: "POST",
      url: "/pdv/cash-shifts/open",
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { terminalId, openingFloatCents: 10000 },
    });
    expect(dupRes.statusCode).toBe(409);

    // Suprimento (+5000¢)
    const supplyRes = await app.inject({
      method: "POST",
      url: `/pdv/cash-shifts/${shiftId}/movements`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { type: "supply_in", amountCents: 5000, reason: "Reforço de troco" },
    });
    expect(supplyRes.statusCode).toBe(201);

    // Sangria (-3000¢) com PIN inválido -> 403
    const badBleedRes = await app.inject({
      method: "POST",
      url: `/pdv/cash-shifts/${shiftId}/movements`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        type: "bleed_out",
        amountCents: 3000,
        reason: "Sangria para cofre",
        supervisorPin: WRONG_PIN,
      },
    });
    expect(badBleedRes.statusCode).toBe(403);

    // Sangria (-3000¢) sem PIN como operador -> 403
    const noPinBleedRes = await app.inject({
      method: "POST",
      url: `/pdv/cash-shifts/${shiftId}/movements`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        type: "bleed_out",
        amountCents: 3000,
        reason: "Sangria para cofre",
      },
    });
    expect(noPinBleedRes.statusCode).toBe(403);

    // Sangria (-3000¢) com PIN válido do gerente -> 201
    const okBleedRes = await app.inject({
      method: "POST",
      url: `/pdv/cash-shifts/${shiftId}/movements`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        type: "bleed_out",
        amountCents: 3000,
        reason: "Sangria para cofre",
        supervisorPin: MANAGER_PIN,
      },
    });
    expect(okBleedRes.statusCode).toBe(201);

    // Operador NÃO pode ver expectedCashCents mesmo com includeExpected=true
    const opCurrentRes = await app.inject({
      method: "GET",
      url: `/pdv/cash-shifts/current?terminalId=${terminalId}&includeExpected=true`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
    });
    expect(opCurrentRes.statusCode).toBe(200);
    expect(opCurrentRes.json().data.expectedCashCents).toBeUndefined();

    // Gerente vê expectedCashCents = 20000 + 5000 - 3000 = 22000
    const mgrCurrentRes = await app.inject({
      method: "GET",
      url: `/pdv/cash-shifts/current?terminalId=${terminalId}&includeExpected=true`,
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
    });
    expect(mgrCurrentRes.statusCode).toBe(200);
    expect(mgrCurrentRes.json().data.expectedCashCents).toBe(22000);
  }, 25000);

  it("4. abre mesa, adiciona itens concorrentemente sem lost update, emite pré-conta e transfere mesa", async () => {
    const t1Res = await app.inject({
      method: "POST",
      url: "/pdv/tables",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: { code: "M1", label: "Mesa 01", capacity: 4 },
    });
    const t2Res = await app.inject({
      method: "POST",
      url: "/pdv/tables",
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      payload: { code: "M2", label: "Mesa 02", capacity: 4 },
    });
    expect(t1Res.statusCode).toBe(201);
    expect(t2Res.statusCode).toBe(201);
    table1Id = t1Res.json().data.id;
    table2Id = t2Res.json().data.id;

    // Abre mesa 1
    const openTableRes = await app.inject({
      method: "POST",
      url: `/pdv/tables/${table1Id}/open`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { guestCount: 2, customerLabel: "Grupo Teste" },
    });
    expect(openTableRes.statusCode).toBe(201);
    const tableOrderId = openTableRes.json().data.order.id;

    // Adiciona 2 itens concorrentemente (Promise.all)
    const [add1, add2] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/pdv/orders/${tableOrderId}/items`,
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: {
          productId,
          quantityMillis: 1000,
          modifiers: [{ modifierOptionId: reqOptionId, quantity: 1 }],
        },
      }),
      app.inject({
        method: "POST",
        url: `/pdv/orders/${tableOrderId}/items`,
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: {
          productId,
          quantityMillis: 1000,
          notes: "Sem cebola",
          modifiers: [{ modifierOptionId: reqOptionId, quantity: 1 }],
        },
      }),
    ]);

    expect(add1.statusCode).toBe(201);
    expect(add2.statusCode).toBe(201);

    // Confirma que ambos os itens foram persistidos e o subtotal está correto (10000¢)
    const getOrderRes = await app.inject({
      method: "GET",
      url: `/pdv/orders/${tableOrderId}`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
    });
    expect(getOrderRes.statusCode).toBe(200);
    expect(getOrderRes.json().data.items.length).toBe(2);
    expect(getOrderRes.json().data.subtotalCents).toBe(10000);

    // Pré-conta incrementa preBillPrintCount
    const preBillRes = await app.inject({
      method: "POST",
      url: `/pdv/tables/${table1Id}/pre-bill`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
    });
    expect(preBillRes.statusCode).toBe(200);
    expect(preBillRes.json().data.printCount).toBe(1);
    expect(preBillRes.json().data.order.preBillPrintCount).toBe(1);
    expect(preBillRes.json().data.table.status).toBe("bill_requested");

    // Transfere mesa 1 -> mesa 2 livre
    const transferRes = await app.inject({
      method: "POST",
      url: `/pdv/tables/${table1Id}/transfer`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { targetTableId: table2Id },
    });
    expect(transferRes.statusCode).toBe(200);

    const [t1Db] = await db
      .select()
      .from(diningTables)
      .where(eq(diningTables.id, table1Id));
    const [t2Db] = await db
      .select()
      .from(diningTables)
      .where(eq(diningTables.id, table2Id));
    expect(t1Db.status).toBe("free");
    expect(t1Db.currentOrderId).toBeNull();
    expect(t2Db.currentOrderId).toBe(tableOrderId);

    // Cancela o pedido de mesa aberto para devolver os 2 itens ao estoque (de 8000 -> 10000)
    const cancelTableOrderRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${tableOrderId}/cancel`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { reason: "Limpeza antes do teste de checkout", supervisorPin: MANAGER_PIN },
    });
    expect(cancelTableOrderRes.statusCode).toBe(200);
  }, 25000);

  it("5. realiza checkout ACID multi-tender (cashback + dinheiro com troco) e garante idempotência", async () => {
    // Cria pedido balcão com taxa de serviço 10% (500¢) + frete (500¢)
    const createOrderRes = await app.inject({
      method: "POST",
      url: "/pdv/orders",
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        channel: "counter",
        serviceFeeBps: 1000,
        deliveryFeeCents: 500,
        terminalId,
        cashShiftId: shiftId,
      },
    });
    expect(createOrderRes.statusCode).toBe(201);
    counterOrderId = createOrderRes.json().data.id;

    // Adiciona 1x Hambúrguer Artesanal (5000¢)
    const addItemRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/items`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        productId,
        quantityMillis: 1000,
        modifiers: [{ modifierOptionId: reqOptionId, quantity: 1 }],
      },
    });
    expect(addItemRes.statusCode).toBe(201);
    const orderData = addItemRes.json().data;
    expect(orderData.subtotalCents).toBe(5000);
    expect(orderData.serviceFeeCents).toBe(500);
    expect(orderData.deliveryFeeCents).toBe(500);
    expect(orderData.totalCents).toBe(6000);
    // ADR-08: elegível exclui taxa de serviço e frete!
    expect(orderData.eligibleLoyaltyCents).toBe(5000);

    const idempKey = "pdv-e2e-checkout-key-001";
    const checkoutPayload = {
      cashShiftId: shiftId,
      customerDocument: TEST_CPF,
      cashbackRedeemCents: 1000,
      payments: [
        {
          method: "cash",
          amountCents: 5000,
          tenderedCents: 10000, // entrega R$ 100,00 -> troco R$ 50,00 (5000¢)
        },
      ],
    };

    const checkoutRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/checkout`,
      headers: {
        ...authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        "idempotency-key": idempKey,
      },
      payload: checkoutPayload,
    });

    expect(checkoutRes.statusCode).toBe(200);
    const checkoutBody = checkoutRes.json().data;
    expect(checkoutBody.order.status).toBe("paid");
    expect(checkoutBody.changeCents).toBe(5000);
    expect(checkoutBody.loyalty.cashbackRedeemedCents).toBe(1000);
    // 5% de net (5000 - 1000 = 4000) = 200¢
    expect(checkoutBody.loyalty.cashbackEarnedCents).toBe(200);

    // Verifica sale_payments: cashback (fiscalTreatment='discount') + cash
    const paymentsDb = await db
      .select()
      .from(salePayments)
      .where(and(eq(salePayments.tenantId, TENANT_MAIN), eq(salePayments.orderId, counterOrderId)));
    expect(paymentsDb.length).toBe(2);
    const cbPay = paymentsDb.find((p) => p.method === "cashback");
    const cashPay = paymentsDb.find((p) => p.method === "cash");
    expect(cbPay?.fiscalTreatment).toBe("discount");
    expect(cbPay?.amountCents).toBe(1000);
    expect(cashPay?.amountCents).toBe(5000);
    expect(cashPay?.changeCents).toBe(5000);

    // Verifica cash_movements: somente dinheiro líquido (5000), NUNCA cashback
    const movsDb = await db
      .select()
      .from(cashMovements)
      .where(
        and(eq(cashMovements.tenantId, TENANT_MAIN), eq(cashMovements.orderId, counterOrderId))
      );
    expect(movsDb.length).toBe(1);
    expect(movsDb[0].type).toBe("sale_cash_in");
    expect(movsDb[0].amountCents).toBe(5000);

    // Verifica ponte cashback com externalOrderRef === order.id
    const [earnedLot] = await db
      .select()
      .from(cashbackLots)
      .where(
        and(
          eq(cashbackLots.tenantId, TENANT_MAIN),
          eq(cashbackLots.externalOrderRef, counterOrderId)
        )
      );
    const [redemption] = await db
      .select()
      .from(cashbackRedemptions)
      .where(
        and(
          eq(cashbackRedemptions.tenantId, TENANT_MAIN),
          eq(cashbackRedemptions.externalOrderRef, counterOrderId)
        )
      );
    expect(earnedLot).toBeDefined();
    expect(redemption).toBeDefined();
    expect(redemption.redeemedCents).toBe(1000);

    // Replay idempotente com MESMA chave e MESMO body -> 200 + Idempotent-Replay: true
    const replayRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/checkout`,
      headers: {
        ...authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        "idempotency-key": idempKey,
      },
      payload: checkoutPayload,
    });
    expect(replayRes.statusCode).toBe(200);
    expect(replayRes.headers["idempotent-replay"]).toBe("true");

    // Confirma que não houve duplicação de pagamento nem movimento
    const paymentsAfterReplay = await db
      .select()
      .from(salePayments)
      .where(and(eq(salePayments.tenantId, TENANT_MAIN), eq(salePayments.orderId, counterOrderId)));
    expect(paymentsAfterReplay.length).toBe(2);

    // Reuso da MESMA chave com BODY DIFERENTE -> 422 IDEMPOTENCY_KEY_REUSE_MISMATCH
    const mismatchRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/checkout`,
      headers: {
        ...authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        "idempotency-key": idempKey,
      },
      payload: {
        ...checkoutPayload,
        cashbackRedeemCents: 500,
      },
    });
    expect(mismatchRes.statusCode).toBe(422);
    expect(mismatchRes.json().error?.code).toBe("IDEMPOTENCY_KEY_REUSE_MISMATCH");
  }, 25000);

  it("6. avança ticket KDS (queued -> in_progress -> ready -> bumped) e faz recall para ready", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: `/pdv/kds/tickets?stationId=${stationId}&status=queued`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
    });
    expect(listRes.statusCode).toBe(200);
    const tickets = listRes.json().data;
    const ticket = tickets.find((t: any) => t.orderId === counterOrderId);
    expect(ticket).toBeDefined();
    kdsTicketId = ticket.id;

    for (const nextStatus of ["in_progress", "ready", "bumped"] as const) {
      const stepRes = await app.inject({
        method: "PATCH",
        url: `/pdv/kds/tickets/${kdsTicketId}/status`,
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: { status: nextStatus },
      });
      expect(stepRes.statusCode).toBe(200);
      expect(stepRes.json().data.status).toBe(nextStatus);
    }

    const recallRes = await app.inject({
      method: "POST",
      url: "/pdv/kds/tickets/recall",
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { stationId },
    });
    expect(recallRes.statusCode).toBe(200);
    expect(recallRes.json().data.id).toBe(kdsTicketId);
    expect(recallRes.json().data.status).toBe("ready");
  }, 25000);

  it("7. executa estorno atômico 4 vias (/orders/:id/cancel) exigindo PIN válido", async () => {
    // Rejeita PIN ausente/inválido
    const missingPinRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/cancel`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { reason: "Tentativa sem PIN" },
    });
    expect(missingPinRes.statusCode).toBe(400);

    const wrongPinRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/cancel`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { reason: "Tentativa com PIN errado", supervisorPin: WRONG_PIN },
    });
    expect(wrongPinRes.statusCode).toBe(403);

    // Cancelamento válido com PIN do gerente
    const cancelRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${counterOrderId}/cancel`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        reason: "Cliente cancelou pedido após pagamento",
        supervisorPin: MANAGER_PIN,
        refundCashShiftId: shiftId,
      },
    });
    expect(cancelRes.statusCode).toBe(200);
    const cancelData = cancelRes.json().data;
    expect(cancelData.order.status).toBe("canceled");

    // 1. sale_refunds criados
    const refundsDb = await db
      .select()
      .from(saleRefunds)
      .where(and(eq(saleRefunds.tenantId, TENANT_MAIN), eq(saleRefunds.orderId, counterOrderId)));
    expect(refundsDb.length).toBe(2);
    expect(refundsDb.find((r) => r.refundMethod === "cash")?.amountCents).toBe(5000);
    expect(refundsDb.find((r) => r.refundMethod === "cashback")?.amountCents).toBe(1000);

    // 2. refund_cash_out registrado no turno ativo (sinal positivo padronizado via appendCashMovementInTx)
    const refundMovs = await db
      .select()
      .from(cashMovements)
      .where(
        and(
          eq(cashMovements.tenantId, TENANT_MAIN),
          eq(cashMovements.orderId, counterOrderId),
          eq(cashMovements.type, "refund_cash_out")
        )
      );
    expect(refundMovs.length).toBe(1);
    expect(refundMovs[0].amountCents).toBe(5000);

    // 3. cashback_redemption revertido (saldo restaurado para 2000¢) e lote ganho estornado
    const [redAfter] = await db
      .select()
      .from(cashbackRedemptions)
      .where(
        and(
          eq(cashbackRedemptions.tenantId, TENANT_MAIN),
          eq(cashbackRedemptions.externalOrderRef, counterOrderId)
        )
      );
    expect(redAfter.status).toBe("reversed");

    const [lotAfter] = await db
      .select()
      .from(cashbackLots)
      .where(
        and(
          eq(cashbackLots.tenantId, TENANT_MAIN),
          eq(cashbackLots.externalOrderRef, counterOrderId)
        )
      );
    expect(lotAfter.status).toBe("reversed");

    const walletAfter = await cashbackService.getCustomerWallet(TENANT_MAIN, TEST_CPF);
    expect(walletAfter.availableCents).toBe(2000);

    // 4. Como o item já foi marcado em preparo/pronto no KDS (teste 6), wasProduced=true:
    //    alimento já produzido NÃO deve voltar ao estoque bruto (evita distorção/fraude de CMV).
    const [prodAfter] = await db
      .select()
      .from(catalogProducts)
      .where(eq(catalogProducts.id, productId));
    expect(Number(prodAfter.stockQuantityMillis)).toBe(9000);

    const revInv = await db
      .select()
      .from(inventoryMovements)
      .where(
        and(
          eq(inventoryMovements.tenantId, TENANT_MAIN),
          eq(inventoryMovements.orderId, counterOrderId),
          eq(inventoryMovements.reason, "sale_reversal")
        )
      );
    expect(revInv.length).toBe(0);

    // Ticket KDS em estado 'ready' também foi cancelado
    const [ticketAfter] = await db
      .select()
      .from(kdsTickets)
      .where(eq(kdsTickets.id, kdsTicketId));
    expect(ticketAfter.status).toBe("canceled");
  }, 25000);

  it("8. fecha turno em Fechamento Cego com variância zero e cashback separado no resumo", async () => {
    // Cria e paga 1 venda balcão mantida ativa (cashback 1000¢ + dinheiro 4000¢ = 5000¢)
    const ordRes = await app.inject({
      method: "POST",
      url: "/pdv/orders",
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { channel: "counter", terminalId, cashShiftId: shiftId },
    });
    expect(ordRes.statusCode).toBe(201);
    paidReportOrderId = ordRes.json().data.id;

    const addRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${paidReportOrderId}/items`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        productId,
        quantityMillis: 1000,
        modifiers: [{ modifierOptionId: reqOptionId, quantity: 1 }],
      },
    });
    expect(addRes.statusCode).toBe(201);

    const payRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${paidReportOrderId}/checkout`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: {
        cashShiftId: shiftId,
        customerDocument: TEST_CPF,
        cashbackRedeemCents: 1000,
        payments: [{ method: "cash", amountCents: 4000, tenderedCents: 4000 }],
      },
    });
    expect(payRes.statusCode).toBe(200);

    // Esperado: 20000 (fundo) + 5000 (suprimento) - 3000 (sangria) + 5000 - 5000 (cancelado) + 4000 (venda final) = 26000
    const closeRes = await app.inject({
      method: "POST",
      url: `/pdv/cash-shifts/${shiftId}/close`,
      headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
      payload: { countedCashCents: 26000, notes: "Fechamento conferido" },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().data.varianceCents).toBe(0);
    expect(closeRes.json().data.expectedCashCents).toBe(26000);

    // Verifica linha de cashback separada no resumo do turno
    const summaryRes = await app.inject({
      method: "GET",
      url: `/pdv/cash-shifts/${shiftId}/summary`,
      headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
    });
    expect(summaryRes.statusCode).toBe(200);
    const summary = summaryRes.json().data;
    expect(summary.varianceCents).toBe(0);
    expect(summary.cashbackCents).toBe(1000);
    expect(summary.totalCashbackRedeemedCents).toBe(1000);
    expect(summary.grossSalesWithoutCashbackCents).toBe(4000);
    // P0-09: estorno em dinheiro no mesmo turno NÃO pode ser subtraído duas vezes!
    expect(summary.totalsByMethod.cash).toBe(9000);
    expect(summary.refundsByMethod.cash).toBe(5000);
    expect(summary.netTotalsByMethod.cash).toBe(4000);
    // P0-14: agregados de pedidos presentes no resumo e no fechamento
    expect(summary.ordersCount).toBe(1);
    expect(summary.canceledOrdersCount).toBeGreaterThanOrEqual(1);
    expect(summary.totalSalesCents).toBe(5000);
    expect(closeRes.json().data.netTotalsByMethod.cash).toBe(4000);
    expect(closeRes.json().data.ordersCount).toBe(1);
    expect(closeRes.json().data.totalSalesCents).toBe(5000);
  }, 25000);

  it("9. respeita grace period (5d) em past_due e permite Closing-Only após expiração", async () => {
    try {
      // past_due há 2 dias -> dentro do grace period (5d) -> mutação permitida
      const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
      await db
        .update(tenants)
        .set({ subscriptionStatus: "past_due", pastDueSince: twoDaysAgo })
        .where(eq(tenants.id, TENANT_MAIN));

      const graceOrderRes = await app.inject({
        method: "POST",
        url: "/pdv/orders",
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: { channel: "counter", terminalId },
      });
      expect(graceOrderRes.statusCode).toBe(201);

      // Abre um turno enquanto ainda está dentro do grace period para testar closing-only depois
      const openGraceShiftRes = await app.inject({
        method: "POST",
        url: "/pdv/cash-shifts/open",
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: { terminalId, openingFloatCents: 10000 },
      });
      expect(openGraceShiftRes.statusCode).toBe(201);
      const closingOnlyShiftId = openGraceShiftRes.json().data.id;

      // past_due há 10 dias -> fora do grace period -> criar pedido retorna 402
      const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
      await db
        .update(tenants)
        .set({ subscriptionStatus: "past_due", pastDueSince: tenDaysAgo })
        .where(eq(tenants.id, TENANT_MAIN));

      const blockedOrderRes = await app.inject({
        method: "POST",
        url: "/pdv/orders",
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: { channel: "counter", terminalId },
      });
      expect(blockedOrderRes.statusCode).toBe(402);

      // Closing-Only Mode: fechar turno aberto ainda deve retornar 200
      const closeGraceShiftRes = await app.inject({
        method: "POST",
        url: `/pdv/cash-shifts/${closingOnlyShiftId}/close`,
        headers: authHeader(OPERATOR_TOKEN, TENANT_MAIN),
        payload: { countedCashCents: 10000 },
      });
      expect(closeGraceShiftRes.statusCode).toBe(200);
      expect(closeGraceShiftRes.json().data.varianceCents).toBe(0);
    } finally {
      // Restaura assinatura para active
      await db
        .update(tenants)
        .set({ subscriptionStatus: "active", pastDueSince: null })
        .where(eq(tenants.id, TENANT_MAIN));
    }
  }, 25000);

  it("10. consolida relatórios PDV (summary, sales-by-hour, loyalty-comparison, abc-products, exceptions)", async () => {
    const [summaryRes, byHourRes, loyaltyRes, abcRes, exceptionsRes] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/pdv/reports/summary",
        headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      }),
      app.inject({
        method: "GET",
        url: "/pdv/reports/sales-by-hour",
        headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      }),
      app.inject({
        method: "GET",
        url: "/pdv/reports/loyalty-comparison",
        headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      }),
      app.inject({
        method: "GET",
        url: "/pdv/reports/abc-products",
        headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      }),
      app.inject({
        method: "GET",
        url: "/pdv/reports/exceptions",
        headers: authHeader(MANAGER_TOKEN, TENANT_MAIN),
      }),
    ]);

    expect(summaryRes.statusCode).toBe(200);
    expect(byHourRes.statusCode).toBe(200);
    expect(loyaltyRes.statusCode).toBe(200);
    expect(abcRes.statusCode).toBe(200);
    expect(exceptionsRes.statusCode).toBe(200);

    const summary = summaryRes.json().data;
    expect(summary.orderCount).toBe(1);
    expect(summary.netRevenueCents).toBe(5000);
    expect(summary.totalCashbackRedeemedCents).toBe(1000);
    expect(summary.totalMonetaryPaymentsCents).toBe(4000);
    expect(summary.canceledOrderCount).toBe(2); // mesa cancelada + pedido balcão cancelado

    const byHour = byHourRes.json().data;
    expect(byHour.buckets.length).toBe(24);
    const totalHourlyOrders = byHour.buckets.reduce((s: number, b: any) => s + b.orderCount, 0);
    expect(totalHourlyOrders).toBe(summary.orderCount);

    const loyalty = loyaltyRes.json().data;
    expect(loyalty.identified.orderCount).toBe(1);
    expect(loyalty.identified.revenueCents).toBe(5000);
    expect(loyalty.cashbackRedeemedCents).toBe(1000);

    const abc = abcRes.json().data;
    expect(abc.totalRevenueCents).toBe(5000);
    expect(abc.products.length).toBe(1);
    expect(abc.products[0].productId).toBe(productId);
    expect(abc.products[0].abcClass).toBe("A");

    const exceptions = exceptionsRes.json().data;
    expect(exceptions.orderCancellations.count).toBe(2);
    expect(exceptions.refunds.count).toBeGreaterThanOrEqual(2);
  }, 25000);
});
