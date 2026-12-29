import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import { supabaseAuthGateway } from "../../src/infra/auth/supabase-auth.gateway.js";
import {
  consumerNotificationPreferences,
  consumerProfiles,
  customers,
  tenants,
  transactions,
} from "../../src/infra/database/schema.js";
import { createUnsubscribeToken } from "../../src/modules/notificacoes/unsubscribe-token.js";

const TENANT_ID = "99999999-9999-4000-8000-000000000001";
const INACTIVE_TENANT_ID = "99999999-9999-4000-8000-000000000002";
const PROFILE_ID = "99999999-9999-4000-8000-000000000021";
const OTP_LEAD_PROFILE_ID = "99999999-9999-4000-8000-000000000022";
const AUTH_USER_ID = "99999999-9999-4000-8000-000000000031";

function buildValidCpf(prefix9: string): string {
  const digits = prefix9.split("").map((d) => Number(d));
  let sum1 = 0;
  for (let i = 0; i < 9; i++) sum1 += digits[i] * (10 - i);
  const r1 = sum1 % 11;
  digits.push(r1 < 2 ? 0 : 11 - r1);

  let sum2 = 0;
  for (let i = 0; i < 10; i++) sum2 += digits[i] * (11 - i);
  const r2 = sum2 % 11;
  digits.push(r2 < 2 ? 0 : 11 - r2);
  return digits.join("");
}

const TEST_CPF = buildValidCpf("654321987");
const OTP_LEAD_CPF = buildValidCpf("321654987");

