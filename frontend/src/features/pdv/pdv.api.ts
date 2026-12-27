import { api, type RequestOptions } from "@/lib/api/client"
import type {
  AddOrderItemInput,
  CheckoutOrderInput,
  CreateCategoryInput,
  CreateModifierGroupInput,
  CreateOrderInput,
  CreateProductInput,
  PdvCashMovement,
  PdvCashShift,
  PdvCashShiftListResponse,
  PdvCashShiftSummary,
  PdvCatalogSnapshot,
  PdvCategory,
  PdvDiningArea,
  PdvDiningTable,
  PdvEnvelope,
  PdvFireOrderResponse,
  PdvKdsStation,
  PdvKdsTicket,
  PdvLookupResponse,
  PdvMergeTableResponse,
  PdvModifierGroup,
  PdvOpenTableResponse,
  PdvOrder,
  PdvPreBillResponse,
  PdvProduct,
  PdvReportAbcProduct,
  PdvReportAbcResponse,
  PdvReportDateRange,
  PdvReportExceptions,
  PdvReportLoyaltyComparison,
  PdvReportSalesByHourItem,
  PdvReportSalesByHourResponse,
  PdvReportSummary,
  PdvRequestMeta,
  PdvSyncDeltaResponse,
  PdvTableStatus,
  PdvTerminal,
  PdvTerminalType,
  PdvTransferTableResponse,
} from "./pdv.types"

export { formatCentsBRL, parseReaisToCents } from "./pdv.types"

function toRequestOptions(meta?: PdvRequestMeta): RequestOptions | undefined {
  if (!meta) return undefined
  return {
    idempotencyKey: meta.idempotencyKey,
    terminalId: meta.terminalId,
    skipAuthRedirect: meta.skipAuthRedirect,
  }
}

function buildDateQuery(range?: PdvReportDateRange): string {
  if (!range) return ""
  const qs = new URLSearchParams()
  if (range.from) qs.set("from", range.from)
  if (range.to) qs.set("to", range.to)
  const str = qs.toString()
  return str ? `?${str}` : ""
}

