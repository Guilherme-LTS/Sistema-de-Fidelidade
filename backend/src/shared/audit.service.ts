import { db } from '../infra/database/db.js';
import { eq } from 'drizzle-orm';
import { auditLogs, customers } from '../infra/database/schema.js';

export type AuditAction = 
  | 'LOGIN'
  | 'LOGOUT'
  | 'CREATE_CUSTOMER'
  | 'UPDATE_CUSTOMER'
  | 'DELETE_CUSTOMER'
  | 'ADD_POINTS'
  | 'REVERSE_POINTS'
  | 'REDEEM_REWARD'
  | 'CREATE_REWARD'
  | 'UPDATE_REWARD'
  | 'DELETE_REWARD'
  | 'UPDATE_CONFIG'
  | 'CREATE_USER'
  | 'UPDATE_USER'
  | 'ACTIVATE_USER'
  | 'DEACTIVATE_USER'
  | 'DELETE_USER'
  | 'INVITE_USER'
  | 'LINK_GLOBAL_CUSTOMER'
  | 'CONFIRM_CONSUMER_ACCESS'
  | 'UPDATE_NOTIFICATION_CONFIG'
  | 'SEND_NOTIFICATION_CAMPAIGN'
  | 'UPDATE_BONUS_CONFIG'
  | 'UPDATE_MODULES_CONFIG'
  | 'UPDATE_CASHBACK_CONFIG'
  | 'CASHBACK_EARN'
  | 'CASHBACK_REDEEM'
  | 'CASHBACK_REVERSE_LOT'
  | 'CASHBACK_REVERSE_REDEMPTION'
  | 'CASHBACK_MANUAL_ADJUST'
  | 'CASHBACK_EXPIRED'
  | 'EXPORT_DATA'
  | 'REQUEST_TENANT_CLOSURE'
  | 'CANCEL_TENANT_CLOSURE'
  | 'CLOSE_TENANT'

export type AuditStatus = 'SUCESSO' | 'FALHA'

export interface LogAuditParams {
  tenantId: string
  operatorId?: string | null
  action: AuditAction
  entityType?: string
  entityId?: string
  metadata?: any
  status?: AuditStatus
  ipAddress?: string
}

/** Campos da auditoria que identificam o cliente ou são texto livre digitado pela loja. */
export const CAMPOS_PESSOAIS_AUDITORIA = ['clienteNome', 'clienteCpf', 'email', 'reason'];

/** Cliente citado num registro que carrega dados pessoais, se houver. */
function clienteComDadosPessoais(params: LogAuditParams): number | null {
  const metadata = params.metadata;
  if (!metadata || typeof metadata !== 'object') return null;
  if (!CAMPOS_PESSOAIS_AUDITORIA.some((campo) => metadata[campo] != null)) return null;
  const id = Number(
    metadata.clienteId ?? metadata.customerId ?? (params.entityType === 'CUSTOMER' ? params.entityId : null)
  );
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function logAuditEvent(params: LogAuditParams) {
  try {
    const gravar = (executor: Pick<typeof db, 'insert'>, metadata: any) =>
      executor.insert(auditLogs).values({
        tenantId: params.tenantId,
        operatorId: params.operatorId || null,
        action: params.action,
        entityType: params.entityType || null,
        entityId: params.entityId || null,
        metadata: metadata ? JSON.stringify(metadata) : null,
        status: params.status || 'SUCESSO',
        ipAddress: params.ipAddress || null,
      });

    const customerId = clienteComDadosPessoais(params);
    if (customerId === null) {
      await gravar(db, params.metadata);
      return { success: true };
    }

    // O registro é gravado depois da operação. Se o cliente foi excluído (LGPD) nesse intervalo, os dados dele
    // não podem voltar; a trava impede que a exclusão passe entre a conferência e a gravação.
    await db.transaction(async (tx) => {
      const [customer] = await tx
        .select({ deletedAt: customers.deletedAt })
        .from(customers)
        .where(eq(customers.id, customerId))
        .for('share');
      const metadata = customer?.deletedAt
        ? Object.fromEntries(
            Object.entries(params.metadata).filter(([campo]) => !CAMPOS_PESSOAIS_AUDITORIA.includes(campo))
          )
        : params.metadata;
      await gravar(tx, metadata);
    });
    return { success: true };
  } catch (err) {
    console.error('[Audit Service] Falha ao registrar log de auditoria:', err);
    return { success: false, error: err };
  }
}
