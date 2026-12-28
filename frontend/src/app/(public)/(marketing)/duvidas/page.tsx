import { CreditCard, MessageCircle, ShieldCheck, Store } from "lucide-react"
import { FaqList } from "@/features/marketing/components/faq-list"
import { IconTile } from "@/features/marketing/components/illustrations"
import { PageIntro } from "@/features/marketing/components/page-intro"
import { SECONDARY_CLASS } from "@/features/marketing/components/secondary-link"
import { CONTATO, FAQ_COBRANCA, FAQ_COBRANCA_EXTRA, FAQ_DADOS, FAQ_USO } from "@/features/marketing/content"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { FinalCtaSection } from "@/features/marketing/sections/final-cta-section"

export const metadata = pageMetadata({
  path: "/duvidas",
  title: "Dúvidas frequentes | Pontus",
  description: "Respostas sobre aplicativo, sistema de caixa, cobrança, cancelamento e dados dos clientes no Pontus.",
})

const grupos = [
  { titulo: "No dia a dia", icon: Store, itens: FAQ_USO },
  { titulo: "Cobrança", icon: CreditCard, itens: [...FAQ_COBRANCA, ...FAQ_COBRANCA_EXTRA] },
  { titulo: "Dados", icon: ShieldCheck, itens: FAQ_DADOS },
]

export default function DuvidasPage() {
  return (
    <>
      <section className="px-5 pb-16 pt-12 lg:px-8 lg:pb-24 lg:pt-20">
        <PageIntro title="Dúvidas" text="Respostas curtas. Se faltar alguma, chame no WhatsApp." />
        <div className="mx-auto mt-12 max-w-6xl space-y-14">
          {grupos.map((grupo) => (
            <div key={grupo.titulo} className="grid gap-5 lg:grid-cols-[18rem_1fr] lg:gap-10">
              <h2 className="flex items-center gap-3.5 self-start text-xl font-bold">
                <IconTile icon={grupo.icon} />
                <span className="min-w-0">{grupo.titulo}</span>
              </h2>
              <FaqList items={grupo.itens} />
            </div>
          ))}
          <div className="lg:pl-[20.5rem]">
            <a
              href={CONTATO.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-evento="clicou_whatsapp"
              data-local="duvidas"
              className={`${SECONDARY_CLASS} max-sm:w-full`}
            >
              <MessageCircle className="size-5 shrink-0" aria-hidden="true" />
              Perguntar no WhatsApp
            </a>
          </div>
        </div>
      </section>
      <FinalCtaSection />
    </>
  )
}
