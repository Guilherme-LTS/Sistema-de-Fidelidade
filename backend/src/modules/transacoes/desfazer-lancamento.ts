export const DESFAZER_LANCAMENTO_HORAS = 24;

/** Só compra recente e com todos os pontos intactos: nada foi trocado por prêmio nem venceu. */
export function podeDesfazerLancamento(t: {
  source: string;
  pointsEarned: number;
  remainingPoints: number;
  createdAt: string | null;
}) {
  return (
    t.source === "purchase" &&
    t.remainingPoints === t.pointsEarned &&
    t.createdAt !== null &&
    Date.now() - new Date(t.createdAt).getTime() <= DESFAZER_LANCAMENTO_HORAS * 60 * 60 * 1000
  );
}
