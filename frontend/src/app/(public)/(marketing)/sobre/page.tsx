import { BadgePercent, Mail, MessageCircle, ShieldCheck, SlidersHorizontal, Timer } from "lucide-react"
import { IconTile, Scene, SceneCard, StampCard } from "@/features/marketing/components/illustrations"
import { H1_CLASS } from "@/features/marketing/components/page-intro"
import { SECONDARY_CLASS } from "@/features/marketing/components/secondary-link"
import { SectionHeading } from "@/features/marketing/components/section-heading"
import { CONTATO } from "@/features/marketing/content"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { FinalCtaSection } from "@/features/marketing/sections/final-cta-section"

export const metadata = pageMetadata({
  path: "/sobre",
  title: "Sobre o Pontus | O cartão de carimbo, sem o papel",
  description: "O Pontus guarda no CPF a ideia do cartão de carimbo: o cliente não perde o saldo e você sabe quem voltou.",
})

const principios = [
  { icon: Timer, titulo: "Caixa rápido", texto: "Só CPF e valor." },
  { icon: SlidersHorizontal, titulo: "Regra sua", texto: "Você decide quanto dar e até quando." },
  { icon: BadgePercent, titulo: "Preço fixo", texto: "Vender mais não custa mais." },
  { icon: ShieldCheck, titulo: "Sem venda de dados", texto: "O dado do cliente serve só ao programa." },
]

export default function SobrePage() {
  return (
    <>
      <section className="px-5 pb-16 pt-12 lg:px-8 lg:pt-20">
        <div className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-2 lg:gap-16">
          <div className="min-w-0">
            <h1 className={H1_CLASS}>O cartão de carimbo, sem o papel</h1>
            <p className="mt-5 text-lg leading-8 text-muted-foreground">
              Nove cafés, o décimo é por conta da casa. Todo mundo entende. O Pontus guarda essa ideia no CPF, para o
              cliente não perder e você saber quem voltou.
            </p>
          </div>
          <Scene className="min-h-64 lg:min-h-80">
            <SceneCard>
              <StampCard filled={10} />
            </SceneCard>
          </Scene>
        </div>
      </section>

      <section className="px-5 pb-16 lg:px-8 lg:pb-24 lg:pt-8">
        <div className="mx-auto max-w-6xl">
          <SectionHeading title="O que guia o Pontus" />
          <ul className="mt-9 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {principios.map((item) => (
              <li key={item.titulo} className="min-w-0">
                <IconTile icon={item.icon} />
                <h3 className="mt-4 text-xl font-bold">{item.titulo}</h3>
                <p className="mt-1.5 leading-7 text-muted-foreground">{item.texto}</p>
              </li>
            ))}
          </ul>

          <div className="mt-16 flex flex-col gap-6 rounded-[1.75rem] bg-muted p-7 max-[20rem]:p-4 sm:p-9 lg:flex-row lg:items-center lg:justify-between">
            <h2 className="text-2xl font-bold max-[20rem]:text-xl">Fale com a gente</h2>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href={CONTATO.whatsappUrl} target="_blank" rel="noopener noreferrer" data-evento="clicou_whatsapp" data-local="sobre" className={`${SECONDARY_CLASS} hover:bg-white`}>
                <MessageCircle className="size-5 shrink-0" aria-hidden="true" />
                Chamar no WhatsApp
              </a>
              <a href={`mailto:${CONTATO.email}`} data-evento="clicou_email" data-local="sobre" className={`${SECONDARY_CLASS} hover:bg-white`}>
                <Mail className="size-5 shrink-0" aria-hidden="true" />
                Enviar e-mail
              </a>
            </div>
          </div>
        </div>
      </section>
      <FinalCtaSection />
    </>
  )
}
