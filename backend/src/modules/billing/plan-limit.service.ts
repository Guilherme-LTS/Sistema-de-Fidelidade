import { db } from "../../infra/database/db.js";
import {
  tenants,
  tenantUsers,
  invitations,
  tenantEntitlements,
  tenantFeatureTrials,
} from "../../infra/database/schema.js";
import { eq, and, isNull, count, inArray } from "drizzle-orm";
import { AppError } from "../../shared/errors/app-error.js";
import { OPERATIONAL_ROLES } from "../../shared/security/roles.js";
import { isWithinGracePeriod } from "../../shared/security/require-subscription.js";

export interface PlanLimits {
  name: "Trial" | "Pro" | "Bloqueado";
  maxOperators: number;
  maxCustomers: number;
  allowCustomRegulation: boolean;
}

export interface TenantEntitlements {
  pdvCore: boolean;
  pdvTablesKds: boolean;
  pdvFiscalNfce: boolean;
  maxTerminals: number;
  maxOperators: number;
}

export const PLAN_LIMITS_MAP = {
  BLOQUEADO: {
    name: "Bloqueado",
    maxOperators: 0,
    maxCustomers: 0,
    allowCustomRegulation: false,
  } as PlanLimits,

  PRO: {
    name: "Pro",
    maxOperators: 10,
    maxCustomers: Infinity,
    allowCustomRegulation: true,
  } as PlanLimits,
};

