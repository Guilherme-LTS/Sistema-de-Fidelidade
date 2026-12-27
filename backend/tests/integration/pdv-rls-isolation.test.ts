import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../src/infra/database/db.js";
import {
  cashShifts,
  catalogProducts,
  orders,
  posTerminals,
  tenants,
} from "../../src/infra/database/schema.js";

const TENANT_A = "c0c0c0c0-1111-4000-8000-000000000001";
const TENANT_B = "c0c0c0c0-2222-4000-8000-000000000002";
const OPERATOR_A = "c0c0c0c0-1111-4000-8000-000000000011";
const OPERATOR_B = "c0c0c0c0-2222-4000-8000-000000000012";

const RLS_TEST_ROLE = "pontus_rls_test_role";

let canTestRealRls = false;
let skipReason: string | null = null;
let prodAId = "";
let prodBId = "";
let shiftAId = "";
let shiftBId = "";
let orderAId = "";
let orderBId = "";

async function cleanup() {
  // Apaga registros dependentes (RESTRICT FKs) antes de tenants
  await db.execute(
    sql`DELETE FROM orders WHERE tenant_id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`
  );
  await db.execute(
    sql`DELETE FROM cash_shifts WHERE tenant_id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`
  );
  await db.execute(
    sql`DELETE FROM pos_terminals WHERE tenant_id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`
  );
  await db.execute(
    sql`DELETE FROM catalog_products WHERE tenant_id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`
  );
  await db.execute(
    sql`DELETE FROM tenants WHERE id IN (${TENANT_A}::uuid, ${TENANT_B}::uuid)`
  );
}

