"use client"

import { useState } from "react"
import { Check, Gift, RotateCcw } from "lucide-react"
import { cn } from "@/lib/utils"
import { Field, Phone } from "./illustrations"

/** 8% de R$ 60,00 são R$ 4,80, somados aos R$ 9,60 que o cliente já tinha. */
const etapas = [
  { saldo: "R$ 9,60", aviso: "Cliente no caixa", botao: "Registrar", texto: "Saldo de hoje" },
  { saldo: "R$ 14,40", aviso: "Ganhou R$ 4,80", botao: "Usar saldo", texto: "Para a próxima visita" },
  { saldo: "R$ 0,00", aviso: "Cliente voltou e usou", botao: "Ver de novo", texto: "Usou R$ 14,40" },
]

export function HeroDemo() {
  const [indice, setIndice] = useState(0)
  const etapa = etapas[indice]
  const Icone = indice === 0 ? Check : Gift

  return (
    <figure className="min-w-0">
      <div className="relative overflow-hidden rounded-[1.75rem] bg-primary">
        <div aria-hidden="true" className="flex h-14 sm:h-[4.5rem]">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className={cn("flex-1 rounded-b-full", i % 2 ? "bg-white" : "bg-accent")} />
          ))}
        </div>
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-20 bg-foreground" />

        <div className="relative px-4 pb-8 pt-6 max-[20rem]:px-2 sm:px-9 sm:pb-9 sm:pt-7">
          <p aria-live="polite" className="ml-auto flex min-h-12 w-fit items-center gap-2.5 rounded-2xl bg-white px-4 py-2 text-sm font-semibold">
            <Icone className={cn("size-5 shrink-0", indice ? "text-[#A9470C]" : "text-primary")} aria-hidden="true" />
            {etapa.aviso}
            <span className="sr-only">. Saldo de cashback: {etapa.saldo}</span>
          </p>

          <div className="mt-5 grid grid-cols-[1.35fr_1fr] items-end gap-3 max-[20rem]:grid-cols-1 sm:gap-4">
            <div className="min-w-0 space-y-2 rounded-[1.4rem] border-8 border-foreground bg-white p-2.5 sm:p-4">
              <Field label="CPF do cliente" value="000.000.000-00" />
              <Field label="Valor da compra" value="R$ 60,00" />
              <button
                type="button"
                data-evento="usou_demonstracao"
                data-evento-unico
                onClick={() => setIndice((atual) => (atual + 1) % etapas.length)}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[.7rem] bg-primary px-2 text-sm font-semibold leading-5 text-white transition-colors hover:bg-foreground focus-visible:outline-foreground! sm:text-base"
              >
                {indice === 2 && <RotateCcw className="size-4 shrink-0" aria-hidden="true" />}
                {etapa.botao}
              </button>
            </div>
            <Phone className="min-w-0 px-2.5 py-5 sm:px-4">
              <div aria-hidden="true" className="@container">
                <p className="text-xs text-muted-foreground sm:text-sm">Seu cashback</p>
                <p className="mt-1 whitespace-nowrap font-heading text-[min(1.875rem,21cqw)] font-bold tracking-tight">{etapa.saldo}</p>
                <p className="mt-4 min-h-10 text-xs leading-5 text-muted-foreground sm:text-sm">{etapa.texto}</p>
              </div>
            </Phone>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-sm text-muted-foreground">Clique no botão e veja o saldo mudar. Dados de exemplo.</figcaption>
    </figure>
  )
}
