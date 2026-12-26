import { api } from "@/lib/api/client"
import { pdvApi } from "../pdv.api"
import type {
  PdvCatalogSnapshot,
  PdvOrderChannel,
  PdvPaymentMethod,
} from "../pdv.types"

const DB_NAME = "pontus_pdv_db"
const DB_VERSION = 1
const STORE_CATALOG = "catalog_snapshot"
const STORE_PENDING = "pending_ops"
const STORE_CONTEXT = "terminal_context"

export type PendingOpType = "COUNTER_SALE_COMMIT" | "CASH_MOVEMENT"
export type PendingOpStatus = "pending" | "syncing" | "failed"

export interface OfflineCounterSalePayload {
  channel: PdvOrderChannel
  terminalId: string | null
  cashShiftId: string | null
  customerDocument?: string | null
  customerName?: string | null
  lgpdConsent?: boolean
  notes?: string | null
  discountCents?: number
  items: Array<{
    productId: string
    productName: string
    quantityMillis: number
    unitPriceCents: number
    notes?: string | null
    modifiers?: Array<{
      modifierOptionId: string
      nameSnapshot: string
      priceDeltaCents: number
      quantity: number
    }>
  }>
  payments: Array<{
    method: Exclude<PdvPaymentMethod, "cashback">
    amountCents: number
    tenderedCents?: number
  }>
  totalCents: number
  createdAtLocal: string
}

export interface OfflineCashMovementPayload {
  cashShiftId: string
  type: "supply_in" | "bleed_out" | "expense_out"
  amountCents: number
  reason: string
  supervisorPin?: string
}

export interface PendingOp {
  opId: string
  tenantId: string
  type: PendingOpType
  payload: OfflineCounterSalePayload | OfflineCashMovementPayload
  status: PendingOpStatus
  attempts: number
  lastError: string | null
  createdAt: string
  updatedAt: string
  syncedOrderNumber?: number | null
}

export interface StoredCatalogSnapshot {
  key: string
  tenantId: string
  savedAt: string
  snapshot: PdvCatalogSnapshot
}

export interface StoredTerminalContext {
  key: string
  tenantId: string
  terminalId: string
  terminalCode?: string
  terminalName?: string
  lastShiftId?: string | null
  lastSyncedAt?: string | null
  updatedAt: string
}

let dbPromise: Promise<IDBDatabase> | null = null

function isIndexedDbAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined"
}

export function requestPersistentStorage(): void {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return
  navigator.storage.persist().catch(() => {
    // Falha silenciosa em ambientes sem suporte ou negados pelo navegador
  })
}

function openDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB indisponível neste ambiente."))
  }
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION)

    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_CATALOG)) {
        db.createObjectStore(STORE_CATALOG, { keyPath: "key" })
      }
      if (!db.objectStoreNames.contains(STORE_PENDING)) {
        const store = db.createObjectStore(STORE_PENDING, { keyPath: "opId" })
        store.createIndex("by_tenant", "tenantId", { unique: false })
        store.createIndex("by_createdAt", "createdAt", { unique: false })
      }
      if (!db.objectStoreNames.contains(STORE_CONTEXT)) {
        db.createObjectStore(STORE_CONTEXT, { keyPath: "key" })
      }
    }

    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }

    req.onerror = () => {
      dbPromise = null
      reject(req.error ?? new Error("Falha ao abrir pontus_pdv_db."))
    }
  })

  return dbPromise
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        const req = executor(store)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error(`Erro IndexedDB em ${storeName}`))
      })
  )
}

export async function saveCatalogSnapshot(
  tenantId: string,
  snapshot: PdvCatalogSnapshot
): Promise<void> {
  if (!isIndexedDbAvailable() || !tenantId) return
  requestPersistentStorage()
  const record: StoredCatalogSnapshot = {
    key: `catalog:${tenantId}`,
    tenantId,
    savedAt: new Date().toISOString(),
    snapshot,
  }
  try {
    await runTx(STORE_CATALOG, "readwrite", (store) => store.put(record))
  } catch {
    // Fail-soft para quota excedida ou modo privado restritivo
  }
}

