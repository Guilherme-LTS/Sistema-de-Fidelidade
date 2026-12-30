import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import {
  auditLogs,
  cashbackLedger,
  cashbackLots,
  consumerProfiles,
  contactVerifications,
  customers,
  tenantReviews,
  tenants,
  transactions,
} from "../../src/infra/database/schema.js";
import { EmailService } from "../../src/infra/email/email.service.js";
import { captacaoService } from "../../src/modules/captacao/captacao.service.js";
import { cashbackService } from "../../src/modules/cashback/cashback.service.js";
import { clientesService } from "../../src/modules/clientes/clientes.service.js";
import { transacoesService } from "../../src/modules/transacoes/transacoes.service.js";

const HOME_TENANT = "66666666-6666-4000-8000-000000000001";
const OTHER_TENANT = "66666666-6666-4000-8000-000000000002";
const PROFILE_ID = "66666666-6666-4000-8000-000000000011";
const CPF = "52998224725";
const NAME = "Marina Segredo Souza";
const TENANTS = [HOME_TENANT, OTHER_TENANT];

async function isLinkedToOther() {
  const rows = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.tenantId, OTHER_TENANT), eq(customers.consumerProfileId, PROFILE_ID)));
  return rows.length > 0;
}

async function getProfile() {
  const [profile] = await db.select().from(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID));
  return profile;
}

