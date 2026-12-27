import { eq, and, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { transactions, tenants, customers, consumerProfiles } from "../../infra/database/schema.js";
import { AppError, NotFoundError } from "../../shared/errors/app-error.js";
import { validateAndCleanCPF } from "../../shared/validators/cpf.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { notificacoesService } from "../notificacoes/notificacoes.service.js";
import { calculatePointsFromNetCents } from "../cashback/cashback.calculator.js";

export type LancarPontosInput = {
  tenantId: string;
  operatorId?: string;
  authUserId?: string;
  document: string;
  valor: number;
  nome?: string;
  lgpdConsentimento?: boolean;
  ipAddress?: string;
  externalOrderRef?: string | null;
  idempotencyKey?: string | null;
  source?: string;
  skipNotifications?: boolean;
};

export type ReverseTransactionInTxInput = {
  tenantId: string;
  transactionId: number;
  reason: string;
  operatorId?: string | null;
};

export class TransacoesService {
  async lancarPontosInTx(tx: any, input: LancarPontosInput) {
    if (input.valor <= 0) {
      throw new AppError("O valor da compra deve ser maior que zero.");
    }

    const cpfValidation = validateAndCleanCPF(input.document);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.");
    }

    const cleanedDoc = cpfValidation.cleaned;
    const cleanIdempKey = input.idempotencyKey?.trim() || null;

    if (cleanIdempKey) {
      const [existingTx] = await tx
        .select({
          id: transactions.id,
          customerId: transactions.customerId,
          pointsEarned: transactions.pointsEarned,
          amountSpent: transactions.amountSpent,
          amountSpentCents: transactions.amountSpentCents,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.tenantId, input.tenantId),
            eq(transactions.idempotencyKey, cleanIdempKey)
          )
        )
        .limit(1);

      if (existingTx) {
        const [customerRow] = await tx
          .select({
            id: customers.id,
            nome: consumerProfiles.name,
            document: consumerProfiles.document,
          })
          .from(customers)
          .innerJoin(
            consumerProfiles,
            eq(customers.consumerProfileId, consumerProfiles.id)
          )
          .where(
            and(
              eq(customers.id, existingTx.customerId),
              eq(customers.tenantId, input.tenantId)
            )
          )
          .limit(1);

        return {
          transactionId: existingTx.id,
          pontosGanhos: existingTx.pointsEarned,
          amountSpentCents:
            existingTx.amountSpentCents ??
            Math.round(Number(existingTx.amountSpent) * 100),
          replayed: true,
          cliente: {
            id: existingTx.customerId,
            nome: customerRow?.nome ?? null,
            document: customerRow?.document ?? cleanedDoc,
          },
        };
      }
    }

    // Buscar configurações do Tenant
    const tenant = await tx.query.tenants.findFirst({
      where: eq(tenants.id, input.tenantId),
      columns: {
        loyaltyGracePeriodDays: true,
        loyaltyExpirationDays: true,
        pointsConversionReal: true,
        loyaltyEnabled: true,
      },
    });

    if (tenant && tenant.loyaltyEnabled === false) {
      throw new AppError(
        "O programa de pontos está desativado neste estabelecimento. Novos pontos não podem ser creditados (saldos existentes continuam válidos para resgate).",
        403,
        "LOYALTY_DISABLED"
      );
    }

    const conversionReal = tenant?.pointsConversionReal ? Number(tenant.pointsConversionReal) : 1.00;
    const divisor = conversionReal > 0 ? conversionReal : 1.00;

    const amountSpentCents = Math.round(input.valor * 100);
    const pontosGanhos = calculatePointsFromNetCents(amountSpentCents, divisor);
    if (pontosGanhos === 0) {
      throw new AppError(
        `O valor da compra não é suficiente para gerar pontos. Valor mínimo para este estabelecimento: R$ ${divisor.toFixed(2).replace(".", ",")}.`
      );
    }

    const carenciaDias = tenant?.loyaltyGracePeriodDays || 0;
    const expiracaoDias = tenant?.loyaltyExpirationDays || 90;

    const now = new Date();
    const availableAt = new Date(now.getTime() + carenciaDias * 24 * 60 * 60 * 1000);
    const expiresAt = new Date(now.getTime() + expiracaoDias * 24 * 60 * 60 * 1000);
    const validOperatorId = input.operatorId && input.operatorId !== "SISTEMA" ? input.operatorId : null;
    const validAuthUserId = input.authUserId && input.authUserId !== "SISTEMA" ? input.authUserId : null;

    // Resolver ou vincular/cadastrar cliente dentro da mesma transação
    const [existingGlobal] = await tx
      .select()
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, cleanedDoc))
      .limit(1);

    let profile = existingGlobal;

    if (!profile) {
      if (input.lgpdConsentimento !== true) {
        throw new AppError("Cliente não encontrado na base. Para cadastrá-lo, é necessário o aceite da LGPD.");
      }

      const [createdProfile] = await tx
        .insert(consumerProfiles)
        .values({
          document: cleanedDoc,
          name: input.nome?.trim() || null,
          lgpdConsent: true,
          consentDate: now.toISOString(),
          consentOperatorId: validAuthUserId || validOperatorId,
        })
        .onConflictDoNothing({ target: consumerProfiles.document })
        .returning();

      if (createdProfile) {
        profile = createdProfile;
      } else {
        const [retried] = await tx
          .select()
          .from(consumerProfiles)
          .where(eq(consumerProfiles.document, cleanedDoc))
          .limit(1);
        profile = retried;
      }
    }

    let [customer] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, input.tenantId),
          eq(customers.consumerProfileId, profile.id),
          sql`${customers.deletedAt} IS NULL`
        )
      )
      .limit(1);

    if (!customer) {
      const [createdCustomer] = await tx
        .insert(customers)
        .values({
          tenantId: input.tenantId,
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
              eq(customers.tenantId, input.tenantId),
              eq(customers.consumerProfileId, profile.id),
              sql`${customers.deletedAt} IS NULL`
            )
          )
          .limit(1);
        customer = retried;
      }
    }

    // Inserir a transação
    const [novaTransacao] = await tx
      .insert(transactions)
      .values({
        customerId: customer.id,
        tenantId: input.tenantId,
        operatorId: validOperatorId,
        amountSpent: input.valor.toString(), // numeric column
        amountSpentCents,
        pointsEarned: pontosGanhos,
        remainingPoints: pontosGanhos,
        source: input.source || "purchase",
        status: "active",
        availableAt: availableAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        externalOrderRef: input.externalOrderRef?.trim() || null,
        idempotencyKey: cleanIdempKey,
      })
      .returning();

    return {
      transactionId: novaTransacao.id,
      pontosGanhos,
      amountSpentCents,
      replayed: false,
      cliente: {
        id: customer.id,
        nome: profile.name,
        document: profile.document,
      },
    };
  }

  async reverseTransactionInTx(tx: any, params: ReverseTransactionInTxInput) {
    const cleanReason = params.reason.trim();
    if (cleanReason.length < 3) {
      throw new AppError("Informe um motivo válido para o estorno dos pontos.", 400);
    }

    const [txMeta] = await tx
      .select({ id: transactions.id, customerId: transactions.customerId })
      .from(transactions)
      .where(
        and(
          eq(transactions.id, params.transactionId),
          eq(transactions.tenantId, params.tenantId)
        )
      )
      .limit(1);

    if (!txMeta) {
      throw new NotFoundError("Transação de pontos não encontrada neste estabelecimento.");
    }

    await tx.execute(sql`SELECT id FROM customers WHERE id = ${txMeta.customerId} FOR UPDATE`);

    const [txRow] = await tx
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.id, params.transactionId),
          eq(transactions.tenantId, params.tenantId)
        )
      )
      .for("update");

    if (!txRow) {
      throw new NotFoundError("Transação de pontos não encontrada neste estabelecimento.");
    }

    if (txRow.status === "reversed") {
      return {
        transactionId: txRow.id,
        customerId: txRow.customerId,
        pointsEarned: txRow.pointsEarned,
        clawbackPoints: 0,
        unrecoveredPoints: 0,
        alreadyReversed: true,
      };
    }

    const nowIso = new Date().toISOString();
    const clawbackPoints = txRow.remainingPoints;
    const unrecoveredPoints = txRow.pointsEarned - clawbackPoints;

    await tx
      .update(transactions)
      .set({
        status: "reversed",
        remainingPoints: 0,
        reversedAt: nowIso,
        reversalReason: cleanReason,
        updatedAt: nowIso,
      })
      .where(eq(transactions.id, txRow.id));

    return {
      transactionId: txRow.id,
      customerId: txRow.customerId,
      pointsEarned: txRow.pointsEarned,
      clawbackPoints,
      unrecoveredPoints,
      alreadyReversed: false,
    };
  }

  async lancarPontos(input: LancarPontosInput) {
    const result = await db.transaction(async (tx) => {
      return this.lancarPontosInTx(tx, input);
    });

    if (result.replayed) {
      return {
        pontosGanhos: result.pontosGanhos,
        cliente: result.cliente,
      };
    }

    // Registrar o evento na Auditoria
    await logAuditEvent({
      tenantId: input.tenantId,
      operatorId: input.authUserId,
      action: "ADD_POINTS",
      entityType: "TRANSACTION",
      entityId: String(result.transactionId),
      metadata: {
        clienteId: result.cliente.id,
        clienteNome: result.cliente.nome,
        clienteCpf: result.cliente.document,
        pontosGanhos: result.pontosGanhos,
        valorCompra: input.valor,
      },
      ipAddress: input.ipAddress,
    });

    if (!input.skipNotifications) {
      // Disparo assíncrono (non-blocking) de notificação ao consumidor para não impactar a velocidade do caixa
      void notificacoesService
        .notifyPointsEarned({
          tenantId: input.tenantId,
          customerId: result.cliente.id,
          pointsEarned: result.pontosGanhos,
        })
        .catch((err) => {
          console.error("[TransacoesService] Falha ao disparar notificação de pontos ganhos:", err);
        });
    }

    return {
      pontosGanhos: result.pontosGanhos,
      cliente: result.cliente,
    };
  }
}

export const transacoesService = new TransacoesService();
