import {
  BellRing, CalendarClock, ChartNoAxesColumn, Gift, Globe, Mail, MonitorSmartphone, ShieldCheck, SlidersHorizontal, Star, Store, UserPlus, Users,
} from "lucide-react"
import { IconList } from "@/features/marketing/components/icon-list"
import { Field, IconTile, Phone, Scene, SceneCard, StampCard } from "@/features/marketing/components/illustrations"
import { PageIntro } from "@/features/marketing/components/page-intro"
import { StepNumber } from "@/features/marketing/components/step-number"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { cn } from "@/lib/utils"
import { FinalCtaSection } from "@/features/marketing/sections/final-cta-section"

export const metadata = pageMetadata({
  path: "/como-funciona",
  title: "Como funciona o Pontus | Fidelidade do caixa ao celular",
  description:
    "Você cria as regras, o caixa registra CPF e valor, e o cliente vê o saldo no celular. Entenda o Pontus em quatro passos.",
})

const passos = [
  {
    titulo: "Você cria as regras",
    itens: [
      { icon: SlidersHorizontal, text: "Pontos, cashback ou os dois" },
      { icon: CalendarClock, text: "Validade do saldo" },
      { icon: Gift, text: "Prêmios do seu cardápio" },
    ],
    cena: (
      <SceneCard className="space-y-2">
        <Field label="A cada" value="R$ 1,00" />
        <Field label="O cliente ganha" value="1 ponto" />
        <Field label="Validade" value="90 dias" />
      </SceneCard>
    ),
  },
  {
    titulo: "O caixa registra a compra",
    itens: [
      { icon: MonitorSmartphone, text: "No computador, tablet ou celular" },
      { icon: UserPlus, text: "Cliente novo entra na hora" },
      { icon: ShieldCheck, text: "Tudo fica no histórico" },
    ],
    cena: (
      <SceneCard className="space-y-2">
        <Field label="CPF do cliente" value="000.000.000-00" />
        <Field label="Valor da compra" value="R$ 48,00" />
        <span className="block rounded-[.7rem] bg-primary px-3 py-3 text-center font-semibold text-white">Registrar compra</span>
      </SceneCard>
    ),
  },
  {
    titulo: "O cliente acompanha pelo celular",
    itens: [
      { icon: Globe, text: "Abre no navegador, sem aplicativo" },
      { icon: Star, text: "Vê o saldo e os prêmios" },
      { icon: Store, text: "Um CPF para todas as lojas Pontus" },
    ],
    cena: (
      <Phone className="w-56 max-w-full p-5">
        <p className="text-sm text-muted-foreground">Sorveteria da Praça</p>
        <p className="mb-4 mt-1 font-heading text-2xl font-bold tracking-tight">142 pontos</p>
        <StampCard filled={8} className="gap-1.5" />
        <p className="mt-4 text-sm font-semibold">Faltam 18 para a casquinha</p>
      </Phone>
    ),
  },
  {
    titulo: "Você chama ele de volta",
    itens: [
      { icon: BellRing, text: "Avisos automáticos por e-mail" },
      { icon: Users, text: "Campanhas para quem sumiu" },
      { icon: ChartNoAxesColumn, text: "Painel com o resultado" },
    ],
    cena: (
      <SceneCard className="flex flex-wrap items-center gap-4">
        <IconTile icon={Mail} accent />
        <div className="min-w-0 flex-1 basis-40">
          <p className="font-semibold">Sentimos sua falta, Marina</p>
          <p className="text-sm leading-6 text-muted-foreground">Faltam 18 pontos para sua casquinha.</p>
        </div>
      </SceneCard>
    ),
  },
]

export default function ComoFuncionaPage() {
  return (
    <>
      <section className="px-5 pb-16 pt-12 lg:px-8 lg:pb-24 lg:pt-20">
        <PageIntro title="Como funciona" text="Você define as regras uma vez. Depois, são só CPF e valor." />
        <ol className="mx-auto mt-10 max-w-6xl space-y-14 lg:mt-14 lg:space-y-16">
          {passos.map((passo, i) => (
            <li key={passo.titulo} className="grid items-center gap-7 md:grid-cols-2 md:gap-14">
              <Scene className={cn("min-h-60 lg:min-h-80", i % 2 === 1 && "md:order-2")}>{passo.cena}</Scene>
              <div className="min-w-0">
                <h2 className="flex items-start gap-3.5 text-[min(1.5rem,8.4vw)] font-bold leading-snug sm:text-3xl sm:leading-tight">
                  <StepNumber>{i + 1}</StepNumber>
                  <span className="min-w-0 text-balance">{passo.titulo}</span>
                </h2>
                <IconList items={passo.itens} className="mt-6 space-y-4 text-lg" />
              </div>
            </li>
          ))}
        </ol>
      </section>
      <FinalCtaSection />
    </>
  )
}
