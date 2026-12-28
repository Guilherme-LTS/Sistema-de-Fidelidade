import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import {
  cashbackLedger,
  cashbackLots,
  consumerProfiles,
  customers,
  tenants,
  transactions,
} from "../../src/infra/database/schema.js";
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
    await db.delete(cashbackLedger).where(inArray(cashbackLedger.tenantId, TENANTS));
    await db.delete(cashbackLots).where(inArray(cashbackLots.tenantId, TENANTS));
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
    it.each([
      ["global", `/public/consumer/quick-check/${CPF}`],
      ["da loja", `/public/tenants/loja-marina-ci/quick-check/${CPF}`],
    ])("consulta %s não revela se o CPF tem conta ou e-mail verificado", async (_label, url) => {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.firstName).toBe("Marina");
      expect(res.body).not.toContain("hasAuthAccount");
      expect(res.body).not.toContain("hasVerifiedEmail");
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

  it("loja com vínculo continua vendo o nome do cliente", async () => {
    const status = await clientesService.obterStatusClientePorCpf(HOME_TENANT, CPF);
    expect(status).toMatchObject({ nome: NAME, isGlobalOnly: false });
    const wallet = await cashbackService.getCustomerWallet(HOME_TENANT, CPF);
    expect(wallet).toMatchObject({ status: "local", hasVerifiedEmail: true, customer: { nome: NAME } });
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
      expect(await getProfile()).toMatchObject({ whatsappOptIn: true, smsOptIn: false });
    });

    it("captação com SMS explícito autoriza, e um novo envio sem o campo não revoga", async () => {
      await captacaoService.capturePhone({ ...phoneInput, smsOptIn: true });
      expect((await getProfile()).smsOptIn).toBe(true);
      await captacaoService.capturePhone(phoneInput);
      expect((await getProfile()).smsOptIn).toBe(true);
    });

    it("avaliação com WhatsApp não autoriza SMS", async () => {
      await captacaoService.submitReview({ ...phoneInput, rating: 5 });
      expect(await getProfile()).toMatchObject({ whatsappOptIn: true, smsOptIn: false });
    });
  });
});
