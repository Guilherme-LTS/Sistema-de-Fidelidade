import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  auditLogs,
  cashbackLedger,
  cashbackLots,
  consumerProfiles,
  consumerSignupRequests,
  contactVerifications,
  customers,
  expirations,
  notificationOutbox,
  notifications,
  tenantReviews,
  tenants,
  tenantUsers,
  transactions,
} from "../../src/infra/database/schema.js";
import { captacaoService } from "../../src/modules/captacao/captacao.service.js";
import { cashbackService } from "../../src/modules/cashback/cashback.service.js";
import { clientesService } from "../../src/modules/clientes/clientes.service.js";
import { DOCUMENTO_EXCLUIDO } from "../../src/modules/clientes/exclusao-dados.service.js";
import { logAuditEvent } from "../../src/shared/audit.service.js";
import { transacoesService } from "../../src/modules/transacoes/transacoes.service.js";

const LOJA_A = "d5d5d5d5-d5d5-4000-8000-000000000001";
const LOJA_B = "d5d5d5d5-d5d5-4000-8000-000000000002";
const LOJAS = [LOJA_A, LOJA_B];
const ADMIN = "d5d5d5d5-d5d5-4000-8000-0000000000a1";
const OPERADOR = "d5d5d5d5-d5d5-4000-8000-0000000000a2";
const LOGIN = "d5d5d5d5-d5d5-4000-8000-0000000000c1";
const PERFIL = "d5d5d5d5-d5d5-4000-8000-000000000011";
const VIZINHO = "d5d5d5d5-d5d5-4000-8000-000000000012";
const CPF = "73821946555";
const CPF_VIZINHO = "60491728387";
const EMAIL = "zuleide.exclusao@example.com";
const FONE = "+5592987610234";
const PESSOAIS = [CPF, "Zuleide", EMAIL, FONE];

let clienteA: number;
let clienteB: number;
let vizinhoA: number;
let pedido = 0;

/** Um token por chamada, para o limite de tentativas não contar entre testes. */
const auth = () => ({ authorization: `Bearer token-exclusao-${String(++pedido).padStart(6, "0")}` });

async function limpar() {
  await db.delete(auditLogs).where(inArray(auditLogs.tenantId, LOJAS));
  await db.delete(cashbackLedger).where(inArray(cashbackLedger.tenantId, LOJAS));
  await db.delete(cashbackLots).where(inArray(cashbackLots.tenantId, LOJAS));
  await db.delete(tenantReviews).where(inArray(tenantReviews.tenantId, LOJAS));
  await db.delete(expirations).where(inArray(expirations.tenantId, LOJAS));
  await db.delete(transactions).where(inArray(transactions.tenantId, LOJAS));
  await db.delete(customers).where(inArray(customers.tenantId, LOJAS));
  await db.delete(consumerSignupRequests).where(eq(consumerSignupRequests.document, CPF));
  await db.delete(consumerProfiles).where(inArray(consumerProfiles.document, [CPF, CPF_VIZINHO]));
  await db.delete(tenantUsers).where(inArray(tenantUsers.userId, [ADMIN, OPERADOR, LOGIN]));
  await db.delete(tenants).where(inArray(tenants.id, LOJAS));
}

/** Procura os dados da pessoa em todas as colunas de texto do banco, não só nas que a rotina conhece. */
async function ondeAparece(valores: string[]) {
  const { rows } = await db.execute<{ t: string; c: string }>(sql`
    SELECT c.table_name AS t, c.column_name AS c
    FROM information_schema.columns c
    JOIN information_schema.tables tb USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE'
      AND c.data_type IN ('text', 'character varying', 'jsonb', 'json')
  `);
  const achados: string[] = [];
  for (const { t, c } of rows) {
    const filtro = sql.join(
      valores.map((v) => sql`${sql.identifier(c)}::text ILIKE ${`%${v}%`}`),
      sql` OR `
    );
    const { rows: linhas } = await db.execute(sql`SELECT 1 FROM ${sql.identifier(t)} WHERE ${filtro} LIMIT 1`);
    if (linhas.length) achados.push(`${t}.${c}`);
  }
  return achados;
}

function entrarComo(id: string, email = "x@example.com") {
  vi.spyOn(supabaseAuthGateway, "getUser").mockResolvedValue({ id, email } as never);
}

