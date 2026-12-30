import { useMutation, useQueryClient } from "@tanstack/react-query"
import { RECOMPENSAS_QUERY_KEY } from "@/features/recompensas/hooks/use-recompensas"
import { resgatesApi } from "../resgates.api"

/** Marca lançamentos e trocas, para o caixa não mudar de cliente no meio de um deles. */
export const OPERACAO_CAIXA = "operacao-caixa"

export function useResgates() {
  const queryClient = useQueryClient()

  const resgatar = useMutation({
    mutationKey: [OPERACAO_CAIXA],
    mutationFn: resgatesApi.resgatar,
    onSuccess: (data, variables) => {
      // Invalida os dados do cliente para forçar o recarregamento do saldo e do extrato
      queryClient.invalidateQueries({ queryKey: ["clientes"] })
      queryClient.invalidateQueries({ queryKey: ["cliente-extrato", variables.document.replace(/\D/g, "")] })
      queryClient.invalidateQueries({ queryKey: ["auditoria"] })
    },
    // O prêmio pode ter mudado de custo ou saído do catálogo.
    onError: () => queryClient.invalidateQueries({ queryKey: RECOMPENSAS_QUERY_KEY }),
  })

  return {
    resgatar,
  }
}