describe("HTTP Routes Hardening & LGPD Privacy Integration", () => {
  const cleanup = async () => {
    await db
      .delete(consumerNotificationPreferences)
      .where(eq(consumerNotificationPreferences.consumerProfileId, PROFILE_ID));
    await db.delete(transactions).where(eq(transactions.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.tenantId, INACTIVE_TENANT_ID));
    await db.delete(customers).where(eq(customers.consumerProfileId, PROFILE_ID));
    await db.delete(customers).where(eq(customers.consumerProfileId, OTP_LEAD_PROFILE_ID));
    await db.delete(tenants).where(eq(tenants.id, TENANT_ID));
    await db.delete(tenants).where(eq(tenants.id, INACTIVE_TENANT_ID));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, OTP_LEAD_PROFILE_ID));
  };

  beforeAll(async () => {
    await app.ready();
    await cleanup();

    await db.insert(tenants).values([
      {
        id: TENANT_ID,
        name: "Bistrô HTTP Hardening",
        slug: "bistro-http-hardening-ci",
        isActive: true,
      },
      {
        id: INACTIVE_TENANT_ID,
        name: "Bistrô Inativo",
        slug: "bistro-inativo-hardening-ci",
        isActive: false,
      },
    ]);

    await db.insert(consumerProfiles).values([
      {
        id: PROFILE_ID,
        authUserId: AUTH_USER_ID,
        document: TEST_CPF,
        name: "Lucas Privacidade",
        phone: "+5511988881111",
        whatsappOptIn: true,
        emailOptIn: true,
        lgpdConsent: true,
      },
      {
        id: OTP_LEAD_PROFILE_ID,
        authUserId: null,
        document: OTP_LEAD_CPF,
        name: "Lead OTP Verificado",
        contactEmail: "vitima-otp@example.com",
        emailVerifiedAt: new Date().toISOString(),
        emailOptIn: true,
        lgpdConsent: true,
      },
    ]);

    await db.insert(customers).values({
      tenantId: TENANT_ID,
      consumerProfileId: PROFILE_ID,
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanup();
  });

  it("rejects unauthenticated access to /captacao/bonus-config and /webhooks/cron/process-outbox", async () => {
    const capRes = await app.inject({
      method: "GET",
      url: "/captacao/bonus-config",
    });
    expect(capRes.statusCode).toBe(401);

    const cronRes = await app.inject({
      method: "POST",
      url: "/webhooks/cron/process-outbox",
      headers: {
        authorization: "Bearer wrong-secret-token",
      },
    });
    expect(cronRes.statusCode).toBe(401);
  });

  it("renders confirmation form on GET without mutating, and unsubscribes safely on POST", async () => {
    const badRes = await app.inject({
      method: "GET",
      url: "/public/notificacoes/unsubscribe?token=invalid-token",
    });
    expect(badRes.statusCode).toBe(400);

    const validToken = createUnsubscribeToken(PROFILE_ID);

    // P1-4: GET must NOT mutate DB (protects against corporate email link scanners)
    const getConfirmRes = await app.inject({
      method: "GET",
      url: `/public/notificacoes/unsubscribe?token=${encodeURIComponent(validToken)}`,
    });
    expect(getConfirmRes.statusCode).toBe(200);
    expect(getConfirmRes.headers["content-type"]).toContain("text/html");
    expect(getConfirmRes.body).toContain("Confirmar descadastro");

    const [beforePostProfile] = await db
      .select({ emailOptIn: consumerProfiles.emailOptIn })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.id, PROFILE_ID));
    expect(beforePostProfile.emailOptIn).toBe(true);

    // POST via application/x-www-form-urlencoded (HTML form / RFC 8058)
    const formPostRes = await app.inject({
      method: "POST",
      url: "/public/notificacoes/unsubscribe",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: `token=${encodeURIComponent(validToken)}`,
    });
    expect(formPostRes.statusCode).toBe(200);
    expect(formPostRes.body).toContain("Descadastro confirmado");

    // POST via JSON + Accept: application/json
    const jsonPostRes = await app.inject({
      method: "POST",
      url: "/public/notificacoes/unsubscribe",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      payload: JSON.stringify({ token: validToken }),
    });
    expect(jsonPostRes.statusCode).toBe(200);
    expect(jsonPostRes.json().data?.unsubscribed).toBe(true);

    const [pref] = await db
      .select()
      .from(consumerNotificationPreferences)
      .where(eq(consumerNotificationPreferences.consumerProfileId, PROFILE_ID));
    expect(pref.emailPromotions).toBe(false);

    const [profile] = await db
      .select({ emailOptIn: consumerProfiles.emailOptIn })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.id, PROFILE_ID));
    expect(profile.emailOptIn).toBe(false);
  }, 15000);

  it("omits maskedEmail/maskedPhone PII from public quick-check and does not disclose account/e-mail status", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/public/consumer/quick-check/${TEST_CPF}`,
    });

    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.data.contactStatus).toEqual({
      hasPhone: true,
      whatsappOptIn: true,
    });
    expect(json.data.contactStatus.maskedEmail).toBeUndefined();
    expect(json.data.contactStatus.maskedPhone).toBeUndefined();
  }, 15000);

  it("recuperação de senha responde igual com conta, só com pontos e sem cadastro, sem mostrar o e-mail", async () => {
    const getUser = vi.spyOn(supabaseAuthGateway.admin, "getUserById").mockResolvedValue({
      data: { user: { id: AUTH_USER_ID, email: "lucas.privado@example.com" } },
      error: null,
    } as never);
    const reset = vi.spyOn(supabaseAuthGateway, "resetPasswordForEmail").mockResolvedValue(undefined as never);
    const recover = (identifier: string) =>
      app.inject({
        method: "POST",
        url: "/public/consumer/recover-password",
        payload: { identifier },
        remoteAddress: "10.9.0.1",
      });

    const withAccount = await recover(TEST_CPF);
    await vi.waitFor(() => expect(reset).toHaveBeenCalledWith("lucas.privado@example.com", expect.any(String)));
    const pointsOnly = await recover(OTP_LEAD_CPF);
    const unknown = await recover(buildValidCpf("987123456"));
    expect(withAccount.statusCode).toBe(200);
    expect(withAccount.body).not.toContain("@");
    expect(pointsOnly.body).toBe(withAccount.body);
    expect(unknown.body).toBe(withAccount.body);

    // Falha do Supabase não pode desfazer o vínculo do login
    getUser.mockResolvedValue({ data: { user: null }, error: { status: 500, message: "fora do ar" } } as never);
    const calls = getUser.mock.calls.length;
    expect((await recover(TEST_CPF)).body).toBe(withAccount.body);
    await vi.waitFor(() => expect(getUser.mock.calls.length).toBe(calls + 1));
    const [profile] = await db.select().from(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID));
    expect(profile.authUserId).toBe(AUTH_USER_ID);
    expect(reset).toHaveBeenCalledTimes(1);

    getUser.mockRestore();
    reset.mockRestore();
  }, 15000);

  it("rejects inactive tenant in tenant quick-check with 403", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/public/tenants/bistro-inativo-hardening-ci/quick-check/${TEST_CPF}`,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error?.code).toBe("FORBIDDEN");
  }, 15000);

  it("clears phone cleanly on PUT /consumer/profile, blocks unauth phone injection, and labels bonus transactions", async () => {
    vi.spyOn(supabaseAuthGateway, "getUser").mockResolvedValue({
      id: AUTH_USER_ID,
      email: "lucas-priv@example.com",
    } as never);

    // Clear phone via authenticated profile update -> must persist NULL and revoke WhatsApp/SMS opt-in
    const clearRes = await app.inject({
      method: "PUT",
      url: "/consumer/profile",
      headers: { authorization: "Bearer fake-test-token" },
      payload: { phone: "" },
    });
    expect(clearRes.statusCode).toBe(200);

    const [cleared] = await db
      .select({
        phone: consumerProfiles.phone,
        whatsappOptIn: consumerProfiles.whatsappOptIn,
        smsOptIn: consumerProfiles.smsOptIn,
      })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.id, PROFILE_ID));
    expect(cleared.phone).toBeNull();
    expect(cleared.whatsappOptIn).toBe(false);
    expect(cleared.smsOptIn).toBe(false);

    // Unauthenticated phone injection against authenticated account with NULL phone gets the neutral reply and changes nothing
    const hijackRes = await app.inject({
      method: "POST",
      url: "/public/captacao/phone",
      payload: {
        tenantSlug: "bistro-http-hardening-ci",
        cpf: TEST_CPF,
        phone: "11988887777",
        whatsappOptIn: true,
        lgpdConsent: true,
      },
    });
    expect(hijackRes.statusCode).toBe(200);
    expect(hijackRes.json().data).toEqual({ received: true, maskedPhone: "(11) *****-7777" });
    const [untouched] = await db
      .select({ phone: consumerProfiles.phone })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.id, PROFILE_ID));
    expect(untouched.phone).toBeNull();

    // Insert bonus transactions and verify human-readable descriptions in consumer statement
    const [cust] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.consumerProfileId, PROFILE_ID))
      .limit(1);
    const now = new Date();
    const exp = new Date(now.getTime() + 90 * 86400 * 1000).toISOString();
    await db.insert(transactions).values([
      { tenantId: TENANT_ID, customerId: cust.id, amountSpent: "0.00", pointsEarned: 10, remainingPoints: 10, source: "bonus_email", availableAt: now.toISOString(), expiresAt: exp },
      { tenantId: TENANT_ID, customerId: cust.id, amountSpent: "0.00", pointsEarned: 15, remainingPoints: 15, source: "bonus_phone", availableAt: now.toISOString(), expiresAt: exp },
      { tenantId: TENANT_ID, customerId: cust.id, amountSpent: "0.00", pointsEarned: 5, remainingPoints: 5, source: "bonus_review", availableAt: now.toISOString(), expiresAt: exp },
      { tenantId: TENANT_ID, customerId: cust.id, amountSpent: "50.00", pointsEarned: 50, remainingPoints: 50, source: "purchase", availableAt: now.toISOString(), expiresAt: exp },
    ]);

    const txRes = await app.inject({
      method: "GET",
      url: "/consumer/tenant/bistro-http-hardening-ci/transactions",
      headers: { authorization: "Bearer fake-test-token" },
    });
    expect(txRes.statusCode).toBe(200);
    const descriptions = (txRes.json().data.history as Array<{ description: string }>).map(
      (h) => h.description
    );
    expect(descriptions).toContain("Bônus por confirmação de e-mail");
    expect(descriptions).toContain("Bônus por cadastro de WhatsApp");
    expect(descriptions).toContain("Bônus por avaliação na mesa");
    expect(descriptions).toContain("Compra de R$ 50,00");
  }, 15000);
});
