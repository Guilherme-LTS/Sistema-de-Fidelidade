import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import {
  getTenantNotificationConfig,
  updateTenantNotificationConfig,
  getNotificationSegments,
  listNotificationCampaigns,
  sendNotificationCampaign,
  sendNotificationTestEmail,
  listConsumerNotifications,
  markConsumerNotificationRead,
  markAllConsumerNotificationsRead,
  getConsumerNotificationPreferences,
  updateConsumerNotificationPreferences,
  type TenantNotificationConfig,
  type SendCampaignPayload,
  type ConsumerNotificationPreferences,
} from "../notificacoes.api"

export function useTenantNotificationConfig(tenantId?: string) {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ["notificacoes-config", tenantId],
    queryFn: getTenantNotificationConfig,
    enabled: tenantId !== undefined ? Boolean(tenantId) : true,
  })

  const mutation = useMutation({
    mutationFn: (payload: TenantNotificationConfig) => updateTenantNotificationConfig(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(["notificacoes-config", tenantId], data)
      toast.success("Configurações de notificações salvas com sucesso!")
    },
    onError: (err: Error) => {
      toast.error(err.message || "Erro ao salvar configurações de notificações.")
    },
  })

  return { query, mutation }
}

export function useNotificationSegments(tenantId?: string) {
  return useQuery({
    queryKey: ["notificacoes-segmentos", tenantId],
    queryFn: getNotificationSegments,
    enabled: tenantId !== undefined ? Boolean(tenantId) : true,
  })
}

export function useNotificationCampaigns(tenantId?: string) {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ["notificacoes-campanhas", tenantId],
    queryFn: listNotificationCampaigns,
    enabled: tenantId !== undefined ? Boolean(tenantId) : true,
  })

  const sendMutation = useMutation({
    mutationFn: (payload: SendCampaignPayload) => sendNotificationCampaign(payload),
    onSuccess: (campaign) => {
      queryClient.invalidateQueries({ queryKey: ["notificacoes-campanhas", tenantId] })
      if (campaign.status === "queued") {
        toast.success(
          `Campanha iniciada! ${campaign.inAppSentCount} no painel; primeiros ${campaign.emailSentCount} e-mails processados e o restante segue na fila automática.`
        )
      } else {
        toast.success(
          `Campanha enviada! ${campaign.inAppSentCount} notificações no painel e ${campaign.emailSentCount} e-mails disparados.`
        )
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Erro ao enviar campanha.")
    },
  })

  return { query, sendMutation }
}

export function useSendNotificationTestEmail() {
  return useMutation({
    mutationFn: sendNotificationTestEmail,
    onSuccess: (data) => {
      toast.success(`E-mail de teste enviado para ${data.sentTo}! Verifique sua caixa de entrada.`)
    },
    onError: (err: Error) => {
      toast.error(err.message || "Não foi possível enviar o e-mail de teste.")
    },
  })
}

export function useConsumerNotifications(enabled = true) {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ["consumer-notificacoes"],
    queryFn: () => listConsumerNotifications(1, 20),
    enabled,
    refetchInterval: 60_000, // Atualiza silenciosamente a cada 60s
  })

  const markReadMutation = useMutation({
    mutationFn: markConsumerNotificationRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["consumer-notificacoes"] })
    },
  })

  const markAllReadMutation = useMutation({
    mutationFn: markAllConsumerNotificationsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["consumer-notificacoes"] })
      toast.success("Todas as notificações foram marcadas como lidas.")
    },
  })

  return { query, markReadMutation, markAllReadMutation }
}

export function useConsumerNotificationPreferences(enabled = true) {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ["consumer-notificacoes-preferencias"],
    queryFn: getConsumerNotificationPreferences,
    enabled,
  })

  const mutation = useMutation({
    mutationFn: (payload: ConsumerNotificationPreferences) => updateConsumerNotificationPreferences(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(["consumer-notificacoes-preferencias"], data)
      toast.success("Preferências de notificação atualizadas!")
    },
    onError: (err: Error) => {
      toast.error(err.message || "Erro ao atualizar preferências.")
    },
  })

  return { query, mutation }
}
