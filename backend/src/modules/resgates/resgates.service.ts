import { eq, and, asc, gte, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { rewards, redemptions, transactions, customers, redemptionItems } from "../../infra/database/schema.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors/app-error.js";
import { clientesService } from "../clientes/clientes.service.js";
import { logAuditEvent } from "../../shared/audit.service.js";
import { notificacoesService } from "../notificacoes/notificacoes.service.js";

type ResgatarPremioInput = {
  tenantId: string;
  operatorId?: string;
  authUserId?: string;
  document: string;
  rewardId: number;
  ipAddress?: string;
};

export class ResgatesService {
  async resgatarPremio(input: ResgatarPremioInput) {
    const result = await db.transaction(async (tx) => {
      // 1. Validar recompensa
      const recompensa = await tx.query.rewards.findFirst({
        where: (r, { eq, and }) => and(
          eq(r.id, input.rewardId),
          eq(r.tenantId, input.tenantId),
          eq(r.isActive, true),
          sql`${r.deletedAt} IS NULL`
        )
      });

      if (!recompensa) {
        throw new NotFoundError("Recompensa não encontrada ou inativa.");
      }

      // 2. Buscar cliente e adquirir lock exclusivo de linha para evitar race conditions.
      //    Sem este lock, dois resgates simultâneos do mesmo cliente podem ambos ler o
      //    mesmo saldo disponível, ambos serem aprovados, e ambos deduzirem — resultando
      //    em pontos gastos duas vezes. O FOR UPDATE garante serialização.
      const cliente = await clientesService.buscarPorCpf(input.tenantId, input.document);
      
      if (!cliente) {
        throw new NotFoundError("Cliente não encontrado.");
      }

      // Lock de linha no customer — o segundo request vai bloquear aqui até o primeiro commit
      await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.id, cliente.id))
        .for("update");

      const now = new Date().toISOString();

      // 3. Ler saldo disponível DENTRO da transação (após lock FOR UPDATE) filtrando status = 'active'
      const historicoPositivo = await tx
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.customerId, cliente.id),
            eq(transactions.tenantId, input.tenantId),
            eq(transactions.status, "active"),
            sql`${transactions.availableAt} <= ${now}`,
            sql`${transactions.expiresAt} > ${now}`,
            sql`${transactions.remainingPoints} > 0`
          )
        )
        .orderBy(asc(transactions.expiresAt))
        .for("update");

      const pontosDisponiveis = historicoPositivo.reduce(
        (acc, t) => acc + (t.remainingPoints || 0),
        0
      );

      if (pontosDisponiveis < recompensa.pointsCost) {
        throw new AppError(`Saldo insuficiente. O cliente possui ${pontosDisponiveis} pontos, mas o prêmio custa ${recompensa.pointsCost} pontos.`);
      }

      // 4. Registrar Resgate primeiro para obter o ID
      const [resgate] = await tx.insert(redemptions).values({
        customerId: cliente.id,
        rewardId: recompensa.id,
        pointsSpent: recompensa.pointsCost,
        operatorId: input.operatorId,
        tenantId: input.tenantId,
      }).returning();

      // 5. FIFO Dedução

      let pontosRestantesParaDeduzir = recompensa.pointsCost;
      const ledgerItems = [];

      for (const transacao of historicoPositivo) {
        if (pontosRestantesParaDeduzir <= 0) break;

        const pontosDaTransacao = transacao.remainingPoints;
        const pontosAdeduzir = Math.min(pontosRestantesParaDeduzir, pontosDaTransacao);

        // Atualizar transação
        const updatedTxRows = await tx
          .update(transactions)
          .set({
            remainingPoints: sql`${transactions.remainingPoints} - ${pontosAdeduzir}`,
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(transactions.id, transacao.id),
              eq(transactions.status, "active"),
              gte(transactions.remainingPoints, pontosAdeduzir)
            )
          )
          .returning({ id: transactions.id });

        if (updatedTxRows.length === 0) {
          throw new ConflictError(
            "Saldo de pontos alterado concorrentemente. Tente novamente."
          );
        }

        // Registrar no ledger
        ledgerItems.push({
          redemptionId: resgate.id,
          transactionId: transacao.id,
          pointsDeducted: pontosAdeduzir,
        });

        pontosRestantesParaDeduzir -= pontosAdeduzir;
      }

      if (pontosRestantesParaDeduzir > 0) {
        // Isso não deveria acontecer porque verificamos o saldo global, mas previne anomalias de concorrência
        throw new AppError("Erro na dedução de pontos. Saldo insuficiente ou transações inválidas.");
      }

      // 5. Inserir itens de consumo
      if (ledgerItems.length > 0) {
        await tx.insert(redemptionItems).values(ledgerItems);
      }

      return {
        resgate,
        recompensa: {
          name: recompensa.name,
          pointsCost: recompensa.pointsCost,
        },
        cliente: {
          id: cliente.id,
          nome: cliente.nome,
          document: cliente.document,
        }
      };
    });

    // Registrar o evento na Auditoria
    await logAuditEvent({
      tenantId: input.tenantId,
      operatorId: input.authUserId,
      action: 'REDEEM_REWARD',
      entityType: 'REDEMPTION',
      entityId: String(result.resgate.id),
      metadata: {
        clienteId: result.cliente.id,
        clienteNome: result.cliente.nome,
        clienteCpf: result.cliente.document,
        pontosGastos: result.recompensa.pointsCost,
        recompensaId: input.rewardId,
        recompensaNome: result.recompensa.name,
      },
      ipAddress: input.ipAddress,
    });

    // Disparo assíncrono (non-blocking) de notificação de resgate confirmado
    void notificacoesService
      .notifyRewardRedeemed({
        tenantId: input.tenantId,
        customerId: result.cliente.id,
        rewardName: result.recompensa.name,
        pointsSpent: result.recompensa.pointsCost,
      })
      .catch((err) => {
        console.error("[ResgatesService] Falha ao disparar notificação de resgate:", err);
      });

    return result;
  }
}

export const resgatesService = new ResgatesService();
