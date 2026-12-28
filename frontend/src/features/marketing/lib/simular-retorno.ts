export interface SimulacaoInput {
  clientes: number
  ticket: number
  cashbackPct: number
  retornoPct: number
}

/** Cada cliente que volta gasta o mesmo ticket e usa todo o cashback da compra anterior. */
export function simularRetorno({ clientes, ticket, cashbackPct, retornoPct }: SimulacaoInput) {
  const clientesQueVoltam = Math.round((clientes * retornoPct) / 100)
  const vendas = clientesQueVoltam * ticket
  // Arredondado aqui para a conta mostrada na tela sempre fechar.
  const cashbackUsado = Math.round((vendas * cashbackPct) / 100)
  return { clientesQueVoltam, vendas, cashbackUsado, saldo: vendas - cashbackUsado }
}
