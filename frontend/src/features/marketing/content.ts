import { DOMAINS } from "@/config/domains"

/**
 * A seção do PDV está pronta, mas fica fora do site até existir contratação
 * própria na Stripe. Para publicar, troque para `true`.
 */
export const MOSTRAR_PDV: boolean = false

export const LINKS = {
  cadastro: `${DOMAINS.app}/cadastro`,
  login: `${DOMAINS.app}/login`,
  consumidor: `${DOMAINS.landing}/acesso`,
}

/** Contato provisório do fundador. Aparece no rodapé, em Dúvidas, em Sobre e nos textos legais. */
export const CONTATO = {
  email: "guilherme.lucas.ts@gmail.com",
  whatsapp: "(92) 98416-8887",
  whatsappUrl: `https://wa.me/5592984168887?text=${encodeURIComponent("Olá! Quero saber mais sobre o Pontus.")}`,
}

export const CTA_LABEL = "Testar 14 dias grátis"

/** Cada item abre uma página própria. O menu nunca rola a página atual. */
export const NAV_ITEMS = [
  { href: "/como-funciona", label: "Como funciona" },
  { href: "/recursos", label: "Recursos" },
  { href: "/planos", label: "Planos" },
  { href: "/duvidas", label: "Dúvidas" },
  { href: "/sobre", label: "Sobre" },
]

/** Mesmos valores cobrados na Stripe (pro_mensal e pro_anual). */
export const PLANO = {
  mensal: 99,
  anualPorMes: 79,
  anualTotal: 948,
}

interface Pergunta {
  q: string
  a: string
}

export const FAQ_USO: Pergunta[] = [
  {
    q: "O cliente precisa baixar um aplicativo?",
    a: "Não. Ele informa o CPF no caixa e vê o saldo pelo navegador do celular.",
  },
  {
    q: "Preciso trocar meu sistema de caixa ou minha maquininha?",
    a: "Não. O Pontus funciona ao lado do que você já usa. Sua equipe digita o CPF e o valor da compra.",
  },
  {
    q: "O Pontus emite nota fiscal?",
    a: "Não. A nota continua no sistema que você usa hoje.",
  },
  {
    q: "O cashback pode dar prejuízo?",
    a: "Você controla o percentual, a validade, a compra mínima e quanto da conta pode ser pago com cashback. O saldo só vale na sua loja e não vira dinheiro nem Pix.",
  },
  {
    q: "Quantas campanhas posso enviar?",
    a: "Até 5 a cada 24 horas, por e-mail, para clientes com e-mail confirmado que não desligaram as promoções.",
  },
  {
    q: "O QR Code e a etiqueta NFC estão inclusos?",
    a: "O link da avaliação já vem no Pontus. A impressão da plaquinha e a etiqueta NFC ficam por sua conta.",
  },
]

/** As quatro principais também aparecem em Planos. */
export const FAQ_COBRANCA: Pergunta[] = [
  {
    q: "O que acontece depois dos 14 dias?",
    a: "Nada é cobrado. Você ainda consulta seus clientes, mas precisa assinar para voltar a registrar compras e resgates.",
  },
  {
    q: "Como posso pagar?",
    a: "Com cartão de crédito, no mensal ou no anual. O pagamento é processado pela Stripe.",
  },
  {
    q: "Posso cancelar quando quiser?",
    a: "Sim, no painel e sem multa. O acesso continua até o fim do período já pago.",
  },
  {
    q: "Pago mais se tiver mais clientes?",
    a: "Não. O preço é o mesmo com qualquer número de clientes ou de compras.",
  },
]

export const FAQ_COBRANCA_EXTRA: Pergunta[] = [
  {
    q: "Se eu assinar durante o teste, perco os dias grátis?",
    a: "Se faltarem mais de dois dias de teste, não: a primeira cobrança só vem quando ele terminar. Nos últimos dois dias, a cobrança é feita na hora.",
  },
  {
    q: "Posso trocar do mensal para o anual?",
    a: "Sim, e também do anual para o mensal, na área de assinatura do painel.",
  },
  {
    q: "E se minha equipe tiver mais de 10 pessoas?",
    a: "O limite é de 10 pessoas ativas, além do administrador. Convites pendentes também contam. Você pode desativar quem saiu para liberar a vaga.",
  },
]

export const FAQ_DADOS: Pergunta[] = [
  {
    q: "Como ficam os dados dos meus clientes?",
    a: "No primeiro cadastro de cada cliente, sua equipe confirma o consentimento do cliente. Ele pode parar de receber promoções quando quiser.",
  },
]
