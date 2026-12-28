import { api, setPdvOperatorToken } from "@/lib/api/client"
import type {
  PdvDiningTable,
  PdvEnvelope,
  PdvKdsTicket,
  PdvOrder,
  PdvPaymentMethod,
  PdvSalePayment,
} from "../pdv.types"

export interface BackendCheckoutInput {
  cashShiftId: string
  customerDocument?: string | null
  customerName?: string | null
  lgpdConsent?: boolean
  cashbackRedeemCents?: number
  hybridEarnChoice?: "cashback" | "points"
  customerPinCode?: string | null
  firePendingToKds?: boolean
  allowPartial?: boolean
  payments: Array<{
    method: Exclude<PdvPaymentMethod, "cashback">
    amountCents: number
    tenderedCents?: number
    cardBrand?: string
    installments?: number
    nsu?: string
    authCode?: string
    acquirer?: string
    providerRef?: string
  }>
}

export interface BackendCheckoutResult {
  order: PdvOrder
  payments: PdvSalePayment[]
  changeCents: number
  remainingDueCents: number
  loyalty: {
    customerId: number | null
    customerDocument: string | null
    customerName: string | null
    pointsEarned: number
    loyaltyPointsTxId: number | null
    cashbackEarnedCents: number
    cashbackLotId: string | null
    cashbackRedeemedCents: number
    cashbackRedemptionId: string | null
  }
  firedTickets?: unknown[]
}

export interface PdvDiningTableLive extends PdvDiningTable {
  openOrderSummary?: {
    currentOrderId: string
    orderNumber: number
    status: string
    totalCents: number
    subtotalCents: number
    paidCents: number
    openedAt: string
    idleMinutes: number
    guestCount: number
    itemCount: number
    preBillPrintCount: number
    customerLabel: string | null
  } | null
  orderNumber?: number | null
  totalCents?: number
  openedAt?: string | null
  idleMinutes?: number
  guestCount?: number
  itemCount?: number
  preBillPrintCount?: number
}

export interface PdvKdsTicketItemLive {
  id: string
  orderItemId: string
  status: string
  productId?: string | null
  productName?: string
  productNameSnapshot?: string
  unit?: string
  quantityMillis?: number
  notes?: string | null
  seatLabel?: string | null
  kdsStatus?: string
  modifiers?: Array<{ nameSnapshot: string; quantity: number }>
}

export interface PdvKdsTicketLive extends Omit<PdvKdsTicket, "items"> {
  station?: {
    id: string
    name: string
    slug: string
    targetPrepSeconds: number
    alertPrepSeconds: number
  } | null
  elapsedSeconds?: number
  slaState?: "ok" | "warning" | "late" | "overdue" | "critical"
  items?: PdvKdsTicketItemLive[]
}

export interface VerifyPinOperator {
  id: string
  name: string
  role: string
  maxDiscountBps: number
}

export async function checkoutOrderExact(
  orderId: string,
  input: BackendCheckoutInput,
  idempotencyKey?: string,
  terminalId?: string
): Promise<BackendCheckoutResult> {
  const res = await api.post<PdvEnvelope<BackendCheckoutResult>>(
    `/pdv/orders/${orderId}/checkout`,
    input,
    {
      idempotencyKey,
      terminalId,
      skipAuthRedirect: true,
    }
  )
  return res.data
}

export async function setOrderServiceFeeExact(
  orderId: string,
  enabled: boolean,
  serviceFeeBps?: number
): Promise<PdvOrder> {
  const res = await api.patch<PdvEnvelope<PdvOrder>>(
    `/pdv/orders/${orderId}/service-fee`,
    { enabled, ...(serviceFeeBps !== undefined ? { serviceFeeBps } : {}) },
    { skipAuthRedirect: true }
  )
  return res.data
}

export async function removeOrderItemExact(
  orderId: string,
  itemId: string,
  options?: { reason?: string; wasProduced?: boolean; supervisorPin?: string }
): Promise<PdvOrder> {
  const qs = new URLSearchParams()
  if (options?.reason) qs.set("reason", options.reason)
  if (options?.wasProduced !== undefined) qs.set("wasProduced", String(options.wasProduced))
  const suffix = qs.toString() ? `?${qs.toString()}` : ""
  const res = await api.delete<PdvEnvelope<PdvOrder>>(
    `/pdv/orders/${orderId}/items/${itemId}${suffix}`,
    {
      skipAuthRedirect: true,
      supervisorPin: options?.supervisorPin,
    }
  )
  return res.data
}

export interface CancelOrderExactResult {
  order: PdvOrder
  refunds: unknown[]
  restockedCount: number
  loyaltyReversal: unknown
}

export async function cancelOrderExact(
  orderId: string,
  input: { reason: string; supervisorPin: string; refundCashShiftId?: string | null }
): Promise<CancelOrderExactResult> {
  const res = await api.post<PdvEnvelope<CancelOrderExactResult>>(
    `/pdv/orders/${orderId}/cancel`,
    input,
    { skipAuthRedirect: true }
  )
  return res.data
}

