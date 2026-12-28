import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../../infra/database/db.js";
import { logger } from "../../../infra/logger/logger.js";
import {
  consumerProfiles,
  customers,
  tenants,
} from "../../../infra/database/schema.js";
import { AppError, ConflictError, NotFoundError } from "../../../shared/errors/app-error.js";
import { validateAndCleanCPF } from "../../../shared/validators/cpf.js";
import { cashbackService } from "../../cashback/cashback.service.js";
import { notificacoesService } from "../../notificacoes/notificacoes.service.js";
import { transacoesService } from "../../transacoes/transacoes.service.js";

export type TxType = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface PdvDeferredNotification {
  type:
    | "cashback_earned"
    | "cashback_redeemed"
    | "cashback_credit_reversed"
    | "cashback_redemption_restored"
    | "points_earned";
  tenantId: string;
  customerId: number;
  amountCents?: number;
  redeemedCents?: number;
  netPaidCents?: number;
  balanceCents?: number;
  pointsEarned?: number;
  reason?: string;
}

export interface PdvApplyLoyaltyInput {
  tenantId: string;
  orderId: string;
  document?: string | null;
  customerName?: string | null;
  lgpdConsent?: boolean;
  eligibleLoyaltyCents: number;
  cashbackRedeemCents: number;
  hybridEarnChoice?: "cashback" | "points";
  pinCode?: string | null;
  operatorId?: string | null;
  authUserId?: string | null;
  ipAddress?: string;
}

export interface PdvApplyLoyaltyResult {
  customerId: number | null;
  customerDocument: string | null;
  customerName: string | null;
  cashbackLotId: string | null;
  cashbackRedemptionId: string | null;
  loyaltyPointsTxId: number | null;
  pointsEarned: number;
  cashbackEarnedCents: number;
  cashbackRedeemedCents: number;
  deferredNotifications: PdvDeferredNotification[];
}

export interface PdvReverseOrderBenefitsInput {
  tenantId: string;
  order: {
    id: string;
    cashbackLotId: string | null;
    cashbackRedemptionId: string | null;
    loyaltyPointsTxId: number | null;
  };
  reason: string;
  operatorId?: string | null;
  authUserId?: string | null;
  ipAddress?: string;
}

export interface PdvReverseOrderBenefitsResult {
  cashbackLotReversed: boolean;
  cashbackClawbackCents: number;
  cashbackUnrecoveredCents: number;
  cashbackRedemptionReversed: boolean;
  cashbackRestoredCents: number;
  cashbackExtendedLotsCount: number;
  pointsTxReversed: boolean;
  pointsClawback: number;
  notes: string[];
  deferredNotifications: PdvDeferredNotification[];
}

function emptyApplyResult(
  customerDocument: string | null = null,
  customerName: string | null = null
): PdvApplyLoyaltyResult {
  return {
    customerId: null,
    customerDocument,
    customerName,
    cashbackLotId: null,
    cashbackRedemptionId: null,
    loyaltyPointsTxId: null,
    pointsEarned: 0,
    cashbackEarnedCents: 0,
    cashbackRedeemedCents: 0,
    deferredNotifications: [],
  };
}

function sanitizeUuid(value?: string | null): string | undefined {
  if (!value || value === "SISTEMA") return undefined;
  return value;
}

function isMinimumValueForPointsError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes("não é suficiente para gerar pontos") ||
    msg.includes("valor mínimo para este estabelecimento")
  );
}

/**
 * Resolve ou vincula um cliente no tenant dentro da transação sem exigir acúmulo.
 * Respeita LGPD: só cria novo `consumer_profiles` se `lgpdConsent === true`.
 * Adquire lock FOR UPDATE na linha `customers` (última etapa da ordem canônica).
 */
