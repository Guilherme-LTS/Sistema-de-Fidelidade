import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import {
  getRestaurante,
  updateRestaurante,
  getFidelidade,
  updateFidelidade,
  RestauranteInput,
  FidelidadeInput
} from "../configuracoes.api"

export function useRestaurante() {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ["configuracoes", "restaurante"],
    queryFn: getRestaurante,
  })

  const mutation = useMutation({
    mutationFn: (input: RestauranteInput) => updateRestaurante(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["configuracoes", "restaurante"] })
      queryClient.invalidateQueries({ queryKey: ["auth-profile"] })
      queryClient.invalidateQueries({ queryKey: ["auditoria"] })
      toast.success("Perfil do restaurante atualizado.")
    },
    onError: () => toast.error("Falha ao atualizar o restaurante.")
  })

  return { query, mutation }
}

export function useFidelidadeConfig() {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ["configuracoes", "fidelidade"],
    queryFn: getFidelidade,
  })

  const mutation = useMutation({
    mutationFn: (input: FidelidadeInput) => updateFidelidade(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["configuracoes", "fidelidade"] })
      queryClient.invalidateQueries({ queryKey: ["auditoria"] })
      toast.success("Regras de fidelidade atualizadas.")
    },
    onError: () => toast.error("Falha ao atualizar regras.")
  })

  return { query, mutation }
}
