"use client"

import { AlertTriangle, Bell, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Skeleton } from "@/components/ui/skeleton"
import { useConsumerNotificationPreferences } from "../hooks/use-notificacoes"
import type { ConsumerNotificationPreferences } from "../notificacoes.api"

export function ConsumerPreferencesCard() {
  const { query, mutation } = useConsumerNotificationPreferences(true)
  const prefs = query.data

  const handleToggle = (field: keyof ConsumerNotificationPreferences, value: boolean) => {
    if (!prefs) return
    mutation.mutate({
      ...prefs,
      [field]: value,
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-primary" />
          Preferências de Notificações
        </CardTitle>
        <CardDescription>
          Escolha como e quando deseja receber avisos dos estabelecimentos parceiros (LGPD).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isError ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-center space-y-3">
            <AlertTriangle className="w-6 h-6 text-destructive mx-auto" />
            <p className="text-xs text-muted-foreground">
              Não foi possível carregar suas preferências de notificação.
            </p>
            <Button variant="outline" size="sm" onClick={() => query.refetch()}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Tentar novamente
            </Button>
          </div>
        ) : query.isLoading || !prefs ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5 bg-card shadow-sm">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Notificações no Painel (In-App)</Label>
                <p className="text-xs text-muted-foreground">
                  Exibir avisos no sininho do seu portal quando acumular pontos ou receber novidades.
                </p>
              </div>
              <Switch
                checked={prefs.inAppEnabled}
                disabled={mutation.isPending}
                onCheckedChange={(v) => handleToggle("inAppEnabled", v)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5 bg-card shadow-sm">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">E-mail de Pontos Ganhos</Label>
                <p className="text-xs text-muted-foreground">
                  Receba um comprovante por e-mail sempre que ganhar novos pontos no caixa.
                </p>
              </div>
              <Switch
                checked={prefs.emailPointsEarned}
                disabled={mutation.isPending}
                onCheckedChange={(v) => handleToggle("emailPointsEarned", v)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5 bg-card shadow-sm">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">E-mail de Prêmios Desbloqueados e Resgates</Label>
                <p className="text-xs text-muted-foreground">
                  Seja avisado assim que atingir pontos suficientes para um prêmio ou confirmar um resgate.
                </p>
              </div>
              <Switch
                checked={prefs.emailRewardUnlocked && prefs.emailRewardRedeemed}
                disabled={mutation.isPending}
                onCheckedChange={(v) => {
                  mutation.mutate({
                    ...prefs,
                    emailRewardUnlocked: v,
                    emailRewardRedeemed: v,
                  })
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5 bg-card shadow-sm">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Aviso de Expiração de Pontos</Label>
                <p className="text-xs text-muted-foreground">
                  Receba lembretes por e-mail antes dos seus pontos vencerem para não perder benefícios.
                </p>
              </div>
              <Switch
                checked={prefs.emailPointsExpiring}
                disabled={mutation.isPending}
                onCheckedChange={(v) => handleToggle("emailPointsExpiring", v)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5 bg-card shadow-sm">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Promoções e Campanhas</Label>
                <p className="text-xs text-muted-foreground">
                  Receba ofertas especiais e comunicados personalizados dos estabelecimentos que você frequenta.
                </p>
              </div>
              <Switch
                checked={prefs.emailPromotions}
                disabled={mutation.isPending}
                onCheckedChange={(v) => handleToggle("emailPromotions", v)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3.5 bg-card shadow-sm">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Alertas e Novidades via WhatsApp / SMS</Label>
                <p className="text-xs text-muted-foreground">
                  Autorize ou revogue a qualquer momento o recebimento de avisos e promoções no seu celular (LGPD). Mantenha seu telefone preenchido nos dados do perfil acima.
                </p>
              </div>
              <Switch
                checked={Boolean(prefs.whatsappOptIn)}
                disabled={mutation.isPending}
                onCheckedChange={(v) => {
                  mutation.mutate({
                    ...prefs,
                    whatsappOptIn: v,
                    smsOptIn: v,
                  })
                }}
              />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
