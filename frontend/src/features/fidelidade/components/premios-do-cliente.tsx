"use client"

import { useState } from "react"
import Link from "next/link"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { routes } from "@/config/routes"
import { useRecompensas } from "@/features/recompensas/hooks/use-recompensas"
import type { Recompensa } from "@/features/recompensas/recompensas.api"
import { useDevolverFoco } from "../hooks/use-devolver-foco"
import { useResgates } from "@/features/resgates/hooks/use-resgates"
import { useAuth } from "@/lib/auth/auth-context"
import { formatPoints, getPointName } from "@/lib/utils"

interface Props {
  cpf: string
  /** `null` quando o saldo não pôde ser atualizado: a lista aparece, mas sem troca. */
  saldo: number | null
}

export function PremiosDoCliente({ cpf, saldo }: Props) {
  const { user } = useAuth()
  const pointName = getPointName(user?.point_name)
  const { recompensas, isLoading, isError } = useRecompensas()
  const { resgatar } = useResgates()
  const devolverFoco = useDevolverFoco()
  const [escolhido, setEscolhido] = useState<Recompensa | null>(null)

  const premios = recompensas.filter((r) => r.isActive).sort((a, b) => a.pointsCost - b.pointsCost)

  const trocar = (premio: Recompensa) =>
    resgatar.mutate(
      { document: cpf, rewardId: premio.id, pointsCost: premio.pointsCost },
      {
        onSuccess: (r) => toast.success(`Troca feita. Entregue ao cliente: ${r.recompensa.name}.`),
        onError: (e) => toast.error(e.message || "Não foi possível fazer a troca."),
      }
    )

  return (
    <Card className="gap-3 p-4 sm:p-6">
      <h3 className="text-base font-semibold">Prêmios</h3>

      {isLoading ? (
        <Spinner className="h-5 w-5 text-primary" />
      ) : isError ? (
        <p className="text-sm text-destructive">Não foi possível carregar os prêmios. Atualize a página.</p>
      ) : premios.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum prêmio ativo.{" "}
          {user?.role === "admin" && (
            <Link href={routes.admin.recompensas} className="font-medium text-primary underline underline-offset-4">
              Cadastrar prêmio
            </Link>
          )}
        </p>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {premios.map((premio) => {
            const falta = saldo === null ? null : premio.pointsCost - saldo
            return (
              <li key={premio.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium break-words">{premio.name}</p>
                  <p className="text-sm text-muted-foreground">{formatPoints(premio.pointsCost, pointName)}</p>
                </div>
                {falta === null ? null : falta <= 0 ? (
                  <Button
                    className="h-11 shrink-0"
                    aria-label={`Trocar por ${premio.name}`}
                    disabled={resgatar.isPending}
                    onClick={() => setEscolhido(premio)}
                  >
                    Trocar
                  </Button>
                ) : (
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {falta === 1 ? "Falta" : "Faltam"} {falta.toLocaleString("pt-BR")}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <AlertDialog open={escolhido !== null} onOpenChange={(aberto) => !aberto && setEscolhido(null)}>
        <AlertDialogContent {...devolverFoco}>
          <AlertDialogHeader>
            <AlertDialogTitle>Trocar por {escolhido?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {escolhido && saldo === null && "O saldo do cliente não foi atualizado. Atualize antes de trocar."}
              {escolhido && saldo !== null && (
                <>
                  Serão usados {formatPoints(escolhido.pointsCost, pointName)}. O cliente fica com{" "}
                  {formatPoints(Math.max(0, saldo - escolhido.pointsCost), pointName)}.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Cancelar</AlertDialogCancel>
            <AlertDialogAction className="h-11" disabled={saldo === null} onClick={() => escolhido && trocar(escolhido)}>
              Confirmar troca
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
