import { CtaLink } from "../components/cta-link"
import { CTA_LABEL, LINKS } from "../content"

export function FinalCtaSection() {
  return (
    <section className="bg-primary px-5 py-16 text-white lg:px-8 lg:py-20">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-balance text-[min(1.9rem,9.5vw)] font-bold leading-[1.1] tracking-tight sm:text-4xl lg:text-[2.6rem]">
            Comece com a próxima compra
          </h2>
          <p className="mt-3 text-lg text-white/85">14 dias grátis, sem cartão de crédito.</p>
        </div>
        <CtaLink local="final" href={LINKS.cadastro} className="shrink-0 focus-visible:outline-white">
          {CTA_LABEL}
        </CtaLink>
      </div>
    </section>
  )
}
