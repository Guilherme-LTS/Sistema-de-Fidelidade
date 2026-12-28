import { BadgePercent, Check, Coffee, Mail, MonitorCheck, QrCode, Smartphone, Star, Users, Wallet, X } from "lucide-react"
import Link from "next/link"
import { CtaLink } from "@/features/marketing/components/cta-link"
import { FEATURE_ART } from "@/features/marketing/components/feature-art"
import { HeroDemo } from "@/features/marketing/components/hero-demo"
import { IconList } from "@/features/marketing/components/icon-list"
import { Field, IconTile, Scene, SceneCard, StampCard } from "@/features/marketing/components/illustrations"
import { H1_CLASS } from "@/features/marketing/components/page-intro"
import { SecondaryLink } from "@/features/marketing/components/secondary-link"
import { SectionHeading } from "@/features/marketing/components/section-heading"
import { StepNumber } from "@/features/marketing/components/step-number"
import { StructuredData } from "@/features/marketing/components/structured-data"
import { CTA_LABEL, LINKS, MOSTRAR_PDV, PLANO } from "@/features/marketing/content"
import { formatBRLInteiro } from "@/features/marketing/lib/format"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { FinalCtaSection } from "@/features/marketing/sections/final-cta-section"
import { PdvSection } from "@/features/marketing/sections/pdv-section"

export const metadata = pageMetadata({
  path: "/",
  title: "Pontus | Programa de fidelidade e cashback para o seu negócio",
  description:
    "Pontos e cashback para bares, cafés e restaurantes. O cliente só informa o CPF, sem baixar aplicativo. Teste por 14 dias, sem cartão.",
})

const fatos = [
  { icon: Smartphone, text: "Cliente não baixa aplicativo" },
  { icon: MonitorCheck, text: "Você mantém seu sistema de caixa" },
  { icon: BadgePercent, text: "Sem comissão por venda" },
  { icon: Users, text: "Clientes ilimitados" },
]

const passos = [
  {
    titulo: "Informa o CPF",
    texto: "O caixa digita o CPF e o valor da compra.",
    cena: (
      <SceneCard className="space-y-2">
        <Field label="CPF do cliente" value="000.000.000-00" />
        <span className="block rounded-[.7rem] bg-primary px-3 py-2.5 text-center text-sm font-semibold text-white">Registrar compra</span>
      </SceneCard>
    ),
  },
  {
    titulo: "Ganha na hora",
    texto: "Pontos ou cashback entram no saldo do cliente.",
    cena: (
      <SceneCard>
        <StampCard filled={7} />
        <p className="mt-3 font-heading font-bold">Faltam 3 para o café</p>
      </SceneCard>
    ),
  },
  {
    titulo: "Volta para usar",
    texto: "Na próxima visita, ele troca por prêmio ou desconto.",
    cena: (
      <SceneCard className="text-center">
        <IconTile icon={Coffee} accent className="mx-auto size-16" />
        <p className="mt-3 font-heading text-lg font-bold">Café por conta da casa</p>
      </SceneCard>
    ),
  },
]

const recursos = [
  { id: "pontos", icon: Star, titulo: "Pontos", texto: "O cliente junta e troca por prêmios." },
  { id: "cashback", icon: Wallet, titulo: "Cashback", texto: "Parte da compra volta como saldo na sua loja." },
  { id: "avisos", icon: Mail, titulo: "Avisos", texto: "Lembre o cliente antes de o saldo vencer." },
  { id: "avaliacoes", icon: QrCode, titulo: "Avaliações", texto: "O cliente avalia pelo QR Code da mesa." },
] as const