export async function loadCatalogSnapshot(
  tenantId: string
): Promise<StoredCatalogSnapshot | null> {
  if (!isIndexedDbAvailable() || !tenantId) return null
  try {
    const res = await runTx<StoredCatalogSnapshot | undefined>(
      STORE_CATALOG,
      "readonly",
      (store) => store.get(`catalog:${tenantId}`)
    )
    return res ?? null
  } catch {
    return null
  }
}

export async function enqueuePendingOp(
  input: Omit<PendingOp, "status" | "attempts" | "lastError" | "createdAt" | "updatedAt">
): Promise<PendingOp> {
  requestPersistentStorage()
  const now = new Date().toISOString()
  const op: PendingOp = {
    ...input,
    status: "pending",
    attempts: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  }
  await runTx(STORE_PENDING, "readwrite", (store) => store.put(op))
  return op
}

export async function listPendingOps(tenantId?: string): Promise<PendingOp[]> {
  if (!isIndexedDbAvailable()) return []
  try {
    const all = await runTx<PendingOp[]>(STORE_PENDING, "readonly", (store) => store.getAll())
    const filtered = tenantId ? all.filter((op) => op.tenantId === tenantId) : all
    return filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  } catch {
    return []
  }
}

export async function updatePendingOp(
  opId: string,
  patch: Partial<Omit<PendingOp, "opId">>
): Promise<PendingOp | null> {
  if (!isIndexedDbAvailable()) return null
  const existing = await runTx<PendingOp | undefined>(STORE_PENDING, "readonly", (store) =>
    store.get(opId)
  )
  if (!existing) return null
  const next: PendingOp = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  }
  await runTx(STORE_PENDING, "readwrite", (store) => store.put(next))
  return next
}

export async function removePendingOp(opId: string): Promise<void> {
  if (!isIndexedDbAvailable()) return
  await runTx(STORE_PENDING, "readwrite", (store) => store.delete(opId))
}

export async function saveTerminalContext(
  tenantId: string,
  ctx: Omit<StoredTerminalContext, "key" | "tenantId" | "updatedAt">
): Promise<void> {
  if (!isIndexedDbAvailable() || !tenantId) return
  const record: StoredTerminalContext = {
    key: `ctx:${tenantId}`,
    tenantId,
    ...ctx,
    updatedAt: new Date().toISOString(),
  }
  try {
    await runTx(STORE_CONTEXT, "readwrite", (store) => store.put(record))
  } catch {
    // Fail-soft
  }
}

export async function getTerminalContext(
  tenantId: string
): Promise<StoredTerminalContext | null> {
  if (!isIndexedDbAvailable() || !tenantId) return null
  try {
    const res = await runTx<StoredTerminalContext | undefined>(
      STORE_CONTEXT,
      "readonly",
      (store) => store.get(`ctx:${tenantId}`)
    )
    return res ?? null
  } catch {
    return null
  }
}

function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true
  if (err instanceof TypeError) return true
  const msg = err instanceof Error ? err.message.toLowerCase() : ""
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("load failed")
  )
}

function getHttpStatus(err: unknown): number | null {
  if (typeof err === "object" && err !== null && "status" in err) {
    const s = (err as { status?: unknown }).status
    return typeof s === "number" ? s : null
  }
  return null
}

let activeDrainPromise: Promise<{ synced: number; failed: number; remaining: number }> | null =
  null

