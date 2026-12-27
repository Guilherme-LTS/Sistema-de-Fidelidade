import { and, asc, desc, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import {
  auditLogs,
  cashbackLedger,
  cashbackLots,
  cashbackRedemptionItems,
  cashbackRedemptions,
  consumerProfiles,
  contactVerifications,
  customers,
  tenantCashbackSettings,
  tenants,
  transactions,
} from "../../infra/database/schema.js";
import { EmailService } from "../../infra/email/email.service.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors/app-error.js";
import { validateAndCleanCPF } from "../../shared/validators/cpf.js";
import { generateNumericOtp, hashOtpCode, maskEmail, verifyOtpHash } from "../captacao/otp.utils.js";
import { notificacoesService } from "../notificacoes/notificacoes.service.js";
import {
  calculateCashbackEarn,
  calculatePointsFromNetCents,
  calculateRedemptionCap,
  DEFAULT_CASHBACK_SETTINGS,
  formatCentsBrl,
  type CashbackSettingsDto,
} from "./cashback.calculator.js";

const PIN_EXPIRATION_MINUTES = 5;
const PIN_RESEND_COOLDOWN_SECONDS = 60;
const PIN_MAX_PER_HOUR = 5;
const EXPIRED_RESTORE_GRACE_DAYS = 7;

type TxType = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ProcessCashbackOrderInput {
  tenantId: string;
  operatorId?: string;
  authUserId?: string;
  document: string;
  grossOrderCents: number;
  redeemCents?: number;
  earnBenefit?: "cashback" | "points";
  externalOrderRef?: string | null;
  idempotencyKey?: string | null;
  pinCode?: string | null;
  nome?: string;
  lgpdConsentimento?: boolean;
  ipAddress?: string;
  skipNotifications?: boolean;
}

export interface ProcessCashbackOrderResult {
  idempotentReplay: boolean;
  redemptionId: string | null;
  lotId: string | null;
  transactionId: number | null;
  grossOrderCents: number;
  redeemedCents: number;
  netPaidCents: number;
  cashbackEarnedCents: number;
  pointsEarned: number;
  availableBalanceAfterCents: number;
  pendingBalanceAfterCents: number;
  customer: {
    id: number;
    nome: string | null;
    document: string;
  };
  pinVerified: boolean;
}

export interface ListLedgerParams {
  page: number;
  limit: number;
  entryType?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
}

function mapSettingsRow(row: typeof tenantCashbackSettings.$inferSelect | undefined | null): CashbackSettingsDto {
  if (!row) {
    return { ...DEFAULT_CASHBACK_SETTINGS };
  }
  return {
    rateBps: row.rateBps,
    minPurchaseCents: row.minPurchaseCents,
    gracePeriodDays: row.gracePeriodDays,
    expirationDays: row.expirationDays,
    minRedemptionCents: row.minRedemptionCents,
    minOrderForRedemptionCents: row.minOrderForRedemptionCents,
    maxRedemptionPercentBps: row.maxRedemptionPercentBps,
    earnOnRedemptionOrder: row.earnOnRedemptionOrder,
    hybridEarnMode: row.hybridEarnMode,
    allowCombinedRedemption: row.allowCombinedRedemption,
    requirePinAboveCents: row.requirePinAboveCents,
    expiringReminderDays: row.expiringReminderDays,
    regulationNotes: row.regulationNotes,
  };
}

export class CashbackService {
  // ---------------------------------------------------------------------------
  // Configurações do Estabelecimento
  // ---------------------------------------------------------------------------

  async getSettings(tenantId: string): Promise<
    CashbackSettingsDto & { loyaltyEnabled: boolean; cashbackEnabled: boolean }
  > {
    const [tenant, settingsRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, tenantId),
        columns: { loyaltyEnabled: true, cashbackEnabled: true },
      }),
      db.query.tenantCashbackSettings.findFirst({
        where: eq(tenantCashbackSettings.tenantId, tenantId),
      }),
    ]);

    if (!tenant) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    return {
      ...mapSettingsRow(settingsRow),
      loyaltyEnabled: tenant.loyaltyEnabled,
      cashbackEnabled: tenant.cashbackEnabled,
    };
  }

  async updateSettings(
    tenantId: string,
    input: CashbackSettingsDto,
    operatorId?: string,
    ipAddress?: string
  ): Promise<CashbackSettingsDto> {
    const nowIso = new Date().toISOString();

    await db
      .insert(tenantCashbackSettings)
      .values({
        tenantId,
        rateBps: input.rateBps,
        minPurchaseCents: input.minPurchaseCents,
        gracePeriodDays: input.gracePeriodDays,
        expirationDays: input.expirationDays,
        minRedemptionCents: input.minRedemptionCents,
        minOrderForRedemptionCents: input.minOrderForRedemptionCents,
        maxRedemptionPercentBps: input.maxRedemptionPercentBps,
        earnOnRedemptionOrder: input.earnOnRedemptionOrder,
        hybridEarnMode: input.hybridEarnMode,
        allowCombinedRedemption: input.allowCombinedRedemption,
        requirePinAboveCents: input.requirePinAboveCents,
        expiringReminderDays: input.expiringReminderDays,
        regulationNotes: input.regulationNotes?.trim() ? input.regulationNotes.trim() : null,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: tenantCashbackSettings.tenantId,
        set: {
          rateBps: input.rateBps,
          minPurchaseCents: input.minPurchaseCents,
          gracePeriodDays: input.gracePeriodDays,
          expirationDays: input.expirationDays,
          minRedemptionCents: input.minRedemptionCents,
          minOrderForRedemptionCents: input.minOrderForRedemptionCents,
          maxRedemptionPercentBps: input.maxRedemptionPercentBps,
          earnOnRedemptionOrder: input.earnOnRedemptionOrder,
          hybridEarnMode: input.hybridEarnMode,
          allowCombinedRedemption: input.allowCombinedRedemption,
          requirePinAboveCents: input.requirePinAboveCents,
          expiringReminderDays: input.expiringReminderDays,
          regulationNotes: input.regulationNotes?.trim() ? input.regulationNotes.trim() : null,
          updatedAt: nowIso,
        },
      });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "UPDATE_CASHBACK_CONFIG",
      entityType: "CASHBACK_CONFIG",
      entityId: tenantId,
      metadata: {
        rateBps: input.rateBps,
        gracePeriodDays: input.gracePeriodDays,
        expirationDays: input.expirationDays,
        minRedemptionCents: input.minRedemptionCents,
        maxRedemptionPercentBps: input.maxRedemptionPercentBps,
        earnOnRedemptionOrder: input.earnOnRedemptionOrder,
        hybridEarnMode: input.hybridEarnMode,
        requirePinAboveCents: input.requirePinAboveCents,
      },
      ipAddress,
    });

    return input;
  }

  // ---------------------------------------------------------------------------
  // Helpers Transacionais de Saldo
  // ---------------------------------------------------------------------------

  private async getBalancesInTx(tx: TxType, tenantId: string, customerId: number, nowIso: string) {
    const res = await tx.execute<{
      available_cents: number;
      pending_cents: number;
      active_total_cents: number;
    }>(sql`
      SELECT
        COALESCE(SUM(CASE
          WHEN available_at <= ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
          THEN remaining_cents ELSE 0
        END), 0)::int AS available_cents,
        COALESCE(SUM(CASE
          WHEN available_at > ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
          THEN remaining_cents ELSE 0
        END), 0)::int AS pending_cents,
        COALESCE(SUM(CASE
          WHEN expires_at > ${nowIso}::timestamptz
          THEN remaining_cents ELSE 0
        END), 0)::int AS active_total_cents
      FROM cashback_lots
      WHERE tenant_id = ${tenantId}
        AND customer_id = ${customerId}
        AND status = 'active'
        AND remaining_cents > 0
    `);

    const row = res.rows[0];
    return {
      availableCents: Number(row?.available_cents || 0),
      pendingCents: Number(row?.pending_cents || 0),
      activeTotalCents: Number(row?.active_total_cents || 0),
    };
  }

  private async deductFifoInTx(
    tx: TxType,
    tenantId: string,
    customerId: number,
    amountToDeductCents: number,
    nowIso: string
  ) {
    const eligibleLots = await tx
      .select()
      .from(cashbackLots)
      .where(
        and(
          eq(cashbackLots.tenantId, tenantId),
          eq(cashbackLots.customerId, customerId),
          eq(cashbackLots.status, "active"),
          lte(cashbackLots.availableAt, nowIso),
          sql`${cashbackLots.expiresAt} > ${nowIso}::timestamptz`,
          sql`${cashbackLots.remainingCents} > 0`
        )
      )
      .orderBy(asc(cashbackLots.expiresAt), asc(cashbackLots.createdAt));

    let remainingToDeduct = amountToDeductCents;
    const consumedItems: Array<{ lotId: string; deductedCents: number }> = [];

    for (const lot of eligibleLots) {
      if (remainingToDeduct <= 0) break;
      const deducted = Math.min(remainingToDeduct, lot.remainingCents);
      const nextRemaining = lot.remainingCents - deducted;

      await tx
        .update(cashbackLots)
        .set({
          remainingCents: nextRemaining,
          status: nextRemaining === 0 ? "consumed" : "active",
          updatedAt: nowIso,
        })
        .where(eq(cashbackLots.id, lot.id));

      consumedItems.push({ lotId: lot.id, deductedCents: deducted });
      remainingToDeduct -= deducted;
    }

    if (remainingToDeduct > 0) {
      throw new AppError("Saldo de cashback disponível insuficiente para concluir o resgate.", 400);
    }

    return consumedItems;
  }

  private async resolveOrCreateCustomerInTx(
    tx: TxType,
    params: {
      tenantId: string;
      cleanedCpf: string;
      nome?: string;
      lgpdConsentimento?: boolean;
      operatorId?: string;
    }
  ) {
    const nowIso = new Date().toISOString();
    const validOperatorId =
      params.operatorId && params.operatorId !== "SISTEMA" ? params.operatorId : null;

    let [profile] = await tx
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, params.cleanedCpf))
      .limit(1);

    if (!profile) {
      if (params.lgpdConsentimento !== true) {
        throw new AppError(
          "Cliente não encontrado na base. Para cadastrá-lo, é necessário o aceite da LGPD.",
          400
        );
      }

      const [createdProfile] = await tx
        .insert(consumerProfiles)
        .values({
          document: params.cleanedCpf,
          name: params.nome?.trim() || null,
          lgpdConsent: true,
          consentDate: nowIso,
          consentOperatorId: validOperatorId,
        })
        .onConflictDoNothing({ target: consumerProfiles.document })
        .returning();

      if (createdProfile) {
        profile = createdProfile;
      } else {
        const [retried] = await tx
          .select()
          .from(consumerProfiles)
          .where(eq(consumerProfiles.document, params.cleanedCpf))
          .limit(1);
        profile = retried;
      }
    } else if ((!profile.name || !profile.name.trim()) && params.nome?.trim()) {
      const [updatedProfile] = await tx
        .update(consumerProfiles)
        .set({ name: params.nome.trim(), updatedAt: nowIso })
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
        const [retried] = await tx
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
        customer = retried;
      }
    }

    // Lock exclusivo no cliente para serializar débitos/créditos concorrentes
    await tx.execute(sql`SELECT id FROM customers WHERE id = ${customer.id} FOR UPDATE`);

    return { profile, customer };
  }

  private async resolveConsumerEmail(profile: {
    authUserId: string | null;
    contactEmail: string | null;
  }): Promise<string | null> {
    if (profile.contactEmail) return profile.contactEmail;
    if (!profile.authUserId) return null;
    try {
      const res = await db.execute<{ email: string | null }>(
        sql`SELECT email FROM auth.users WHERE id = ${profile.authUserId}::uuid LIMIT 1`
      );
      return res.rows[0]?.email || null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Consulta de Carteira do Cliente (Balcão)
  // ---------------------------------------------------------------------------

  async getCustomerWallet(tenantId: string, cpf: string) {
    const cpfValidation = validateAndCleanCPF(cpf);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400);
    }

    const [tenant, settingsRow] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, tenantId),
        columns: {
          loyaltyEnabled: true,
          cashbackEnabled: true,
          pointsConversionReal: true,
          pointName: true,
        },
      }),
      db.query.tenantCashbackSettings.findFirst({
        where: eq(tenantCashbackSettings.tenantId, tenantId),
      }),
    ]);

    if (!tenant) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    const settings = mapSettingsRow(settingsRow);
    const modules = {
      loyaltyEnabled: tenant.loyaltyEnabled,
      cashbackEnabled: tenant.cashbackEnabled,
      pointsConversionReal: Number(tenant.pointsConversionReal || 1),
      pointName: tenant.pointName || "pontos",
    };

    const [profile] = await db
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, cpfValidation.cleaned))
      .limit(1);

    if (!profile) {
      return {
        status: "not_found" as const,
        customer: null,
        hasVerifiedEmail: false,
        maskedEmail: null,
        availableCents: 0,
        pendingCents: 0,
        expiringSoonCents: 0,
        nextExpirationAt: null,
        pointsAvailable: 0,
        pointsPending: 0,
        activeLots: [],
        modules,
        settings,
      };
    }

    const [customer] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, tenantId),
          eq(customers.consumerProfileId, profile.id),
          isNull(customers.deletedAt)
        )
      )
      .limit(1);

    const verifiedEmail =
      (profile.contactEmail && profile.emailVerifiedAt) || profile.authUserId
        ? await this.resolveConsumerEmail(profile)
        : null;

    if (!customer) {
      return {
        status: "global_only" as const,
        customer: {
          id: null,
          nome: profile.name,
          document: profile.document,
        },
        hasVerifiedEmail: Boolean(verifiedEmail),
        maskedEmail: verifiedEmail ? maskEmail(verifiedEmail) : null,
        availableCents: 0,
        pendingCents: 0,
        expiringSoonCents: 0,
        nextExpirationAt: null,
        pointsAvailable: 0,
        pointsPending: 0,
        activeLots: [],
        modules,
        settings,
      };
    }

    const nowIso = new Date().toISOString();
    const reminderDays = settings.expiringReminderDays || 7;
    const expiringCutoffIso = new Date(Date.now() + reminderDays * 24 * 60 * 60 * 1000).toISOString();

    const [lots, summaryRes, pointsRes] = await Promise.all([
      db
        .select({
          id: cashbackLots.id,
          source: cashbackLots.source,
          amountCents: cashbackLots.amountCents,
          remainingCents: cashbackLots.remainingCents,
          availableAt: cashbackLots.availableAt,
          expiresAt: cashbackLots.expiresAt,
          createdAt: cashbackLots.createdAt,
        })
        .from(cashbackLots)
        .where(
          and(
            eq(cashbackLots.tenantId, tenantId),
            eq(cashbackLots.customerId, customer.id),
            eq(cashbackLots.status, "active"),
            sql`${cashbackLots.expiresAt} > ${nowIso}::timestamptz`,
            sql`${cashbackLots.remainingCents} > 0`
          )
        )
        .orderBy(asc(cashbackLots.expiresAt)),
      db.execute<{
        available_cents: number;
        pending_cents: number;
        expiring_soon_cents: number;
        next_expiration_at: string | null;
      }>(sql`
        SELECT
          COALESCE(SUM(CASE
            WHEN available_at <= ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
            THEN remaining_cents ELSE 0
          END), 0)::int AS available_cents,
          COALESCE(SUM(CASE
            WHEN available_at > ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
            THEN remaining_cents ELSE 0
          END), 0)::int AS pending_cents,
          COALESCE(SUM(CASE
            WHEN available_at <= ${nowIso}::timestamptz
              AND expires_at > ${nowIso}::timestamptz
              AND expires_at <= ${expiringCutoffIso}::timestamptz
            THEN remaining_cents ELSE 0
          END), 0)::int AS expiring_soon_cents,
          MIN(CASE
            WHEN available_at <= ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
            THEN expires_at ELSE NULL
          END) AS next_expiration_at
        FROM cashback_lots
        WHERE tenant_id = ${tenantId}
          AND customer_id = ${customer.id}
          AND status = 'active'
          AND remaining_cents > 0
      `),
      db.execute<{ points_available: number; points_pending: number }>(sql`
        SELECT
          COALESCE(SUM(CASE
            WHEN available_at <= ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
            THEN remaining_points ELSE 0
          END), 0)::int AS points_available,
          COALESCE(SUM(CASE
            WHEN available_at > ${nowIso}::timestamptz AND expires_at > ${nowIso}::timestamptz
            THEN remaining_points ELSE 0
          END), 0)::int AS points_pending
        FROM transactions
        WHERE tenant_id = ${tenantId}
          AND customer_id = ${customer.id}
          AND status = 'active'
          AND remaining_points > 0
      `),
    ]);

    const summary = summaryRes.rows[0];
    return {
      status: "local" as const,
      customer: {
        id: customer.id,
        nome: profile.name,
        document: profile.document,
      },
      hasVerifiedEmail: Boolean(verifiedEmail),
      maskedEmail: verifiedEmail ? maskEmail(verifiedEmail) : null,
      availableCents: Number(summary?.available_cents || 0),
      pendingCents: Number(summary?.pending_cents || 0),
      expiringSoonCents: Number(summary?.expiring_soon_cents || 0),
      nextExpirationAt: summary?.next_expiration_at || null,
      pointsAvailable: Number(pointsRes.rows[0]?.points_available || 0),
      pointsPending: Number(pointsRes.rows[0]?.points_pending || 0),
      activeLots: lots,
      modules,
      settings,
    };
  }

  // ---------------------------------------------------------------------------
  // PIN OTP Opcional para Resgates de Alto Valor
  // ---------------------------------------------------------------------------

  async requestRedemptionPin(tenantId: string, cpf: string) {
    const cpfValidation = validateAndCleanCPF(cpf);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400);
    }

    const [tenant, profile] = await Promise.all([
      db.query.tenants.findFirst({
        where: eq(tenants.id, tenantId),
        columns: { name: true },
      }),
      db.query.consumerProfiles.findFirst({
        where: eq(consumerProfiles.document, cpfValidation.cleaned),
      }),
    ]);

    if (!tenant || !profile) {
      throw new NotFoundError("Cliente ou estabelecimento não encontrado.");
    }

    const targetEmail =
      (profile.contactEmail && profile.emailVerifiedAt) || profile.authUserId
        ? await this.resolveConsumerEmail(profile)
        : null;

    if (!targetEmail) {
      throw new AppError(
        "Este cliente não possui e-mail verificado para receber o código de confirmação de resgate.",
        400
      );
    }

    const normalizedEmail = targetEmail.trim().toLowerCase();
    const cooldownMs = Date.now() - PIN_RESEND_COOLDOWN_SECONDS * 1000;
    const hourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    const recent = await db
      .select({ createdAt: contactVerifications.createdAt })
      .from(contactVerifications)
      .where(
        and(
          eq(contactVerifications.consumerProfileId, profile.id),
          eq(contactVerifications.tenantId, tenantId),
          eq(contactVerifications.channel, "cashback_pin"),
          gte(contactVerifications.createdAt, hourAgoIso)
        )
      )
      .orderBy(desc(contactVerifications.createdAt));

    if (recent.length >= PIN_MAX_PER_HOUR) {
      throw new AppError("Limite de envio de PIN atingido nesta hora. Tente novamente mais tarde.", 429);
    }

    if (recent[0] && new Date(recent[0].createdAt).getTime() >= cooldownMs) {
      throw new AppError(
        `Aguarde ${PIN_RESEND_COOLDOWN_SECONDS} segundos para solicitar outro PIN.`,
        429
      );
    }

    const code = generateNumericOtp(6);
    const codeHash = hashOtpCode(code, profile.id, normalizedEmail);
    const expiresAt = new Date(Date.now() + PIN_EXPIRATION_MINUTES * 60 * 1000).toISOString();

    const [inserted] = await db
      .insert(contactVerifications)
      .values({
        consumerProfileId: profile.id,
        tenantId,
        channel: "cashback_pin",
        targetValue: normalizedEmail,
        codeHash,
        expiresAt,
      })
      .returning({ id: contactVerifications.id });

    const sent = await EmailService.getInstance().sendOtpEmail(
      normalizedEmail,
      tenant.name,
      code,
      PIN_EXPIRATION_MINUTES
    );

    if (!sent) {
      await db.delete(contactVerifications).where(eq(contactVerifications.id, inserted.id));
      throw new AppError("Falha ao enviar o PIN de confirmação por e-mail.", 502);
    }

    return {
      sent: true,
      maskedEmail: maskEmail(normalizedEmail),
      expiresInSeconds: PIN_EXPIRATION_MINUTES * 60,
    };
  }

  private async verifyAndConsumePinInTx(
    tx: TxType,
    tenantId: string,
    profile: { id: string; contactEmail: string | null; authUserId: string | null; emailVerifiedAt: string | null },
    pinCode: string
  ) {
    const targetEmail =
      (profile.contactEmail && profile.emailVerifiedAt) || profile.authUserId
        ? await this.resolveConsumerEmail(profile)
        : null;

    if (!targetEmail) {
      throw new AppError(
        "Cliente sem e-mail verificado. Não é possível validar o PIN para resgates acima do limite configurado.",
        400
      );
    }

    const normalizedEmail = targetEmail.trim().toLowerCase();
    // Lê sem FOR UPDATE primeiro para evitar deadlock caso o PIN seja inválido e precisemos
    // incrementar `attempts` fora da transação (garantindo que o contador persista após rollback).
    const [verification] = await tx
      .select()
      .from(contactVerifications)
      .where(
        and(
          eq(contactVerifications.consumerProfileId, profile.id),
          eq(contactVerifications.tenantId, tenantId),
          eq(contactVerifications.channel, "cashback_pin"),
          eq(contactVerifications.targetValue, normalizedEmail),
          isNull(contactVerifications.consumedAt)
        )
      )
      .orderBy(desc(contactVerifications.createdAt))
      .limit(1);

    if (!verification) {
      throw new AppError("Nenhum PIN pendente encontrado. Envie um código ao cliente antes de resgatar.", 400);
    }

    if (new Date(verification.expiresAt).getTime() <= Date.now()) {
      throw new AppError("O PIN expirou. Solicite um novo código.", 400);
    }

    if (verification.attempts >= verification.maxAttempts) {
      throw new AppError("Número máximo de tentativas excedido. Solicite um novo PIN.", 400);
    }

    const valid = verifyOtpHash(pinCode.trim(), profile.id, normalizedEmail, verification.codeHash);
    if (!valid) {
      // Atualiza no `db` standalone (fora de `tx`) para que throwing INVALID_PIN não reverta o contador.
      await db
        .update(contactVerifications)
        .set({ attempts: sql`${contactVerifications.attempts} + 1` })
        .where(
          and(
            eq(contactVerifications.id, verification.id),
            isNull(contactVerifications.consumedAt),
            lt(contactVerifications.attempts, verification.maxAttempts)
          )
        );
      return false;
    }

    // PIN válido: agora trava a linha dentro de `tx` e revalida antes de consumir atomicamente.
    const [lockedVerification] = await tx
      .select()
      .from(contactVerifications)
      .where(
        and(
          eq(contactVerifications.id, verification.id),
          isNull(contactVerifications.consumedAt)
        )
      )
      .limit(1)
      .for("update");

    if (!lockedVerification) {
      throw new AppError("Nenhum PIN pendente encontrado. Envie um código ao cliente antes de resgatar.", 400);
    }

    if (new Date(lockedVerification.expiresAt).getTime() <= Date.now()) {
      throw new AppError("O PIN expirou. Solicite um novo código.", 400);
    }

    if (lockedVerification.attempts >= lockedVerification.maxAttempts) {
      throw new AppError("Número máximo de tentativas excedido. Solicite um novo PIN.", 400);
    }

    await tx
      .update(contactVerifications)
      .set({ consumedAt: new Date().toISOString() })
      .where(eq(contactVerifications.id, lockedVerification.id));

    return true;
  }

  // ---------------------------------------------------------------------------
  // Orquestrador ACID de Pedido no Balcão (Resgate + Acúmulo Híbrido)
  // ---------------------------------------------------------------------------

  private async processOrderCoreInTx(
    tx: TxType,
    input: ProcessCashbackOrderInput
  ): Promise<{ pinInvalid: boolean; result: ProcessCashbackOrderResult | null }> {
    const redeemCents = input.redeemCents ?? 0;
    const cpfValidation = validateAndCleanCPF(input.document);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400);
    }
    const cleanedCpf = cpfValidation.cleaned;
    const rawKey = input.idempotencyKey?.trim() || null;
    const earnIdempotencyKey = rawKey ? `${rawKey}:earn` : null;
    const redeemIdempotencyKey = rawKey ? `${rawKey}:redeem` : null;
    const pointsIdempotencyKey = rawKey ? `${rawKey}:points` : null;
    const validOperatorId =
      input.operatorId && input.operatorId !== "SISTEMA" ? input.operatorId : null;

    const [tenant, settingsRow] = await Promise.all([
      tx.query.tenants.findFirst({
        where: eq(tenants.id, input.tenantId),
        columns: {
          id: true,
          loyaltyEnabled: true,
          cashbackEnabled: true,
          pointsConversionReal: true,
          loyaltyGracePeriodDays: true,
          loyaltyExpirationDays: true,
        },
      }),
      tx.query.tenantCashbackSettings.findFirst({
        where: eq(tenantCashbackSettings.tenantId, input.tenantId),
      }),
    ]);

    if (!tenant) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    const settings = mapSettingsRow(settingsRow);
    const { profile, customer } = await this.resolveOrCreateCustomerInTx(tx, {
      tenantId: input.tenantId,
      cleanedCpf,
      nome: input.nome,
      lgpdConsentimento: input.lgpdConsentimento,
      operatorId: input.authUserId,
    });

    const now = new Date();
    const nowIso = now.toISOString();

    // Checagem de idempotência após adquirir lock no cliente (serializa replays simultâneos)
    if (rawKey) {
      const [existingRedemption, existingLot, existingPointsTx] = await Promise.all([
        tx.query.cashbackRedemptions.findFirst({
          where: and(
            eq(cashbackRedemptions.tenantId, input.tenantId),
            eq(cashbackRedemptions.idempotencyKey, redeemIdempotencyKey!)
          ),
        }),
        tx.query.cashbackLots.findFirst({
          where: and(
            eq(cashbackLots.tenantId, input.tenantId),
            eq(cashbackLots.idempotencyKey, earnIdempotencyKey!)
          ),
        }),
        tx.query.transactions.findFirst({
          where: and(
            eq(transactions.tenantId, input.tenantId),
            eq(transactions.idempotencyKey, pointsIdempotencyKey!)
          ),
        }),
      ]);

      if (existingRedemption || existingLot || existingPointsTx) {
        const balances = await this.getBalancesInTx(tx, input.tenantId, customer.id, nowIso);
        return {
          pinInvalid: false,
          result: {
            idempotentReplay: true,
            redemptionId: existingRedemption?.id || null,
            lotId: existingLot?.id || null,
            transactionId: existingPointsTx?.id ?? null,
            grossOrderCents:
              existingRedemption?.grossOrderCents ??
              existingLot?.grossOrderCents ??
              existingPointsTx?.amountSpentCents ??
              input.grossOrderCents,
            redeemedCents: existingRedemption?.redeemedCents ?? 0,
            netPaidCents:
              existingRedemption?.netPaidCents ??
              existingLot?.netOrderCents ??
              existingPointsTx?.amountSpentCents ??
              input.grossOrderCents,
            cashbackEarnedCents: existingLot?.amountCents ?? 0,
            pointsEarned: existingPointsTx?.pointsEarned ?? 0,
            availableBalanceAfterCents: balances.availableCents,
            pendingBalanceAfterCents: balances.pendingCents,
            customer: {
              id: customer.id,
              nome: profile.name,
              document: profile.document,
            },
            pinVerified: existingRedemption?.pinVerified ?? false,
          } satisfies ProcessCashbackOrderResult,
        };
      }
    }

    // Determinar quais benefícios acumular com base nos flags do tenant e modo híbrido
    let shouldEarnCashback = tenant.cashbackEnabled;
    let shouldEarnPoints = tenant.loyaltyEnabled;

    if (tenant.cashbackEnabled && tenant.loyaltyEnabled && settings.hybridEarnMode === "choose_at_checkout") {
      const chosen = input.earnBenefit || "cashback";
      shouldEarnCashback = chosen === "cashback";
      shouldEarnPoints = chosen === "points";
    }

    if (redeemCents === 0 && !shouldEarnCashback && !shouldEarnPoints) {
      throw new AppError(
        "Nenhum programa de benefícios está ativo para novos lançamentos neste estabelecimento.",
        403,
        "PROGRAM_DISABLED"
      );
    }

    let redemptionId: string | null = null;
    let pinVerified = false;
    let balanceAfterRedeem: number | null = null;

    // 1. Processar Resgate de Cashback (permitido mesmo se cashbackEnabled=false para compliance CDC)
    if (redeemCents > 0) {
      const balancesBefore = await this.getBalancesInTx(tx, input.tenantId, customer.id, nowIso);
      const cap = calculateRedemptionCap(input.grossOrderCents, balancesBefore.availableCents, settings);

      if (!cap.eligible) {
        throw new AppError(cap.reason || "Resgate de cashback não elegível para este pedido.", 400);
      }

      if (redeemCents < settings.minRedemptionCents) {
        throw new AppError(
          `O valor mínimo de resgate é ${formatCentsBrl(settings.minRedemptionCents)}.`,
          400
        );
      }

      if (redeemCents > cap.maxAllowedCents) {
        throw new AppError(
          `O máximo permitido para resgate neste pedido é ${formatCentsBrl(cap.maxAllowedCents)}.`,
          400
        );
      }

      if (settings.requirePinAboveCents !== null && redeemCents >= settings.requirePinAboveCents) {
        if (!input.pinCode || input.pinCode.trim().length < 4) {
          throw new AppError(
            `Resgates a partir de ${formatCentsBrl(settings.requirePinAboveCents)} exigem confirmação por PIN enviado ao e-mail do cliente.`,
            400,
            "PIN_REQUIRED"
          );
        }

        const verified = await this.verifyAndConsumePinInTx(tx, input.tenantId, profile, input.pinCode);
        if (!verified) {
          return { pinInvalid: true, result: null };
        }
        pinVerified = true;
      }

      const consumedItems = await this.deductFifoInTx(tx, input.tenantId, customer.id, redeemCents, nowIso);
      const netPaidForRedemption = input.grossOrderCents - redeemCents;

      const [redemption] = await tx
        .insert(cashbackRedemptions)
        .values({
          tenantId: input.tenantId,
          customerId: customer.id,
          grossOrderCents: input.grossOrderCents,
          redeemedCents: redeemCents,
          netPaidCents: netPaidForRedemption,
          status: "completed",
          externalOrderRef: input.externalOrderRef?.trim() || null,
          idempotencyKey: redeemIdempotencyKey,
          operatorId: validOperatorId,
          pinVerified,
        })
        .returning();

      redemptionId = redemption.id;

      if (consumedItems.length > 0) {
        await tx.insert(cashbackRedemptionItems).values(
          consumedItems.map((item) => ({
            tenantId: input.tenantId,
            redemptionId: redemption.id,
            lotId: item.lotId,
            deductedCents: item.deductedCents,
          }))
        );
      }

      balanceAfterRedeem = Math.max(0, balancesBefore.activeTotalCents - redeemCents);

      await tx.insert(cashbackLedger).values({
        tenantId: input.tenantId,
        customerId: customer.id,
        entryType: "DEBIT_REDEMPTION",
        deltaCents: -redeemCents,
        balanceAfterCents: balanceAfterRedeem,
        redemptionId: redemption.id,
        reason: `Resgate no pedido ${formatCentsBrl(input.grossOrderCents)}`,
        operatorId: validOperatorId,
        idempotencyKey: redeemIdempotencyKey,
        metadata: {
          grossOrderCents: input.grossOrderCents,
          redeemedCents: redeemCents,
          netPaidCents: netPaidForRedemption,
          pinVerified,
          externalOrderRef: input.externalOrderRef?.trim() || null,
          lotsConsumed: consumedItems,
        },
      });
    }

    const netPaidCents = input.grossOrderCents - redeemCents;
    const hadRedemption = redeemCents > 0;

    // 2. Acúmulo de Cashback (sobre valor líquido pago, respeitando anti-corrente)
    let lotId: string | null = null;
    let cashbackEarnedCents = 0;

    if (shouldEarnCashback) {
      cashbackEarnedCents = calculateCashbackEarn(netPaidCents, settings, hadRedemption);
      if (cashbackEarnedCents > 0) {
        const availableAtIso = new Date(
          now.getTime() + settings.gracePeriodDays * 24 * 60 * 60 * 1000
        ).toISOString();
        const expiresAtIso = new Date(
          now.getTime() + settings.expirationDays * 24 * 60 * 60 * 1000
        ).toISOString();

        const [lot] = await tx
          .insert(cashbackLots)
          .values({
            tenantId: input.tenantId,
            customerId: customer.id,
            source: "purchase",
            grossOrderCents: input.grossOrderCents,
            netOrderCents: netPaidCents,
            rateBpsApplied: settings.rateBps,
            amountCents: cashbackEarnedCents,
            remainingCents: cashbackEarnedCents,
            status: "active",
            availableAt: availableAtIso,
            expiresAt: expiresAtIso,
            externalOrderRef: input.externalOrderRef?.trim() || null,
            idempotencyKey: earnIdempotencyKey,
            operatorId: validOperatorId,
            metadata: {
              earnOnRedemptionOrder: settings.earnOnRedemptionOrder,
              hadRedemption,
            },
          })
          .returning();

        lotId = lot.id;

        const balancesAfterEarn = await this.getBalancesInTx(tx, input.tenantId, customer.id, nowIso);

        await tx.insert(cashbackLedger).values({
          tenantId: input.tenantId,
          customerId: customer.id,
          entryType: "CREDIT_EARN",
          deltaCents: cashbackEarnedCents,
          balanceAfterCents: balancesAfterEarn.activeTotalCents,
          lotId: lot.id,
          redemptionId,
          reason: hadRedemption
            ? `Cashback sobre valor líquido pago (${formatCentsBrl(netPaidCents)})`
            : `Cashback de compra (${formatCentsBrl(input.grossOrderCents)})`,
          operatorId: validOperatorId,
          idempotencyKey: earnIdempotencyKey,
          metadata: {
            grossOrderCents: input.grossOrderCents,
            netOrderCents: netPaidCents,
            rateBpsApplied: settings.rateBps,
            externalOrderRef: input.externalOrderRef?.trim() || null,
          },
        });
      }
    }

    // 3. Acúmulo Híbrido de Pontos (sobre valor líquido pago)
    let transactionId: number | null = null;
    let pointsEarned = 0;

    if (shouldEarnPoints && netPaidCents > 0) {
      const conversionReal = tenant.pointsConversionReal ? Number(tenant.pointsConversionReal) : 1;
      pointsEarned = calculatePointsFromNetCents(netPaidCents, conversionReal);
      if (pointsEarned > 0) {
        const loyaltyGraceDays = tenant.loyaltyGracePeriodDays || 0;
        const loyaltyExpDays = tenant.loyaltyExpirationDays || 90;
        const [loyaltyTx] = await tx
          .insert(transactions)
          .values({
            customerId: customer.id,
            tenantId: input.tenantId,
            operatorId: validOperatorId,
            amountSpent: (netPaidCents / 100).toFixed(2),
            amountSpentCents: netPaidCents,
            pointsEarned,
            remainingPoints: pointsEarned,
            source: "purchase",
            status: "active",
            availableAt: new Date(now.getTime() + loyaltyGraceDays * 24 * 60 * 60 * 1000).toISOString(),
            expiresAt: new Date(now.getTime() + loyaltyExpDays * 24 * 60 * 60 * 1000).toISOString(),
            externalOrderRef: input.externalOrderRef?.trim() || null,
            idempotencyKey: pointsIdempotencyKey,
          })
          .returning({ id: transactions.id });
        transactionId = loyaltyTx.id;
      }
    }

    const finalBalances = await this.getBalancesInTx(tx, input.tenantId, customer.id, nowIso);

    return {
      pinInvalid: false,
      result: {
        idempotentReplay: false,
        redemptionId,
        lotId,
        transactionId,
        grossOrderCents: input.grossOrderCents,
        redeemedCents: redeemCents,
        netPaidCents,
        cashbackEarnedCents,
        pointsEarned,
        availableBalanceAfterCents: finalBalances.availableCents,
        pendingBalanceAfterCents: finalBalances.pendingCents,
        customer: {
          id: customer.id,
          nome: profile.name,
          document: profile.document,
        },
        pinVerified,
      } satisfies ProcessCashbackOrderResult,
    };
  }

  async processOrderInTx(
    tx: TxType,
    input: ProcessCashbackOrderInput
  ): Promise<ProcessCashbackOrderResult> {
    if (!Number.isInteger(input.grossOrderCents) || input.grossOrderCents <= 0) {
      throw new AppError("O valor da compra deve ser maior que zero.", 400);
    }

    const redeemCents = input.redeemCents ?? 0;
    if (!Number.isInteger(redeemCents) || redeemCents < 0) {
      throw new AppError("O valor de resgate de cashback deve ser um número inteiro não negativo.", 400);
    }

    if (redeemCents > input.grossOrderCents) {
      throw new AppError("O valor resgatado não pode exceder o total da compra.", 400);
    }

    const core = await this.processOrderCoreInTx(tx, input);
    if (core.pinInvalid || !core.result) {
      throw new AppError("PIN de confirmação inválido. Verifique o código informado pelo cliente.", 400, "INVALID_PIN");
    }

    return core.result;
  }

  async processOrder(input: ProcessCashbackOrderInput): Promise<ProcessCashbackOrderResult> {
    if (!Number.isInteger(input.grossOrderCents) || input.grossOrderCents <= 0) {
      throw new AppError("O valor da compra deve ser maior que zero.", 400);
    }

    const redeemCents = input.redeemCents ?? 0;
    if (!Number.isInteger(redeemCents) || redeemCents < 0) {
      throw new AppError("O valor de resgate de cashback deve ser um número inteiro não negativo.", 400);
    }

    if (redeemCents > input.grossOrderCents) {
      throw new AppError("O valor resgatado não pode exceder o total da compra.", 400);
    }

    const core = await db.transaction(async (tx) => {
      return this.processOrderCoreInTx(tx, input);
    });

    if (core.pinInvalid || !core.result) {
      throw new AppError("PIN de confirmação inválido. Verifique o código informado pelo cliente.", 400, "INVALID_PIN");
    }

    const txResult = core.result;

    if (txResult.idempotentReplay) {
      return txResult;
    }

    // Logs de auditoria e notificações (fora da transação ACID)
    if (txResult.redemptionId) {
      await logAuditEvent({
        tenantId: input.tenantId,
        operatorId: input.authUserId,
        action: "CASHBACK_REDEEM",
        entityType: "CASHBACK_REDEMPTION",
        entityId: txResult.redemptionId,
        metadata: {
          clienteId: txResult.customer.id,
          clienteNome: txResult.customer.nome,
          grossOrderCents: txResult.grossOrderCents,
          redeemedCents: txResult.redeemedCents,
          netPaidCents: txResult.netPaidCents,
          pinVerified: txResult.pinVerified,
        },
        ipAddress: input.ipAddress,
      });

      if (!input.skipNotifications) {
        void notificacoesService
          .notifyCashbackRedeemed({
            tenantId: input.tenantId,
            customerId: txResult.customer.id,
            redeemedCents: txResult.redeemedCents,
            netPaidCents: txResult.netPaidCents,
            balanceCents: txResult.availableBalanceAfterCents,
          })
          .catch((err) => console.error("[CashbackService] Falha ao notificar resgate de cashback:", err));
      }
    }

    if (txResult.lotId && txResult.cashbackEarnedCents > 0) {
      await logAuditEvent({
        tenantId: input.tenantId,
        operatorId: input.authUserId,
        action: "CASHBACK_EARN",
        entityType: "CASHBACK_LOT",
        entityId: txResult.lotId,
        metadata: {
          clienteId: txResult.customer.id,
          clienteNome: txResult.customer.nome,
          grossOrderCents: txResult.grossOrderCents,
          netPaidCents: txResult.netPaidCents,
          amountCents: txResult.cashbackEarnedCents,
        },
        ipAddress: input.ipAddress,
      });

      if (!input.skipNotifications) {
        void notificacoesService
          .notifyCashbackEarned({
            tenantId: input.tenantId,
            customerId: txResult.customer.id,
            amountCents: txResult.cashbackEarnedCents,
            balanceCents: txResult.availableBalanceAfterCents + txResult.pendingBalanceAfterCents,
          })
          .catch((err) => console.error("[CashbackService] Falha ao notificar crédito de cashback:", err));
      }
    }

    if (txResult.transactionId && txResult.pointsEarned > 0) {
      await logAuditEvent({
        tenantId: input.tenantId,
        operatorId: input.authUserId,
        action: "ADD_POINTS",
        entityType: "TRANSACTION",
        entityId: String(txResult.transactionId),
        metadata: {
          clienteId: txResult.customer.id,
          clienteNome: txResult.customer.nome,
          pontosGanhos: txResult.pointsEarned,
          valorCompra: txResult.netPaidCents / 100,
          source: "hybrid_cashback_checkout",
        },
        ipAddress: input.ipAddress,
      });

      if (!input.skipNotifications) {
        void notificacoesService
          .notifyPointsEarned({
            tenantId: input.tenantId,
            customerId: txResult.customer.id,
            pointsEarned: txResult.pointsEarned,
          })
          .catch((err) => console.error("[CashbackService] Falha ao notificar pontos híbridos:", err));
      }
    }

    return txResult;
  }

  // ---------------------------------------------------------------------------
  // Estornos Cirúrgicos (Admin Only) & Ajuste Manual
  // ---------------------------------------------------------------------------

  async reverseCreditLotInTx(
    tx: TxType,
    tenantId: string,
    lotId: string,
    reason: string,
    operatorId?: string
  ) {
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      throw new AppError("Informe um motivo válido (mínimo 5 caracteres) para o estorno.", 400);
    }

    const [lotMeta] = await tx
      .select({ id: cashbackLots.id, customerId: cashbackLots.customerId })
      .from(cashbackLots)
      .where(and(eq(cashbackLots.id, lotId), eq(cashbackLots.tenantId, tenantId)))
      .limit(1);

    if (!lotMeta) {
      throw new NotFoundError("Lote de cashback não encontrado neste estabelecimento.");
    }

    await tx.execute(sql`SELECT id FROM customers WHERE id = ${lotMeta.customerId} FOR UPDATE`);

    const [lot] = await tx
      .select()
      .from(cashbackLots)
      .where(and(eq(cashbackLots.id, lotId), eq(cashbackLots.tenantId, tenantId)))
      .for("update");

    if (!lot) {
      throw new NotFoundError("Lote de cashback não encontrado neste estabelecimento.");
    }

    if (lot.status === "reversed") {
      throw new ConflictError("Este lote de cashback já foi estornado anteriormente.");
    }

    if (lot.status === "expired") {
      throw new AppError("Não é possível estornar um lote já expirado.", 400);
    }

    const nowIso = new Date().toISOString();
    const clawbackCents = lot.remainingCents;
    const unrecoveredCents = lot.amountCents - lot.remainingCents;

    await tx
      .update(cashbackLots)
      .set({
        remainingCents: 0,
        status: "reversed",
        updatedAt: nowIso,
        metadata: {
          ...(lot.metadata || {}),
          reversalReason: cleanReason,
          reversedAt: nowIso,
          clawbackCents,
          unrecoveredCents,
        },
      })
      .where(eq(cashbackLots.id, lot.id));

    const balances = await this.getBalancesInTx(tx, tenantId, lot.customerId, nowIso);

    if (clawbackCents > 0) {
      await tx.insert(cashbackLedger).values({
        tenantId,
        customerId: lot.customerId,
        entryType: "DEBIT_REVERSAL_CLAWBACK",
        deltaCents: -clawbackCents,
        balanceAfterCents: balances.activeTotalCents,
        lotId: lot.id,
        reason: cleanReason,
        operatorId: operatorId || null,
        metadata: {
          originalAmountCents: lot.amountCents,
          clawbackCents,
          unrecoveredCents,
        },
      });
    }

    return {
      lotId: lot.id,
      customerId: lot.customerId,
      originalAmountCents: lot.amountCents,
      clawbackCents,
      unrecoveredCents,
      balanceAfterCents: balances.activeTotalCents,
    };
  }

  async reverseCreditLot(
    tenantId: string,
    lotId: string,
    reason: string,
    operatorId?: string,
    ipAddress?: string
  ) {
    const cleanReason = reason.trim();
    const result = await db.transaction(async (tx) => {
      return this.reverseCreditLotInTx(tx, tenantId, lotId, cleanReason, operatorId);
    });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "CASHBACK_REVERSE_LOT",
      entityType: "CASHBACK_LOT",
      entityId: result.lotId,
      metadata: {
        ...result,
        reason: cleanReason,
      },
      ipAddress,
    });

    if (result.clawbackCents > 0) {
      void notificacoesService
        .notifyCashbackReversed({
          tenantId,
          customerId: result.customerId,
          amountCents: result.clawbackCents,
          balanceCents: result.balanceAfterCents,
          kind: "credit_reversal",
          reason: cleanReason,
        })
        .catch((err) => console.error("[CashbackService] Falha ao notificar estorno de lote:", err));
    }

    return result;
  }

  async reverseRedemptionInTx(
    tx: TxType,
    tenantId: string,
    redemptionId: string,
    reason: string,
    operatorId?: string
  ) {
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      throw new AppError("Informe um motivo válido (mínimo 5 caracteres) para o estorno.", 400);
    }

    const [redemptionMeta] = await tx
      .select({ id: cashbackRedemptions.id, customerId: cashbackRedemptions.customerId })
      .from(cashbackRedemptions)
      .where(
        and(
          eq(cashbackRedemptions.id, redemptionId),
          eq(cashbackRedemptions.tenantId, tenantId)
        )
      )
      .limit(1);

    if (!redemptionMeta) {
      throw new NotFoundError("Resgate de cashback não encontrado neste estabelecimento.");
    }

    await tx.execute(sql`SELECT id FROM customers WHERE id = ${redemptionMeta.customerId} FOR UPDATE`);

    const [redemption] = await tx
      .select()
      .from(cashbackRedemptions)
      .where(
        and(
          eq(cashbackRedemptions.id, redemptionId),
          eq(cashbackRedemptions.tenantId, tenantId)
        )
      )
      .for("update");

    if (!redemption) {
      throw new NotFoundError("Resgate de cashback não encontrado neste estabelecimento.");
    }

    if (redemption.status === "reversed") {
      throw new ConflictError("Este resgate de cashback já foi estornado anteriormente.");
    }

    const items = await tx
      .select()
      .from(cashbackRedemptionItems)
      .where(
        and(
          eq(cashbackRedemptionItems.redemptionId, redemption.id),
          eq(cashbackRedemptionItems.tenantId, tenantId)
        )
      );

    const now = new Date();
    const nowIso = now.toISOString();
    const extendedExpirationIso = new Date(
      now.getTime() + EXPIRED_RESTORE_GRACE_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    let extendedLotsCount = 0;
    let actualRestoredCents = 0;

    for (const item of items) {
      const [lot] = await tx
        .select()
        .from(cashbackLots)
        .where(and(eq(cashbackLots.id, item.lotId), eq(cashbackLots.tenantId, tenantId)))
        .for("update");

      if (!lot || lot.status === "reversed") continue;

      const isExpired = new Date(lot.expiresAt).getTime() <= now.getTime();
      if (isExpired) {
        extendedLotsCount += 1;
      }

      const restoredRemaining = Math.min(lot.amountCents, lot.remainingCents + item.deductedCents);
      actualRestoredCents += restoredRemaining - lot.remainingCents;

      await tx
        .update(cashbackLots)
        .set({
          remainingCents: restoredRemaining,
          status: "active",
          expiresAt: isExpired ? extendedExpirationIso : lot.expiresAt,
          updatedAt: nowIso,
        })
        .where(eq(cashbackLots.id, lot.id));
    }

    await tx
      .update(cashbackRedemptions)
      .set({
        status: "reversed",
        reversedAt: nowIso,
        reversalReason: cleanReason,
        updatedAt: nowIso,
      })
      .where(eq(cashbackRedemptions.id, redemption.id));

    const balances = await this.getBalancesInTx(tx, tenantId, redemption.customerId, nowIso);

    if (actualRestoredCents > 0) {
      await tx.insert(cashbackLedger).values({
        tenantId,
        customerId: redemption.customerId,
        entryType: "CREDIT_REVERSAL_RESTORE",
        deltaCents: actualRestoredCents,
        balanceAfterCents: balances.activeTotalCents,
        redemptionId: redemption.id,
        reason: cleanReason,
        operatorId: operatorId || null,
        metadata: {
          restoredCents: actualRestoredCents,
          extendedLotsCount,
          graceDaysApplied: extendedLotsCount > 0 ? EXPIRED_RESTORE_GRACE_DAYS : 0,
        },
      });
    }

    return {
      redemptionId: redemption.id,
      customerId: redemption.customerId,
      restoredCents: actualRestoredCents,
      extendedLotsCount,
      balanceAfterCents: balances.activeTotalCents,
    };
  }

  async reverseRedemption(
    tenantId: string,
    redemptionId: string,
    reason: string,
    operatorId?: string,
    ipAddress?: string
  ) {
    const cleanReason = reason.trim();
    const result = await db.transaction(async (tx) => {
      return this.reverseRedemptionInTx(tx, tenantId, redemptionId, cleanReason, operatorId);
    });

    await logAuditEvent({
      tenantId,
      operatorId,
      action: "CASHBACK_REVERSE_REDEMPTION",
      entityType: "CASHBACK_REDEMPTION",
      entityId: result.redemptionId,
      metadata: {
        ...result,
        reason: cleanReason,
      },
      ipAddress,
    });

    void notificacoesService
      .notifyCashbackReversed({
        tenantId,
        customerId: result.customerId,
        amountCents: result.restoredCents,
        balanceCents: result.balanceAfterCents,
        kind: "redemption_restore",
        reason: cleanReason,
      })
      .catch((err) => console.error("[CashbackService] Falha ao notificar estorno de resgate:", err));

    return result;
  }

  async manualAdjust(
    tenantId: string,
    input: {
      document: string;
      deltaCents: number;
      reason: string;
      operatorId?: string;
      ipAddress?: string;
    }
  ) {
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AppError("Informe uma justificativa obrigatória (mínimo 5 caracteres).", 400);
    }

    if (!Number.isInteger(input.deltaCents) || input.deltaCents === 0) {
      throw new AppError("O valor do ajuste deve ser diferente de zero.", 400);
    }

    const cpfValidation = validateAndCleanCPF(input.document);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400);
    }

    const result = await db.transaction(async (tx) => {
      const [profile] = await tx
        .select()
        .from(consumerProfiles)
        .where(eq(consumerProfiles.document, cpfValidation.cleaned))
        .limit(1);

      if (!profile) {
        throw new NotFoundError("Cliente não encontrado.");
      }

      const [customer] = await tx
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.tenantId, tenantId),
            eq(customers.consumerProfileId, profile.id),
            isNull(customers.deletedAt)
          )
        )
        .limit(1);

      if (!customer) {
        throw new NotFoundError("Cliente não está vinculado a este estabelecimento.");
      }

      await tx.execute(sql`SELECT id FROM customers WHERE id = ${customer.id} FOR UPDATE`);

      const settingsRow = await tx.query.tenantCashbackSettings.findFirst({
        where: eq(tenantCashbackSettings.tenantId, tenantId),
      });
      const settings = mapSettingsRow(settingsRow);
      const now = new Date();
      const nowIso = now.toISOString();

      let lotId: string | null = null;

      if (input.deltaCents > 0) {
        const expiresAtIso = new Date(
          now.getTime() + settings.expirationDays * 24 * 60 * 60 * 1000
        ).toISOString();

        const [lot] = await tx
          .insert(cashbackLots)
          .values({
            tenantId,
            customerId: customer.id,
            source: "manual_adjust",
            grossOrderCents: 0,
            netOrderCents: 0,
            rateBpsApplied: 0,
            amountCents: input.deltaCents,
            remainingCents: input.deltaCents,
            status: "active",
            availableAt: nowIso,
            expiresAt: expiresAtIso,
            operatorId: input.operatorId || null,
            metadata: { reason: cleanReason },
          })
          .returning();

        lotId = lot.id;

        const balances = await this.getBalancesInTx(tx, tenantId, customer.id, nowIso);
        await tx.insert(cashbackLedger).values({
          tenantId,
          customerId: customer.id,
          entryType: "CREDIT_MANUAL_ADJUST",
          deltaCents: input.deltaCents,
          balanceAfterCents: balances.activeTotalCents,
          lotId: lot.id,
          reason: cleanReason,
          operatorId: input.operatorId || null,
        });

        return {
          customerId: customer.id,
          deltaCents: input.deltaCents,
          lotId,
          balanceAfterCents: balances.activeTotalCents,
        };
      }

      const absDebit = Math.abs(input.deltaCents);
      const balancesBefore = await this.getBalancesInTx(tx, tenantId, customer.id, nowIso);
      if (balancesBefore.availableCents < absDebit) {
        throw new AppError(
          `Saldo disponível insuficiente (${formatCentsBrl(balancesBefore.availableCents)}) para debitar ${formatCentsBrl(absDebit)}.`,
          400
        );
      }

      const deducted = await this.deductFifoInTx(tx, tenantId, customer.id, absDebit, nowIso);
      const balancesAfter = await this.getBalancesInTx(tx, tenantId, customer.id, nowIso);

      await tx.insert(cashbackLedger).values({
        tenantId,
        customerId: customer.id,
        entryType: "DEBIT_MANUAL_ADJUST",
        deltaCents: -absDebit,
        balanceAfterCents: balancesAfter.activeTotalCents,
        reason: cleanReason,
        operatorId: input.operatorId || null,
        metadata: { lotsConsumed: deducted },
      });

      return {
        customerId: customer.id,
        deltaCents: -absDebit,
        lotId: null,
        balanceAfterCents: balancesAfter.activeTotalCents,
      };
    });

    await logAuditEvent({
      tenantId,
      operatorId: input.operatorId,
      action: "CASHBACK_MANUAL_ADJUST",
      entityType: "CUSTOMER",
      entityId: String(result.customerId),
      metadata: {
        ...result,
        reason: cleanReason,
      },
      ipAddress: input.ipAddress,
    });

    return result;
  }

  // ---------------------------------------------------------------------------
  // Listagem do Extrato (Ledger) B2B
  // ---------------------------------------------------------------------------

  async listLedger(tenantId: string, params: ListLedgerParams) {
    const offset = (params.page - 1) * params.limit;
    const conditions = [eq(cashbackLedger.tenantId, tenantId)];

    if (params.entryType && params.entryType !== "ALL") {
      conditions.push(eq(cashbackLedger.entryType, params.entryType as typeof cashbackLedger.$inferSelect.entryType));
    }

    if (params.startDate) {
      conditions.push(gte(cashbackLedger.createdAt, params.startDate));
    }

    if (params.endDate) {
      conditions.push(lte(cashbackLedger.createdAt, params.endDate));
    }

    if (params.search?.trim()) {
      const cleanedDigits = params.search.replace(/\D/g, "");
      const likeTerm = `%${params.search.trim()}%`;
      conditions.push(
        cleanedDigits.length >= 3
          ? sql`(${consumerProfiles.name} ILIKE ${likeTerm} OR ${consumerProfiles.document} LIKE ${`%${cleanedDigits}%`} OR COALESCE(${cashbackLedger.reason}, '') ILIKE ${likeTerm})`
          : sql`(${consumerProfiles.name} ILIKE ${likeTerm} OR COALESCE(${cashbackLedger.reason}, '') ILIKE ${likeTerm})`
      );
    }

    const whereClause = and(...conditions);

    const [rows, countRows] = await Promise.all([
      db
        .select({
          id: cashbackLedger.id,
          entryType: cashbackLedger.entryType,
          deltaCents: cashbackLedger.deltaCents,
          balanceAfterCents: cashbackLedger.balanceAfterCents,
          lotId: cashbackLedger.lotId,
          redemptionId: cashbackLedger.redemptionId,
          reason: cashbackLedger.reason,
          metadata: cashbackLedger.metadata,
          createdAt: cashbackLedger.createdAt,
          customerName: consumerProfiles.name,
          customerDocument: consumerProfiles.document,
          lotStatus: cashbackLots.status,
          lotRemainingCents: cashbackLots.remainingCents,
          lotAmountCents: cashbackLots.amountCents,
          redemptionStatus: cashbackRedemptions.status,
        })
        .from(cashbackLedger)
        .innerJoin(customers, eq(cashbackLedger.customerId, customers.id))
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .leftJoin(cashbackLots, eq(cashbackLedger.lotId, cashbackLots.id))
        .leftJoin(cashbackRedemptions, eq(cashbackLedger.redemptionId, cashbackRedemptions.id))
        .where(whereClause)
        .orderBy(desc(cashbackLedger.createdAt))
        .limit(params.limit)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(cashbackLedger)
        .innerJoin(customers, eq(cashbackLedger.customerId, customers.id))
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(whereClause),
    ]);

    const total = Number(countRows[0]?.total || 0);

    return {
      items: rows.map((r) => ({
        id: r.id,
        entryType: r.entryType,
        deltaCents: r.deltaCents,
        balanceAfterCents: r.balanceAfterCents,
        lotId: r.lotId,
        redemptionId: r.redemptionId,
        reason: r.reason,
        metadata: r.metadata,
        createdAt: r.createdAt,
        customerName: r.customerName || "Cliente",
        customerDocument: r.customerDocument,
        canReverseLot:
          r.entryType === "CREDIT_EARN" &&
          Boolean(r.lotId) &&
          (r.lotStatus === "active" || r.lotStatus === "consumed"),
        lotRemainingCents: r.lotRemainingCents,
        lotAmountCents: r.lotAmountCents,
        canReverseRedemption:
          r.entryType === "DEBIT_REDEMPTION" &&
          Boolean(r.redemptionId) &&
          r.redemptionStatus === "completed",
      })),
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Métricas Comerciais & ROI do Cashback
  // ---------------------------------------------------------------------------

  async getRoiMetrics(tenantId: string, periodDays = 30) {
    const safePeriod = Math.max(1, Math.min(365, periodDays));
    const now = new Date();
    const nowIso = now.toISOString();
    const startIso = new Date(now.getTime() - safePeriod * 24 * 60 * 60 * 1000).toISOString();
    const expiringCutoffIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const [issuedRes, redeemedRes, expiredRes, circulatingRes, dailyRes] = await Promise.all([
      db.execute<{ issued_cents: number; gross_sales_cents: number }>(sql`
        SELECT
          COALESCE(SUM(amount_cents), 0)::int AS issued_cents,
          COALESCE(SUM(gross_order_cents), 0)::int AS gross_sales_cents
        FROM cashback_lots
        WHERE tenant_id = ${tenantId}
          AND status <> 'reversed'
          AND created_at >= ${startIso}::timestamptz
      `),
      db.execute<{
        redeemed_cents: number;
        return_revenue_cents: number;
        redemptions_count: number;
      }>(sql`
        SELECT
          COALESCE(SUM(redeemed_cents), 0)::int AS redeemed_cents,
          COALESCE(SUM(gross_order_cents), 0)::int AS return_revenue_cents,
          COUNT(*)::int AS redemptions_count
        FROM cashback_redemptions
        WHERE tenant_id = ${tenantId}
          AND status = 'completed'
          AND created_at >= ${startIso}::timestamptz
      `),
      db.execute<{ expired_cents: number }>(sql`
        SELECT COALESCE(SUM(ABS(delta_cents)), 0)::int AS expired_cents
        FROM cashback_ledger
        WHERE tenant_id = ${tenantId}
          AND entry_type = 'DEBIT_EXPIRATION'
          AND created_at >= ${startIso}::timestamptz
      `),
      db.execute<{ circulating_cents: number; expiring_soon_cents: number }>(sql`
        SELECT
          COALESCE(SUM(CASE WHEN expires_at > ${nowIso}::timestamptz THEN remaining_cents ELSE 0 END), 0)::int AS circulating_cents,
          COALESCE(SUM(CASE WHEN expires_at > ${nowIso}::timestamptz AND expires_at <= ${expiringCutoffIso}::timestamptz THEN remaining_cents ELSE 0 END), 0)::int AS expiring_soon_cents
        FROM cashback_lots
        WHERE tenant_id = ${tenantId}
          AND status = 'active'
          AND remaining_cents > 0
      `),
      db.execute<{ date: string; issued_cents: number; redeemed_cents: number }>(sql`
        SELECT
          TO_CHAR(created_at, 'YYYY-MM-DD') AS date,
          COALESCE(SUM(CASE WHEN entry_type IN ('CREDIT_EARN', 'CREDIT_MANUAL_ADJUST') THEN delta_cents ELSE 0 END), 0)::int AS issued_cents,
          COALESCE(SUM(CASE WHEN entry_type = 'DEBIT_REDEMPTION' THEN ABS(delta_cents) ELSE 0 END), 0)::int AS redeemed_cents
        FROM cashback_ledger
        WHERE tenant_id = ${tenantId}
          AND created_at >= ${startIso}::timestamptz
        GROUP BY TO_CHAR(created_at, 'YYYY-MM-DD')
        ORDER BY date ASC
      `),
    ]);

    const issuedCents = Number(issuedRes.rows[0]?.issued_cents || 0);
    const grossSalesCents = Number(issuedRes.rows[0]?.gross_sales_cents || 0);
    const redeemedCents = Number(redeemedRes.rows[0]?.redeemed_cents || 0);
    const returnRevenueCents = Number(redeemedRes.rows[0]?.return_revenue_cents || 0);
    const redemptionsCount = Number(redeemedRes.rows[0]?.redemptions_count || 0);
    const expiredCents = Number(expiredRes.rows[0]?.expired_cents || 0);
    const circulatingCents = Number(circulatingRes.rows[0]?.circulating_cents || 0);
    const expiringSoonCents = Number(circulatingRes.rows[0]?.expiring_soon_cents || 0);

    const roiMultiplier = redeemedCents > 0 ? Number((returnRevenueCents / redeemedCents).toFixed(2)) : 0;
    const effectiveCostPercent =
      grossSalesCents > 0 ? Number(((redeemedCents / grossSalesCents) * 100).toFixed(2)) : 0;
    const redemptionRatePercent =
      issuedCents > 0 ? Number(((redeemedCents / issuedCents) * 100).toFixed(1)) : 0;

    return {
      periodDays: safePeriod,
      issuedCents,
      redeemedCents,
      expiredCents,
      circulatingCents,
      expiringSoonCents,
      returnRevenueCents,
      grossSalesCents,
      redemptionsCount,
      roiMultiplier,
      effectiveCostPercent,
      redemptionRatePercent,
      dailySeries: dailyRes.rows,
    };
  }

  // ---------------------------------------------------------------------------
  // Expiração Automática via Cron (FOR UPDATE SKIP LOCKED)
  // ---------------------------------------------------------------------------

  async expireOverdueLots(): Promise<{ lotsExpired: number; totalExpiredCents: number }> {
    const nowIso = new Date().toISOString();
    let lotsExpired = 0;
    let totalExpiredCents = 0;

    await db.transaction(async (tx) => {
      const overdueLots = await tx
        .select()
        .from(cashbackLots)
        .where(
          and(
            eq(cashbackLots.status, "active"),
            lt(cashbackLots.expiresAt, nowIso),
            sql`${cashbackLots.remainingCents} > 0`
          )
        )
        .for("update", { skipLocked: true });

      for (const lot of overdueLots) {
        const expiredAmount = lot.remainingCents;

        await tx
          .update(cashbackLots)
          .set({
            remainingCents: 0,
            status: "expired",
            updatedAt: nowIso,
          })
          .where(eq(cashbackLots.id, lot.id));

        const balances = await this.getBalancesInTx(tx, lot.tenantId, lot.customerId, nowIso);

        await tx.insert(cashbackLedger).values({
          tenantId: lot.tenantId,
          customerId: lot.customerId,
          entryType: "DEBIT_EXPIRATION",
          deltaCents: -expiredAmount,
          balanceAfterCents: balances.activeTotalCents,
          lotId: lot.id,
          reason: "Expiração automática conforme validade do programa de cashback.",
          metadata: {
            expiredAt: nowIso,
            originalExpiresAt: lot.expiresAt,
          },
        });

        await tx.insert(auditLogs).values({
          tenantId: lot.tenantId,
          action: "CASHBACK_EXPIRED",
          entityType: "CASHBACK_LOT",
          entityId: lot.id,
          metadata: JSON.stringify({
            clienteId: lot.customerId,
            centavosExpirados: expiredAmount,
            motivo: "Expiração automática conforme regras de cashback.",
          }),
          status: "SUCESSO",
        });

        lotsExpired += 1;
        totalExpiredCents += expiredAmount;
      }
    });

    return { lotsExpired, totalExpiredCents };
  }
}

export const cashbackService = new CashbackService();
