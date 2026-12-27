"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { setPdvOperatorToken } from "@/lib/api/client"
import { useAuth } from "@/lib/auth/auth-context"
import { pdvApi } from "../pdv.api"
import type {
  PdvCashShift,
  PdvCatalogSnapshot,
  PdvTerminal,
} from "../pdv.types"
import {
  discardFailedOp as discardFailedOpStore,
  drainPendingOps,
  getTerminalContext,
  listPendingOps,
  loadCatalogSnapshot,
  requestPersistentStorage,
  retryFailedOp as retryFailedOpStore,
  saveCatalogSnapshot,
  saveTerminalContext,
  type PendingOp,
} from "../lib/offline-store"
import { usePdvRealtime } from "../lib/use-pdv-realtime"
import {
  listKdsTicketsLive,
  listTablesLive,
  type VerifyPinOperator,
} from "./pdv-order-actions"

const EMPTY_CATALOG: PdvCatalogSnapshot = {
  categories: [],
  products: [],
  modifierGroups: [],
  stations: [],
  kdsStations: [],
}

interface PdvContextValue {
  tenantId: string | null
  tenantName: string
  terminals: PdvTerminal[]
  activeTerminal: PdvTerminal | null
  setActiveTerminal: (terminal: PdvTerminal) => void
  activeShift: PdvCashShift | null
  setActiveShift: (shift: PdvCashShift | null) => void
  isShiftLoading: boolean
  refreshShift: () => Promise<void>
  catalog: PdvCatalogSnapshot
  isCatalogLoading: boolean
  refreshCatalog: () => Promise<void>
  isOnline: boolean
  isOfflineBanner: boolean
  isSyncing: boolean
  pendingOpsCount: number
  failedOps: PendingOp[]
  failedOpsCount: number
  dlqOpen: boolean
  setDlqOpen: (open: boolean) => void
  retryFailedOp: (opId: string, cashShiftId?: string | null) => Promise<void>
  discardFailedOp: (opId: string) => Promise<void>
  refreshPendingOps: () => Promise<void>
  syncNow: () => Promise<void>
  cashModalOpen: boolean
  setCashModalOpen: (open: boolean) => void
  openCashModal: () => void
  pinModalOpen: boolean
  setPinModalOpen: (open: boolean) => void
  activeOperator: { id: string; name: string; role: string; maxDiscountBps?: number } | null
  isOperatorSwitched: boolean
  setActiveOperatorFromPin: (op: VerifyPinOperator | null) => void
  clearSwitchedOperator: () => void
  activeOrderId: string | null
  setActiveOrderId: (id: string | null) => void
  cartHasItems: boolean
  setCartHasItems: (has: boolean) => void
  soundMuted: boolean
  toggleSoundMuted: () => void
  occupiedTablesCount: number
  activeKdsCount: number
}

const PdvContext = createContext<PdvContextValue | undefined>(undefined)