export async function drainPendingOps(
  tenantId: string,
  options?: {
    activeShiftId?: string | null
    onProgress?: (remaining: number) => void
  }
): Promise<{ synced: number; failed: number; remaining: number }> {
  if (activeDrainPromise) return activeDrainPromise

  activeDrainPromise = (async () => {
    const ops = (await listPendingOps(tenantId)).filter((op) => op.status !== "failed")
    let synced = 0
    let failed = 0

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i]
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        break
      }

      await updatePendingOp(op.opId, { status: "syncing", attempts: op.attempts + 1 })

      try {
        if (op.type === "COUNTER_SALE_COMMIT") {
          const payload = op.payload as OfflineCounterSalePayload
          const order = await pdvApi.createOrder(
            {
              channel: payload.channel,
              terminalId: payload.terminalId,
              cashShiftId: payload.cashShiftId ?? options?.activeShiftId ?? null,
              notes: payload.notes ?? "[OFFLINE_SYNC]",
            },
            {
              idempotencyKey: `${op.opId}:order`,
              terminalId: payload.terminalId ?? undefined,
              skipAuthRedirect: true,
            }
          )

          for (let idx = 0; idx < payload.items.length; idx++) {
            const item = payload.items[idx]
            await pdvApi.addOrderItem(
              order.id,
              {
                productId: item.productId,
                quantityMillis: item.quantityMillis,
                notes: item.notes ?? null,
                modifiers: item.modifiers?.map((m) => ({
                  modifierOptionId: m.modifierOptionId,
                  quantity: m.quantity,
                })),
              },
              {
                idempotencyKey: `${op.opId}:item:${idx}`,
                terminalId: payload.terminalId ?? undefined,
                skipAuthRedirect: true,
              }
            )
          }

          if (payload.discountCents && payload.discountCents > 0) {
            await pdvApi.applyOrderDiscount(
              order.id,
              {
                discountCents: payload.discountCents,
                reason: "Desconto aplicado em venda offline",
              },
              { skipAuthRedirect: true }
            )
          }

          const shiftId = payload.cashShiftId ?? options?.activeShiftId
          if (!shiftId) {
            throw new Error("Sem turno de caixa vinculado para sincronizar a venda.")
          }

          // Offline sales NEVER redeem cashback/points; CPF is kept solely for deferred earn
          await api.post(
            `/pdv/orders/${order.id}/checkout`,
            {
              cashShiftId: shiftId,
              customerDocument: payload.customerDocument ?? null,
              customerName: payload.customerName ?? null,
              lgpdConsent: payload.lgpdConsent ?? false,
              cashbackRedeemCents: 0,
              firePendingToKds: true,
              payments: payload.payments,
            },
            {
              idempotencyKey: op.opId,
              terminalId: payload.terminalId ?? undefined,
              skipAuthRedirect: true,
            }
          )

          await removePendingOp(op.opId)
          synced += 1
        } else if (op.type === "CASH_MOVEMENT") {
          const payload = op.payload as OfflineCashMovementPayload
          await pdvApi.addCashShiftMovement(
            payload.cashShiftId,
            {
              type: payload.type,
              amountCents: payload.amountCents,
              reason: payload.reason,
              supervisorPin: payload.supervisorPin,
            },
            {
              idempotencyKey: op.opId,
              skipAuthRedirect: true,
            }
          )
          await removePendingOp(op.opId)
          synced += 1
        }

        const remainingNow = (await listPendingOps(tenantId)).filter(
          (item) => item.status !== "failed"
        ).length
        options?.onProgress?.(remainingNow)
      } catch (err) {
        const status = getHttpStatus(err)
        const message = err instanceof Error ? err.message : "Erro ao sincronizar operação."

        if (isNetworkError(err) || status === 502 || status === 503 || status === 504) {
          await updatePendingOp(op.opId, { status: "pending", lastError: message })
          break
        }

        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          await updatePendingOp(op.opId, { status: "failed", lastError: message })
          failed += 1
        } else {
          await updatePendingOp(op.opId, { status: "pending", lastError: message })
        }
      }
    }

    const remaining = (await listPendingOps(tenantId)).filter(
      (item) => item.status !== "failed"
    ).length
    return { synced, failed, remaining }
  })().finally(() => {
    activeDrainPromise = null
  })

  return activeDrainPromise
}
