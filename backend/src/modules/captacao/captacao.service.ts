import { lockActiveCustomer } from "../../shared/customer-lock.js";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import {
  consumerProfiles,
  contactVerifications,
  customerBonusClaims,
  customers,
  tenantBonusSettings,
  tenantReviews,
  tenants,
  transactions,
} from "../../infra/database/schema.js";
import { EmailService } from "../../infra/email/email.service.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { DOCUMENTO_EXCLUIDO } from "../clientes/exclusao-dados.service.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors/app-error.js";
import { validateAndCleanCPF } from "../../shared/validators/cpf.js";
import { notificacoesService } from "../notificacoes/notificacoes.service.js";
import {
  generateNumericOtp,
  hashOtpCode,
  maskEmail,
  maskPhone,
  normalizeBrazilianPhone,
  verifyOtpHash,
} from "./otp.utils.js";

const OTP_EXPIRATION_MINUTES = 15;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_PER_HOUR = 5;

export interface BonusSettingsDto {
  emailCaptureEnabled: boolean;
  emailCaptureBonusPoints: number;
  phoneCaptureEnabled: boolean;
  phoneCaptureBonusPoints: number;
  reviewCaptureEnabled: boolean;
  reviewCaptureBonusPoints: number;
  reviewCooldownDays: number;
  requirePurchaseBeforeBonus: boolean;
}

export const DEFAULT_BONUS_SETTINGS: BonusSettingsDto = {
  emailCaptureEnabled: false,
  emailCaptureBonusPoints: 10,
  phoneCaptureEnabled: false,
  phoneCaptureBonusPoints: 10,
  reviewCaptureEnabled: false,
  reviewCaptureBonusPoints: 5,
  reviewCooldownDays: 30,
  requirePurchaseBeforeBonus: false,
};

const NO_PENDING_CODE_MESSAGE = "Nenhum código pendente encontrado. Solicite um novo código.";

/** Exigido de todos, antes de consultar o CPF, para a resposta não depender do cadastro. */
function assertLgpdConsent(consent: boolean | undefined) {
  if (consent !== true) {
    throw new AppError("Aceite os termos da LGPD para continuar.", 400);
  }
}

/** Conta com senha ou outro e-mail já verificado: só o dono, logado, altera o e-mail. */
function isEmailLocked(
  profile: Pick<
    typeof consumerProfiles.$inferSelect,
    "authUserId" | "contactEmail" | "emailVerifiedAt"
  >,
  normalizedEmail: string
): boolean {
  return Boolean(
    profile.authUserId ||
      (profile.contactEmail && profile.emailVerifiedAt && profile.contactEmail !== normalizedEmail)
  );
}

/** Conta com senha ou outro telefone já cadastrado (no perfil ou no caixa desta loja): quem só sabe o CPF não troca. */
function isPhoneLocked(
  profile: Pick<typeof consumerProfiles.$inferSelect, "authUserId" | "phone">,
  customer: Pick<typeof customers.$inferSelect, "whatsappPhone">,
  normalizedE164: string
): boolean {
  const outro = (numero: string | null) => Boolean(numero?.trim() && !isSamePhone(numero, normalizedE164));
  return Boolean(profile.authUserId) || outro(profile.phone) || outro(customer.whatsappPhone);
}

type TxType = Parameters<Parameters<typeof db.transaction>[0]>[0];

function isSamePhone(storedPhone: string, normalizedE164: string): boolean {
  const normalizedStored = normalizeBrazilianPhone(storedPhone);
  if (normalizedStored.isValid) {
    return normalizedStored.e164 === normalizedE164;
  }
  const a = storedPhone.replace(/\D/g, "");
  const b = normalizedE164.replace(/\D/g, "");
  return a === b || `55${a}` === b || a === `55${b}`;
}

export class CaptacaoService {
  // ---------------------------------------------------------------------------
  // B2B Admin: Configuração de Bônus e Listagem de Avaliações
  // ---------------------------------------------------------------------------

