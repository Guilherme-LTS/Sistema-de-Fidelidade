import { api } from "@/lib/api/client"

export interface QuickCheckContactStatus {
  hasPhone: boolean
  whatsappOptIn: boolean
}

export interface QuickCheckBonusOffers {
  emailCaptureEnabled?: boolean
  phoneCaptureEnabled?: boolean
  emailBonusPoints: number
  phoneBonusPoints: number
  reviewBonusPoints: number
  emailClaimed: boolean
  phoneClaimed: boolean
}

export interface ConsumerMembership {
  tenant_id: string
  tenant_name: string
  tenant_slug: string
  tenant_logo: string | null
  tenant_point_name?: string | null
  loyalty_enabled?: boolean
  cashback_enabled?: boolean
  customer_id: string
  pontos_disponiveis: number
  pontos_pendentes: number
  pontos_expirando: number
  cashback_disponivel_cents?: number
  cashback_pendente_cents?: number
  cashback_expirando_cents?: number
  has_redeemable_reward?: boolean
  bonusOffers?: QuickCheckBonusOffers | null
  rewards?: {
    id: number
    name: string
    pointsCost: number
    imageUrl?: string | null
  }[]
}

export interface ConsumerDashboardData {
  profile: {
    name: string
    document: string
    email?: string
    phone?: string | null
  }
  memberships: ConsumerMembership[]
}

export async function carregarDashboardConsumer(): Promise<ConsumerDashboardData> {
  const response = await api.get<{ success: boolean; data: ConsumerDashboardData }>("/consumer/dashboard")
  return response.data
}

export async function atualizarPerfilConsumer(data: { name?: string; phone?: string; email?: string }) {
  const response = await api.put<{ success: boolean; message: string }>("/consumer/profile", data)
  return response
}

/** LGPD: apaga a conta e os dados em todas as lojas. Não tem volta. */
export async function excluirContaConsumer(currentPassword: string): Promise<void> {
  await api.post("/consumer/account/delete", { currentPassword })
}

export async function solicitarRecuperacaoConsumer(identifier: string) {
  const response = await api.post<{ success: boolean; message: string }>("/public/consumer/recover-password", { identifier })
  return response
}

export interface TenantDashboardDetails {
  tenant: {
    id: string
    name: string
    tradingName: string | null
    slug: string
    logoUrl: string | null
    pointName?: string | null
    loyaltyEnabled?: boolean
    cashbackEnabled?: boolean
    email: string | null
    phone: string | null
    addressLine1: string | null
    addressNumber: string | null
    addressCity: string | null
    addressState: string | null
    latitude: number | null
    longitude: number | null
    businessHours?: Record<string, { active: boolean; open: string; close: string }>
    socialLinks?: { instagram?: string; facebook?: string; tiktok?: string; website?: string }
    pointsConversionReal: number
    loyaltyGracePeriodDays: number
    loyaltyExpirationDays: number
    regulationNotes: string | null
    cashbackSettings?: {
      rateBps: number
      gracePeriodDays: number
      expirationDays: number
      minRedemptionCents: number
      minOrderForRedemptionCents: number
      maxRedemptionPercentBps: number
      earnOnRedemptionOrder: "net_paid_only" | "none"
      regulationNotes: string | null
    }
  }
  rewards: {
    id: number
    name: string
    description: string | null
    imageUrl?: string | null
    pointsCost: number
    isActive: boolean
    createdAt: string
  }[]
  summary: {
    pontos_disponiveis: number
    total_transactions: number
    last_transaction_date: string | null
    cashback_disponivel_cents?: number
    cashback_pendente_cents?: number
    cashback_expirando_cents?: number
    cashback_next_expiration_at?: string | null
  }
}

export async function carregarTenantConsumer(slug: string): Promise<TenantDashboardDetails> {
  const response = await api.get<{ success: boolean; data: TenantDashboardDetails }>(`/consumer/tenant/${slug}`)
  return response.data
}

export interface TransactionHistoryItem {
  id: string
  type: "earn" | "spend" | "expire"
  points: number
  description: string
  createdAt: string
}

export interface CashbackHistoryItem {
  id: string
  entryType: string
  deltaCents: number
  balanceAfterCents: number
  reason: string | null
  createdAt: string
}

export async function carregarExtratoConsumer(
  slug: string
): Promise<{ history: TransactionHistoryItem[]; cashbackHistory?: CashbackHistoryItem[] }> {
  const response = await api.get<{
    success: boolean
    data: { history: TransactionHistoryItem[]; cashbackHistory?: CashbackHistoryItem[] }
  }>(`/consumer/tenant/${slug}/transactions`)
  return response.data
}

export interface QuickCheckGlobalResult {
  firstName: string
  contactStatus?: QuickCheckContactStatus
  memberships: ConsumerMembership[]
}

export async function checkPointsGlobally(cpf: string): Promise<QuickCheckGlobalResult> {
  const response = await api.get<{ success: boolean; data: QuickCheckGlobalResult }>(`/public/consumer/quick-check/${cpf}`)
  return response.data
}

export interface QuickCheckTenantResult {
  tenant: {
    name: string
    logoUrl: string | null
    pointName?: string | null
    loyaltyEnabled?: boolean
    cashbackEnabled?: boolean
  }
  firstName: string
  points: number
  cashback?: {
    availableCents: number
    pendingCents: number
    expiringCents: number
    rateBps: number
    maxRedemptionPercentBps: number
    minRedemptionCents: number
    expirationDays: number
  }
  contactStatus?: QuickCheckContactStatus
  bonusOffers?: QuickCheckBonusOffers | null
  rewards: {
    id: number
    name: string
    description: string | null
    imageUrl?: string | null
    pointsCost: number
  }[]
}

export async function checkPointsForTenant(slug: string, cpf: string): Promise<QuickCheckTenantResult> {
  const response = await api.get<{ success: boolean; data: QuickCheckTenantResult }>(`/public/tenants/${slug}/quick-check/${cpf}`)
  return response.data
}

