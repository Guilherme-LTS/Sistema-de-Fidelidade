import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "../../src/infra/database/db.js";
import {
  consumerProfiles,
  contactVerifications,
  customerBonusClaims,
  customers,
  notifications,
  tenantBonusSettings,
  tenantReviews,
  tenants,
  transactions,
} from "../../src/infra/database/schema.js";
import { EmailService } from "../../src/infra/email/email.service.js";
import { captacaoService } from "../../src/modules/captacao/captacao.service.js";
import { notificacoesService } from "../../src/modules/notificacoes/notificacoes.service.js";

const TENANT_ID = "eeeeeeee-eeee-4000-8000-000000000001";
const TENANT_SLUG = "bistro-captacao-test-ci";
const TENANT_B_ID = "eeeeeeee-eeee-4000-8000-000000000002";
const TENANT_B_SLUG = "bistro-captacao-b-test-ci";

function buildValidCpf(prefix9: string): string {
  const digits = prefix9.split("").map((d) => Number(d));
  let sum1 = 0;
  for (let i = 0; i < 9; i++) sum1 += digits[i] * (10 - i);
  const r1 = sum1 % 11;
  const d9 = r1 < 2 ? 0 : 11 - r1;
  digits.push(d9);

  let sum2 = 0;
  for (let i = 0; i < 10; i++) sum2 += digits[i] * (11 - i);
  const r2 = sum2 % 11;
  const d10 = r2 < 2 ? 0 : 11 - r2;
  digits.push(d10);
  return digits.join("");
}

const CPF_LEAD_1 = buildValidCpf("741852963");
const CPF_LEAD_2 = buildValidCpf("852963741");

