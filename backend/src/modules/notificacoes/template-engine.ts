export type NotificationTemplateVars = {
  nome?: string | null;
  pontos?: number | string | null;
  moeda?: string | null;
  saldo?: number | string | null;
  restaurante?: string | null;
  premio?: string | null;
  dias?: number | string | null;
  valor_cashback?: string | null;
  saldo_cashback?: string | null;
};

/**
 * Substitui variáveis seguras no formato `{{variavel}}`.
 * Nunca executa código arbitrário; variáveis ausentes recebem fallback amigável.
 */
export function renderNotificationTemplate(
  template: string,
  vars: NotificationTemplateVars
): string {
  const firstName = vars.nome?.trim() ? vars.nome.trim().split(/\s+/)[0] : "Cliente";
  const moeda = vars.moeda?.trim() ? vars.moeda.trim().toLowerCase() : "pontos";

  const replacements: Record<string, string> = {
    nome: firstName,
    pontos: vars.pontos !== undefined && vars.pontos !== null ? String(vars.pontos) : "0",
    moeda,
    saldo: vars.saldo !== undefined && vars.saldo !== null ? String(vars.saldo) : "0",
    restaurante: vars.restaurante?.trim() || "nosso estabelecimento",
    premio: vars.premio?.trim() || "seu prêmio",
    dias: vars.dias !== undefined && vars.dias !== null ? String(vars.dias) : "7",
    valor_cashback: vars.valor_cashback?.trim() || "R$ 0,00",
    saldo_cashback: vars.saldo_cashback?.trim() || "R$ 0,00",
  };

  return template.replace(
    /\{\{\s*(nome|pontos|moeda|saldo|restaurante|premio|dias|valor_cashback|saldo_cashback)\s*\}\}/gi,
    (_match, key: string) => {
      const normalizedKey = key.toLowerCase();
      return replacements[normalizedKey] ?? "";
    }
  );
}

export const DEFAULT_NOTIFICATION_SETTINGS = {
  pointsEarnedEnabled: true,
  pointsEarnedEmail: true,
  pointsEarnedTitle: "Você ganhou {{pontos}} {{moeda}}!",
  pointsEarnedBody:
    "Olá {{nome}}! Sua compra em {{restaurante}} rendeu {{pontos}} {{moeda}}. Saldo disponível: {{saldo}} {{moeda}}.",
  rewardUnlockedEnabled: true,
  rewardUnlockedEmail: true,
  rewardUnlockedTitle: "Prêmio desbloqueado em {{restaurante}}!",
  rewardUnlockedBody:
    "Parabéns {{nome}}! Você já tem {{moeda}} suficientes para resgatar: {{premio}}.",
  rewardRedeemedEnabled: true,
  rewardRedeemedEmail: true,
  rewardRedeemedTitle: "Resgate confirmado: {{premio}}",
  rewardRedeemedBody:
    "Olá {{nome}}, seu resgate de {{premio}} ({{pontos}} {{moeda}}) em {{restaurante}} foi confirmado!",
  pointsExpiringEnabled: true,
  pointsExpiringEmail: true,
  pointsExpiringDaysBefore: 7,
  pointsExpiringTitle: "Seus {{moeda}} estão quase vencendo!",
  pointsExpiringBody:
    "Atenção {{nome}}! Você tem {{pontos}} {{moeda}} em {{restaurante}} que expiram nos próximos {{dias}} dias.",
} as const;
