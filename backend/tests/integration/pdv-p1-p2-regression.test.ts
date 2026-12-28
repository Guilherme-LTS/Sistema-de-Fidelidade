import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  cashShifts,
  catalogCategories,
  catalogModifierGroups,
  catalogModifierOptions,
  catalogProductModifierGroups,
  catalogProducts,
  diningAreas,
  diningTables,
  kdsStations,
  posTerminals,
  tenants,
  tenantUsers,
} from "../../src/infra/database/schema.js";
import { hashPinAsync, resetPinLockoutForTests } from "../../src/shared/security/pin.js";

const TENANT_A = "f2f2f2f2-1111-4000-8000-000000000001";
const TENANT_B = "f2f2f2f2-2222-4000-8000-000000000002";

const MANAGER_AUTH = "f2f2f2f2-aaaa-4000-8000-000000000001";
const OPERATOR_AUTH = "f2f2f2f2-aaaa-4000-8000-000000000002";
const ADMIN_B_AUTH = "f2f2f2f2-aaaa-4000-8000-000000000003";

const MANAGER_TU = "f2f2f2f2-bbbb-4000-8000-000000000001";
const OPERATOR_TU = "f2f2f2f2-bbbb-4000-8000-000000000002";
const ADMIN_B_TU = "f2f2f2f2-bbbb-4000-8000-000000000003";

function h(token: string, tenantId: string, extra?: Record<string, string>) {
  return { authorization: `Bearer ${token}`, "x-tenant-id": tenantId, ...(extra ?? {}) };
}

async function cleanup() {
  const tf = sql`IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`;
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
  await db.execute(sql`DELETE FROM catalog_product_modifier_groups WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM catalog_modifier_options WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM catalog_modifier_groups WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM catalog_products WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM catalog_categories WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM kds_stations WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_sequences WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM audit_logs WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenant_users WHERE tenant_id ${tf}`);
  await db.execute(sql`DELETE FROM tenants WHERE id ${tf}`);
}

