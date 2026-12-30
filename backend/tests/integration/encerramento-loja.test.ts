import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import { db } from "../../src/infra/database/db.js";
import {
  auditLogs,
  cashbackLots,
  cashbackRedemptionItems,
  cashbackRedemptions,
  consumerProfiles,
  customers,
  redemptionItems,
  redemptions,
  rewards,
  stripeInvoices,
  tenantReviews,
  tenants,
  tenantUsers,
  transactions,
} from "../../src/infra/database/schema.js";
import { storageGateway } from "../../src/infra/storage/storage.gateway.js";
import { stripeService } from "../../src/modules/billing/stripe.service.js";
import { encerramentoService } from "../../src/modules/encerramento/encerramento.service.js";

const LOJA = "e6e6e6e6-e6e6-4000-8000-000000000001";
const OUTRA = "e6e6e6e6-e6e6-4000-8000-000000000002";
const LOJAS = [LOJA, OUTRA];
const ADMIN = "e6e6e6e6-e6e6-4000-8000-0000000000a1";
const OPERADOR = "e6e6e6e6-e6e6-4000-8000-0000000000a2";
const EM_DUAS_LOJAS = "e6e6e6e6-e6e6-4000-8000-0000000000a3";
const EQUIPE_E_CLIENTE = "e6e6e6e6-e6e6-4000-8000-0000000000a4";
const SO_DAQUI = "e6e6e6e6-e6e6-4000-8000-000000000011";
const TAMBEM_NA_OUTRA = "e6e6e6e6-e6e6-4000-8000-000000000012";
const COM_CONTA = "e6e6e6e6-e6e6-4000-8000-000000000013";
const PERFIS = [SO_DAQUI, TAMBEM_NA_OUTRA, COM_CONTA];
const NOME = "Cantina Encerranda";
const CPF_SO_DAQUI = "52918364709";
const STRIPE_CLIENTE = "cus_encerramento_teste";
const FATURA = "in_encerramento_teste";
const DIA = 24 * 60 * 60 * 1000;

let pedido = 0;
let apagados: string[];
let preservados: string[];

async function limpar() {
  await db.delete(stripeInvoices).where(eq(stripeInvoices.id, FATURA));
  await db.delete(cashbackRedemptions).where(inArray(cashbackRedemptions.tenantId, LOJAS));
  await db.delete(redemptions).where(inArray(redemptions.tenantId, LOJAS));
  await db.delete(tenantReviews).where(inArray(tenantReviews.tenantId, LOJAS));
  await db.delete(transactions).where(inArray(transactions.tenantId, LOJAS));
  await db.delete(rewards).where(inArray(rewards.tenantId, LOJAS));
  await db.delete(cashbackLots).where(inArray(cashbackLots.tenantId, LOJAS));
  await db.delete(customers).where(inArray(customers.tenantId, LOJAS));
  await db.delete(tenantUsers).where(inArray(tenantUsers.tenantId, LOJAS));
  await db.delete(consumerProfiles).where(inArray(consumerProfiles.id, PERFIS));
  await db.delete(tenants).where(inArray(tenants.id, LOJAS));
}

const entrarComo = (id: string) =>
  vi.spyOn(supabaseAuthGateway, "getUser").mockResolvedValue({ id, email: "dona@example.com" } as never);

function chamar(method: "GET" | "POST", url: string, payload?: object, tenantId = LOJA) {
  return app.inject({
    method,
    url,
    remoteAddress: `10.8.0.${++pedido % 250}`,
    headers: { authorization: `Bearer token-encerramento-${pedido}`, "x-tenant-id": tenantId },
    payload,
  });
}

const pedir = (payload: object = {}) =>
  chamar("POST", "/encerramento", { currentPassword: "senha-teste", confirmName: NOME, ...payload });

const vencer = () =>
  db
    .update(tenants)
    .set({ closureScheduledAt: new Date(Date.now() - 1000).toISOString() })
    .where(eq(tenants.id, LOJA));

const loja = async (id = LOJA) => (await db.select().from(tenants).where(eq(tenants.id, id)))[0];