async function resolveCustomerQuietlyInTx(
  tx: TxType,
  params: {
    tenantId: string;
    cleanedCpf: string;
    customerName?: string | null;
    lgpdConsent?: boolean;
    operatorId?: string;
  }
): Promise<{ customerId: number | null; customerName: string | null }> {
  const nowIso = new Date().toISOString();

  let [profile] = await tx
    .select()
    .from(consumerProfiles)
    .where(eq(consumerProfiles.document, params.cleanedCpf))
    .limit(1);

  if (!profile) {
    if (params.lgpdConsent !== true) {
      return {
        customerId: null,
        customerName: params.customerName?.trim() || null,
      };
    }

    const [createdProfile] = await tx
      .insert(consumerProfiles)
      .values({
        document: params.cleanedCpf,
        name: params.customerName?.trim() || null,
        lgpdConsent: true,
        consentDate: nowIso,
        consentOperatorId: sanitizeUuid(params.operatorId) || null,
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
  } else if ((!profile.name || !profile.name.trim()) && params.customerName?.trim()) {
    const [updatedProfile] = await tx
      .update(consumerProfiles)
      .set({ name: params.customerName.trim(), updatedAt: nowIso })
      .where(eq(consumerProfiles.id, profile.id))
      .returning();
    profile = updatedProfile;
  }

  if (!profile) {
    return {
      customerId: null,
      customerName: params.customerName?.trim() || null,
    };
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

  if (!customer) {
    return {
      customerId: null,
      customerName: profile.name || params.customerName?.trim() || null,
    };
  }

  // Ordem canônica: customers é o último lock adquirido
  await tx.execute(sql`SELECT id FROM customers WHERE id = ${customer.id} FOR UPDATE`);

  return {
    customerId: customer.id,
    customerName: profile.name || params.customerName?.trim() || null,
  };
}

export class PdvLoyaltyBridge {
  /**
   * Ponte única ACID entre checkout do PDV e os módulos de Cashback e Pontos do Pontus.
   * Deve ser invocada após os locks de cash_shifts -> dining_tables -> orders -> catalog_products.
   */
  async applyAtCheckoutInTx(
    tx: TxType,
    input: PdvApplyLoyaltyInput
  ): Promise<PdvApplyLoyaltyResult> {
    const eligibleLoyaltyCents = Math.max(0, Math.round(input.eligibleLoyaltyCents || 0));
    const cashbackRedeemCents = Math.max(0, Math.round(input.cashbackRedeemCents || 0));
    const rawDocument = input.document?.trim() || "";
    const trimmedName = input.customerName?.trim() || null;

    if (eligibleLoyaltyCents <= 0 && cashbackRedeemCents <= 0) {
      return emptyApplyResult(null, trimmedName);
    }

    if (!rawDocument) {
      if (cashbackRedeemCents > 0) {
        throw new AppError(
          "CPF do cliente é obrigatório para resgatar saldo de cashback.",
          400,
          "CUSTOMER_DOCUMENT_REQUIRED"
        );
      }
      return emptyApplyResult(null, trimmedName);
    }

    const cpfValidation = validateAndCleanCPF(rawDocument);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.", 400, "INVALID_CPF");
    }
    const cleanedCpf = cpfValidation.cleaned;

    const tenant = await tx.query.tenants.findFirst({
      where: eq(tenants.id, input.tenantId),
      columns: {
        loyaltyEnabled: true,
        cashbackEnabled: true,
      },
    });

    if (!tenant) {
      throw new NotFoundError("Estabelecimento não encontrado.");
    }

    const validOperatorId = sanitizeUuid(input.operatorId);
    const validAuthUserId = sanitizeUuid(input.authUserId);
    const deferredNotifications: PdvDeferredNotification[] = [];

    // 0. Bloquear resgate de cashback quando nenhum item do pedido for elegível
    if (cashbackRedeemCents > 0 && eligibleLoyaltyCents <= 0) {
      throw new AppError(
        "Nenhum item deste pedido é elegível para resgate de cashback.",
        400,
        "NO_ELIGIBLE_LOYALTY_ITEMS"
      );
    }

    // 1. Cashback ativo OU pedido possui resgate de cashback (CDC compliance mesmo se cashback desligado)
    if (tenant.cashbackEnabled || cashbackRedeemCents > 0) {
      const grossOrderCents =
        eligibleLoyaltyCents > 0 ? eligibleLoyaltyCents : cashbackRedeemCents;

      const cbResult = await cashbackService.processOrderInTx(tx, {
        tenantId: input.tenantId,
        operatorId: validOperatorId,
        authUserId: validAuthUserId,
        document: cleanedCpf,
        grossOrderCents,
        redeemCents: cashbackRedeemCents,
        earnBenefit: input.hybridEarnChoice,
        externalOrderRef: input.orderId,
        idempotencyKey: `pdv-order:${input.orderId}`,
        pinCode: input.pinCode || null,
        nome: trimmedName || undefined,
        lgpdConsentimento: input.lgpdConsent,
        ipAddress: input.ipAddress,
        skipNotifications: true,
      });

      if (!cbResult.idempotentReplay) {
        if (cbResult.redemptionId && cbResult.redeemedCents > 0) {
          deferredNotifications.push({
            type: "cashback_redeemed",
            tenantId: input.tenantId,
            customerId: cbResult.customer.id,
            redeemedCents: cbResult.redeemedCents,
            netPaidCents: cbResult.netPaidCents,
            balanceCents: cbResult.availableBalanceAfterCents,
          });
        }
        if (cbResult.lotId && cbResult.cashbackEarnedCents > 0) {
          deferredNotifications.push({
            type: "cashback_earned",
            tenantId: input.tenantId,
            customerId: cbResult.customer.id,
            amountCents: cbResult.cashbackEarnedCents,
            balanceCents:
              cbResult.availableBalanceAfterCents + cbResult.pendingBalanceAfterCents,
          });
        }
        if (cbResult.transactionId && cbResult.pointsEarned > 0) {
          deferredNotifications.push({
            type: "points_earned",
            tenantId: input.tenantId,
            customerId: cbResult.customer.id,
            pointsEarned: cbResult.pointsEarned,
          });
        }
      }

      return {
        customerId: cbResult.customer.id,
        customerDocument: cbResult.customer.document,
        customerName: cbResult.customer.nome || trimmedName,
        cashbackLotId: cbResult.lotId,
        cashbackRedemptionId: cbResult.redemptionId,
        loyaltyPointsTxId: cbResult.transactionId,
        pointsEarned: cbResult.pointsEarned,
        cashbackEarnedCents: cbResult.cashbackEarnedCents,
        cashbackRedeemedCents: cbResult.redeemedCents,
        deferredNotifications,
      };
    }

    // 2. Somente Fidelidade (Pontos) ativa
    if (tenant.loyaltyEnabled && eligibleLoyaltyCents > 0) {
      try {
        const ptsResult = await transacoesService.lancarPontosInTx(tx, {
          tenantId: input.tenantId,
          operatorId: validOperatorId,
          authUserId: validAuthUserId,
          document: cleanedCpf,
          valor: eligibleLoyaltyCents / 100,
          nome: trimmedName || undefined,
          lgpdConsentimento: input.lgpdConsent,
          ipAddress: input.ipAddress,
          externalOrderRef: input.orderId,
          idempotencyKey: `pdv-order:${input.orderId}:pts`,
          source: "purchase",
          skipNotifications: true,
        });

        // Garante lock canônico na linha customers após criação/busca
        await tx.execute(
          sql`SELECT id FROM customers WHERE id = ${ptsResult.cliente.id} FOR UPDATE`
        );

        if (ptsResult.pontosGanhos > 0) {
          deferredNotifications.push({
            type: "points_earned",
            tenantId: input.tenantId,
            customerId: ptsResult.cliente.id,
            pointsEarned: ptsResult.pontosGanhos,
          });
        }

        return {
          customerId: ptsResult.cliente.id,
          customerDocument: ptsResult.cliente.document,
          customerName: ptsResult.cliente.nome || trimmedName,
          cashbackLotId: null,
          cashbackRedemptionId: null,
          loyaltyPointsTxId: ptsResult.transactionId,
          pointsEarned: ptsResult.pontosGanhos,
          cashbackEarnedCents: 0,
          cashbackRedeemedCents: 0,
          deferredNotifications,
        };
      } catch (err) {
        // Não bloqueia uma venda de valor baixo (ex: café de R$ 0,50) abaixo de pointsConversionReal
        if (isMinimumValueForPointsError(err)) {
          const quiet = await resolveCustomerQuietlyInTx(tx, {
            tenantId: input.tenantId,
            cleanedCpf,
            customerName: trimmedName,
            lgpdConsent: input.lgpdConsent,
            operatorId: validAuthUserId || validOperatorId,
          });

          return {
            ...emptyApplyResult(cleanedCpf, quiet.customerName),
            customerId: quiet.customerId,
          };
        }
        throw err;
      }
    }

    // 3. Modo PDV Puro (sem pontos e sem cashback ativos): vincula silenciosamente se CPF/LGPD ok
    const quiet = await resolveCustomerQuietlyInTx(tx, {
      tenantId: input.tenantId,
      cleanedCpf,
      customerName: trimmedName,
      lgpdConsent: input.lgpdConsent,
      operatorId: validAuthUserId || validOperatorId,
    });

    return {
      ...emptyApplyResult(cleanedCpf, quiet.customerName),
      customerId: quiet.customerId,
    };
  }

  /**
   * Estorna benefícios de cashback e pontos vinculados a um pedido cancelado dentro da transação ACID.
   * Nunca lança erro apenas porque um lote/resgate/transação já foi estornado ou expirou.
   */
  async reverseOrderBenefitsInTx(
    tx: TxType,
    input: PdvReverseOrderBenefitsInput
  ): Promise<PdvReverseOrderBenefitsResult> {
    const cleanReason =
      input.reason.trim().length >= 5
        ? input.reason.trim()
        : `Cancelamento do pedido PDV ${input.order.id.slice(0, 8)}`;

    const validOperatorId = sanitizeUuid(input.operatorId || input.authUserId);
    const notes: string[] = [];
    const deferredNotifications: PdvDeferredNotification[] = [];

    let cashbackLotReversed = false;
    let cashbackClawbackCents = 0;
    let cashbackUnrecoveredCents = 0;
    let cashbackRedemptionReversed = false;
    let cashbackRestoredCents = 0;
    let cashbackExtendedLotsCount = 0;
    let pointsTxReversed = false;
    let pointsClawback = 0;

    // 1. Reverter lote de cashback ganho (clawback sem saldo negativo)
    if (input.order.cashbackLotId) {
      try {
        const res = await cashbackService.reverseCreditLotInTx(
          tx,
          input.tenantId,
          input.order.cashbackLotId,
          cleanReason,
          validOperatorId
        );
        cashbackLotReversed = true;
        cashbackClawbackCents = res.clawbackCents;
        cashbackUnrecoveredCents = res.unrecoveredCents;

        if (res.clawbackCents > 0) {
          deferredNotifications.push({
            type: "cashback_credit_reversed",
            tenantId: input.tenantId,
            customerId: res.customerId,
            amountCents: res.clawbackCents,
            balanceCents: res.balanceAfterCents,
            reason: cleanReason,
          });
        }
      } catch (err) {
        if (err instanceof ConflictError || err instanceof NotFoundError || err instanceof AppError) {
          notes.push(`cashback_lot_skip:${err.message}`);
        } else {
          throw err;
        }
      }
    }

    // 2. Reverter resgate de cashback utilizado no pedido (restaura lotes +7d se expirados)
    if (input.order.cashbackRedemptionId) {
      try {
        const res = await cashbackService.reverseRedemptionInTx(
          tx,
          input.tenantId,
          input.order.cashbackRedemptionId,
          cleanReason,
          validOperatorId
        );
        cashbackRedemptionReversed = true;
        cashbackRestoredCents = res.restoredCents;
        cashbackExtendedLotsCount = res.extendedLotsCount;

        if (res.restoredCents > 0) {
          deferredNotifications.push({
            type: "cashback_redemption_restored",
            tenantId: input.tenantId,
            customerId: res.customerId,
            amountCents: res.restoredCents,
            balanceCents: res.balanceAfterCents,
            reason: cleanReason,
          });
        }
      } catch (err) {
        if (err instanceof ConflictError || err instanceof NotFoundError || err instanceof AppError) {
          notes.push(`cashback_redemption_skip:${err.message}`);
        } else {
          throw err;
        }
      }
    }

    // 3. Reverter pontos de fidelidade ganhos
    if (input.order.loyaltyPointsTxId) {
      try {
        const res = await transacoesService.reverseTransactionInTx(tx, {
          tenantId: input.tenantId,
          transactionId: input.order.loyaltyPointsTxId,
          reason: cleanReason,
          operatorId: validOperatorId,
        });
        pointsTxReversed = !res.alreadyReversed;
        pointsClawback = res.clawbackPoints;
        if (res.alreadyReversed) {
          notes.push("loyalty_tx_skip:already_reversed");
        }
      } catch (err) {
        if (err instanceof NotFoundError || err instanceof AppError) {
          notes.push(`loyalty_tx_skip:${err.message}`);
        } else {
          throw err;
        }
      }
    }

    return {
      cashbackLotReversed,
      cashbackClawbackCents,
      cashbackUnrecoveredCents,
      cashbackRedemptionReversed,
      cashbackRestoredCents,
      cashbackExtendedLotsCount,
      pointsTxReversed,
      pointsClawback,
      notes,
      deferredNotifications,
    };
  }

  /**
   * Dispara notificações pendentes em background após o COMMIT da transação ACID.
   */
  dispatchDeferredNotifications(notifications: PdvDeferredNotification[]): void {
    for (const item of notifications) {
      if (item.type === "cashback_redeemed" && (item.redeemedCents || 0) > 0) {
        void notificacoesService
          .notifyCashbackRedeemed({
            tenantId: item.tenantId,
            customerId: item.customerId,
            redeemedCents: item.redeemedCents!,
            netPaidCents: item.netPaidCents ?? 0,
            balanceCents: item.balanceCents ?? 0,
          })
          .catch((err) =>
            logger.error(
              { err, tenantId: item.tenantId, customerId: item.customerId },
              "[PdvLoyaltyBridge] Falha ao notificar resgate de cashback"
            )
          );
      } else if (item.type === "cashback_earned" && (item.amountCents || 0) > 0) {
        void notificacoesService
          .notifyCashbackEarned({
            tenantId: item.tenantId,
            customerId: item.customerId,
            amountCents: item.amountCents!,
            balanceCents: item.balanceCents ?? 0,
          })
          .catch((err) =>
            logger.error(
              { err, tenantId: item.tenantId, customerId: item.customerId },
              "[PdvLoyaltyBridge] Falha ao notificar crédito de cashback"
            )
          );
      } else if (item.type === "points_earned" && (item.pointsEarned || 0) > 0) {
        void notificacoesService
          .notifyPointsEarned({
            tenantId: item.tenantId,
            customerId: item.customerId,
            pointsEarned: item.pointsEarned!,
          })
          .catch((err) =>
            logger.error(
              { err, tenantId: item.tenantId, customerId: item.customerId },
              "[PdvLoyaltyBridge] Falha ao notificar pontos ganhos"
            )
          );
      } else if (item.type === "cashback_credit_reversed" && (item.amountCents || 0) > 0) {
        void notificacoesService
          .notifyCashbackReversed({
            tenantId: item.tenantId,
            customerId: item.customerId,
            amountCents: item.amountCents!,
            balanceCents: item.balanceCents ?? 0,
            kind: "credit_reversal",
            reason: item.reason || "Cancelamento de pedido PDV",
          })
          .catch((err) =>
            logger.error(
              { err, tenantId: item.tenantId, customerId: item.customerId },
              "[PdvLoyaltyBridge] Falha ao notificar estorno de cashback"
            )
          );
      } else if (item.type === "cashback_redemption_restored" && (item.amountCents || 0) > 0) {
        void notificacoesService
          .notifyCashbackReversed({
            tenantId: item.tenantId,
            customerId: item.customerId,
            amountCents: item.amountCents!,
            balanceCents: item.balanceCents ?? 0,
            kind: "redemption_restore",
            reason: item.reason || "Cancelamento de pedido PDV",
          })
          .catch((err) =>
            logger.error(
              { err, tenantId: item.tenantId, customerId: item.customerId },
              "[PdvLoyaltyBridge] Falha ao notificar restauração de cashback"
            )
          );
      }
    }
  }
}

export const pdvLoyaltyBridge = new PdvLoyaltyBridge();
