import { useMutation, useQueryClient } from "@tanstack/react-query"
import { lancarPontos, LancarPontosInput, LancarPontosResponse } from "../transacoes.api"
import { toast } from "sonner"
import { useAuth } from "@/lib/auth/auth-context"
import { formatCPF } from "@/lib/masks"
import { formatPoints } from "@/lib/utils"

export function useLancarPontos() {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (input: LancarPontosInput) => lancarPontos(input),
    onSuccess: (data: LancarPontosResponse) => {
      toast.success(`${data.cliente.nome || `CPF ${formatCPF(data.cliente.document)}`} ganhou ${formatPoints(data.pontosGanhos, user?.point_name)}.`)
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
