"use client"

import { useState, useEffect, useMemo } from "react"
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  CheckCircle2,
  EyeOff,
  Loader2,
  Lock,
  Printer,
  Wallet,
} from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { useAuth } from "@/lib/auth/auth-context"
import { pdvApi, formatCentsBRL, parseReaisToCents } from "../pdv.api"
import type { PdvCashShiftSummary } from "../pdv.types"
import { enqueuePendingOp } from "../lib/offline-store"
import { printShiftClosing } from "../lib/print-transport"
import { PAYMENT_METHOD_LABEL, safeUuid } from "./pdv-order-actions"
import { usePdv } from "./pdv-context"

const BILL_DENOMINATIONS = [
  { label: "R$ 200", cents: 20000 },
  { label: "R$ 100", cents: 10000 },
  { label: "R$ 50", cents: 5000 },
  { label: "R$ 20", cents: 2000 },
  { label: "R$ 10", cents: 1000 },
  { label: "R$ 5", cents: 500 },
  { label: "R$ 2", cents: 200 },
  { label: "R$ 1", cents: 100 },
  { label: "R$ 0,50", cents: 50 },
  { label: "R$ 0,25", cents: 25 },
  { label: "R$ 0,10", cents: 10 },
  { label: "R$ 0,05", cents: 5 },
] as const

const MOVEMENT_CHIPS: Record<"supply_in" | "bleed_out" | "expense_out", string[]> = {
  supply_in: ["Troco inicial extra", "Reposição de cédulas", "Moedas"],
  bleed_out: ["Sangria para cofre", "Excesso de gaveta", "Depósito parcial"],
  expense_out: ["Compra de gelo", "Insumo urgente", "Motoboy avulso"],
}

