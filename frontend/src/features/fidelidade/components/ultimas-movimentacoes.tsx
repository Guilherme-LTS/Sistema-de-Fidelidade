"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { ExtratoItem } from "@/features/clientes/clientes.api"
import { cn } from "@/lib/utils"
import type { LancamentoParaDesfazer } from "./desfazer-lancamento-dialog"

const INICIAIS = 5

interface Props {
  extrato: ExtratoItem[]
  onDesfazer: (lancamento: LancamentoParaDesfazer) => void
}

export function UltimasMovimentacoes({ extrato, onDesfazer }: Props) {
  const [verTudo, setVerTudo] = useState(false)
  const itens = verTudo ? extrato : extrato.slice(0, INICIAIS)

  return (
    <Card className="gap-3 p-4 sm:p-6">
      <h3 className="text-base font-semibold">Últimas movimentações</h3>
      <ul className="divide-y divide-border">
        {itens.map((item, i) => {
          const { transacaoId } = item
          return (
            <li key={transacaoId ?? `${item.tipo}-${item.data}-${i}`} className="flex min-h-14 items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">{item.descricao}</p>
                <p className="text-sm text-muted-foreground">
                  {new Date(item.data).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                </p>
              </div>
              {item.podeDesfazer && transacaoId !== undefined && (
                <Button
                  variant="ghost"
                  className="h-11 text-muted-foreground"
                  aria-label={`Desfazer ${item.descricao}`}
                  onClick={() => onDesfazer({ id: transacaoId, pontos: item.pontos })}
                >
                  Desfazer
                </Button>
              )}
              <span className={cn("shrink-0 text-right font-bold", item.tipo === "credito" ? "text-primary" : "text-muted-foreground")}>
                {item.tipo === "credito" ? "+" : "−"}{item.pontos.toLocaleString("pt-BR")}
              </span>
            </li>
          )
        })}
      </ul>
      {extrato.length > INICIAIS && (
        <Button variant="ghost" className="h-11 self-start" onClick={() => setVerTudo(!verTudo)}>
          {verTudo ? "Ver menos" : `Ver todas (${extrato.length})`}
        </Button>
      )}
    </Card>
  )
}