export const pdvApi = {
  // ---------------------------------------------------------------------------
  // Catalog
  // ---------------------------------------------------------------------------
  getCatalog: async (meta?: PdvRequestMeta): Promise<PdvCatalogSnapshot> => {
    const res = await api.get<PdvEnvelope<PdvCatalogSnapshot>>("/pdv/catalog", toRequestOptions(meta))
    return res.data
  },

  lookupCatalogCode: async (code: string, meta?: PdvRequestMeta): Promise<PdvLookupResponse> => {
    const res = await api.get<PdvEnvelope<PdvLookupResponse>>(
      `/pdv/catalog/lookup?code=${encodeURIComponent(code)}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  createCategory: async (input: CreateCategoryInput, meta?: PdvRequestMeta): Promise<PdvCategory> => {
    const res = await api.post<PdvEnvelope<PdvCategory>>(
      "/pdv/catalog/categories",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateCategory: async (
    id: string,
    input: Partial<CreateCategoryInput>,
    meta?: PdvRequestMeta
  ): Promise<PdvCategory> => {
    const res = await api.patch<PdvEnvelope<PdvCategory>>(
      `/pdv/catalog/categories/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteCategory: async (id: string, meta?: PdvRequestMeta): Promise<void> => {
    await api.delete(`/pdv/catalog/categories/${id}`, toRequestOptions(meta))
  },

  createProduct: async (input: CreateProductInput, meta?: PdvRequestMeta): Promise<PdvProduct> => {
    const res = await api.post<PdvEnvelope<PdvProduct>>(
      "/pdv/catalog/products",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateProduct: async (
    id: string,
    input: Partial<CreateProductInput>,
    meta?: PdvRequestMeta
  ): Promise<PdvProduct> => {
    const res = await api.patch<PdvEnvelope<PdvProduct>>(
      `/pdv/catalog/products/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteProduct: async (id: string, meta?: PdvRequestMeta): Promise<void> => {
    await api.delete(`/pdv/catalog/products/${id}`, toRequestOptions(meta))
  },

  setProductAvailability: async (
    id: string,
    isAvailable: boolean,
    meta?: PdvRequestMeta
  ): Promise<PdvProduct> => {
    const res = await api.patch<PdvEnvelope<PdvProduct>>(
      `/pdv/catalog/products/${id}/availability`,
      { isAvailable },
      toRequestOptions(meta)
    )
    return res.data
  },

  adjustProductStock: async (
    id: string,
    input: { deltaMillis: number; reason: "restock" | "waste" | "audit_adjust"; notes?: string },
    meta?: PdvRequestMeta
  ): Promise<PdvProduct> => {
    const res = await api.post<PdvEnvelope<PdvProduct>>(
      `/pdv/catalog/products/${id}/stock-adjust`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  listModifierGroups: async (meta?: PdvRequestMeta): Promise<PdvModifierGroup[]> => {
    const res = await api.get<PdvEnvelope<PdvModifierGroup[]>>(
      "/pdv/catalog/modifier-groups",
      toRequestOptions(meta)
    )
    return res.data
  },

  createModifierGroup: async (
    input: CreateModifierGroupInput,
    meta?: PdvRequestMeta
  ): Promise<PdvModifierGroup> => {
    const res = await api.post<PdvEnvelope<PdvModifierGroup>>(
      "/pdv/catalog/modifier-groups",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateModifierGroup: async (
    id: string,
    input: Partial<CreateModifierGroupInput>,
    meta?: PdvRequestMeta
  ): Promise<PdvModifierGroup> => {
    const res = await api.patch<PdvEnvelope<PdvModifierGroup>>(
      `/pdv/catalog/modifier-groups/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteModifierGroup: async (id: string, meta?: PdvRequestMeta): Promise<void> => {
    await api.delete(`/pdv/catalog/modifier-groups/${id}`, toRequestOptions(meta))
  },

  seedDemoCatalog: async (meta?: PdvRequestMeta): Promise<PdvCatalogSnapshot> => {
    const res = await api.post<PdvEnvelope<PdvCatalogSnapshot>>(
      "/pdv/catalog/seed-demo",
      {},
      toRequestOptions(meta)
    )
    return res.data
  },

  // ---------------------------------------------------------------------------
  // Terminals & Cash Shifts
  // ---------------------------------------------------------------------------
  listTerminals: async (meta?: PdvRequestMeta): Promise<PdvTerminal[]> => {
    const res = await api.get<PdvEnvelope<PdvTerminal[]>>("/pdv/terminals", toRequestOptions(meta))
    return res.data
  },

  createTerminal: async (
    input: {
      code: string
      name: string
      terminalType?: PdvTerminalType
      deviceFingerprint?: string | null
      printerConfig?: Record<string, unknown> | null
      isActive?: boolean
    },
    meta?: PdvRequestMeta
  ): Promise<PdvTerminal> => {
    const res = await api.post<PdvEnvelope<PdvTerminal>>(
      "/pdv/terminals",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateTerminal: async (
    id: string,
    input: {
      code?: string
      name?: string
      terminalType?: PdvTerminalType
      deviceFingerprint?: string | null
      printerConfig?: Record<string, unknown> | null
      isActive?: boolean
    },
    meta?: PdvRequestMeta
  ): Promise<PdvTerminal> => {
    const res = await api.patch<PdvEnvelope<PdvTerminal>>(
      `/pdv/terminals/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  getCurrentCashShift: async (
    terminalId: string,
    meta?: PdvRequestMeta
  ): Promise<PdvCashShift | null> => {
    const res = await api.get<PdvEnvelope<PdvCashShift | null>>(
      `/pdv/cash-shifts/current?terminalId=${encodeURIComponent(terminalId)}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  listCashShifts: async (
    params?: { terminalId?: string; status?: string; page?: number; limit?: number },
    meta?: PdvRequestMeta
  ): Promise<PdvCashShiftListResponse> => {
    const qs = new URLSearchParams()
    if (params?.terminalId) qs.set("terminalId", params.terminalId)
    if (params?.status) qs.set("status", params.status)
    if (params?.page) qs.set("page", String(params.page))
    if (params?.limit) qs.set("limit", String(params.limit))
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    const res = await api.get<PdvEnvelope<PdvCashShiftListResponse>>(
      `/pdv/cash-shifts${suffix}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  getCashShiftSummary: async (id: string, meta?: PdvRequestMeta): Promise<PdvCashShiftSummary> => {
    const res = await api.get<PdvEnvelope<PdvCashShiftSummary>>(
      `/pdv/cash-shifts/${id}/summary`,
      toRequestOptions(meta)
    )
    return res.data
  },

  openCashShift: async (
    input: { terminalId: string; openingFloatCents: number; bleedAlertLimitCents?: number | null; notes?: string | null },
    meta?: PdvRequestMeta
  ): Promise<PdvCashShift> => {
    const res = await api.post<PdvEnvelope<PdvCashShift>>(
      "/pdv/cash-shifts/open",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  addCashShiftMovement: async (
    shiftId: string,
    input: {
      type: "supply_in" | "bleed_out" | "expense_out"
      amountCents: number
      reason?: string
      supervisorPin?: string
    },
    meta?: PdvRequestMeta
  ): Promise<PdvCashMovement> => {
    const res = await api.post<PdvEnvelope<PdvCashMovement>>(
      `/pdv/cash-shifts/${shiftId}/movements`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  closeCashShift: async (
    shiftId: string,
    input: {
      countedCashCents: number
      declaredByMethod?: Record<string, number>
      notes?: string | null
    },
    meta?: PdvRequestMeta
  ): Promise<PdvCashShiftSummary> => {
    const res = await api.post<PdvEnvelope<PdvCashShiftSummary>>(
      `/pdv/cash-shifts/${shiftId}/close`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  // ---------------------------------------------------------------------------
  // Dining Areas & Tables
  // ---------------------------------------------------------------------------
  listAreas: async (meta?: PdvRequestMeta): Promise<PdvDiningArea[]> => {
    const res = await api.get<PdvEnvelope<PdvDiningArea[]>>(
      "/pdv/tables/areas",
      toRequestOptions(meta)
    )
    return res.data
  },

  createArea: async (
    input: { name: string; sortOrder?: number; isActive?: boolean },
    meta?: PdvRequestMeta
  ): Promise<PdvDiningArea> => {
    const res = await api.post<PdvEnvelope<PdvDiningArea>>(
      "/pdv/tables/areas",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateArea: async (
    id: string,
    input: { name?: string; sortOrder?: number; isActive?: boolean },
    meta?: PdvRequestMeta
  ): Promise<PdvDiningArea> => {
    const res = await api.patch<PdvEnvelope<PdvDiningArea>>(
      `/pdv/tables/areas/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteArea: async (id: string, meta?: PdvRequestMeta): Promise<void> => {
    await api.delete(`/pdv/tables/areas/${id}`, toRequestOptions(meta))
  },

  listTables: async (meta?: PdvRequestMeta): Promise<PdvDiningTable[]> => {
    const res = await api.get<PdvEnvelope<PdvDiningTable[]>>("/pdv/tables", toRequestOptions(meta))
    return res.data
  },

  createTable: async (
    input: {
      areaId?: string | null
      code: string
      label?: string | null
      capacity?: number
      status?: PdvTableStatus
      posX?: number
      posY?: number
    },
    meta?: PdvRequestMeta
  ): Promise<PdvDiningTable> => {
    const res = await api.post<PdvEnvelope<PdvDiningTable>>(
      "/pdv/tables",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateTable: async (
    id: string,
    input: {
      areaId?: string | null
      code?: string
      label?: string | null
      capacity?: number
      status?: PdvTableStatus
      posX?: number
      posY?: number
    },
    meta?: PdvRequestMeta
  ): Promise<PdvDiningTable> => {
    const res = await api.patch<PdvEnvelope<PdvDiningTable>>(
      `/pdv/tables/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteTable: async (id: string, meta?: PdvRequestMeta): Promise<void> => {
    await api.delete(`/pdv/tables/${id}`, toRequestOptions(meta))
  },

  openTable: async (
    tableId: string,
    input?: { guestCount?: number; customerLabel?: string | null; terminalId?: string | null; notes?: string | null },
    meta?: PdvRequestMeta
  ): Promise<PdvOpenTableResponse> => {
    const res = await api.post<PdvEnvelope<PdvOpenTableResponse>>(
      `/pdv/tables/${tableId}/open`,
      input ?? {},
      toRequestOptions(meta)
    )
    return res.data
  },

  requestTablePreBill: async (tableId: string, meta?: PdvRequestMeta): Promise<PdvPreBillResponse> => {
    const res = await api.post<PdvEnvelope<PdvPreBillResponse>>(
      `/pdv/tables/${tableId}/pre-bill`,
      {},
      toRequestOptions(meta)
    )
    return res.data
  },

  transferTable: async (
    tableId: string,
    targetTableId: string,
    meta?: PdvRequestMeta
  ): Promise<PdvTransferTableResponse> => {
    const res = await api.post<PdvEnvelope<PdvTransferTableResponse>>(
      `/pdv/tables/${tableId}/transfer`,
      { targetTableId },
      toRequestOptions(meta)
    )
    return res.data
  },

  mergeTable: async (
    tableId: string,
    sourceTableId: string,
    meta?: PdvRequestMeta
  ): Promise<PdvMergeTableResponse> => {
    const res = await api.post<PdvEnvelope<PdvMergeTableResponse>>(
      `/pdv/tables/${tableId}/merge`,
      { sourceTableId },
      toRequestOptions(meta)
    )
    return res.data
  },

  // ---------------------------------------------------------------------------
  // KDS Stations & Tickets
  // ---------------------------------------------------------------------------
  listKdsStations: async (meta?: PdvRequestMeta): Promise<PdvKdsStation[]> => {
    const res = await api.get<PdvEnvelope<PdvKdsStation[]>>(
      "/pdv/kds/stations",
      toRequestOptions(meta)
    )
    return res.data
  },

  createKdsStation: async (
    input: {
      name: string
      slug: string
      targetPrepSeconds?: number
      alertPrepSeconds?: number
      printerConfig?: Record<string, unknown> | null
      isActive?: boolean
    },
    meta?: PdvRequestMeta
  ): Promise<PdvKdsStation> => {
    const res = await api.post<PdvEnvelope<PdvKdsStation>>(
      "/pdv/kds/stations",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateKdsStation: async (
    id: string,
    input: {
      name?: string
      slug?: string
      targetPrepSeconds?: number
      alertPrepSeconds?: number
      printerConfig?: Record<string, unknown> | null
      isActive?: boolean
    },
    meta?: PdvRequestMeta
  ): Promise<PdvKdsStation> => {
    const res = await api.patch<PdvEnvelope<PdvKdsStation>>(
      `/pdv/kds/stations/${id}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteKdsStation: async (id: string, meta?: PdvRequestMeta): Promise<void> => {
    await api.delete(`/pdv/kds/stations/${id}`, toRequestOptions(meta))
  },

  listKdsTickets: async (
    params?: { stationId?: string; status?: string },
    meta?: PdvRequestMeta
  ): Promise<PdvKdsTicket[]> => {
    const qs = new URLSearchParams()
    if (params?.stationId) qs.set("stationId", params.stationId)
    if (params?.status) qs.set("status", params.status)
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    const res = await api.get<PdvEnvelope<PdvKdsTicket[]>>(
      `/pdv/kds/tickets${suffix}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateKdsTicketStatus: async (
    id: string,
    status: "in_progress" | "ready" | "bumped",
    meta?: PdvRequestMeta
  ): Promise<PdvKdsTicket> => {
    const res = await api.patch<PdvEnvelope<PdvKdsTicket>>(
      `/pdv/kds/tickets/${id}/status`,
      { status },
      toRequestOptions(meta)
    )
    return res.data
  },

  recallKdsTicket: async (
    input: { stationId?: string; ticketId?: string },
    meta?: PdvRequestMeta
  ): Promise<PdvKdsTicket> => {
    const res = await api.post<PdvEnvelope<PdvKdsTicket>>(
      "/pdv/kds/tickets/recall",
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  // ---------------------------------------------------------------------------
  // Orders & Sync
  // ---------------------------------------------------------------------------
  listOrders: async (
    params?: {
      status?: string
      channel?: string
      cashShiftId?: string
      q?: string
      limit?: number
    },
    meta?: PdvRequestMeta
  ): Promise<PdvOrder[]> => {
    const qs = new URLSearchParams()
    if (params?.status) qs.set("status", params.status)
    if (params?.channel) qs.set("channel", params.channel)
    if (params?.cashShiftId) qs.set("cashShiftId", params.cashShiftId)
    if (params?.q?.trim()) qs.set("q", params.q.trim())
    if (params?.limit) qs.set("limit", String(params.limit))
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    const res = await api.get<PdvEnvelope<PdvOrder[]>>(
      `/pdv/orders${suffix}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  getOrder: async (id: string, meta?: PdvRequestMeta): Promise<PdvOrder> => {
    const res = await api.get<PdvEnvelope<PdvOrder>>(`/pdv/orders/${id}`, toRequestOptions(meta))
    return res.data
  },

  createOrder: async (input: CreateOrderInput, meta?: PdvRequestMeta): Promise<PdvOrder> => {
    const res = await api.post<PdvEnvelope<PdvOrder>>("/pdv/orders", input, toRequestOptions(meta))
    return res.data
  },

  addOrderItem: async (
    orderId: string,
    input: AddOrderItemInput,
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const res = await api.post<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/items`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateOrderItem: async (
    orderId: string,
    itemId: string,
    input: { quantityMillis?: number; notes?: string | null; seatLabel?: string | null },
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const res = await api.patch<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/items/${itemId}`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  deleteOrderItem: async (
    orderId: string,
    itemId: string,
    options?: { reason?: string; wasProduced?: boolean; supervisorPin?: string },
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const qs = new URLSearchParams()
    if (options?.reason) qs.set("reason", options.reason)
    if (options?.wasProduced !== undefined) qs.set("wasProduced", String(options.wasProduced))
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    const res = await api.delete<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/items/${itemId}${suffix}`,
      {
        ...toRequestOptions(meta),
        supervisorPin: options?.supervisorPin,
      }
    )
    return res.data
  },

  fireOrder: async (orderId: string, meta?: PdvRequestMeta): Promise<PdvFireOrderResponse> => {
    const res = await api.post<PdvEnvelope<PdvFireOrderResponse>>(
      `/pdv/orders/${orderId}/fire`,
      {},
      toRequestOptions(meta)
    )
    return res.data
  },

  applyOrderDiscount: async (
    orderId: string,
    input: { discountCents: number; reason?: string; supervisorPin?: string },
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const res = await api.patch<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/discount`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateOrderServiceFee: async (
    orderId: string,
    input: { enabled: boolean; serviceFeeBps?: number },
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const res = await api.patch<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/service-fee`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  updateOrderDeliveryStatus: async (
    orderId: string,
    input: { deliveryStatus: string },
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const res = await api.patch<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/delivery-status`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  checkoutOrder: async (
    orderId: string,
    input: CheckoutOrderInput,
    meta?: PdvRequestMeta
  ): Promise<PdvOrder> => {
    const res = await api.post<PdvEnvelope<PdvOrder>>(
      `/pdv/orders/${orderId}/checkout`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  cancelOrder: async (
    orderId: string,
    input: { reason: string; supervisorPin: string; refundCashShiftId?: string | null },
    meta?: PdvRequestMeta
  ): Promise<{ order: PdvOrder; refunds: unknown[]; restockedCount: number; loyaltyReversal: unknown }> => {
    const res = await api.post<
      PdvEnvelope<{ order: PdvOrder; refunds: unknown[]; restockedCount: number; loyaltyReversal: unknown }>
    >(
      `/pdv/orders/${orderId}/cancel`,
      input,
      toRequestOptions(meta)
    )
    return res.data
  },

  getSyncDelta: async (since?: string, meta?: PdvRequestMeta): Promise<PdvSyncDeltaResponse> => {
    const suffix = since ? `?since=${encodeURIComponent(since)}` : ""
    const res = await api.get<PdvEnvelope<PdvSyncDeltaResponse>>(
      `/pdv/sync/delta${suffix}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  // ---------------------------------------------------------------------------
  // Reports
  // ---------------------------------------------------------------------------
  getReportsSummary: async (
    range?: PdvReportDateRange,
    meta?: PdvRequestMeta
  ): Promise<PdvReportSummary> => {
    const res = await api.get<PdvEnvelope<PdvReportSummary>>(
      `/pdv/reports/summary${buildDateQuery(range)}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  getReportsSalesByHour: async (
    range?: PdvReportDateRange,
    meta?: PdvRequestMeta
  ): Promise<PdvReportSalesByHourItem[]> => {
    const res = await api.get<PdvEnvelope<PdvReportSalesByHourResponse>>(
      `/pdv/reports/sales-by-hour${buildDateQuery(range)}`,
      toRequestOptions(meta)
    )
    return res.data?.buckets ?? []
  },

  getReportsLoyaltyComparison: async (
    range?: PdvReportDateRange,
    meta?: PdvRequestMeta
  ): Promise<PdvReportLoyaltyComparison> => {
    const res = await api.get<PdvEnvelope<PdvReportLoyaltyComparison>>(
      `/pdv/reports/loyalty-comparison${buildDateQuery(range)}`,
      toRequestOptions(meta)
    )
    return res.data
  },

  getReportsAbcProducts: async (
    range?: PdvReportDateRange,
    meta?: PdvRequestMeta
  ): Promise<PdvReportAbcProduct[]> => {
    const res = await api.get<PdvEnvelope<PdvReportAbcResponse>>(
      `/pdv/reports/abc-products${buildDateQuery(range)}`,
      toRequestOptions(meta)
    )
    return res.data?.products ?? []
  },

  getReportsExceptions: async (
    range?: PdvReportDateRange,
    meta?: PdvRequestMeta
  ): Promise<PdvReportExceptions> => {
    const res = await api.get<PdvEnvelope<PdvReportExceptions>>(
      `/pdv/reports/exceptions${buildDateQuery(range)}`,
      toRequestOptions(meta)
    )
    return res.data
  },
}