class PlanLimitService {
  /**
   * Obtém os limites vigentes de um Tenant com base no status da assinatura.
   */
  async getTenantLimits(tenantId: string, tx?: any): Promise<PlanLimits> {
    const queryExecutor = tx || db;
    const tenant = await queryExecutor.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    });

    if (!tenant) {
      throw new AppError("Estabelecimento não encontrado.", 404);
    }

    const status = tenant.subscriptionStatus;

    // Grace period de inadimplência (5 dias a partir de pastDueSince)
    if (isWithinGracePeriod(status, tenant.pastDueSince)) {
      return PLAN_LIMITS_MAP.PRO;
    }

    // Se a assinatura está explicitamente cancelada, não-paga, inadimplente, incompleta ou pausada
    const isCanceled = [
      "canceled",
      "unpaid",
      "past_due",
      "incomplete",
      "incomplete_expired",
      "paused",
    ].includes(status || "");

    // Validar se o trial expirou localmente
    let isTrialExpired = false;

    if (!status || status === "trialing") {
      const createdAtDate = tenant.createdAt ? new Date(tenant.createdAt) : new Date();
      const trialEnd = tenant.subscriptionCurrentPeriodEnd
        ? new Date(tenant.subscriptionCurrentPeriodEnd)
        : new Date(createdAtDate.getTime() + 14 * 24 * 60 * 60 * 1000);

      if (trialEnd < new Date()) {
        isTrialExpired = true;
      }
    }

    if (isCanceled || isTrialExpired) {
      return PLAN_LIMITS_MAP.BLOQUEADO;
    }

    return PLAN_LIMITS_MAP.PRO;
  }

  /**
   * Retorna os entitlements consolidados do tenant (PDV, Mesas/KDS, Fiscal NFC-e, cotas).
   */
  async getTenantEntitlements(tenantId: string, tx?: any): Promise<TenantEntitlements> {
    const queryExecutor = tx || db;
    const limits = await this.getTenantLimits(tenantId, queryExecutor);
    const hasActiveBasePlan = limits.name !== "Bloqueado";

    const [entitlementRows, pdvTrial] = await Promise.all([
      queryExecutor
        .select()
        .from(tenantEntitlements)
        .where(eq(tenantEntitlements.tenantId, tenantId)),
      queryExecutor.query.tenantFeatureTrials.findFirst({
        where: and(
          eq(tenantFeatureTrials.tenantId, tenantId),
          eq(tenantFeatureTrials.featureCode, "pdv")
        ),
      }),
    ]);

    const nowMs = Date.now();
    const isTrialActive = Boolean(
      pdvTrial &&
        (pdvTrial.convertedAt ||
          new Date(pdvTrial.endsAt).getTime() > nowMs)
    );
    const isTrialExpired = Boolean(
      pdvTrial &&
        !pdvTrial.convertedAt &&
        new Date(pdvTrial.endsAt).getTime() <= nowMs
    );

    const byKey = new Map<string, typeof tenantEntitlements.$inferSelect>();
    for (const row of entitlementRows) {
      byKey.set(row.featureKey, row);
    }

    const isEntitlementActive = (key: string): boolean => {
      const row = byKey.get(key);
      if (!row) return false;
      if (!["active", "trialing", "grace_period"].includes(row.status)) return false;
      if (row.validUntil && new Date(row.validUntil).getTime() <= nowMs) return false;
      return true;
    };

    const pdvCore =
      isEntitlementActive("pdv_core") ||
      isTrialActive ||
      (hasActiveBasePlan && !isTrialExpired);
    const pdvTablesKds =
      isEntitlementActive("pdv_tables_kds") ||
      isTrialActive ||
      (hasActiveBasePlan && !isTrialExpired);
    const pdvFiscalNfce = isEntitlementActive("pdv_fiscal_nfce");

    const pdvQuota = (byKey.get("pdv_core")?.quotaJson as Record<string, unknown> | undefined) || {};
    const maxTerminals =
      typeof pdvQuota.maxTerminals === "number" && pdvQuota.maxTerminals > 0
        ? pdvQuota.maxTerminals
        : pdvCore
          ? 3
          : 0;

    return {
      pdvCore,
      pdvTablesKds,
      pdvFiscalNfce,
      maxTerminals,
      maxOperators: limits.maxOperators,
    };
  }

  /**
   * Valida se o Tenant pode adicionar mais um membro operacional de equipe.
   * Conta usuários ativos + convites pendentes com role em OPERATIONAL_ROLES.
   */
  async checkOperatorLimit(tenantId: string, tx?: any): Promise<void> {
    const limits = await this.getTenantLimits(tenantId, tx);

    if (limits.maxOperators === Infinity) return;

    const queryExecutor = tx || db;

    // 1. Contar usuários de equipe ativos em roles operacionais
    const activeOperatorsResult = await queryExecutor
      .select({ val: count() })
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          inArray(tenantUsers.role, OPERATIONAL_ROLES),
          eq(tenantUsers.isActive, true),
          isNull(tenantUsers.deletedAt)
        )
      );
    const activeOperatorsCount = activeOperatorsResult[0]?.val || 0;

    // 2. Contar convites pendentes em roles operacionais
    const pendingInvitesResult = await queryExecutor
      .select({ val: count() })
      .from(invitations)
      .where(
        and(
          eq(invitations.tenantId, tenantId),
          inArray(invitations.role, OPERATIONAL_ROLES),
          eq(invitations.status, "pending")
        )
      );
    const pendingInvitesCount = pendingInvitesResult[0]?.val || 0;

    const totalOperators = activeOperatorsCount + pendingInvitesCount;

    if (totalOperators >= limits.maxOperators) {
      throw new AppError(
        `Limite de operadores excedido. Seu plano atual permite no máximo ${limits.maxOperators} operadores ativos.`,
        422
      );
    }
  }

  /**
   * Retorna o uso atual de recursos do restaurante.
   */
  async getTenantUsage(tenantId: string, tx?: any) {
    const queryExecutor = tx || db;

    // Contar operadores ativos em roles operacionais
    const activeOperatorsResult = await queryExecutor
      .select({ val: count() })
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          inArray(tenantUsers.role, OPERATIONAL_ROLES),
          eq(tenantUsers.isActive, true),
          isNull(tenantUsers.deletedAt)
        )
      );
    const activeOperatorsCount = activeOperatorsResult[0]?.val || 0;

    // Contar convites pendentes de operadores
    const pendingInvitesResult = await queryExecutor
      .select({ val: count() })
      .from(invitations)
      .where(
        and(
          eq(invitations.tenantId, tenantId),
          inArray(invitations.role, OPERATIONAL_ROLES),
          eq(invitations.status, "pending")
        )
      );
    const pendingInvitesCount = pendingInvitesResult[0]?.val || 0;

    // Contar total de clientes
    const { customers } = await import("../../infra/database/schema.js");
    const customersResult = await queryExecutor
      .select({ val: count() })
      .from(customers)
      .where(eq(customers.tenantId, tenantId));
    const dbCustomersCount = customersResult[0]?.val || 0;

    return {
      operators: activeOperatorsCount + pendingInvitesCount,
      customers: dbCustomersCount,
    };
  }
}

export const planLimitService = new PlanLimitService();
