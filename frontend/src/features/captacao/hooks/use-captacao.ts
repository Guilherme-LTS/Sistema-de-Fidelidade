import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import {
  getBonusConfig,
  updateBonusConfig,
  listTenantReviews,
  type UpdateBonusConfigPayload,
} from "../captacao.api"

export function useBonusConfig(tenantId?: string) {
  return useQuery({
    queryKey: ["captacao-bonus-config", tenantId],
    queryFn: getBonusConfig,
    enabled: tenantId !== undefined ? Boolean(tenantId) : true,
  })
}

export function useUpdateBonusConfig(tenantId?: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: UpdateBonusConfigPayload) => updateBonusConfig(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["captacao-bonus-config", tenantId] })
      toast.success("Regras de captação e bônus atualizadas com sucesso!")
    },
    onError: (err: Error) => {
      toast.error(err.message || "Erro ao atualizar regras de captação.")
    },
  })
}

export function useTenantReviews(tenantId?: string, page = 1, limit = 10) {
  return useQuery({
    queryKey: ["captacao-reviews", tenantId, page, limit],
    queryFn: () => listTenantReviews(page, limit),
    enabled: tenantId !== undefined ? Boolean(tenantId) : true,
  })
}
