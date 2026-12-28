import { PageIntro } from "@/features/marketing/components/page-intro"
import { ReturnSimulator } from "@/features/marketing/components/return-simulator"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"
import { FinalCtaSection } from "@/features/marketing/sections/final-cta-section"

export const metadata = pageMetadata({
  path: "/simulador",
  title: "Simulador de cashback | Pontus",
  description: "Calcule quanto vale um cliente que volta com os números do seu negócio: clientes por mês, valor médio e cashback.",
})

export default function SimuladorPage() {
  return (
    <>
      <section className="px-5 pb-16 pt-12 lg:px-8 lg:pb-24 lg:pt-20">
        <PageIntro title="Quanto vale um cliente que volta?" text="Mova os controles e veja a conta." />
        <div className="mx-auto mt-10 max-w-6xl">
          <ReturnSimulator />
        </div>
      </section>
      <FinalCtaSection />
    </>
  )
}
