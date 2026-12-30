import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { auditLogs, consumerProfiles, customers } from "../../infra/database/schema.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors/app-error.js";
import { normalizeBrazilianPhone } from "../captacao/otp.utils.js";

/**
 * Número que a loja pode usar no WhatsApp, ou NULL. Sem conta, vale só o aceite dado a esta loja;
 * com conta, vale a escolha que a pessoa faz no próprio perfil. Recebe os apelidos de customers e consumer_profiles.
 */
export const whatsappAutorizadoSql = (cliente: string, perfil: string) =>
  sql.raw(`(CASE WHEN ${perfil}.auth_user_id IS NULL THEN ${cliente}.whatsapp_phone
    WHEN ${perfil}.whatsapp_opt_in THEN NULLIF(TRIM(${perfil}.phone), '') END)`);

export type WhatsappDoCliente = {
  telefone: string | null;
  /** Quem tem conta liga e desliga os avisos no próprio perfil; o caixa não altera. */
  temConta: boolean;
};

type Alvo = { tenantId: string; customerId: number; operatorId: string; ipAddress?: string };

export class WhatsappClienteService {
  async consultar(tenantId: string, customerId: number): Promise<WhatsappDoCliente> {
    const { rows } = await db.execute<{ telefone: string | null; tem_conta: boolean }>(sql`
      SELECT ${whatsappAutorizadoSql("c", "p")} AS telefone, p.auth_user_id IS NOT NULL AS tem_conta
      FROM customers c JOIN consumer_profiles p ON p.id = c.consumer_profile_id
      WHERE c.id = ${customerId} AND c.tenant_id = ${tenantId} AND c.deleted_at IS NULL
    `);
    const numero = rows[0]?.telefone ? normalizeBrazilianPhone(rows[0].telefone) : null;
    return { telefone: numero?.isValid ? numero.e164 : null, temConta: rows[0]?.tem_conta ?? false };
  }

  /** O operador só chama com a autorização dita pelo cliente no balcão. */
  async autorizar(input: Alvo & { telefone: string }): Promise<WhatsappDoCliente> {
    const numero = normalizeBrazilianPhone(input.telefone);
    if (!numero.isValid) throw new AppError(numero.error || "Telefone inválido.");
    await this.gravar(input, numero.e164);
    return { telefone: numero.e164, temConta: false };
  }

  async remover(input: Alvo): Promise<WhatsappDoCliente> {
    await this.gravar(input, null);
    return { telefone: null, temConta: false };
  }

  private async gravar({ tenantId, customerId, operatorId, ipAddress }: Alvo, telefone: string | null) {
    await db.transaction(async (tx) => {
      const [alvo] = await tx
        .select({ nome: consumerProfiles.name, document: consumerProfiles.document, conta: consumerProfiles.authUserId })
        .from(customers)
        .innerJoin(consumerProfiles, eq(customers.consumerProfileId, consumerProfiles.id))
        .where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantId), isNull(customers.deletedAt)))
        .for("update");
      if (!alvo) throw new NotFoundError("Cliente não encontrado neste estabelecimento.");
      if (alvo.conta) {
        throw new ConflictError("Este cliente tem conta no Pontus. Só ele pode mudar o WhatsApp, no perfil dele.");
      }

      const agora = new Date().toISOString();
      await tx
        .update(customers)
        .set({ whatsappPhone: telefone, whatsappOptInAt: telefone ? agora : null, updatedAt: agora })
        .where(eq(customers.id, customerId));

      // Prova do aceite (ou da retirada), na mesma transação. O número não vai para a auditoria.
      await tx.insert(auditLogs).values({
        tenantId,
        operatorId,
        action: telefone ? "AUTHORIZE_WHATSAPP" : "REVOKE_WHATSAPP",
        entityType: "CUSTOMER",
        entityId: String(customerId),
        metadata: JSON.stringify({ clienteId: customerId, clienteNome: alvo.nome, clienteCpf: alvo.document }),
        status: "SUCESSO",
        ipAddress: ipAddress ?? null,
      });
    });
  }
}

export const whatsappClienteService = new WhatsappClienteService();
