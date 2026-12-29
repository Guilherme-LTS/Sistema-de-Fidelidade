"use client"

import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { toast } from "sonner"
import { Search, Star, Gift, Wallet } from "lucide-react"
import { formatBrlCents } from "@/features/cashback/cashback.api"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Card, CardContent } from "@/components/ui/card"
import { formatCPF, isValidCPF } from "@/lib/masks"
import { checkPointsForTenant, QuickCheckTenantResult } from "../consumer.api"
import { formatPoints, getPointName } from "@/lib/utils"
import { QuickContactCaptureCard } from "@/features/captacao/components/quick-contact-capture-card"

const searchSchema = z.object({
  cpf: z.string()
    .min(1, "CPF é obrigatório.")
    .refine((val) => isValidCPF(val), {
      message: "CPF inválido. Verifique os números digitados.",
    }),
})

type SearchFormValues = z.infer<typeof searchSchema>

interface QuickCheckPanelProps {
  tenantSlug: string
  onSwitchToLogin?: () => void
}

export function QuickCheckPanel({ tenantSlug, onSwitchToLogin }: QuickCheckPanelProps) {
  const [loading, setLoading] = useState(false)
  const [searchedCpf, setSearchedCpf] = useState("")
  const [tenantResult, setTenantResult] = useState<QuickCheckTenantResult | null>(null)
  const form = useForm<SearchFormValues>({
    resolver: zodResolver(searchSchema),
    defaultValues: { cpf: "" },
  })

  const fetchLookup = async (cleanCpf: string) => {
    setTenantResult(await checkPointsForTenant(tenantSlug, cleanCpf))
  }

  const refreshLookup = async () => {
    if (!searchedCpf) return
    try {
      await fetchLookup(searchedCpf)
    } catch {
      // Silencioso no refresh automático pós-bônus
    }
  }

  const onSubmit = async (values: SearchFormValues) => {
    setLoading(true)
    setTenantResult(null)
    
    try {
      const cleanCpf = values.cpf.replace(/\D/g, '')
      setSearchedCpf(cleanCpf)
      await fetchLookup(cleanCpf)
    } catch (err: any) {
      const msg = err.response?.data?.error?.message || err.response?.data?.message || err.message || "Erro ao consultar CPF."
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  if (tenantResult) {
    const tenantPointName = getPointName(tenantResult.tenant?.pointName)
    const unachievableRewards = tenantResult.rewards
      .filter(r => r.pointsCost > tenantResult.points)
      .sort((a, b) => a.pointsCost - b.pointsCost)
    
    const nextReward = unachievableRewards[0] || null
    const semSaldo =
      tenantResult.points === 0 && !tenantResult.cashback?.availableCents && !tenantResult.cashback?.pendingCents

    return (
      <div className="space-y-6 animate-fade-in">
        <div className="text-center space-y-1">
          <h2 className="text-xl font-bold">Seu saldo</h2>
          <p className="text-muted-foreground text-sm">CPF {formatCPF(searchedCpf)}</p>
          {semSaldo && (
            <p className="text-sm text-muted-foreground" role="status">
              Não há saldo disponível para este CPF nesta loja. Já comprou aqui? Confira os números ou fale com o caixa.
            </p>
          )}
        </div>

        {(() => {
          const showLoyalty = tenantResult.tenant?.loyaltyEnabled !== false || tenantResult.points > 0
          const cbAvail = tenantResult.cashback?.availableCents ?? 0
          const cbPending = tenantResult.cashback?.pendingCents ?? 0
          const showCashback = tenantResult.tenant?.cashbackEnabled === true || cbAvail > 0 || cbPending > 0
          return (
            <div className="space-y-3">
              {showCashback && (
                <Card className="bg-emerald-500/5 border-emerald-500/20 shadow-none">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                        <Wallet className="h-3.5 w-3.5 text-primary" /> Cashback Disponível
                      </p>
                      <p className="text-3xl font-bold text-primary">
                        {formatBrlCents(cbAvail)}
                      </p>
                      {cbPending > 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          +{formatBrlCents(cbPending)} pendente
                        </p>
                      )}
                    </div>
                    {tenantResult.cashback && (
                      <div className="text-right text-xs text-muted-foreground">
                        <p className="font-semibold text-foreground">{(tenantResult.cashback.rateBps / 100).toFixed(1)}% de volta</p>
                        <p>Até {(tenantResult.cashback.maxRedemptionPercentBps / 100).toFixed(0)}% da conta</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {showLoyalty && (
                <Card className="bg-primary/5 border-primary/20 shadow-none">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Saldo Atual</p>
                      <p className="text-3xl font-bold text-primary flex items-center gap-2">
                        {tenantResult.points} <Star className="h-5 w-5 fill-primary text-primary" />
                      </p>
                    </div>
                    {nextReward && (
                      <div className="text-right max-w-[120px]">
                        <p className="text-xs text-muted-foreground">Faltam <strong className="text-foreground">{formatPoints(nextReward.pointsCost - tenantResult.points, tenantPointName)}</strong> para:</p>
                        <p className="text-xs font-semibold truncate" title={nextReward.name}>{nextReward.name}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )
        })()}

        {tenantResult.tenant?.loyaltyEnabled !== false && tenantResult.rewards.length > 0 && (
          <div className="space-y-3">
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <Gift className="h-4 w-4" /> Prêmios da loja
            </h3>
            {tenantResult.rewards.some((reward) => tenantResult.points >= reward.pointsCost) && (
              <p className="text-sm text-muted-foreground">Para trocar, informe seu CPF no caixa da loja.</p>
            )}
            <div className="grid gap-2 animate-in fade-in duration-300">
              {tenantResult.rewards.map(reward => {
                const percent = Math.min(100, Math.round((tenantResult.points / reward.pointsCost) * 100));
                const isRedeemable = tenantResult.points >= reward.pointsCost;
                
                return (
                  <div key={reward.id} className="relative overflow-hidden rounded-lg border bg-card p-3 shadow-sm transition-all hover:bg-muted/20">
                    <div className="flex items-center gap-3">
                      {/* Imagem ou Ícone */}
                      {reward.imageUrl ? (
                        <div className="w-10 h-10 shrink-0 rounded-md overflow-hidden bg-background border flex items-center justify-center">
                          <img src={reward.imageUrl} alt={reward.name} className="w-full h-full object-contain" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 shrink-0 rounded-md bg-primary/10 flex items-center justify-center">
                          <Gift className="w-5 h-5 text-primary" />
                        </div>
                      )}
                      
                      {/* Detalhes */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate" title={reward.name}>
                          {reward.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatPoints(reward.pointsCost, tenantPointName)}
                        </p>
                      </div>
                      
                      {/* Status Status Text (Right) */}
                      <div className="text-right shrink-0">
                        <p className={`text-[11px] font-semibold ${isRedeemable ? "text-emerald-500" : "text-muted-foreground"}`}>
                          {isRedeemable ? "Pronto para resgatar!" : `Faltam ${formatPoints(reward.pointsCost - tenantResult.points, tenantPointName)}`}
                        </p>
                      </div>
                    </div>
                    
                    {/* Barra de Progresso Animada e com Melhor Contraste */}
                    <ProgressBar percent={percent} isRedeemable={isRedeemable} />
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {searchedCpf && (
          <QuickContactCaptureCard
            key={`${tenantSlug}-${searchedCpf}`}
            tenantSlug={tenantSlug}
            cpf={searchedCpf}
            pointName={tenantPointName}
            bonusOffers={tenantResult.bonusOffers}
            onBonusAwarded={refreshLookup}
          />
        )}

        <div className="pt-4 border-t border-border flex flex-col gap-2">
          {onSwitchToLogin && (
            <Button onClick={onSwitchToLogin} className="w-full">
              Entrar na minha conta
            </Button>
          )}
          <Button variant="ghost" onClick={() => setTenantResult(null)} className="w-full text-xs">
            Fazer nova consulta
          </Button>
        </div>
      </div>
    )
  }

  // Estado Inicial: Formulário de Busca
  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <div className="text-center mb-6">
        <h3 className="font-semibold text-lg">Consulta Rápida</h3>
        <p className="text-sm text-muted-foreground">Veja seu saldo nesta loja usando apenas o CPF.</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="search-cpf">Seu CPF</Label>
        <Input
          id="search-cpf"
          placeholder="000.000.000-00"
          type="tel"
          className="h-12 text-center text-lg tracking-wider"
          {...form.register("cpf", {
            onChange: (e) => {
              e.target.value = formatCPF(e.target.value)
            }
          })}
        />
        {form.formState.errors.cpf && (
          <p className="text-xs text-destructive text-center mt-1">{form.formState.errors.cpf.message}</p>
        )}
      </div>

      <Button type="submit" className="w-full h-12 text-md mt-2" disabled={loading}>
        {loading ? <Spinner className="mr-2" /> : (
          <><Search className="mr-2 h-4 w-4" /> Consultar saldo</>
        )}
      </Button>
    </form>
  )
}

function ProgressBar({ percent, isRedeemable }: { percent: number; isRedeemable: boolean }) {
  // In remove the width state animation, as the user didn't want the bar to fill up
  // "Não quero que a barra fique aumentando e diminuindo o percentual. O progresso continua representando o valor real"
  return (
    <div className="mt-3 relative h-4 w-full rounded-full bg-muted overflow-hidden border border-border/50">
      <div 
        className={`absolute left-0 top-0 h-full ${isRedeemable ? 'bg-emerald-700' : 'bg-emerald-400'}`}
        style={{ width: `${percent}%` }}
      >
        {/* Padrão listrado com animação contínua (barber pole) */}
        {!isRedeemable && percent > 0 && (
          <div 
            className="absolute inset-0 opacity-45 animate-barberpole" 
            style={{ 
              backgroundImage: 'linear-gradient(45deg, rgba(255,255,255,0.45) 25%, transparent 25%, transparent 50%, rgba(255,255,255,0.45) 50%, rgba(255,255,255,0.45) 75%, transparent 75%, transparent)', 
              backgroundSize: '0.6rem 0.6rem' 
            }} 
          />
        )}
      </div>
      <div className="absolute inset-0 flex items-center px-2">
        <span 
          className="text-[10px] font-black text-white tracking-wide" 
          style={{ 
            textShadow: '0px 1px 2px rgba(0,0,0,0.8), 0px 0px 1px rgba(0,0,0,0.5)',
            WebkitTextStroke: '0.5px rgba(0,0,0,0.3)'
          }}
        >
          {percent}%
        </span>
      </div>
    </div>
  )
}