/** Conta as linhas da loja em toda tabela com tenant_id, inclusive as criadas depois deste teste. */
async function linhasDaLoja(id: string) {
  const { rows } = await db.execute<{ t: string }>(sql`
    SELECT c.table_name AS t FROM information_schema.columns c
    JOIN information_schema.tables tb USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE' AND c.column_name = 'tenant_id'
  `);
  const total: Record<string, number> = {};
  for (const { t } of rows) {
    const r = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${sql.identifier(t)} WHERE tenant_id = ${id}`);
    if (r.rows[0].n) total[t] = r.rows[0].n;
  }
  return total;
}

beforeAll(async () => {
  await app.ready();
});

beforeEach(async () => {
  await limpar();
  apagados = [];
  preservados = [];
  entrarComo(ADMIN);
  vi.spyOn(supabaseAuthGateway, "verifyPassword").mockImplementation(async (_e, senha) => senha === "senha-teste");
  vi.spyOn(supabaseAuthGateway, "admin", "get").mockReturnValue({
    deleteUser: async (id: string) => (apagados.push(id), { data: {}, error: null }),
    updateUserById: async (id: string) => (preservados.push(id), { data: {}, error: null }),
    getUserById: async () => ({ data: { user: { email: "dona@example.com" } }, error: null }),
  } as never);
  vi.spyOn(storageGateway, "removeFolder").mockResolvedValue();
  vi.spyOn(stripeService, "cancelAllSubscriptionsNow").mockResolvedValue();
  vi.spyOn(stripeService, "cancelSubscription").mockResolvedValue();
  vi.spyOn(stripeService, "stopFutureCharges").mockResolvedValue();

  await db.insert(tenants).values([
    {
      id: LOJA,
      name: NOME,
      slug: "cantina-encerranda",
      document: "11222333000181",
      phone: "92999990000",
      email: "dona@example.com",
      addressCity: "Manaus",
      logoUrl: "https://example.com/logo.png",
      stripeCustomerId: STRIPE_CLIENTE,
      subscriptionStatus: "trialing",
    },
    { id: OUTRA, name: "Vizinha", slug: "vizinha-encerramento", subscriptionStatus: "trialing" },
  ]);
  await db.insert(tenantUsers).values([
    { tenantId: LOJA, userId: ADMIN, name: "Dona", role: "admin" },
    { tenantId: LOJA, userId: OPERADOR, name: "Caixa", role: "operador" },
    { tenantId: LOJA, userId: EM_DUAS_LOJAS, name: "Duas", role: "operador" },
    { tenantId: OUTRA, userId: EM_DUAS_LOJAS, name: "Duas", role: "admin" },
    { tenantId: LOJA, userId: EQUIPE_E_CLIENTE, name: "Ambos", role: "operador" },
  ]);
  await db.insert(consumerProfiles).values([
    { id: SO_DAQUI, document: CPF_SO_DAQUI, name: "=HYPERLINK(\"x\";1)", contactEmail: "sodaqui@example.com", phone: "+5592985550147" },
    { id: TAMBEM_NA_OUTRA, document: "86421975307", name: "Nas Duas" },
    { id: COM_CONTA, document: "19375286402", name: "Com Conta", authUserId: EQUIPE_E_CLIENTE },
  ]);
  const [c1, , , vizinho] = await db
    .insert(customers)
    .values([
      { tenantId: LOJA, consumerProfileId: SO_DAQUI, whatsappPhone: "+5592985550147" },
      { tenantId: LOJA, consumerProfileId: TAMBEM_NA_OUTRA },
      { tenantId: LOJA, consumerProfileId: COM_CONTA },
      { tenantId: OUTRA, consumerProfileId: TAMBEM_NA_OUTRA },
    ])
    .returning();
  const [compra] = await db
    .insert(transactions)
    .values([
      { tenantId: LOJA, customerId: c1.id, amountSpent: "80.5", pointsEarned: 80, remainingPoints: 50 },
      { tenantId: LOJA, customerId: c1.id, amountSpent: "9", pointsEarned: 9, remainingPoints: 9, expiresAt: "2020-01-01T00:00:00Z" },
      { tenantId: OUTRA, customerId: vizinho.id, amountSpent: "10", pointsEarned: 10, remainingPoints: 10 },
    ])
    .returning();
  // As travas entre estas tabelas é que obrigam a exclusão a achar a ordem certa.
  const [premio] = await db.insert(rewards).values({ tenantId: LOJA, name: "Café; grande", pointsCost: 30 }).returning();
  const [resgate] = await db
    .insert(redemptions)
    .values({ tenantId: LOJA, customerId: c1.id, rewardId: premio.id, pointsSpent: 30 })
    .returning();
  await db.insert(redemptionItems).values({ redemptionId: resgate.id, transactionId: compra.id, pointsDeducted: 30 });
  const [lote] = await db
    .insert(cashbackLots)
    .values({ tenantId: LOJA, customerId: c1.id, amountCents: 500, remainingCents: 350, expiresAt: new Date(Date.now() + 30 * DIA).toISOString() })
    .returning();
  const [uso] = await db
    .insert(cashbackRedemptions)
    .values({ tenantId: LOJA, customerId: c1.id, grossOrderCents: 2000, redeemedCents: 150, netPaidCents: 1850 })
    .returning();
  await db.insert(cashbackRedemptionItems).values({ tenantId: LOJA, redemptionId: uso.id, lotId: lote.id, deductedCents: 150 });
  await db.insert(tenantReviews).values({ tenantId: LOJA, consumerProfileId: COM_CONTA, rating: 5, comment: "Ótimo" });
  await db.insert(stripeInvoices).values({ id: FATURA, tenantId: LOJA, amount: 9900, status: "paid", createdAt: new Date().toISOString() });
  await db.insert(auditLogs).values([
    { tenantId: LOJA, action: "ACCEPT_TERMS", metadata: '{"termsVersion":"1"}' },
    { tenantId: LOJA, action: "ADD_POINTS", metadata: `{"clienteCpf":"${CPF_SO_DAQUI}"}`, ipAddress: "10.0.0.1" },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await limpar();
});

describe("Pedido de encerramento", () => {
  it("mostra o saldo que os clientes ainda têm, sem contar o vencido", async () => {
    const res = await chamar("GET", "/encerramento");
    expect(res.json().data).toMatchObject({
      scheduledFor: null,
      customers: 3,
      customersWithBalance: 1,
      points: 50,
      cashbackCents: 350,
      subscriptionPeriodEnd: null,
    });
  });

  it("marca para daqui a 7 dias e a loja continua funcionando", async () => {
    const res = await pedir({ confirmName: "  cantina   ENCERRANDA " });
    expect(res.statusCode).toBe(200);
    const falta = new Date(res.json().data.scheduledFor).getTime() - Date.now();
    expect(falta).toBeGreaterThan(6.9 * DIA);
    expect(falta).toBeLessThanOrEqual(7 * DIA);

    const me = await chamar("GET", "/auth/me");
    expect(me.json().data.closure_scheduled_at).toBeTruthy();
    expect(await encerramentoService.executarVencidos([LOJA])).toEqual({ closed: 0, failed: 0 });
    expect((await pedir()).statusCode).toBe(409);
  });

  it("recusa senha errada, nome errado e quem não é administrador", async () => {
    expect((await pedir({ currentPassword: "outra" })).statusCode).toBe(400);
    expect((await pedir({ confirmName: "Vizinha" })).statusCode).toBe(400);
    entrarComo(OPERADOR);
    expect((await pedir()).statusCode).toBe(403);
    expect((await chamar("GET", "/encerramento/copia/clientes")).statusCode).toBe(403);
    expect((await chamar("POST", "/encerramento/desistir")).statusCode).toBe(403);
    expect((await loja()).closureScheduledAt).toBeNull();
  });

  it("para as cobranças ao marcar; se a Stripe falhar, a marcação é desfeita", async () => {
    await db
      .update(tenants)
      .set({ stripeCustomerId: "cus_enc", stripeSubscriptionId: "sub_enc", subscriptionStatus: "active" }).where(eq(tenants.id, LOJA));
    vi.mocked(stripeService.cancelSubscription).mockRejectedValueOnce(new Error("fora do ar"));
    expect((await pedir()).statusCode).toBe(500);
    expect((await loja()).closureScheduledAt).toBeNull();
    vi.mocked(stripeService.stopFutureCharges).mockRejectedValueOnce(new Error("fora do ar"));
    expect((await pedir()).statusCode).toBe(500);
    expect((await loja()).closureScheduledAt).toBeNull();

    // A cobrança já precisa encontrar a loja marcada quando a Stripe é consultada.
    vi.mocked(stripeService.stopFutureCharges).mockImplementationOnce(async () => {
      expect((await loja()).closureScheduledAt).not.toBeNull();
    });
    expect((await pedir()).statusCode).toBe(200);
    expect(stripeService.stopFutureCharges).toHaveBeenLastCalledWith("cus_enc");
  });

  it("o serviço de cobrança confere a marcação de novo, mesmo se a rota já tiver deixado passar", async () => {
    await db.update(tenants).set({ stripeSubscriptionId: "sub_enc" }).where(eq(tenants.id, LOJA));
    await pedir();
    vi.spyOn(stripeService, "getStripe").mockReturnValue({} as never);
    await expect(stripeService.resumeSubscription(LOJA)).rejects.toThrow("encerramento desta conta está marcado");
    await expect(stripeService.changePlan(LOJA, "pro_mensal")).rejects.toThrow("encerramento desta conta está marcado");
  });

  it("impede contratar enquanto está marcado e libera depois de desistir", async () => {
    await pedir();
    for (const rota of ["checkout", "change-plan", "resume"]) {
      expect((await chamar("POST", `/billing/${rota}`, { priceId: "pro_mensal" })).statusCode).toBe(409);
    }
    expect((await chamar("POST", "/encerramento/desistir")).statusCode).toBe(200);
    expect((await loja()).closureScheduledAt).toBeNull();
    expect((await chamar("POST", "/encerramento/desistir")).statusCode).toBe(409);
    expect((await pedir()).statusCode).toBe(200);
  });
});

describe("Cópia dos dados", () => {
  it("abre no Excel com acentos, colunas separadas e sem fórmula vinda do cadastro", async () => {
    const res = await chamar("GET", "/encerramento/copia/clientes");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.body.startsWith("\uFEFFNome;CPF;")).toBe(true);
    expect(res.body).toContain(`"'=HYPERLINK(""x"";1)";529.183.647-09;sodaqui@example.com;(92) 98555-0147;`);
    expect(res.body).toContain(";50;3,50;");
    expect(res.body.trim().split("\r\n")).toHaveLength(4);
  });

  it("traz os outros históricos só desta loja", async () => {
    const [compras, resgates, cashback, avaliacoes] = await Promise.all(
      ["compras", "resgates", "cashback", "avaliacoes"].map(async (t) => (await chamar("GET", `/encerramento/copia/${t}`)).body)
    );
    expect(compras.trim().split("\r\n")).toHaveLength(3);
    expect(compras).toContain(";80,50;80;50;;Compra;");
    expect(resgates).toContain('"Café; grande";30');
    expect(cashback).toContain("Crédito");
    expect(cashback).toContain(";Uso;20,00;1,50;");
    expect(avaliacoes).toContain(";5;Ótimo");
    expect((await chamar("GET", "/encerramento/copia/senhas")).statusCode).toBe(400);
  });
});

describe("Exclusão no fim do prazo", () => {
  it("apaga tudo da loja, em qualquer tabela, e guarda só cobrança e provas", async () => {
    await pedir();
    await vencer();
    const antes = await linhasDaLoja(OUTRA);

    expect(await encerramentoService.executarVencidos([LOJA])).toEqual({ closed: 1, failed: 0 });

    expect(Object.keys(await linhasDaLoja(LOJA)).sort()).toEqual(["audit_logs", "stripe_invoices"]);
    const provas = await db.select().from(auditLogs).where(eq(auditLogs.tenantId, LOJA));
    expect(provas.map((p) => p.action).sort()).toEqual(["ACCEPT_TERMS", "CLOSE_TENANT", "REQUEST_TENANT_CLOSURE"]);
    expect(provas.every((p) => p.ipAddress === null)).toBe(true);
    expect(await linhasDaLoja(OUTRA)).toEqual(antes);

    expect(storageGateway.removeFolder).toHaveBeenCalledWith("tenant-logos", LOJA);
    expect(storageGateway.removeFolder).toHaveBeenCalledWith("tenant-rewards", LOJA);
    expect(stripeService.cancelAllSubscriptionsNow).toHaveBeenCalledWith(STRIPE_CLIENTE);
  });

  it("a linha da loja fica vazia, exceto o que está nesta lista", async () => {
    await pedir();
    await vencer();
    await encerramentoService.executarVencidos([LOJA]);

    const { rows } = await db.execute<Record<string, unknown>>(sql`SELECT * FROM tenants WHERE id = ${LOJA}`);
    const comValor = Object.entries(rows[0]).filter(([, v]) => v !== null).map(([c]) => c);
    // Coluna nova e obrigatória com dado da loja? Trate-a em esvaziarLoja antes de aceitá-la aqui.
    expect(comValor.sort()).toEqual(
      [
        "cancel_at_period_end", "cashback_enabled", "closed_at", "closure_scheduled_at", "created_at", "id", "is_active",
        "loyalty_enabled", "name", "points_conversion_real", "stripe_customer_id", "subscription_status",
        "trial_onboarding_shown", "updated_at",
      ].sort()
    );
    expect(rows[0]).toMatchObject({ name: "Estabelecimento encerrado", is_active: false });
  });

  it("mantém clientes e equipe que têm vida fora desta loja", async () => {
    await pedir();
    await vencer();
    await encerramentoService.executarVencidos([LOJA]);

    const perfis = await db.select({ id: consumerProfiles.id }).from(consumerProfiles).where(inArray(consumerProfiles.id, PERFIS));
    expect(perfis.map((p) => p.id).sort()).toEqual([TAMBEM_NA_OUTRA, COM_CONTA].sort());
    expect(apagados.sort()).toEqual([ADMIN, OPERADOR].sort());
    expect(preservados.sort()).toEqual([EM_DUAS_LOJAS, EQUIPE_E_CLIENTE].sort());
  });

  it("se um login falhar, nada se perde pela metade e a próxima execução termina", async () => {
    await pedir();
    await vencer();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const admin = supabaseAuthGateway.admin;
    const deleteUser = vi.spyOn(admin, "deleteUser").mockResolvedValue({ data: {}, error: { status: 500 } } as never);

    expect(await encerramentoService.executarVencidos([LOJA])).toEqual({ closed: 0, failed: 1 });
    expect((await linhasDaLoja(LOJA)).customers).toBe(3);
    // Já fechada: ninguém entra nem desiste no meio do caminho.
    expect(await loja()).toMatchObject({ isActive: false, closedAt: null });
    expect((await chamar("POST", "/encerramento/desistir")).statusCode).toBe(403);

    deleteUser.mockResolvedValue({ data: {}, error: { status: 404 } } as never);
    expect(await encerramentoService.executarVencidos([LOJA])).toEqual({ closed: 1, failed: 0 });
    expect(await encerramentoService.executarVencidos([LOJA])).toEqual({ closed: 0, failed: 0 });
  });

  it("duas execuções ao mesmo tempo encerram uma vez só", async () => {
    await pedir();
    await vencer();
    const r = await Promise.all([encerramentoService.executarVencidos([LOJA]), encerramentoService.executarVencidos([LOJA])]);
    expect(r.reduce((t, x) => t + x.closed, 0)).toBe(1);
    expect(r.reduce((t, x) => t + x.failed, 0)).toBe(0);
  });

  it("a tarefa agendada exige o segredo", async () => {
    const semSegredo = await app.inject({ method: "POST", url: "/webhooks/cron/close-tenants" });
    expect(semSegredo.statusCode).toBe(401);
    const spy = vi.spyOn(encerramentoService, "executarVencidos").mockResolvedValue({ closed: 0, failed: 1 });
    process.env.CRON_SECRET ??= env.CRON_SECRET || "segredo-de-teste";
    const headers = { authorization: `Bearer ${process.env.CRON_SECRET}` };
    expect((await app.inject({ method: "POST", url: "/webhooks/cron/close-tenants", headers })).statusCode).toBe(500);
    spy.mockResolvedValue({ closed: 1, failed: 0 });
    expect((await app.inject({ method: "POST", url: "/webhooks/cron/close-tenants", headers })).statusCode).toBe(200);
  });
});
