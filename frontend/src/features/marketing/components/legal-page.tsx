import { notFound } from "next/navigation"
import type { ReactNode } from "react"
import { LEGAL, LEGAL_PUBLICADO, LEGAL_VISIVEL } from "../legal"

export interface LegalSection {
  id: string
  titulo: string
  conteudo: ReactNode
}

/** Mostra o dado definido ou uma marcação visível de pendência. */
export function Dado({ campo, nome }: { campo: keyof typeof LEGAL; nome: string }) {
  const valor = LEGAL[campo]
  if (valor) return <span className={campo === "emailContato" ? "break-words" : undefined}>{valor}</span>
  return <mark className="rounded bg-accent/25 px-1.5 py-0.5 font-semibold text-foreground">[definir: {nome}]</mark>
}

interface LegalPageProps {
  titulo: string
  resumo: string
  vigencia: "vigenciaTermos" | "vigenciaPrivacidade"
  secoes: LegalSection[]
}

export function LegalPage({ titulo, resumo, vigencia, secoes }: LegalPageProps) {
  if (!LEGAL_VISIVEL) notFound()

  return (
    <div className="px-5 py-14 max-[14rem]:px-3 lg:px-8 lg:py-20">
      <div className="mx-auto max-w-6xl">
        {!LEGAL_PUBLICADO && (
          <p role="note" className="mb-10 rounded-2xl bg-accent px-5 py-4 font-semibold leading-7 text-foreground">
            Rascunho para revisão. Esta página não aparece no site publicado até ter os dados da empresa preenchidos.
          </p>
        )}
        <h1 className="max-w-4xl text-balance text-[2.6rem] font-bold max-[20rem]:text-[min(2.6rem,12.5vw)] leading-[1.02] tracking-[-0.035em] sm:text-6xl">{titulo}</h1>
        <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">{resumo}</p>
        <p className="mt-4">
          Em vigor desde <Dado campo={vigencia} nome="data" />
        </p>
        <div className="mt-14 grid gap-12 lg:grid-cols-[16rem_1fr] lg:gap-20">
          <nav aria-label="Nesta página" className="min-w-0 lg:sticky lg:top-28 lg:self-start">
            <h2 className="font-bold">Nesta página</h2>
            <ol className="mt-3 text-sm">
              {secoes.map((secao) => (
                <li key={secao.id}>
                  <a href={`#${secao.id}`} className="inline-block py-3 text-muted-foreground underline-offset-4 hover:text-primary hover:underline lg:py-1.5">
                    {secao.titulo}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="min-w-0 max-w-[70ch] space-y-14">
            {secoes.map((secao, i) => (
              <section key={secao.id} id={secao.id} className="scroll-mt-24 lg:scroll-mt-28">
                <h2 className="text-[min(1.5rem,8.4vw)] font-bold leading-snug">
                  {i + 1}. {secao.titulo}
                </h2>
                <div className="mt-4 space-y-4 leading-7 [&_a[href^=mailto]]:break-words [&_a]:font-semibold [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {secao.conteudo}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
