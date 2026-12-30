import { lockActiveCustomer } from "../../shared/customer-lock.js";
import { eq, and, gt, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import {
  auditLogs,
  consumerProfiles,
  customers,
  notificationOutbox,
  notifications,
  rewards,
  tenants,
  transactions,
} from "../../infra/database/schema.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors/app-error.js";
import { validateAndCleanCPF } from "../../shared/validators/cpf.js";
import { clientesService } from "../clientes/clientes.service.js";
import { whatsappClienteService } from "../clientes/whatsapp-cliente.service.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { DESFAZER_LANCAMENTO_HORAS, podeDesfazerLancamento } from "./desfazer-lancamento.js";
import { chaveAvisoPontos, chaveAvisoPremio, chaveEmailNaFila, notificacoesService } from "../notificacoes/notificacoes.service.js";

type LancarPontosInput = {
  tenantId: string;
  operatorId?: string;
  authUserId?: string;
  document: string;
  valor: number;
  nome?: string;
  lgpdConsentimento?: boolean;
  ipAddress?: string;
};

export class TransacoesService {
  async lancarPontos(input: LancarPontosInput) {
    if (input.valor <= 0) {
      throw new AppError("O valor da compra deve ser maior que zero.");
    }

    const cpfValidation = validateAndCleanCPF(input.document);
    if (!cpfValidation.isValid) {
      throw new AppError(cpfValidation.error || "CPF inválido.");
    }

    const cleanedDoc = cpfValidation.cleaned;

    // Buscar configurações do Tenant
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, input.tenantId),
      columns: {
        loyaltyGracePeriodDays: true,
        loyaltyExpirationDays: true,
        pointsConversionReal: true,
        loyaltyEnabled: true,
      }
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

    const pontosGanhos = Math.floor(input.valor / divisor);
    if (pontosGanhos === 0) {
      throw new AppError(`O valor da compra não é suficiente para gerar pontos. Valor mínimo para este estabelecimento: R$ ${divisor.toFixed(2).replace(".", ",")}.`);
    }

    const carenciaDias = tenant?.loyaltyGracePeriodDays || 0;
    const expiracaoDias = tenant?.loyaltyExpirationDays || 90;

    const now = new Date();
    const availableAt = new Date(now.getTime() + carenciaDias * 24 * 60 * 60 * 1000);
    const expiresAt = new Date(now.getTime() + expiracaoDias * 24 * 60 * 60 * 1000);

    let cliente: any = await clientesService.buscarPorCpf(input.tenantId, cleanedDoc);

    if (!cliente) {
      // O aceite dado a outra loja não vale para esta: o primeiro vínculo sempre exige consentimento.
      if (input.lgpdConsentimento !== true) {
        throw new AppError("Cliente ainda não vinculado a este estabelecimento. Para continuar, é necessário o aceite da LGPD.");
      }

      const perfilGlobal = await clientesService.buscarPerfilGlobalPorCpf(cleanedDoc);

      if (perfilGlobal) {
        // Se existe globalmente, vincula o cliente ao restaurante
        cliente = await clientesService.vincularPerfilExistente(input.tenantId, perfilGlobal, input.authUserId);
      } else {
        cliente = await clientesService.cadastrarCliente(input.tenantId, input.authUserId || "SISTEMA", {
          document: cleanedDoc,
          nome: input.nome, // O nome agora é 100% opcional, o próprio cliente preencherá no portal
          lgpdConsentimento: input.lgpdConsentimento,
        });
      }
    }

    // Antes de gravar: se esta consulta falhar, o caixa pode repetir sem lançar duas vezes.
    const whatsapp = await whatsappClienteService.consultar(input.tenantId, cliente.id);

    // Inserir a transação
    const novaTransacao = await db.transaction(async (tx) => {
      await lockActiveCustomer(tx, cliente.id);
      const [row] = await tx.insert(transactions).values({
        customerId: cliente.id,
        tenantId: input.tenantId,
        operatorId: input.operatorId,
        amountSpent: input.valor.toString(), // numeric column
        pointsEarned: pontosGanhos,
        remainingPoints: pontosGanhos,
        availableAt: availableAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      }).returning();
      return row;
    });

    // Registrar o evento na Auditoria
    await logAuditEvent({
      tenantId: input.tenantId,
      operatorId: input.authUserId,
      action: 'ADD_POINTS',
      entityType: 'TRANSACTION',
      entityId: String(novaTransacao.id),
      metadata: {
        clienteId: cliente.id,
        clienteNome: cliente.nome || cliente.name,
        clienteCpf: cliente.document,
        pontosGanhos,
        valorCompra: input.valor,
      },
      ipAddress: input.ipAddress,
    });

    // Disparo assíncrono (non-blocking) de notificação ao consumidor para não impactar a velocidade do caixa
    void notificacoesService
      .notifyPointsEarned({
        tenantId: input.tenantId,
        customerId: cliente.id,
        pointsEarned: pontosGanhos,
        transactionId: novaTransacao.id,
      })
      .catch((err) => {
        console.error("[TransacoesService] Falha ao disparar notificação de pontos ganhos:", err);
      });

    return {
      transacaoId: novaTransacao.id,
      pontosGanhos,
      /** Só quando há carência: até esta data os pontos não entram no saldo. */
      liberadoEm: carenciaDias > 0 ? availableAt.toISOString() : null,
      whatsapp,
      cliente: {
        id: cliente.id,
        nome: cliente.nome || cliente.name,
        document: cliente.document,
      }
    };
  }

  /**
   * Corrige um lançamento errado no caixa. O lançamento sai do saldo, do extrato e dos relatórios;
   * o que ele era fica na auditoria, gravada na mesma transação para nunca sumir sem rastro.
   */
  async desfazerLancamento(input: { tenantId: string; authUserId?: string; transacaoId: number; ipAddress?: string }) {
    return db.transaction(async (tx) => {
      const daLoja = and(eq(transactions.id, input.transacaoId), eq(transactions.tenantId, input.tenantId));
      const naoEncontrado = "Lançamento não encontrado. Ele pode já ter sido desfeito.";

      const [alvo] = await tx.select({ customerId: transactions.customerId }).from(transactions).where(daLoja);
      if (!alvo?.customerId) throw new NotFoundError(naoEncontrado);

      // Mesma trava do resgate: ninguém gasta estes pontos enquanto o lançamento é desfeito.
      await lockActiveCustomer(tx, alvo.customerId);

      const [lancamento] = await tx.select().from(transactions).where(daLoja).for("update");
      if (!lancamento) throw new NotFoundError(naoEncontrado);

      if (lancamento.source !== "purchase") {
        throw new AppError("Só lançamentos de compra podem ser desfeitos. Este é um bônus.");
      }
      if (lancamento.remainingPoints !== lancamento.pointsEarned) {
        throw new ConflictError("Não dá para desfazer: os pontos deste lançamento já foram usados ou venceram.");
      }
      if (!podeDesfazerLancamento(lancamento)) {
        throw new ConflictError(`Só dá para desfazer lançamentos das últimas ${DESFAZER_LANCAMENTO_HORAS} horas.`);
      }

      const [cliente] = await tx
        .select({ id: customers.id, profileId: consumerProfiles.id, nome: consumerProfiles.name, document: consumerProfiles.document })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(eq(customers.id, alvo.customerId));

      await tx.delete(transactions).where(daLoja);

      await tx.insert(auditLogs).values({
        tenantId: input.tenantId,
        operatorId: input.authUserId ?? null,
        action: "REVERSE_POINTS",
        entityType: "TRANSACTION",
        entityId: String(lancamento.id),
        metadata: JSON.stringify({
          clienteId: cliente.id,
          clienteNome: cliente.nome,
          clienteCpf: cliente.document,
          pontosDesfeitos: lancamento.pointsEarned,
          valorCompra: Number(lancamento.amountSpent),
          lancadoEm: lancamento.createdAt,
        }),
        status: "SUCESSO",
        ipAddress: input.ipAddress ?? null,
      });

      await this.retirarAvisosDoLancamento(tx, input.tenantId, cliente, lancamento);

      return {
        pontosDesfeitos: lancamento.pointsEarned,
        cliente: { id: cliente.id, nome: cliente.nome, document: cliente.document },
      };
    });
  }

  /** O cliente não pode continuar vendo "você ganhou" ou "prêmio liberado" por um lançamento que não vale mais. */
  private async retirarAvisosDoLancamento(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    tenantId: string,
    cliente: { id: number; profileId: string },
    lancamento: { id: number; createdAt: string | null }
  ) {
    const agora = new Date().toISOString();
    const [{ saldo }] = await tx
      .select({ saldo: sql<number>`COALESCE(SUM(${transactions.remainingPoints}), 0)::int` })
      .from(transactions)
      .where(and(
        eq(transactions.customerId, cliente.id),
        eq(transactions.tenantId, tenantId),
        sql`${transactions.availableAt} <= ${agora}`,
        gt(transactions.expiresAt, agora)
      ));

    // Quem desligou os avisos do painel só tem o e-mail na fila, sem aviso ligado a ele.
    const foraDoAlcance = await tx
      .select({ id: rewards.id })
      .from(rewards)
      .where(and(eq(rewards.tenantId, tenantId), gt(rewards.pointsCost, saldo)));
    // O desfazer vale por 24 horas: o aviso saiu no dia do lançamento ou no seguinte.
    const dias = [...new Set([new Date(lancamento.createdAt ?? agora).toISOString().slice(0, 10), agora.slice(0, 10)])];
    const chaves = [
      chaveAvisoPontos(lancamento.id),
      ...foraDoAlcance.flatMap((r) => dias.map((dia) => chaveAvisoPremio(tenantId, r.id, dia))),
    ];
    await tx.delete(notificationOutbox).where(and(
      eq(notificationOutbox.tenantId, tenantId),
      inArray(notificationOutbox.dedupeKey, chaves.map((c) => chaveEmailNaFila(cliente.profileId, c))),
      eq(notificationOutbox.status, "pending")
    ));

    const doCliente = and(eq(notifications.tenantId, tenantId), eq(notifications.consumerProfileId, cliente.profileId));
    const avisos = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(doCliente, sql`(
        ${eq(notifications.dedupeKey, chaveAvisoPontos(lancamento.id))}
        OR (${and(
          eq(notifications.type, "REWARD_UNLOCKED"),
          gte(notifications.createdAt, lancamento.createdAt ?? agora),
          sql`(${notifications.metadata} ->> 'points')::int > ${saldo}`
        )})
      )`));
    if (avisos.length === 0) return;

    const ids = avisos.map((a) => a.id);
    await tx.delete(notificationOutbox).where(and(
      inArray(notificationOutbox.notificationId, ids),
      eq(notificationOutbox.status, "pending")
    ));
    await tx.delete(notifications).where(inArray(notifications.id, ids));
  }
}

export const transacoesService = new TransacoesService();
