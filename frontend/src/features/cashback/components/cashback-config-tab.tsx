"use client"

import { useEffect, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Calculator, Info, Save, ShieldCheck, Wallet, Trophy } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Spinner } from "@/components/ui/spinner"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  formatBrlCents,
  getCashbackConfig,
  getModulos,
  parseBrlToCents,
  updateCashbackConfig,
  updateModulos,
  type EarnOnRedemptionOrder,
  type HybridEarnMode,
} from "../cashback.api"

export function CashbackConfigTab() {
  const queryClient = useQueryClient()
  const [loading, setLoading] = useState(true)
  const [savingModules, setSavingModules] = useState(false)
  const [savingRules, setSavingRules] = useState(false)

  const [loyaltyEnabled, setLoyaltyEnabled] = useState(true)
  const [cashbackEnabled, setCashbackEnabled] = useState(false)

  const [ratePercent, setRatePercent] = useState("5")
  const [gracePeriodDays, setGracePeriodDays] = useState("0")
  const [expirationDays, setExpirationDays] = useState("45")
  const [minPurchaseReais, setMinPurchaseReais] = useState("0,00")
  const [minRedemptionReais, setMinRedemptionReais] = useState("1,00")
  const [minOrderForRedemptionReais, setMinOrderForRedemptionReais] = useState("0,00")
  const [maxRedemptionPercent, setMaxRedemptionPercent] = useState("30")
  const [earnOnRedemptionOrder, setEarnOnRedemptionOrder] = useState<EarnOnRedemptionOrder>("net_paid_only")
  const [hybridEarnMode, setHybridEarnMode] = useState<HybridEarnMode>("both")
  const [allowCombinedRedemption, setAllowCombinedRedemption] = useState(false)
  const [requirePinEnabled, setRequirePinEnabled] = useState(false)
  const [requirePinAboveReais, setRequirePinAboveReais] = useState("50,00")
  const [expiringReminderDays, setExpiringReminderDays] = useState("7")
  const [regulationNotes, setRegulationNotes] = useState("")

  useEffect(() => {
    async function load() {
      setLoading(true)
      try {
        const [mods, cfg] = await Promise.all([getModulos(), getCashbackConfig()])
        setLoyaltyEnabled(mods.loyaltyEnabled)
        setCashbackEnabled(mods.cashbackEnabled)
        setRatePercent(String(cfg.rateBps / 100))
        setGracePeriodDays(String(cfg.gracePeriodDays))
        setExpirationDays(String(cfg.expirationDays))
        setMinPurchaseReais((cfg.minPurchaseCents / 100).toFixed(2).replace(".", ","))
        setMinRedemptionReais((cfg.minRedemptionCents / 100).toFixed(2).replace(".", ","))
        setMinOrderForRedemptionReais((cfg.minOrderForRedemptionCents / 100).toFixed(2).replace(".", ","))
        setMaxRedemptionPercent(String(cfg.maxRedemptionPercentBps / 100))
        setEarnOnRedemptionOrder(cfg.earnOnRedemptionOrder)
        setHybridEarnMode(cfg.hybridEarnMode)
        setAllowCombinedRedemption(cfg.allowCombinedRedemption)
        setRequirePinEnabled(cfg.requirePinAboveCents !== null)
        setRequirePinAboveReais(
          cfg.requirePinAboveCents ? (cfg.requirePinAboveCents / 100).toFixed(2).replace(".", ",") : "50,00"
        )
        setExpiringReminderDays(String(cfg.expiringReminderDays))
        setRegulationNotes(cfg.regulationNotes || "")
      } catch (err: any) {
        toast.error(err?.message || "Erro ao carregar configurações de programas e cashback.")
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const modeBadge = (() => {
    if (loyaltyEnabled && cashbackEnabled) {
      return { label: "Modo Híbrido (Pontos + Cashback)", className: "bg-primary/10 text-primary border-primary/20" }
    }
    if (cashbackEnabled) {
      return { label: "Somente Cashback", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20" }
    }
    if (loyaltyEnabled) {
      return { label: "Somente Pontos", className: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20" }
    }
    return { label: "Somente Cadastro (CRM)", className: "bg-muted text-muted-foreground border-border" }
  })()

  const handleSaveModules = async () => {
    setSavingModules(true)
    try {
      await updateModulos({ loyaltyEnabled, cashbackEnabled })
      await queryClient.invalidateQueries({ queryKey: ["auth-profile"] })
      toast.success("Módulos atualizados! O menu lateral foi ajustado.")
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível atualizar os módulos.")
    } finally {
      setSavingModules(false)
    }
  }

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault()
    const rateBps = Math.round(Number(ratePercent.replace(",", ".")) * 100)
    const maxRedemptionPercentBps = Math.round(Number(maxRedemptionPercent.replace(",", ".")) * 100)

    if (!Number.isFinite(rateBps) || rateBps < 10 || rateBps > 5000) {
      toast.error("A taxa de cashback deve estar entre 0,1% e 50%.")
      return
    }
    if (!Number.isFinite(maxRedemptionPercentBps) || maxRedemptionPercentBps < 500 || maxRedemptionPercentBps > 10000) {
      toast.error("O teto máximo de abatimento deve estar entre 5% e 100%.")
      return
    }

    setSavingRules(true)
    try {
      await updateCashbackConfig({
        rateBps,
        minPurchaseCents: parseBrlToCents(minPurchaseReais),
        gracePeriodDays: Math.max(0, Math.min(30, Number(gracePeriodDays) || 0)),
        expirationDays: Math.max(7, Math.min(365, Number(expirationDays) || 45)),
        minRedemptionCents: parseBrlToCents(minRedemptionReais),
        minOrderForRedemptionCents: parseBrlToCents(minOrderForRedemptionReais),
        maxRedemptionPercentBps,
        earnOnRedemptionOrder,
        hybridEarnMode,
        allowCombinedRedemption,
        requirePinAboveCents: requirePinEnabled ? Math.max(100, parseBrlToCents(requirePinAboveReais)) : null,
        expiringReminderDays: Math.max(1, Math.min(30, Number(expiringReminderDays) || 7)),
        regulationNotes: regulationNotes.trim() || null,
      })
      toast.success("Regras de cashback salvas com sucesso!")
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar regras de cashback.")
    } finally {
      setSavingRules(false)
    }
  }

  // Simulador ao vivo
  const simRateBps = Math.max(0, Math.round((Number(ratePercent.replace(",", ".")) || 0) * 100))
  const simCapBps = Math.max(0, Math.round((Number(maxRedemptionPercent.replace(",", ".")) || 0) * 100))
  const simFirstOrderCents = 10000 // R$ 100,00
  const simFirstCashback = Math.floor((simFirstOrderCents * simRateBps) / 10000)
  const simReturnOrderCents = 8000 // R$ 80,00
  const simReturnCap = Math.floor((simReturnOrderCents * simCapBps) / 10000)
  const simUsedCents = Math.min(simFirstCashback, simReturnCap)
  const simNetPaidCents = simReturnOrderCents - simUsedCents
  const simSecondEarn =
    earnOnRedemptionOrder === "none"
      ? 0
      : Math.floor((simNetPaidCents * simRateBps) / 10000)

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-7 w-7 text-primary" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Card 1: Módulos Ativos */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-lg">Módulos Ativos no Estabelecimento</CardTitle>
            <CardDescription>
              Ative Pontos, Cashback ou ambos simultaneamente. Desativar um módulo bloqueia apenas novos créditos.
            </CardDescription>
          </div>
          <Badge variant="outline" className={`w-fit font-semibold ${modeBadge.className}`}>
            {modeBadge.label}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-start justify-between gap-4 p-4 rounded-xl border bg-muted/20">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Trophy className="h-4 w-4 text-primary" />
                  Programa de Pontos &amp; Recompensas
                </div>
                <p className="text-xs text-muted-foreground">
                  Clientes acumulam pontos por compra e trocam por prêmios do catálogo.
                </p>
              </div>
              <Switch checked={loyaltyEnabled} onCheckedChange={setLoyaltyEnabled} />
            </div>

            <div className="flex items-start justify-between gap-4 p-4 rounded-xl border bg-muted/20">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Wallet className="h-4 w-4 text-primary" />
                  Cashback Closed-Loop (R$)
                </div>
                <p className="text-xs text-muted-foreground">
                  Crédito em reais para abater nas próximas compras na própria loja (sem saque/Pix).
                </p>
              </div>
              <Switch checked={cashbackEnabled} onCheckedChange={setCashbackEnabled} />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-300">
            <Info className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              <strong>Conformidade CDC:</strong> ao desativar qualquer módulo, novos créditos param imediatamente, mas saldos válidos já conquistados continuam disponíveis para consulta e resgate até a data de expiração.
            </span>
          </div>

          <div className="flex justify-end">
            <Button onClick={handleSaveModules} disabled={savingModules} className="gap-2">
              {savingModules ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              Salvar Módulos
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Card 2 + 3: Regras + Simulador ao Vivo */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Wallet className="h-5 w-5 text-primary" />
              Regras do Cashback
            </CardTitle>
            <CardDescription>
              Defina o percentual de retorno, validade, limites de resgate e proteção contra efeito corrente.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveRules} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="cb-rate">Percentual de Cashback (%)</Label>
                  <Input
                    id="cb-rate"
                    type="text"
                    inputMode="decimal"
                    value={ratePercent}
                    onChange={(e) => setRatePercent(e.target.value)}
                    placeholder="5"
                  />
                  <p className="text-[11px] text-muted-foreground">Entre 0,1% e 50%</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cb-grace">Carência (dias)</Label>
                  <Input
                    id="cb-grace"
                    type="number"
                    min={0}
                    max={30}
                    value={gracePeriodDays}
                    onChange={(e) => setGracePeriodDays(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">0 = liberado na hora</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cb-exp">Validade (dias)</Label>
                  <Input
                    id="cb-exp"
                    type="number"
                    min={7}
                    max={365}
                    value={expirationDays}
                    onChange={(e) => setExpirationDays(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">Recomendado: 30 a 60 dias</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="cb-min-purchase">Compra mínima p/ ganhar (R$)</Label>
                  <Input
                    id="cb-min-purchase"
                    type="text"
                    value={minPurchaseReais}
                    onChange={(e) => setMinPurchaseReais(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cb-min-redeem">Resgate mínimo (R$)</Label>
                  <Input
                    id="cb-min-redeem"
                    type="text"
                    value={minRedemptionReais}
                    onChange={(e) => setMinRedemptionReais(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cb-max-pct">Teto máximo por compra (%)</Label>
                  <Input
                    id="cb-max-pct"
                    type="text"
                    inputMode="decimal"
                    value={maxRedemptionPercent}
                    onChange={(e) => setMaxRedemptionPercent(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">Ex: 30% protege sua margem</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="cb-min-order-redeem">Pedido mínimo p/ usar cashback (R$)</Label>
                  <Input
                    id="cb-min-order-redeem"
                    type="text"
                    value={minOrderForRedemptionReais}
                    onChange={(e) => setMinOrderForRedemptionReais(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cb-reminder">Avisar antes de vencer (dias)</Label>
                  <Input
                    id="cb-reminder"
                    type="number"
                    min={1}
                    max={30}
                    value={expiringReminderDays}
                    onChange={(e) => setExpiringReminderDays(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Regra Anti-Corrente (em compra com resgate)</Label>
                  <Select
                    value={earnOnRedemptionOrder}
                    onValueChange={(v) => setEarnOnRedemptionOrder(v as EarnOnRedemptionOrder)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="net_paid_only">
                        Gerar somente sobre o valor líquido pago
                      </SelectItem>
                      <SelectItem value="none">
                        Não gerar novo cashback ao resgatar
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Comportamento no Modo Híbrido</Label>
                  <Select
                    value={hybridEarnMode}
                    onValueChange={(v) => setHybridEarnMode(v as HybridEarnMode)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="both">Acumular Pontos + Cashback juntos</SelectItem>
                      <SelectItem value="choose_at_checkout">Operador escolhe 1 benefício no caixa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="rounded-xl border p-4 space-y-3 bg-muted/10">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      Exigir PIN por e-mail em resgates altos
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Envia código de 6 dígitos para o e-mail verificado do cliente antes de liberar o abatimento.
                    </p>
                  </div>
                  <Switch checked={requirePinEnabled} onCheckedChange={setRequirePinEnabled} />
                </div>
                {requirePinEnabled && (
                  <div className="max-w-xs space-y-1.5">
                    <Label htmlFor="cb-pin-above">Exigir PIN a partir de (R$)</Label>
                    <Input
                      id="cb-pin-above"
                      type="text"
                      value={requirePinAboveReais}
                      onChange={(e) => setRequirePinAboveReais(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="cb-notes">Observações do regulamento (exibido ao cliente)</Label>
                <Textarea
                  id="cb-notes"
                  rows={3}
                  value={regulationNotes}
                  onChange={(e) => setRegulationNotes(e.target.value)}
                  placeholder="Ex: Cashback válido somente para consumo no salão ou retirada no balcão."
                />
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={savingRules} className="gap-2">
                  {savingRules ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                  Salvar Regras de Cashback
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Card 3: Simulador ao Vivo */}
        <Card className="h-fit border-primary/20 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Calculator className="h-4 w-4 text-primary" />
              Simulador ao Vivo
            </CardTitle>
            <CardDescription>Veja o impacto financeiro exato no caixa com suas regras atuais.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="rounded-lg bg-background border p-3.5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                1ª Visita — Conta de R$ 100,00
              </p>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Cashback gerado ({(simRateBps / 100).toFixed(1)}%)</span>
                <span className="font-bold text-primary">+{formatBrlCents(simFirstCashback)}</span>
              </div>
            </div>

            <div className="rounded-lg bg-background border p-3.5 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Retorno — Conta de R$ 80,00
              </p>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Teto de abatimento ({(simCapBps / 100).toFixed(0)}%)</span>
                <span className="font-medium">{formatBrlCents(simReturnCap)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Cashback abatido</span>
                <span className="font-bold text-accent">-{formatBrlCents(simUsedCents)}</span>
              </div>
              <div className="flex justify-between border-t pt-1.5">
                <span className="font-medium">Cliente paga no caixa</span>
                <span className="font-black text-foreground">{formatBrlCents(simNetPaidCents)}</span>
              </div>
              <div className="flex justify-between text-xs pt-0.5">
                <span className="text-muted-foreground">Novo cashback gerado</span>
                <span className="font-semibold text-primary">+{formatBrlCents(simSecondEarn)}</span>
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Todos os cálculos da Pontus utilizam <strong>centavos inteiros</strong> e arredondamento conservador para baixo, sem erro de centavos.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