  async getBonusSettings(tenantId: string): Promise<
    BonusSettingsDto & {
      tenantSlug: string | null;
      tenantName: string | null;
      pointName: string | null;
    }
  > {
    const [existing, tenant] = await Promise.all([
      db.query.tenantBonusSettings.findFirst({
        where: eq(tenantBonusSettings.tenantId, tenantId),
      }),
      db.query.tenants.findFirst({
        where: eq(tenants.id, tenantId),
        columns: { slug: true, name: true, pointName: true },
      }),
    ]);

    const baseSettings = existing
      ? {
          emailCaptureEnabled: existing.emailCaptureEnabled,
          emailCaptureBonusPoints: existing.emailCaptureBonusPoints,
          phoneCaptureEnabled: existing.phoneCaptureEnabled,
          phoneCaptureBonusPoints: existing.phoneCaptureBonusPoints,
          reviewCaptureEnabled: existing.reviewCaptureEnabled,
          reviewCaptureBonusPoints: existing.reviewCaptureBonusPoints,
          reviewCooldownDays: existing.reviewCooldownDays,
          requirePurchaseBeforeBonus: existing.requirePurchaseBeforeBonus,
        }
      : { ...DEFAULT_BONUS_SETTINGS };

    return {
      ...baseSettings,
      tenantSlug: tenant?.slug ?? null,
      tenantName: tenant?.name ?? null,
      pointName: tenant?.pointName ?? null,
    };
  }