describe("Privacidade por CPF e consentimento no primeiro vínculo", () => {
  const cleanup = async () => {
    await db.delete(auditLogs).where(inArray(auditLogs.tenantId, TENANTS));
    await db.delete(cashbackLedger).where(inArray(cashbackLedger.tenantId, TENANTS));
    await db.delete(cashbackLots).where(inArray(cashbackLots.tenantId, TENANTS));
    await db.delete(contactVerifications).where(inArray(contactVerifications.tenantId, TENANTS));
    await db.delete(tenantReviews).where(inArray(tenantReviews.tenantId, TENANTS));
    await db.delete(transactions).where(inArray(transactions.tenantId, TENANTS));
    await db.delete(customers).where(inArray(customers.tenantId, TENANTS));
    await db.delete(tenants).where(inArray(tenants.id, TENANTS));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.document, CPF));
  };

  beforeAll(async () => {
    await app.ready();
  });

  beforeEach(async () => {
    await cleanup();
    await db.insert(tenants).values([
      { id: HOME_TENANT, name: "Loja da Marina", slug: "loja-marina-ci", cashbackEnabled: true },
      { id: OTHER_TENANT, name: "Loja Curiosa", slug: "loja-curiosa-ci", cashbackEnabled: true },
    ]);
    await db.insert(consumerProfiles).values({
      id: PROFILE_ID,
      document: CPF,
      name: NAME,
      contactEmail: "marina@example.com",
      emailVerifiedAt: new Date().toISOString(),
      lgpdConsent: true,
    });
    await db.insert(customers).values({ tenantId: HOME_TENANT, consumerProfileId: PROFILE_ID });
  });

  afterAll(cleanup);

  describe("consulta pública por CPF", () => {
    const consultar = (loja: string, cpf: string) =>
      app.inject({ method: "GET", url: `/public/tenants/${loja}/quick-check/${cpf}`, remoteAddress: "10.9.1.1" });

    it("cliente sem saldo, cliente de outra loja e CPF nunca visto recebem a mesma resposta", async () => {
      const cliente = await consultar("loja-marina-ci", CPF);
      const nuncaVisto = await consultar("loja-marina-ci", "98765432100");
      expect(cliente.statusCode).toBe(200);
      expect(nuncaVisto.statusCode).toBe(200);
      expect(nuncaVisto.body).toBe(cliente.body);
      expect(cliente.body).not.toContain(NAME);
      expect(Object.keys(cliente.json().data).sort()).toEqual(["bonusOffers", "cashback", "points", "rewards", "tenant"]);

      expect((await consultar("loja-curiosa-ci", CPF)).body).toBe((await consultar("loja-curiosa-ci", "98765432100")).body);
    });

    it("mostra o saldo da própria loja, e só dela", async () => {
      await transacoesService.lancarPontos({ tenantId: HOME_TENANT, document: CPF, valor: 50 });
      expect((await consultar("loja-marina-ci", CPF)).json().data.points).toBe(50);
      expect((await consultar("loja-curiosa-ci", CPF)).json().data.points).toBe(0);
    });

    it("limita a quantidade de consultas seguidas", async () => {
      const respostas = [];
      for (let i = 0; i < 31; i++) {
        respostas.push(
          await app.inject({
            method: "GET",
            url: `/public/tenants/loja-marina-ci/quick-check/${CPF}`,
            remoteAddress: "10.9.1.2",
            headers: { "x-tenant-id": `loja-${i}` },
          })
        );
      }
      expect(respostas[29].statusCode).toBe(200);
      expect(respostas[30].statusCode).toBe(429);
      expect(respostas[30].body).toContain("Tente novamente em 10 min.");
    });
  });

  describe("loja sem vínculo com o cliente", () => {
    it("status por CPF não devolve nome nem dados do perfil", async () => {
      const status = await clientesService.obterStatusClientePorCpf(OTHER_TENANT, CPF);
      expect(status).toEqual({
        id: null,
        document: CPF,
        nome: null,
        existsGlobally: true,
        isGlobalOnly: true,
      });
    });

    it("carteira de cashback não devolve nome nem e-mail", async () => {
      const wallet = await cashbackService.getCustomerWallet(OTHER_TENANT, CPF);
      expect(wallet.status).toBe("global_only");
      expect(wallet.customer?.nome).toBeNull();
      expect(wallet.hasVerifiedEmail).toBe(false);
      expect(wallet.maskedEmail).toBeNull();
    });

    it("não envia PIN nem revela e-mail de quem não é cliente", async () => {
      await expect(cashbackService.requestRedemptionPin(OTHER_TENANT, CPF)).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it("lançar pontos exige consentimento no primeiro vínculo", async () => {
      const input = { tenantId: OTHER_TENANT, document: CPF, valor: 50 };
      await expect(transacoesService.lancarPontos(input)).rejects.toThrowError(/LGPD/);
      expect(await isLinkedToOther()).toBe(false);

      const res = await transacoesService.lancarPontos({ ...input, lgpdConsentimento: true });
      expect(res.pontosGanhos).toBe(50);
      // Depois do vínculo, a loja não precisa pedir de novo
      await expect(transacoesService.lancarPontos(input)).resolves.toMatchObject({ pontosGanhos: 50 });
    });

    it("cashback exige consentimento no primeiro vínculo", async () => {
      const input = { tenantId: OTHER_TENANT, document: CPF, grossOrderCents: 10000 };
      await expect(cashbackService.processOrder(input)).rejects.toThrowError(/LGPD/);
      expect(await isLinkedToOther()).toBe(false);

      const res = await cashbackService.processOrder({ ...input, lgpdConsentimento: true });
      expect(res.cashbackEarnedCents).toBeGreaterThan(0);
      await expect(cashbackService.processOrder(input)).resolves.toBeDefined();
    });
  });

  it("edição e cadastro em outra loja preservam o consentimento original, e cada loja registra o seu", async () => {
    const original = "2026-01-10T12:00:00.000Z";
    await db.update(consumerProfiles).set({ consentDate: original }).where(eq(consumerProfiles.id, PROFILE_ID));

    await clientesService.cadastrarCliente(HOME_TENANT, "SISTEMA", { nome: "Marina Souza", document: CPF, lgpdConsentimento: true });
    const editado = await getProfile();
    expect(editado.name).toBe("Marina Souza");
    expect(new Date(editado.consentDate!).toISOString()).toBe(original);

    await clientesService.cadastrarCliente(OTHER_TENANT, "SISTEMA", { nome: "Marina Souza", document: CPF, lgpdConsentimento: true });
    expect(new Date((await getProfile()).consentDate!).toISOString()).toBe(original);

    const logs = await db.select().from(auditLogs).where(inArray(auditLogs.tenantId, TENANTS));
    const aceite = (tenantId: string) =>
      logs.filter((l) => l.tenantId === tenantId).map((l) => JSON.parse(l.metadata!).consentimentoLgpd);
    expect(aceite(HOME_TENANT)).toEqual([false]);
    expect(aceite(OTHER_TENANT)).toEqual([true]);
  });

  it("loja com vínculo continua vendo o nome do cliente", async () => {
    const status = await clientesService.obterStatusClientePorCpf(HOME_TENANT, CPF);
    expect(status).toMatchObject({ nome: NAME, isGlobalOnly: false });
    const wallet = await cashbackService.getCustomerWallet(HOME_TENANT, CPF);
    expect(wallet).toMatchObject({ status: "local", hasVerifiedEmail: true, customer: { nome: NAME } });
  });

  describe("captação responde igual para CPF com e sem conta", () => {
    const NEW_CPF = "38417092650";
    const body = { tenantSlug: "loja-marina-ci", lgpdConsent: true };
    const post = (path: string, payload: Record<string, unknown>) =>
      app.inject({ method: "POST", url: `/public/captacao/${path}`, payload });
    const removeNewCpf = async () => {
      const [row] = await db
        .select({ id: consumerProfiles.id })
        .from(consumerProfiles)
        .where(eq(consumerProfiles.document, NEW_CPF));
      if (!row) return;
      await db.delete(contactVerifications).where(eq(contactVerifications.consumerProfileId, row.id));
      await db.delete(tenantReviews).where(eq(tenantReviews.consumerProfileId, row.id));
      await db.delete(customers).where(eq(customers.consumerProfileId, row.id));
      await db.delete(consumerProfiles).where(eq(consumerProfiles.id, row.id));
    };

    beforeEach(async () => {
      await removeNewCpf();
      await db
        .update(consumerProfiles)
        .set({ authUserId: "66666666-6666-4000-8000-000000000099" })
        .where(eq(consumerProfiles.id, PROFILE_ID));
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      await removeNewCpf();
    });

    it("pedido, espera e código errado por e-mail", async () => {
      const send = vi.spyOn(EmailService.getInstance(), "sendOtpEmail").mockResolvedValue(true);
      const run = async (cpf: string) => {
        const payload = { ...body, cpf, email: "curioso@example.com" };
        const replies = [
          await post("email/request-otp", payload),
          await post("email/request-otp", payload),
          await post("email/verify-otp", { ...payload, code: "000000" }),
        ];
        return replies.map((r) => [r.statusCode, r.json()]);
      };
      const withoutAccount = await run(NEW_CPF);
      expect(send).toHaveBeenCalledTimes(1);
      expect(withoutAccount.map(([status]) => status)).toEqual([200, 429, 400]);
      expect(await run(CPF)).toEqual(withoutAccount);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it("telefone", async () => {
      const payload = { ...body, phone: "11988887777", whatsappOptIn: true };
      const withoutAccount = await post("phone", { ...payload, cpf: NEW_CPF });
      const withAccount = await post("phone", { ...payload, cpf: CPF });
      expect(withoutAccount.statusCode).toBe(200);
      expect(withAccount.statusCode).toBe(200);
      expect(withAccount.json()).toEqual(withoutAccount.json());
      expect((await getProfile()).phone).toBeNull();
    });

    it("avaliação com telefone", async () => {
      const payload = { ...body, rating: 5, phone: "11988887777", whatsappOptIn: true };
      const replies = [];
      for (const cpf of [NEW_CPF, CPF]) {
        const res = await post("avaliacao", { ...payload, cpf });
        expect(res.statusCode).toBe(201);
        replies.push({ ...res.json().data, reviewId: null });
      }
      expect(replies[1]).toEqual(replies[0]);
    });

    it.each([
      ["email/request-otp", { email: "curioso@example.com" }],
      ["phone", { phone: "11988887777", whatsappOptIn: true }],
      ["avaliacao", { rating: 5 }],
    ])("%s exige o consentimento sem revelar se o CPF existe", async (path, extra) => {
      const replies = [];
      for (const cpf of [NEW_CPF, CPF]) {
        const res = await post(path, { tenantSlug: body.tenantSlug, cpf, ...extra });
        expect(res.statusCode).toBe(400);
        replies.push(res.json());
      }
      expect(replies[1]).toEqual(replies[0]);
    });
  });

  describe("opt-in de SMS", () => {
    const phoneInput = {
      tenantSlug: "loja-marina-ci",
      cpf: CPF,
      phone: "(11) 98888-7777",
      whatsappOptIn: true,
      lgpdConsent: true,
    };

    it("captação só com WhatsApp não autoriza SMS", async () => {
      await captacaoService.capturePhone(phoneInput);
      expect(await getProfile()).toMatchObject({ phone: "+5511988887777", whatsappOptIn: false, smsOptIn: false });
    });

    it("captação com SMS explícito autoriza, e um novo envio sem o campo não revoga", async () => {
      await captacaoService.capturePhone({ ...phoneInput, smsOptIn: true });
      expect((await getProfile()).smsOptIn).toBe(true);
      await captacaoService.capturePhone(phoneInput);
      expect((await getProfile()).smsOptIn).toBe(true);
    });

    it("avaliação com WhatsApp não autoriza SMS", async () => {
      await captacaoService.submitReview({ ...phoneInput, rating: 5 });
      expect(await getProfile()).toMatchObject({ phone: "+5511988887777", whatsappOptIn: false, smsOptIn: false });
    });
  });
});
