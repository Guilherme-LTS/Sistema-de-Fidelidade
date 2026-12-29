import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db, pool } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import { auditLogs, consumerProfiles, consumerSignupRequests, customers, tenants } from "../../src/infra/database/schema.js";
import { EmailService } from "../../src/infra/email/email.service.js";
import { consumerSignupService } from "../../src/modules/public/consumer-signup.service.js";

const TENANT_ID = "77777777-7777-4000-8000-000000000001";
const NEWER_TENANT_ID = "77777777-7777-4000-8000-000000000002";
const PROFILE_ID = "77777777-7777-4000-8000-000000000011";
const OWNER_AUTH_ID = "77777777-7777-4000-8000-000000000021";
const VICTIM_CPF = "11144477735";
const NEW_CPF = "12345678909";

// Réplica mínima de auth.users com o gatilho real (o Postgres da CI não tem o schema auth).
const SHADOW_SCHEMA = "signup_takeover_auth";
const TRIGGER_SQL = readFileSync(
  resolve(process.cwd(), "drizzle/0014_record_terms_acceptance.sql"),
  "utf-8"
);

async function insertAuthUser(email: string, metadata: Record<string, unknown>) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO ${SHADOW_SCHEMA}.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)`,
    [id, email, JSON.stringify(metadata)]
  );
  return id;
}

async function getByCpf(cpf: string) {
  const [profile] = await db.select().from(consumerProfiles).where(eq(consumerProfiles.document, cpf));
  return profile;
}
const getVictim = () => getByCpf(VICTIM_CPF);

// Um IP por teste, para o limite de requisições de um não afetar o outro
let testIp = 0;
let lastEmailCode = "";
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

async function post(path: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url: `/public/consumer/signup${path}`, payload, remoteAddress: `10.0.0.${testIp}` });
  return { status: res.statusCode, data: res.json().data, error: res.json().error };
}

async function startSignup(cpf: string, email: string) {
  const res = await post("/request-code", { name: "Pessoa Teste", cpf, email, termsConsent: true });
  expect(res.status).toBe(200);
  return { requestId: res.data.requestId as string, code: lastEmailCode };
}

async function verifiedSignup(cpf: string, email: string) {
  const { requestId, code } = await startSignup(cpf, email);
  const verified = await post("/verify-email", { requestId, code });
  return { requestId, verified };
}

const confirm = (tenantId: string, code: string) =>
  consumerSignupService.confirmAtCounter({ tenantId, document: VICTIM_CPF, code });

describe("Tomada de conta por CPF no cadastro do consumidor", () => {
  const cleanup = async () => {
    const tenantIds = [TENANT_ID, NEWER_TENANT_ID];
    const cpfs = [VICTIM_CPF, NEW_CPF];
    await db.delete(consumerSignupRequests).where(inArray(consumerSignupRequests.document, cpfs));
    await db.delete(auditLogs).where(inArray(auditLogs.tenantId, tenantIds));
    await db.delete(customers).where(inArray(customers.tenantId, tenantIds));
    await db.delete(tenants).where(inArray(tenants.id, tenantIds));
    await db.delete(consumerProfiles).where(inArray(consumerProfiles.document, cpfs));
  };

  beforeAll(async () => {
    await app.ready();
    await pool.query(TRIGGER_SQL);
    await pool.query(`
      DROP SCHEMA IF EXISTS ${SHADOW_SCHEMA} CASCADE;
      CREATE SCHEMA ${SHADOW_SCHEMA};
      CREATE TABLE ${SHADOW_SCHEMA}.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
      CREATE TRIGGER on_auth_user_created AFTER INSERT ON ${SHADOW_SCHEMA}.users
        FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
    `);
  });

  beforeEach(async () => {
    testIp += 1;
    await cleanup();
    // Cliente cadastrado no caixa: tem histórico, mas nenhum login nem e-mail verificado.
    await db.insert(tenants).values({ id: TENANT_ID, name: "Loja Takeover", slug: "loja-takeover-ci" });
    await db.insert(consumerProfiles).values({
      id: PROFILE_ID,
      document: VICTIM_CPF,
      name: "Vitima do Caixa",
      lgpdConsent: true,
    });
    await db.insert(customers).values({ tenantId: TENANT_ID, consumerProfileId: PROFILE_ID });

    vi.spyOn(EmailService.getInstance(), "sendOtpEmail").mockImplementation(async (_to, _tenant, code) => {
      lastEmailCode = code;
      return true;
    });
    vi.spyOn(supabaseAuthGateway.admin, "getUserById").mockResolvedValue({
      data: { user: { id: OWNER_AUTH_ID } },
      error: null,
    } as never);
    vi.spyOn(supabaseAuthGateway.admin, "deleteUser").mockResolvedValue({ data: {}, error: null } as never);
    vi.spyOn(supabaseAuthGateway.admin, "createUser").mockImplementation((async (attrs: {
      email: string;
      user_metadata: Record<string, unknown>;
    }) => {
      const id = await insertAuthUser(attrs.email, attrs.user_metadata);
      return { data: { user: { id, email: attrs.email } }, error: null };
    }) as never);
    vi.spyOn(supabaseAuthGateway, "signIn").mockResolvedValue({
      session: { access_token: "sessao-falsa" },
    } as never);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanup();
    await pool.query(`DROP SCHEMA IF EXISTS ${SHADOW_SCHEMA} CASCADE`);
  });

  it("cadastro da loja grava o aceite dos Termos na auditoria só quando a versão é informada", async () => {
    const signup = (termsVersion?: string) =>
      insertAuthUser("dono@example.com", { tenantName: "Loja Aceite", adminName: "Dono", termsVersion });
    const semAceite = await signup();
    const comAceite = await signup("2026-12-28");
    try {
      const logs = await db.select().from(auditLogs).where(inArray(auditLogs.tenantId, [semAceite, comAceite]));
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ tenantId: comAceite, operatorId: comAceite, action: "ACCEPT_TERMS" });
      expect(JSON.parse(logs[0].metadata!)).toEqual({ termsVersion: "2026-12-28", source: "signup" });
      expect(logs[0].createdAt).toBeTruthy();
    } finally {
      await db.delete(tenants).where(inArray(tenants.id, [semAceite, comAceite]));
    }
  });

  it("endereço público da loja troca letras acentuadas em vez de apagá-las", async () => {
    const nomes = { "Café do Zé": "cafe-do-ze", "AÇAÍ & Pão": "acai-pao", "Cafe\u0301 Sol": "cafe-sol", "★★★": "loja" };
    const ids: string[] = [];
    try {
      for (const [tenantName, esperado] of Object.entries(nomes)) {
        const id = await insertAuthUser("dono@example.com", { tenantName, adminName: "Dono" });
        ids.push(id);
        const [loja] = await db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, id));
        expect(loja.slug).toBe(`${esperado}-${id.slice(0, 8)}`);
      }
    } finally {
      await db.delete(tenants).where(inArray(tenants.id, ids));
    }
  });

  it("formato antigo do cadastro, só com CPF e e-mail, não cria conta", async () => {
    const res = await post("", { name: "Atacante", cpf: VICTIM_CPF, email: "a@example.com", password: "Password123" });
    expect(res.status).toBe(400);
    expect((await getVictim()).authUserId).toBeNull();
  });

  it("não entrega o perfil do caixa a quem só sabe o CPF, mesmo com e-mail próprio confirmado", async () => {
    const { requestId, verified } = await verifiedSignup(VICTIM_CPF, "atacante@example.com");
    expect(verified.data).toMatchObject({
      status: "COUNTER_CONFIRMATION_REQUIRED",
      tenantName: "Loja Takeover",
      counterCode: expect.stringMatching(/^\d{6}$/),
    });

    const res = await post("", { requestId, password: "Password123" });
    expect(res.status).toBe(403);
    expect(supabaseAuthGateway.admin.createUser).not.toHaveBeenCalled();
    expect(await getVictim()).toMatchObject({ authUserId: null, emailVerifiedAt: null });
  });

  it("e-mail plantado pela captação não dispensa a confirmação no caixa", async () => {
    await db
      .update(consumerProfiles)
      .set({ contactEmail: "atacante@example.com", emailVerifiedAt: new Date().toISOString() })
      .where(eq(consumerProfiles.id, PROFILE_ID));
    const { verified } = await verifiedSignup(VICTIM_CPF, "atacante@example.com");
    expect(verified.data.status).toBe("COUNTER_CONFIRMATION_REQUIRED");
  });

  it("CPF sem histórico, mas com outro e-mail verificado, continua bloqueado", async () => {
    await db.delete(customers).where(eq(customers.tenantId, TENANT_ID));
    await db
      .update(consumerProfiles)
      .set({ contactEmail: "vitima@example.com", emailVerifiedAt: new Date().toISOString() })
      .where(eq(consumerProfiles.id, PROFILE_ID));
    const { verified } = await verifiedSignup(VICTIM_CPF, "atacante@example.com");
    expect(verified.status).toBe(409);
  });

  it("loja mais nova no histórico não pode confirmar (restaurante aberto pelo atacante)", async () => {
    await db.insert(tenants).values({ id: NEWER_TENANT_ID, name: "Loja Falsa", slug: "loja-falsa-ci" });
    await db.insert(customers).values({
      tenantId: NEWER_TENANT_ID,
      consumerProfileId: PROFILE_ID,
      createdAt: new Date(Date.now() + 1000).toISOString(),
    });
    const { verified } = await verifiedSignup(VICTIM_CPF, "atacante@example.com");
    await expect(confirm(NEWER_TENANT_ID, verified.data.counterCode)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("loja sem vínculo com o cliente não pode confirmar", async () => {
    const { verified } = await verifiedSignup(VICTIM_CPF, "atacante@example.com");
    await expect(confirm(NEWER_TENANT_ID, verified.data.counterCode)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("código do caixa trava depois de 5 erros", async () => {
    const { verified } = await verifiedSignup(VICTIM_CPF, "cliente@example.com");
    const code = verified.data.counterCode as string;
    for (let i = 0; i < 5; i++) {
      await expect(confirm(TENANT_ID, wrong(code))).rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(confirm(TENANT_ID, code)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("sem código de e-mail correto o cadastro não avança, e o código trava depois de 5 erros", async () => {
    const { requestId, code } = await startSignup(NEW_CPF, "novo@example.com");
    expect((await post("", { requestId, password: "Password123" })).status).toBe(403);
    for (let i = 0; i < 5; i++) {
      expect((await post("/verify-email", { requestId, code: wrong(code) })).status).toBe(400);
    }
    expect((await post("/verify-email", { requestId, code })).status).toBe(400);
    expect(await getByCpf(NEW_CPF)).toBeUndefined();
  });

  it("limita o reenvio de código para o mesmo e-mail", async () => {
    await startSignup(NEW_CPF, "novo@example.com");
    const res = await post("/request-code", {
      name: "Pessoa Teste",
      cpf: NEW_CPF,
      email: "NOVO@example.com",
      termsConsent: true,
    });
    expect(res.status).toBe(429);
  });

  it("cliente do caixa cria a conta depois de confirmar na loja e mantém o histórico", async () => {
    const { requestId, verified } = await verifiedSignup(VICTIM_CPF, "cliente@example.com");
    const result = await confirm(TENANT_ID, verified.data.counterCode);
    expect(result).toEqual({ nome: "Vitima do Caixa", maskedEmail: "cl***@example.com" });
    expect((await post("/status", { requestId })).data).toEqual({ status: "READY" });

    const res = await post("", { requestId, password: "Password123" });
    expect(res.status).toBe(200);
    expect(res.data.session).toBeDefined();
    const profile = await getVictim();
    expect(profile).toMatchObject({ id: PROFILE_ID, name: "Vitima do Caixa", contactEmail: "cliente@example.com" });
    expect(profile.authUserId).not.toBeNull();

    const audits = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(and(eq(auditLogs.tenantId, TENANT_ID), eq(auditLogs.action, "CONFIRM_CONSUMER_ACCESS")));
    expect(audits).toHaveLength(1);

    // O mesmo pedido não serve duas vezes
    expect((await post("", { requestId, password: "Password123" })).status).toBe(404);
  });

  it("CPF novo cria a conta só com o código por e-mail", async () => {
    const { requestId, verified } = await verifiedSignup(NEW_CPF, "novo@example.com");
    expect(verified.data).toEqual({ status: "READY" });
    const res = await post("", { requestId, password: "Password123" });
    expect(res.status).toBe(200);
    expect(await getByCpf(NEW_CPF)).toMatchObject({
      name: "Pessoa Teste",
      contactEmail: "novo@example.com",
      lgpdConsent: true,
    });
  });

  it("CPF que já tem conta recebe conflito, e falha do Supabase não libera o vínculo", async () => {
    await db.update(consumerProfiles).set({ authUserId: OWNER_AUTH_ID }).where(eq(consumerProfiles.id, PROFILE_ID));
    const { requestId, verified } = await verifiedSignup(VICTIM_CPF, "atacante@example.com");
    expect(verified.status).toBe(409);

    vi.spyOn(supabaseAuthGateway.admin, "getUserById").mockResolvedValue({
      data: { user: null },
      error: { status: 500, message: "fora do ar" },
    } as never);
    expect((await post("", { requestId, password: "Password123" })).status).toBe(503);
    expect((await getVictim()).authUserId).toBe(OWNER_AUTH_ID);
  });

  it("limite por IP responde 429, não erro interno", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await post("/request-code", {})).status);
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
  });

  it("rota do caixa exige login de lojista", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/clientes/confirmar-acesso",
      payload: { document: VICTIM_CPF, code: "123456", identidadeConferida: true },
    });
    expect(res.statusCode).toBe(401);
  });

  it("gatilho não vincula CPF vindo de metadados escolhidos pelo cliente (signUp direto no Supabase)", async () => {
    await insertAuthUser("atacante@example.com", {
      isConsumer: "true",
      document: VICTIM_CPF,
      name: "Atacante",
    });
    expect((await getVictim()).authUserId).toBeNull();
  });

  it("gatilho não troca o dono de uma conta que já tem login", async () => {
    await db
      .update(consumerProfiles)
      .set({ authUserId: OWNER_AUTH_ID })
      .where(eq(consumerProfiles.id, PROFILE_ID));
    await insertAuthUser("atacante@example.com", {
      isConsumer: "true",
      document: VICTIM_CPF,
      name: "Atacante",
    });
    expect((await getVictim()).authUserId).toBe(OWNER_AUTH_ID);
  });

  it("gatilho continua criando restaurante e admin no cadastro B2B", async () => {
    const id = await insertAuthUser("dono@example.com", {
      tenantName: "Bistro do Gatilho",
      adminName: "Dona Teste",
      phone: "11999998888",
      document: "",
    });
    const { rows } = await db.execute<{ role: string }>(
      sql`SELECT role FROM tenant_users WHERE tenant_id = ${id}::uuid AND user_id = ${id}::uuid`
    );
    expect(rows).toEqual([{ role: "admin" }]);
    await db.execute(sql`DELETE FROM tenants WHERE id = ${id}::uuid`);
  });
});
