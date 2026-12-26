import { api } from "@/lib/api/client"

export type EarnOnRedemptionOrder = "net_paid_only" | "none"
export type HybridEarnMode = "both" | "choose_at_checkout"

export interface TenantModules {
  loyaltyEnabled: boolean
  cashbackEnabled: boolean
}

export interface CashbackSettings {
  rateBps: number
  minPurchaseCents: number
  gracePeriodDays: number
  expirationDays: number
  minRedemptionCents: number
  minOrderForRedemptionCents: number
  maxRedemptionPercentBps: number
  earnOnRedemptionOrder: EarnOnRedemptionOrder
  hybridEarnMode: HybridEarnMode
  allowCombinedRedemption: boolean
  requirePinAboveCents: number | null
  expiringReminderDays: number
  regulationNotes: string | null
  loyaltyEnabled?: boolean
  cashbackEnabled?: boolean
}

export interface CashbackWallet {
  status: "local" | "global_only" | "not_found"
  customer: {
    id: number | null
    nome: string | null
    document: string
  } | null
  hasVerifiedEmail: boolean
  maskedEmail: string | null
  availableCents: number
  pendingCents: number
  expiringSoonCents: number
  nextExpirationAt: string | null
  pointsAvailable: number
  pointsPending?: number
  activeLots: Array<{
    id: string
    source: string
    amountCents: number
    remainingCents: number
    availableAt: string
    expiresAt: string
    createdAt: string
  }>
  modules: {
    loyaltyEnabled: boolean
    cashbackEnabled: boolean
    pointsConversionReal: number
    pointName: string
  }
  settings: CashbackSettings
}

export interface ProcessCashbackOrderPayload {
  document: string
  grossOrderCents: number
  redeemCents?: number
  earnBenefit?: "cashback" | "points"
  externalOrderRef?: string | null
  idempotencyKey?: string | null
  pinCode?: string | null
  nome?: string
  lgpdConsentimento?: boolean
}

export interface ProcessCashbackOrderResult {
  idempotentReplay: boolean
  redemptionId: string | null
  lotId: string | null
  transactionId: number | null
  grossOrderCents: number
  redeemedCents: number
  netPaidCents: number
  cashbackEarnedCents: number
  pointsEarned: number
  availableBalanceAfterCents: number
  pendingBalanceAfterCents: number
  customer: {
    id: number
    nome: string | null
    document: string
  }
  pinVerified: boolean
}

export interface CashbackLedgerItem {
  id: string
  entryType: string
  deltaCents: number
  balanceAfterCents: number
  lotId: string | null
  redemptionId: string | null
  reason: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
  customerName: string
  customerDocument: string
  canReverseLot: boolean
  lotRemainingCents: number | null
  lotAmountCents: number | null
  canReverseRedemption: boolean
}

export interface CashbackLedgerResponse {
  items: CashbackLedgerItem[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface CashbackRoiMetrics {
  periodDays: number
  issuedCents: number
  redeemedCents: number
  expiredCents: number
  circulatingCents: number
  expiringSoonCents: number
  returnRevenueCents: number
  grossSalesCents: number
  redemptionsCount: number
  roiMultiplier: number
  effectiveCostPercent: number
  redemptionRatePercent: number
  dailySeries: Array<{
    date: string
    issued_cents: number
    redeemed_cents: number
  }>
}

export function formatBrlCents(cents: number | null | undefined): string {
  const safe = Math.trunc(cents ?? 0)
  const negative = safe < 0
  const abs = Math.abs(safe)
  const reais = Math.floor(abs / 100)
  const rem = abs % 100
  return `${negative ? "-" : ""}R$ ${reais.toLocaleString("pt-BR")},${String(rem).padStart(2, "0")}`
}

export function parseBrlToCents(input: string): number {
  const trimmed = input.trim()
  if (!trimmed) return 0
  let cleaned = trimmed.replace(/^R\$\s*/i, "").replace(/\s+/g, "")
  if (cleaned.includes(",") && cleaned.includes(".")) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".")
  } else if (cleaned.includes(",")) {
    cleaned = cleaned.replace(",", ".")
  }
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0) return 0
  const [reaisPart, fracPart = ""] = num.toFixed(2).split(".")
  return Number(reaisPart) * 100 + Number(fracPart.padEnd(2, "0"))
}

export async function getModulos(): Promise<TenantModules> {
  const res = await api.get<{ success: boolean; data: TenantModules }>("/configuracoes/modulos")
  return res.data
}

export async function updateModulos(data: TenantModules): Promise<TenantModules> {
  const res = await api.put<{ success: boolean; data: TenantModules }>("/configuracoes/modulos", data)
  return res.data
}

export async function getCashbackConfig(): Promise<CashbackSettings> {
  const res = await api.get<{ success: boolean; data: CashbackSettings }>("/cashback/config")
  return res.data
}

export async function updateCashbackConfig(data: Omit<CashbackSettings, "loyaltyEnabled" | "cashbackEnabled">): Promise<CashbackSettings> {
  const res = await api.put<{ success: boolean; data: CashbackSettings }>("/cashback/config", data)
  return res.data
}

export async function getCashbackWallet(cpf: string): Promise<CashbackWallet> {
  const cleanCpf = cpf.replace(/\D/g, "")
  const res = await api.get<{ success: boolean; data: CashbackWallet }>(`/cashback/wallet/${cleanCpf}`)
  return res.data
}

export async function requestCashbackPin(document: string) {
  const res = await api.post<{ success: boolean; data: { sent: boolean; maskedEmail: string; expiresInSeconds: number } }>(
    "/cashback/pin/request",
    { document }
  )
  return res.data
}

export async function processCashbackOrder(payload: ProcessCashbackOrderPayload): Promise<ProcessCashbackOrderResult> {
  const res = await api.post<{ success: boolean; data: ProcessCashbackOrderResult }>("/cashback/orders", payload)
  return res.data
}

export async function listCashbackLedger(params: {
  page?: number
  limit?: number
  entryType?: string
  search?: string
}): Promise<CashbackLedgerResponse> {
  const qs = new URLSearchParams()
  if (params.page) qs.set("page", String(params.page))
  if (params.limit) qs.set("limit", String(params.limit))
  if (params.entryType && params.entryType !== "ALL") qs.set("entryType", params.entryType)
  if (params.search?.trim()) qs.set("search", params.search.trim())
  const res = await api.get<{ success: boolean; data: CashbackLedgerResponse }>(`/cashback/ledger?${qs.toString()}`)
  return res.data
}

export async function getCashbackMetrics(period = 30): Promise<CashbackRoiMetrics> {
  const res = await api.get<{ success: boolean; data: CashbackRoiMetrics }>(`/cashback/metrics?period=${period}`)
  return res.data
}

export async function reverseCashbackLot(lotId: string, reason: string) {
  const res = await api.post<{ success: boolean; data: { clawbackCents: number; unrecoveredCents: number } }>(
    `/cashback/lots/${lotId}/reverse`,
    { reason }
  )
  return res.data
}

export async function reverseCashbackRedemption(redemptionId: string, reason: string) {
  const res = await api.post<{ success: boolean; data: { restoredCents: number; extendedLotsCount: number } }>(
    `/cashback/redemptions/${redemptionId}/reverse`,
    { reason }
  )
  return res.data
}

export async function manualCashbackAdjust(payload: { document: string; deltaCents: number; reason: string }) {
  const res = await api.post<{ success: boolean; data: { balanceAfterCents: number } }>("/cashback/adjust", payload)
  return res.data
}
