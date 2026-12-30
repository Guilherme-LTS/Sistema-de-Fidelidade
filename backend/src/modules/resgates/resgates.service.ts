import { lockActiveCustomer } from "../../shared/customer-lock.js";
import { eq, and, asc, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { rewards, redemptions, transactions, redemptionItems } from "../../infra/database/schema.js";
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
  /** Custo que o caixa viu e confirmou. */
  pointsCost?: number;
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

      // A loja pode ter mudado o preço com a tela do caixa aberta: só cobra o que foi confirmado com o cliente.
      if (input.pointsCost !== undefined && input.pointsCost !== recompensa.pointsCost) {
        throw new ConflictError(`O custo deste prêmio mudou para ${recompensa.pointsCost} pontos. Confirme de novo com o cliente.`);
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
      await lockActiveCustomer(tx, cliente.id);

      const saldoInfo = await clientesService.consultarSaldo(input.tenantId, input.document);

      if (saldoInfo.cliente.pontosDisponiveis < recompensa.pointsCost) {
        throw new AppError(`Saldo insuficiente. O cliente possui ${saldoInfo.cliente.pontosDisponiveis} pontos, mas o prêmio custa ${recompensa.pointsCost} pontos.`);
      }


      // 3. Registrar Resgate primeiro para obter o ID
      const [resgate] = await tx.insert(redemptions).values({
        customerId: cliente.id,
        rewardId: recompensa.id,
        pointsSpent: recompensa.pointsCost,
        operatorId: input.operatorId,
        tenantId: input.tenantId,
      }).returning();

      // 4. FIFO Dedução
      const now = new Date().toISOString();
      const historicoPositivo = await tx.query.transactions.findMany({
        where: (t, { eq, and }) => and(
          eq(t.customerId, cliente.id),
          eq(t.tenantId, input.tenantId),
          sql`${t.availableAt} <= ${now}`,
          sql`${t.expiresAt} > ${now}`,
          sql`${t.remainingPoints} > 0`
        ),
        orderBy: (t, { asc }) => [asc(t.expiresAt)],
      });

      let pontosRestantesParaDeduzir = recompensa.pointsCost;
      const ledgerItems = [];

      for (const transacao of historicoPositivo) {
        if (pontosRestantesParaDeduzir <= 0) break;

        const pontosDaTransacao = transacao.remainingPoints;
        const pontosAdeduzir = Math.min(pontosRestantesParaDeduzir, pontosDaTransacao);

        // Atualizar transação
        await tx.update(transactions)
          .set({
            remainingPoints: sql`${transactions.remainingPoints} - ${pontosAdeduzir}`,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(transactions.id, transacao.id));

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
