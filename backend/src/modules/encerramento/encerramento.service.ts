import { and, eq, inArray, isNotNull, isNull, lte, notInArray, sql } from "drizzle-orm";
import { supabaseAuthGateway } from "../../infra/auth/supabase-auth.gateway.js";
import { db } from "../../infra/database/db.js";
import { auditLogs, consumerProfiles, consumerSignupRequests, tenants, tenantUsers } from "../../infra/database/schema.js";
import { EmailService } from "../../infra/email/email.service.js";
import { storageGateway } from "../../infra/storage/storage.gateway.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors/app-error.js";
import { stripeService } from "../billing/stripe.service.js";
import { DOCUMENTO_EXCLUIDO } from "../clientes/exclusao-dados.service.js";

export const PRAZO_DESISTENCIA_DIAS = 7;
const LOJAS_POR_EXECUCAO = 5;
export const NOME_ENCERRADO = "Estabelecimento encerrado";

const BUCKETS_DA_LOJA = ["tenant-logos", "tenant-rewards"];

/** Cobranças têm prazo legal de guarda; a auditoria é apagada à parte, menos as provas abaixo. */
const TABELAS_PRESERVADAS = ["stripe_invoices", "audit_logs"];
/** Provas sem dados pessoais: aceite dos Termos e o próprio pedido de encerramento. */
export const ACOES_PRESERVADAS = ["ACCEPT_TERMS", "REQUEST_TENANT_CLOSURE", "CANCEL_TENANT_CLOSURE", "CLOSE_TENANT"];
/** Tudo que não estiver aqui e aceitar nulo é apagado da linha da loja, inclusive colunas criadas no futuro. */
const COLUNAS_PRESERVADAS = [
  "is_active",
  "created_at",
  "updated_at",
  "stripe_customer_id",
  "closure_scheduled_at",
  "closed_at",
];

/** Linha ainda referenciada: 23503 até o PostgreSQL 17; vínculos RESTRICT passaram a 23001 no 18. */
const ERROS_DE_VINCULO = ["23503", "23001"];

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Autor = { tenantId: string; operatorId: string; ipAddress?: string };

const normalizar = (texto: string) => texto.trim().replace(/\s+/g, " ").toLowerCase();

