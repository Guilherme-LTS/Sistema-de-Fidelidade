"use client"

import { useState } from "react"
import { BadgePercent, Receipt, Repeat, Users, type LucideIcon } from "lucide-react"
import { formatBRLInteiro } from "../lib/format"
import { simularRetorno, type SimulacaoInput } from "../lib/simular-retorno"

const controles: Array<{
  id: keyof SimulacaoInput
  label: string
  icon: LucideIcon
  min: number
  max: number
  step: number
  format: (valor: number) => string
}> = [
  { id: "clientes", label: "Clientes por mês", icon: Users, min: 50, max: 3000, step: 50, format: (v) => v.toLocaleString("pt-BR") },
  { id: "ticket", label: "Valor médio da compra", icon: Receipt, min: 10, max: 200, step: 5, format: formatBRLInteiro },
  { id: "cashbackPct", label: "Cashback", icon: BadgePercent, min: 1, max: 20, step: 1, format: (v) => `${v}%` },
  { id: "retornoPct", label: "Clientes que voltam", icon: Repeat, min: 5, max: 80, step: 5, format: (v) => `${v}%` },
]

export function ReturnSimulator() {
  const [valores, setValores] = useState<SimulacaoInput>({ clientes: 500, ticket: 40, cashbackPct: 8, retornoPct: 20 })
  const resultado = simularRetorno(valores)

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-7 rounded-[1.75rem] border border-border bg-white p-6 max-[20rem]:p-4 sm:p-9">
        {controles.map((controle) => (
          <div key={controle.id}>
            <div className="flex items-baseline justify-between gap-4">
              <label htmlFor={`sim-${controle.id}`} className="flex min-w-0 items-center gap-2.5 font-semibold">
                <controle.icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                {controle.label}
              </label>
              <span className="shrink-0 whitespace-nowrap font-heading text-xl font-bold">{controle.format(valores[controle.id])}</span>
            </div>
            <input
              id={`sim-${controle.id}`}
              type="range"
              data-evento="usou_simulador"
              data-evento-unico
              min={controle.min}
              max={controle.max}
              step={controle.step}
              value={valores[controle.id]}
              aria-valuetext={controle.format(valores[controle.id])}
              onChange={(event) => setValores((atual) => ({ ...atual, [controle.id]: Number(event.target.value) }))}
              className="mt-2 h-8 w-full cursor-pointer accent-primary"
            />
          </div>
        ))}
      </div>

      <div className="min-w-0 rounded-[1.75rem] bg-primary p-6 text-white max-[20rem]:p-4 sm:p-9">
        <p className="text-lg">Vendas de quem volta, já descontado o cashback</p>
        <output
          htmlFor={controles.map((c) => `sim-${c.id}`).join(" ")}
          className="mt-2 block whitespace-nowrap font-heading text-5xl font-bold tracking-tight max-[20rem]:text-[13vw] sm:text-6xl"
        >
          {formatBRLInteiro(resultado.saldo)}
        </output>
        <dl className="mt-7 divide-y divide-white/25 border-y border-white/25">
          {[
            ["Clientes que voltam", resultado.clientesQueVoltam.toLocaleString("pt-BR")],
            ["Quanto compram", formatBRLInteiro(resultado.vendas)],
            ["Cashback usado", formatBRLInteiro(resultado.cashbackUsado)],
          ].map(([termo, valor]) => (
            <div key={termo} className="flex justify-between gap-x-4 py-3.5 max-[20rem]:flex-wrap">
              <dt>{termo}</dt>
              <dd className="whitespace-nowrap font-semibold tabular-nums">{valor}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 max-w-prose text-sm leading-6 text-white/85">
          Simulação, não garantia. Supõe o mesmo valor de compra na volta, e parte desses clientes voltaria de qualquer forma.
        </p>
      </div>
    </div>
  )
}
