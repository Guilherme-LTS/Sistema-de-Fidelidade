import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  auditLogs, consumerProfiles, customers, tenants, tenantUsers, transactions,
} from "../../src/infra/database/schema.js";
import { captacaoService } from "../../src/modules/captacao/captacao.service.js";
import { exclusaoDadosService } from "../../src/modules/clientes/exclusao-dados.service.js";
import { notificacoesService } from "../../src/modules/notificacoes/notificacoes.service.js";

const LOJA = "d7d7d7d7-d7d7-4000-8000-000000000001";
const OUTRA = "d7d7d7d7-d7d7-4000-8000-000000000002";
const LOJAS = [LOJA, OUTRA];
const OPERADOR = "d7d7d7d7-d7d7-4000-8000-0000000000a1";
const NOVATO = "d7d7d7d7-d7d7-4000-8000-0000000000a2";
const VIZINHO = "d7d7d7d7-d7d7-4000-8000-0000000000a3";
const CONTA = "d7d7d7d7-d7d7-4000-8000-0000000000c1";
const EQUIPE = [OPERADOR, NOVATO, VIZINHO];
const CPF = "84261957337";
const FONE = "+5592988776655";
let pedido = 0;

async function limpar() {
  await db.delete(auditLogs).where(inArray(auditLogs.tenantId, LOJAS));
  await db.delete(transactions).where(inArray(transactions.tenantId, LOJAS));
  await db.delete(customers).where(inArray(customers.tenantId, LOJAS));
  await db.delete(consumerProfiles).where(eq(consumerProfiles.document, CPF));
  await db.delete(tenantUsers).where(inArray(tenantUsers.userId, EQUIPE));
  await db.delete(tenants).where(inArray(tenants.id, LOJAS));
}

function chamar(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, usuario = OPERADOR) {
  vi.spyOn(supabaseAuthGateway, "getUser").mockResolvedValue({ id: usuario, email: "x@example.com" } as never);
  return app.inject({
    method, url, payload,
    remoteAddress: `10.9.5.${++pedido % 250}`,
    headers: { authorization: `Bearer token-whatsapp-${String(pedido).padStart(6, "0")}` },
  });
}
const lancar = async (usuario = OPERADOR) => {
  const res = await chamar("POST", "/transacoes", { document: CPF, valor: 50, nome: "Rita", lgpdConsentimento: true }, usuario);
  expect(res.statusCode).toBe(201);
  return res.json().data;
};
const autorizar = (id: number, extra: object = {}, usuario?: string) =>
  chamar("PUT", `/clientes/${id}/whatsapp`, { telefone: "(92) 98877-6655", autorizado: true, ...extra }, usuario);
const vinculo = async (id: number) => (await db.select().from(customers).where(eq(customers.id, id)))[0];
const captar = (tenantSlug: string, phone: string) =>
  captacaoService.capturePhone({ tenantSlug, cpf: CPF, phone, whatsappOptIn: true, lgpdConsent: true });