export async function verifyOperatorPinWithToken(
  pin: string,
  staffUserId?: string
): Promise<{ operator: VerifyPinOperator; operatorToken?: string }> {
  const res = await api.post<
    PdvEnvelope<{ operator: VerifyPinOperator; operatorToken?: string }>
  >(
    "/auth/verify-pin",
    { pin, ...(staffUserId ? { staffUserId } : {}) },
    { skipAuthRedirect: true }
  )
  setPdvOperatorToken(res.data.operatorToken ?? null)
  return res.data
}

export async function verifyOperatorPin(pin: string): Promise<VerifyPinOperator> {
  const data = await verifyOperatorPinWithToken(pin)
  return data.operator
}

export async function verifySupervisorPinOnly(pin: string): Promise<VerifyPinOperator> {
  const res = await api.post<PdvEnvelope<{ operator: VerifyPinOperator }>>(
    "/auth/verify-pin",
    { pin },
    { skipAuthRedirect: true }
  )
  const operator = res.data.operator
  if (operator.role !== "admin" && operator.role !== "gerente") {
    throw new Error("O PIN informado não pertence a um supervisor (Admin ou Gerente).")
  }
  return operator
}

export async function listOrdersExact(params?: {
  status?: string
  channel?: string
  cashShiftId?: string
  q?: string
  limit?: number
}): Promise<PdvOrder[]> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set("status", params.status)
  if (params?.channel) qs.set("channel", params.channel)
  if (params?.cashShiftId) qs.set("cashShiftId", params.cashShiftId)
  if (params?.q?.trim()) qs.set("q", params.q.trim())
  if (params?.limit) qs.set("limit", String(params.limit))
  const suffix = qs.toString() ? `?${qs.toString()}` : ""
  const res = await api.get<PdvEnvelope<PdvOrder[]>>(`/pdv/orders${suffix}`, {
    skipAuthRedirect: true,
  })
  return res.data
}

export async function listTablesLive(): Promise<PdvDiningTableLive[]> {
  const res = await api.get<PdvEnvelope<PdvDiningTableLive[]>>("/pdv/tables", {
    skipAuthRedirect: true,
  })
  return (res.data ?? []).map((t) => {
    const summary = t.openOrderSummary
    if (!summary) return t
    return {
      ...t,
      orderNumber: t.orderNumber ?? summary.orderNumber,
      totalCents: t.totalCents ?? summary.totalCents,
      openedAt: t.openedAt ?? summary.openedAt,
      idleMinutes: t.idleMinutes ?? summary.idleMinutes,
      guestCount: t.guestCount ?? summary.guestCount,
      itemCount: t.itemCount ?? summary.itemCount,
      preBillPrintCount: t.preBillPrintCount ?? summary.preBillPrintCount,
    }
  })
}

export async function listKdsTicketsLive(params?: {
  stationId?: string
  status?: string
}): Promise<PdvKdsTicketLive[]> {
  const qs = new URLSearchParams()
  if (params?.stationId) qs.set("stationId", params.stationId)
  if (params?.status) qs.set("status", params.status)
  const suffix = qs.toString() ? `?${qs.toString()}` : ""
  const res = await api.get<PdvEnvelope<PdvKdsTicketLive[]>>(
    `/pdv/kds/tickets${suffix}`,
    { skipAuthRedirect: true }
  )
  return res.data
}

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: "Dinheiro",
  pix_static: "Pix",
  pix_dynamic: "Pix QR",
  debit_card: "Débito",
  credit_card: "Crédito",
  voucher_meal: "VR/VA",
  cashback: "Cashback",
  store_credit: "Crédito Loja",
  other: "Outros",
}

export const CHANNEL_LABEL: Record<string, string> = {
  counter: "Balcão",
  table: "Mesa",
  comanda: "Comanda",
  takeout: "Retirada",
  delivery: "Delivery",
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  open: "Aberto",
  partially_paid: "Parcial",
  paid: "Pago",
  canceled: "Cancelado",
  refunded: "Estornado",
}

export function formatQty(millis: number): string {
  const q = millis / 1000
  return Number.isInteger(q) ? String(q) : q.toFixed(3).replace(".", ",")
}

export function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const min = Math.floor(safe / 60)
  const sec = safe % 60
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
}

export function safeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === "x" ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function computeSmartCashBills(dueCents: number): number[] {
  if (dueCents <= 0) return []
  const candidates = new Set<number>([dueCents])
  const steps = [500, 1000, 2000, 5000, 10000, 20000]
  for (const step of steps) {
    const rounded = Math.ceil(dueCents / step) * step
    if (rounded > dueCents && candidates.size < 5) {
      candidates.add(rounded)
    }
  }
  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 4)
}

export const QUICK_OBS_CHIPS = [
  "Sem cebola",
  "Sem picles",
  "Molho à parte",
  "Sem gelo",
  "Para viagem",
] as const

export const FALLBACK_CATEGORY_COLORS = [
  "#006323",
  "#2E9B4F",
  "#E8762C",
  "#0D5C63",
  "#3B6E4C",
  "#B45309",
] as const

export function getCategoryAccentColor(
  color: string | null | undefined,
  fallbackIndex = 0
): string {
  if (color && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim()
  }
  return FALLBACK_CATEGORY_COLORS[Math.abs(fallbackIndex) % FALLBACK_CATEGORY_COLORS.length]
}
