import { formatPoints } from "@/lib/utils"

interface DadosDoAviso {
  telefone: string
  nome: string | null
  loja?: string
  pointName: string
  pontosGanhos: number
  /** Com carência, os pontos só entram no saldo nesta data. */
  liberadoEm: string | null
  /** `null` enquanto o saldo não foi confirmado: a mensagem sai sem ele, nunca com um valor antigo. */
  saldo: number | null
  melhorPremio?: string
  proximoPremio?: { nome: string; faltam: number }
  url: string
}

/** Só o primeiro nome, e só se parecer um nome: o cadastro do caixa é texto livre. */
function primeiroNome(nome: string | null) {
  const primeiro = nome?.trim().split(/\s+/)[0] ?? ""
  if (!/^\p{L}[\p{L}'’-]+$/u.test(primeiro)) return null
  const tudoIgual = primeiro === primeiro.toUpperCase() || primeiro === primeiro.toLowerCase()
  return tudoIgual ? primeiro[0].toUpperCase() + primeiro.slice(1).toLowerCase() : primeiro
}

export function textoDoAviso(dados: Omit<DadosDoAviso, "telefone">): string {
  const pontos = (n: number) => formatPoints(n, dados.pointName)
  const nome = primeiroNome(dados.nome)
  const frases = [`Você ganhou ${pontos(dados.pontosGanhos)}.`]

  if (dados.liberadoEm) {
    const dia = new Date(dados.liberadoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
    frases.push(`A liberação para uso é em ${dia}.`)
    if (dados.saldo) frases.push(`Hoje seu saldo para usar é de ${pontos(dados.saldo)}.`)
  } else if (dados.saldo !== null) {
    frases.push(`Seu saldo agora é de ${pontos(dados.saldo)}.`)
  }

  if (dados.saldo !== null) {
    if (dados.melhorPremio) frases.push(`Você já pode trocar por: ${dados.melhorPremio}.`)
    // Com carência, "faltam X" ignoraria os pontos que ainda vão entrar.
    else if (dados.proximoPremio && !dados.liberadoEm) {
      frases.push(`Com mais ${pontos(dados.proximoPremio.faltam)}, você troca por: ${dados.proximoPremio.nome}.`)
    }
  }

  return [
    `${nome ? `Oi, ${nome}!` : "Oi!"}${dados.loja ? ` Aqui é da equipe ${dados.loja}.` : ""}`,
    frases.join(" "),
    `Veja seu saldo: ${dados.url}`,
  ].join("\n\n")
}

/** Abre a conversa no WhatsApp da própria loja com o texto pronto. Quem envia é o atendente. */
export function linkDoAviso(dados: DadosDoAviso): string {
  return `https://wa.me/${dados.telefone.replace(/\D/g, "")}?text=${encodeURIComponent(textoDoAviso(dados))}`
}
