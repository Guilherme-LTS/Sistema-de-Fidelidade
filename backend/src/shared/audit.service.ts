import { db } from '../infra/database/db.js';
import { auditLogs } from '../infra/database/schema.js';

export type AuditAction = 
  | 'LOGIN'
  | 'LOGOUT'
  | 'CREATE_CUSTOMER'
  | 'UPDATE_CUSTOMER'
  | 'DELETE_CUSTOMER'
  | 'ADD_POINTS'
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
  | 'OPEN_CASH_SHIFT'
  | 'CLOSE_CASH_SHIFT'
  | 'CASH_MOVEMENT'
  | 'PDV_CHECKOUT'
  | 'PDV_CANCEL_ORDER'
  | 'PDV_CANCEL_ITEM'
  | 'PDV_DISCOUNT_OVERRIDE'
  | 'PDV_CATALOG_UPDATE'
  | 'PDV_TOGGLE_AVAILABILITY'
  | 'UPDATE_USER_PIN'
  | 'UPDATE_USER_PERMISSIONS'
  | 'START_FEATURE_TRIAL'
  | 'PIN_VERIFY_FAILED'
  | 'PIN_LOCKOUT'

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
  tx?: any
}

export async function logAuditEvent(params: LogAuditParams) {
  try {
    const values = {
      tenantId: params.tenantId,
      operatorId: params.operatorId || null,
      action: params.action,
      entityType: params.entityType || null,
      entityId: params.entityId || null,
      metadata: params.metadata ? JSON.stringify(params.metadata) : null,
      status: params.status || 'SUCESSO',
      ipAddress: params.ipAddress || null,
    };

    if (params.tx) {
      await params.tx.transaction(async (sp: any) => {
        await sp.insert(auditLogs).values(values);
      });
    } else {
      await db.insert(auditLogs).values(values);
    }
    return { success: true };
  } catch (err) {
    console.error('[Audit Service] Falha ao registrar log de auditoria:', err);
    return { success: false, error: err };
  }
}