  async updateBonusSettings(
    tenantId: string,
    input: BonusSettingsDto,
    operatorId?: string,
    ipAddress?: string
  ): Promise<BonusSettingsDto> {
    const now = new Date().toISOString();

    await db
      .insert(tenantBonusSettings)
      .values({
        tenantId,
        ...input,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: tenantBonusSettings.tenantId,
        set: {
          ...input,
          updatedAt: now,
        },
      });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_BONUS_CONFIG",
      entityType: "tenant_bonus_settings",
      entityId: tenantId,
      metadata: input as unknown as Record<string, unknown>,
      ipAddress,
    });

    return input;
  }

  async listReviews(tenantId: string, page = 1, limit = 20) {
    const offset = (page - 1) * limit;

    const [rows, statsRows] = await Promise.all([
      db
        .select({
          id: tenantReviews.id,
          rating: tenantReviews.rating,
          comment: tenantReviews.comment,
          source: tenantReviews.source,
          bonusPointsAwarded: tenantReviews.bonusPointsAwarded,
          createdAt: tenantReviews.createdAt,
          customerName: consumerProfiles.name,
          customerDocument: consumerProfiles.document,
        })
        .from(tenantReviews)
        .innerJoin(consumerProfiles, eq(tenantReviews.consumerProfileId, consumerProfiles.id))
        .where(eq(tenantReviews.tenantId, tenantId))
        .orderBy(desc(tenantReviews.createdAt))
        .limit(limit)
        .offset(offset),
      db.execute<{ total_reviews: number; avg_rating: string | null }>(sql`
        SELECT
          COUNT(*)::int AS total_reviews,
          ROUND(AVG(rating)::numeric, 1)::text AS avg_rating
        FROM tenant_reviews
        WHERE tenant_id = ${tenantId}
      `),
    ]);

    const summaryRow = statsRows.rows[0];
    const totalReviews = summaryRow?.total_reviews ?? 0;
    const averageRating = summaryRow?.avg_rating ? Number(summaryRow.avg_rating) : 0;

    return {
      reviews: rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        source: row.source,
        bonusPointsAwarded: row.bonusPointsAwarded,
        createdAt: row.createdAt,
        customerFirstName: row.customerName ? row.customerName.split(" ")[0] : "Cliente",
        maskedCpf: row.customerDocument === DOCUMENTO_EXCLUIDO
          ? "cadastro excluído"
          : `***.${row.customerDocument.slice(3, 6)}.***-${row.customerDocument.slice(9)}`,
      })),
      summary: {
        totalReviews,
        averageRating,
      },
      page,
      totalPages: Math.max(1, Math.ceil(totalReviews / limit)),
    };
  }

  // ---------------------------------------------------------------------------
  // Público: Consulta de Ofertas de Bônus por Restaurante
  // ---------------------------------------------------------------------------

  async getPublicBonusOffers(tenantSlug: string) {
    const [tenant] = await db
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        logoUrl: tenants.logoUrl,
        pointName: tenants.pointName,
        isActive: tenants.isActive,
      })
      .from(tenants)
      .where(eq(tenants.slug, tenantSlug))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    const settings = await this.getBonusSettings(tenant.id);

    return {
      tenant: {
        name: tenant.name,
        slug: tenant.slug,
        logoUrl: tenant.logoUrl,
        pointName: tenant.pointName || "pontos",
      },
      offers: {
        emailBonusPoints: settings.emailCaptureEnabled ? settings.emailCaptureBonusPoints : 0,
        phoneBonusPoints: settings.phoneCaptureEnabled ? settings.phoneCaptureBonusPoints : 0,
        reviewBonusPoints: settings.reviewCaptureEnabled ? settings.reviewCaptureBonusPoints : 0,
        reviewCooldownDays: settings.reviewCooldownDays,
        requirePurchaseBeforeBonus: settings.requirePurchaseBeforeBonus,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers Internos Transacionais (Idempotência + Lock FOR UPDATE)
  // ---------------------------------------------------------------------------

  private async getActiveTenantBySlug(tx: TxType, tenantSlug: string) {
    const [tenant] = await tx
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        isActive: tenants.isActive,
        loyaltyExpirationDays: tenants.loyaltyExpirationDays,
        pointName: tenants.pointName,
      })
      .from(tenants)
      .where(eq(tenants.slug, tenantSlug))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    return tenant;
  }

  private async getSettingsInTx(tx: TxType, tenantId: string): Promise<BonusSettingsDto> {
    const [row] = await tx
      .select()
      .from(tenantBonusSettings)
      .where(eq(tenantBonusSettings.tenantId, tenantId))
      .limit(1);

    if (!row) {
      return { ...DEFAULT_BONUS_SETTINGS };
    }

    return {
      emailCaptureEnabled: row.emailCaptureEnabled,
      emailCaptureBonusPoints: row.emailCaptureBonusPoints,
      phoneCaptureEnabled: row.phoneCaptureEnabled,
      phoneCaptureBonusPoints: row.phoneCaptureBonusPoints,
      reviewCaptureEnabled: row.reviewCaptureEnabled,
      reviewCaptureBonusPoints: row.reviewCaptureBonusPoints,
      reviewCooldownDays: row.reviewCooldownDays,
      requirePurchaseBeforeBonus: row.requirePurchaseBeforeBonus,
    };
  }

  private async resolveOrCreateCustomerInTx(
    tx: TxType,
    params: {
      tenantId: string;
      cpf: string;
      name?: string;
      lgpdConsent?: boolean;
      ipAddress?: string;
      userAgent?: string;
    }
  ) {
    const cpfValidation = validateAndCleanCPF(params.cpf);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400);
    }

    const cleanedCpf = cpfValidation.cleaned;
    const nowIso = new Date().toISOString();

    let [profile] = await tx
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, cleanedCpf))
      .limit(1);

    if (!profile) {
      if (params.lgpdConsent !== true) {
        throw new AppError(
          "CPF ainda não cadastrado. Aceite os termos da LGPD para continuar e acumular seus pontos.",
          400
        );
      }

      const [createdProfile] = await tx
        .insert(consumerProfiles)
        .values({
          document: cleanedCpf,
          name: params.name?.trim() || null,
          lgpdConsent: true,
          consentDate: nowIso,
          consentIp: params.ipAddress || null,
          consentUserAgent: params.userAgent || null,
        })
        .onConflictDoNothing({ target: consumerProfiles.document })
        .returning();

      if (createdProfile) {
        profile = createdProfile;
      } else {
        const [retriedProfile] = await tx
          .select()
          .from(consumerProfiles)
          .where(eq(consumerProfiles.document, cleanedCpf))
          .limit(1);
        profile = retriedProfile;
      }
    } else if (params.name?.trim() && !profile.name) {
      const [updatedProfile] = await tx
        .update(consumerProfiles)
        .set({ name: params.name.trim(), updatedAt: nowIso })
        .where(eq(consumerProfiles.id, profile.id))
        .returning();
      profile = updatedProfile;
    }

    let [customer] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, params.tenantId),
          eq(customers.consumerProfileId, profile.id),
          isNull(customers.deletedAt)
        )
      )
      .limit(1);

    if (!customer) {
      if (params.lgpdConsent !== true && !profile.lgpdConsent) {
        throw new AppError(
          "Aceite os termos da LGPD para vincular seu CPF a este estabelecimento.",
          400
        );
      }

      const [createdCustomer] = await tx
        .insert(customers)
        .values({
          tenantId: params.tenantId,
          consumerProfileId: profile.id,
        })
        .onConflictDoNothing()
        .returning();

      if (createdCustomer) {
        customer = createdCustomer;
      } else {
        const [retriedCustomer] = await tx
          .select()
          .from(customers)
          .where(
            and(
              eq(customers.tenantId, params.tenantId),
              eq(customers.consumerProfileId, profile.id),
              isNull(customers.deletedAt)
            )
          )
          .limit(1);
        customer = retriedCustomer;
      }
    }

    // Lock no cliente para serializar claims concorrentes de bônus
    await lockActiveCustomer(tx, customer.id);

    // Relê já com a trava: o caixa pode ter gravado o WhatsApp enquanto este pedido esperava.
    const [atual] = await tx
      .select({ profile: consumerProfiles, customer: customers })
      .from(customers)
      .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
      .where(eq(customers.id, customer.id));
    return atual;
  }

  private async hasPurchaseTransaction(
    tx: TxType,
    tenantId: string,
    customerId: number
  ): Promise<boolean> {
    const res = await tx.execute<{ has_purchase: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1 FROM transactions
        WHERE tenant_id = ${tenantId}
          AND customer_id = ${customerId}
          AND source = 'purchase'
      ) AS has_purchase
    `);

    return Boolean(res.rows[0]?.has_purchase);
  }

  private async grantBonusPointsInTx(
    tx: TxType,
    params: {
      tenantId: string;
      customerId: number;
      consumerProfileId: string;
      bonusType: "email_verified" | "phone_verified" | "review_submitted";
      points: number;
      transactionSource: "bonus_email" | "bonus_phone" | "bonus_review";
      loyaltyExpirationDays: number;
      reviewCooldownDays?: number;
      requirePurchaseBeforeBonus: boolean;
    }
  ): Promise<{
    awarded: number;
    alreadyClaimed: boolean;
    cooldownActive: boolean;
    requiresPurchaseForBonus: boolean;
  }> {
    if (params.points <= 0) {
      return {
        awarded: 0,
        alreadyClaimed: false,
        cooldownActive: false,
        requiresPurchaseForBonus: false,
      };
    }

    if (params.requirePurchaseBeforeBonus) {
      const purchased = await this.hasPurchaseTransaction(tx, params.tenantId, params.customerId);
      if (!purchased) {
        return {
          awarded: 0,
          alreadyClaimed: false,
          cooldownActive: false,
          requiresPurchaseForBonus: true,
        };
      }
    }

    if (params.bonusType === "email_verified" || params.bonusType === "phone_verified") {
      const [existingClaim] = await tx
        .select({ id: customerBonusClaims.id })
        .from(customerBonusClaims)
        .where(
          and(
            eq(customerBonusClaims.tenantId, params.tenantId),
            eq(customerBonusClaims.consumerProfileId, params.consumerProfileId),
            eq(customerBonusClaims.bonusType, params.bonusType)
          )
        )
        .limit(1);

      if (existingClaim) {
        return {
          awarded: 0,
          alreadyClaimed: true,
          cooldownActive: false,
          requiresPurchaseForBonus: false,
        };
      }
    } else if (params.bonusType === "review_submitted") {
      const cooldownDays = Math.max(1, params.reviewCooldownDays || 30);
      const cutoffIso = new Date(Date.now() - cooldownDays * 24 * 60 * 60 * 1000).toISOString();

      const [recentReviewClaim] = await tx
        .select({ id: customerBonusClaims.id })
        .from(customerBonusClaims)
        .where(
          and(
            eq(customerBonusClaims.tenantId, params.tenantId),
            eq(customerBonusClaims.consumerProfileId, params.consumerProfileId),
            eq(customerBonusClaims.bonusType, "review_submitted"),
            gte(customerBonusClaims.createdAt, cutoffIso)
          )
        )
        .limit(1);

      if (recentReviewClaim) {
        return {
          awarded: 0,
          alreadyClaimed: false,
          cooldownActive: true,
          requiresPurchaseForBonus: false,
        };
      }
    }

    const now = new Date();
    const expDays = Math.max(1, params.loyaltyExpirationDays || 90);
    const expiresAt = new Date(now.getTime() + expDays * 24 * 60 * 60 * 1000);

    const [txRow] = await tx
      .insert(transactions)
      .values({
        customerId: params.customerId,
        tenantId: params.tenantId,
        amountSpent: "0.00",
        pointsEarned: params.points,
        remainingPoints: params.points,
        source: params.transactionSource,
        availableAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      })
      .returning({ id: transactions.id });

    await tx.insert(customerBonusClaims).values({
      tenantId: params.tenantId,
      customerId: params.customerId,
      consumerProfileId: params.consumerProfileId,
      bonusType: params.bonusType,
      pointsAwarded: params.points,
      transactionId: txRow.id,
    });

    return {
      awarded: params.points,
      alreadyClaimed: false,
      cooldownActive: false,
      requiresPurchaseForBonus: false,
    };
  }

  // ---------------------------------------------------------------------------
  // Público: Fluxo 1 — Verificação de E-mail via OTP (6 dígitos, sem senha)
  // ---------------------------------------------------------------------------

  async requestEmailOtp(input: {
    tenantSlug: string;
    cpf: string;
    email: string;
    name?: string;
    lgpdConsent?: boolean;
    ipAddress?: string;
    userAgent?: string;
  }) {
    assertLgpdConsent(input.lgpdConsent);
    const normalizedEmail = input.email.trim().toLowerCase();

    const { tenant, profile } = await db.transaction(async (tx) => {
      const resolvedTenant = await this.getActiveTenantBySlug(tx, input.tenantSlug);
      const { profile: resolvedProfile } = await this.resolveOrCreateCustomerInTx(tx, {
        tenantId: resolvedTenant.id,
        cpf: input.cpf,
        name: input.name,
        lgpdConsent: input.lgpdConsent,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      });

      // Cooldown de reenvio (60s) + limite por hora (5)
      const cooldownMs = Date.now() - OTP_RESEND_COOLDOWN_SECONDS * 1000;
      const hourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

      const recentRequests = await tx
        .select({ createdAt: contactVerifications.createdAt })
        .from(contactVerifications)
        .where(
          and(
            eq(contactVerifications.consumerProfileId, resolvedProfile.id),
            eq(contactVerifications.channel, "email"),
            gte(contactVerifications.createdAt, hourAgoIso)
          )
        )
        .orderBy(desc(contactVerifications.createdAt));

      if (recentRequests.length >= OTP_MAX_PER_HOUR) {
        throw new AppError(
          "Muitas tentativas de código em 1 hora. Aguarde alguns minutos e tente novamente.",
          429
        );
      }

      if (recentRequests[0] && new Date(recentRequests[0].createdAt).getTime() >= cooldownMs) {
        throw new AppError(
          `Aguarde ${OTP_RESEND_COOLDOWN_SECONDS} segundos antes de solicitar um novo código.`,
          429
        );
      }

      return { tenant: resolvedTenant, profile: resolvedProfile };
    });

    const code = generateNumericOtp(6);
    const codeHash = hashOtpCode(code, profile.id, normalizedEmail);
    const expiresAt = new Date(Date.now() + OTP_EXPIRATION_MINUTES * 60 * 1000).toISOString();

    const [insertedVerif] = await db
      .insert(contactVerifications)
      .values({
        consumerProfileId: profile.id,
        tenantId: tenant.id,
        channel: "email",
        targetValue: normalizedEmail,
        codeHash,
        expiresAt,
      })
      .returning({ id: contactVerifications.id });

    // CPF bloqueado recebe a mesma resposta e o mesmo limite de tentativas, mas nenhum e-mail.
    // O envio roda em segundo plano para o tempo de resposta também não diferenciar os casos.
    if (!isEmailLocked(profile, normalizedEmail)) {
      this.sendOtpInBackground(normalizedEmail, tenant.name, code, insertedVerif.id);
    }

    return {
      sent: true,
      maskedEmail: maskEmail(normalizedEmail),
      expiresInSeconds: OTP_EXPIRATION_MINUTES * 60,
    };
  }

  /** Se o envio falhar, apaga o código para a pessoa poder pedir outro sem esperar. */
  private sendOtpInBackground(
    email: string,
    tenantName: string,
    code: string,
    verificationId: string
  ) {
    EmailService.getInstance()
      .sendOtpEmail(email, tenantName, code, OTP_EXPIRATION_MINUTES)
      .catch((err) => {
        console.error("[Captacao] Falha ao enviar código por e-mail:", err);
        return false;
      })
      .then(async (sent) => {
        if (!sent) {
          await db.delete(contactVerifications).where(eq(contactVerifications.id, verificationId));
        }
      })
      .catch((err) => {
        console.error("[Captacao] Falha ao descartar código não enviado:", err);
      });
  }

  async verifyEmailOtp(input: {
    tenantSlug: string;
    cpf: string;
    email: string;
    code: string;
  }) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const cleanCode = input.code.trim();

    const cpfValidation = validateAndCleanCPF(input.cpf);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400);
    }

    const result = await db.transaction(async (tx) => {
      const tenant = await this.getActiveTenantBySlug(tx, input.tenantSlug);
      const settings = await this.getSettingsInTx(tx, tenant.id);

      const [profile] = await tx
        .select()
        .from(consumerProfiles)
        .where(eq(consumerProfiles.document, cpfValidation.cleaned))
        .limit(1);

      if (!profile) {
        throw new AppError(NO_PENDING_CODE_MESSAGE, 400);
      }

      const [customer] = await tx
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.tenantId, tenant.id),
            eq(customers.consumerProfileId, profile.id),
            isNull(customers.deletedAt)
          )
        )
        .limit(1);

      if (!customer) {
        throw new AppError(NO_PENDING_CODE_MESSAGE, 400);
      }

      await lockActiveCustomer(tx, customer.id);

      const [verification] = await tx
        .select()
        .from(contactVerifications)
        .where(
          and(
            eq(contactVerifications.consumerProfileId, profile.id),
            eq(contactVerifications.tenantId, tenant.id),
            eq(contactVerifications.channel, "email"),
            eq(contactVerifications.targetValue, normalizedEmail),
            isNull(contactVerifications.consumedAt)
          )
        )
        .orderBy(desc(contactVerifications.createdAt))
        .limit(1)
        .for("update");

      if (!verification) {
        throw new AppError(NO_PENDING_CODE_MESSAGE, 400);
      }

      const nowIso = new Date().toISOString();
      if (new Date(verification.expiresAt).getTime() <= Date.now()) {
        throw new AppError("Este código expirou. Solicite um novo código de 6 dígitos.", 400);
      }

      if (verification.attempts >= verification.maxAttempts) {
        throw new AppError(
          "Número máximo de tentativas excedido para este código. Solicite um novo.",
          400
        );
      }

      const matches = verifyOtpHash(cleanCode, profile.id, normalizedEmail, verification.codeHash);
      if (!matches) {
        const nextAttempts = verification.attempts + 1;
        await tx
          .update(contactVerifications)
          .set({ attempts: nextAttempts })
          .where(eq(contactVerifications.id, verification.id));

        return {
          invalidCode: true as const,
          remainingAttempts: Math.max(0, verification.maxAttempts - nextAttempts),
        };
      }

      // Só depois do código certo: antes disso, a recusa revelaria que o CPF tem conta.
      if (isEmailLocked(profile, normalizedEmail)) {
        throw new ConflictError(
          "Este CPF já possui um e-mail verificado cadastrado. Para alterá-lo, acesse seu perfil com senha."
        );
      }

      await tx
        .update(contactVerifications)
        .set({ consumedAt: nowIso })
        .where(eq(contactVerifications.id, verification.id));

      await tx
        .update(consumerProfiles)
        .set({
          contactEmail: normalizedEmail,
          emailVerifiedAt: nowIso,
          emailOptIn: true,
          lgpdConsent: true,
          consentDate: profile.consentDate || nowIso,
          updatedAt: nowIso,
        })
        .where(eq(consumerProfiles.id, profile.id));

      const bonusResult = settings.emailCaptureEnabled
        ? await this.grantBonusPointsInTx(tx, {
            tenantId: tenant.id,
            customerId: customer.id,
            consumerProfileId: profile.id,
            bonusType: "email_verified",
            points: settings.emailCaptureBonusPoints,
            transactionSource: "bonus_email",
            loyaltyExpirationDays: tenant.loyaltyExpirationDays || 90,
            requirePurchaseBeforeBonus: settings.requirePurchaseBeforeBonus,
          })
        : {
            awarded: 0,
            alreadyClaimed: false,
            cooldownActive: false,
            requiresPurchaseForBonus: false,
          };

      return {
        invalidCode: false as const,
        tenantId: tenant.id,
        customerId: customer.id,
        maskedEmail: maskEmail(normalizedEmail),
        bonusPointsAwarded: bonusResult.awarded,
        alreadyClaimed: bonusResult.alreadyClaimed,
        requiresPurchaseForBonus: bonusResult.requiresPurchaseForBonus,
      };
    });

    if (result.invalidCode) {
      throw new AppError(
        `Código incorreto. Você ainda tem ${result.remainingAttempts} tentativa(s).`,
        400
      );
    }

    if (result.bonusPointsAwarded > 0) {
      notificacoesService
        .notifyPointsEarned({
          tenantId: result.tenantId,
          customerId: result.customerId,
          pointsEarned: result.bonusPointsAwarded,
        })
        .catch((err) => {
          console.error("[Captacao] Falha ao notificar bônus de e-mail:", err);
        });
    }

    return {
      verified: true,
      maskedEmail: result.maskedEmail,
      bonusPointsAwarded: result.bonusPointsAwarded,
      alreadyClaimed: result.alreadyClaimed,
      requiresPurchaseForBonus: result.requiresPurchaseForBonus,
    };
  }

  // ---------------------------------------------------------------------------
  // Público: Fluxo 2 — Captação de Telefone / WhatsApp com Opt-In LGPD
  // ---------------------------------------------------------------------------

  /** O aceite é dado "neste programa de fidelidade": vale para esta loja, não para as outras.
   * Por isso não liga whatsapp_opt_in no perfil, que vale para todas: só a pessoa, logada, liga. */
  private async saveStoreWhatsappInTx(tx: TxType, customerId: number, phone: string, nowIso: string) {
    await tx
      .update(customers)
      .set({ whatsappPhone: phone, whatsappOptInAt: nowIso, updatedAt: nowIso })
      .where(eq(customers.id, customerId));
  }

  async capturePhone(input: {
    tenantSlug: string;
    cpf: string;
    phone: string;
    whatsappOptIn: boolean;
    smsOptIn?: boolean;
    name?: string;
    lgpdConsent?: boolean;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const normalizedPhone = normalizeBrazilianPhone(input.phone);
    if (!normalizedPhone.isValid) {
      throw new AppError(normalizedPhone.error || "Telefone inválido.", 400);
    }

    if (input.whatsappOptIn !== true) {
      throw new AppError(
        "Para cadastrar seu WhatsApp e receber novidades/pontos, confirme a autorização LGPD.",
        400
      );
    }

    assertLgpdConsent(input.lgpdConsent);

    const result = await db.transaction(async (tx) => {
      const tenant = await this.getActiveTenantBySlug(tx, input.tenantSlug);
      const settings = await this.getSettingsInTx(tx, tenant.id);
      const { profile, customer } = await this.resolveOrCreateCustomerInTx(tx, {
        tenantId: tenant.id,
        cpf: input.cpf,
        name: input.name,
        lgpdConsent: input.lgpdConsent,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      });

      // Nada é gravado e a resposta é a mesma de um cadastro aceito.
      if (isPhoneLocked(profile, customer, normalizedPhone.e164)) {
        return { tenantId: tenant.id, customerId: customer.id, bonusPointsAwarded: 0 };
      }

      const nowIso = new Date().toISOString();
      await tx
        .update(consumerProfiles)
        .set({
          phone: normalizedPhone.e164,
          // Autorizar WhatsApp não autoriza SMS: só grava o que foi informado explicitamente.
          ...(typeof input.smsOptIn === "boolean" ? { smsOptIn: input.smsOptIn } : {}),
          lgpdConsent: true,
          consentDate: profile.consentDate || nowIso,
          updatedAt: nowIso,
        })
        .where(eq(consumerProfiles.id, profile.id));
      await this.saveStoreWhatsappInTx(tx, customer.id, normalizedPhone.e164, nowIso);

      const bonusResult = settings.phoneCaptureEnabled
        ? await this.grantBonusPointsInTx(tx, {
            tenantId: tenant.id,
            customerId: customer.id,
            consumerProfileId: profile.id,
            bonusType: "phone_verified",
            points: settings.phoneCaptureBonusPoints,
            transactionSource: "bonus_phone",
            loyaltyExpirationDays: tenant.loyaltyExpirationDays || 90,
            requirePurchaseBeforeBonus: settings.requirePurchaseBeforeBonus,
          })
        : {
            awarded: 0,
            alreadyClaimed: false,
            cooldownActive: false,
            requiresPurchaseForBonus: false,
          };

      return {
        tenantId: tenant.id,
        customerId: customer.id,
        bonusPointsAwarded: bonusResult.awarded,
      };
    });

    if (result.bonusPointsAwarded > 0) {
      notificacoesService
        .notifyPointsEarned({
          tenantId: result.tenantId,
          customerId: result.customerId,
          pointsEarned: result.bonusPointsAwarded,
        })
        .catch((err) => {
          console.error("[Captacao] Falha ao notificar bônus de WhatsApp:", err);
        });
    }

    return {
      received: true,
      maskedPhone: maskPhone(normalizedPhone.e164),
    };
  }

  // ---------------------------------------------------------------------------
  // Público: Fluxo 3 — Avaliação 1–5 Estrelas via QR Code / Tag NFC na Mesa
  // ---------------------------------------------------------------------------

  async submitReview(input: {
    tenantSlug: string;
    cpf: string;
    rating: number;
    comment?: string;
    phone?: string;
    whatsappOptIn?: boolean;
    name?: string;
    lgpdConsent?: boolean;
    ipAddress?: string;
    userAgent?: string;
  }) {
    assertLgpdConsent(input.lgpdConsent);

    let normalizedPhoneE164: string | null = null;
    if (input.phone?.trim()) {
      const check = normalizeBrazilianPhone(input.phone);
      if (!check.isValid) {
        throw new AppError(check.error || "Telefone inválido.", 400);
      }
      normalizedPhoneE164 = check.e164;
    }

    const result = await db.transaction(async (tx) => {
      const tenant = await this.getActiveTenantBySlug(tx, input.tenantSlug);
      const settings = await this.getSettingsInTx(tx, tenant.id);
      const { profile, customer } = await this.resolveOrCreateCustomerInTx(tx, {
        tenantId: tenant.id,
        cpf: input.cpf,
        name: input.name,
        lgpdConsent: input.lgpdConsent,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      });

      const recentReviewRes = await tx.execute<{ has_recent: boolean }>(sql`
        SELECT EXISTS (
          SELECT 1 FROM tenant_reviews
          WHERE tenant_id = ${tenant.id}
            AND consumer_profile_id = ${profile.id}
            AND created_at >= NOW() - INTERVAL '24 hours'
        ) AS has_recent
      `);

      if (recentReviewRes.rows[0]?.has_recent) {
        throw new AppError(
          "Você já enviou uma avaliação nas últimas 24 horas. Obrigado pelo seu feedback!",
          429
        );
      }

      const nowIso = new Date().toISOString();
      let phoneBonusAwarded = 0;
      let phoneSkippedReason: "OPT_IN_REQUIRED" | null = null;

      if (normalizedPhoneE164) {
        if (!input.whatsappOptIn) {
          phoneSkippedReason = "OPT_IN_REQUIRED";
        } else if (!isPhoneLocked(profile, customer, normalizedPhoneE164)) {
          await tx
            .update(consumerProfiles)
            .set({
              phone: normalizedPhoneE164,
              updatedAt: nowIso,
            })
            .where(eq(consumerProfiles.id, profile.id));
          await this.saveStoreWhatsappInTx(tx, customer.id, normalizedPhoneE164, nowIso);

          if (settings.phoneCaptureEnabled && settings.phoneCaptureBonusPoints > 0) {
            const phoneBonus = await this.grantBonusPointsInTx(tx, {
              tenantId: tenant.id,
              customerId: customer.id,
              consumerProfileId: profile.id,
              bonusType: "phone_verified",
              points: settings.phoneCaptureBonusPoints,
              transactionSource: "bonus_phone",
              loyaltyExpirationDays: tenant.loyaltyExpirationDays || 90,
              requirePurchaseBeforeBonus: settings.requirePurchaseBeforeBonus,
            });
            phoneBonusAwarded = phoneBonus.awarded;
          }
        }
      }

      const reviewBonus = settings.reviewCaptureEnabled
        ? await this.grantBonusPointsInTx(tx, {
            tenantId: tenant.id,
            customerId: customer.id,
            consumerProfileId: profile.id,
            bonusType: "review_submitted",
            points: settings.reviewCaptureBonusPoints,
            transactionSource: "bonus_review",
            loyaltyExpirationDays: tenant.loyaltyExpirationDays || 90,
            reviewCooldownDays: settings.reviewCooldownDays,
            requirePurchaseBeforeBonus: settings.requirePurchaseBeforeBonus,
          })
        : {
            awarded: 0,
            alreadyClaimed: false,
            cooldownActive: false,
            requiresPurchaseForBonus: false,
          };

      const totalBonus = reviewBonus.awarded + phoneBonusAwarded;

      const [reviewRow] = await tx
        .insert(tenantReviews)
        .values({
          tenantId: tenant.id,
          customerId: customer.id,
          consumerProfileId: profile.id,
          rating: input.rating,
          comment: input.comment?.trim() || null,
          source: "qr_nfc",
          bonusPointsAwarded: reviewBonus.awarded,
        })
        .returning({ id: tenantReviews.id });

      return {
        reviewId: reviewRow.id,
        tenantId: tenant.id,
        customerId: customer.id,
        rating: input.rating,
        reviewBonusAwarded: reviewBonus.awarded,
        totalBonusAwarded: totalBonus,
        cooldownActive: reviewBonus.cooldownActive,
        requiresPurchaseForBonus: reviewBonus.requiresPurchaseForBonus,
        phoneSkippedReason,
      };
    });

    if (result.totalBonusAwarded > 0) {
      notificacoesService
        .notifyPointsEarned({
          tenantId: result.tenantId,
          customerId: result.customerId,
          pointsEarned: result.totalBonusAwarded,
        })
        .catch((err) => {
          console.error("[Captacao] Falha ao notificar bônus de avaliação:", err);
        });
    }

    // Só o bônus da avaliação: informar o do telefone revelaria se o CPF tem conta.
    return {
      reviewId: result.reviewId,
      rating: result.rating,
      bonusPointsAwarded: result.reviewBonusAwarded,
      cooldownActive: result.cooldownActive,
      requiresPurchaseForBonus: result.requiresPurchaseForBonus,
      phoneSkippedReason: result.phoneSkippedReason,
    };
  }
}

export const captacaoService = new CaptacaoService();
