import type { Metadata } from "next"
import Image from "next/image"
import { DOMAINS } from "@/config/domains"
import { LINKS } from "@/features/marketing/content"
import { TEXT_LINK_CLASS } from "@/features/marketing/lib/text-link"

export const metadata: Metadata = { title: "Página não encontrada | Pontus" }

/** Vale para o app inteiro, nos dois domínios. Por isso as saídas são links comuns, com o domínio certo. */
export default function NotFound() {
  const inicio = `${DOMAINS.landing}/`

  return (
    <main className="force-light flex min-h-screen flex-col bg-background px-5 py-8 text-foreground lg:px-8 lg:py-10">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col">
        <a href={inicio} aria-label="Pontus, página inicial" className="w-fit">
          <Image src="/logo-light.png" alt="Pontus" width={148} height={37} priority className="h-8 w-auto" />
        </a>
        <div className="my-auto max-w-2xl py-16">
          <h1 className="text-balance text-[2.6rem] font-bold max-[20rem]:text-[min(2.6rem,12.5vw)] leading-[1.02] tracking-[-0.035em] sm:text-6xl">
            Não encontramos esta página
          </h1>
          <p className="mt-6 text-lg leading-8 text-muted-foreground">O endereço pode ter mudado ou sido digitado errado.</p>
          <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-7">
            <a
              href={inicio}
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-7 font-semibold text-white transition-colors hover:bg-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
            >
              Ir para o início
            </a>
            <a href={LINKS.consumidor} className={`inline-block py-3 ${TEXT_LINK_CLASS}`}>
              Sou cliente, ver meus pontos
            </a>
          </div>
        </div>
      </div>
    </main>
  )
}
