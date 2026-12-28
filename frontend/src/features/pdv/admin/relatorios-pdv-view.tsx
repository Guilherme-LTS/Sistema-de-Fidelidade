"use client"

import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  Receipt,
  ShieldAlert,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { format, subDays } from "date-fns"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAuth } from "@/lib/auth/auth-context"
import { formatCentsBRL, pdvApi } from "../pdv.api"
import { PdvDisabledCard } from "./pdv-disabled-card"

const CHANNEL_LABELS: Record<string, string> = {
  counter: "Balcão",
  table: "Mesas",
  comanda: "Comandas",
  takeout: "Retirada",
  delivery: "Delivery",
}

const PAYMENT_LABELS: Record<string, string> = {
  cash: "Dinheiro",
  pix_static: "Pix Estático",
  pix_dynamic: "Pix Dinâmico",
  credit_card: "Crédito",
  debit_card: "Débito",
  voucher_meal: "Vale Refeição",
  cashback: "Cashback Pontus",
  store_credit: "Crédito Loja",
  other: "Outros",
}

const CURVE_META: Record<"A" | "B" | "C", string> = {
  A: "bg-primary/15 text-primary border-primary/25",
  B: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700/50",
  C: "bg-muted text-muted-foreground border-border",
}

function toIsoDate(d: Date): string {
  return format(d, "yyyy-MM-dd")
}

