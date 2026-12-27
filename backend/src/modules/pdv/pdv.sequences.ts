import { sql } from "drizzle-orm";

function getDailyOrderSeqKey(): string {
  // Data local BRT (America/Sao_Paulo) para virada diária coerente com operação de restaurante
  const brtDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return `order_daily:${brtDate}`;
}

/**
 * Gera o próximo número diário de pedido compartilhado entre todos os canais (balcão, mesa, comanda, delivery).
 * Reseta automaticamente à meia-noite BRT (America/Sao_Paulo).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function nextDailyOrderNumberInTx(tx: any, tenantId: string): Promise<number> {
  const seqKey = getDailyOrderSeqKey();
  const seqResult = await tx.execute(sql`
    INSERT INTO tenant_sequences (tenant_id, seq_key, current_value)
    VALUES (${tenantId}, ${seqKey}, 1)
    ON CONFLICT (tenant_id, seq_key)
    DO UPDATE SET current_value = tenant_sequences.current_value + 1
    RETURNING current_value
  `);
  const row = seqResult.rows?.[0] as { current_value: number | string } | undefined;
  return Number(row?.current_value ?? 1);
}
