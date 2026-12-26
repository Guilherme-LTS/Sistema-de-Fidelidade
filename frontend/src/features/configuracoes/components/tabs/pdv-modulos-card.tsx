"use client"

import { useEffect, useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { MonitorSmartphone, Percent, Save } from "lucide-react"
import { toast } from "sonner"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Spinner } from "@/components/ui/spinner"
import { getModulosConfig, updateModulosConfig } from "../../configuracoes.api"

export function PdvModulosCard() {
  const queryClient = useQueryClient()
  const [pdvEnabled, setPdvEnabled] = useState(false)
  const [serviceFeePercent, setServiceFeePercent] = useState("10")

  const query = useQuery({
    queryKey: ["configuracoes", "modulos"],
    queryFn: getModulosConfig,
  })

  useEffect(() => {
    if (query.data) {
      setPdvEnabled(Boolean(query.data.pdvEnabled))
      setServiceFeePercent(String((query.data.defaultServiceFeeBps ?? 1000) / 100).replace(".", ","))
    }
  }, [query.data])

  const mutation = useMutation({
    mutationFn: async () => {
      const parsedPercent = Number(serviceFeePercent.replace(",", "."))
      if (!Number.isFinite(parsedPercent) || parsedPercent < 0 || parsedPercent > 30) {
        throw new Error("A taxa de serviço deve estar entre 0% e 30%.")
      }
      const defaultServiceFeeBps = Math.round(parsedPercent * 100)

      // Busca estado atual para preservar loyaltyEnabled/cashbackEnabled caso tenham sido alterados na outra seção
      const latest = await getModulosConfig()
      return updateModulosConfig({
        loyaltyEnabled: latest.loyaltyEnabled,
        cashbackEnabled: latest.cashbackEnabled,
        pdvEnabled,
        defaultServiceFeeBps,
      })
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(["configuracoes", "modulos"], data)
      await queryClient.invalidateQueries({ queryKey: ["auth-profile"] })
      await queryClient.invalidateQueries({ queryKey: ["auditoria"] })
      toast.success("Configurações do PDV atualizadas! O menu lateral foi ajustado.")
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : "Erro ao salvar configurações do PDV."
      toast.error(message)
    },
  })

  if (query.isLoading) {
    return (
      <Card>
        <CardContent className="flex justify-center py-8">
          <Spinner className="h-6 w-6 text-primary" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-primary/20">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <CardTitle className="text-lg flex items-center gap-2">
            <MonitorSmartphone className="h-5 w-5 text-accent" />
            PDV (Ponto de Venda) &amp; Taxa de Serviço
          </CardTitle>
          <CardDescription>
            Habilite o módulo de frente de caixa, mesas e KDS e defina a taxa de serviço padrão (Lei da Gorjeta).
          </CardDescription>
        </div>
        <Badge
          variant="outline"
          className={
            pdvEnabled
              ? "bg-primary/10 text-primary border-primary/25 font-semibold"
              : "bg-muted text-muted-foreground border-border"
          }
        >
          {pdvEnabled ? "PDV Ativo" : "PDV Inativo"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl border bg-muted/20">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <MonitorSmartphone className="h-4 w-4 text-accent" />
                Módulo PDV (Ponto de Venda)
              </div>
              <p className="text-xs text-muted-foreground">
                Libera o botão <strong>Abrir PDV</strong> no menu e a gestão de cardápio, mesas, KDS e relatórios de venda.
              </p>
            </div>
            <Switch checked={pdvEnabled} onCheckedChange={setPdvEnabled} aria-label="Ativar módulo PDV" />
          </div>

          <div className="p-4 rounded-xl border bg-muted/20 space-y-2">
            <Label htmlFor="pdv-service-fee" className="flex items-center gap-1.5 text-sm font-semibold">
              <Percent className="h-4 w-4 text-primary" />
              Taxa de Serviço Padrão (%)
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="pdv-service-fee"
                type="text"
                inputMode="decimal"
                value={serviceFeePercent}
                onChange={(e) => setServiceFeePercent(e.target.value)}
                placeholder="10"
                className="max-w-[140px] tabular-nums bg-background"
              />
              <span className="text-xs text-muted-foreground">
                Recomendado: 10% (opcional para o cliente no fechamento da mesa).
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="gap-2"
          >
            {mutation.isPending ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            Salvar Configurações do PDV
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
