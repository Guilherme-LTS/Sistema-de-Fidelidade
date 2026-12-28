import { ChartNoAxesColumn, Mail, Megaphone, QrCode, Star, UserCog, Users, Wallet } from "lucide-react"
import Link from "next/link"
import { CtaLink } from "@/features/marketing/components/cta-link"
import { FaqList } from "@/features/marketing/components/faq-list"
import { IconList } from "@/features/marketing/components/icon-list"
import { PageIntro } from "@/features/marketing/components/page-intro"
import { SECONDARY_CLASS } from "@/features/marketing/components/secondary-link"
import { SectionHeading } from "@/features/marketing/components/section-heading"
import { CTA_LABEL, FAQ_COBRANCA, LINKS, PLANO } from "@/features/marketing/content"
import { formatBRLInteiro } from "@/features/marketing/lib/format"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { TEXT_LINK_CLASS } from "@/features/marketing/lib/text-link"
import { cn } from "@/lib/utils"

export const metadata = pageMetadata({
  path: "/planos",
  title: "Planos e preços | Pontus",
  description:
    "Um plano com tudo incluso: R$ 99 por mês ou R$ 948 por ano. Clientes ilimitados, sem comissão. Teste por 14 dias, sem cartão.",
})

const totalMensal = PLANO.mensal * 12

const ciclos = [
  {
    nome: "Mensal",
    texto: "Pague mês a mês",
    porMes: PLANO.mensal,
    detalhe: `${formatBRLInteiro(totalMensal)} em 12 meses`,
    local: "preco-mensal",
  },
  {
    nome: "Anual",
    texto: "Pague uma vez por ano",
    porMes: PLANO.anualPorMes,
    detalhe: `${formatBRLInteiro(PLANO.anualTotal)} cobrados por ano`,
    selo: `Economize ${formatBRLInteiro(totalMensal - PLANO.anualTotal)}`,
    local: "preco-anual",
  },
] as const

const inclusos = [
  { icon: Star, text: "Pontos e prêmios" },
  { icon: Wallet, text: "Cashback" },
  { icon: Users, text: "Clientes ilimitados" },
  { icon: UserCog, text: "10 pessoas na equipe" },
  { icon: Mail, text: "Avisos por e-mail" },
  { icon: Megaphone, text: "Campanhas" },
  { icon: QrCode, text: "Avaliações por QR Code" },
  { icon: ChartNoAxesColumn, text: "Painel de resultados" },
]

export default function PlanosPage() {
  return (
    <>
      <section className="px-5 pb-16 pt-12 lg:px-8 lg:pb-20 lg:pt-20">
        <PageIntro center title="Um plano, tudo incluso" text="Teste 14 dias grátis, sem cartão. Depois, escolha como pagar." />
        <div className="mx-auto mt-12 grid max-w-3xl gap-7 md:grid-cols-2 md:gap-6">
          {ciclos.map((ciclo) => {
            const destaque = "selo" in ciclo
            return (
              <div
                key={ciclo.nome}
                className={cn("relative min-w-0 rounded-[1.75rem] border-2 bg-white p-7 max-[20rem]:p-4 sm:p-8", destaque ? "border-primary" : "border-border")}
              >
                {destaque && (
                  <p className="absolute -top-4 left-7 rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-white max-[20rem]:static max-[20rem]:mb-3 max-[20rem]:w-fit max-[20rem]:rounded-2xl">{ciclo.selo}</p>
                )}
                <h2 className="text-2xl font-bold">{ciclo.nome}</h2>
                <p className="mt-1 text-muted-foreground">{ciclo.texto}</p>
                <p className="mt-5">
                  <span className="whitespace-nowrap font-heading text-[min(3.25rem,15vw)] font-bold leading-none tracking-tight">{formatBRLInteiro(ciclo.porMes)}</span>{" "}
                  <span className="inline-block">por mês</span>
                </p>
                <p className="mt-2 text-sm text-muted-foreground">{ciclo.detalhe}</p>
                <CtaLink
                  local={ciclo.local}
                  href={LINKS.cadastro}
                  aria-label={`${CTA_LABEL}, plano ${ciclo.nome.toLowerCase()}`}
                  className={cn("mt-6 w-full px-4", !destaque && [SECONDARY_CLASS, "bg-transparent px-4"])}
                >
                  {CTA_LABEL}
                </CtaLink>
              </div>
            )
          })}
        </div>

        <div className="mx-auto mt-6 max-w-3xl rounded-[1.75rem] bg-muted p-7 max-[20rem]:p-4 sm:p-8">
          <h2 className="text-xl font-bold">Incluso nos dois</h2>
          <IconList items={inclusos} className="mt-5 grid gap-x-6 gap-y-4 space-y-0 sm:grid-cols-2" />
        </div>
        <p className="mx-auto mt-6 max-w-3xl text-center text-sm leading-6 text-muted-foreground">
          Sem comissão e sem taxa de implantação. Não emite nota fiscal nem substitui seu caixa.
        </p>
      </section>

      <section className="bg-white px-5 py-16 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-3xl">
          <SectionHeading title="Sobre a cobrança" className="mb-8" />
          <FaqList items={FAQ_COBRANCA} />
          <Link href="/duvidas" className={`mt-6 inline-block py-2 ${TEXT_LINK_CLASS}`}>
            Ver todas as dúvidas
          </Link>
        </div>
      </section>
    </>
  )
}