export function PdvProvider({ children }: { children: ReactNode }) {
  const { user, activeTenantId } = useAuth()
  const queryClient = useQueryClient()
  const tenantId = activeTenantId || user?.tenant_id || null
  const tenantName = user?.tenant_name || "Pontus PDV"

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  )
  const [isSyncing, setIsSyncing] = useState(false)
  const [pendingOpsCount, setPendingOpsCount] = useState(0)
  const [failedOps, setFailedOps] = useState<PendingOp[]>([])
  const [dlqOpen, setDlqOpen] = useState(false)
  const [selectedTerminalId, setSelectedTerminalId] = useState<string | null>(null)
  const [cachedTerminal, setCachedTerminal] = useState<PdvTerminal | null>(null)
  const [cachedShift, setCachedShift] = useState<PdvCashShift | null>(null)
  const [cachedCatalog, setCachedCatalog] = useState<PdvCatalogSnapshot | null>(null)
  const [cashModalOpen, setCashModalOpen] = useState(false)
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [switchedOperator, setSwitchedOperator] = useState<VerifyPinOperator | null>(null)
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null)
  const [cartHasItems, setCartHasItems] = useState(false)
  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false
    return window.localStorage.getItem("pontus-pdv-muted") === "1"
  })

  const activeShiftRef = useRef<PdvCashShift | null>(null)
  const isSyncingRef = useRef(false)
  const drainTimerRef = useRef<number | null>(null)
  const pendingNextRetryRef = useRef<number | null>(null)
  const [drainScheduleTick, setDrainScheduleTick] = useState(0)

  const applyPendingSnapshot = useCallback((ops: PendingOp[]) => {
    const active = ops.filter((o) => o.status !== "failed")
    const failed = ops.filter((o) => o.status === "failed")
    setPendingOpsCount(active.length)
    setFailedOps(failed)

    let earliest: number | null = null
    for (const op of active) {
      if (!op.nextRetryAt) {
        earliest = Date.now() + 2000
        break
      }
      const ts = new Date(op.nextRetryAt).getTime()
      if (Number.isFinite(ts) && (earliest === null || ts < earliest)) {
        earliest = ts
      }
    }
    pendingNextRetryRef.current = earliest
  }, [])

  const toggleSoundMuted = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev
      if (typeof window !== "undefined") {
        window.localStorage.setItem("pontus-pdv-muted", next ? "1" : "0")
      }
      return next
    })
  }, [])

  // Request persistent storage silently & hydrate offline context/catalog
  useEffect(() => {
    if (!tenantId) return
    requestPersistentStorage()

    void getTerminalContext(tenantId).then((ctx) => {
      if (ctx?.terminalId) {
        setSelectedTerminalId((prev) => prev ?? ctx.terminalId)
      }
      if (ctx?.terminal) {
        setCachedTerminal((prev) => prev ?? ctx.terminal ?? null)
      }
      if (ctx?.lastShift) {
        setCachedShift((prev) => prev ?? ctx.lastShift ?? null)
      }
    })

    void loadCatalogSnapshot(tenantId).then((stored) => {
      if (stored?.snapshot) {
        setCachedCatalog(stored.snapshot)
      }
    })

    void listPendingOps(tenantId).then((ops) => {
      applyPendingSnapshot(ops)
      setDrainScheduleTick((t) => t + 1)
    })
  }, [tenantId, applyPendingSnapshot])

  // Clear operator token when tenant changes or provider unmounts
  useEffect(() => {
    setSwitchedOperator(null)
    setPdvOperatorToken(null)
    return () => {
      setPdvOperatorToken(null)
    }
  }, [tenantId])

  const refreshPendingOps = useCallback(async () => {
    if (!tenantId) return
    const ops = await listPendingOps(tenantId)
    applyPendingSnapshot(ops)
    setDrainScheduleTick((t) => t + 1)
  }, [tenantId, applyPendingSnapshot])

  const syncNow = useCallback(async () => {
    if (!tenantId || isSyncingRef.current || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return
    }
    if (drainTimerRef.current !== null) {
      window.clearTimeout(drainTimerRef.current)
      drainTimerRef.current = null
    }
    isSyncingRef.current = true
    setIsSyncing(true)
    try {
      const res = await drainPendingOps(tenantId, {
        activeShiftId: activeShiftRef.current?.id ?? null,
        onProgress: (remaining) => setPendingOpsCount(remaining),
      })
      const ops = await listPendingOps(tenantId)
      applyPendingSnapshot(ops)
      if (res.synced > 0) {
        toast.success(
          res.synced === 1
            ? "1 operação offline sincronizada com sucesso!"
            : `${res.synced} operações offline sincronizadas!`
        )
        queryClient.invalidateQueries({ queryKey: ["pdv"] })
      }
      if (res.authRequired) {
        toast.error(
          "Sessão expirada. Faça login novamente para sincronizar as vendas offline."
        )
      } else if (res.failed > 0) {
        toast.error(
          `${res.failed} operação(ões) da fila precisam de revisão.`
        )
      }
    } finally {
      isSyncingRef.current = false
      setIsSyncing(false)
      setDrainScheduleTick((t) => t + 1)
    }
  }, [tenantId, queryClient, applyPendingSnapshot])

  const retryFailedOp = useCallback(
    async (opId: string, cashShiftId?: string | null) => {
      await retryFailedOpStore(opId, { cashShiftId: cashShiftId ?? activeShiftRef.current?.id ?? null })
      await refreshPendingOps()
      void syncNow()
    },
    [refreshPendingOps, syncNow]
  )

  const discardFailedOp = useCallback(
    async (opId: string) => {
      await discardFailedOpStore(opId)
      await refreshPendingOps()
    },
    [refreshPendingOps]
  )

  // Online / Offline listeners + auto-drain
  useEffect(() => {
    if (typeof window === "undefined") return
    const onOnline = () => {
      setIsOnline(true)
      void syncNow()
    }
    const onOffline = () => {
      setIsOnline(false)
    }
    window.addEventListener("online", onOnline)
    window.addEventListener("offline", onOffline)
    return () => {
      window.removeEventListener("online", onOnline)
      window.removeEventListener("offline", onOffline)
    }
  }, [syncNow])

  // Global shortcut: Alt+L (Operator Switch PIN) and F8 (Cash Modal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (cashModalOpen || pinModalOpen) return
      if (e.altKey && (e.key === "l" || e.key === "L")) {
        e.preventDefault()
        setPinModalOpen(true)
      } else if (e.key === "F8") {
        e.preventDefault()
        setCashModalOpen(true)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [cashModalOpen, pinModalOpen])

  // Terminals query
  const terminalsQuery = useQuery({
    queryKey: ["pdv", "terminals", tenantId],
    queryFn: () => pdvApi.listTerminals({ skipAuthRedirect: true }),
    enabled: Boolean(tenantId) && isOnline,
    staleTime: 60_000,
  })

  const terminals = useMemo(
    () => (terminalsQuery.data ?? []).filter((t) => t.isActive),
    [terminalsQuery.data]
  )

  const activeTerminal = useMemo(() => {
    if (terminals.length === 0) return cachedTerminal
    if (selectedTerminalId) {
      const match = terminals.find((t) => t.id === selectedTerminalId)
      if (match) return match
    }
    return terminals.find((t) => t.terminalType === "counter") ?? terminals[0]
  }, [terminals, selectedTerminalId, cachedTerminal])

  const setActiveTerminal = useCallback(
    (terminal: PdvTerminal) => {
      setSelectedTerminalId(terminal.id)
      setCachedTerminal(terminal)
      if (tenantId) {
        void saveTerminalContext(tenantId, {
          terminalId: terminal.id,
          terminalCode: terminal.code,
          terminalName: terminal.name,
          terminal,
          lastShiftId: activeShiftRef.current?.id ?? null,
          lastShift: activeShiftRef.current ?? null,
        })
      }
    },
    [tenantId]
  )

  // Save resolved terminal into IndexedDB
  useEffect(() => {
    if (tenantId && activeTerminal && isOnline && terminals.length > 0) {
      setCachedTerminal(activeTerminal)
      void saveTerminalContext(tenantId, {
        terminalId: activeTerminal.id,
        terminalCode: activeTerminal.code,
        terminalName: activeTerminal.name,
        terminal: activeTerminal,
        lastShiftId: activeShiftRef.current?.id ?? null,
        lastShift: activeShiftRef.current ?? null,
      })
    }
  }, [tenantId, activeTerminal, isOnline, terminals.length])

  // Active cash shift query
  const shiftQuery = useQuery({
    queryKey: ["pdv", "shift", tenantId, activeTerminal?.id],
    queryFn: () => pdvApi.getCurrentCashShift(activeTerminal!.id, { skipAuthRedirect: true }),
    enabled: Boolean(tenantId && activeTerminal?.id) && isOnline,
    staleTime: 15_000,
  })

  const activeShift = isOnline
    ? (shiftQuery.data ?? (shiftQuery.isFetched ? null : cachedShift))
    : cachedShift

  useEffect(() => {
    activeShiftRef.current = activeShift
  }, [activeShift])

  // Persist fetched shift snapshot into IndexedDB for offline reloads
  useEffect(() => {
    if (!tenantId || !activeTerminal || !isOnline || !shiftQuery.isFetched) return
    const latestShift = shiftQuery.data ?? null
    setCachedShift(latestShift)
    void saveTerminalContext(tenantId, {
      terminalId: activeTerminal.id,
      terminalCode: activeTerminal.code,
      terminalName: activeTerminal.name,
      terminal: activeTerminal,
      lastShiftId: latestShift?.id ?? null,
      lastShift: latestShift,
      lastSyncedAt: new Date().toISOString(),
    })
  }, [tenantId, activeTerminal, isOnline, shiftQuery.isFetched, shiftQuery.data])

  const setActiveShift = useCallback(
    (shift: PdvCashShift | null) => {
      queryClient.setQueryData(
        ["pdv", "shift", tenantId, activeTerminal?.id],
        shift
      )
      setCachedShift(shift)
      activeShiftRef.current = shift
      if (tenantId && activeTerminal) {
        void saveTerminalContext(tenantId, {
          terminalId: activeTerminal.id,
          terminalCode: activeTerminal.code,
          terminalName: activeTerminal.name,
          terminal: activeTerminal,
          lastShiftId: shift?.id ?? null,
          lastShift: shift,
          lastSyncedAt: new Date().toISOString(),
        })
      }
    },
    [queryClient, tenantId, activeTerminal]
  )

  const refreshShift = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: ["pdv", "shift", tenantId, activeTerminal?.id],
    })
  }, [queryClient, tenantId, activeTerminal?.id])

  // Catalog query with IndexedDB snapshot persistence
  const catalogQuery = useQuery({
    queryKey: ["pdv", "catalog", tenantId],
    queryFn: async () => {
      const snap = await pdvApi.getCatalog({ skipAuthRedirect: true })
      if (tenantId) {
        void saveCatalogSnapshot(tenantId, snap)
      }
      setCachedCatalog(snap)
      return snap
    },
    enabled: Boolean(tenantId) && isOnline,
    staleTime: 60_000,
  })

  const catalog = catalogQuery.data ?? cachedCatalog ?? EMPTY_CATALOG

  const refreshCatalog = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["pdv", "catalog", tenantId] })
  }, [queryClient, tenantId])

  // Badge counts for TopBar (lightweight queries)
  const tablesBadgeQuery = useQuery({
    queryKey: ["pdv", "tables", tenantId],
    queryFn: () => listTablesLive(),
    enabled: Boolean(tenantId) && isOnline,
    staleTime: 15_000,
    refetchInterval: isOnline ? 30_000 : false,
  })

  const kdsBadgeQuery = useQuery({
    queryKey: ["pdv", "kds", tenantId, "badge"],
    queryFn: () => listKdsTicketsLive({ status: "queued,in_progress,ready" }),
    enabled: Boolean(tenantId) && isOnline,
    staleTime: 15_000,
    refetchInterval: isOnline ? 20_000 : false,
  })

  const occupiedTablesCount = useMemo(
    () =>
      (tablesBadgeQuery.data ?? []).filter(
        (t) => t.status === "occupied" || t.status === "bill_requested"
      ).length,
    [tablesBadgeQuery.data]
  )

  const activeKdsCount = useMemo(
    () =>
      (kdsBadgeQuery.data ?? []).filter(
        (t) => t.status === "queued" || t.status === "in_progress"
      ).length,
    [kdsBadgeQuery.data]
  )

  // Realtime Broadcast subscription
  usePdvRealtime({
    tenantId,
    terminalId: activeTerminal?.id,
    enabled: Boolean(tenantId) && isOnline,
    onSync: (source) => {
      if (source === "reconnect") {
        void syncNow()
      }
    },
  })

  // Auto-drain pending queue using earliest nextRetryAt (prevents 0ms infinite loops)
  useEffect(() => {
    if (drainTimerRef.current !== null) {
      window.clearTimeout(drainTimerRef.current)
      drainTimerRef.current = null
    }
    if (!isOnline || pendingOpsCount === 0 || isSyncingRef.current) {
      return
    }
    const targetTs = pendingNextRetryRef.current
    const delayMs =
      targetTs !== null ? Math.max(2000, targetTs - Date.now()) : 2000
    drainTimerRef.current = window.setTimeout(() => {
      drainTimerRef.current = null
      if (!isSyncingRef.current) {
        void syncNow()
      }
    }, delayMs)
    return () => {
      if (drainTimerRef.current !== null) {
        window.clearTimeout(drainTimerRef.current)
        drainTimerRef.current = null
      }
    }
  }, [isOnline, pendingOpsCount, drainScheduleTick, syncNow])

  const openCashModal = useCallback(() => setCashModalOpen(true), [])

  const setActiveOperatorFromPin = useCallback((op: VerifyPinOperator | null) => {
    if (!op) {
      setPdvOperatorToken(null)
      setSwitchedOperator(null)
      return
    }
    setSwitchedOperator(op)
  }, [])

  const clearSwitchedOperator = useCallback(() => {
    setPdvOperatorToken(null)
    setSwitchedOperator(null)
  }, [])

  const activeOperator = useMemo(() => {
    if (switchedOperator) return switchedOperator
    if (!user) return null
    return {
      id: user.id,
      name: user.nome,
      role: user.role,
      maxDiscountBps: user.max_discount_bps,
    }
  }, [switchedOperator, user])

  const value = useMemo<PdvContextValue>(
    () => ({
      tenantId,
      tenantName,
      terminals,
      activeTerminal,
      setActiveTerminal,
      activeShift,
      setActiveShift,
      isShiftLoading: shiftQuery.isLoading || terminalsQuery.isLoading,
      refreshShift,
      catalog,
      isCatalogLoading: catalogQuery.isLoading && !cachedCatalog,
      refreshCatalog,
      isOnline,
      isOfflineBanner: !isOnline,
      isSyncing,
      pendingOpsCount,
      failedOps,
      failedOpsCount: failedOps.length,
      dlqOpen,
      setDlqOpen,
      retryFailedOp,
      discardFailedOp,
      refreshPendingOps,
      syncNow,
      cashModalOpen,
      setCashModalOpen,
      openCashModal,
      pinModalOpen,
      setPinModalOpen,
      activeOperator,
      isOperatorSwitched: Boolean(switchedOperator),
      setActiveOperatorFromPin,
      clearSwitchedOperator,
      activeOrderId,
      setActiveOrderId,
      cartHasItems,
      setCartHasItems,
      soundMuted,
      toggleSoundMuted,
      occupiedTablesCount,
      activeKdsCount,
    }),
    [
      tenantId,
      tenantName,
      terminals,
      activeTerminal,
      setActiveTerminal,
      activeShift,
      setActiveShift,
      shiftQuery.isLoading,
      terminalsQuery.isLoading,
      refreshShift,
      catalog,
      catalogQuery.isLoading,
      cachedCatalog,
      refreshCatalog,
      isOnline,
      isSyncing,
      pendingOpsCount,
      failedOps,
      dlqOpen,
      retryFailedOp,
      discardFailedOp,
      refreshPendingOps,
      syncNow,
      cashModalOpen,
      openCashModal,
      pinModalOpen,
      activeOperator,
      switchedOperator,
      setActiveOperatorFromPin,
      clearSwitchedOperator,
      activeOrderId,
      cartHasItems,
      soundMuted,
      toggleSoundMuted,
      occupiedTablesCount,
      activeKdsCount,
    ]
  )

  return <PdvContext.Provider value={value}>{children}</PdvContext.Provider>
}

export function usePdv() {
  const ctx = useContext(PdvContext)
  if (!ctx) {
    throw new Error("usePdv deve ser utilizado dentro de um PdvProvider.")
  }
  return ctx
}
