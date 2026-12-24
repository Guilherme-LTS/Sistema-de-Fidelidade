import { apiRequest } from "@/lib/api/client"

export interface BonusConfig {
  emailCaptureEnabled: boolean
  emailCaptureBonusPoints: number
  phoneCaptureEnabled: boolean
  phoneCaptureBonusPoints: number
  reviewCaptureEnabled: boolean
  reviewCaptureBonusPoints: number
  reviewCooldownDays: number
  requirePurchaseBeforeBonus: boolean
  tenantSlug?: string | null
  tenantName?: string | null
  pointName?: string | null
}

export type UpdateBonusConfigPayload = Omit<
  BonusConfig,
  "tenantSlug" | "tenantName" | "pointName"
>

export interface TenantReviewItem {
  id: string
  rating: number
  comment: string | null
  source: string
  bonusPointsAwarded: number
  createdAt: string
  customerFirstName: string
  maskedCpf: string
}

export interface ReviewsResponse {
  reviews: TenantReviewItem[]
  summary: {
    totalReviews: number
    averageRating: number
  }
  page: number
  totalPages: number
}

export interface PublicBonusOffersResponse {
  tenant: {
    name: string
    slug: string | null
    logoUrl: string | null
    pointName: string
  }
  offers: {
    emailBonusPoints: number
    phoneBonusPoints: number
    reviewBonusPoints: number
    reviewCooldownDays: number
    requirePurchaseBeforeBonus: boolean
  }
}

export async function getBonusConfig(): Promise<BonusConfig> {
  const res = await apiRequest<{ success: boolean; data: BonusConfig }>(
    "/captacao/bonus-config"
  )
  return res.data
}

export async function updateBonusConfig(
  payload: UpdateBonusConfigPayload
): Promise<UpdateBonusConfigPayload> {
  const res = await apiRequest<{ success: boolean; data: UpdateBonusConfigPayload }>(
    "/captacao/bonus-config",
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  )
  return res.data
}

export async function listTenantReviews(page = 1, limit = 10): Promise<ReviewsResponse> {
  const res = await apiRequest<{ success: boolean; data: ReviewsResponse }>(
    `/captacao/avaliacoes?page=${page}&limit=${limit}`
  )
  return res.data
}

// ---------------------------------------------------------------------------
// Rotas públicas B2C (sem token de admin)
// ---------------------------------------------------------------------------

export async function getPublicBonusOffers(
  slug: string
): Promise<PublicBonusOffersResponse> {
  const res = await apiRequest<{ success: boolean; data: PublicBonusOffersResponse }>(
    `/public/captacao/tenants/${encodeURIComponent(slug)}/bonus-offers`,
    { authToken: null }
  )
  return res.data
}

export async function requestEmailOtp(payload: {
  tenantSlug: string
  cpf: string
  email: string
  name?: string
  lgpdConsent?: boolean
}): Promise<{ sent: boolean; maskedEmail: string; expiresInSeconds: number }> {
  const res = await apiRequest<{
    success: boolean
    data: { sent: boolean; maskedEmail: string; expiresInSeconds: number }
  }>("/public/captacao/email/request-otp", {
    method: "POST",
    body: JSON.stringify(payload),
    authToken: null,
  })
  return res.data
}

export async function verifyEmailOtp(payload: {
  tenantSlug: string
  cpf: string
  email: string
  code: string
}): Promise<{
  verified: boolean
  maskedEmail: string
  bonusPointsAwarded: number
  alreadyClaimed: boolean
  requiresPurchaseForBonus: boolean
}> {
  const res = await apiRequest<{
    success: boolean
    data: {
      verified: boolean
      maskedEmail: string
      bonusPointsAwarded: number
      alreadyClaimed: boolean
      requiresPurchaseForBonus: boolean
    }
  }>("/public/captacao/email/verify-otp", {
    method: "POST",
    body: JSON.stringify(payload),
    authToken: null,
  })
  return res.data
}

export async function capturePhonePublic(payload: {
  tenantSlug: string
  cpf: string
  phone: string
  whatsappOptIn: boolean
  smsOptIn?: boolean
  name?: string
  lgpdConsent?: boolean
}): Promise<{
  saved: boolean
  maskedPhone: string
  bonusPointsAwarded: number
  alreadyClaimed: boolean
  requiresPurchaseForBonus: boolean
}> {
  const res = await apiRequest<{
    success: boolean
    data: {
      saved: boolean
      maskedPhone: string
      bonusPointsAwarded: number
      alreadyClaimed: boolean
      requiresPurchaseForBonus: boolean
    }
  }>("/public/captacao/phone", {
    method: "POST",
    body: JSON.stringify(payload),
    authToken: null,
  })
  return res.data
}

export type PhoneSkippedReason =
  | "AUTH_ACCOUNT_REQUIRED"
  | "OPT_IN_REQUIRED"
  | "ALREADY_HAS_DIFFERENT_PHONE"
  | null

export async function submitReviewPublic(payload: {
  tenantSlug: string
  cpf: string
  rating: number
  comment?: string
  phone?: string
  whatsappOptIn?: boolean
  name?: string
  lgpdConsent?: boolean
}): Promise<{
  reviewId: string
  rating: number
  bonusPointsAwarded: number
  reviewBonusAwarded: number
  phoneBonusAwarded: number
  cooldownActive: boolean
  requiresPurchaseForBonus: boolean
  phoneSkippedReason?: PhoneSkippedReason
}> {
  const res = await apiRequest<{
    success: boolean
    data: {
      reviewId: string
      rating: number
      bonusPointsAwarded: number
      reviewBonusAwarded: number
      phoneBonusAwarded: number
      cooldownActive: boolean
      requiresPurchaseForBonus: boolean
      phoneSkippedReason?: PhoneSkippedReason
    }
  }>("/public/captacao/avaliacao", {
    method: "POST",
    body: JSON.stringify(payload),
    authToken: null,
  })
  return res.data
}