describe("PDV Real PostgreSQL RLS Isolation (NOBYPASSRLS)", () => {
  beforeAll(async () => {
    await cleanup();

    // 1. Seed Tenant A e Tenant B
    await db.insert(tenants).values([
      {
        id: TENANT_A,
        name: "PDV RLS Tenant A",
        slug: "pdv-rls-tenant-a",
        isActive: true,
        pdvEnabled: true,
      },
      {
        id: TENANT_B,
        name: "PDV RLS Tenant B",
        slug: "pdv-rls-tenant-b",
        isActive: true,
        pdvEnabled: true,
      },
    ]);

    const [prodA, prodB] = await db
      .insert(catalogProducts)
      .values([
        {
          tenantId: TENANT_A,
          name: "Produto RLS Tenant A",
          unit: "UN",
          priceCents: 2500,
        },
        {
          tenantId: TENANT_B,
          name: "Produto RLS Tenant B",
          unit: "UN",
          priceCents: 3500,
        },
      ])
      .returning({ id: catalogProducts.id });
    prodAId = prodA.id;
    prodBId = prodB.id;

    const [termA, termB] = await db
      .insert(posTerminals)
      .values([
        {
          tenantId: TENANT_A,
          code: "CX-A",
          name: "Caixa A",
        },
        {
          tenantId: TENANT_B,
          code: "CX-B",
          name: "Caixa B",
        },
      ])
      .returning({ id: posTerminals.id });

    const [shiftA, shiftB] = await db
      .insert(cashShifts)
      .values([
        {
          tenantId: TENANT_A,
          terminalId: termA.id,
          openedBy: OPERATOR_A,
          status: "open",
          openingFloatCents: 10000,
          expectedCashCents: 10000,
        },
        {
          tenantId: TENANT_B,
          terminalId: termB.id,
          openedBy: OPERATOR_B,
          status: "open",
          openingFloatCents: 20000,
          expectedCashCents: 20000,
        },
      ])
      .returning({ id: cashShifts.id });
    shiftAId = shiftA.id;
    shiftBId = shiftB.id;

    const [orderA, orderB] = await db
      .insert(orders)
      .values([
        {
          tenantId: TENANT_A,
          orderNumber: 1,
          channel: "counter",
          cashShiftId: shiftAId,
          terminalId: termA.id,
          openedBy: OPERATOR_A,
          status: "open",
          subtotalCents: 2500,
          totalCents: 2500,
        },
        {
          tenantId: TENANT_B,
          orderNumber: 1,
          channel: "counter",
          cashShiftId: shiftBId,
          terminalId: termB.id,
          openedBy: OPERATOR_B,
          status: "open",
          subtotalCents: 3500,
          totalCents: 3500,
        },
      ])
      .returning({ id: orders.id });
    orderAId = orderA.id;
    orderBId = orderB.id;

    // 2. Verifica/cria role real não-superuser NOBYPASSRLS
    try {
      const roleCheck = await db.execute<{
        exists: boolean;
        rolbypassrls: boolean;
        rolsuper: boolean;
      }>(sql`
        SELECT
          EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${RLS_TEST_ROLE}) AS exists,
          COALESCE((SELECT rolbypassrls FROM pg_roles WHERE rolname = ${RLS_TEST_ROLE}), false) AS rolbypassrls,
          COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = ${RLS_TEST_ROLE}), false) AS rolsuper
      `);
      const existingRole = roleCheck.rows[0];
      if (!existingRole?.exists) {
        await db.execute(
          sql.raw(
            `CREATE ROLE ${RLS_TEST_ROLE} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`
          )
        );
      } else if (existingRole.rolbypassrls || existingRole.rolsuper) {
        // Só tenta alterar se a role pré-existente tiver privilégios elevados
        await db.execute(
          sql.raw(
            `ALTER ROLE ${RLS_TEST_ROLE} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`
          )
        );
      }

      // As policies de migration 0013 são `TO authenticated` (Supabase).
      // Se a role `authenticated` existir, concedemos membership para que as policies reais se apliquem.
      const authRoleCheck = await db.execute<{ exists: boolean }>(sql`
        SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AS exists
      `);
      if (authRoleCheck.rows[0]?.exists) {
        await db.execute(sql.raw(`GRANT authenticated TO ${RLS_TEST_ROLE}`));
      }

      // Concede privilégios básicos nas tabelas testadas
      await db.execute(
        sql.raw(
          `GRANT USAGE ON SCHEMA public TO ${RLS_TEST_ROLE};` +
            `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_products, public.cash_shifts, public.orders, public.pos_terminals TO ${RLS_TEST_ROLE};`
        )
      );

      // Garante que o usuário atual pode assumir SET LOCAL ROLE pontus_rls_test_role
      const currentUserRes = await db.execute<{ current_user: string }>(sql`
        SELECT current_user
      `);
      const currentUser = currentUserRes.rows[0]?.current_user;
      if (currentUser && currentUser !== RLS_TEST_ROLE) {
        try {
          await db.execute(
            sql.raw(`GRANT ${RLS_TEST_ROLE} TO "${currentUser}"`)
          );
        } catch {
          // Pode já ser superuser implícito
        }
      }

      // Smoke test: confirma que SET LOCAL ROLE funciona e retorna current_user correto
      await db.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
        const who = await tx.execute<{
          current_user: string;
          rolbypassrls: boolean;
          rolsuper: boolean;
        }>(sql`
          SELECT current_user, r.rolbypassrls, r.rolsuper
          FROM pg_roles r
          WHERE r.rolname = current_user
        `);
        const info = who.rows[0];
        if (!info || info.rolbypassrls || info.rolsuper) {
          throw new Error(
            `Role ${RLS_TEST_ROLE} não possui NOBYPASSRLS/NOSUPERUSER.`
          );
        }
      });

      canTestRealRls = true;
    } catch (err: any) {
      canTestRealRls = false;
      skipReason = err?.message || "Sem permissão CREATEROLE/SET ROLE no banco.";
      console.warn(`[pdv-rls-isolation] Skipping real RLS test: ${skipReason}`);
    }
  });

  afterAll(async () => {
    await cleanup();
  });

  it("isola catalog_products, cash_shifts e orders via RLS real sem cláusula WHERE tenant_id", async () => {
    if (!canTestRealRls) {
      if (process.env.SKIP_REAL_RLS === "1") {
        console.warn(`[SKIPPED] ${skipReason}`);
        return;
      }
      throw new Error(`Real RLS test could not run: ${skipReason}`);
    }

    // Tenant A via app.current_tenant + request.jwt.claims
    const tenantAResults = await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
      await tx.execute(
        sql`SELECT set_config('app.current_tenant', ${TENANT_A}, true)`
      );
      await tx.execute(
        sql`SELECT set_config('request.jwt.claims', ${JSON.stringify({ tenant_id: TENANT_A, role: "authenticated" })}, true)`
      );

      const prods = await tx.execute<{ id: string }>(
        sql`SELECT id FROM catalog_products`
      );
      const shifts = await tx.execute<{ id: string }>(
        sql`SELECT id FROM cash_shifts`
      );
      const ords = await tx.execute<{ id: string }>(sql`SELECT id FROM orders`);
      return {
        prodIds: prods.rows.map((r) => r.id),
        shiftIds: shifts.rows.map((r) => r.id),
        orderIds: ords.rows.map((r) => r.id),
      };
    });

    expect(tenantAResults.prodIds).toContain(prodAId);
    expect(tenantAResults.prodIds).not.toContain(prodBId);
    expect(tenantAResults.shiftIds).toContain(shiftAId);
    expect(tenantAResults.shiftIds).not.toContain(shiftBId);
    expect(tenantAResults.orderIds).toContain(orderAId);
    expect(tenantAResults.orderIds).not.toContain(orderBId);

    // Tenant B somente via request.jwt.claims (sem app.current_tenant)
    const tenantBResults = await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
      await tx.execute(sql`SELECT set_config('app.current_tenant', '', true)`);
      await tx.execute(
        sql`SELECT set_config('request.jwt.claims', ${JSON.stringify({ tenant_id: TENANT_B, role: "authenticated" })}, true)`
      );

      const prods = await tx.execute<{ id: string }>(
        sql`SELECT id FROM catalog_products`
      );
      const shifts = await tx.execute<{ id: string }>(
        sql`SELECT id FROM cash_shifts`
      );
      const ords = await tx.execute<{ id: string }>(sql`SELECT id FROM orders`);
      return {
        prodIds: prods.rows.map((r) => r.id),
        shiftIds: shifts.rows.map((r) => r.id),
        orderIds: ords.rows.map((r) => r.id),
      };
    });

    expect(tenantBResults.prodIds).toContain(prodBId);
    expect(tenantBResults.prodIds).not.toContain(prodAId);
    expect(tenantBResults.shiftIds).toContain(shiftBId);
    expect(tenantBResults.shiftIds).not.toContain(shiftAId);
    expect(tenantBResults.orderIds).toContain(orderBId);
    expect(tenantBResults.orderIds).not.toContain(orderAId);
  });

  it("retorna 0 linhas quando app.current_tenant e request.jwt.claims estão vazios", async () => {
    if (!canTestRealRls) {
      if (process.env.SKIP_REAL_RLS === "1") {
        console.warn(`[SKIPPED] ${skipReason}`);
        return;
      }
      throw new Error(`Real RLS test could not run: ${skipReason}`);
    }

    const emptyResults = await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
      await tx.execute(sql`SELECT set_config('app.current_tenant', '', true)`);
      await tx.execute(sql`SELECT set_config('request.jwt.claims', '', true)`);

      const prods = await tx.execute<{ id: string }>(
        sql`SELECT id FROM catalog_products`
      );
      const shifts = await tx.execute<{ id: string }>(
        sql`SELECT id FROM cash_shifts`
      );
      const ords = await tx.execute<{ id: string }>(sql`SELECT id FROM orders`);
      return {
        prodCount: prods.rows.length,
        shiftCount: shifts.rows.length,
        orderCount: ords.rows.length,
      };
    });

    expect(emptyResults.prodCount).toBe(0);
    expect(emptyResults.shiftCount).toBe(0);
    expect(emptyResults.orderCount).toBe(0);
  });

  it("bloqueia INSERT/UPDATE/DELETE cross-tenant (WITH CHECK) e garante RLS em todas as 21 tabelas PDV + append-only 0016", async () => {
    if (!canTestRealRls) {
      if (process.env.SKIP_REAL_RLS === "1") return;
      throw new Error(`Real RLS test could not run: ${skipReason}`);
    }

    const pdvTables = [
      "kds_stations",
      "catalog_categories",
      "catalog_products",
      "catalog_modifier_groups",
      "catalog_modifier_options",
      "catalog_product_modifier_groups",
      "pos_terminals",
      "cash_shifts",
      "cash_movements",
      "dining_areas",
      "dining_tables",
      "orders",
      "order_items",
      "order_item_modifiers",
      "sale_payments",
      "sale_refunds",
      "kds_tickets",
      "kds_ticket_items",
      "inventory_movements",
      "order_events",
      "tenant_sequences",
    ];

    const rlsStatus = await db.execute<{ tablename: string; rowsecurity: boolean }>(sql`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename IN (${sql.join(pdvTables.map((t) => sql`${t}`), sql`, `)})
    `);
    expect(rlsStatus.rows.length).toBe(pdvTables.length);
    for (const row of rlsStatus.rows) {
      expect(row.rowsecurity).toBe(true);
    }

    // Tenant A não consegue inserir produto para Tenant B (WITH CHECK)
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
        await tx.execute(sql`SELECT set_config('app.current_tenant', ${TENANT_A}, true)`);
        await tx.execute(sql`SELECT set_config('request.jwt.claims', '', true)`);
        await tx.execute(sql`
          INSERT INTO catalog_products (tenant_id, name, unit, price_cents)
          VALUES (${TENANT_B}, 'Invader Product', 'UN', 100)
        `);
      })
    ).rejects.toThrow();

    // Tenant A UPDATE em produto de Tenant B afeta 0 linhas
    const updatedCross = await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
      await tx.execute(sql`SELECT set_config('app.current_tenant', ${TENANT_A}, true)`);
      await tx.execute(sql`SELECT set_config('request.jwt.claims', '', true)`);
      const res = await tx.execute<{ id: string }>(sql`
        UPDATE catalog_products SET name = 'Hacked' WHERE id = ${prodBId} RETURNING id
      `);
      return res.rows.length;
    });
    expect(updatedCross).toBe(0);

    // Tenant A DELETE em pedido de Tenant B afeta 0 linhas
    const deletedCross = await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`SET LOCAL ROLE ${RLS_TEST_ROLE}`));
      await tx.execute(sql`SELECT set_config('app.current_tenant', ${TENANT_A}, true)`);
      await tx.execute(sql`SELECT set_config('request.jwt.claims', '', true)`);
      const res = await tx.execute<{ id: string }>(sql`
        DELETE FROM orders WHERE id = ${orderBId} RETURNING id
      `);
      return res.rows.length;
    });
    expect(deletedCross).toBe(0);

    // P1-04 (migration 0016): authenticated não pode UPDATE/DELETE em tabelas append-only
    const mutPrivs = await db.execute<{ table_name: string; privilege_type: string }>(sql`
      SELECT table_name, privilege_type
      FROM information_schema.role_table_grants
      WHERE grantee = 'authenticated'
        AND table_schema = 'public'
        AND table_name IN ('cash_movements', 'inventory_movements', 'order_events', 'cashback_ledger')
        AND privilege_type IN ('UPDATE', 'DELETE')
    `);
    expect(mutPrivs.rows.length).toBe(0);
  });
});
