"use client"

import { useState, useMemo, useEffect } from "react"
import { toast } from "sonner"
import {
  Search,
  Wallet,
  RotateCcw,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  ShieldCheck,
  CheckCircle2,
  SlidersHorizontal,
  Trophy,
  AlertTriangle,
} from "lucide-react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatCPF, isValidCPF } from "@/lib/masks"
import { useAuth } from "@/lib/auth/auth-context"
import {
  formatBrlCents,
  getCashbackWallet,
  listCashbackLedger,
  manualCashbackAdjust,
  parseBrlToCents,
  processCashbackOrder,
  requestCashbackPin,
  reverseCashbackLot,
  reverseCashbackRedemption,
  type CashbackLedgerItem,
  type CashbackWallet,
} from "../cashback.api"

const LEDGER_LABELS: Record<string, { label: string; badge: string }> = {
  CREDIT_EARN: { label: "Crédito de compra", badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  DEBIT_REDEMPTION: { label: "Resgate no caixa", badge: "bg-accent/15 text-accent" },
  DEBIT_EXPIRATION: { label: "Expirado", badge: "bg-rose-500/10 text-rose-600" },
  DEBIT_REVERSAL_CLAWBACK: { label: "Estorno de crédito", badge: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  CREDIT_REVERSAL_RESTORE: { label: "Estorno de resgate", badge: "bg-blue-500/10 text-blue-700 dark:text-blue-400" },
  CREDIT_MANUAL_ADJUST: { label: "Ajuste manual (+)", badge: "bg-primary/10 text-primary" },
  DEBIT_MANUAL_ADJUST: { label: "Ajuste manual (-)", badge: "bg-slate-500/15 text-slate-700 dark:text-slate-300" },
}

export function CashbackAdminView() {
  const { user } = useAuth()
  const isAdmin = user?.role === "admin"
  const isNovato = user?.role === "novato"

  const [tab, setTab] = useState("balcao")

  // Balcão state
  const [cpfInput, setCpfInput] = useState("")
  const [loadingWallet, setLoadingWallet] = useState(false)
  const [wallet, setWallet] = useState<CashbackWallet | null>(null)
  const [grossInput, setGrossInput] = useState("")
  const [useCashback, setUseCashback] = useState(false)
  const [redeemInput, setRedeemInput] = useState("")
  const [earnBenefit, setEarnBenefit] = useState<"cashback" | "points">("cashback")
  const [externalRef, setExternalRef] = useState("")
  const [newCustomerName, setNewCustomerName] = useState("")
  const [lgpdAccepted, setLgpdAccepted] = useState(false)
  const [pinCode, setPinCode] = useState("")
  const [pinSentTo, setPinSentTo] = useState<string | null>(null)
  const [sendingPin, setSendingPin] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [lastResult, setLastResult] = useState<{
    grossOrderCents: number
    redeemedCents: number
    netPaidCents: number
    cashbackEarnedCents: number
    pointsEarned: number
    availableBalanceAfterCents: number
  } | null>(null)

  // Ledger state
  const [ledgerItems, setLedgerItems] = useState<CashbackLedgerItem[]>([])
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [ledgerPage, setLedgerPage] = useState(1)
  const [ledgerTotalPages, setLedgerTotalPages] = useState(1)
  const [ledgerFilterType, setLedgerFilterType] = useState("ALL")
  const [ledgerSearch, setLedgerSearch] = useState("")

  // Reverse modal state
  const [reverseTarget, setReverseTarget] = useState<CashbackLedgerItem | null>(null)
  const [reverseReason, setReverseReason] = useState("")
  const [reversing, setReversing] = useState(false)

  // Manual adjust modal state
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [adjustCpf, setAdjustCpf] = useState("")
  const [adjustDirection, setAdjustDirection] = useState<"credit" | "debit">("credit")
  const [adjustValue, setAdjustValue] = useState("")
  const [adjustReason, setAdjustReason] = useState("")
  const [adjusting, setAdjusting] = useState(false)

  const handleLookupWallet = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!isValidCPF(cpfInput)) {
      toast.error("Informe um CPF válido.")
      return
    }
    setLoadingWallet(true)
    setLastResult(null)
    setPinSentTo(null)
    setPinCode("")
    setUseCashback(false)
    setRedeemInput("")
    setNewCustomerName("")
    setLgpdAccepted(false)
    try {
      const data = await getCashbackWallet(cpfInput)
      setWallet(data)
    } catch (err: any) {
      toast.error(err?.message || "Erro ao consultar carteira.")
    } finally {
      setLoadingWallet(false)
    }
  }

  const grossCents = useMemo(() => parseBrlToCents(grossInput), [grossInput])

  const redemptionCap = useMemo(() => {
    if (!wallet || grossCents <= 0) {
      return { eligible: false, maxAllowedCents: 0, reason: null as string | null }
    }
    const { minRedemptionCents, minOrderForRedemptionCents, maxRedemptionPercentBps } = wallet.settings
    if (grossCents < minOrderForRedemptionCents) {
      return {
        eligible: false,
        maxAllowedCents: 0,
        reason: `Pedido mínimo p/ usar cashback: ${formatBrlCents(minOrderForRedemptionCents)}.`,
      }
    }
    const percentCap = Math.floor((grossCents * maxRedemptionPercentBps) / 10000)
    const maxAllowed = Math.min(wallet.availableCents, percentCap, grossCents)
    if (wallet.availableCents < minRedemptionCents) {
      return {
        eligible: false,
        maxAllowedCents: 0,
        reason: `Saldo mínimo p/ resgate: ${formatBrlCents(minRedemptionCents)}.`,
      }
    }
    if (maxAllowed < minRedemptionCents) {
      return {
        eligible: false,
        maxAllowedCents: 0,
        reason: `Teto desta compra (${formatBrlCents(percentCap)}) é menor que o mínimo (${formatBrlCents(minRedemptionCents)}).`,
      }
    }
    return { eligible: true, maxAllowedCents: maxAllowed, reason: null }
  }, [wallet, grossCents])

  const redeemCents = useMemo(() => {
    if (!useCashback || !redemptionCap.eligible) return 0
    const parsed = redeemInput.trim() ? parseBrlToCents(redeemInput) : redemptionCap.maxAllowedCents
    return Math.min(parsed, redemptionCap.maxAllowedCents)
  }, [useCashback, redemptionCap, redeemInput])

  const netPaidCents = Math.max(0, grossCents - redeemCents)

  const requiresPin = useMemo(() => {
    if (!wallet || redeemCents <= 0) return false
    return wallet.settings.requirePinAboveCents !== null && redeemCents >= wallet.settings.requirePinAboveCents
  }, [wallet, redeemCents])

  const previewEarnCashbackCents = useMemo(() => {
    if (!wallet || !wallet.modules.cashbackEnabled || netPaidCents <= 0) return 0
    if (wallet.modules.loyaltyEnabled && wallet.settings.hybridEarnMode === "choose_at_checkout" && earnBenefit !== "cashback") {
      return 0
    }
    if (redeemCents > 0 && wallet.settings.earnOnRedemptionOrder === "none") return 0
    if (netPaidCents < wallet.settings.minPurchaseCents) return 0
    return Math.floor((netPaidCents * wallet.settings.rateBps) / 10000)
  }, [wallet, netPaidCents, redeemCents, earnBenefit])

  const previewEarnPoints = useMemo(() => {
    if (!wallet || !wallet.modules.loyaltyEnabled || netPaidCents <= 0) return 0
    if (wallet.modules.cashbackEnabled && wallet.settings.hybridEarnMode === "choose_at_checkout" && earnBenefit !== "points") {
      return 0
    }
    const divisorCents = Math.max(1, Math.round(wallet.modules.pointsConversionReal * 100))
    return Math.floor(netPaidCents / divisorCents)
  }, [wallet, netPaidCents, earnBenefit])

  const handleToggleUseCashback = (checked: boolean) => {
    setUseCashback(checked)
    if (checked && redemptionCap.eligible) {
      setRedeemInput((redemptionCap.maxAllowedCents / 100).toFixed(2).replace(".", ","))
    } else {
      setRedeemInput("")
    }
  }

  const handleRequestPin = async () => {
    if (!wallet) return
    setSendingPin(true)
    try {
      const res = await requestCashbackPin(cpfInput)
      setPinSentTo(res.maskedEmail)
      toast.success(`Código PIN enviado para ${res.maskedEmail}.`)
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar PIN.")
    } finally {
      setSendingPin(false)
    }
  }

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!wallet) return
    if (grossCents <= 0) {
      toast.error("Informe o valor total da compra.")
      return
    }
    if (wallet.status === "not_found" && !lgpdAccepted) {
      toast.error("Confirme o aceite da LGPD para cadastrar o novo cliente.")
      return
    }
    if (requiresPin && pinCode.trim().length < 4) {
      toast.error("Informe o PIN de 6 dígitos enviado ao e-mail do cliente.")
      return
    }

    setSubmitting(true)
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`

      const res = await processCashbackOrder({
        document: cpfInput,
        grossOrderCents: grossCents,
        redeemCents,
        earnBenefit:
          wallet.modules.loyaltyEnabled &&
          wallet.modules.cashbackEnabled &&
          wallet.settings.hybridEarnMode === "choose_at_checkout"
            ? earnBenefit
            : undefined,
        externalOrderRef: externalRef.trim() || null,
        idempotencyKey,
        pinCode: requiresPin ? pinCode.trim() : undefined,
        nome:
          wallet.status === "not_found" || (wallet.status === "global_only" && !wallet.customer?.nome)
            ? newCustomerName.trim() || undefined
            : undefined,
        lgpdConsentimento: wallet.status === "not_found" ? lgpdAccepted : undefined,
      })

      setLastResult(res)
      toast.success("Movimentação registrada com sucesso!")
      // Atualiza carteira e limpa formulário para o próximo atendimento
      const refreshed = await getCashbackWallet(cpfInput)
      setWallet(refreshed)
      setGrossInput("")
      setUseCashback(false)
      setRedeemInput("")
      setExternalRef("")
      setPinCode("")
      setPinSentTo(null)
      setNewCustomerName("")
      setLgpdAccepted(false)
    } catch (err: any) {
      toast.error(err?.message || "Erro ao registrar operação de cashback.")
    } finally {
      setSubmitting(false)
    }
  }

  const fetchLedger = async (page = ledgerPage) => {
    setLedgerLoading(true)
    try {
      const res = await listCashbackLedger({
        page,
        limit: 20,
        entryType: ledgerFilterType,
        search: ledgerSearch,
      })
      setLedgerItems(res.items)
      setLedgerPage(res.pagination.page)
      setLedgerTotalPages(res.pagination.totalPages)
    } catch (err: any) {
      toast.error(err?.message || "Erro ao carregar extrato de cashback.")
    } finally {
      setLedgerLoading(false)
    }
  }

  useEffect(() => {
    if (tab === "extrato") {
      fetchLedger(1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, ledgerFilterType])

  const handleConfirmReverse = async () => {
    if (!reverseTarget || reverseReason.trim().length < 5) {
      toast.error("Informe um motivo com pelo menos 5 caracteres.")
      return
    }
    setReversing(true)
    try {
      if (reverseTarget.canReverseLot && reverseTarget.lotId) {
        const res = await reverseCashbackLot(reverseTarget.lotId, reverseReason.trim())
        toast.success(
          res.unrecoveredCents > 0
            ? `Estornado ${formatBrlCents(res.clawbackCents)} (${formatBrlCents(res.unrecoveredCents)} já haviam sido utilizados).`
            : `Crédito de ${formatBrlCents(res.clawbackCents)} estornado com sucesso.`
        )
      } else if (reverseTarget.canReverseRedemption && reverseTarget.redemptionId) {
        const res = await reverseCashbackRedemption(reverseTarget.redemptionId, reverseReason.trim())
        toast.success(
          res.extendedLotsCount > 0
            ? `Resgate estornado! ${formatBrlCents(res.restoredCents)} restaurados com +7 dias de validade.`
            : `Resgate estornado! ${formatBrlCents(res.restoredCents)} devolvidos à carteira.`
        )
      }
      setReverseTarget(null)
      setReverseReason("")
      await fetchLedger(ledgerPage)
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível estornar o lançamento.")
    } finally {
      setReversing(false)
    }
  }

  const handleConfirmAdjust = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValidCPF(adjustCpf)) {
      toast.error("Informe um CPF válido.")
      return
    }
    const cents = parseBrlToCents(adjustValue)
    if (cents <= 0) {
      toast.error("Informe um valor maior que zero.")
      return
    }
    if (adjustReason.trim().length < 5) {
      toast.error("Justificativa obrigatória (mínimo 5 caracteres).")
      return
    }

    setAdjusting(true)
    try {
      const res = await manualCashbackAdjust({
        document: adjustCpf,
        deltaCents: adjustDirection === "credit" ? cents : -cents,
        reason: adjustReason.trim(),
      })
      toast.success(`Ajuste realizado! Saldo atual: ${formatBrlCents(res.balanceAfterCents)}.`)
      setAdjustOpen(false)
      setAdjustCpf("")
      setAdjustValue("")
      setAdjustReason("")
      await fetchLedger(1)
    } catch (err: any) {
      toast.error(err?.message || "Erro ao realizar ajuste manual.")
    } finally {
      setAdjusting(false)
    }
  }

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={setTab} className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <TabsList className="bg-muted/50 p-1">
            <TabsTrigger value="balcao" className="data-[state=active]:bg-background gap-2 whitespace-nowrap">
              <Wallet className="h-4 w-4" />
              Balcão Rápido
            </TabsTrigger>
            {!isNovato && (
              <TabsTrigger value="extrato" className="data-[state=active]:bg-background gap-2 whitespace-nowrap">
                <RotateCcw className="h-4 w-4" />
                Extrato &amp; Estornos
              </TabsTrigger>
            )}
          </TabsList>

          {isAdmin && (
            <Button variant="outline" size="sm" className="gap-2 w-fit" onClick={() => setAdjustOpen(true)}>
              <SlidersHorizontal className="h-4 w-4" />
              Ajuste Manual
            </Button>
          )}
        </div>

        {/* ABA 1: BALCÃO RÁPIDO (< 3 SEGUNDOS) */}
        <TabsContent value="balcao" className="space-y-6 focus-visible:outline-none">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">1. Identificar Cliente</CardTitle>
              <CardDescription>Digite o CPF para consultar a carteira de cashback em tempo real.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLookupWallet} className="flex flex-col sm:flex-row gap-3">
                <Input
                  placeholder="000.000.000-00"
                  inputMode="numeric"
                  className="text-lg h-11 tracking-wider sm:max-w-xs"
                  value={cpfInput}
                  onChange={(e) => setCpfInput(formatCPF(e.target.value))}
                />
                <Button type="submit" disabled={loadingWallet} className="h-11 gap-2">
                  {loadingWallet ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                  Consultar Carteira
                </Button>
              </form>
            </CardContent>
          </Card>

          {wallet && (
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              {/* Resumo da Carteira */}
              <Card className="lg:col-span-2 border-primary/20 bg-primary/5 h-fit">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">
                    {wallet.customer?.nome || "Novo Cliente"}
                  </CardTitle>
                  <CardDescription>{formatCPF(wallet.customer?.document || cpfInput)}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-xl bg-background border p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Cashback Disponível
                    </p>
                    <p className="text-3xl font-black text-primary mt-1">
                      {formatBrlCents(wallet.availableCents)}
                    </p>
                    {wallet.nextExpirationAt && (
                      <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Próximo vencimento: {new Date(wallet.nextExpirationAt).toLocaleDateString("pt-BR")}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-background border p-3">
                      <p className="text-muted-foreground">Pendente</p>
                      <p className="text-sm font-bold text-foreground mt-0.5">
                        {formatBrlCents(wallet.pendingCents)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-background border p-3">
                      <p className="text-muted-foreground">Expirando</p>
                      <p className={`text-sm font-bold mt-0.5 ${wallet.expiringSoonCents > 0 ? "text-amber-600" : "text-foreground"}`}>
                        {formatBrlCents(wallet.expiringSoonCents)}
                      </p>
                    </div>
                  </div>

                  {wallet.modules.loyaltyEnabled && (
                    <div className="rounded-lg bg-background border p-3 flex items-center justify-between text-xs gap-2">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Trophy className="h-3.5 w-3.5 text-primary" />
                        Saldo de {wallet.modules.pointName}
                      </span>
                      <div className="text-right">
                        <span className="font-bold text-foreground">{wallet.pointsAvailable}</span>
                        {(wallet.pointsPending ?? 0) > 0 && (
                          <span className="block text-[10px] text-muted-foreground">
                            +{wallet.pointsPending} pendentes
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {wallet.status === "global_only" && !wallet.customer?.nome && (
                    <div className="rounded-lg border border-border bg-background p-3 text-xs space-y-2">
                      <p className="font-semibold text-foreground">Cliente encontrado na rede Pontus</p>
                      <Input
                        placeholder="Nome do cliente (opcional)"
                        value={newCustomerName}
                        onChange={(e) => setNewCustomerName(e.target.value)}
                        className="bg-background h-9 text-xs"
                      />
                    </div>
                  )}

                  {wallet.status === "not_found" && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                      <p className="font-semibold">CPF novo na base Pontus</p>
                      <Input
                        placeholder="Nome do cliente (opcional)"
                        value={newCustomerName}
                        onChange={(e) => setNewCustomerName(e.target.value)}
                        className="bg-background h-9 text-xs"
                      />
                      <label className="flex items-start gap-2 cursor-pointer">
                        <Checkbox
                          checked={lgpdAccepted}
                          onCheckedChange={(v) => setLgpdAccepted(Boolean(v))}
                          className="mt-0.5"
                        />
                        <span>Cliente autorizou o cadastro do CPF conforme a LGPD.</span>
                      </label>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Formulário de Operação */}
              <Card className="lg:col-span-3">
                <CardHeader>
                  <CardTitle className="text-lg">2. Registrar Compra / Resgate</CardTitle>
                  <CardDescription>
                    Taxa atual: <strong>{(wallet.settings.rateBps / 100).toFixed(1)}%</strong> • Teto de abatimento:{" "}
                    <strong>{(wallet.settings.maxRedemptionPercentBps / 100).toFixed(0)}%</strong>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {isNovato ? (
                    <p className="text-sm text-muted-foreground">
                      Seu perfil tem acesso apenas para consulta de saldo. Solicite permissão de operador ao administrador.
                    </p>
                  ) : (
                    <form onSubmit={handleSubmitOrder} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="cb-gross">Valor total da conta (R$)</Label>
                          <Input
                            id="cb-gross"
                            placeholder="100,00"
                            className="h-12 text-lg font-semibold"
                            value={grossInput}
                            onChange={(e) => setGrossInput(e.target.value)}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="cb-ext-ref">Comanda / Pedido (opcional)</Label>
                          <Input
                            id="cb-ext-ref"
                            placeholder="Ex: Mesa 12 / #402"
                            className="h-12"
                            value={externalRef}
                            onChange={(e) => setExternalRef(e.target.value)}
                          />
                        </div>
                      </div>

                      {/* Resgate opcional */}
                      <div className="rounded-xl border p-4 space-y-3 bg-muted/15">
                        <div className="flex items-center justify-between gap-4">
                          <div className="space-y-0.5">
                            <p className="text-sm font-semibold">Usar saldo de cashback nesta compra</p>
                            <p className="text-xs text-muted-foreground">
                              {grossCents <= 0
                                ? "Informe o valor da conta para calcular o limite permitido."
                                : redemptionCap.eligible
                                  ? `Elegível para abater até ${formatBrlCents(redemptionCap.maxAllowedCents)}.`
                                  : redemptionCap.reason}
                            </p>
                          </div>
                          <Switch
                            checked={useCashback && redemptionCap.eligible}
                            disabled={!redemptionCap.eligible}
                            onCheckedChange={handleToggleUseCashback}
                          />
                        </div>

                        {useCashback && redemptionCap.eligible && (
                          <div className="space-y-2 pt-1">
                            <Label htmlFor="cb-redeem-amt">Valor a abater (R$)</Label>
                            <div className="flex gap-2">
                              <Input
                                id="cb-redeem-amt"
                                value={redeemInput}
                                onChange={(e) => setRedeemInput(e.target.value)}
                                className="max-w-[180px]"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setRedeemInput((redemptionCap.maxAllowedCents / 100).toFixed(2).replace(".", ","))
                                }
                              >
                                Usar máximo ({formatBrlCents(redemptionCap.maxAllowedCents)})
                              </Button>
                            </div>
                          </div>
                        )}

                        {requiresPin && (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                              <ShieldCheck className="h-4 w-4" />
                              PIN obrigatório para resgates a partir de {formatBrlCents(wallet.settings.requirePinAboveCents)}
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={sendingPin || !wallet.hasVerifiedEmail}
                                onClick={handleRequestPin}
                              >
                                {sendingPin ? <Spinner className="h-3.5 w-3.5 mr-1" /> : null}
                                {pinSentTo ? `Reenviar PIN (${pinSentTo})` : "Enviar PIN por e-mail"}
                              </Button>
                              <Input
                                placeholder="Código 6 dígitos"
                                maxLength={6}
                                value={pinCode}
                                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ""))}
                                className="sm:max-w-[160px] h-9 tracking-widest text-center font-bold"
                              />
                            </div>
                            {!wallet.hasVerifiedEmail && (
                              <p className="text-[11px] text-rose-600">
                                Este cliente não possui e-mail verificado. Cadastre um e-mail antes de resgatar acima do limite.
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Escolha de benefício (Modo Híbrido choose_at_checkout) */}
                      {wallet.modules.loyaltyEnabled &&
                        wallet.modules.cashbackEnabled &&
                        wallet.settings.hybridEarnMode === "choose_at_checkout" && (
                          <div className="space-y-2">
                            <Label>Benefício a acumular nesta compra</Label>
                            <div className="grid grid-cols-2 gap-3">
                              <Button
                                type="button"
                                variant={earnBenefit === "cashback" ? "default" : "outline"}
                                onClick={() => setEarnBenefit("cashback")}
                                className="gap-2"
                              >
                                <Wallet className="h-4 w-4" />
                                Cashback (R$)
                              </Button>
                              <Button
                                type="button"
                                variant={earnBenefit === "points" ? "default" : "outline"}
                                onClick={() => setEarnBenefit("points")}
                                className="gap-2"
                              >
                                <Trophy className="h-4 w-4" />
                                {wallet.modules.pointName}
                              </Button>
                            </div>
                          </div>
                        )}

                      {/* Resumo visual instantâneo */}
                      {grossCents > 0 && (
                        <div className="rounded-xl border bg-muted/30 p-4 space-y-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Conta</span>
                            <span className="font-medium">{formatBrlCents(grossCents)}</span>
                          </div>
                          {redeemCents > 0 && (
                            <div className="flex justify-between text-accent font-semibold">
                              <span>Desconto Cashback</span>
                              <span>-{formatBrlCents(redeemCents)}</span>
                            </div>
                          )}
                          <div className="flex justify-between border-t pt-2 text-base">
                            <span className="font-bold">Cobrar do Cliente</span>
                            <span className="font-black text-foreground">{formatBrlCents(netPaidCents)}</span>
                          </div>
                          <div className="flex flex-wrap gap-2 pt-1 text-xs">
                            {previewEarnCashbackCents > 0 && (
                              <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20">
                                +{formatBrlCents(previewEarnCashbackCents)} de cashback
                              </Badge>
                            )}
                            {previewEarnPoints > 0 && (
                              <Badge variant="outline" className="bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20">
                                +{previewEarnPoints} {wallet.modules.pointName.toLowerCase()}
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}

                      <Button
                        type="submit"
                        disabled={submitting || grossCents <= 0}
                        className="w-full h-12 text-base font-semibold"
                      >
                        {submitting ? <Spinner className="h-4 w-4 mr-2" /> : <CheckCircle2 className="h-5 w-5 mr-2" />}
                        Confirmar Lançamento
                      </Button>
                    </form>
                  )}

                  {lastResult && (
                    <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm space-y-1">
                      <p className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4" />
                        Operação concluída!
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Valor cobrado: <strong>{formatBrlCents(lastResult.netPaidCents)}</strong>
                        {lastResult.redeemedCents > 0 && ` • Abatido: ${formatBrlCents(lastResult.redeemedCents)}`}
                        {lastResult.cashbackEarnedCents > 0 && ` • Novo cashback: +${formatBrlCents(lastResult.cashbackEarnedCents)}`}
                        {lastResult.pointsEarned > 0 && ` • Novos pontos: +${lastResult.pointsEarned}`}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Saldo disponível atualizado: <strong>{formatBrlCents(lastResult.availableBalanceAfterCents)}</strong>
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* ABA 2: EXTRATO & ESTORNOS */}
        <TabsContent value="extrato" className="space-y-4 focus-visible:outline-none">
          <Card>
            <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle className="text-lg">Razão Contábil (Ledger) de Cashback</CardTitle>
                <CardDescription>Histórico imutável de créditos, resgates, expirações e estornos.</CardDescription>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  placeholder="Buscar nome, CPF ou motivo"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && fetchLedger(1)}
                  className="sm:w-64 h-9"
                />
                <Select value={ledgerFilterType} onValueChange={setLedgerFilterType}>
                  <SelectTrigger className="sm:w-48 h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos os tipos</SelectItem>
                    <SelectItem value="CREDIT_EARN">Créditos de compra</SelectItem>
                    <SelectItem value="DEBIT_REDEMPTION">Resgates</SelectItem>
                    <SelectItem value="DEBIT_EXPIRATION">Expirados</SelectItem>
                    <SelectItem value="DEBIT_REVERSAL_CLAWBACK">Estornos de crédito</SelectItem>
                    <SelectItem value="CREDIT_REVERSAL_RESTORE">Estornos de resgate</SelectItem>
                    <SelectItem value="CREDIT_MANUAL_ADJUST">Ajustes (+)</SelectItem>
                    <SelectItem value="DEBIT_MANUAL_ADJUST">Ajustes (-)</SelectItem>
                  </SelectContent>
                </Select>
                <Button variant="outline" size="sm" className="h-9" onClick={() => fetchLedger(1)}>
                  Buscar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {ledgerLoading ? (
                <div className="flex justify-center py-12">
                  <Spinner className="h-6 w-6 text-primary" />
                </div>
              ) : ledgerItems.length === 0 ? (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  Nenhuma movimentação de cashback encontrada.
                </div>
              ) : (
                <div className="divide-y">
                  {ledgerItems.map((item) => {
                    const meta = LEDGER_LABELS[item.entryType] || {
                      label: item.entryType,
                      badge: "bg-muted text-muted-foreground",
                    }
                    const isPositive = item.deltaCents > 0
                    const canReverse = isAdmin && (item.canReverseLot || item.canReverseRedemption)

                    return (
                      <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/20">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`mt-0.5 w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${isPositive ? "bg-emerald-500/10 text-emerald-600" : "bg-accent/15 text-accent"}`}>
                            {isPositive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm truncate">{item.customerName}</span>
                              <span className="text-xs text-muted-foreground">{formatCPF(item.customerDocument)}</span>
                              <Badge variant="outline" className={`text-[10px] border-0 ${meta.badge}`}>
                                {meta.label}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground truncate">
                              {item.reason || "Sem observação"} • {new Date(item.createdAt).toLocaleString("pt-BR")}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                          <div className="text-right">
                            <p className={`text-sm font-bold ${isPositive ? "text-emerald-600" : "text-accent"}`}>
                              {isPositive ? "+" : ""}{formatBrlCents(item.deltaCents)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              Saldo: {formatBrlCents(item.balanceAfterCents)}
                            </p>
                          </div>

                          {canReverse && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs gap-1"
                              onClick={() => {
                                setReverseTarget(item)
                                setReverseReason("")
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Estornar
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {ledgerTotalPages > 1 && (
                <div className="p-3 border-t flex items-center justify-between">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={ledgerPage <= 1}
                    onClick={() => fetchLedger(ledgerPage - 1)}
                  >
                    Anterior
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Página {ledgerPage} de {ledgerTotalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={ledgerPage >= ledgerTotalPages}
                    onClick={() => fetchLedger(ledgerPage + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal de Estorno */}
      <Dialog open={Boolean(reverseTarget)} onOpenChange={(open) => !open && setReverseTarget(null)}>
        <DialogContent className="bg-card text-card-foreground border-border shadow-2xl z-[60]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Confirmar Estorno de Cashback
            </DialogTitle>
            <DialogDescription>
              Esta operação registra um lançamento compensatório imutável no ledger e notifica o cliente.
            </DialogDescription>
          </DialogHeader>

          {reverseTarget && (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/60 p-3 text-xs space-y-1">
                <p><strong>Cliente:</strong> {reverseTarget.customerName}</p>
                <p><strong>Valor original:</strong> {formatBrlCents(Math.abs(reverseTarget.deltaCents))}</p>
                {reverseTarget.canReverseLot &&
                  reverseTarget.lotAmountCents !== null &&
                  reverseTarget.lotRemainingCents !== null &&
                  reverseTarget.lotRemainingCents < reverseTarget.lotAmountCents && (
                    <p className="text-amber-600 font-medium pt-1">
                      Atenção: apenas {formatBrlCents(reverseTarget.lotRemainingCents)} ainda estão disponíveis neste lote. O saldo não ficará negativo; a diferença será registrada em auditoria.
                    </p>
                  )}
                {reverseTarget.canReverseRedemption && (
                  <p className="text-primary font-medium pt-1">
                    O valor será devolvido aos lotes originais (lotes já expirados recebem +7 dias de validade automaticamente).
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="rev-reason">Motivo obrigatório do estorno</Label>
                <Textarea
                  id="rev-reason"
                  rows={3}
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="Ex: Pedido cancelado no caixa / devolução de produto"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTarget(null)}>Cancelar</Button>
            <Button onClick={handleConfirmReverse} disabled={reversing} className="gap-2">
              {reversing && <Spinner className="h-4 w-4" />}
              Confirmar Estorno
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Ajuste Manual */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="bg-card text-card-foreground border-border shadow-2xl z-[60]">
          <DialogHeader>
            <DialogTitle>Ajuste Manual de Cashback</DialogTitle>
            <DialogDescription>
              Crédito ou débito auditado diretamente na carteira de um cliente.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmAdjust} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="adj-cpf">CPF do Cliente</Label>
              <Input
                id="adj-cpf"
                placeholder="000.000.000-00"
                value={adjustCpf}
                onChange={(e) => setAdjustCpf(formatCPF(e.target.value))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={adjustDirection} onValueChange={(v) => setAdjustDirection(v as "credit" | "debit")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="credit">Creditar (+)</SelectItem>
                    <SelectItem value="debit">Debitar (-)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="adj-val">Valor (R$)</Label>
                <Input
                  id="adj-val"
                  placeholder="10,00"
                  value={adjustValue}
                  onChange={(e) => setAdjustValue(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="adj-reason">Justificativa obrigatória</Label>
              <Textarea
                id="adj-reason"
                rows={3}
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Ex: Cortesia por atraso na entrega do pedido #88"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={adjusting} className="gap-2">
                {adjusting && <Spinner className="h-4 w-4" />}
                Aplicar Ajuste
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
