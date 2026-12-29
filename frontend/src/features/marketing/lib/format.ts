const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
const brlInteiro = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
})

export const formatBRL = (valor: number) => brl.format(valor)
export const formatBRLInteiro = (valor: number) => brlInteiro.format(valor)
