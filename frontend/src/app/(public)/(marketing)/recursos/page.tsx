import { ChartNoAxesColumn, Mail, QrCode, Star, UserCog, Wallet } from "lucide-react"
import { FEATURE_ART } from "@/features/marketing/components/feature-art"
import { IconList } from "@/features/marketing/components/icon-list"
import { IconTile, Scene } from "@/features/marketing/components/illustrations"
import { PageIntro } from "@/features/marketing/components/page-intro"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { FinalCtaSection } from "@/features/marketing/sections/final-cta-section"

export const metadata = pageMetadata({
  path: "/recursos",
  title: "Recursos do Pontus | Pontos, cashback, avisos e avaliações",
  description: "Pontos, cashback, avisos por e-mail, avaliações na mesa, painel de resultados e acesso para a equipe. Tudo no mesmo plano.",
})

const recursos = [
  {
    id: "pontos",
    icon: Star,
    titulo: "Pontos",
    texto: "Cada compra vale pontos. Os pontos viram prêmios.",
    itens: ["Você define quanto vale", "Catálogo com foto", "Validade escolhida por você"],
  },
  {
    id: "cashback",
    icon: Wallet,
    titulo: "Cashback",
    texto: "Parte da compra vira saldo para usar na sua loja.",
    itens: ["Percentual definido por você", "Compra mínima e limite por conta", "Não vira dinheiro nem Pix"],
  },
  {
    id: "avisos",
    icon: Mail,
    titulo: "Avisos e campanhas",
    texto: "E-mails que o cliente pode desligar quando quiser.",
    itens: ["Prêmio liberado", "Saldo perto de vencer", "Mensagem para quem sumiu"],
  },
  {
    id: "avaliacoes",
    icon: QrCode,
    titulo: "Avaliações na mesa",
    texto: "O cliente aponta a câmera e dá a nota.",
    itens: ["QR Code ou NFC", "Nota de 1 a 5 e comentário", "Bônus, se você quiser"],
  },
  {
    id: "painel",
    icon: ChartNoAxesColumn,
    titulo: "Painel de resultados",
    texto: "Veja se o programa está valendo a pena.",
    itens: ["Quem mais compra", "Cashback usado", "Vendas de quem voltou"],
  },
  {
    id: "equipe",
    icon: UserCog,
    titulo: "Equipe",
    texto: "Cada pessoa com o próprio acesso.",
    itens: ["Até 10 pessoas", "Permissão por perfil", "Histórico de ações"],
  },
] as const

export default function RecursosPage() {
  return (
    <>
      <section className="px-5 pb-16 pt-12 lg:px-8 lg:pb-24 lg:pt-20">
        <PageIntro title="Recursos" text="Tudo isto já vem no plano. Você liga só o que quiser usar." />
        <ul className="mx-auto mt-10 grid max-w-6xl gap-5 md:gap-6 lg:grid-cols-2">
          {recursos.map((recurso) => (
            <li
              key={recurso.id}
              id={recurso.id}
              className="grid min-w-0 scroll-mt-24 gap-7 rounded-[1.75rem] border border-border bg-white p-6 max-[20rem]:p-4 sm:grid-cols-[1.15fr_1fr] sm:p-7 lg:scroll-mt-28"
            >
              <div className="min-w-0">
                <IconTile icon={recurso.icon} className="size-14" />
                <h2 className="mt-4 text-2xl font-bold tracking-tight max-[20rem]:text-xl">{recurso.titulo}</h2>
                <p className="mt-1.5 leading-7 text-muted-foreground">{recurso.texto}</p>
                <IconList items={recurso.itens.map((text) => ({ text }))} className="mt-5" />
              </div>
              <Scene className="min-h-36 rounded-2xl p-5">{FEATURE_ART[recurso.id]}</Scene>
            </li>
          ))}
        </ul>
      </section>
      <FinalCtaSection />
    </>
  )
}
