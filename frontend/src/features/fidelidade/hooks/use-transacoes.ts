import { useMutation, useQueryClient } from "@tanstack/react-query"
import { desfazerLancamento, lancarPontos, LancarPontosInput, LancarPontosResponse } from "../transacoes.api"
import { OPERACAO_CAIXA } from "@/features/resgates/hooks/use-resgates"
import { toast } from "sonner"
import { useAuth } from "@/lib/auth/auth-context"
import { formatPoints } from "@/lib/utils"

export function useLancarPontos() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationKey: [OPERACAO_CAIXA],
    mutationFn: (input: LancarPontosInput) => lancarPontos(input),
    onSuccess: (data: LancarPontosResponse) => {
      // Invalidate both lists and specific customer queries
      queryClient.invalidateQueries({ queryKey: ["clientes"] })
      queryClient.invalidateQueries({ queryKey: ["cliente-extrato", data.cliente.document] })
      queryClient.invalidateQueries({ queryKey: ["auditoria"] })
    },
    onError: (error: any) => {
      toast.error(error.message || "Erro ao lançar pontos.")
    },
  })
}

export function useDesfazerLancamento(cpf: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: desfazerLancamento,
    onSuccess: ({ pontosDesfeitos }) => {
      toast.success(`Lançamento desfeito. ${formatPoints(pontosDesfeitos, user?.point_name)} saíram do saldo.`)
    },
    onError: (error) => {
      toast.error(error.message || "Não foi possível desfazer o lançamento.")
    },
    // Também depois de recusado: outro caixa pode ter desfeito ou usado os pontos.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["clientes"] })
      queryClient.invalidateQueries({ queryKey: ["cliente-extrato", cpf] })
      queryClient.invalidateQueries({ queryKey: ["auditoria"] })
    },
  })
}
