import { sql } from "drizzle-orm";
import { db } from "../../infra/database/db.js";
import { whatsappAutorizadoSql } from "../clientes/whatsapp-cliente.service.js";

export const TIPOS_DE_COPIA = ["clientes", "compras", "resgates", "cashback", "avaliacoes"] as const;
export type TipoDeCopia = (typeof TIPOS_DE_COPIA)[number];

const DATA = (coluna: string) => sql.raw(`to_char(${coluna} AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')`);
const REAIS = (coluna: string) => sql.raw(`replace(round(${coluna}::numeric, 2)::text, '.', ',')`);
const SIM_NAO = (coluna: string) => sql.raw(`CASE WHEN ${coluna} THEN 'Sim' ELSE 'Não' END`);

/** Com pontuação o Excel lê como texto: só com números, ele tira o zero inicial do CPF e abrevia o telefone. */
const CPF = sql.raw(String.raw`regexp_replace(p.document, '^(\d{3})(\d{3})(\d{3})(\d{2})$', '\1.\2.\3-\4')`);
const TELEFONE = sql.raw(String.raw`regexp_replace(CASE WHEN p.auth_user_id IS NULL THEN c.whatsapp_phone ELSE p.phone END, '^\+?55(\d{2})(\d{4,5})(\d{4})$', '(\1) \2-\3')`);
const ORIGEM = sql.raw(`CASE t.source WHEN 'purchase' THEN 'Compra' WHEN 'bonus_email' THEN 'Bônus por e-mail'
  WHEN 'bonus_phone' THEN 'Bônus por telefone' WHEN 'bonus_review' THEN 'Bônus por avaliação'
  WHEN 'manual' THEN 'Ajuste manual' ELSE t.source END`);

const consultas: Record<TipoDeCopia, (tenantId: string) => ReturnType<typeof sql>> = {
  clientes: (tenantId) => sql`
    SELECT p.name AS "Nome", ${CPF} AS "CPF", p.contact_email AS "E-mail", ${TELEFONE} AS "Telefone",
      ${DATA("c.created_at")} AS "Cadastrado em",
      COALESCE((SELECT SUM(t.remaining_points) FROM transactions t
        WHERE t.customer_id = c.id AND (t.expires_at IS NULL OR t.expires_at > now())), 0) AS "Saldo de pontos",
      ${REAIS(`COALESCE((SELECT SUM(l.remaining_cents) FROM cashback_lots l
        WHERE l.customer_id = c.id AND l.status = 'active' AND l.expires_at > now()), 0) / 100.0`)} AS "Saldo de cashback (R$)",
      ${SIM_NAO("p.lgpd_consent")} AS "Consentimento LGPD", ${DATA("p.consent_date")} AS "Data do consentimento",
      ${SIM_NAO("p.email_opt_in")} AS "Aceita e-mail", CASE WHEN ${whatsappAutorizadoSql("c", "p")} IS NOT NULL THEN 'Sim' ELSE 'Não' END AS "Aceita WhatsApp"
    FROM customers c JOIN consumer_profiles p ON p.id = c.consumer_profile_id
    WHERE c.tenant_id = ${tenantId} AND c.deleted_at IS NULL ORDER BY c.id`,
  compras: (tenantId) => sql`
    SELECT ${DATA("t.created_at")} AS "Data", p.name AS "Cliente", ${CPF} AS "CPF",
      ${REAIS("t.amount_spent")} AS "Valor (R$)", t.points_earned AS "Pontos ganhos",
      t.remaining_points AS "Pontos restantes", ${DATA("t.expires_at")} AS "Vencem em",
      ${ORIGEM} AS "Origem", t.external_order_ref AS "Pedido"
    FROM transactions t LEFT JOIN customers c ON c.id = t.customer_id
    LEFT JOIN consumer_profiles p ON p.id = c.consumer_profile_id
    WHERE t.tenant_id = ${tenantId} ORDER BY t.id`,
  resgates: (tenantId) => sql`
    SELECT ${DATA("r.created_at")} AS "Data", p.name AS "Cliente", ${CPF} AS "CPF",
      w.name AS "Prêmio", r.points_spent AS "Pontos usados"
    FROM redemptions r LEFT JOIN customers c ON c.id = r.customer_id
    LEFT JOIN consumer_profiles p ON p.id = c.consumer_profile_id LEFT JOIN rewards w ON w.id = r.reward_id
    WHERE r.tenant_id = ${tenantId} ORDER BY r.id`,
  cashback: (tenantId) => sql`
    SELECT ${DATA("m.quando")} AS "Data", p.name AS "Cliente", ${CPF} AS "CPF", m.tipo AS "Movimento",
      ${REAIS("m.pedido / 100.0")} AS "Valor da compra (R$)", ${REAIS("m.valor / 100.0")} AS "Cashback (R$)",
      ${REAIS("m.restante / 100.0")} AS "Saldo restante (R$)", ${DATA("m.vence")} AS "Vence em", m.situacao AS "Situação"
    FROM (
      SELECT tenant_id, customer_id, created_at AS quando, 'Crédito' AS tipo, gross_order_cents AS pedido,
        amount_cents AS valor, remaining_cents AS restante, expires_at AS vence,
        CASE status WHEN 'active' THEN 'Disponível' WHEN 'consumed' THEN 'Usado'
          WHEN 'expired' THEN 'Vencido' ELSE 'Estornado' END AS situacao
      FROM cashback_lots WHERE tenant_id = ${tenantId}
      UNION ALL
      SELECT tenant_id, customer_id, created_at, 'Uso', gross_order_cents, redeemed_cents, NULL, NULL,
        CASE status WHEN 'completed' THEN 'Concluído' ELSE 'Estornado' END
      FROM cashback_redemptions WHERE tenant_id = ${tenantId}
    ) m
    LEFT JOIN customers c ON c.id = m.customer_id LEFT JOIN consumer_profiles p ON p.id = c.consumer_profile_id
    ORDER BY m.quando`,
  avaliacoes: (tenantId) => sql`
    SELECT ${DATA("v.created_at")} AS "Data", p.name AS "Cliente", ${CPF} AS "CPF",
      v.rating AS "Nota", v.comment AS "Comentário"
    FROM tenant_reviews v LEFT JOIN consumer_profiles p ON p.id = v.consumer_profile_id
    WHERE v.tenant_id = ${tenantId} ORDER BY v.created_at`,
};

/** Nome e comentário são digitados por terceiros: iniciados por = + - @ o Excel os executaria como fórmula. */
function celula(valor: unknown) {
  let texto = valor == null ? "" : String(valor);
  if (/^[=+\-@\t\r]/.test(texto) && !/^[+-]?[\d.,]+$/.test(texto)) texto = `'${texto}`;
  return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** Ponto e vírgula e BOM: é assim que o Excel em português abre as colunas e os acentos direito. */
export async function gerarCopia(tenantId: string, tipo: TipoDeCopia) {
  const { rows, fields } = await db.execute(consultas[tipo](tenantId));
  const colunas = fields.map((f) => f.name);
  const linhas = rows.map((linha) => colunas.map((coluna) => celula(linha[coluna])).join(";"));
  return `\uFEFF${[colunas.join(";"), ...linhas].join("\r\n")}\r\n`;
}