describe("Lead Capture, Configurable Bonus & QR/NFC Reviews Integration", () => {
  const cleanupTestData = async () => {
    const profiles = await db
      .select({ id: consumerProfiles.id })
      .from(consumerProfiles)
      .where(
        eq(consumerProfiles.document, CPF_LEAD_1)
      );
    const profiles2 = await db
      .select({ id: consumerProfiles.id })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, CPF_LEAD_2));

    const profileIds = [...profiles, ...profiles2].map((p) => p.id);

    await db.delete(notifications).where(eq(notifications.tenantId, TENANT_ID));
    await db.delete(notifications).where(eq(notifications.tenantId, TENANT_B_ID));
    await db.delete(tenantReviews).where(eq(tenantReviews.tenantId, TENANT_ID));
    await db.delete(tenantReviews).where(eq(tenantReviews.tenantId, TENANT_B_ID));
    await db.delete(customerBonusClaims).where(eq(customerBonusClaims.tenantId, TENANT_ID));
    await db.delete(customerBonusClaims).where(eq(customerBonusClaims.tenantId, TENANT_B_ID));
    await db.delete(contactVerifications).where(eq(contactVerifications.tenantId, TENANT_ID));
    await db.delete(contactVerifications).where(eq(contactVerifications.tenantId, TENANT_B_ID));
    await db.delete(transactions).where(eq(transactions.tenantId, TENANT_ID));
    await db.delete(transactions).where(eq(transactions.tenantId, TENANT_B_ID));
    await db.delete(customers).where(eq(customers.tenantId, TENANT_ID));
    await db.delete(customers).where(eq(customers.tenantId, TENANT_B_ID));
    for (const pid of profileIds) {
      await db.delete(customers).where(eq(customers.consumerProfileId, pid));
    }
    await db.delete(tenantBonusSettings).where(eq(tenantBonusSettings.tenantId, TENANT_ID));
    await db.delete(tenantBonusSettings).where(eq(tenantBonusSettings.tenantId, TENANT_B_ID));
    await db.delete(tenants).where(eq(tenants.id, TENANT_ID));
    await db.delete(tenants).where(eq(tenants.id, TENANT_B_ID));
    for (const pid of profileIds) {
      await db.delete(consumerProfiles).where(eq(consumerProfiles.id, pid));
    }
  };

  beforeAll(async () => {
    await cleanupTestData();

    await db.insert(tenants).values([
      {
        id: TENANT_ID,
        name: "Bistrô Captação Teste",
        slug: TENANT_SLUG,
        pointName: "Moedas",
        loyaltyExpirationDays: 90,
        isActive: true,
      },
      {
        id: TENANT_B_ID,
        name: "Bistrô Captação B Teste",
        slug: TENANT_B_SLUG,
        pointName: "Pontos",
        loyaltyExpirationDays: 90,
        isActive: true,
      },
    ]);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await cleanupTestData();
  });

  it("returns default bonus settings and saves restaurant-configurable rules", async () => {
    const initial = await captacaoService.getBonusSettings(TENANT_ID);
    expect(initial.emailCaptureEnabled).toBe(false);
    expect(initial.tenantSlug).toBe(TENANT_SLUG);

    await captacaoService.updateBonusSettings(TENANT_ID, {
      emailCaptureEnabled: true,
      emailCaptureBonusPoints: 15,
      phoneCaptureEnabled: true,
      phoneCaptureBonusPoints: 20,
      reviewCaptureEnabled: true,
      reviewCaptureBonusPoints: 10,
      reviewCooldownDays: 30,
      requirePurchaseBeforeBonus: false,
    });

    const updated = await captacaoService.getBonusSettings(TENANT_ID);
    expect(updated.emailCaptureEnabled).toBe(true);
    expect(updated.emailCaptureBonusPoints).toBe(15);
    expect(updated.phoneCaptureBonusPoints).toBe(20);
    expect(updated.reviewCaptureBonusPoints).toBe(10);
  });

  it("verifies email via 6-digit OTP without password, awards bonus once, and increments wrong attempts", async () => {
    let capturedCode = "";
    const otpSpy = vi
      .spyOn(EmailService.getInstance(), "sendOtpEmail")
      .mockImplementation(async (_to, _tenant, code) => {
        capturedCode = code;
        return true;
      });

    // Falha no envio em segundo plano apaga o código, para o novo pedido não cair na espera de 60s
    otpSpy.mockResolvedValueOnce(false);
    await captacaoService.requestEmailOtp({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      email: "lead1@example.com",
      name: "Lead Um",
      lgpdConsent: true,
    });
    await vi.waitFor(async () => {
      const pending = await db
        .select({ id: contactVerifications.id })
        .from(contactVerifications)
        .where(eq(contactVerifications.tenantId, TENANT_ID));
      expect(pending).toHaveLength(0);
    });

    const reqRes = await captacaoService.requestEmailOtp({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      email: "lead1@example.com",
      name: "Lead Um",
      lgpdConsent: true,
    });

    expect(reqRes.sent).toBe(true);
    expect(reqRes.maskedEmail).toBe("le***@example.com");
    expect(otpSpy).toHaveBeenCalledTimes(2);
    expect(capturedCode).toMatch(/^\d{6}$/);

    // P0-3a: Link Lead 1 to Tenant B, then prove OTP issued for Tenant A cannot verify on Tenant B
    const [lead1Profile] = await db
      .select({ id: consumerProfiles.id })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, CPF_LEAD_1))
      .limit(1);
    await db
      .insert(customers)
      .values({ tenantId: TENANT_B_ID, consumerProfileId: lead1Profile.id })
      .onConflictDoNothing();

    await expect(
      captacaoService.verifyEmailOtp({
        tenantSlug: TENANT_B_SLUG,
        cpf: CPF_LEAD_1,
        email: "lead1@example.com",
        code: capturedCode,
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    // Wrong code increments attempts
    await expect(
      captacaoService.verifyEmailOtp({
        tenantSlug: TENANT_SLUG,
        cpf: CPF_LEAD_1,
        email: "lead1@example.com",
        code: "000000" === capturedCode ? "111111" : "000000",
      })
    ).rejects.toThrow(/Código incorreto/i);

    // Correct code verifies email and grants configured 15 bonus points
    const verifyRes = await captacaoService.verifyEmailOtp({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      email: "lead1@example.com",
      code: capturedCode,
    });

    expect(verifyRes.verified).toBe(true);
    expect(verifyRes.bonusPointsAwarded).toBe(15);
    expect(verifyRes.alreadyClaimed).toBe(false);

    const [profile] = await db
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, CPF_LEAD_1))
      .limit(1);

    await db
      .update(contactVerifications)
      .set({ createdAt: new Date(Date.now() - 120 * 1000).toISOString() })
      .where(eq(contactVerifications.consumerProfileId, profile.id));

    // CPF com outro e-mail verificado: resposta igual à de um pedido aceito, mas nenhum e-mail sai
    otpSpy.mockClear();
    await expect(
      captacaoService.requestEmailOtp({
        tenantSlug: TENANT_SLUG,
        cpf: CPF_LEAD_1,
        email: "attacker@example.com",
        lgpdConsent: true,
      })
    ).resolves.toEqual({ sent: true, maskedEmail: "at***@example.com", expiresInSeconds: 900 });
    expect(otpSpy).not.toHaveBeenCalled();
    await db
      .update(contactVerifications)
      .set({ createdAt: new Date(Date.now() - 120 * 1000).toISOString() })
      .where(eq(contactVerifications.consumerProfileId, profile.id));

    // Re-verifying the SAME email later must NOT grant duplicate email bonus
    await captacaoService.requestEmailOtp({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      email: "lead1@example.com",
      lgpdConsent: true,
    });

    const secondVerify = await captacaoService.verifyEmailOtp({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      email: "lead1@example.com",
      code: capturedCode,
    });

    expect(secondVerify.verified).toBe(true);
    expect(secondVerify.bonusPointsAwarded).toBe(0);
    expect(secondVerify.alreadyClaimed).toBe(true);
  }, 15000);

  it("captures WhatsApp with LGPD opt-in, awards bonus once, and blocks unauthenticated overwrite", async () => {
    const res = await captacaoService.capturePhone({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      phone: "(11) 98888-7777",
      whatsappOptIn: true,
      lgpdConsent: true,
    });

    const phoneBonuses = () =>
      db
        .select({ points: customerBonusClaims.pointsAwarded })
        .from(customerBonusClaims)
        .where(
          and(
            eq(customerBonusClaims.tenantId, TENANT_ID),
            eq(customerBonusClaims.bonusType, "phone_verified")
          )
        );
    // A resposta não informa o bônus, para não revelar se o CPF tem conta
    expect(res).toEqual({ received: true, maskedPhone: "(11) *****-7777" });
    expect(await phoneBonuses()).toEqual([{ points: 20 }]);

    // Re-submitting same phone does not grant the bonus twice
    const repeatRes = await captacaoService.capturePhone({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_1,
      phone: "(11) 98888-7777",
      whatsappOptIn: true,
      lgpdConsent: true,
    });
    expect(repeatRes).toEqual(res);
    expect(await phoneBonuses()).toHaveLength(1);

    // Verify phone capture did NOT fabricate phoneVerifiedAt without SMS/WhatsApp OTP
    const [lead1AfterPhone] = await db
      .select({ phone: consumerProfiles.phone, phoneVerifiedAt: consumerProfiles.phoneVerifiedAt })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, CPF_LEAD_1))
      .limit(1);
    expect(lead1AfterPhone.phone).toBe("+5511988887777");
    expect(lead1AfterPhone.phoneVerifiedAt).toBeNull();

    const currentPhone = async () => {
      const [row] = await db
        .select({ phone: consumerProfiles.phone })
        .from(consumerProfiles)
        .where(eq(consumerProfiles.document, CPF_LEAD_1));
      return row.phone;
    };
    const blockedReply = { received: true, maskedPhone: "(21) *****-6666" };

    // CPF com outro telefone: mesma resposta, nada muda
    await expect(
      captacaoService.capturePhone({
        tenantSlug: TENANT_SLUG,
        cpf: CPF_LEAD_1,
        phone: "(21) 97777-6666",
        whatsappOptIn: true,
        lgpdConsent: true,
      })
    ).resolves.toEqual(blockedReply);
    expect(await currentPhone()).toBe("+5511988887777");

    // P0 Regression: Account with authUserId ignores unauthenticated phone capture EVEN when phone is null/empty
    await db
      .update(consumerProfiles)
      .set({
        authUserId: "eeeeeeee-eeee-4000-8000-000000000099",
        phoneVerifiedAt: null,
        phone: null,
      })
      .where(eq(consumerProfiles.document, CPF_LEAD_1));

    await expect(
      captacaoService.capturePhone({
        tenantSlug: TENANT_SLUG,
        cpf: CPF_LEAD_1,
        phone: "(21) 97777-6666",
        whatsappOptIn: true,
        lgpdConsent: true,
      })
    ).resolves.toEqual(blockedReply);
    expect(await currentPhone()).toBe(null);

    await db
      .update(consumerProfiles)
      .set({ phone: "" })
      .where(eq(consumerProfiles.document, CPF_LEAD_1));

    await expect(
      captacaoService.capturePhone({
        tenantSlug: TENANT_SLUG,
        cpf: CPF_LEAD_1,
        phone: "(21) 97777-6666",
        whatsappOptIn: true,
        lgpdConsent: true,
      })
    ).resolves.toEqual(blockedReply);
    expect(await currentPhone()).toBe("");

    // Restore original phone state without authUserId for remaining assertions
    await db
      .update(consumerProfiles)
      .set({
        authUserId: null,
        phoneVerifiedAt: null,
        phone: "+5511988887777",
      })
      .where(eq(consumerProfiles.document, CPF_LEAD_1));
  }, 15000);

  it("enforces requirePurchaseBeforeBonus anti-fraud guard and review cooldown", async () => {
    await captacaoService.updateBonusSettings(TENANT_ID, {
      emailCaptureEnabled: true,
      emailCaptureBonusPoints: 15,
      phoneCaptureEnabled: true,
      phoneCaptureBonusPoints: 20,
      reviewCaptureEnabled: true,
      reviewCaptureBonusPoints: 10,
      reviewCooldownDays: 30,
      requirePurchaseBeforeBonus: true,
    });

    // Lead 2 has 0 purchases -> review saved but 0 bonus awarded
    const noPurchaseReview = await captacaoService.submitReview({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_2,
      rating: 5,
      comment: "Comida excelente!",
      phone: "(31) 99123-4567",
      whatsappOptIn: true,
      name: "Lead Dois",
      lgpdConsent: true,
    });

    expect(noPurchaseReview.rating).toBe(5);
    expect(noPurchaseReview.bonusPointsAwarded).toBe(0);
    expect(noPurchaseReview.requiresPurchaseForBonus).toBe(true);

    // P0-3c: Immediate 2nd review within 24h is blocked with 429 (anti review-bombing)
    await expect(
      captacaoService.submitReview({
        tenantSlug: TENANT_SLUG,
        cpf: CPF_LEAD_2,
        rating: 1,
        comment: "Spam review bombing",
        lgpdConsent: true,
      })
    ).rejects.toMatchObject({ statusCode: 429 });

    // Record a real purchase for Lead 2 and backdate first review > 24h (still inside 30d bonus cooldown window)
    const [profile2] = await db
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, CPF_LEAD_2))
      .limit(1);
    const [customer2] = await db
      .select()
      .from(customers)
      .where(
        and(eq(customers.tenantId, TENANT_ID), eq(customers.consumerProfileId, profile2.id))
      )
      .limit(1);

    await db
      .update(tenantReviews)
      .set({ createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString() })
      .where(eq(tenantReviews.id, noPurchaseReview.reviewId));

    const now = new Date();
    await db.insert(transactions).values({
      tenantId: TENANT_ID,
      customerId: customer2.id,
      amountSpent: "50.00",
      pointsEarned: 50,
      remainingPoints: 50,
      source: "purchase",
      availableAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 90 * 86400 * 1000).toISOString(),
    });

    // Now review awards configured 10 bonus points
    const validReview = await captacaoService.submitReview({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_2,
      rating: 4,
      comment: "Voltei e comprei!",
      lgpdConsent: true,
    });
    expect(validReview.bonusPointsAwarded).toBe(10);
    expect(validReview.cooldownActive).toBe(false);

    // Backdate validReview > 24h so a new review is allowed, but still inside 30d bonus cooldown window
    await db
      .update(tenantReviews)
      .set({ createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString() })
      .where(eq(tenantReviews.id, validReview.reviewId));

    const cooldownReview = await captacaoService.submitReview({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_2,
      rating: 5,
      lgpdConsent: true,
    });
    expect(cooldownReview.bonusPointsAwarded).toBe(0);
    expect(cooldownReview.cooldownActive).toBe(true);

    // P2 Regression: Phone without opt-in is reported via phoneSkippedReason instead of silently dropped
    await db
      .update(tenantReviews)
      .set({ createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString() })
      .where(eq(tenantReviews.id, cooldownReview.reviewId));

    const optInSkipped = await captacaoService.submitReview({
      tenantSlug: TENANT_SLUG,
      cpf: CPF_LEAD_2,
      rating: 5,
      phone: "(31) 99123-4567",
      whatsappOptIn: false,
      lgpdConsent: true,
    });
    expect(optInSkipped.phoneSkippedReason).toBe("OPT_IN_REQUIRED");

    // Verify listReviews and channel reach stats include OTP-verified email + WhatsApp opt-in
    const list = await captacaoService.listReviews(TENANT_ID, 1, 10);
    expect(list.summary.totalReviews).toBe(4);

    const stats = await notificacoesService.getSegmentStats(TENANT_ID);
    expect(stats.all).toBe(2);
    expect(stats.reach.totalCustomers).toBe(2);
    expect(stats.reach.withEmail).toBe(1);
    expect(stats.reach.withPhoneWhatsapp).toBe(2);
  }, 15000);
});
