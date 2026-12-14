import { api } from "@/lib/api/client"

export type NotificationSegment = "all" | "with_points" | "active_30d" | "inactive_30d"

export type TenantNotificationConfig = {
  pointsEarnedEnabled: boolean
  pointsEarnedEmail: boolean
  pointsEarnedTitle: string
  pointsEarnedBody: string
  rewardUnlockedEnabled: boolean
  rewardUnlockedEmail: boolean
  rewardUnlockedTitle: string
  rewardUnlockedBody: string
  rewardRedeemedEnabled: boolean
  rewardRedeemedEmail: boolean
  rewardRedeemedTitle: string
  rewardRedeemedBody: string
  pointsExpiringEnabled: boolean
  pointsExpiringEmail: boolean
  pointsExpiringDaysBefore: number
  pointsExpiringTitle: string
  pointsExpiringBody: string
}

export type NotificationSegmentStats = {
  all: number
  with_points: number
  active_30d: number
  inactive_30d: number
  reach?: {
    totalCustomers: number
    withEmail: number
    withPhoneWhatsapp: number
  }
}

export type NotificationCampaign = {
  id: string
  tenantId: string
  title: string
  message: string
  segment: NotificationSegment
  sendEmail: boolean
  ctaLabel: string | null
  recipientsCount: number
  inAppSentCount: number
  emailSentCount: number
  status: string
  createdAt: string
}

export type SendCampaignPayload = {
  title: string
  message: string
  segment: NotificationSegment
  sendEmail: boolean
  ctaLabel?: string | null
}

export type ConsumerNotification = {
  id: string
  tenantId: string
  type: "POINTS_EARNED" | "REWARD_UNLOCKED" | "REWARD_REDEEMED" | "POINTS_EXPIRING" | "CUSTOM_CAMPAIGN"
  title: string
  body: string
  metadata?: {
    tenantSlug?: string | null
    tenantName?: string | null
    tenantLogo?: string | null
    points?: number
    rewardName?: string
    ctaLabel?: string | null
  } | null
  isRead: boolean
  readAt: string | null
  emailSent: boolean
  createdAt: string
}

export type ConsumerNotificationsResponse = {
  items: ConsumerNotification[]
  unreadCount: number
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export type ConsumerNotificationPreferences = {
  inAppEnabled: boolean
  emailPointsEarned: boolean
  emailRewardUnlocked: boolean
  emailRewardRedeemed: boolean
  emailPointsExpiring: boolean
  emailPromotions: boolean
  whatsappOptIn?: boolean
  smsOptIn?: boolean
}

// B2B Admin APIs
export async function getTenantNotificationConfig(): Promise<TenantNotificationConfig> {
  const res = await api.get<{ success: boolean; data: TenantNotificationConfig }>("/notificacoes/config")
  return res.data
}

export async function updateTenantNotificationConfig(
  payload: TenantNotificationConfig
): Promise<TenantNotificationConfig> {
  const res = await api.put<{ success: boolean; data: TenantNotificationConfig }>("/notificacoes/config", payload)
  return res.data
}

export async function getNotificationSegments(): Promise<NotificationSegmentStats> {
  const res = await api.get<{ success: boolean; data: NotificationSegmentStats }>("/notificacoes/segmentos")
  return res.data
}

export async function listNotificationCampaigns(): Promise<NotificationCampaign[]> {
  const res = await api.get<{ success: boolean; data: NotificationCampaign[] }>("/notificacoes/campanhas")
  return res.data
}

export async function sendNotificationCampaign(
  payload: SendCampaignPayload
): Promise<NotificationCampaign> {
  const res = await api.post<{ success: boolean; data: NotificationCampaign }>("/notificacoes/campanhas", payload)
  return res.data
}

export async function sendNotificationTestEmail(payload: {
  title: string
  body: string
  ctaLabel?: string | null
  badgeText?: string
}): Promise<{ sentTo: string }> {
  const res = await api.post<{ success: boolean; data: { sentTo: string } }>("/notificacoes/teste-email", payload)
  return res.data
}

// B2C Consumer APIs
export async function listConsumerNotifications(page = 1, limit = 15): Promise<ConsumerNotificationsResponse> {
  const res = await api.get<{ success: boolean; data: ConsumerNotificationsResponse }>(
    `/consumer/notificacoes?page=${page}&limit=${limit}`
  )
  return res.data
}

export async function markConsumerNotificationRead(id: string): Promise<ConsumerNotification> {
  const res = await api.patch<{ success: boolean; data: ConsumerNotification }>(`/consumer/notificacoes/${id}/read`)
  return res.data
}

export async function markAllConsumerNotificationsRead(): Promise<void> {
  await api.post("/consumer/notificacoes/read-all")
}

export async function getConsumerNotificationPreferences(): Promise<ConsumerNotificationPreferences> {
  const res = await api.get<{ success: boolean; data: ConsumerNotificationPreferences }>(
    "/consumer/notificacoes/preferencias"
  )
  return res.data
}

export async function updateConsumerNotificationPreferences(
  payload: ConsumerNotificationPreferences
): Promise<ConsumerNotificationPreferences> {
  const res = await api.put<{ success: boolean; data: ConsumerNotificationPreferences }>(
    "/consumer/notificacoes/preferencias",
    payload
  )
  return res.data
}
