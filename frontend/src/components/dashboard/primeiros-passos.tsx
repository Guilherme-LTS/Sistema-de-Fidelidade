"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { routes } from "@/config/routes"
import { useFidelidadeConfig } from "@/features/configuracoes/hooks/use-configuracoes"
import { cn, formatPoints, getPointName } from "@/lib/utils"

interface PrimeirosPassosProps {
  temPremio: boolean
  temCliente: boolean
  pointName?: string | null
}

interface Passo {
  titulo: string
  descricao: ReactNode
  feito: boolean
  href: string
  acao: string
}

export function PrimeirosPassos({ temPremio, temCliente, pointName }: PrimeirosPassosProps) {
  const { query } = useFidelidadeConfig()
  const conversao = query.data?.pointsConversionReal
  const pontos = getPointName(pointName).toLowerCase()

  const passos: Passo[] = [
    {
      titulo: "Cadastre o primeiro prêmio",
      descricao: (
        <>
          É o que faz o cliente voltar.
          {conversao ? (
            <>
              {" "}
              Hoje, cada R$ {conversao.toLocaleString("pt-BR", { minimumFractionDigits: 2 })} em compras vale{" "}
              {formatPoints(1, pointName)}.{" "}
              <Link href={`${routes.admin.configuracoes}?tab=fidelidade`} className="font-medium text-primary underline underline-offset-4">
                Mudar a regra
              </Link>
            </>
          ) : null}
        </>
      ),
      feito: temPremio,
      href: routes.admin.recompensas,
      acao: "Cadastrar prêmio",
    },
    {
      titulo: `Lance ${pontos} na próxima venda`,
      descricao: "Peça o CPF e informe o valor da compra. Cliente novo é cadastrado na hora.",
      feito: temCliente,
      href: routes.admin.fidelidade,
      acao: `Lançar ${pontos}`,
    },
    {
      titulo: "Mostre aos clientes onde ver o saldo",
      descricao: "Sua loja já tem uma página própria. Copie o link ou imprima o QR Code para o balcão.",
      feito: false,
      href: `${routes.admin.configuracoes}?tab=captacao`,
      acao: "Ver link e QR Code",
    },
  ]

  const atual = passos.findIndex((passo) => !passo.feito)

  return (
    <section aria-labelledby="primeiros-passos" className="mt-4 rounded-xl border bg-card p-5 shadow-sm md:mt-5 md:p-6">
      <h2 id="primeiros-passos" className="text-lg font-bold tracking-tight">
        Coloque seu programa para funcionar
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Três passos para atender o primeiro cliente.</p>

      <ol className="mt-4 divide-y">
        {passos.map((passo, index) => (
          <li key={passo.titulo} className="flex flex-col gap-3 py-4 last:pb-0 sm:flex-row sm:items-center">
            <div className="flex flex-1 items-start gap-3">
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                  passo.feito || index === atual ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                )}
              >
                {passo.feito ? <Check className="h-4 w-4" /> : index + 1}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  {passo.titulo}
                  {passo.feito && <span className="ml-2 text-xs font-medium text-primary">Feito</span>}
                </p>
                {!passo.feito && <p className="mt-0.5 text-sm text-muted-foreground">{passo.descricao}</p>}
              </div>
            </div>
            {!passo.feito && (
              <Button asChild variant={index === atual ? "default" : "outline"} className="w-full sm:w-auto">
                <Link href={passo.href}>{passo.acao}</Link>
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