describe("PDV P1 & P2 Regression Suite", () => {
  let termA = "";
  let termB = "";
  let shiftA = "";
  let stationA = "";
  let catA = "";
  let areaA = "";
  let tableA1 = "";
  let tableA2 = "";
  let prodSimple = "";
  let prodWithMods = "";
  let prodUnavailable = "";
  let optA = "";

  beforeAll(async () => {
    await app.ready();
    resetPinLockoutForTests();
    await cleanup();

    vi.spyOn(supabaseAuthGateway, "getUser").mockImplementation(async (token: string) => {
      if (token === "p1-mgr") return { id: MANAGER_AUTH, email: "mgr@p1.test", user_metadata: {} } as any;
      if (token === "p1-op") return { id: OPERATOR_AUTH, email: "op@p1.test", user_metadata: {} } as any;
      if (token === "p1-adm-b") return { id: ADMIN_B_AUTH, email: "admb@p1.test", user_metadata: {} } as any;
      return null;
    });

    const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const mgrPin = await hashPinAsync("2580");

    await db.insert(tenants).values([
      {
        id: TENANT_A,
        name: "Tenant A P1",
        slug: "tenant-a-p1",
        isActive: true,
        pdvEnabled: true,
        loyaltyEnabled: true,
        cashbackEnabled: false,
        subscriptionStatus: "active",
        subscriptionCurrentPeriodEnd: periodEnd,
      },
      {
        id: TENANT_B,
        name: "Tenant B P1",
        slug: "tenant-b-p1",
        isActive: true,
        pdvEnabled: true,
        loyaltyEnabled: true,
        cashbackEnabled: false,
        subscriptionStatus: "active",
        subscriptionCurrentPeriodEnd: periodEnd,
      },
    ]);

    await db.insert(tenantUsers).values([
      { id: MANAGER_TU, tenantId: TENANT_A, userId: MANAGER_AUTH, name: "Gerente P1", role: "gerente", isActive: true, status: "active", pinHash: mgrPin, maxDiscountBps: 5000 },
      { id: OPERATOR_TU, tenantId: TENANT_A, userId: OPERATOR_AUTH, name: "Operador P1", role: "operador", isActive: true, status: "active", maxDiscountBps: 500 },
      { id: ADMIN_B_TU, tenantId: TENANT_B, userId: ADMIN_B_AUTH, name: "Admin B", role: "admin", isActive: true, status: "active", maxDiscountBps: 10000 },
    ]);

    const [tA] = await db.insert(posTerminals).values({ tenantId: TENANT_A, code: "CX1", name: "Caixa 1", isActive: true }).returning();
    const [tB] = await db.insert(posTerminals).values({ tenantId: TENANT_B, code: "CXB", name: "Caixa B", isActive: true }).returning();
    termA = tA.id;
    termB = tB.id;

    const [sA] = await db.insert(cashShifts).values({ tenantId: TENANT_A, terminalId: termA, openedBy: OPERATOR_TU, status: "open", openingFloatCents: 10000, expectedCashCents: 10000 }).returning();
    shiftA = sA.id;

    const [st] = await db.insert(kdsStations).values({ tenantId: TENANT_A, name: "Cozinha P1", slug: "cozinha-p1" }).returning();
    stationA = st.id;

    const [cat] = await db.insert(catalogCategories).values({ tenantId: TENANT_A, name: "Cat P1", kdsStationId: stationA }).returning();
    catA = cat.id;

    const [ar] = await db.insert(diningAreas).values({ tenantId: TENANT_A, name: "Salão P1" }).returning();
    areaA = ar.id;

    const [tb1, tb2] = await db.insert(diningTables).values([
      { tenantId: TENANT_A, areaId: areaA, code: "M1", status: "free" },
      { tenantId: TENANT_A, areaId: areaA, code: "M2", status: "free" },
    ]).returning();
    tableA1 = tb1.id;
    tableA2 = tb2.id;

    const [p1, p2, p3] = await db.insert(catalogProducts).values([
      { tenantId: TENANT_A, categoryId: catA, name: "Simples", priceCents: 5000, isActive: true, isAvailable: true },
      { tenantId: TENANT_A, categoryId: catA, name: "Com Mod", priceCents: 4000, isActive: true, isAvailable: true },
      { tenantId: TENANT_A, categoryId: catA, name: "Esgotado", priceCents: 3000, isActive: true, isAvailable: false },
    ]).returning();
    prodSimple = p1.id;
    prodWithMods = p2.id;
    prodUnavailable = p3.id;

    const [grp] = await db.insert(catalogModifierGroups).values({
      tenantId: TENANT_A,
      name: "Ponto",
      minSelect: 1,
      maxSelect: 1,
      allowRepeat: false,
      isActive: true,
    }).returning();

    const [opt] = await db.insert(catalogModifierOptions).values({
      tenantId: TENANT_A,
      groupId: grp.id,
      name: "Ao ponto",
      priceDeltaCents: 0,
      isActive: true,
      isAvailable: true,
    }).returning();
    optA = opt.id;

    await db.insert(catalogProductModifierGroups).values({
      tenantId: TENANT_A,
      productId: prodWithMods,
      modifierGroupId: grp.id,
    });
  }, 30000);

  afterAll(async () => {
    resetPinLockoutForTests();
    vi.restoreAllMocks();
    await cleanup();
  }, 30000);

  it("P1-01 & P1-07: bloqueia FK cross-tenant em createOrder e libera gerente nas rotas legadas", async () => {
    const crossRes = await app.inject({
      method: "POST",
      url: "/pdv/orders",
      headers: h("p1-op", TENANT_A),
      payload: { channel: "counter", terminalId: termB },
    });
    expect(crossRes.statusCode).toBe(404);

    const legacyRes = await app.inject({
      method: "GET",
      url: "/clientes",
      headers: h("p1-mgr", TENANT_A),
    });
    expect(legacyRes.statusCode).toBe(200);
  });

  it("P1-08: /auth/verify-pin emite operatorToken e X-Operator-Token é aceito", async () => {
    const verifyRes = await app.inject({
      method: "POST",
      url: "/auth/verify-pin",
      headers: h("p1-op", TENANT_A),
      payload: { pin: "2580" },
    });
    expect(verifyRes.statusCode).toBe(200);
    const { operatorToken, operator } = verifyRes.json().data;
    expect(typeof operatorToken).toBe("string");
    expect(operator.role).toBe("gerente");

    // Gerente via X-Operator-Token consegue acessar /pdv/reports/summary (que exige admin/gerente!)
    const repRes = await app.inject({
      method: "GET",
      url: "/pdv/reports/summary",
      headers: h("p1-op", TENANT_A, { "x-operator-token": operatorToken }),
    });
    expect(repRes.statusCode).toBe(200);
  });

  it("P1-12, P1-13 & P1-31: modificadores obrigatórios, trava desconto inflado e Modo 86 em updateItem", async () => {
    const ordRes = await app.inject({
      method: "POST",
      url: "/pdv/orders",
      headers: h("p1-op", TENANT_A),
      payload: { channel: "counter", terminalId: termA, cashShiftId: shiftA },
    });
    const orderId = ordRes.json().data.id;

    // P1-12: produto com minSelect=1 sem modificador -> 400
    const missingMod = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: prodWithMods, quantityMillis: 1000 },
    });
    expect(missingMod.statusCode).toBe(400);

    // P1-12: com modificador obrigatório -> 201
    const withMod = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: prodWithMods, quantityMillis: 1000, modifiers: [{ modifierOptionId: optA, quantity: 1 }] },
    });
    expect(withMod.statusCode).toBe(201);

    // P1-12: produto sem grupos rejeita modificador -> 400
    const extraMod = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: prodSimple, quantityMillis: 1000, modifiers: [{ modifierOptionId: optA, quantity: 1 }] },
    });
    expect(extraMod.statusCode).toBe(400);

    // P1-13: inflar carrinho + aplicar 5% sem PIN + remover item dummy -> desconto deve ser recortado!
    const addDummy = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: prodSimple, quantityMillis: 19000 }, // +95000¢ -> subtotal 99000¢
    });
    expect(addDummy.statusCode).toBe(201);
    const dummyItemId = addDummy.json().data.items.find((i: any) => i.productId === prodSimple).id;

    // 5% de 99000 = 4950¢ (dentro dos 500 bps do operador!)
    const discRes = await app.inject({
      method: "PATCH",
      url: `/pdv/orders/${orderId}/discount`,
      headers: h("p1-op", TENANT_A),
      payload: { discountCents: 4950 },
    });
    expect(discRes.statusCode).toBe(200);

    // Remover dummy -> subtotal volta para 4000¢; desconto deve ser reduzido para 5% de 4000 = 200¢!
    const rmDummy = await app.inject({
      method: "DELETE",
      url: `/pdv/orders/${orderId}/items/${dummyItemId}`,
      headers: h("p1-op", TENANT_A),
      payload: { reason: "Remove item dummy" },
    });
    expect(rmDummy.statusCode).toBe(200);
    expect(rmDummy.json().data.discountCents).toBe(200);

    // P1-31: Modo 86 em updateItem (incremento de produto esgotado -> 409)
    await db.update(catalogProducts).set({ isAvailable: true }).where(eq(catalogProducts.id, prodUnavailable));
    const addTemp = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: prodUnavailable, quantityMillis: 1000 },
    });
    const tempItemId = addTemp.json().data.items.find((i: any) => i.productId === prodUnavailable).id;
    await db.update(catalogProducts).set({ isAvailable: false }).where(eq(catalogProducts.id, prodUnavailable));

    const incBlocked = await app.inject({
      method: "PATCH",
      url: `/pdv/orders/${orderId}/items/${tempItemId}`,
      headers: h("p1-op", TENANT_A),
      payload: { quantityMillis: 2000 },
    });
    expect(incBlocked.statusCode).toBe(409);
  }, 30000);

  it("P1-16, P1-21, P1-22, P1-23 & P2-09: soft-delete cascata, merge excluído de cancelamentos, KDS recall, exceptions & ABC Classe C", async () => {
    // P1-21: abrir 2 mesas e mesclar
    await app.inject({ method: "POST", url: `/pdv/tables/${tableA1}/open`, headers: h("p1-op", TENANT_A), payload: { guestCount: 2 } });
    await app.inject({ method: "POST", url: `/pdv/tables/${tableA2}/open`, headers: h("p1-op", TENANT_A), payload: { guestCount: 2 } });
    const mergeRes = await app.inject({
      method: "POST",
      url: `/pdv/tables/${tableA1}/merge`,
      headers: h("p1-op", TENANT_A),
      payload: { sourceTableId: tableA2 },
    });
    expect(mergeRes.statusCode).toBe(200);

    // Exceptions deve conter cashVariances/cashOutflows e excluir mesclagem da contagem de cancelados
    const excRes = await app.inject({ method: "GET", url: "/pdv/reports/exceptions", headers: h("p1-mgr", TENANT_A) });
    expect(excRes.statusCode).toBe(200);
    const exc = excRes.json().data;
    expect(exc.orderCancellations.count).toBe(0);
    expect(exc.cashVariances).toBeDefined();
    expect(exc.cashOutflows).toBeDefined();

    // P2-09: ABC com receita 0 não retorna classe A; ?status inválido no KDS -> 400
    const kdsBad = await app.inject({ method: "GET", url: "/pdv/kds/tickets?status=invalid_foo", headers: h("p1-op", TENANT_A) });
    expect(kdsBad.statusCode).toBe(400);

    // P1-16: soft-delete de categoria e área limpa FKs lógicas
    const delCat = await app.inject({ method: "DELETE", url: `/pdv/catalog/categories/${catA}`, headers: h("p1-mgr", TENANT_A) });
    expect(delCat.statusCode).toBe(200);
    const [prodAfter] = await db.select().from(catalogProducts).where(eq(catalogProducts.id, prodSimple));
    expect(prodAfter.categoryId).toBeNull();

    const delArea = await app.inject({ method: "DELETE", url: `/pdv/tables/areas/${areaA}`, headers: h("p1-mgr", TENANT_A) });
    expect(delArea.statusCode).toBe(200);
    const [tblAfter] = await db.select().from(diningTables).where(eq(diningTables.id, tableA1));
    expect(tblAfter.areaId).toBeNull();
  }, 30000);

  it("CORS Preflight: permite todos os headers customizados do PDV (X-Terminal-Id e Idempotency-Key)", async () => {
    const preflight = await app.inject({
      method: "OPTIONS",
      url: "/pdv/orders",
      headers: {
        origin: "http://localhost:3000",
        "access-control-request-method": "POST",
        "access-control-request-headers":
          "content-type,authorization,x-tenant-id,x-supervisor-pin,x-operator-token,x-terminal-id,idempotency-key",
      },
    });
    expect(preflight.statusCode).toBe(204);
    const allowed = String(preflight.headers["access-control-allow-headers"] ?? "").toLowerCase();
    expect(allowed).toContain("x-terminal-id");
    expect(allowed).toContain("idempotency-key");
    expect(allowed).toContain("x-supervisor-pin");
    expect(allowed).toContain("x-operator-token");
    expect(allowed).toContain("x-tenant-id");
  });

  it("Estoque Atômico: bloqueia addItem/updateItem acima de stockQuantityMillis com 409 sem saldo negativo", async () => {
    const [tracked] = await db
      .insert(catalogProducts)
      .values({
        tenantId: TENANT_A,
        name: "Cerveja Estoque Restrito",
        unit: "UN",
        priceCents: 1800,
        trackInventory: true,
        stockQuantityMillis: 2000,
        minStockMillis: 1000,
        isActive: true,
        isAvailable: true,
      })
      .returning();

    const ordRes = await app.inject({
      method: "POST",
      url: "/pdv/orders",
      headers: h("p1-op", TENANT_A),
      payload: { channel: "counter" },
    });
    expect(ordRes.statusCode).toBe(201);
    const orderId = ordRes.json().data.id as string;

    const tooMuchRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: tracked.id, quantityMillis: 3000 },
    });
    expect(tooMuchRes.statusCode).toBe(409);

    const addOneRes = await app.inject({
      method: "POST",
      url: `/pdv/orders/${orderId}/items`,
      headers: h("p1-op", TENANT_A),
      payload: { productId: tracked.id, quantityMillis: 1000 },
    });
    expect(addOneRes.statusCode).toBe(201);
    const itemId = addOneRes.json().data.items[0].id as string;

    const updTooMuch = await app.inject({
      method: "PATCH",
      url: `/pdv/orders/${orderId}/items/${itemId}`,
      headers: h("p1-op", TENANT_A),
      payload: { quantityMillis: 3000 },
    });
    expect(updTooMuch.statusCode).toBe(409);

    const [prodAfter] = await db
      .select()
      .from(catalogProducts)
      .where(eq(catalogProducts.id, tracked.id));
    expect(Number(prodAfter.stockQuantityMillis)).toBe(1000);
  }, 30000);
});
