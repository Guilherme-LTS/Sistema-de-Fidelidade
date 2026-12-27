export type PdvUnit = "UN" | "KG" | "G" | "L" | "ML"
export type PdvOrderChannel = "counter" | "table" | "comanda" | "takeout" | "delivery"
export type PdvOrderStatus = "open" | "partially_paid" | "paid" | "canceled" | "refunded"
export type PdvTableStatus = "free" | "occupied" | "bill_requested" | "reserved" | "blocked"
export type PdvTerminalType = "counter" | "waiter_mobile" | "kds_screen" | "totem"
export type PdvKdsStatus = "queued" | "in_progress" | "ready" | "bumped" | "canceled"
export type PdvOrderItemKdsStatus = "pending" | "sent" | "preparing" | "ready" | "served" | "canceled"
export type PdvCashShiftStatus = "open" | "closing" | "closed"
export type PdvPaymentMethod =
  | "cash"
  | "pix_static"
  | "pix_dynamic"
  | "credit_card"
  | "debit_card"
  | "voucher_meal"
  | "cashback"
  | "store_credit"
  | "other"
export type PdvCashMovementType =
  | "opening_float"
  | "sale_cash_in"
  | "change_out"
  | "supply_in"
  | "bleed_out"
  | "expense_out"
  | "refund_cash_out"
  | "closing_variance"
export type PdvInventoryReason = "sale" | "sale_reversal" | "restock" | "waste" | "audit_adjust"

export interface PdvEnvelope<T> {
  success: boolean
  data: T
  message?: string
}

export interface PdvRequestMeta {
  idempotencyKey?: string
  terminalId?: string
  skipAuthRedirect?: boolean
}

export interface PdvTerminal {
  id: string
  tenantId: string
  code: string
  name: string
  terminalType: PdvTerminalType
  deviceFingerprint: string | null
  printerConfig: Record<string, unknown> | null
  isActive: boolean
  lastSeenAt: string | null
  createdAt: string
  updatedAt: string
}

