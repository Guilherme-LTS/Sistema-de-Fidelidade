"use client"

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
import { useAuth } from "@/lib/auth/auth-context"
import { formatPoints } from "@/lib/utils"
import { useDevolverFoco } from "../hooks/use-devolver-foco"
import { useDesfazerLancamento } from "../hooks/use-transacoes"

export interface LancamentoParaDesfazer {
  id: number
  pontos: number
}

interface Props {
  cpf: string
  lancamento: LancamentoParaDesfazer | null
  onFechar: () => void
  onDesfeito: (id: number) => void
}

export function DesfazerLancamentoDialog({ cpf, lancamento, onFechar, onDesfeito }: Props) {
  const { user } = useAuth()
  const devolverFoco = useDevolverFoco()
  const desfazer = useDesfazerLancamento(cpf)

  return (
    <AlertDialog open={lancamento !== null} onOpenChange={(aberto) => !aberto && onFechar()}>
      <AlertDialogContent {...devolverFoco}>
        <AlertDialogHeader>
          <AlertDialogTitle>Desfazer este lançamento?</AlertDialogTitle>
          <AlertDialogDescription>
            {lancamento && formatPoints(lancamento.pontos, user?.point_name)} saem do saldo do cliente. Fica registrado
            na Auditoria quem desfez.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11">Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="h-11"
            disabled={desfazer.isPending}
            onClick={() => lancamento && desfazer.mutate(lancamento.id, { onSuccess: () => onDesfeito(lancamento.id) })}
          >
            Desfazer lançamento
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
