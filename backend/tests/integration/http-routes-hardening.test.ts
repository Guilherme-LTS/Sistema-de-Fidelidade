import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { app } from "../../src/app.js";
import { db } from "../../src/infra/database/db.js";
import {
  consumerNotificationPreferences,
  consumerProfiles,
  customers,
  tenants,
} from "../../src/infra/database/schema.js";
import { createUnsubscribeToken } from "../../src/modules/notificacoes/unsubscribe-token.js";

const TENANT_ID = "99999999-9999-4000-8000-000000000001";
const PROFILE_ID = "99999999-9999-4000-8000-000000000021";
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

describe("HTTP Routes Hardening & LGPD Privacy Integration", () => {
  const cleanup = async () => {
    await db
      .delete(consumerNotificationPreferences)
      .where(eq(consumerNotificationPreferences.consumerProfileId, PROFILE_ID));
    await db.delete(customers).where(eq(customers.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.consumerProfileId, PROFILE_ID));
    await db.delete(tenants).where(eq(tenants.id, TENANT_ID));
    await db.delete(consumerProfiles).where(eq(consumerProfiles.id, PROFILE_ID));
  };

  beforeAll(async () => {
    await app.ready();
    await cleanup();

    await db.insert(tenants).values({
      id: TENANT_ID,
      name: "Bistrô HTTP Hardening",
      slug: "bistro-http-hardening-ci",
      isActive: true,
    });

    await db.insert(consumerProfiles).values({
      id: PROFILE_ID,
      authUserId: AUTH_USER_ID,
      document: TEST_CPF,
      name: "Lucas Privacidade",
      phone: "+5511988881111",
      whatsappOptIn: true,
      emailOptIn: true,
      lgpdConsent: true,
    });

    await db.insert(customers).values({
      tenantId: TENANT_ID,
      consumerProfileId: PROFILE_ID,
    });
  });

  afterAll(async () => {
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

  it("omits maskedEmail/maskedPhone PII from public quick-check and recognizes authUserId email verification", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/public/consumer/quick-check/${TEST_CPF}`,
    });

    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.data.contactStatus).toEqual({
      hasVerifiedEmail: true,
      hasPhone: true,
      whatsappOptIn: true,
    });
    expect(json.data.contactStatus.maskedEmail).toBeUndefined();
    expect(json.data.contactStatus.maskedPhone).toBeUndefined();
  }, 15000);
});