function excluirNaLoja(id: number, payload: object = { document: CPF, pedidoConfirmado: true }) {
  return app.inject({
    method: "POST",
    url: `/clientes/${id}/excluir`,
    remoteAddress: `10.9.2.${++pedido % 250}`,
    headers: auth(),
    payload,
  });
}

/** Um IP por pedido, porque o limite de senha conta por IP. */
function excluirConta(ip = `10.9.0.${++pedido % 250}`, headers: Record<string, string> = {}) {
  return app.inject({
    method: "POST",
    url: "/consumer/account/delete",
    remoteAddress: ip,
    headers: { ...auth(), ...headers },
    payload: { currentPassword: "senha-teste" },
  });
}

async function cliente(id: number) {
  const [row] = await db.select().from(customers).where(eq(customers.id, id));
  return row;
}

async function perfilExiste() {
  return (await db.select().from(consumerProfiles).where(eq(consumerProfiles.id, PERFIL))).length > 0;
}

async function somaPontos(tenantId: string) {
  const { rows } = await db.execute<{ total: number; saldo: number }>(sql`
    SELECT COALESCE(SUM(points_earned),0)::int total, COALESCE(SUM(remaining_points),0)::int saldo
    FROM transactions WHERE tenant_id = ${tenantId}`);
  return rows[0];
}