export function RelatoriosPdvView() {
  const { user } = useAuth()
  const pdvEnabled = user?.pdv_enabled === true
  const today = useMemo(() => new Date(), [])
  const [from, setFrom] = useState(() => toIsoDate(subDays(today, 29)))
  const [to, setTo] = useState(() => toIsoDate(today))

  const isDateRangeInvalid = Boolean(from && to && from > to)

  const range = useMemo(
    () => ({
      from: from || undefined,
      to: to || undefined,
    }),
    [from, to]
  )

  const queriesEnabled = pdvEnabled && !isDateRangeInvalid

  const summaryQuery = useQuery({
    queryKey: ["pdv", "reports", "summary", range],
    queryFn: () => pdvApi.getReportsSummary(range),
    enabled: queriesEnabled,
  })
  const byHourQuery = useQuery({
    queryKey: ["pdv", "reports", "by-hour", range],
    queryFn: () => pdvApi.getReportsSalesByHour(range),
    enabled: queriesEnabled,
  })
  const loyaltyQuery = useQuery({
    queryKey: ["pdv", "reports", "loyalty", range],
    queryFn: () => pdvApi.getReportsLoyaltyComparison(range),
    enabled: queriesEnabled,
  })
  const abcQuery = useQuery({
    queryKey: ["pdv", "reports", "abc", range],
    queryFn: () => pdvApi.getReportsAbcProducts(range),
    enabled: queriesEnabled,
  })
  const exceptionsQuery = useQuery({
    queryKey: ["pdv", "reports", "exceptions", range],
    queryFn: () => pdvApi.getReportsExceptions(range),
    enabled: queriesEnabled,
  })

  if (user && !pdvEnabled) {
    return <PdvDisabledCard tenantName={user.tenant_name} />
  }

  const hasError =
    summaryQuery.isError ||
    byHourQuery.isError ||
    loyaltyQuery.isError ||
    abcQuery.isError ||
    exceptionsQuery.isError

  const refetchAll = () => {
    void summaryQuery.refetch()
    void byHourQuery.refetch()
    void loyaltyQuery.refetch()
    void abcQuery.refetch()
    void exceptionsQuery.refetch()
  }

  const isLoading =
    !user ||
    summaryQuery.isLoading ||
    byHourQuery.isLoading ||
    loyaltyQuery.isLoading ||
    abcQuery.isLoading ||
    exceptionsQuery.isLoading

  const applyPreset = (days: number) => {
    const end = new Date()
    const start = subDays(end, days - 1)
    setFrom(toIsoDate(start))
    setTo(toIsoDate(end))
  }

  const summary = summaryQuery.data
  const byHourData = (byHourQuery.data ?? []).map((item) => ({
    label: item.label || `${String(item.hour).padStart(2, "0")}h`,
    vendas: Number((item.revenueCents / 100).toFixed(2)),
    pedidos: item.orderCount,
  }))

  const channelData = (summary?.byChannel ?? []).map((item) => ({
    label: CHANNEL_LABELS[item.channel] ?? item.channel,
    valor: Number((item.revenueCents / 100).toFixed(2)),
    pedidos: item.orderCount,
  }))

  const paymentData = (summary?.byPaymentMethod ?? []).map((item) => ({
    method: item.method,
    label: PAYMENT_LABELS[item.method] ?? item.method,
    valor: Number((item.amountCents / 100).toFixed(2)),
    amountCents: item.amountCents,
    count: item.paymentCount,
    isCashback: item.method === "cashback",
  }))

  const loyalty = loyaltyQuery.data
  const loyaltyChartData = loyalty
    ? [
        {
          label: "Clientes Pontus",
          ticket: Number((loyalty.identified.avgTicketCents / 100).toFixed(2)),
          fill: "#006323",
        },
        {
          label: "Avulsos",
          ticket: Number((loyalty.anonymous.avgTicketCents / 100).toFixed(2)),
          fill: "#94A3B8",
        },
      ]
    : []

  const abcProducts = abcQuery.data ?? []
  const exceptions = exceptionsQuery.data

  const totalExceptionsCount =
    (exceptions?.orderCancellations.count ?? 0) +
    (exceptions?.itemVoids.totalCount ?? 0) +
    (exceptions?.discounts.count ?? 0) +
    (exceptions?.refunds.count ?? 0)

  return (
    <div className="space-y-6">
      {/* Filtro de período */}
      <Card>
        <CardContent className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pt-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rep-from" className="text-xs">De</Label>
              <Input
                id="rep-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="w-40 tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rep-to" className="text-xs">Até</Label>
              <Input
                id="rep-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="w-40 tabular-nums"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => applyPreset(1)}>Hoje</Button>
            <Button variant="outline" size="sm" onClick={() => applyPreset(7)}>7 dias</Button>
            <Button variant="outline" size="sm" onClick={() => applyPreset(30)}>30 dias</Button>
          </div>
        </CardContent>
      </Card>

      {isDateRangeInvalid ? (
        <Card className="border-amber-300 bg-amber-50/60 dark:bg-amber-950/20 p-6 text-center space-y-2">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            Período inválido
          </p>
          <p className="text-xs text-amber-800/90 dark:text-amber-300">
            A data inicial (&quot;De&quot;) não pode ser posterior à data final (&quot;Até&quot;). Ajuste o filtro acima para visualizar os relatórios.
          </p>
        </Card>
      ) : hasError ? (
        <Card className="border-destructive/30 p-8 text-center space-y-3">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-destructive">
            Não foi possível carregar os relatórios do período.
          </p>
          <p className="text-xs text-muted-foreground">
            Verifique sua conexão e tente novamente.
          </p>
          <Button variant="outline" size="sm" onClick={refetchAll}>
            Tentar novamente
          </Button>
        </Card>
      ) : isLoading ? (
        <div className="flex h-64 items-center justify-center">
          <Spinner className="h-8 w-8 text-primary" />
        </div>
      ) : (
        <>
          {/* KPIs principais */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">Faturamento Total</CardTitle>
                <Banknote className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <p className="font-heading text-2xl font-bold tabular-nums text-[#0D1F16] dark:text-foreground">
                  {formatCentsBRL(summary?.netRevenueCents ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                  Bruto: {formatCentsBRL(summary?.grossRevenueCents ?? 0)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">Pedidos Pagos</CardTitle>
                <Receipt className="h-4 w-4 text-secondary" />
              </CardHeader>
              <CardContent>
                <p className="font-heading text-2xl font-bold tabular-nums">
                  {(summary?.orderCount ?? 0).toLocaleString("pt-BR")}
                </p>
                <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                  Descontos: {formatCentsBRL(summary?.discountCents ?? 0)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">Ticket Médio</CardTitle>
                <TrendingUp className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <p className="font-heading text-2xl font-bold tabular-nums">
                  {formatCentsBRL(summary?.avgTicketCents ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                  Taxa de serviço: {formatCentsBRL(summary?.serviceFeeCents ?? 0)}
                </p>
              </CardContent>
            </Card>

            <Card className="border-accent/30 bg-orange-50/40 dark:bg-orange-950/15">
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">Cashback Resgatado</CardTitle>
                <Wallet className="h-4 w-4 text-accent" />
              </CardHeader>
              <CardContent>
                <p className="font-heading text-2xl font-bold text-accent tabular-nums">
                  {formatCentsBRL(summary?.totalCashbackRedeemedCents ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Separado do recebimento financeiro
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Gráficos: Vendas por Hora + Canal */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-primary" />
                  Vendas por Hora
                </CardTitle>
                <CardDescription>Identifique seus horários de pico no balcão e no salão.</CardDescription>
              </CardHeader>
              <CardContent className="h-[280px]">
                {byHourData.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    Sem vendas no período selecionado.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byHourData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D1E3D8" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `R$${v}`} />
                      <Tooltip
                        formatter={(value: number) => [
                          `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                          "Receita",
                        ]}
                      />
                      <Bar dataKey="vendas" fill="#006323" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Vendas por Canal</CardTitle>
                <CardDescription>Comparativo entre Balcão, Mesas, Comandas, Retirada e Delivery.</CardDescription>
              </CardHeader>
              <CardContent className="h-[280px]">
                {channelData.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    Sem vendas no período selecionado.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={channelData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D1E3D8" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `R$${v}`} />
                      <Tooltip
                        formatter={(value: number) => [
                          `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                          "Receita",
                        ]}
                      />
                      <Bar dataKey="valor" fill="#2E9B4F" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Meios de Pagamento (Cashback separado) + Comparativo Pontus vs Avulsos */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Meios de Pagamento</CardTitle>
                <CardDescription>
                  Cashback Pontus aparece destacado separadamente de dinheiro/cartões/Pix.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {paymentData.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">Sem pagamentos no período.</p>
                ) : (
                  <>
                    <div className="h-[210px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={paymentData} layout="vertical" margin={{ left: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#D1E3D8" horizontal={false} />
                          <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `R$${v}`} />
                          <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={110} />
                          <Tooltip
                            formatter={(value: number) => [
                              `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                              "Total",
                            ]}
                          />
                          <Bar dataKey="valor" radius={[0, 6, 6, 0]}>
                            {paymentData.map((entry) => (
                              <Cell key={entry.method} fill={entry.isCashback ? "#E8762C" : "#006323"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 border-t pt-3">
                      {paymentData.map((item) => (
                        <div key={item.method} className="flex items-center justify-between text-sm">
                          <span className={item.isCashback ? "font-semibold text-accent" : "text-foreground"}>
                            {item.label} <span className="text-xs text-muted-foreground">({item.count}x)</span>
                          </span>
                          <span className={`font-semibold tabular-nums ${item.isCashback ? "text-accent" : ""}`}>
                            {formatCentsBRL(item.amountCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="border-primary/20">
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" />
                    Clientes Pontus vs Avulsos
                  </CardTitle>
                  <CardDescription>Impacto real da fidelidade no ticket médio do seu PDV.</CardDescription>
                </div>
                {loyalty && (
                  <Badge className="bg-primary text-primary-foreground tabular-nums">
                    {loyalty.avgTicketLiftPercent >= 0 ? "+" : ""}
                    {loyalty.avgTicketLiftPercent.toFixed(1)}% ticket
                  </Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {!loyalty ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">Sem dados comparativos.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-[#F4FAF6] dark:bg-primary/10 border border-primary/20 p-3.5">
                        <p className="text-xs font-medium text-primary">Identificados (Pontus)</p>
                        <p className="font-heading text-xl font-bold tabular-nums mt-1">
                          {formatCentsBRL(loyalty.identified.avgTicketCents)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                          {loyalty.identified.orderCount} pedidos · {formatCentsBRL(loyalty.identified.revenueCents)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-muted/40 border p-3.5">
                        <p className="text-xs font-medium text-muted-foreground">Clientes Avulsos</p>
                        <p className="font-heading text-xl font-bold tabular-nums mt-1">
                          {formatCentsBRL(loyalty.anonymous.avgTicketCents)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                          {loyalty.anonymous.orderCount} pedidos · {formatCentsBRL(loyalty.anonymous.revenueCents)}
                        </p>
                      </div>
                    </div>
                    <div className="h-[190px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={loyaltyChartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#D1E3D8" vertical={false} />
                          <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `R$${v}`} />
                          <Tooltip
                            formatter={(value: number) => [
                              `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
                              "Ticket médio",
                            ]}
                          />
                          <Bar dataKey="ticket" radius={[8, 8, 0, 0]}>
                            {loyaltyChartData.map((entry) => (
                              <Cell key={entry.label} fill={entry.fill} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Taxa de identificação no caixa: <strong className="text-foreground">{loyalty.identified.orderSharePercent.toFixed(1)}%</strong>
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Curva ABC 80/20 */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Curva ABC de Produtos (80/20)</CardTitle>
              <CardDescription>
                Classe A representa até 80% do faturamento; foque disponibilidade e estoque nesses itens.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead>Produto</TableHead>
                      <TableHead className="text-right">Qtd.</TableHead>
                      <TableHead className="text-right">Receita</TableHead>
                      <TableHead className="text-right">% Part.</TableHead>
                      <TableHead className="text-right">% Acum.</TableHead>
                      <TableHead className="text-center">Curva</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {abcProducts.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                          Nenhum item vendido no período.
                        </TableCell>
                      </TableRow>
                    ) : (
                      abcProducts.map((p, idx) => (
                        <TableRow key={`${p.productId ?? p.productName}-${idx}`}>
                          <TableCell className="font-medium">{p.productName}</TableCell>
                          <TableCell className="text-right tabular-nums">{p.quantityFormatted}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatCentsBRL(p.revenueCents)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{p.sharePercent.toFixed(1)}%</TableCell>
                          <TableCell className="text-right tabular-nums">{p.cumulativeSharePercent.toFixed(1)}%</TableCell>
                          <TableCell className="text-center">
                            <Badge variant="outline" className={CURVE_META[p.abcClass]}>
                              {p.abcClass}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* Exceções Antifraude */}
          <Card className="border-amber-200 dark:border-amber-900/50">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-accent" />
                  Exceções Antifraude
                </CardTitle>
                <CardDescription>
                  Cancelamentos, descontos manuais, quebras de caixa e sangrias do período.
                </CardDescription>
              </div>
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/40 dark:text-amber-300 tabular-nums">
                {totalExceptionsCount} evento(s)
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-lg border p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                    Pedidos Cancelados
                  </p>
                  <p className="font-heading text-xl font-bold tabular-nums text-destructive">
                    {formatCentsBRL(exceptions?.orderCancellations.totalCents ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {exceptions?.orderCancellations.count ?? 0} pedido(s) · {(exceptions?.orderCancellations.percentOfGrossRevenue ?? 0).toFixed(1)}% do bruto
                  </p>
                </div>

                <div className="rounded-lg border p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Itens Cancelados (Pós-Cozinha)</p>
                  <p className="font-heading text-xl font-bold tabular-nums text-accent">
                    {formatCentsBRL(exceptions?.itemVoids.postKitchenCents ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {exceptions?.itemVoids.postKitchenCount ?? 0} pós-KDS · {exceptions?.itemVoids.wasProducedCount ?? 0} já produzidos ({formatCentsBRL(exceptions?.itemVoids.wasProducedCents ?? 0)})
                  </p>
                </div>

                <div className="rounded-lg border p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Descontos Concedidos</p>
                  <p className="font-heading text-xl font-bold tabular-nums text-accent">
                    {formatCentsBRL(exceptions?.discounts.totalCents ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {exceptions?.discounts.count ?? 0} pedido(s) · {(exceptions?.discounts.percentOfGrossRevenue ?? 0).toFixed(1)}% do bruto
                  </p>
                </div>

                <div className="rounded-lg border p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Estornos Registrados</p>
                  <p className="font-heading text-xl font-bold tabular-nums">
                    {formatCentsBRL(exceptions?.refunds.totalCents ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {exceptions?.refunds.count ?? 0} estorno(s) · {(exceptions?.refunds.percentOfGrossRevenue ?? 0).toFixed(1)}% do bruto
                  </p>
                </div>
              </div>

              {(exceptions?.cashVariances || exceptions?.cashOutflows) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {exceptions?.cashVariances && (
                    <div className="rounded-lg border p-4 space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Quebras / Sobras de Caixa</p>
                      <p
                        className={`font-heading text-xl font-bold tabular-nums ${
                          exceptions.cashVariances.netVarianceCents < 0
                            ? "text-destructive"
                            : exceptions.cashVariances.netVarianceCents > 0
                              ? "text-primary"
                              : ""
                        }`}
                      >
                        {formatCentsBRL(exceptions.cashVariances.netVarianceCents)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Quebras: {exceptions.cashVariances.shortageCount}x ({formatCentsBRL(exceptions.cashVariances.shortageCents)}) · Sobras: {exceptions.cashVariances.overageCount}x ({formatCentsBRL(exceptions.cashVariances.overageCents)})
                      </p>
                    </div>
                  )}

                  {exceptions?.cashOutflows && (
                    <div className="rounded-lg border p-4 space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Sangrias e Despesas</p>
                      <p className="font-heading text-xl font-bold tabular-nums text-accent">
                        {formatCentsBRL(exceptions.cashOutflows.totalOutflowCents)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Sangrias: {exceptions.cashOutflows.bleedCount}x ({formatCentsBRL(exceptions.cashOutflows.bleedCents)}) · Despesas: {exceptions.cashOutflows.expenseCount}x ({formatCentsBRL(exceptions.cashOutflows.expenseCents)})
                      </p>
                    </div>
                  )}
                </div>
              )}

              {(exceptions?.byOperator.length ?? 0) > 0 && (
                <div className="rounded-lg border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>Operador / Supervisor</TableHead>
                        <TableHead className="text-right">Pedidos Canc.</TableHead>
                        <TableHead className="text-right">Itens Canc.</TableHead>
                        <TableHead className="text-right">Descontos</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {exceptions!.byOperator.map((op) => (
                        <TableRow key={op.actorId}>
                          <TableCell className="font-medium">{op.actorName}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {op.ordersCanceledCount}x ({formatCentsBRL(op.ordersCanceledCents)})
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {op.itemsCanceledCount}x ({formatCentsBRL(op.itemsCanceledCents)})
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {op.discountsAppliedCount}x ({formatCentsBRL(op.discountsAppliedCents)})
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
