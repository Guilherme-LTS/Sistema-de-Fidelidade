"use client"

import { useEffect, useState } from "react"
import { TrendingUp, Wallet, Percent, RefreshCcw, CircleDollarSign } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { formatBrlCents, getCashbackMetrics, type CashbackRoiMetrics } from "../cashback.api"

interface Props {
  period: number
}

export function CashbackRoiSection({ period }: Props) {
  const [metrics, setMetrics] = useState<CashbackRoiMetrics | null>(null)

  useEffect(() => {
    let active = true
    getCashbackMetrics(period)
      .then((data) => {
        if (active) setMetrics(data)
      })
      .catch(() => {
        if (active) setMetrics(null)
      })
    return () => {
      active = false
    }
  }, [period])

  if (!metrics) return null

  const healthyRedemption =
    metrics.redemptionRatePercent >= 40 && metrics.redemptionRatePercent <= 60

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            ROI de Cashback ({metrics.periodDays} dias)
          </h2>
        </div>
        <span className="text-xs text-muted-foreground">
          Saldo circulando nas carteiras: <strong className="text-foreground">{formatBrlCents(metrics.circulatingCents)}</strong>
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Receita de Retornos</CardTitle>
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
              <CircleDollarSign className="h-4 w-4 text-primary" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatBrlCents(metrics.returnRevenueCents)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {metrics.redemptionsCount} {metrics.redemptionsCount === 1 ? "pedido" : "pedidos"} com resgate de cashback
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Multiplicador ROI</CardTitle>
            <div className="w-8 h-8 rounded-full bg-emerald-500/10 flex items-center justify-center">
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.roiMultiplier.toFixed(1)}x</div>
            <p className="text-xs text-muted-foreground mt-1">
              Faturamento gerado por R$ 1 resgatado
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Custo Efetivo Real</CardTitle>
            <div className="w-8 h-8 rounded-full bg-accent/15 flex items-center justify-center">
              <Percent className="h-4 w-4 text-accent" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.effectiveCostPercent.toFixed(2)}%</div>
            <p className="text-xs text-muted-foreground mt-1">
              {formatBrlCents(metrics.redeemedCents)} abatidos no período
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Taxa de Resgate Ativo</CardTitle>
            <div className="w-8 h-8 rounded-full bg-blue-500/10 flex items-center justify-center">
              <RefreshCcw className="h-4 w-4 text-blue-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-bold">{metrics.redemptionRatePercent.toFixed(1)}%</span>
              {healthyRedemption && (
                <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                  Saudável
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Meta ideal: 40%–60% (emitido: {formatBrlCents(metrics.issuedCents)})
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
