"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRightLeft,
  Clock,
  Combine,
  Loader2,
  Percent,
  Plus,
  Receipt,
  Search,
  Send,
  Split,
  Users,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { pdvApi, formatCentsBRL } from "../pdv.api"
import type { PdvOrder } from "../pdv.types"
import { printPreBill } from "../lib/print-transport"
import { usePdv } from "./pdv-context"
import {
  formatQty,
  listTablesLive,
  setOrderServiceFeeExact,
  type PdvDiningTableLive,
} from "./pdv-order-actions"

const IDLE_THRESHOLD_MIN = 35

type StatusFilter = "all" | "free" | "occupied" | "idle" | "bill_requested"

export function TablesView() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { tenantId, tenantName, activeTerminal, activeShift, isOnline } = usePdv()

  const [areaFilter, setAreaFilter] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [search, setSearch] = useState("")
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [detailOrder, setDetailOrder] = useState<PdvOrder | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  // Action modals
  const [openModalTable, setOpenModalTable] = useState<PdvDiningTableLive | null>(null)
  const [openGuests, setOpenGuests] = useState("2")
  const [openLabel, setOpenLabel] = useState("")
  const [comandaModalOpen, setComandaModalOpen] = useState(false)
  const [comandaCode, setComandaCode] = useState("")
  const [comandaLabel, setComandaLabel] = useState("")
  const [transferModalOpen, setTransferModalOpen] = useState(false)
  const [mergeModalOpen, setMergeModalOpen] = useState(false)
  const [splitModalOpen, setSplitModalOpen] = useState(false)
  const [splitPeople, setSplitPeople] = useState("2")
  const [busy, setBusy] = useState(false)

  const areasQuery = useQuery({
    queryKey: ["pdv", "areas", tenantId],
    queryFn: () => pdvApi.listAreas({ skipAuthRedirect: true }),
    enabled: Boolean(tenantId) && isOnline,
    staleTime: 60_000,
  })

  const tablesQuery = useQuery({
    queryKey: ["pdv", "tables", tenantId],
    queryFn: () => listTablesLive(),
    enabled: Boolean(tenantId) && isOnline,
    refetchInterval: isOnline ? 20_000 : false,
  })

  const tables = useMemo(() => tablesQuery.data ?? [], [tablesQuery.data])
  const areas = useMemo(
    () => (areasQuery.data ?? []).filter((a) => a.isActive),
    [areasQuery.data]
  )

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId]
  )

  const fetchDetailOrder = useCallback(async (orderId: string | null) => {
    if (!orderId) {
      setDetailOrder(null)
      return
    }
    setLoadingDetail(true)
    try {
      const ord = await pdvApi.getOrder(orderId, { skipAuthRedirect: true })
      setDetailOrder(ord)
    } catch {
      setDetailOrder(null)
    } finally {
      setLoadingDetail(false)
    }
  }, [])

  useEffect(() => {
    void fetchDetailOrder(selectedTable?.currentOrderId ?? null)
  }, [selectedTable?.currentOrderId, fetchDetailOrder])

  const getVisualState = (t: PdvDiningTableLive) => {
    const idleMin = t.idleMinutes ?? 0
    if (t.status === "blocked") return "blocked"
    if (t.status === "reserved") return "reserved"
    if (t.status === "bill_requested") return "bill_requested"
    if (t.status === "occupied" && idleMin >= IDLE_THRESHOLD_MIN) return "idle"
    if (t.status === "occupied") return "occupied"
    return "free"
  }

  const filteredTables = useMemo(() => {
    const q = search.trim().toLowerCase()
    return tables.filter((t) => {
      if (areaFilter !== "all" && t.areaId !== areaFilter) return false
      const vs = getVisualState(t)
      if (statusFilter !== "all" && vs !== statusFilter) return false
      if (!q) return true
      return (
        t.code.toLowerCase().includes(q) ||
        (t.label && t.label.toLowerCase().includes(q)) ||
        (t.openOrderSummary?.customerLabel &&
          t.openOrderSummary.customerLabel.toLowerCase().includes(q))
      )
    })
  }, [tables, areaFilter, statusFilter, search])

  const refreshTables = async () => {
    await queryClient.invalidateQueries({ queryKey: ["pdv", "tables", tenantId] })
  }

  const handleOpenTable = async () => {
    if (!openModalTable) return
    setBusy(true)
    try {
      const { order } = await pdvApi.openTable(
        openModalTable.id,
        {
          guestCount: Math.max(1, Number(openGuests) || 1),
          customerLabel: openLabel.trim() || null,
          terminalId: activeTerminal?.id ?? null,
        },
        { skipAuthRedirect: true }
      )
      await refreshTables()
      setOpenModalTable(null)
      setOpenLabel("")
      toast.success(`Mesa ${openModalTable.code} aberta!`)
      router.push(`/pdv?orderId=${order.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao abrir mesa.")
    } finally {
      setBusy(false)
    }
  }

  const handleCreateComanda = async () => {
    setBusy(true)
    try {
      const ord = await pdvApi.createOrder(
        {
          channel: "comanda",
          comandaCode: comandaCode.trim() || undefined,
          customerLabel: comandaLabel.trim() || undefined,
          terminalId: activeTerminal?.id ?? null,
          cashShiftId: activeShift?.id ?? null,
        },
        { skipAuthRedirect: true }
      )
      setComandaModalOpen(false)
      setComandaCode("")
      setComandaLabel("")
      toast.success(`Comanda #${ord.orderNumber} aberta!`)
      router.push(`/pdv?orderId=${ord.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao abrir comanda.")
    } finally {
      setBusy(false)
    }
  }

  const handleSendToKds = async () => {
    if (!detailOrder) return
    setBusy(true)
    try {
      const res = await pdvApi.fireOrder(detailOrder.id, { skipAuthRedirect: true })
      setDetailOrder(res.order)
      if (res.firedCount === 0) {
        toast.info("Nenhum item pendente para enviar à cozinha.")
      } else {
        toast.success("Itens enviados para a cozinha (KDS)!")
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar para cozinha.")
    } finally {
      setBusy(false)
    }
  }

  const handlePreBill = async () => {
    if (!selectedTable || !detailOrder) return
    setBusy(true)
    try {
      const res = await pdvApi.requestTablePreBill(selectedTable.id, {
        skipAuthRedirect: true,
      })
      const orderWithItems: PdvOrder = { ...res.order, items: res.items }
      await refreshTables()
      setDetailOrder(orderWithItems)
      await printPreBill(selectedTable, orderWithItems, tenantName).catch(() => {})
      toast.success("Pré-conta gerada e marcada como Conta Pedida!")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar pré-conta.")
    } finally {
      setBusy(false)
    }
  }

  const handleToggleServiceFee = async () => {
    if (!detailOrder) return
    const enabled = detailOrder.serviceFeeBps === 0
    setBusy(true)
    try {
      const updated = await setOrderServiceFeeExact(detailOrder.id, enabled, 1000)
      setDetailOrder(updated)
      await refreshTables()
      toast.success(enabled ? "Taxa de 10% ativada." : "Taxa de 10% removida.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar taxa.")
    } finally {
      setBusy(false)
    }
  }

  const handleTransfer = async (targetTableId: string) => {
    if (!selectedTable) return
    setBusy(true)
    try {
      await pdvApi.transferTable(selectedTable.id, targetTableId, {
        skipAuthRedirect: true,
      })
      await refreshTables()
      setSelectedTableId(targetTableId)
      setTransferModalOpen(false)
      toast.success("Mesa transferida com sucesso!")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao transferir mesa.")
    } finally {
      setBusy(false)
    }
  }

  const handleMerge = async (sourceTableId: string) => {
    if (!selectedTable) return
    setBusy(true)
    try {
      await pdvApi.mergeTable(selectedTable.id, sourceTableId, {
        skipAuthRedirect: true,
      })
      await refreshTables()
      if (selectedTable.currentOrderId) {
        await fetchDetailOrder(selectedTable.currentOrderId)
      }
      setMergeModalOpen(false)
      toast.success("Mesas juntadas com sucesso!")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao juntar mesas.")
    } finally {
      setBusy(false)
    }
  }

  // F6 toggles back to Balcão
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F6") {
        e.preventDefault()
        router.push("/pdv")
      } else if (e.key === "F10" && selectedTable?.currentOrderId) {
        e.preventDefault()
        router.push(`/pdv?orderId=${selectedTable.currentOrderId}&checkout=1`)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [router, selectedTable])

  const freeTables = tables.filter((t) => t.status === "free" && !t.currentOrderId)
  const occupiedOtherTables = tables.filter(
    (t) =>
      t.id !== selectedTable?.id &&
      (t.status === "occupied" || t.status === "bill_requested") &&
      Boolean(t.currentOrderId)
  )

  const splitCount = Math.max(1, Number(splitPeople) || 1)
  const splitValueCents = detailOrder
    ? Math.ceil(Math.max(0, detailOrder.totalCents - detailOrder.paidCents) / splitCount)
    : 0

  return (
    <div className="flex h-full w-full flex-col overflow-hidden md:flex-row">
      {/* LEFT: Filter bar + Table Grid */}
      <section className="flex min-h-0 flex-1 flex-col bg-background">
        {/* Sector & Status Filters */}
        <div className="shrink-0 space-y-2 border-b bg-card px-3 py-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar mesa ou comanda..."
                className="h-11 pl-9"
              />
            </div>
            <Button
              type="button"
              onClick={() => setComandaModalOpen(true)}
              className="h-11 shrink-0 gap-1.5 font-bold"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Nova Comanda</span>
            </Button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setAreaFilter("all")}
              className={`h-9 shrink-0 rounded-full border px-3 text-xs font-bold ${
                areaFilter === "all"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card text-foreground hover:bg-muted"
              }`}
            >
              Todos
            </button>
            {areas.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setAreaFilter(a.id)}
                className={`h-9 shrink-0 rounded-full border px-3 text-xs font-semibold ${
                  areaFilter === a.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card text-foreground hover:bg-muted"
                }`}
              >
                {a.name}
              </button>
            ))}

            <span className="mx-1 h-5 w-px shrink-0 bg-border" />

            {(
              [
                { id: "all", label: "Qualquer" },
                { id: "free", label: "○ Livres" },
                { id: "occupied", label: "● Ocupadas" },
                { id: "idle", label: "⏱ Ociosas" },
                { id: "bill_requested", label: "🧾 Conta" },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`h-9 shrink-0 rounded-full border px-3 text-xs font-semibold transition-colors ${
                  statusFilter === st.id
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "bg-muted/40 text-muted-foreground hover:text-foreground"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Responsive Grid: 2 columns on Mobile PWA, auto-fill on Desktop */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-20 md:pb-3">
          {tablesQuery.isLoading ? (
            <div className="flex h-40 items-center justify-center text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Carregando mesas...
            </div>
          ) : tablesQuery.isError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-heading text-lg font-bold text-destructive">
                Erro ao carregar mesas
              </p>
              <p className="text-sm text-muted-foreground">
                Verifique sua conexão e tente novamente.
              </p>
              <Button variant="outline" onClick={() => void tablesQuery.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : filteredTables.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground">
              <p className="font-heading text-lg font-bold text-foreground">
                Nenhuma mesa encontrada
              </p>
              <p className="mt-1 text-sm">
                Cadastre mesas em Admin → Mesas PDV ou abra uma Comanda Avulsa.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {filteredTables.map((t) => {
                const vs = getVisualState(t)
                const isSelected = t.id === selectedTableId
                const barClass =
                  vs === "blocked"
                    ? "bg-destructive/70"
                    : vs === "reserved"
                      ? "bg-blue-500"
                      : vs === "bill_requested"
                        ? "bg-accent"
                        : vs === "idle"
                          ? "bg-amber-500"
                          : vs === "occupied"
                            ? "bg-success"
                            : "bg-muted-foreground/30"

                const statusText =
                  vs === "blocked"
                    ? "Bloqueada"
                    : vs === "reserved"
                      ? "Reservada"
                      : vs === "bill_requested"
                        ? "🧾 Conta"
                        : vs === "idle"
                          ? `⏱ ${t.idleMinutes ?? 0}m`
                          : vs === "occupied"
                            ? "● Ocupada"
                            : "○ Livre"

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (vs === "blocked") {
                        toast.error(
                          `Mesa ${t.code} está bloqueada e não pode ser aberta no momento.`
                        )
                        return
                      }
                      if (vs === "free" || vs === "reserved") {
                        setOpenModalTable(t)
                        setOpenGuests(String(Math.min(t.capacity || 2, 4)))
                      } else {
                        setSelectedTableId(t.id)
                      }
                    }}
                    className={`flex min-h-[118px] flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-xs transition-all active:scale-[0.98] ${
                      vs === "blocked"
                        ? "cursor-not-allowed opacity-70 border-destructive/40"
                        : vs === "reserved"
                          ? "border-blue-500/40 hover:border-blue-500"
                          : isSelected
                            ? "border-primary ring-2 ring-primary/40"
                            : "hover:border-primary/50"
                    }`}
                  >
                    <div className={`h-2.5 w-full ${barClass}`} />
                    <div className="flex flex-1 flex-col justify-between p-3">
                      <div className="flex items-start justify-between gap-1">
                        <span className="font-heading text-lg font-bold text-foreground">
                          {t.code}
                        </span>
                        <span
                          className={`text-[11px] font-bold tabular-nums ${
                            vs === "blocked"
                              ? "text-destructive"
                              : vs === "reserved"
                                ? "text-blue-600 dark:text-blue-400"
                                : vs === "bill_requested"
                                  ? "text-[#C25614] dark:text-accent"
                                  : vs === "idle"
                                    ? "text-amber-700 dark:text-amber-400"
                                    : vs === "occupied"
                                      ? "text-success"
                                      : "text-muted-foreground"
                          }`}
                        >
                          {statusText}
                        </span>
                      </div>

                      {vs === "free" || vs === "reserved" || vs === "blocked" ? (
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Users className="h-3.5 w-3.5" />
                          <span className="tabular-nums">{t.capacity} lugares</span>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <p className="font-heading text-base font-bold tabular-nums text-foreground">
                            {formatCentsBRL(t.totalCents ?? 0)}
                          </p>
                          <p className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                            <Clock className="h-3 w-3" />
                            {t.itemCount ?? 0} item(ns)
                          </p>
                        </div>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT: Table Detail Drawer (Desktop fixed panel / Mobile bottom sheet when selected) */}
      {selectedTable && (
        <aside className="flex max-h-[55dvh] w-full flex-col border-t bg-card md:max-h-none md:w-[380px] md:shrink-0 md:border-t-0 md:border-l">
          <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
            <div>
              <h2 className="font-heading text-lg font-bold text-foreground">
                {selectedTable.label || `Mesa ${selectedTable.code}`}
              </h2>
              <p className="text-xs text-muted-foreground tabular-nums">
                Pedido #{selectedTable.orderNumber ?? "—"} • {selectedTable.idleMinutes ?? 0} min
              </p>
            </div>
            <Badge
              className={
                selectedTable.status === "bill_requested"
                  ? "bg-accent text-white"
                  : "bg-success text-white"
              }
            >
              {selectedTable.status === "bill_requested" ? "Conta Pedida" : "Ocupada"}
            </Badge>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {loadingDetail ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Carregando comanda...
              </div>
            ) : detailOrder ? (
              <div className="space-y-2">
                {(detailOrder.items ?? [])
                  .filter((i) => !i.canceledAt)
                  .map((it) => (
                    <div
                      key={it.id}
                      className="flex items-start justify-between gap-2 rounded-xl border bg-background px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">
                          <span className="tabular-nums">{formatQty(it.quantityMillis)}x</span>{" "}
                          {it.productNameSnapshot}
                        </p>
                        {it.notes && (
                          <p className="text-[11px] font-semibold uppercase text-[#C25614] dark:text-accent">
                            » {it.notes}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-bold tabular-nums">
                        {formatCentsBRL(it.lineTotalCents)}
                      </span>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-center text-sm text-muted-foreground">Sem itens lançados.</p>
            )}
          </div>

          {detailOrder && (
            <div className="shrink-0 space-y-2 border-t bg-card p-4">
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums">
                    {formatCentsBRL(detailOrder.subtotalCents)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => void handleToggleServiceFee()}
                    className="flex items-center gap-1 font-semibold text-primary hover:underline"
                  >
                    <Percent className="h-3 w-3" />
                    Taxa 10% ({detailOrder.serviceFeeBps > 0 ? "Ativa" : "Desligada"})
                  </button>
                  <span className="font-semibold tabular-nums">
                    {formatCentsBRL(detailOrder.serviceFeeCents)}
                  </span>
                </div>
                <div className="flex justify-between border-t pt-1.5 font-heading text-lg font-bold">
                  <span>TOTAL</span>
                  <span className="tabular-nums text-foreground">
                    {formatCentsBRL(detailOrder.totalCents)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  onClick={() => router.push(`/pdv?orderId=${detailOrder.id}`)}
                  className="h-12 font-bold"
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Lançar Itens
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleSendToKds()}
                  className="h-12 font-bold"
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  Cozinha
                </Button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handlePreBill()}
                  className="h-11 flex-col gap-0.5 px-1 text-[10px] font-bold"
                >
                  <Receipt className="h-4 w-4" />
                  Pré-conta
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSplitModalOpen(true)}
                  className="h-11 flex-col gap-0.5 px-1 text-[10px] font-bold"
                >
                  <Split className="h-4 w-4" />
                  Dividir
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTransferModalOpen(true)}
                  className="h-11 flex-col gap-0.5 px-1 text-[10px] font-bold"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Transferir
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMergeModalOpen(true)}
                  className="h-11 flex-col gap-0.5 px-1 text-[10px] font-bold"
                >
                  <Combine className="h-4 w-4" />
                  Juntar
                </Button>
              </div>

              <Button
                type="button"
                onClick={() =>
                  router.push(`/pdv?orderId=${detailOrder.id}&checkout=1`)
                }
                className="h-14 w-full bg-accent font-heading text-base font-bold text-white hover:bg-accent/90"
              >
                <span className="tabular-nums">
                  FECHAR CONTA {formatCentsBRL(Math.max(0, detailOrder.totalCents - detailOrder.paidCents))}
                </span>
              </Button>
            </div>
          )}
        </aside>
      )}

      {/* Open Table Modal */}
      <Dialog
        open={Boolean(openModalTable)}
        onOpenChange={(v) => !v && setOpenModalTable(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading">
              Abrir Mesa {openModalTable?.code}
            </DialogTitle>
            <DialogDescription>
              Informe o número de pessoas para iniciar o atendimento.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Pessoas na mesa</Label>
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                value={openGuests}
                onChange={(e) => setOpenGuests(e.target.value)}
                className="h-12 text-lg font-bold tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label>Identificação (opcional)</Label>
              <Input
                value={openLabel}
                onChange={(e) => setOpenLabel(e.target.value)}
                placeholder="Ex.: Aniversário João"
                className="h-12"
              />
            </div>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void handleOpenTable()}
              className="h-12 w-full font-bold"
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Abrir & Lançar Itens
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* New Comanda Modal */}
      <Dialog open={comandaModalOpen} onOpenChange={setComandaModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading">Nova Comanda Avulsa</DialogTitle>
            <DialogDescription>
              Crie uma comanda rápida sem vínculo com mesa fixa.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Número / Código (opcional)</Label>
              <Input
                value={comandaCode}
                onChange={(e) => setComandaCode(e.target.value)}
                placeholder="Ex.: C-42"
                className="h-12"
              />
            </div>
            <div className="space-y-1">
              <Label>Cliente (opcional)</Label>
              <Input
                value={comandaLabel}
                onChange={(e) => setComandaLabel(e.target.value)}
                placeholder="Ex.: Maria"
                className="h-12"
              />
            </div>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateComanda()}
              className="h-12 w-full font-bold"
            >
              Abrir Comanda
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Transfer Modal */}
      <Dialog open={transferModalOpen} onOpenChange={setTransferModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading">
              Transferir Mesa {selectedTable?.code}
            </DialogTitle>
            <DialogDescription>Selecione a mesa livre de destino.</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto">
            {freeTables.map((t) => (
              <Button
                key={t.id}
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleTransfer(t.id)}
                className="h-12 font-bold"
              >
                {t.code}
              </Button>
            ))}
            {freeTables.length === 0 && (
              <p className="col-span-3 py-4 text-center text-sm text-muted-foreground">
                Nenhuma mesa livre disponível.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Merge Modal */}
      <Dialog open={mergeModalOpen} onOpenChange={setMergeModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading">
              Juntar em {selectedTable?.code}
            </DialogTitle>
            <DialogDescription>
              Os itens da mesa selecionada serão somados à mesa atual.
            </DialogDescription>
          </DialogHeader>
          <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto">
            {occupiedOtherTables.map((t) => (
              <Button
                key={t.id}
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleMerge(t.id)}
                className="h-14 flex-col gap-0.5"
              >
                <span className="font-bold">{t.code}</span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {formatCentsBRL(t.totalCents ?? 0)}
                </span>
              </Button>
            ))}
            {occupiedOtherTables.length === 0 && (
              <p className="col-span-2 py-4 text-center text-sm text-muted-foreground">
                Nenhuma outra mesa ocupada.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Equal Split Calculator Modal */}
      <Dialog open={splitModalOpen} onOpenChange={setSplitModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-heading">Dividir Conta</DialogTitle>
            <DialogDescription>
              Calculadora rápida para divisão igualitária.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>Quantidade de pessoas</Label>
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                value={splitPeople}
                onChange={(e) => setSplitPeople(e.target.value)}
                className="h-12 text-lg font-bold tabular-nums"
              />
            </div>
            <div className="rounded-xl border bg-primary/5 p-4 text-center">
              <p className="text-xs font-medium text-muted-foreground">
                Valor por pessoa ({splitCount}x)
              </p>
              <p className="font-heading text-3xl font-bold tabular-nums text-primary">
                {formatCentsBRL(splitValueCents)}
              </p>
            </div>
            {detailOrder && (
              <Button
                type="button"
                onClick={() => {
                  setSplitModalOpen(false)
                  router.push(`/pdv?orderId=${detailOrder.id}&checkout=1`)
                }}
                className="h-12 w-full bg-accent font-bold text-white hover:bg-accent/90"
              >
                Ir para Pagamento Parcial / Total
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