describe("WhatsApp autorizado pelo cliente em cada loja", () => {
  beforeAll(async () => { await app.ready(); });
  beforeEach(async () => {
    await limpar();
    await db.insert(tenants).values([
      { id: LOJA, name: "Loja", slug: "whatsapp-a-ci" },
      { id: OUTRA, name: "Outra", slug: "whatsapp-b-ci", loyaltyGracePeriodDays: 3 },
    ]);
    await db.insert(tenantUsers).values([
      { tenantId: LOJA, userId: OPERADOR, name: "Operador", role: "operador" },
      { tenantId: LOJA, userId: NOVATO, name: "Novato", role: "novato" },
      { tenantId: OUTRA, userId: VIZINHO, name: "Vizinho", role: "admin" },
    ]);
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { await limpar(); await app.close(); });

  it("o caixa cadastra com autorização, o lançamento seguinte devolve o número e a auditoria guarda a prova", async () => {
    const primeiro = await lancar();
    expect(primeiro).toMatchObject({ whatsapp: { telefone: null, temConta: false }, liberadoEm: null });

    const res = await autorizar(primeiro.cliente.id);
    expect(res.statusCode).toBe(200);
    expect(res.json().data.telefone).toBe(FONE);
    expect((await vinculo(primeiro.cliente.id)).whatsappOptInAt).not.toBeNull();
    expect((await lancar()).whatsapp.telefone).toBe(FONE);

    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "AUTHORIZE_WHATSAPP"));
    expect(log).toMatchObject({ tenantId: LOJA, operatorId: OPERADOR, entityId: String(primeiro.cliente.id) });
    expect(log.metadata).not.toContain("98877");
  });

  it("a consulta por CPF no caixa não mostra o número", async () => {
    const { cliente } = await lancar();
    await autorizar(cliente.id);
    for (const url of [`/clientes/${CPF}/saldo`, `/clientes/documento/${CPF}`, "/clientes"]) {
      expect((await chamar("GET", url)).body).not.toContain("988776655");
    }
  });

  it("sem autorização marcada ou com número inválido, nada é gravado", async () => {
    const { cliente } = await lancar();
    expect((await autorizar(cliente.id, { autorizado: false })).statusCode).toBe(400);
    expect((await autorizar(cliente.id, { telefone: "92 18877-6655" })).statusCode).toBe(400);
    expect((await vinculo(cliente.id)).whatsappPhone).toBeNull();
  });

  it("outra loja e o perfil Novato não alteram nem apagam", async () => {
    const { cliente } = await lancar();
    await autorizar(cliente.id);
    const remover = (usuario: string) => chamar("DELETE", `/clientes/${cliente.id}/whatsapp`, undefined, usuario);
    expect((await autorizar(cliente.id, {}, VIZINHO)).statusCode).toBe(404);
    expect((await remover(VIZINHO)).statusCode).toBe(404);
    expect((await autorizar(cliente.id, {}, NOVATO)).statusCode).toBe(403);
    expect((await remover(NOVATO)).statusCode).toBe(403);
    expect((await vinculo(cliente.id)).whatsappPhone).toBe(FONE);
  });

  it("o aceite dado na página de uma loja não vale para outra", async () => {
    await lancar();
    await lancar(VIZINHO);
    await captar("whatsapp-a-ci", "92988776655");
    expect((await lancar()).whatsapp.telefone).toBe(FONE);

    const naOutra = await lancar(VIZINHO);
    expect(naOutra.whatsapp.telefone).toBeNull();
    expect(new Date(naOutra.liberadoEm).getTime()).toBeGreaterThan(Date.now());
    expect((await notificacoesService.getSegmentStats(LOJA)).reach.withPhoneWhatsapp).toBe(1);
    expect((await notificacoesService.getSegmentStats(OUTRA)).reach.withPhoneWhatsapp).toBe(0);
  });

  it("quem só sabe o CPF não troca, pela página pública, o número cadastrado no caixa", async () => {
    const { cliente } = await lancar();
    await autorizar(cliente.id);
    await captar("whatsapp-a-ci", "11977665544");
    expect((await vinculo(cliente.id)).whatsappPhone).toBe(FONE);
  });

  it("o cliente desiste no caixa e o número some", async () => {
    const { cliente } = await lancar();
    await autorizar(cliente.id);
    expect((await chamar("DELETE", `/clientes/${cliente.id}/whatsapp`)).statusCode).toBe(200);
    expect(await vinculo(cliente.id)).toMatchObject({ whatsappPhone: null, whatsappOptInAt: null });
    expect((await lancar()).whatsapp.telefone).toBeNull();
  });

  it("com conta própria, vale a escolha do perfil e o caixa não altera", async () => {
    const { cliente } = await lancar();
    await autorizar(cliente.id);
    const perfil = (dados: Partial<typeof consumerProfiles.$inferInsert>) =>
      db.update(consumerProfiles).set(dados).where(eq(consumerProfiles.document, CPF));

    await perfil({ authUserId: CONTA, phone: "+5511966554433", whatsappOptIn: false });
    expect((await lancar()).whatsapp).toEqual({ telefone: null, temConta: true });
    expect((await autorizar(cliente.id)).statusCode).toBe(409);

    await perfil({ whatsappOptIn: true });
    expect((await lancar()).whatsapp).toEqual({ telefone: "+5511966554433", temConta: true });
  });

  it("criar conta depois não espalha para outras lojas o aceite dado na página de uma", async () => {
    await lancar();
    await captar("whatsapp-a-ci", "92988776655");
    await db.update(consumerProfiles).set({ authUserId: CONTA }).where(eq(consumerProfiles.document, CPF));
    expect((await lancar(VIZINHO)).whatsapp).toEqual({ telefone: null, temConta: true });
    expect((await lancar()).whatsapp).toEqual({ telefone: null, temConta: true });
  });

  it("captação que esperava o caixa não troca o número que ele acabou de gravar", async () => {
    const { cliente } = await lancar();
    let espera: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.select().from(customers).where(eq(customers.id, cliente.id)).for("update");
      espera = captar("whatsapp-a-ci", "11977665544");
      // Tempo para a captação ler o cliente ainda sem número e parar na trava.
      await new Promise((r) => setTimeout(r, 400));
      await tx.update(customers).set({ whatsappPhone: FONE }).where(eq(customers.id, cliente.id));
    });
    await espera;
    expect((await vinculo(cliente.id)).whatsappPhone).toBe(FONE);
  });

  it("a exclusão de dados apaga o número da loja", async () => {
    const { cliente } = await lancar();
    await autorizar(cliente.id);
    await exclusaoDadosService.excluirDaLoja({ tenantId: LOJA, customerId: cliente.id, document: CPF, operatorId: null });
    expect(await vinculo(cliente.id)).toMatchObject({ whatsappPhone: null, whatsappOptInAt: null });
  });
});