describe("Exclusão de dados (LGPD)", () => {
  beforeAll(async () => {
    await app.ready();
  });

  beforeEach(async () => {
    await limpar();
    await db.insert(tenants).values([
      { id: LOJA_A, name: "Loja A", slug: "exclusao-a-ci", cashbackEnabled: true },
      { id: LOJA_B, name: "Loja B", slug: "exclusao-b-ci", cashbackEnabled: true },
    ]);
    await db.insert(tenantUsers).values([
      { tenantId: LOJA_A, userId: ADMIN, name: "Admin", role: "admin" },
      { tenantId: LOJA_A, userId: OPERADOR, name: "Operador", role: "operador" },
    ]);
    await db.insert(consumerProfiles).values([
      { id: PERFIL, document: CPF, name: "Zuleide Souza", contactEmail: EMAIL, phone: FONE, authUserId: LOGIN, lgpdConsent: true },
      { id: VIZINHO, document: CPF_VIZINHO, name: "Vizinho Lima", lgpdConsent: true },
    ]);
    const links = await db
      .insert(customers)
      .values([
        { tenantId: LOJA_A, consumerProfileId: PERFIL },
        { tenantId: LOJA_B, consumerProfileId: PERFIL },
        { tenantId: LOJA_A, consumerProfileId: VIZINHO },
      ])
      .returning({ id: customers.id });
    [clienteA, clienteB, vizinhoA] = links.map((l) => l.id);

    for (const tenantId of LOJAS) {
      await transacoesService.lancarPontos({ tenantId, document: CPF, valor: 50 });
      await cashbackService.manualAdjust(tenantId, { document: CPF, deltaCents: 700, reason: "Brinde da Zuleide" } as never);
      await db.insert(tenantReviews).values({ tenantId, consumerProfileId: PERFIL, rating: 5, comment: "Aqui é a Zuleide" });
      const [aviso] = await db
        .insert(notifications)
        .values({ tenantId, consumerProfileId: PERFIL, type: "POINTS_EARNED", title: "Oi", body: "Zuleide, você ganhou" })
        .returning();
      await db.insert(notificationOutbox).values({
        tenantId, consumerProfileId: PERFIL, notificationId: aviso.id, channel: "email", recipientAddress: EMAIL, payload: {},
      });
      await db.insert(contactVerifications).values({
        tenantId, consumerProfileId: PERFIL, channel: "email", targetValue: EMAIL, codeHash: "x", expiresAt: new Date().toISOString(),
      });
    }
    await transacoesService.lancarPontos({ tenantId: LOJA_A, document: CPF_VIZINHO, valor: 30 });
    await db.insert(consumerSignupRequests).values({
      document: CPF, name: "Zuleide", email: EMAIL, emailCodeHash: "x", expiresAt: new Date().toISOString(),
    });
    // As notificações do lançamento rodam depois da resposta
    await new Promise((r) => setTimeout(r, 50));
  });

  afterEach(() => vi.restoreAllMocks());
  afterAll(limpar);

  describe("pela loja", () => {
    beforeEach(() => entrarComo(ADMIN));

    it("tira a pessoa da loja, zera o saldo e mantém os totais e o vizinho", async () => {
      const antes = await somaPontos(LOJA_A);
      const res = await excluirNaLoja(clienteA);
      expect(res.statusCode, res.body).toBe(200);

      const depois = await somaPontos(LOJA_A);
      expect(depois.total).toBe(antes.total);
      expect(depois.saldo).toBe(30); // só o do vizinho
      const [lote] = await db.select().from(cashbackLots).where(eq(cashbackLots.customerId, clienteA));
      expect(lote).toMatchObject({ remainingCents: 0, status: "expired" });

      const row = await cliente(clienteA);
      expect(row.deletedAt).not.toBeNull();
      expect(row.consumerProfileId).not.toBe(PERFIL);

      const lista = await clientesService.listarClientes(LOJA_A, { page: 1, limit: 10 });
      expect(lista.clientes.map((c) => c.id)).toEqual([vizinhoA]);

      const logs = JSON.stringify(await db.select().from(auditLogs).where(eq(auditLogs.tenantId, LOJA_A)));
      for (const dado of PESSOAIS) expect(logs).not.toContain(dado);
      expect(logs).toContain("Vizinho Lima");
      expect(logs).toContain("DELETE_CUSTOMER");
    });

    it("não toca na outra loja nem na conta pessoal", async () => {
      const del = vi.spyOn(supabaseAuthGateway.admin, "deleteUser");
      expect((await excluirNaLoja(clienteA)).statusCode).toBe(200);
      expect(del).not.toHaveBeenCalled();
      expect(await perfilExiste()).toBe(true);
      expect((await cliente(clienteB)).consumerProfileId).toBe(PERFIL);
      expect((await somaPontos(LOJA_B)).saldo).toBe(50);
      const logsB = JSON.stringify(await db.select().from(auditLogs).where(eq(auditLogs.tenantId, LOJA_B)));
      expect(logsB).toContain(CPF);
      expect(await db.select().from(notifications).where(eq(notifications.tenantId, LOJA_B))).not.toHaveLength(0);
    });

    it("sem conta própria e sem outra loja, a pessoa some do banco inteiro", async () => {
      await db.update(consumerProfiles).set({ authUserId: null }).where(eq(consumerProfiles.id, PERFIL));
      await db.update(tenantUsers).set({ tenantId: LOJA_B }).where(eq(tenantUsers.userId, OPERADOR));
      await db.update(tenantUsers).set({ role: "admin" }).where(eq(tenantUsers.userId, OPERADOR));
      expect((await excluirNaLoja(clienteA)).statusCode).toBe(200);
      expect(await perfilExiste()).toBe(true);
      entrarComo(OPERADOR);
      expect((await excluirNaLoja(clienteB)).statusCode).toBe(200);
      expect(await perfilExiste()).toBe(false);
      expect(await ondeAparece(PESSOAIS)).toEqual([]);
    });

    it("só o administrador da própria loja exclui, com o CPF certo e o pedido confirmado", async () => {
      expect((await excluirNaLoja(clienteB)).statusCode).toBe(404);
      expect((await excluirNaLoja(clienteA, { document: CPF_VIZINHO, pedidoConfirmado: true })).statusCode).toBe(400);
      expect((await excluirNaLoja(clienteA, { document: CPF })).statusCode).toBe(400);
      entrarComo(OPERADOR);
      expect((await excluirNaLoja(clienteA)).statusCode).toBe(403);
      expect((await cliente(clienteA)).deletedAt).toBeNull();
    });

    it("loja com assinatura vencida ainda atende o pedido", async () => {
      await db.update(tenants).set({ subscriptionStatus: "canceled" } as never).where(eq(tenants.id, LOJA_A));
      expect((await excluirNaLoja(clienteA)).statusCode).toBe(200);
    });

    it("repetir o pedido não encontra mais ninguém e o crédito não pode ser estornado", async () => {
      await excluirNaLoja(clienteA);
      expect((await excluirNaLoja(clienteA)).statusCode).toBe(404);
      const [lote] = await db.select().from(cashbackLots).where(eq(cashbackLots.customerId, clienteA));
      await expect(cashbackService.reverseCreditLot(LOJA_A, lote.id, "motivo qualquer")).rejects.toThrowError();
      const extrato = await cashbackService.listLedger(LOJA_A, { page: 1, limit: 10 } as never);
      expect(extrato.items.every((i) => !i.canReverseLot && i.customerDocument === "")).toBe(true);
      expect(extrato.items[0].balanceAfterCents).toBe(0);
    });

    it("a avaliação continua na média, sem comentário nem CPF", async () => {
      await excluirNaLoja(clienteA);
      const [review] = await db.select().from(tenantReviews).where(eq(tenantReviews.tenantId, LOJA_A));
      expect(review).toMatchObject({ rating: 5, comment: null });
      const lista = await captacaoService.listReviews(LOJA_A, 1, 10);
      expect(lista.reviews[0]).toMatchObject({ customerFirstName: "Cliente", maskedCpf: "cadastro excluído" });
    });

    it.each([
      ["pontos", () => transacoesService.lancarPontos({ tenantId: LOJA_A, document: CPF, valor: 10 })],
      ["cashback", () => cashbackService.manualAdjust(LOJA_A, { document: CPF, deltaCents: 100, reason: "Brinde" } as never)],
    ])("%s lançados no instante da exclusão não criam saldo", async (_nome, lancar) => {
      let lancamento!: Promise<unknown>;
      await db.transaction(async (tx) => {
        await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, clienteA)).for("update");
        // O lançamento encontra o cliente ainda ativo e fica esperando a trava
        lancamento = lancar().then(() => "gravou", (e: Error) => e.message);
        await new Promise((r) => setTimeout(r, 200));
        await tx.update(customers).set({ deletedAt: new Date().toISOString() }).where(eq(customers.id, clienteA));
      });
      expect(await lancamento).toMatch(/dados excluídos/);
      expect((await somaPontos(LOJA_A)).total).toBe(80);
    });

    it("registro de auditoria que chega depois da exclusão não traz os dados de volta", async () => {
      await excluirNaLoja(clienteA);
      await logAuditEvent({
        tenantId: LOJA_A, action: "REDEEM_REWARD", entityType: "REDEMPTION", entityId: "1",
        metadata: { clienteId: clienteA, clienteNome: "Zuleide Souza", clienteCpf: CPF, pontosGastos: 5 },
      });
      const logs = await db.select().from(auditLogs).where(eq(auditLogs.tenantId, LOJA_A));
      const registro = logs.find((l) => l.action === "REDEEM_REWARD");
      expect(JSON.parse(registro!.metadata!)).toEqual({ clienteId: clienteA, pontosGastos: 5 });
    });

    it("o mesmo CPF pode se cadastrar de novo, do zero e com novo aceite", async () => {
      await excluirNaLoja(clienteA);
      await expect(transacoesService.lancarPontos({ tenantId: LOJA_A, document: CPF, valor: 10 })).rejects.toThrowError(/LGPD/);
      await transacoesService.lancarPontos({ tenantId: LOJA_A, document: CPF, valor: 10, lgpdConsentimento: true });
      const saldo = await clientesService.consultarSaldo(LOJA_A, CPF);
      expect(saldo.cliente.id).not.toBe(clienteA);
      expect(saldo.cliente.pontosDisponiveis + saldo.cliente.pontosPendentes).toBe(10);
      expect(saldo.extrato).toHaveLength(1);
    });
  });

  describe("pela própria pessoa", () => {
    beforeEach(() => {
      entrarComo(LOGIN, EMAIL);
      vi.spyOn(supabaseAuthGateway, "verifyPassword").mockResolvedValue(true);
    });

    it("apaga tudo em todas as lojas, o login, e não deixa rastro em nenhuma coluna", async () => {
      expect((await ondeAparece(PESSOAIS)).length).toBeGreaterThan(8);
      const del = vi.spyOn(supabaseAuthGateway.admin, "deleteUser").mockResolvedValue({ data: {}, error: null } as never);
      const res = await excluirConta();
      expect(res.statusCode, res.body).toBe(200);
      expect(del).toHaveBeenCalledWith(LOGIN);
      expect(await ondeAparece(PESSOAIS)).toEqual([]);
      expect((await somaPontos(LOJA_A)).total).toBe(80);
      expect((await somaPontos(LOJA_B))).toEqual({ total: 50, saldo: 0 });
      const [a, b] = [await cliente(clienteA), await cliente(clienteB)];
      expect(a.consumerProfileId).toBe(b.consumerProfileId);
    });

    it("senha errada não apaga nada", async () => {
      vi.spyOn(supabaseAuthGateway, "verifyPassword").mockResolvedValue(false);
      expect((await excluirConta()).statusCode).toBe(400);
      expect(await perfilExiste()).toBe(true);
    });

    it("o limite de tentativas de senha não é contornado trocando cabeçalhos", async () => {
      vi.spyOn(supabaseAuthGateway, "verifyPassword").mockResolvedValue(false);
      const status: number[] = [];
      for (let i = 0; i < 6; i++) {
        status.push((await excluirConta("10.8.0.1", { "x-tenant-id": `loja-${i}` })).statusCode);
      }
      expect(status).toEqual([400, 400, 400, 400, 400, 429]);
    });

    it("se o login já foi apagado mas a resposta se perdeu, a exclusão é concluída", async () => {
      vi.spyOn(supabaseAuthGateway.admin, "deleteUser").mockResolvedValue({ data: {}, error: { status: 504 } } as never);
      vi.spyOn(supabaseAuthGateway.admin, "getUserById").mockResolvedValue({ data: {}, error: { status: 404 } } as never);
      expect((await excluirConta()).statusCode).toBe(200);
      expect(await ondeAparece(PESSOAIS)).toEqual([]);
    });

    it("se o login não puder ser apagado, nada é apagado", async () => {
      vi.spyOn(supabaseAuthGateway.admin, "getUserById").mockResolvedValue({ data: {}, error: null } as never);
      vi.spyOn(supabaseAuthGateway.admin, "deleteUser").mockResolvedValue({ data: {}, error: { status: 500 } } as never);
      expect((await excluirConta()).statusCode).toBe(502);
      expect(await perfilExiste()).toBe(true);
      expect((await cliente(clienteA)).deletedAt).toBeNull();
      expect((await somaPontos(LOJA_B)).saldo).toBe(50);
    });

    it("quem também trabalha em uma loja mantém o acesso ao painel", async () => {
      await db.insert(tenantUsers).values({ tenantId: LOJA_B, userId: LOGIN, name: "M.", role: "operador" });
      const del = vi.spyOn(supabaseAuthGateway.admin, "deleteUser");
      const upd = vi.spyOn(supabaseAuthGateway.admin, "updateUserById").mockResolvedValue({ data: {}, error: null } as never);
      expect((await excluirConta()).statusCode).toBe(200);
      expect(del).not.toHaveBeenCalled();
      expect(upd).toHaveBeenCalledWith(LOGIN, { user_metadata: { document: null, isConsumer: null } });
      expect(await perfilExiste()).toBe(false);
    });
  });

  it("toda coluna com cara de dado pessoal de cliente é conhecida pela exclusão", async () => {
    // Falhou aqui? Uma coluna nova guarda dado de cliente: trate em exclusao-dados.service.ts e inclua na lista.
    const { rows } = await db.execute<{ col: string }>(sql`
      SELECT c.table_name || '.' || c.column_name AS col
      FROM information_schema.columns c
      JOIN information_schema.tables tb USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE'
        AND c.data_type NOT IN ('boolean', 'integer')
        AND c.column_name ~ '(document|cpf|email|phone|recipient|target_value|consumer_profile_id|customer_name)'
        AND c.table_name NOT IN ('tenants', 'tenant_users', 'tenant_staff', 'invitations')
      ORDER BY 1`);
    expect(rows.map((r) => r.col)).toEqual([
      "consumer_notification_preferences.consumer_profile_id",
      "consumer_profiles.contact_email",
      "consumer_profiles.document",
      "consumer_profiles.email_verified_at",
      "consumer_profiles.phone",
      "consumer_profiles.phone_verified_at",
      "consumer_signup_requests.document",
      "consumer_signup_requests.email",
      "consumer_signup_requests.email_code_hash",
      "consumer_signup_requests.email_verified_at",
      "contact_verifications.consumer_profile_id",
      "contact_verifications.target_value",
      "customer_bonus_claims.consumer_profile_id",
      "customers.consumer_profile_id",
      "customers.whatsapp_phone",
      "notification_outbox.consumer_profile_id",
      "notification_outbox.recipient_address",
      "notifications.consumer_profile_id",
      "tenant_reviews.consumer_profile_id",
    ]);
  });

  it("o cadastro neutro nunca é encontrado por CPF", async () => {
    await expect(clientesService.consultarSaldo(LOJA_A, DOCUMENTO_EXCLUIDO)).rejects.toThrowError(/CPF/);
  });
});
