import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  auditLogs, consumerProfiles, customers, notificationOutbox, notifications, redemptions, rewards, tenants, tenantUsers, transactions,
} from "../../src/infra/database/schema.js";
import { cashbackService } from "../../src/modules/cashback/cashback.service.js";
import { chaveAvisoPontos, chaveAvisoPremio, chaveEmailNaFila } from "../../src/modules/notificacoes/notificacoes.service.js";
import { resgatesService } from "../../src/modules/resgates/resgates.service.js";
import { transacoesService } from "../../src/modules/transacoes/transacoes.service.js";

const LOJA = "d6d6d6d6-d6d6-4000-8000-000000000001";
const OUTRA = "d6d6d6d6-d6d6-4000-8000-000000000002";
const LOJAS = [LOJA, OUTRA];
const OPERADOR = "d6d6d6d6-d6d6-4000-8000-0000000000a1";
const NOVATO = "d6d6d6d6-d6d6-4000-8000-0000000000a2";
const INTRUSO = "d6d6d6d6-d6d6-4000-8000-0000000000a3";
const CPF = "51937482600";
let pedido = 0;
let premio: number;

async function limpar() {
  await db.delete(auditLogs).where(inArray(auditLogs.tenantId, LOJAS));
  await db.delete(redemptions).where(inArray(redemptions.tenantId, LOJAS));
  await db.delete(transactions).where(inArray(transactions.tenantId, LOJAS));
  await db.delete(rewards).where(inArray(rewards.tenantId, LOJAS));
  await db.delete(customers).where(inArray(customers.tenantId, LOJAS));
  await db.delete(consumerProfiles).where(eq(consumerProfiles.document, CPF));
  await db.delete(tenantUsers).where(inArray(tenantUsers.userId, [OPERADOR, NOVATO, INTRUSO]));
  await db.delete(tenants).where(inArray(tenants.id, LOJAS));
}

function chamar(method: "GET" | "POST", url: string, usuario = OPERADOR) {
  vi.spyOn(supabaseAuthGateway, "getUser").mockResolvedValue({ id: usuario, email: "x@example.com" } as never);
  return app.inject({
    method, url,
    remoteAddress: `10.9.4.${++pedido % 250}`,
    headers: { authorization: `Bearer token-desfazer-${String(pedido).padStart(6, "0")}` },
  });
}
const desfazer = (id: number, usuario?: string) => chamar("POST", `/transacoes/${id}/desfazer`, usuario);
const lancar = (valor: number) =>
  transacoesService.lancarPontos({ tenantId: LOJA, authUserId: OPERADOR, document: CPF, valor, nome: "Rita", lgpdConsentimento: true });
const saldo = async () => (await chamar("GET", `/clientes/${CPF}/saldo`)).json().data;
const existe = async (id: number) => (await db.select().from(transactions).where(eq(transactions.id, id))).length === 1;
const auditoria = () =>
  db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, LOJA), eq(auditLogs.action, "REVERSE_POINTS")));
const avisos = () => db.select().from(notifications).where(eq(notifications.tenantId, LOJA));

