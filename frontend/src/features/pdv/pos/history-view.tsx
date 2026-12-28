"use client"

import { useEffect, useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { pdvApi, formatCentsBRL } from "../pdv.api"
import type { PdvOrder } from "../pdv.types"
import { printCustomerReceipt } from "../lib/print-transport"
import { usePdv } from "./pdv-context"
import { NumericPinPad } from "./operator-pin-modal"
import {
  cancelOrderExact,
  CHANNEL_LABEL,
  formatQty,
  listOrdersExact,
  ORDER_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
} from "./pdv-order-actions"

interface OrderLoyaltySummary {
  customerId?: number | null
  customerDocument?: string | null
  customerName?: string | null
  eligibleLoyaltyCents?: number
  pointsTxId?: number | null
  pointsEarned?: number
  pointsStatus?: string | null
  cashbackLotId?: string | null
  cashbackEarnedCents?: number
  cashbackLotStatus?: string | null
  cashbackRedemptionId?: string | null
  cashbackRedeemedCents?: number
  cashbackRedemptionStatus?: string | null
}

interface CancelOrderResponseLike {
  order?: PdvOrder
  refunds?: Array<{ status?: string; method?: string; amountCents?: number }>
  loyaltyReversal?: {
    cashbackUnrecoveredCents?: number
    cashbackClawbackCents?: number
    cashbackRestoredCents?: number
    pointsClawback?: number
  }
}

export function HistoryView() {
  const queryClient = useQueryClient()
  const { tenantId, tenantName, activeShift, refreshShift, refreshCatalog, isOnline } = usePdv()

  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search])

  // Cancel / Refund 4-way modal
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState("")
  const [supervisorPin, setSupervisorPin] = useState("")
  const [canceling, setCanceling] = useState(false)

  const ordersQuery = useQuery({
    queryKey: ["pdv", "orders", "history", tenantId, statusFilter, debouncedSearch],
    queryFn: () =>
      listOrdersExact({
        status: statusFilter === "all" ? undefined : statusFilter,
        q: debouncedSearch || undefined,
        limit: 80,
      }),
    enabled: Boolean(tenantId) && isOnline,
  })

  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data])

  const detailQuery = useQuery({
    queryKey: ["pdv", "order", selectedOrderId],
    queryFn: () => pdvApi.getOrder(selectedOrderId!, { skipAuthRedirect: true }),
    enabled: Boolean(selectedOrderId) && isOnline,
  })

  const selectedOrder: PdvOrder | null = detailQuery.data ?? null

  const handleReprint = async () => {
    if (!selectedOrder) return
    try {
      await printCustomerReceipt(selectedOrder, tenantName)
      toast.success("Reimpressão enviada!")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao imprimir.")
    }
  }

  const handleConfirmCancel = async () => {
    if (!selectedOrder) return
    if (cancelReason.trim().length < 5) {
      toast.error("Informe um motivo com pelo menos 5 caracteres.")
      return
    }
    if (!/^\d{4,6}$/.test(supervisorPin)) {
      toast.error("Informe o PIN de gerente (4 a 6 dígitos).")
      return
    }

    setCanceling(true)
    try {
      const result = (await cancelOrderExact(selectedOrder.id, {
        reason: cancelReason.trim(),
        supervisorPin,
        refundCashShiftId: activeShift?.id ?? null,
      })) as unknown as CancelOrderResponseLike

      const manualRefunds = (result?.refunds ?? []).filter(
        (r) => r.status === "manual_required"
      )
      const unrecoveredCents =
        result?.loyaltyReversal?.cashbackUnrecoveredCents ?? 0

      if (manualRefunds.length > 0) {
        toast.warning(
          `Venda cancelada! Atenção: ${manualRefunds.length} estorno(s) exigem devolução manual (sem turno de caixa aberto para saída automática).`
        )
      } else {
        toast.success("Venda estornada com impacto registrado nas 4 vias!")
      }

      if (unrecoveredCents > 0) {
        toast.warning(
          `Cashback já utilizado pelo cliente: ${formatCentsBRL(unrecoveredCents)} não pôde ser recuperado automaticamente.`
        )
      }

      if (result?.order) {
        queryClient.setQueryData(["pdv", "order", selectedOrder.id], result.order)
        queryClient.setQueriesData<PdvOrder[]>(
          { queryKey: ["pdv", "orders", "history"] },
          (prev) =>
            Array.isArray(prev)
              ? prev.map((ord) => (ord.id === result.order!.id ? result.order! : ord))
              : prev
        )
      }
      setCancelOpen(false)
      setCancelReason("")
      setSupervisorPin("")
      await Promise.all([
        refreshShift(),
        refreshCatalog(),
        queryClient.invalidateQueries({ queryKey: ["pdv", "orders"] }),
        queryClient.invalidateQueries({ queryKey: ["pdv", "order", selectedOrder.id] }),
      ])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cancelar/estornar venda.")
      setSupervisorPin("")
    } finally {
      setCanceling(false)
    }
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden md:flex-row">
      {/* LEFT: Order list */}
      <section className="flex min-h-0 flex-1 flex-col border-b bg-background md:w-[440px] md:flex-none md:border-r md:border-b-0">
        <div className="shrink-0 space-y-2 border-b bg-card p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nº pedido, CPF ou cliente..."
              className="h-11 pl-9"
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto">
            {(
              [
                { id: "all", label: "Todos" },
                { id: "paid", label: "Pagos" },
                { id: "open", label: "Abertos" },
                { id: "canceled", label: "Cancelados" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`h-9 shrink-0 rounded-full border px-3 text-xs font-bold ${
                  statusFilter === s.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card text-foreground hover:bg-muted"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {ordersQuery.isLoading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Carregando histórico...
            </div>
          ) : ordersQuery.isError ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <p className="text-sm font-semibold text-destructive">
                Erro ao carregar histórico de pedidos.
              </p>
              <Button size="sm" variant="outline" onClick={() => void ordersQuery.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : orders.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Nenhum pedido encontrado.
            </p>
          ) : (
            <div className="space-y-2">
              {orders.map((ord) => {
                const selected = ord.id === selectedOrderId
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-card p-3 text-left transition-all ${
                      selected
                        ? "border-primary ring-2 ring-primary/30"
                        : "hover:border-primary/40"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-heading text-base font-bold tabular-nums">
                          #{ord.orderNumber}
                        </span>
                        <Badge
                          variant={
                            ord.status === "paid"
                              ? "default"
                              : ord.status === "canceled" || ord.status === "refunded"
                                ? "destructive"
                                : "secondary"
                          }
                          className="text-[10px]"
                        >
                          {ORDER_STATUS_LABEL[ord.status] ?? ord.status}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {CHANNEL_LABEL[ord.channel] ?? ord.channel}
                        {ord.customerNameSnapshot
                          ? ` • ${ord.customerNameSnapshot}`
                          : ord.customerDocumentSnapshot
                            ? ` • ${ord.customerDocumentSnapshot}`
                            : ""}
                      </p>
                      <p className="text-[11px] tabular-nums text-muted-foreground">
                        {new Date(ord.openedAt).toLocaleString("pt-BR")}
                      </p>
                    </div>
                    <span className="shrink-0 font-heading text-base font-bold tabular-nums text-foreground">
                      {formatCentsBRL(ord.totalCents)}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT: Detail Pane */}
      <main className="min-h-0 flex-1 overflow-y-auto bg-background p-4 sm:p-6">
        {!selectedOrderId ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground">
            <p className="font-heading text-lg font-bold text-foreground">
              Selecione um pedido
            </p>
            <p className="mt-1 text-sm">
              Veja itens, pagamentos, impacto Pontus, reimprima ou faça estorno rastreável.
            </p>
          </div>
        ) : detailQuery.isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="font-heading text-lg font-bold text-destructive">
              Erro ao carregar detalhes do pedido
            </p>
            <Button variant="outline" onClick={() => void detailQuery.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : detailQuery.isLoading || !selectedOrder ? (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Carregando detalhes...
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-card p-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-heading text-2xl font-bold tabular-nums">
                    Pedido #{selectedOrder.orderNumber}
                  </h2>
                  <Badge
                    variant={
                      selectedOrder.status === "paid"
                        ? "default"
                        : selectedOrder.status === "canceled"
                          ? "destructive"
                          : "secondary"
                    }
                  >
                    {ORDER_STATUS_LABEL[selectedOrder.status] ?? selectedOrder.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {CHANNEL_LABEL[selectedOrder.channel] ?? selectedOrder.channel} •{" "}
                  {new Date(selectedOrder.openedAt).toLocaleString("pt-BR")}
                </p>
                {(selectedOrder.customerNameSnapshot ||
                  selectedOrder.customerDocumentSnapshot) && (
                  <p className="mt-1 text-xs font-semibold text-foreground">
                    Cliente: {selectedOrder.customerNameSnapshot || "—"}{" "}
                    {selectedOrder.customerDocumentSnapshot
                      ? `(${selectedOrder.customerDocumentSnapshot})`
                      : ""}
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleReprint()}
                  className="h-11 font-semibold"
                >
                  <Printer className="mr-1.5 h-4 w-4" />
                  Reimprimir 80mm
                </Button>
                {selectedOrder.status !== "canceled" &&
                  selectedOrder.status !== "refunded" && (
                    <Button
                      type="button"
                      variant="destructive"
                      onClick={() => setCancelOpen(true)}
                      className="h-11 font-bold"
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" />
                      Estornar (PIN)
                    </Button>
                  )}
              </div>
            </div>

            {selectedOrder.cancelReason && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                <strong>Motivo do cancelamento:</strong> {selectedOrder.cancelReason}
              </div>
            )}

            {/* Items */}
            <div className="rounded-2xl border bg-card p-4">
              <h3 className="mb-3 font-heading text-sm font-bold uppercase tracking-wide text-muted-foreground">
                Itens do Pedido
              </h3>
              <div className="space-y-2">
                {(selectedOrder.items ?? []).map((it) => (
                  <div
                    key={it.id}
                    className={`flex items-start justify-between gap-2 rounded-xl border bg-background p-3 text-sm ${
                      it.canceledAt ? "opacity-50 line-through" : ""
                    }`}
                  >
                    <div>
                      <p className="font-semibold">
                        <span className="tabular-nums">{formatQty(it.quantityMillis)}x</span>{" "}
                        {it.productNameSnapshot}
                      </p>
                      {(it.modifiers ?? []).length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {(it.modifiers ?? []).map((m) => m.nameSnapshot).join(", ")}
                        </p>
                      )}
                      {it.notes && (
                        <p className="text-xs font-semibold uppercase text-[#C25614] dark:text-accent">
                          » {it.notes}
                        </p>
                      )}
                    </div>
                    <span className="font-bold tabular-nums">
                      {formatCentsBRL(it.lineTotalCents)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Payments & Loyalty Impact */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border bg-card p-4">
                <h3 className="mb-3 font-heading text-sm font-bold uppercase tracking-wide text-muted-foreground">
                  Pagamentos
                </h3>
                <div className="space-y-2 text-sm">
                  {(selectedOrder.payments ?? []).map((p) => (
                    <div key={p.id} className="flex justify-between">
                      <span>{PAYMENT_METHOD_LABEL[p.method] ?? p.method}</span>
                      <span className="font-bold tabular-nums">
                        {formatCentsBRL(p.amountCents)}
                      </span>
                    </div>
                  ))}
                  {selectedOrder.discountCents > 0 && (
                    <div className="flex justify-between text-destructive">
                      <span>Desconto</span>
                      <span className="font-semibold tabular-nums">
                        -{formatCentsBRL(selectedOrder.discountCents)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t pt-2 font-heading text-base font-bold">
                    <span>TOTAL</span>
                    <span className="tabular-nums text-primary">
                      {formatCentsBRL(selectedOrder.totalCents)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-accent/25 bg-accent/5 p-4">
                <h3 className="mb-3 flex items-center gap-1.5 font-heading text-sm font-bold uppercase tracking-wide text-[#C25614] dark:text-accent">
                  <Sparkles className="h-4 w-4" />
                  Impacto Pontus
                </h3>
                {(() => {
                  const loyalty = (
                    selectedOrder as PdvOrder & { loyalty?: OrderLoyaltySummary }
                  ).loyalty
                  const cbEarned = loyalty?.cashbackEarnedCents ?? 0
                  const cbRedeemed = loyalty?.cashbackRedeemedCents ?? 0
                  const ptsEarned = loyalty?.pointsEarned ?? 0
                  return (
                    <div className="space-y-1.5 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Base elegível</span>
                        <span className="font-semibold tabular-nums">
                          {formatCentsBRL(
                            loyalty?.eligibleLoyaltyCents ??
                              selectedOrder.eligibleLoyaltyCents
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Cashback gerado</span>
                        <span className="font-semibold tabular-nums">
                          {cbEarned > 0
                            ? formatCentsBRL(cbEarned)
                            : selectedOrder.cashbackLotId
                              ? "Registrado"
                              : "Não"}
                          {loyalty?.cashbackLotStatus === "reversed"
                            ? " (estornado)"
                            : ""}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Cashback abatido</span>
                        <span className="font-semibold tabular-nums">
                          {cbRedeemed > 0
                            ? formatCentsBRL(cbRedeemed)
                            : selectedOrder.cashbackRedemptionId
                              ? "Registrado"
                              : "Não"}
                          {loyalty?.cashbackRedemptionStatus === "reversed"
                            ? " (devolvido)"
                            : ""}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Pontos</span>
                        <span className="font-semibold tabular-nums">
                          {ptsEarned > 0
                            ? `${ptsEarned.toLocaleString("pt-BR")} pts`
                            : selectedOrder.loyaltyPointsTxId
                              ? "Creditados"
                              : "Não"}
                          {loyalty?.pointsStatus === "reversed"
                            ? " (estornados)"
                            : ""}
                        </span>
                      </div>
                    </div>
                  )
                })()}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Cancel / Refund 4-Way Modal */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading text-destructive">
              <ShieldAlert className="h-5 w-5" />
              Cancelar / Estornar Pedido #{selectedOrder?.orderNumber}
            </DialogTitle>
            <DialogDescription>
              Ação auditada que exige motivo obrigatório e PIN de Gerente/Admin.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Preview do Impacto (4 Vias)
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <strong>Caixa:</strong> lançamento automático de saída para valores recebidos em
                dinheiro.
              </li>
              <li>
                <strong>POS / Cartão / Pix:</strong> realize o estorno também na maquininha/banco
                correspondente.
              </li>
              <li>
                <strong>Cashback Pontus:</strong> clawback do lote gerado e devolução do cashback
                usado com extensão <strong>+7 dias</strong>.
              </li>
              <li>
                <strong>Pontos:</strong> estorno automático da transação de pontos vinculada.
              </li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cancel-reason">Motivo (mínimo 5 caracteres)</Label>
            <Textarea
              id="cancel-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Ex.: desistência do cliente, item lançado errado..."
              rows={2}
            />
          </div>

          <div className="space-y-1.5">
            <Label>PIN de Gerente (4–6 dígitos)</Label>
            <NumericPinPad
              value={supervisorPin}
              onChange={setSupervisorPin}
              disabled={canceling}
            />
          </div>

          <Button
            type="button"
            variant="destructive"
            disabled={
              canceling ||
              cancelReason.trim().length < 5 ||
              supervisorPin.length < 4
            }
            onClick={() => void handleConfirmCancel()}
            className="h-12 w-full font-bold"
          >
            {canceling ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Estornando...
              </>
            ) : (
              "Confirmar Cancelamento / Estorno"
            )}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  )
}
