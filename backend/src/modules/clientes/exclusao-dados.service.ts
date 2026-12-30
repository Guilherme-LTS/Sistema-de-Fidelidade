import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { db } from "../../infra/database/db.js";
import {
  auditLogs,
  cashbackLedger,
  cashbackLots,
  cashbackRedemptions,
  consumerProfiles,
  consumerSignupRequests,
  contactVerifications,
  customerBonusClaims,
  customers,
  expirationItems,
  expirations,
  notificationOutbox,
  notifications,
  tenantReviews,
  tenantUsers,
  transactions,
} from "../../infra/database/schema.js";
import { CAMPOS_PESSOAIS_AUDITORIA } from "../../shared/audit.service.js";
import { AppError, NotFoundError } from "../../shared/errors/app-error.js";

/**
 * Perfil único que assume o lugar de quem pediu exclusão. Nunca é um CPF válido, então nenhuma busca o encontra,
 * e por ser o mesmo para todos não permite ligar o histórico de uma loja ao de outra.
 */
export const DOCUMENTO_EXCLUIDO = "EXCLUIDO";
const NOME_EXCLUIDO = "Cliente excluído";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Vinculo = { id: number; tenantId: string };
type Perfil = { id: string; document: string };

export class ExclusaoDadosService {
  /** A loja atende o pedido de um cliente dela. Outras lojas e a conta pessoal no Pontus não são tocadas. */
  async excluirDaLoja(input: {
    tenantId: string;
    customerId: number;
    document: string;
    operatorId: string | null;
    ipAddress?: string;
  }) {
    await db.transaction(async (tx) => {
      const [alvo] = await tx
        .select({
          profileId: consumerProfiles.id,
          document: consumerProfiles.document,
          authUserId: consumerProfiles.authUserId,
        })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(
          and(
            eq(customers.id, input.customerId),
            eq(customers.tenantId, input.tenantId),
            isNull(customers.deletedAt)
          )
        )
        .for("update");

      if (!alvo) throw new NotFoundError("Cliente não encontrado neste estabelecimento.");
      if (alvo.document !== input.document.replace(/\D/g, "")) {
        throw new AppError("O CPF digitado não é o deste cliente. Nada foi excluído.", 400);
      }

      const perfil = { id: alvo.profileId, document: alvo.document };
      const perfilExcluidoId = await this.obterPerfilExcluido(tx);
      await this.anonimizarVinculo(tx, { id: input.customerId, tenantId: input.tenantId }, perfil, perfilExcluidoId, {
        origem: "loja",
        operatorId: input.operatorId,
        ipAddress: input.ipAddress,
      });

      const [outroVinculo] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.consumerProfileId, perfil.id))
        .limit(1);

      // Sem conta própria e sem outra loja, ninguém mais precisa deste cadastro.
      if (!alvo.authUserId && !outroVinculo) {
        await this.apagarPerfil(tx, perfil, perfilExcluidoId);
      }
    });
  }

  /** A própria pessoa apaga a conta e o histórico em todas as lojas. Quem chama já confirmou a senha. */
  async excluirContaDoConsumidor(input: { authUserId: string; email?: string }) {
    await db.transaction(async (tx) => {
      const [perfil] = await tx
        .select({ id: consumerProfiles.id, document: consumerProfiles.document })
        .from(consumerProfiles)
        .where(eq(consumerProfiles.authUserId, input.authUserId))
        .for("update");

      if (!perfil) throw new NotFoundError("Perfil não encontrado.");

      const perfilExcluidoId = await this.obterPerfilExcluido(tx);
      const vinculos = await tx
        .select({ id: customers.id, tenantId: customers.tenantId })
        .from(customers)
        .where(eq(customers.consumerProfileId, perfil.id))
        .orderBy(customers.id)
        .for("update");

      for (const vinculo of vinculos) {
        if (!vinculo.tenantId) continue;
        await this.anonimizarVinculo(tx, { id: vinculo.id, tenantId: vinculo.tenantId }, perfil, perfilExcluidoId, {
          origem: "cliente",
          operatorId: null,
        });
      }

      await this.apagarPerfil(tx, perfil, perfilExcluidoId, input.email);

      // Por último e dentro da transação: se o login não puder ser apagado, nada é apagado e a pessoa tenta de novo.
      await this.apagarLogin(tx, input.authUserId);
    });
  }

  private async obterPerfilExcluido(tx: Tx) {
    await tx
      .insert(consumerProfiles)
      .values({ document: DOCUMENTO_EXCLUIDO, name: NOME_EXCLUIDO, deletedAt: new Date().toISOString() })
      .onConflictDoNothing({ target: consumerProfiles.document });

    const [perfil] = await tx
      .select({ id: consumerProfiles.id })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.document, DOCUMENTO_EXCLUIDO));
    return perfil.id;
  }

  /** Mantém valores e datas (os totais da loja não mudam) e remove tudo que diz de quem eles são. */
  private async anonimizarVinculo(
    tx: Tx,
    vinculo: Vinculo,
    perfil: Perfil,
    perfilExcluidoId: string,
    registro: { origem: "loja" | "cliente"; operatorId: string | null; ipAddress?: string }
  ) {
    const { id: customerId, tenantId } = vinculo;
    const nowIso = new Date().toISOString();

    await this.encerrarPontos(tx, vinculo, nowIso);
    await this.encerrarCashback(tx, vinculo, nowIso);

    // Referências externas ligariam a compra à pessoa no sistema de caixa; motivos são texto livre da loja.
    await tx.update(transactions).set({ externalOrderRef: null }).where(eq(transactions.customerId, customerId));
    await tx
      .update(cashbackLots)
      .set({ externalOrderRef: null, metadata: sql`${cashbackLots.metadata} - ARRAY['reason', 'reversalReason']` })
      .where(eq(cashbackLots.customerId, customerId));
    await tx
      .update(cashbackRedemptions)
      .set({ externalOrderRef: null, reversalReason: null })
      .where(eq(cashbackRedemptions.customerId, customerId));
    await tx
      .update(cashbackLedger)
      .set({ reason: null, metadata: sql`${cashbackLedger.metadata} - 'reason'` })
      .where(eq(cashbackLedger.customerId, customerId));

    await tx.delete(customerBonusClaims).where(eq(customerBonusClaims.customerId, customerId));
    // A nota continua na média da loja; o comentário é texto livre e sai.
    await tx
      .update(tenantReviews)
      .set({ consumerProfileId: perfilExcluidoId, comment: null })
      .where(and(eq(tenantReviews.tenantId, tenantId), eq(tenantReviews.consumerProfileId, perfil.id)));

    await tx
      .delete(notificationOutbox)
      .where(and(eq(notificationOutbox.tenantId, tenantId), eq(notificationOutbox.consumerProfileId, perfil.id)));
    await tx
      .delete(notifications)
      .where(and(eq(notifications.tenantId, tenantId), eq(notifications.consumerProfileId, perfil.id)));
    await tx
      .delete(contactVerifications)
      .where(and(eq(contactVerifications.tenantId, tenantId), eq(contactVerifications.consumerProfileId, perfil.id)));

    await this.limparAuditoria(
      tx,
      sql`tenant_id = ${tenantId}`,
      sql`(metadata::jsonb ->> 'clienteId' = ${String(customerId)}
        OR metadata::jsonb ->> 'customerId' = ${String(customerId)}
        OR (entity_type = 'CUSTOMER' AND entity_id = ${String(customerId)})
        OR metadata::jsonb ->> 'clienteCpf' = ${perfil.document})`
    );

    await tx
      .update(customers)
      .set({
        consumerProfileId: perfilExcluidoId,
        whatsappPhone: null,
        whatsappOptInAt: null,
        deletedAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(customers.id, customerId));

    // Prova de que o pedido foi atendido, sem dizer de quem era. Na mesma transação: sem registro, sem exclusão.
    await tx.insert(auditLogs).values({
      tenantId,
      operatorId: registro.operatorId,
      action: "DELETE_CUSTOMER",
      entityType: "CUSTOMER",
      entityId: String(customerId),
      metadata: JSON.stringify({ clienteId: customerId, origem: registro.origem }),
      status: "SUCESSO",
      ipAddress: registro.ipAddress || null,
    });
  }

  private async encerrarPontos(tx: Tx, { id: customerId, tenantId }: Vinculo, nowIso: string) {
    const abertas = await tx
      .select({ id: transactions.id, pontos: transactions.remainingPoints })
      .from(transactions)
      .where(and(eq(transactions.customerId, customerId), gt(transactions.remainingPoints, 0)))
      .orderBy(transactions.id)
      .for("update");
    if (abertas.length === 0) return;

    const [expiracao] = await tx
      .insert(expirations)
      .values({ customerId, tenantId, pointsExpired: abertas.reduce((total, t) => total + t.pontos, 0) })
      .returning({ id: expirations.id });
    await tx.insert(expirationItems).values(
      abertas.map((t) => ({ expirationId: expiracao.id, transactionId: t.id, pointsDeducted: t.pontos }))
    );
    await tx
      .update(transactions)
      .set({ remainingPoints: 0, updatedAt: nowIso })
      .where(eq(transactions.customerId, customerId));
  }

  private async encerrarCashback(tx: Tx, { id: customerId, tenantId }: Vinculo, nowIso: string) {
    const abertos = await tx
      .select({ id: cashbackLots.id, centavos: cashbackLots.remainingCents })
      .from(cashbackLots)
      .where(
        and(
          eq(cashbackLots.customerId, customerId),
          eq(cashbackLots.status, "active"),
          gt(cashbackLots.remainingCents, 0)
        )
      )
      .orderBy(cashbackLots.id)
      .for("update");
    if (abertos.length === 0) return;

    let saldo = abertos.reduce((total, lote) => total + lote.centavos, 0);
    for (const lote of abertos) {
      saldo -= lote.centavos;
      await tx
        .update(cashbackLots)
        .set({ remainingCents: 0, status: "expired", updatedAt: nowIso })
        .where(eq(cashbackLots.id, lote.id));
      await tx.insert(cashbackLedger).values({
        tenantId,
        customerId,
        entryType: "DEBIT_EXPIRATION",
        deltaCents: -lote.centavos,
        balanceAfterCents: saldo,
        lotId: lote.id,
      });
    }
  }

  /** O CASE garante que o texto só é lido como JSON quando é um objeto JSON. */
  private async limparAuditoria(tx: Tx, escopo: ReturnType<typeof sql>, daPessoa: ReturnType<typeof sql>) {
    const campos = sql.join(CAMPOS_PESSOAIS_AUDITORIA.map((campo) => sql`${campo}::text`), sql`, `);
    await tx.execute(sql`
      UPDATE audit_logs
      SET metadata = (metadata::jsonb - ARRAY[${campos}])::text
      WHERE ${escopo}
        AND CASE WHEN metadata LIKE '{%' THEN ${daPessoa} ELSE false END
    `);
  }

  /** Preferências, avisos e códigos restantes somem em cascata com o perfil. */
  private async apagarPerfil(tx: Tx, perfil: Perfil, perfilExcluidoId: string, email?: string) {
    await tx
      .delete(consumerSignupRequests)
      .where(
        or(
          eq(consumerSignupRequests.document, perfil.document),
          email ? sql`lower(${consumerSignupRequests.email}) = ${email.toLowerCase()}` : undefined
        )
      );
    await tx
      .update(tenantReviews)
      .set({ consumerProfileId: perfilExcluidoId, comment: null })
      .where(eq(tenantReviews.consumerProfileId, perfil.id));
    await this.limparAuditoria(tx, sql`true`, sql`metadata::jsonb ->> 'clienteCpf' = ${perfil.document}`);
    await tx.delete(consumerProfiles).where(eq(consumerProfiles.id, perfil.id));
  }

  private async apagarLogin(tx: Tx, authUserId: string) {
    const [usuarioDeLoja] = await tx
      .select({ id: tenantUsers.id })
      .from(tenantUsers)
      .where(eq(tenantUsers.userId, authUserId))
      .limit(1);

    // O mesmo login também entra no painel de uma loja: fica o acesso, saem os dados de cliente.
    const { error } = usuarioDeLoja
      ? await supabaseAuthGateway.admin.updateUserById(authUserId, {
          user_metadata: { document: null, isConsumer: null },
        })
      : await supabaseAuthGateway.admin.deleteUser(authUserId);

    if (error && error.status !== 404) {
      // A resposta pode se perder depois de o login já ter sido apagado: nesse caso a exclusão tem de seguir,
      // ou os dados voltariam para uma conta em que a pessoa não consegue mais entrar.
      if (!usuarioDeLoja) {
        const { error: consulta } = await supabaseAuthGateway.admin.getUserById(authUserId);
        if (consulta?.status === 404) return;
      }
      throw new AppError("Não foi possível concluir a exclusão agora. Nada foi apagado. Tente de novo.", 502);
    }
  }
}

export const exclusaoDadosService = new ExclusaoDadosService();