describe("Desfazer lançamento de pontos", () => {
  beforeAll(async () => { await app.ready(); });
  beforeEach(async () => {
    await limpar();
    await db.insert(tenants).values([
      { id: LOJA, name: "Loja", slug: "desfazer-a-ci" },
      { id: OUTRA, name: "Outra", slug: "desfazer-b-ci" },
    ]);
    await db.insert(tenantUsers).values([
      { tenantId: LOJA, userId: OPERADOR, name: "Operador", role: "operador" },
      { tenantId: LOJA, userId: NOVATO, name: "Novato", role: "novato" },
      { tenantId: OUTRA, userId: INTRUSO, name: "Intruso", role: "admin" },
    ]);
    const [r] = await db.insert(rewards).values({ tenantId: LOJA, name: "Café", pointsCost: 100 }).returning();
    premio = r.id;
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { await limpar(); await app.close(); });

  it("tira os pontos do saldo e do extrato e guarda o rastro na auditoria", async () => {
    await lancar(50);
    const { transacaoId } = await lancar(500);
    expect((await saldo()).cliente.pontosDisponiveis).toBe(550);

    const res = await desfazer(transacaoId);
    expect(res.statusCode).toBe(200);
    expect(res.json().data.pontosDesfeitos).toBe(500);

    const depois = await saldo();
    expect(depois.cliente.pontosDisponiveis).toBe(50);
    expect(depois.extrato).toHaveLength(1);
    expect(depois.extrato[0]).toMatchObject({ descricao: "Compra de R$ 50,00", podeDesfazer: true });

    const [log] = await auditoria();
    expect(log).toMatchObject({ operatorId: OPERADOR, entityId: String(transacaoId) });
    expect(JSON.parse(log.metadata as string)).toMatchObject({ clienteCpf: CPF, pontosDesfeitos: 500, valorCompra: 500 });
  });

  it("não desfaz duas vezes, nem com dois cliques ao mesmo tempo", async () => {
    const { transacaoId } = await lancar(80);
    const respostas = await Promise.all([desfazer(transacaoId), desfazer(transacaoId)]);
    expect(respostas.map((r) => r.statusCode).sort()).toEqual([200, 404]);
    expect(await auditoria()).toHaveLength(1);
  });

  it("recusa quando os pontos já viraram prêmio", async () => {
    const { transacaoId } = await lancar(150);
    await resgatesService.resgatarPremio({ tenantId: LOJA, document: CPF, rewardId: premio });
    expect((await desfazer(transacaoId)).statusCode).toBe(409);
    expect(await existe(transacaoId)).toBe(true);
    expect((await saldo()).extrato.find((e: any) => e.transacaoId === transacaoId).podeDesfazer).toBe(false);
  });

  it("resgate e desfazer ao mesmo tempo: só um vale", async () => {
    const { transacaoId } = await lancar(100);
    const [undo, resgate] = await Promise.allSettled([
      desfazer(transacaoId),
      resgatesService.resgatarPremio({ tenantId: LOJA, document: CPF, rewardId: premio }),
    ]);
    const desfez = undo.status === "fulfilled" && undo.value.statusCode === 200;
    expect(desfez).toBe(resgate.status === "rejected");
    expect((await saldo()).cliente.pontosDisponiveis).toBe(0);
  });

  it("recusa lançamento com mais de 24 horas e bônus", async () => {
    const { transacaoId } = await lancar(30);
    await db.update(transactions).set({ createdAt: new Date(Date.now() - 25 * 3600_000).toISOString() }).where(eq(transactions.id, transacaoId));
    expect((await desfazer(transacaoId)).statusCode).toBe(409);

    const { transacaoId: bonus } = await lancar(30);
    await db.update(transactions).set({ source: "bonus_email" }).where(eq(transactions.id, bonus));
    expect((await desfazer(bonus)).statusCode).toBe(400);
    expect(await existe(bonus)).toBe(true);
  });

  it("outra loja e o novato não conseguem desfazer", async () => {
    const { transacaoId } = await lancar(30);
    expect((await desfazer(transacaoId, INTRUSO)).statusCode).toBe(404);
    expect((await desfazer(transacaoId, NOVATO)).statusCode).toBe(403);
    expect(await existe(transacaoId)).toBe(true);
  });

  it("retira só os avisos que deixaram de ser verdade", async () => {
    await lancar(10);
    await vi.waitFor(async () => expect(await avisos()).toHaveLength(1));
    const { transacaoId } = await lancar(500);
    await vi.waitFor(async () => expect(await avisos()).toHaveLength(3)); // +10, +500 e prêmio liberado
    await desfazer(transacaoId);
    const restantes = await avisos();
    expect(restantes).toHaveLength(1);
    expect(restantes[0].metadata).toMatchObject({ points: 10 });
  });

  it("tira da fila o e-mail de quem desligou os avisos do painel", async () => {
    const [barato] = await db.insert(rewards).values({ tenantId: LOJA, name: "Bala", pointsCost: 10 }).returning();
    const { transacaoId } = await lancar(400);
    const { transacaoId: outro } = await lancar(20);
    const hoje = new Date().toISOString().slice(0, 10);
    const [perfil] = await db.select().from(consumerProfiles).where(eq(consumerProfiles.document, CPF));
    const email = (chave: string) => ({
      tenantId: LOJA, consumerProfileId: perfil.id, channel: "email", recipientAddress: "rita@example.com",
      payload: {}, nextAttemptAt: "2099-01-01T00:00:00Z", dedupeKey: chaveEmailNaFila(perfil.id, chave),
    });
    await db.insert(notificationOutbox).values([
      email(chaveAvisoPontos(transacaoId)), email(chaveAvisoPremio(LOJA, premio, hoje)),
      email(chaveAvisoPontos(outro)), email(chaveAvisoPremio(LOJA, barato.id, hoje)),
    ]);
    expect((await desfazer(transacaoId)).statusCode).toBe(200);
    const fila = await db.select().from(notificationOutbox).where(eq(notificationOutbox.tenantId, LOJA));
    expect(fila.map((e) => e.dedupeKey).sort()).toEqual(
      [chaveAvisoPontos(outro), chaveAvisoPremio(LOJA, barato.id, hoje)].map((c) => chaveEmailNaFila(perfil.id, c)).sort()
    );
  });

  it("só cobra o custo do prêmio que o caixa confirmou", async () => {
    await lancar(300);
    const trocar = (pointsCost: number) =>
      resgatesService.resgatarPremio({ tenantId: LOJA, document: CPF, rewardId: premio, pointsCost });
    await expect(trocar(50)).rejects.toMatchObject({ statusCode: 409 });
    expect((await saldo()).cliente.pontosDisponiveis).toBe(300);
    await trocar(100);
    expect((await saldo()).cliente.pontosDisponiveis).toBe(200);
  });

  it("venda com cashback e pontos: desfazer também retira o aviso", async () => {
    await db.update(tenants).set({ loyaltyEnabled: true, cashbackEnabled: true }).where(eq(tenants.id, LOJA));
    const venda = await cashbackService.processOrder({
      tenantId: LOJA, authUserId: OPERADOR, document: CPF, grossOrderCents: 5000, nome: "Rita", lgpdConsentimento: true,
    });
    const dePontos = async () => (await avisos()).filter((a) => a.type === "POINTS_EARNED");
    await vi.waitFor(async () => expect(await dePontos()).toHaveLength(1));
    expect((await desfazer(venda.transactionId!)).statusCode).toBe(200);
    expect(await dePontos()).toHaveLength(0);
  });
});