export default function LandingPage() {
  return (
    <>
      <StructuredData />
      <section className="px-5 pb-12 pt-10 lg:px-8 lg:pb-16 lg:pt-16">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
          <div className="min-w-0">
            <h1 className={H1_CLASS}>Programa de fidelidade que traz seu cliente de volta</h1>
            <p className="mt-5 max-w-lg text-lg leading-8 text-muted-foreground">
              Pontos e cashback para bares, cafés e restaurantes. O cliente só informa o CPF.
            </p>
            <div className="mt-8 flex flex-col gap-3.5 sm:flex-row sm:flex-wrap">
              <CtaLink local="topo" href={LINKS.cadastro}>{CTA_LABEL}</CtaLink>
              <SecondaryLink href="/como-funciona">Ver como funciona</SecondaryLink>
            </div>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              Sem cartão de crédito. Depois, {formatBRLInteiro(PLANO.mensal)} por mês.
            </p>
          </div>
          <HeroDemo />
        </div>
      </section>

      <div className="px-5 lg:px-8">
        <ul className="mx-auto grid max-w-6xl gap-x-6 gap-y-5 border-y border-border py-7 sm:grid-cols-2 lg:grid-cols-4">
          {fatos.map((fato) => (
            <li key={fato.text} className="flex items-center gap-3 font-semibold leading-6">
              <IconTile icon={fato.icon} />
              <span className="min-w-0">{fato.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <section className="px-5 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="Simples para o caixa e para o cliente" />
          <ol className="mt-10 grid gap-10 md:grid-cols-3 md:gap-6">
            {passos.map((passo, i) => (
              <li key={passo.titulo} className="min-w-0">
                <Scene className="min-h-48 md:h-60">{passo.cena}</Scene>
                <h3 className="mt-5 flex items-center gap-3 text-xl font-bold">
                  <StepNumber>{i + 1}</StepNumber>
                  <span className="min-w-0">{passo.titulo}</span>
                </h3>
                <p className="mt-2 leading-7 text-muted-foreground">{passo.texto}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-white px-5 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="O cartão de papel some. O CPF, não." />
          <div className="mt-10 grid gap-5 md:grid-cols-2 md:gap-6">
            <div className="rounded-[1.75rem] border border-border p-7 max-[20rem]:p-4 sm:p-9">
              <h3 className="text-xl font-bold">Com o cartão de papel</h3>
              <IconList
                className="mt-6"
                iconClassName="text-muted-foreground"
                items={["O cliente perde e desiste", "Você não sabe quem voltou", "Não dá para chamar de volta"].map((text) => ({ icon: X, text }))}
              />
            </div>
            <div className="rounded-[1.75rem] bg-primary p-7 text-white max-[20rem]:p-4 sm:p-9">
              <h3 className="text-xl font-bold">Com o Pontus</h3>
              <IconList
                className="mt-6"
                iconClassName="text-white"
                items={["O saldo fica guardado no CPF", "Você vê quem compra e quem sumiu", "Você avisa por e-mail quem aceitou receber"].map((text) => ({ icon: Check, text }))}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="px-5 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="Tudo em um lugar só" />
          <ul className="mt-10 grid gap-5 md:grid-cols-2 md:gap-6">
            {recursos.map((recurso) => (
              <li key={recurso.id} className="min-w-0">
                <Link
                  href={`/recursos#${recurso.id}`}
                  className="group grid h-full items-center gap-6 rounded-[1.75rem] border border-border bg-white p-6 transition-colors hover:border-primary max-[20rem]:p-4 sm:grid-cols-2 sm:p-7 md:max-lg:grid-cols-1 md:max-lg:content-start"
                >
                  <span className="min-w-0">
                    <IconTile icon={recurso.icon} />
                    <span className="mt-4 block font-heading text-xl font-bold group-hover:text-primary">{recurso.titulo}</span>
                    <span className="mt-1.5 block leading-7 text-muted-foreground">{recurso.texto}</span>
                  </span>
                  <Scene className="min-h-36 rounded-2xl p-5 sm:min-h-52">{FEATURE_ART[recurso.id]}</Scene>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-16 grid gap-5 md:grid-cols-2 md:gap-6 lg:mt-20">
            <div className="flex flex-wrap items-center justify-between gap-5 rounded-[1.75rem] bg-muted p-7 max-[20rem]:p-4 sm:p-9">
              <div className="min-w-0">
                <h2 className="text-xl font-bold">Um plano, tudo incluso</h2>
                <p className="mt-2">
                  <span className="whitespace-nowrap font-heading text-4xl font-bold tracking-tight">{formatBRLInteiro(PLANO.mensal)}</span>{" "}
                  por mês
                </p>
              </div>
              <SecondaryLink href="/planos" className="hover:bg-white">Ver planos</SecondaryLink>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-5 rounded-[1.75rem] bg-muted p-7 max-[20rem]:p-4 sm:p-9">
              <div className="min-w-0">
                <h2 className="text-xl font-bold">Quanto vale um cliente que volta?</h2>
                <p className="mt-2 text-muted-foreground">Faça a conta com seus números.</p>
              </div>
              <SecondaryLink href="/simulador" className="hover:bg-white">Simular</SecondaryLink>
            </div>
          </div>
        </div>
      </section>

      {MOSTRAR_PDV && <PdvSection />}
      <FinalCtaSection />
    </>
  )
}