function CashDenominationCalculator({
  onApply,
}: {
  onApply: (totalCents: number) => void
}) {
  const [counts, setCounts] = useState<Record<number, number>>({})
  const totalCents = useMemo(
    () =>
      BILL_DENOMINATIONS.reduce(
        (sum, d) => sum + (counts[d.cents] ?? 0) * d.cents,
        0
      ),
    [counts]
  )

  return (
    <div className="space-y-3 rounded-xl border bg-muted/30 p-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Calculator className="h-4 w-4" />
          Calculadora de Cédulas & Moedas
        </span>
        <span className="font-heading text-sm font-bold tabular-nums text-primary">
          {formatCentsBRL(totalCents)}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {BILL_DENOMINATIONS.map((d) => (
          <div key={d.cents} className="space-y-1">
            <label className="block text-[11px] font-medium text-muted-foreground tabular-nums">
              {d.label}
            </label>
            <Input
              type="number"
              min={0}
              inputMode="numeric"
              value={counts[d.cents] ? String(counts[d.cents]) : ""}
              placeholder="0"
              onChange={(e) => {
                const val = Math.max(0, Math.floor(Number(e.target.value) || 0))
                setCounts((prev) => ({ ...prev, [d.cents]: val }))
              }}
              className="h-10 tabular-nums"
            />
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setCounts({})}
        >
          Zerar
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => onApply(totalCents)}
        >
          Usar {formatCentsBRL(totalCents)}
        </Button>
      </div>
    </div>
  )
}

export function CashClosedGate() {
  const {
    terminals,
    activeTerminal,
    setActiveTerminal,
    setActiveShift,
    refreshShift,
    isOnline,
  } = usePdv()
  const [floatInput, setFloatInput] = useState("200,00")
  const [showCalc, setShowCalc] = useState(false)
  const [opening, setOpening] = useState(false)

  const handleOpenShift = async () => {
    if (!activeTerminal) {
      toast.error("Cadastre um terminal PDV antes de abrir o caixa.")
      return
    }
    if (!isOnline) {
      toast.error("É necessário estar online para abrir um novo turno de caixa.")
      return
    }
    const openingFloatCents = parseReaisToCents(floatInput)
    setOpening(true)
    try {
      const shift = await pdvApi.openCashShift(
        {
          terminalId: activeTerminal.id,
          openingFloatCents,
        },
        { skipAuthRedirect: true }
      )
      setActiveShift(shift)
      await refreshShift()
      toast.success(`Caixa ${activeTerminal.code} aberto com ${formatCentsBRL(openingFloatCents)}!`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao abrir caixa.")
    } finally {
      setOpening(false)
    }
  }

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-background p-4">
      <div className="w-full max-w-lg rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
            Caixa Fechado
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Informe o fundo de troco para iniciar as vendas com rastreabilidade completa.
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pdv-terminal-select">Terminal</Label>
            {terminals.length === 0 ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                Nenhum terminal PDV ativo encontrado. Configure um terminal em{" "}
                <strong>Admin → PDV</strong> ou recarregue a página.
              </p>
            ) : (
              <select
                id="pdv-terminal-select"
                value={activeTerminal?.id ?? ""}
                onChange={(e) => {
                  const found = terminals.find((t) => t.id === e.target.value)
                  if (found) setActiveTerminal(found)
                }}
                className="flex h-12 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="pdv-opening-float">Fundo de Troco (R$)</Label>
              <button
                type="button"
                onClick={() => setShowCalc((v) => !v)}
                className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <Calculator className="h-3.5 w-3.5" />
                {showCalc ? "Ocultar calculadora" : "Contar cédulas"}
              </button>
            </div>
            <Input
              id="pdv-opening-float"
              inputMode="decimal"
              value={floatInput}
              onChange={(e) => setFloatInput(e.target.value)}
              placeholder="0,00"
              className="h-14 font-heading text-2xl font-bold tabular-nums"
            />
          </div>

          {showCalc && (
            <CashDenominationCalculator
              onApply={(cents) => {
                setFloatInput((cents / 100).toFixed(2).replace(".", ","))
                setShowCalc(false)
              }}
            />
          )}

          <Button
            type="button"
            disabled={opening || !activeTerminal || !isOnline}
            onClick={() => void handleOpenShift()}
            className="h-14 w-full text-lg font-bold"
          >
            {opening ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Abrindo Caixa...
              </>
            ) : (
              <>
                <Wallet className="mr-2 h-5 w-5" />
                Abrir Caixa
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function CashRegisterModal() {
  const { user } = useAuth()
  const {
    tenantId,
    tenantName,
    activeTerminal,
    activeShift,
    setActiveShift,
    refreshShift,
    cashModalOpen,
    setCashModalOpen,
    isOnline,
    pendingOpsCount,
    refreshPendingOps,
  } = usePdv()
  const canViewShiftSummary = user?.role === "admin" || user?.role === "gerente"

  const [tab, setTab] = useState<"status" | "movement" | "close">("status")
  const [summary, setSummary] = useState<PdvCashShiftSummary | null>(null)
  const [loadingSummary, setLoadingSummary] = useState(false)

  // Movement form
  const [movType, setMovType] = useState<"supply_in" | "bleed_out" | "expense_out">("bleed_out")
  const [movAmount, setMovAmount] = useState("")
  const [movReason, setMovReason] = useState("")
  const [movPin, setMovPin] = useState("")
  const [submittingMov, setSubmittingMov] = useState(false)

  // Blind close form
  const [countedCash, setCountedCash] = useState("")
  const [declaredMethods, setDeclaredMethods] = useState<Record<string, string>>({
    pix_static: "",
    debit_card: "",
    credit_card: "",
    voucher_meal: "",
  })
  const [closeNotes, setCloseNotes] = useState("")
  const [showCloseCalc, setShowCloseCalc] = useState(false)
  const [closingShift, setClosingShift] = useState(false)
  const [confirmCloseKind, setConfirmCloseKind] = useState<null | "pending_ops" | "zero_cash">(null)
  const [closedSummary, setClosedSummary] = useState<PdvCashShiftSummary | null>(null)

  useEffect(() => {
    if (!cashModalOpen) {
      setClosedSummary(null)
      return
    }
    if (!activeShift || !isOnline || !canViewShiftSummary) return
    setLoadingSummary(true)
    pdvApi
      .getCashShiftSummary(activeShift.id, { skipAuthRedirect: true })
      .then((res) => setSummary(res))
      .catch(() => setSummary(null))
      .finally(() => setLoadingSummary(false))
  }, [cashModalOpen, activeShift, isOnline, canViewShiftSummary])

  const handleRecordMovement = async () => {
    if (!activeShift) return
    if (!isOnline && (movType === "bleed_out" || movType === "expense_out")) {
      toast.error("Sangria e despesa exigem conexão para validar o PIN do supervisor.")
      return
    }
    const amountCents = parseReaisToCents(movAmount)
    if (amountCents <= 0) {
      toast.error("Informe um valor maior que R$ 0,00.")
      return
    }
    if (movReason.trim().length < 5) {
      toast.error("Informe o motivo (mínimo 5 caracteres).")
      return
    }

    setSubmittingMov(true)
    try {
      if (!isOnline && tenantId) {
        await enqueuePendingOp({
          opId: safeUuid(),
          tenantId,
          type: "CASH_MOVEMENT",
          payload: {
            cashShiftId: activeShift.id,
            type: movType,
            amountCents,
            reason: movReason.trim(),
          },
        })
        await refreshPendingOps()
        toast.success("Movimentação enfileirada offline e será sincronizada ao reconectar.")
      } else {
        await pdvApi.addCashShiftMovement(
          activeShift.id,
          {
            type: movType,
            amountCents,
            reason: movReason.trim(),
            ...(movPin.trim() ? { supervisorPin: movPin.trim() } : {}),
          },
          { skipAuthRedirect: true }
        )
        toast.success("Movimentação registrada com sucesso!")
        if (canViewShiftSummary) {
          const nextSummary = await pdvApi
            .getCashShiftSummary(activeShift.id, { skipAuthRedirect: true })
            .catch(() => null)
          if (nextSummary) setSummary(nextSummary)
        }
        await refreshShift()
      }
      setMovAmount("")
      setMovReason("")
      setMovPin("")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao registrar movimentação.")
    } finally {
      setSubmittingMov(false)
    }
  }

  const executeCloseShift = async () => {
    if (!activeShift) return
    const countedCashCents = parseReaisToCents(countedCash)
    const declaredByMethod: Record<string, number> = {}
    for (const [k, v] of Object.entries(declaredMethods)) {
      const c = parseReaisToCents(v)
      if (c > 0) declaredByMethod[k] = c
    }

    setClosingShift(true)
    try {
      const result = await pdvApi.closeCashShift(
        activeShift.id,
        {
          countedCashCents,
          declaredByMethod,
          notes: closeNotes.trim() || null,
        },
        { skipAuthRedirect: true }
      )
      setClosedSummary(result)
      setActiveShift(null)
      toast.success("Turno fechado com sucesso! Confira o relatório de divergências.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao fechar caixa.")
    } finally {
      setClosingShift(false)
    }
  }

  const handleCloseShift = async () => {
    if (!activeShift) return
    if (!isOnline) {
      toast.error("Reconecte-se à internet para realizar o fechamento definitivo do caixa.")
      return
    }
    if (pendingOpsCount > 0) {
      setConfirmCloseKind("pending_ops")
      return
    }
    if (countedCash.trim() === "") {
      setConfirmCloseKind("zero_cash")
      return
    }
    await executeCloseShift()
  }

  const handlePrintClosing = async () => {
    const target = closedSummary ?? summary
    if (!target) return
    try {
      await printShiftClosing(target, tenantName)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao imprimir fechamento.")
    }
  }

  return (
    <>
    <Dialog open={cashModalOpen} onOpenChange={setCashModalOpen}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading text-xl">
            <Wallet className="h-5 w-5 text-primary" />
            Gestão de Caixa {activeTerminal ? `• ${activeTerminal.code}` : ""}
          </DialogTitle>
          <DialogDescription>
            {activeShift
              ? `Turno aberto em ${new Date(activeShift.openedAt).toLocaleString("pt-BR")}`
              : closedSummary
                ? "Resumo final do turno encerrado"
                : "Nenhum turno aberto neste terminal."}
          </DialogDescription>
        </DialogHeader>

        {closedSummary ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 p-3 text-sm font-semibold text-success">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              Fechamento Cego concluído! Confira Esperado vs. Informado abaixo.
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Esperado (Gaveta)</p>
                <p className="font-heading text-lg font-bold tabular-nums">
                  {formatCentsBRL(closedSummary.shift.expectedCashCents)}
                </p>
              </div>
              <div className="rounded-xl border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Informado (Contado)</p>
                <p className="font-heading text-lg font-bold tabular-nums">
                  {formatCentsBRL(closedSummary.shift.countedCashCents ?? 0)}
                </p>
              </div>
              <div
                className={`col-span-2 rounded-xl border p-3 sm:col-span-1 ${
                  (closedSummary.shift.varianceCents ?? 0) < 0
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : (closedSummary.shift.varianceCents ?? 0) > 0
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      : "border-success/40 bg-success/10 text-success"
                }`}
              >
                <p className="text-xs font-medium">
                  {(closedSummary.shift.varianceCents ?? 0) < 0
                    ? "Quebra de Caixa"
                    : (closedSummary.shift.varianceCents ?? 0) > 0
                      ? "Sobra de Caixa"
                      : "Diferença (Exato)"}
                </p>
                <p className="font-heading text-lg font-bold tabular-nums">
                  {formatCentsBRL(closedSummary.shift.varianceCents ?? 0)}
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Pedidos pagos / cancelados</span>
                <span className="font-semibold tabular-nums">
                  {closedSummary.ordersCount ?? 0} / {closedSummary.canceledOrdersCount ?? 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total de vendas</span>
                <span className="font-bold tabular-nums">
                  {formatCentsBRL(closedSummary.totalSalesCents ?? 0)}
                </span>
              </div>
              <div className="flex justify-between text-[#C25614] dark:text-accent">
                <span className="font-medium">Cashback Usado (Pontus)</span>
                <span className="font-bold tabular-nums">
                  {formatCentsBRL(
                    closedSummary.totalCashbackRedeemedCents ??
                      closedSummary.cashbackCents ??
                      0
                  )}
                </span>
              </div>
              <div className="border-t pt-2">
                {Object.entries(closedSummary.totalsByMethod ?? {}).map(([m, cents]) => (
                  <div key={m} className="flex justify-between py-0.5 text-xs">
                    <span className="text-muted-foreground">
                      {PAYMENT_METHOD_LABEL[m] ?? m}
                    </span>
                    <span className="font-semibold tabular-nums">{formatCentsBRL(cents)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handlePrintClosing()}
                className="h-12 flex-1 font-semibold"
              >
                <Printer className="mr-2 h-4 w-4" />
                Imprimir Fechamento 80mm
              </Button>
              <Button
                type="button"
                onClick={() => setCashModalOpen(false)}
                className="h-12 flex-1 font-bold"
              >
                Concluir
              </Button>
            </div>
          </div>
        ) : !activeShift ? (
          <div className="rounded-xl border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
            Feche esta janela e utilize a tela <strong>Caixa Fechado</strong> para informar o
            fundo de troco e abrir o turno.
          </div>
        ) : (
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="space-y-4">
            <TabsList className="grid h-12 w-full grid-cols-3">
              <TabsTrigger value="status" className="font-semibold border-transparent focus-visible:ring-0 data-[state=active]:border-border">
                Status
              </TabsTrigger>
              <TabsTrigger value="movement" className="font-semibold border-transparent focus-visible:ring-0 data-[state=active]:border-border">
                Sangria / Supr.
              </TabsTrigger>
              <TabsTrigger value="close" className="font-semibold border-transparent focus-visible:ring-0 data-[state=active]:border-border">
                Fechamento Cego
              </TabsTrigger>
            </TabsList>

            <TabsContent value="status" className="space-y-3">
              {loadingSummary ? (
                <div className="flex items-center justify-center py-8 text-muted-foreground">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Carregando resumo...
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border bg-muted/30 p-3">
                      <p className="text-xs text-muted-foreground">Fundo de Troco</p>
                      <p className="font-heading text-lg font-bold tabular-nums">
                        {formatCentsBRL(activeShift.openingFloatCents)}
                      </p>
                    </div>
                    <div className="rounded-xl border bg-muted/30 p-3">
                      <p className="text-xs text-muted-foreground">Status do Turno</p>
                      <Badge className="mt-1 bg-success text-white">Aberto</Badge>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                    <EyeOff className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>
                      Para evitar viés de conferência, o valor esperado em dinheiro é mantido
                      oculto durante o turno e revelado apenas após confirmar o{" "}
                      <strong>Fechamento Cego</strong>.
                    </p>
                  </div>
                  {summary && (summary.movements?.length ?? 0) > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Últimas Movimentações
                      </p>
                      <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {(summary.movements ?? []).slice(0, 12).map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between rounded-lg border bg-card px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold">
                                {m.type === "supply_in"
                                  ? "Suprimento"
                                  : m.type === "bleed_out"
                                    ? "Sangria"
                                    : m.type === "expense_out"
                                      ? "Despesa"
                                      : m.type}
                              </span>
                              {m.reason && (
                                <p className="truncate text-muted-foreground">{m.reason}</p>
                              )}
                            </div>
                            <span
                              className={`font-bold tabular-nums ${
                                m.type === "supply_in" || m.type === "opening_float"
                                  ? "text-success"
                                  : "text-destructive"
                              }`}
                            >
                              {formatCentsBRL(m.amountCents)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </TabsContent>

            <TabsContent value="movement" className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "bleed_out", label: "Sangria", icon: ArrowUpCircle },
                    { id: "supply_in", label: "Suprimento", icon: ArrowDownCircle },
                    { id: "expense_out", label: "Despesa", icon: AlertTriangle },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon
                  const active = movType === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMovType(item.id)}
                      className={`flex h-12 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "bg-card text-foreground hover:bg-muted"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </button>
                  )
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="mov-amount">Valor (R$)</Label>
                  <Input
                    id="mov-amount"
                    inputMode="decimal"
                    value={movAmount}
                    onChange={(e) => setMovAmount(e.target.value)}
                    placeholder="0,00"
                    className="h-12 font-heading text-lg font-bold tabular-nums"
                  />
                </div>
                {(movType === "bleed_out" || movType === "expense_out") && (
                  <div className="space-y-1.5">
                    <Label htmlFor="mov-pin">PIN Gerente (se exigido)</Label>
                    <Input
                      id="mov-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={movPin}
                      onChange={(e) => setMovPin(e.target.value.replace(/\D/g, ""))}
                      placeholder="4 a 6 dígitos"
                      className="h-12 tracking-widest tabular-nums"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="mov-reason">Motivo (mínimo 5 caracteres)</Label>
                <div className="flex flex-wrap gap-1.5">
                  {MOVEMENT_CHIPS[movType].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setMovReason(chip)}
                      className="rounded-full border bg-muted/50 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <Input
                  id="mov-reason"
                  value={movReason}
                  onChange={(e) => setMovReason(e.target.value)}
                  placeholder="Descreva o motivo da movimentação..."
                  className="h-12"
                />
              </div>

              <Button
                type="button"
                disabled={submittingMov}
                onClick={() => void handleRecordMovement()}
                className="h-12 w-full font-bold"
              >
                {submittingMov ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Registrando...
                  </>
                ) : (
                  "Confirmar Movimentação"
                )}
              </Button>
            </TabsContent>

            <TabsContent value="close" className="space-y-4">
              {pendingOpsCount > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs font-medium text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Atenção: existem <strong className="tabular-nums">{pendingOpsCount}</strong>{" "}
                    operação(ões) offline aguardando sincronização. Aguarde a sincronização antes
                    de fechar para evitar divergências neste turno.
                  </span>
                </div>
              )}

              <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs text-foreground">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>
                  <strong>Fechamento Cego (Etapa 1/2):</strong> conte o dinheiro físico da gaveta e
                  os totais das maquininhas. Os valores esperados serão exibidos somente após a
                  confirmação.
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="close-cash">Dinheiro Contado na Gaveta (R$)</Label>
                  <button
                    type="button"
                    onClick={() => setShowCloseCalc((v) => !v)}
                    className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <Calculator className="h-3.5 w-3.5" />
                    {showCloseCalc ? "Ocultar" : "Calculadora"}
                  </button>
                </div>
                <Input
                  id="close-cash"
                  inputMode="decimal"
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  placeholder="0,00"
                  className="h-14 font-heading text-2xl font-bold tabular-nums"
                />
              </div>

              {showCloseCalc && (
                <CashDenominationCalculator
                  onApply={(cents) => {
                    setCountedCash((cents / 100).toFixed(2).replace(".", ","))
                    setShowCloseCalc(false)
                  }}
                />
              )}

              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { key: "pix_static", label: "Pix informado" },
                    { key: "debit_card", label: "Débito informado" },
                    { key: "credit_card", label: "Crédito informado" },
                    { key: "voucher_meal", label: "VR/VA informado" },
                  ] as const
                ).map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label htmlFor={`decl-${field.key}`} className="text-xs">
                      {field.label}
                    </Label>
                    <Input
                      id={`decl-${field.key}`}
                      inputMode="decimal"
                      value={declaredMethods[field.key] ?? ""}
                      onChange={(e) =>
                        setDeclaredMethods((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder="0,00"
                      className="h-11 tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="close-notes">Observações do Turno (opcional)</Label>
                <Textarea
                  id="close-notes"
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="Ex.: troca de bobina, divergência justificada..."
                  rows={2}
                />
              </div>

              <Button
                type="button"
                variant="destructive"
                disabled={closingShift || !isOnline}
                onClick={() => void handleCloseShift()}
                className="h-14 w-full text-base font-bold"
              >
                {closingShift ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Encerrando Turno...
                  </>
                ) : (
                  "Confirmar Fechamento Cego"
                )}
              </Button>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>

      <AlertDialog
        open={confirmCloseKind !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmCloseKind(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmCloseKind === "pending_ops"
                ? "Há operações offline pendentes"
                : "Confirmar fechamento com R$ 0,00?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmCloseKind === "pending_ops"
                ? `Há ${pendingOpsCount} operação(ões) offline pendente(s) de sincronização. Fechar o caixa agora pode deixar essas vendas fora do turno.`
                : "O campo de dinheiro contado está vazio. Deseja confirmar o fechamento cego declarando R$ 0,00 em gaveta?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const kind = confirmCloseKind
                setConfirmCloseKind(null)
                if (kind === "pending_ops" && countedCash.trim() === "") {
                  setConfirmCloseKind("zero_cash")
                  return
                }
                void executeCloseShift()
              }}
            >
              {confirmCloseKind === "pending_ops" ? "Fechar mesmo assim" : "Confirmar R$ 0,00"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