export interface PdvKdsStation {
  id: string
  tenantId: string
  name: string
  slug: string
  targetPrepSeconds: number
  alertPrepSeconds: number
  printerConfig: Record<string, unknown> | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface PdvCategory {
  id: string
  tenantId: string
  name: string
  color: string | null
  kdsStationId: string | null
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface PdvModifierOption {
  id: string
  tenantId: string
  groupId: string
  name: string
  priceDeltaCents: number
  linkedProductId: string | null
  isActive: boolean
  isAvailable: boolean
  sortOrder: number
}

export interface PdvModifierGroup {
  id: string
  tenantId: string
  name: string
  minSelect: number
  maxSelect: number
  allowRepeat: boolean
  isActive: boolean
  options: PdvModifierOption[]
  createdAt: string
  updatedAt: string
}

export interface PdvProduct {
  id: string
  tenantId: string
  categoryId: string | null
  sku: string | null
  barcode: string | null
  name: string
  shortName: string | null
  description: string | null
  imageUrl: string | null
  unit: PdvUnit
  priceCents: number
  costCents: number | null
  ncm: string | null
  cest: string | null
  cfopDefault: string
  csosnCst: string
  originCode: number
  taxRules: Record<string, unknown> | null
  trackInventory: boolean
  stockQuantityMillis: number
  minStockMillis: number
  loyaltyEligible: boolean
  isAlcoholic: boolean
  isActive: boolean
  isAvailable: boolean
  sortOrder: number
  version: number
  modifierGroupIds?: string[]
  modifierGroups?: PdvModifierGroup[]
  createdAt: string
  updatedAt: string
}

export interface PdvCatalogSnapshot {
  categories: PdvCategory[]
  products: PdvProduct[]
  modifierGroups: PdvModifierGroup[]
  stations: PdvKdsStation[]
  catalogVersion?: number
  kdsStations?: PdvKdsStation[]
  serverTime?: string
}

export interface PdvLookupScaleInfo {
  isScaleBarcode: boolean
  plu?: string
  mode?: "weight" | "price"
  weightGrams?: number | null
  priceCents?: number | null
  quantityMillis?: number | null
}

export interface PdvLookupResponse {
  matchedBy: "barcode" | "sku" | "scale_barcode"
  product: PdvProduct
  scaleInfo: PdvLookupScaleInfo | null
}

export interface PdvCashShiftListResponse {
  items: PdvCashShift[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface PdvTransferTableResponse {
  sourceTable: PdvDiningTable
  targetTable: PdvDiningTable
  order: PdvOrder
}

export interface PdvMergeTableResponse {
  targetTable: PdvDiningTable
  sourceTable: PdvDiningTable
  targetOrder: PdvOrder
  canceledSourceOrderId: string
}

export interface PdvDiningArea {
  id: string
  tenantId: string
  name: string
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface PdvDiningTable {
  id: string
  tenantId: string
  areaId: string | null
  code: string
  label: string | null
  capacity: number
  status: PdvTableStatus
  currentOrderId: string | null
  posX: number
  posY: number
  version: number
  currentOrderTotalCents?: number
  currentOrderOpenedAt?: string | null
  currentOrderNumber?: number | null
  createdAt: string
  updatedAt: string
}

export interface PdvCashShift {
  id: string
  tenantId: string
  terminalId: string
  openedBy: string
  closedBy: string | null
  status: PdvCashShiftStatus
  openingFloatCents: number
  expectedCashCents: number
  countedCashCents: number | null
  varianceCents: number | null
  closingTotalsByMethod: Record<string, number> | null
  closingDeclaredByMethod: Record<string, number> | null
  bleedAlertLimitCents: number | null
  notes: string | null
  version: number
  openedAt: string
  closedAt: string | null
}

export interface PdvCashMovement {
  id: string
  tenantId: string
  cashShiftId: string
  orderId: string | null
  paymentId: string | null
  refundId: string | null
  type: PdvCashMovementType
  amountCents: number
  balanceAfterCents: number
  reason: string | null
  operatorId: string
  supervisorId: string | null
  createdAt: string
}

export interface PdvCashShiftSummary {
  shift: PdvCashShift
  totalsByMethod: Record<string, number>
  netTotalsByMethod?: Record<string, number>
  refundsByMethod?: Record<string, number>
  cashbackCents?: number
  grossSalesWithoutCashbackCents?: number
  totalRefundsCents?: number
  expectedCashCents?: number
  countedCashCents?: number | null
  varianceCents?: number | null
  declaredByMethod?: Record<string, number> | null
  movements?: PdvCashMovement[]
  ordersCount?: number
  canceledOrdersCount?: number
  totalSalesCents?: number
  totalCashbackRedeemedCents?: number
  totalDiscountsCents?: number
}

export interface PdvOpenTableResponse {
  table: PdvDiningTable
  order: PdvOrder
}

export interface PdvFireOrderResponse {
  firedCount: number
  tickets: unknown[]
  order: PdvOrder
}

export interface PdvPreBillResponse {
  table: PdvDiningTable
  order: PdvOrder
  items: PdvOrderItem[]
  printCount: number
  remainingCents: number
  splitByGuests: number[]
  printedAt: string
}

export interface PdvOrderItemModifier {
  id: string
  orderItemId: string
  modifierOptionId: string | null
  nameSnapshot: string
  priceDeltaCents: number
  quantity: number
}

export interface PdvOrderItem {
  id: string
  tenantId: string
  orderId: string
  productId: string | null
  kdsStationId: string | null
  productNameSnapshot: string
  skuSnapshot: string | null
  unitSnapshot: string
  unitPriceCents: number
  quantityMillis: number
  modifiersTotalCents: number
  discountCents: number
  lineTotalCents: number
  loyaltyEligible: boolean
  isAlcoholic: boolean
  notes: string | null
  seatLabel: string | null
  kdsStatus: PdvOrderItemKdsStatus
  wasProduced: boolean
  addedBy: string
  canceledBy: string | null
  cancelReason: string | null
  canceledAt: string | null
  modifiers?: PdvOrderItemModifier[]
  createdAt: string
  sentToKdsAt: string | null
  readyAt: string | null
}

export interface PdvSalePayment {
  id: string
  orderId: string
  cashShiftId: string
  method: PdvPaymentMethod
  status: "pending" | "authorized" | "captured" | "failed" | "voided" | "refunded"
  amountCents: number
  tenderedCents: number
  changeCents: number
  fiscalTreatment: "payment" | "discount"
  cardBrand: string | null
  installments: number
  nsu: string | null
  authCode: string | null
  acquirer: string | null
  providerRef: string | null
  cashbackRedemptionId: string | null
  operatorId: string
  paidAt: string | null
  createdAt: string
}

export interface PdvOrder {
  id: string
  tenantId: string
  orderNumber: number
  channel: PdvOrderChannel
  tableId: string | null
  comandaCode: string | null
  guestCount: number
  customerLabel: string | null
  deliveryInfo: Record<string, unknown> | null
  terminalId: string | null
  cashShiftId: string | null
  customerId: number | null
  customerDocumentSnapshot: string | null
  customerNameSnapshot: string | null
  status: PdvOrderStatus
  deliveryStatus: string | null
  subtotalCents: number
  discountCents: number
  discountReason: string | null
  discountApprovedBy: string | null
  serviceFeeBps: number
  serviceFeeCents: number
  deliveryFeeCents: number
  totalCents: number
  paidCents: number
  changeCents: number
  eligibleLoyaltyCents: number
  loyaltyPointsTxId: number | null
  cashbackLotId: string | null
  cashbackRedemptionId: string | null
  notes: string | null
  openedBy: string
  closedBy: string | null
  canceledBy: string | null
  cancelReason: string | null
  version: number
  preBillPrintCount: number
  openedAt: string
  closedAt: string | null
  canceledAt: string | null
  updatedAt: string
  items?: PdvOrderItem[]
  payments?: PdvSalePayment[]
}

export interface PdvKdsTicketItem {
  id: string
  ticketId: string
  orderItemId: string
  status: PdvKdsStatus
  productNameSnapshot?: string
  quantityMillis?: number
  notes?: string | null
  modifiers?: Array<{ nameSnapshot: string; quantity: number }>
}

export interface PdvKdsTicket {
  id: string
  tenantId: string
  orderId: string
  stationId: string
  orderNumberSnapshot: number
  channelSnapshot: string
  tableLabelSnapshot: string | null
  customerLabelSnapshot: string | null
  status: PdvKdsStatus
  priority: number
  version: number
  firedAt: string
  startedAt: string | null
  readyAt: string | null
  bumpedAt: string | null
  items?: PdvKdsTicketItem[]
}

export interface PdvSyncDeltaResponse {
  serverTime: string
  since: string | null
  tables: PdvDiningTable[]
  kdsTickets: PdvKdsTicket[]
  productsAvailability: Array<{
    id: string
    isAvailable: boolean
    stockQuantityMillis?: number
  }>
  openOrders: PdvOrder[]
  categories?: PdvCategory[]
  products?: PdvProduct[]
  modifierGroups?: PdvModifierGroup[]
  areas?: PdvDiningArea[]
  kdsStations?: PdvKdsStation[]
  deletedIds?: Record<string, string[]>
}

// Report types
export interface PdvReportDateRange {
  from?: string
  to?: string
}

export interface PdvReportSummary {
  period: { fromIso: string; toIso: string }
  orderCount: number
  grossRevenueCents: number
  netRevenueCents: number
  subtotalCents: number
  discountCents: number
  serviceFeeCents: number
  deliveryFeeCents: number
  avgTicketCents: number
  totalMonetaryPaymentsCents: number
  totalCashbackRedeemedCents: number
  canceledOrderCount: number
  canceledRevenueCents: number
  byChannel: Array<{
    channel: PdvOrderChannel | string
    orderCount: number
    revenueCents: number
    discountCents: number
    avgTicketCents: number
  }>
  byPaymentMethod: Array<{
    method: PdvPaymentMethod | string
    fiscalTreatment: string
    paymentCount: number
    amountCents: number
  }>
  cashbackDiscountSeparated: {
    cashbackCents: number
    monetaryCents: number
  }
}

export interface PdvReportSalesByHourItem {
  hour: number
  label: string
  orderCount: number
  revenueCents: number
  avgTicketCents: number
}

export interface PdvReportSalesByHourResponse {
  period: { fromIso: string; toIso: string }
  timezone: string
  buckets: PdvReportSalesByHourItem[]
}

export interface PdvReportLoyaltyComparison {
  period: { fromIso: string; toIso: string }
  identified: {
    orderCount: number
    revenueCents: number
    avgTicketCents: number
    orderSharePercent: number
    revenueSharePercent: number
    pointsTxCount: number
    cashbackLotCount: number
  }
  anonymous: {
    orderCount: number
    revenueCents: number
    avgTicketCents: number
    orderSharePercent: number
    revenueSharePercent: number
  }
  avgTicketLiftCents: number
  avgTicketLiftPercent: number
  cashbackRedeemedCents: number
  cashbackRedemptionCount: number
}

export interface PdvReportAbcProduct {
  productId: string | null
  productName: string
  sku: string | null
  quantityMillis: number
  quantityFormatted: number
  orderCount: number
  revenueCents: number
  sharePercent: number
  cumulativeSharePercent: number
  abcClass: "A" | "B" | "C"
}

export interface PdvReportAbcResponse {
  period: { fromIso: string; toIso: string }
  totalRevenueCents: number
  totalProducts: number
  summary: { A: number; B: number; C: number }
  products: PdvReportAbcProduct[]
}

export interface PdvReportExceptions {
  period: { fromIso: string; toIso: string }
  grossRevenueCents: number
  orderCancellations: {
    count: number
    totalCents: number
    percentOfGrossRevenue: number
  }
  itemVoids: {
    totalCount: number
    totalCents: number
    percentOfGrossRevenue: number
    postKitchenCount: number
    postKitchenCents: number
    postKitchenPercentOfGrossRevenue: number
    wasProducedCount: number
    wasProducedCents: number
    wasProducedPercentOfGrossRevenue: number
  }
  discounts: {
    count: number
    totalCents: number
    percentOfGrossRevenue: number
  }
  refunds: {
    count: number
    totalCents: number
    percentOfGrossRevenue: number
    byStatus: Array<{
      status: string
      count: number
      totalCents: number
    }>
  }
  byOperator: Array<{
    actorId: string
    actorName: string
    ordersCanceledCount: number
    ordersCanceledCents: number
    itemsCanceledCount: number
    itemsCanceledCents: number
    discountsAppliedCount: number
    discountsAppliedCents: number
  }>
  cashVariances?: {
    count: number
    shortageCount: number
    shortageCents: number
    overageCount: number
    overageCents: number
    netVarianceCents: number
  }
  cashOutflows?: {
    bleedCount: number
    bleedCents: number
    expenseCount: number
    expenseCents: number
    totalOutflowCents: number
  }
}

// Payload DTOs
export interface CreateCategoryInput {
  name: string
  color?: string | null
  kdsStationId?: string | null
  sortOrder?: number
  isActive?: boolean
}

export interface CreateProductInput {
  categoryId?: string | null
  sku?: string | null
  barcode?: string | null
  name: string
  shortName?: string | null
  description?: string | null
  imageUrl?: string | null
  unit?: PdvUnit
  priceCents: number
  costCents?: number | null
  ncm?: string | null
  cest?: string | null
  cfopDefault?: string
  csosnCst?: string
  originCode?: number
  trackInventory?: boolean
  stockQuantityMillis?: number
  minStockMillis?: number
  loyaltyEligible?: boolean
  isAlcoholic?: boolean
  isActive?: boolean
  isAvailable?: boolean
  sortOrder?: number
  modifierGroupIds?: string[]
}

export interface ModifierOptionInput {
  id?: string
  name: string
  priceDeltaCents: number
  linkedProductId?: string | null
  isActive?: boolean
  isAvailable?: boolean
  sortOrder?: number
}

export interface CreateModifierGroupInput {
  name: string
  minSelect: number
  maxSelect: number
  allowRepeat?: boolean
  isActive?: boolean
  options: ModifierOptionInput[]
}

export interface CreateOrderInput {
  channel: PdvOrderChannel
  tableId?: string | null
  comandaCode?: string | null
  guestCount?: number
  customerLabel?: string | null
  terminalId?: string | null
  cashShiftId?: string | null
  notes?: string | null
  deliveryInfo?: Record<string, unknown> | null
}

export interface AddOrderItemInput {
  productId: string
  quantityMillis: number
  notes?: string | null
  seatLabel?: string | null
  modifiers?: Array<{
    modifierOptionId: string
    quantity?: number
  }>
}

export interface CheckoutOrderInput {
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

export function formatCentsBRL(cents: number | null | undefined): string {
  const safe = Math.trunc(cents ?? 0)
  const negative = safe < 0
  const abs = Math.abs(safe)
  const reais = Math.floor(abs / 100)
  const rem = abs % 100
  return `${negative ? "-" : ""}R$ ${reais.toLocaleString("pt-BR")},${String(rem).padStart(2, "0")}`
}

export function parseReaisToCents(input: string): number {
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