export class EncerramentoService {
  /** O que a loja precisa saber antes de decidir. */
  async obterResumo(tenantId: string) {
    const [loja] = await db
      .select({
        scheduledFor: tenants.closureScheduledAt,
        stripeSubscriptionId: tenants.stripeSubscriptionId,
        periodEnd: tenants.subscriptionCurrentPeriodEnd,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    if (!loja) throw new NotFoundError("Estabelecimento não encontrado.");

    const { rows } = await db.execute<{ clientes: string; com_saldo: string; pontos: string; cashback: string }>(sql`
      WITH saldos AS (
        SELECT c.id,
          COALESCE((SELECT SUM(t.remaining_points) FROM transactions t
            WHERE t.customer_id = c.id AND (t.expires_at IS NULL OR t.expires_at > now())), 0) AS pontos,
          COALESCE((SELECT SUM(l.remaining_cents) FROM cashback_lots l
            WHERE l.customer_id = c.id AND l.status = 'active' AND l.expires_at > now()), 0) AS cashback
        FROM customers c
        WHERE c.tenant_id = ${tenantId} AND c.deleted_at IS NULL
      )
      SELECT COUNT(*) AS clientes,
        COUNT(*) FILTER (WHERE pontos > 0 OR cashback > 0) AS com_saldo,
        COALESCE(SUM(pontos), 0) AS pontos,
        COALESCE(SUM(cashback), 0) AS cashback
      FROM saldos
    `);
    const saldo = rows[0];

    return {
      scheduledFor: loja.scheduledFor,
      noticeDays: PRAZO_DESISTENCIA_DIAS,
      customers: Number(saldo.clientes),
      customersWithBalance: Number(saldo.com_saldo),
      points: Number(saldo.pontos),
      cashbackCents: Number(saldo.cashback),
      subscriptionPeriodEnd: loja.stripeSubscriptionId ? loja.periodEnd : null,
      trialEnd: loja.stripeSubscriptionId ? null : loja.periodEnd,
    };
  }

  /** Quem chama já confirmou a senha. A loja continua funcionando até a data marcada. */
  async solicitar(input: Autor & { confirmName: string }) {
    const [loja] = await db.select().from(tenants).where(eq(tenants.id, input.tenantId));
    if (!loja) throw new NotFoundError("Estabelecimento não encontrado.");
    if (loja.closureScheduledAt) throw new ConflictError("O encerramento desta conta já está marcado.");
    if (normalizar(loja.name) !== normalizar(input.confirmName)) {
      throw new AppError("O nome digitado não é o do estabelecimento. Nada foi alterado.", 400);
    }

    // Marca primeiro: a partir daqui a cobrança recusa contratar ou religar, e só então a Stripe é consultada.
    const scheduledFor = new Date(Date.now() + PRAZO_DESISTENCIA_DIAS * 24 * 60 * 60 * 1000).toISOString();
    const [marcada] = await db
      .update(tenants)
      .set({ closureScheduledAt: scheduledFor })
      .where(and(eq(tenants.id, input.tenantId), eq(tenants.isActive, true), isNull(tenants.closureScheduledAt)))
      .returning();
    if (!marcada) throw new ConflictError("O encerramento desta conta já está marcado.");

    try {
      if (marcada.stripeSubscriptionId && !marcada.cancelAtPeriodEnd) await stripeService.cancelSubscription(input.tenantId);
      if (marcada.stripeCustomerId) await stripeService.stopFutureCharges(marcada.stripeCustomerId);
      await db.transaction((tx) => this.registrar(tx, input, "REQUEST_TENANT_CLOSURE", { scheduledFor }));
    } catch (error) {
      // Sem a garantia de que nada mais será cobrado, o pedido falha inteiro.
      await db
        .update(tenants)
        .set({ closureScheduledAt: null })
        .where(and(eq(tenants.id, input.tenantId), eq(tenants.closureScheduledAt, scheduledFor)));
      throw error;
    }

    await this.avisarAdministradores(await this.emailsDosAdministradores(input.tenantId), loja.name, {
      titulo: "Encerramento da conta marcado",
      corpo:
        `A conta do estabelecimento ${loja.name} no Pontus será encerrada em ${this.dataPorExtenso(scheduledFor)}, ` +
        "e todos os dados do programa serão apagados.\n\n" +
        "Até lá, tudo continua funcionando. Avise seus clientes para usarem o saldo e baixe a cópia dos dados.\n\n" +
        "Não foi você ou mudou de ideia? Entre no painel, em Configurações, e cancele o encerramento.",
      comLink: true,
    });
    return { scheduledFor };
  }

  async desistir(input: Autor) {
    await db.transaction(async (tx) => {
      // is_active passa a false no instante em que a exclusão começa: daí em diante não há mais o que recuperar.
      const recuperadas = await tx
        .update(tenants)
        .set({ closureScheduledAt: null })
        .where(and(eq(tenants.id, input.tenantId), eq(tenants.isActive, true), isNotNull(tenants.closureScheduledAt)))
        .returning({ id: tenants.id });
      if (recuperadas.length === 0) throw new ConflictError("Não há encerramento marcado para esta conta.");
      await this.registrar(tx, input, "CANCEL_TENANT_CLOSURE", {});
    });
  }

  /** Chamado pela tarefa agendada. Uma loja com erro não impede as outras e é tentada de novo na próxima vez. */
  async executarVencidos(ids?: string[]) {
    const vencidas = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(
        and(
          lte(tenants.closureScheduledAt, new Date().toISOString()),
          isNull(tenants.closedAt),
          ids ? inArray(tenants.id, ids) : undefined
        )
      )
      .orderBy(tenants.closureScheduledAt)
      .limit(100);

    const resultado = { closed: 0, failed: 0 };
    for (const { id } of vencidas) {
      // Só as encerradas contam para o limite: lojas com erro não podem segurar as que vêm depois.
      if (resultado.closed === LOJAS_POR_EXECUCAO) break;
      try {
        if (await this.encerrar(id)) resultado.closed++;
      } catch (error) {
        resultado.failed++;
        console.error(`[Encerramento] Falha ao encerrar a loja ${id}:`, error);
      }
    }
    return resultado;
  }

  /** Cada etapa pode ser repetida sem efeito colateral, porque uma falha no meio recomeça do início. */
  private async encerrar(tenantId: string) {
    // Primeiro fecha a porta, já confirmado no banco: ninguém mais lança compras nem desiste a partir daqui.
    const [loja] = await db
      .update(tenants)
      .set({ isActive: false })
      .where(
        and(
          eq(tenants.id, tenantId),
          lte(tenants.closureScheduledAt, new Date().toISOString()),
          isNull(tenants.closedAt)
        )
      )
      .returning({ name: tenants.name, stripeCustomerId: tenants.stripeCustomerId });
    if (!loja) return false;

    if (loja.stripeCustomerId) await stripeService.cancelAllSubscriptionsNow(loja.stripeCustomerId);
    for (const bucket of BUCKETS_DA_LOJA) await storageGateway.removeFolder(bucket, tenantId);
    const emails = await this.emailsDosAdministradores(tenantId);

    const encerrou = await db.transaction(async (tx) => {
      const [aberta] = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(and(eq(tenants.id, tenantId), isNull(tenants.closedAt)))
        .for("update");
      if (!aberta) return false;

      const equipe = await tx
        .selectDistinct({ userId: tenantUsers.userId })
        .from(tenantUsers)
        .where(and(eq(tenantUsers.tenantId, tenantId), isNotNull(tenantUsers.userId)));
      const { rows: perfis } = await tx.execute<{ id: string }>(sql`
        SELECT consumer_profile_id AS id FROM customers WHERE tenant_id = ${tenantId}
        UNION
        SELECT consumer_profile_id FROM contact_verifications WHERE tenant_id = ${tenantId}
      `);

      await this.apagarTabelasDaLoja(tx, tenantId);
      await tx
        .delete(auditLogs)
        .where(and(eq(auditLogs.tenantId, tenantId), notInArray(auditLogs.action, ACOES_PRESERVADAS)));
      await tx.update(auditLogs).set({ ipAddress: null }).where(eq(auditLogs.tenantId, tenantId));
      await tx
        .update(consumerSignupRequests)
        .set({ counterConfirmedTenantId: null })
        .where(eq(consumerSignupRequests.counterConfirmedTenantId, tenantId));

      await this.apagarPerfisSemDono(tx, perfis.map((p) => p.id));
      await this.esvaziarLoja(tx, tenantId);
      await tx.insert(auditLogs).values({
        tenantId,
        action: "CLOSE_TENANT",
        entityType: "TENANT_CONFIG",
        entityId: tenantId,
        status: "SUCESSO",
      });

      // Por último: se um login não puder ser apagado, o banco volta atrás e a próxima execução tenta de novo.
      for (const { userId } of equipe) await this.apagarLoginDaEquipe(tx, userId!);
      return true;
    });

    if (encerrou) {
      await this.avisarAdministradores(emails, loja.name, {
        titulo: "Conta encerrada",
        corpo:
          `A conta do estabelecimento ${loja.name} no Pontus foi encerrada e os dados do programa foram apagados.\n\n` +
          "Guardamos só os registros de cobrança, pelo prazo que a lei exige, e o registro deste encerramento.\n\n" +
          "Obrigado por ter usado o Pontus.",
      });
    }
    return encerrou;
  }

  /**
   * Percorre toda tabela que tenha tenant_id, inclusive as que ainda não estão no schema (PDV já existe no banco).
   * Algumas não têm vínculo com tenants em produção, então a exclusão em cascata não serve. A ordem sai das
   * próprias travas do banco: o que ainda está em uso por outra tabela é tentado de novo na volta seguinte.
   */
  private async apagarTabelasDaLoja(tx: Tx, tenantId: string) {
    const { rows } = await tx.execute<{ nome: string }>(sql`
      SELECT c.table_name AS nome
      FROM information_schema.columns c
      JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.column_name = 'tenant_id'
      ORDER BY 1
    `);
    let pendentes = rows.map((r) => r.nome).filter((nome) => !TABELAS_PRESERVADAS.includes(nome));

    while (pendentes.length > 0) {
      const emUso: string[] = [];
      let ultimoErro: unknown;
      for (const nome of pendentes) {
        try {
          await tx.transaction((ponto) =>
            ponto.execute(sql`DELETE FROM ${sql.identifier(nome)} WHERE tenant_id = ${tenantId}`)
          );
        } catch (error) {
          if (!ERROS_DE_VINCULO.includes((error as { code?: string }).code ?? "")) throw error;
          ultimoErro = error;
          emUso.push(nome);
        }
      }
      if (emUso.length === pendentes.length) throw ultimoErro;
      pendentes = emUso;
    }
  }

  /** Quem tem conta própria ou participa de outra loja continua; os demais só existiam por causa desta. */
  private async apagarPerfisSemDono(tx: Tx, ids: string[]) {
    if (ids.length === 0) return;
    const { rows } = await tx.execute<{ document: string }>(sql`
      DELETE FROM ${consumerProfiles} p
      WHERE p.id = ANY(${sql.param(ids)}::uuid[])
        AND p.auth_user_id IS NULL
        AND p.document <> ${DOCUMENTO_EXCLUIDO}
        AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.consumer_profile_id = p.id)
      RETURNING p.document
    `);
    if (rows.length === 0) return;
    await tx.execute(sql`
      DELETE FROM ${consumerSignupRequests} WHERE document = ANY(${sql.param(rows.map((r) => r.document))}::text[])
    `);
  }

  private async esvaziarLoja(tx: Tx, tenantId: string) {
    const { rows } = await tx.execute<{ nome: string }>(sql`
      SELECT column_name AS nome FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tenants' AND is_nullable = 'YES'
    `);
    const limpar = rows.map((r) => r.nome).filter((nome) => !COLUNAS_PRESERVADAS.includes(nome));
    await tx.execute(sql`
      UPDATE tenants SET ${sql.join(limpar.map((nome) => sql`${sql.identifier(nome)} = NULL`), sql`, `)}
      WHERE id = ${tenantId}
    `);
    await tx
      .update(tenants)
      .set({ name: NOME_ENCERRADO, subscriptionStatus: "canceled", cancelAtPeriodEnd: false, closedAt: new Date().toISOString() })
      .where(eq(tenants.id, tenantId));
  }

  private async apagarLoginDaEquipe(tx: Tx, userId: string) {
    const [outraLoja] = await tx
      .select({ id: tenantUsers.id })
      .from(tenantUsers)
      .where(eq(tenantUsers.userId, userId))
      .limit(1);
    const [consumidor] = await tx
      .select({ id: consumerProfiles.id })
      .from(consumerProfiles)
      .where(eq(consumerProfiles.authUserId, userId))
      .limit(1);

    const { error } =
      outraLoja || consumidor
        ? await supabaseAuthGateway.admin.updateUserById(userId, { user_metadata: { tenantName: null, adminName: null } })
        : await supabaseAuthGateway.admin.deleteUser(userId);
    if (!error || error.status === 404) return;

    // A resposta pode se perder depois de o login já ter sido apagado.
    const { error: consulta } = await supabaseAuthGateway.admin.getUserById(userId);
    if (consulta?.status !== 404) throw error;
  }

  private async registrar(tx: Tx, autor: Autor, action: string, metadata: object) {
    await tx.insert(auditLogs).values({
      tenantId: autor.tenantId,
      operatorId: autor.operatorId,
      action,
      entityType: "TENANT_CONFIG",
      entityId: autor.tenantId,
      metadata: JSON.stringify(metadata),
      status: "SUCESSO",
      ipAddress: autor.ipAddress || null,
    });
  }

  private async emailsDosAdministradores(tenantId: string) {
    const administradores = await db
      .select({ userId: tenantUsers.userId })
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          eq(tenantUsers.role, "admin"),
          eq(tenantUsers.isActive, true),
          isNull(tenantUsers.deletedAt),
          isNotNull(tenantUsers.userId)
        )
      );
    const emails: string[] = [];
    for (const { userId } of administradores) {
      try {
        const { data } = await supabaseAuthGateway.admin.getUserById(userId!);
        if (data.user?.email) emails.push(data.user.email);
      } catch (error) {
        console.error("[Encerramento] Não foi possível obter o e-mail de um administrador:", error);
      }
    }
    return emails;
  }

  /** O aviso é um complemento: sem ele o encerramento continua valendo. */
  private async avisarAdministradores(
    emails: string[],
    tenantName: string,
    aviso: { titulo: string; corpo: string; comLink?: boolean }
  ) {
    for (const email of emails) await EmailService.getInstance().sendTenantNotice(email, { tenantName, ...aviso });
  }

  private dataPorExtenso(iso: string) {
    return new Date(iso).toLocaleDateString("pt-BR", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "America/Sao_Paulo",
    });
  }
}

export const encerramentoService = new EncerramentoService();
