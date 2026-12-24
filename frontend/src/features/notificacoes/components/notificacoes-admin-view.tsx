"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import {
  Bell,
  Mail,
  Send,
  Sparkles,
  Trophy,
  Gift,
  Clock,
  Users,
  Save,
  CheckCircle2,
  FlaskConical,
  Megaphone,
  MessageCircle,
  AlertTriangle,
  RefreshCw,
} from "lucide-react"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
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
import { Spinner } from "@/components/ui/spinner"
import { useAuth } from "@/lib/auth/auth-context"
import { getPointName } from "@/lib/utils"
import {
  useTenantNotificationConfig,
  useNotificationSegments,
  useNotificationCampaigns,
  useSendNotificationTestEmail,
} from "../hooks/use-notificacoes"
import type {
  NotificationSegment,
  TenantNotificationConfig,
} from "../notificacoes.api"

const SEGMENT_OPTIONS: Array<{
  value: NotificationSegment
  label: string
  description: string
}> = [
  {
    value: "all",
    label: "Todos os clientes",
    description: "Toda a base ativa do estabelecimento",
  },
  {
    value: "with_points",
    label: "Com saldo disponível",
    description: "Clientes que possuem pontos ativos para resgatar",
  },
  {
    value: "active_30d",
    label: "Ativos (últimos 30 dias)",
    description: "Clientes que pontuaram recentemente",
  },
  {
    value: "inactive_30d",
    label: "Inativos (30+ dias)",
    description: "Ideal para campanhas de reativação",
  },
]

const SEGMENT_LABELS: Record<NotificationSegment, string> = {
  all: "Todos os clientes",
  with_points: "Com saldo disponível",
  active_30d: "Ativos (30d)",
  inactive_30d: "Inativos (30d+)",
}

function previewTemplate(
  text: string,
  restaurantName: string,
  pointName: string
): string {
  return text
    .replace(/\{\{\s*nome\s*\}\}/gi, "Maria")
    .replace(/\{\{\s*pontos\s*\}\}/gi, "25")
    .replace(/\{\{\s*saldo\s*\}\}/gi, "120")
    .replace(/\{\{\s*moeda\s*\}\}/gi, pointName.toLowerCase())
    .replace(/\{\{\s*restaurante\s*\}\}/gi, restaurantName)
    .replace(/\{\{\s*premio\s*\}\}/gi, "Sobremesa Especial")
    .replace(/\{\{\s*dias\s*\}\}/gi, "7")
}

export function NotificacoesAdminView() {
  const { user } = useAuth()
  const restaurantName = user?.tenant_name || "Seu Restaurante"
  const pointName = getPointName(user?.point_name)

  const tenantId = user?.tenant_id
  const { query: configQuery, mutation: saveConfigMutation } = useTenantNotificationConfig(tenantId)
  const segmentsQuery = useNotificationSegments(tenantId)
  const { query: campaignsQuery, sendMutation: sendCampaignMutation } = useNotificationCampaigns(tenantId)
  const testEmailMutation = useSendNotificationTestEmail()

  const [config, setConfig] = useState<TenantNotificationConfig | null>(null)

  // Estado da campanha personalizada
  const [campaignTitle, setCampaignTitle] = useState("")
  const [campaignMessage, setCampaignMessage] = useState("")
  const [campaignSegment, setCampaignSegment] = useState<NotificationSegment>("all")
  const [campaignSendEmail, setCampaignSendEmail] = useState(true)
  const [campaignCtaLabel, setCampaignCtaLabel] = useState("Ver meus pontos")
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    setConfig(null)
  }, [tenantId])

  useEffect(() => {
    if (configQuery.data) {
      setConfig(configQuery.data)
    }
  }, [configQuery.data, tenantId])

  const handleSaveConfig = () => {
    if (!config) return
    saveConfigMutation.mutate(config)
  }

  const handleConfirmSendCampaign = () => {
    setConfirmOpen(false)
    sendCampaignMutation.mutate(
      {
        title: campaignTitle.trim(),
        message: campaignMessage.trim(),
        segment: campaignSegment,
        sendEmail: campaignSendEmail,
        ctaLabel: campaignCtaLabel.trim() || null,
      },
      {
        onSuccess: () => {
          setCampaignTitle("")
          setCampaignMessage("")
        },
      }
    )
  }

  const selectedSegmentCount = segmentsQuery.data ? segmentsQuery.data[campaignSegment] : 0
  const canSubmitCampaign =
    campaignTitle.trim().length >= 3 &&
    campaignMessage.trim().length >= 5 &&
    selectedSegmentCount > 0 &&
    !sendCampaignMutation.isPending

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Bell className="w-7 h-7 text-primary" />
            Notificações Personalizadas
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Personalize mensagens automáticas de fidelidade e envie campanhas segmentadas no painel e por e-mail.
          </p>
        </div>
      </div>

      <Tabs defaultValue="automaticas" className="space-y-6">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="automaticas" className="gap-2">
            <Sparkles className="w-4 h-4" />
            Automáticas & Templates
          </TabsTrigger>
          <TabsTrigger value="campanhas" className="gap-2">
            <Megaphone className="w-4 h-4" />
            Campanhas
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: AUTOMÁTICAS & TEMPLATES */}
        <TabsContent value="automaticas" className="space-y-6">
          {configQuery.isError ? (
            <Card className="border-destructive/40">
              <CardContent className="py-10 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    Não foi possível carregar as configurações de notificações.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Verifique sua conexão ou permissões da conta e tente novamente.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => configQuery.refetch()}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Tentar novamente
                </Button>
              </CardContent>
            </Card>
          ) : configQuery.isLoading || !config ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Skeleton className="h-72 rounded-2xl" />
              <Skeleton className="h-72 rounded-2xl" />
              <Skeleton className="h-72 rounded-2xl" />
              <Skeleton className="h-72 rounded-2xl" />
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs sm:text-sm text-foreground space-y-1">
                  <p className="font-semibold text-primary">Variáveis disponíveis nos templates</p>
                  <p className="text-muted-foreground">
                    Use{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{nome}}"}</code>{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{pontos}}"}</code>{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{saldo}}"}</code>{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{moeda}}"}</code>{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{restaurante}}"}</code>{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{premio}}"}</code>{" "}
                    <code className="px-1.5 py-0.5 rounded bg-background border text-xs">{"{{dias}}"}</code>{" "}
                    para personalizar automaticamente cada mensagem.
                  </p>
                </div>
                <Button
                  onClick={handleSaveConfig}
                  disabled={saveConfigMutation.isPending}
                  className="shrink-0"
                >
                  {saveConfigMutation.isPending ? (
                    <Spinner className="mr-2" />
                  ) : (
                    <Save className="w-4 h-4 mr-2" />
                  )}
                  Salvar Alterações
                </Button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Card 1: Pontos Ganhos */}
                <TriggerConfigCard
                  icon={<Sparkles className="w-5 h-5 text-primary" />}
                  title="Pontos Ganhos no Caixa"
                  description="Enviada imediatamente quando o cliente acumula pontos em uma compra."
                  enabled={config.pointsEarnedEnabled}
                  emailEnabled={config.pointsEarnedEmail}
                  templateTitle={config.pointsEarnedTitle}
                  templateBody={config.pointsEarnedBody}
                  restaurantName={restaurantName}
                  pointName={pointName}
                  onEnabledChange={(v) => setConfig({ ...config, pointsEarnedEnabled: v })}
                  onEmailEnabledChange={(v) => setConfig({ ...config, pointsEarnedEmail: v })}
                  onTitleChange={(v) => setConfig({ ...config, pointsEarnedTitle: v })}
                  onBodyChange={(v) => setConfig({ ...config, pointsEarnedBody: v })}
                  onTestEmail={() =>
                    testEmailMutation.mutate({
                      title: config.pointsEarnedTitle,
                      body: config.pointsEarnedBody,
                      badgeText: "Pontos creditados",
                    })
                  }
                  testingEmail={testEmailMutation.isPending}
                />

                {/* Card 2: Prêmio Desbloqueado */}
                <TriggerConfigCard
                  icon={<Trophy className="w-5 h-5 text-accent" />}
                  title="Prêmio Desbloqueado"
                  description="Enviada quando o cliente atinge saldo suficiente para um novo prêmio."
                  enabled={config.rewardUnlockedEnabled}
                  emailEnabled={config.rewardUnlockedEmail}
                  templateTitle={config.rewardUnlockedTitle}
                  templateBody={config.rewardUnlockedBody}
                  restaurantName={restaurantName}
                  pointName={pointName}
                  onEnabledChange={(v) => setConfig({ ...config, rewardUnlockedEnabled: v })}
                  onEmailEnabledChange={(v) => setConfig({ ...config, rewardUnlockedEmail: v })}
                  onTitleChange={(v) => setConfig({ ...config, rewardUnlockedTitle: v })}
                  onBodyChange={(v) => setConfig({ ...config, rewardUnlockedBody: v })}
                  onTestEmail={() =>
                    testEmailMutation.mutate({
                      title: config.rewardUnlockedTitle,
                      body: config.rewardUnlockedBody,
                      badgeText: "Prêmio desbloqueado!",
                    })
                  }
                  testingEmail={testEmailMutation.isPending}
                />

                {/* Card 3: Resgate Confirmado */}
                <TriggerConfigCard
                  icon={<Gift className="w-5 h-5 text-primary" />}
                  title="Resgate Confirmado"
                  description="Comprovante enviado ao cliente quando um prêmio é resgatado no caixa."
                  enabled={config.rewardRedeemedEnabled}
                  emailEnabled={config.rewardRedeemedEmail}
                  templateTitle={config.rewardRedeemedTitle}
                  templateBody={config.rewardRedeemedBody}
                  restaurantName={restaurantName}
                  pointName={pointName}
                  onEnabledChange={(v) => setConfig({ ...config, rewardRedeemedEnabled: v })}
                  onEmailEnabledChange={(v) => setConfig({ ...config, rewardRedeemedEmail: v })}
                  onTitleChange={(v) => setConfig({ ...config, rewardRedeemedTitle: v })}
                  onBodyChange={(v) => setConfig({ ...config, rewardRedeemedBody: v })}
                  onTestEmail={() =>
                    testEmailMutation.mutate({
                      title: config.rewardRedeemedTitle,
                      body: config.rewardRedeemedBody,
                      badgeText: "Resgate confirmado",
                    })
                  }
                  testingEmail={testEmailMutation.isPending}
                />

                {/* Card 4: Pontos Expirando */}
                <TriggerConfigCard
                  icon={<Clock className="w-5 h-5 text-accent" />}
                  title="Aviso de Pontos Expirando"
                  description="Lembrete automático antes dos pontos vencerem para incentivar o retorno."
                  enabled={config.pointsExpiringEnabled}
                  emailEnabled={config.pointsExpiringEmail}
                  templateTitle={config.pointsExpiringTitle}
                  templateBody={config.pointsExpiringBody}
                  restaurantName={restaurantName}
                  pointName={pointName}
                  extraField={
                    <div className="flex items-center justify-between gap-4 rounded-lg bg-muted/40 px-3 py-2 border border-border/60">
                      <Label htmlFor="expiringDays" className="text-xs font-medium">
                        Avisar com quantos dias de antecedência?
                      </Label>
                      <Input
                        id="expiringDays"
                        type="number"
                        min={1}
                        max={60}
                        className="w-20 h-8 text-center"
                        value={config.pointsExpiringDaysBefore}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            pointsExpiringDaysBefore: Math.max(1, Math.min(60, Number(e.target.value) || 7)),
                          })
                        }
                      />
                    </div>
                  }
                  onEnabledChange={(v) => setConfig({ ...config, pointsExpiringEnabled: v })}
                  onEmailEnabledChange={(v) => setConfig({ ...config, pointsExpiringEmail: v })}
                  onTitleChange={(v) => setConfig({ ...config, pointsExpiringTitle: v })}
                  onBodyChange={(v) => setConfig({ ...config, pointsExpiringBody: v })}
                  onTestEmail={() =>
                    testEmailMutation.mutate({
                      title: config.pointsExpiringTitle,
                      body: config.pointsExpiringBody,
                      badgeText: "Aviso de expiração",
                    })
                  }
                  testingEmail={testEmailMutation.isPending}
                />
              </div>

              <div className="flex justify-end">
                <Button
                  size="lg"
                  onClick={handleSaveConfig}
                  disabled={saveConfigMutation.isPending}
                >
                  {saveConfigMutation.isPending ? (
                    <Spinner className="mr-2" />
                  ) : (
                    <Save className="w-4 h-4 mr-2" />
                  )}
                  Salvar Todas as Configurações
                </Button>
              </div>
            </>
          )}
        </TabsContent>

        {/* TAB 2: CAMPANHAS PERSONALIZADAS */}
        <TabsContent value="campanhas" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Composer */}
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Send className="w-5 h-5 text-primary" />
                  Nova Campanha Personalizada
                </CardTitle>
                <CardDescription>
                  Envie promoções, convites ou comunicados diretamente para o painel e e-mail dos seus clientes.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2">
                  <Label>Público-alvo (Segmento)</Label>
                  {segmentsQuery.data?.reach && (
                    <div className="rounded-xl border bg-muted/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <Mail className="w-3.5 h-3.5 text-primary" />
                          <strong>{segmentsQuery.data.reach.withEmail}</strong>/{segmentsQuery.data.reach.totalCustomers} com e-mail
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <MessageCircle className="w-3.5 h-3.5 text-primary" />
                          <strong>{segmentsQuery.data.reach.withPhoneWhatsapp}</strong>/{segmentsQuery.data.reach.totalCustomers} com WhatsApp (opt-in)
                          <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-normal text-muted-foreground">
                            campanhas em breve
                          </Badge>
                        </span>
                      </div>
                      <Link
                        href="/admin/configuracoes?tab=captacao"
                        className="text-primary hover:underline font-semibold"
                      >
                        Captar mais contatos →
                      </Link>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SEGMENT_OPTIONS.map((opt) => {
                      const total = segmentsQuery.data ? segmentsQuery.data[opt.value] : 0
                      const selected = campaignSegment === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setCampaignSegment(opt.value)}
                          className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                            selected
                              ? "border-primary bg-primary/5 ring-1 ring-primary"
                              : "border-border hover:border-primary/40 bg-card"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-foreground">{opt.label}</span>
                            <Badge variant={selected ? "default" : "secondary"} className="text-[11px]">
                              <Users className="w-3 h-3 mr-1" />
                              {segmentsQuery.isLoading ? "..." : total}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1">{opt.description}</p>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="campaignTitle">Título da Notificação</Label>
                  <Input
                    id="campaignTitle"
                    placeholder="Ex: Sextou com pontos em dobro em {{restaurante}}!"
                    maxLength={160}
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="campaignMessage">Mensagem</Label>
                  <Textarea
                    id="campaignMessage"
                    rows={4}
                    placeholder="Olá {{nome}}! Você já tem {{saldo}} {{moeda}}. Venha hoje e ganhe o dobro de pontos no seu pedido!"
                    maxLength={1200}
                    value={campaignMessage}
                    onChange={(e) => setCampaignMessage(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div className="space-y-1.5">
                    <Label htmlFor="campaignCta">Texto do Botão (no e-mail)</Label>
                    <Input
                      id="campaignCta"
                      placeholder="Ver meus benefícios"
                      maxLength={80}
                      value={campaignCtaLabel}
                      onChange={(e) => setCampaignCtaLabel(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border p-3.5 bg-muted/30">
                    <div className="space-y-0.5 pr-2">
                      <Label className="text-sm font-medium flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-primary" />
                        Enviar por E-mail
                      </Label>
                      <p className="text-[11px] text-muted-foreground">
                        Respeita opt-out LGPD do cliente.
                      </p>
                    </div>
                    <Switch checked={campaignSendEmail} onCheckedChange={setCampaignSendEmail} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      campaignTitle.trim().length < 3 ||
                      campaignMessage.trim().length < 5 ||
                      testEmailMutation.isPending
                    }
                    onClick={() =>
                      testEmailMutation.mutate({
                        title: campaignTitle.trim(),
                        body: campaignMessage.trim(),
                        ctaLabel: campaignCtaLabel.trim() || null,
                        badgeText: "Prévia de Campanha",
                      })
                    }
                  >
                    {testEmailMutation.isPending ? (
                      <Spinner className="mr-2" />
                    ) : (
                      <FlaskConical className="w-4 h-4 mr-2" />
                    )}
                    Enviar Teste para Meu E-mail
                  </Button>

                  <Button
                    type="button"
                    disabled={!canSubmitCampaign}
                    onClick={() => setConfirmOpen(true)}
                    className="bg-accent hover:bg-accent/90 text-white"
                  >
                    {sendCampaignMutation.isPending ? (
                      <Spinner className="mr-2" />
                    ) : (
                      <Send className="w-4 h-4 mr-2" />
                    )}
                    Enviar para {selectedSegmentCount} {selectedSegmentCount === 1 ? "cliente" : "clientes"}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Live Preview */}
            <Card className="lg:col-span-2 bg-muted/20">
              <CardHeader>
                <CardTitle className="text-base">Prévia da Mensagem</CardTitle>
                <CardDescription>Como o cliente verá no portal e no e-mail</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-2xl border bg-card overflow-hidden shadow-sm">
                  <div className="bg-primary px-4 py-3">
                    <span className="text-base font-bold text-white">
                      Pont<span className="text-accent">us</span>
                    </span>
                    <p className="text-[11px] text-white/80">{restaurantName}</p>
                  </div>
                  <div className="p-4 space-y-3">
                    <Badge variant="secondary" className="bg-primary/10 text-primary text-[10px]">
                      Novidade para você
                    </Badge>
                    <h4 className="font-bold text-sm text-foreground">
                      {campaignTitle.trim()
                        ? previewTemplate(campaignTitle, restaurantName, pointName)
                        : "Título da sua campanha"}
                    </h4>
                    <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                      {campaignMessage.trim()
                        ? previewTemplate(campaignMessage, restaurantName, pointName)
                        : "Escreva a mensagem ao lado para visualizar a prévia com os dados de um cliente fictício."}
                    </p>
                    <div className="pt-1">
                      <span className="inline-block rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white">
                        {campaignCtaLabel.trim() || "Acessar meus benefícios"}
                      </span>
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Limite anti-spam: até <strong>5 campanhas a cada 24h</strong> por estabelecimento.
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Histórico de Campanhas */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Histórico de Campanhas Enviadas</CardTitle>
              <CardDescription>Últimos 30 disparos realizados pela sua equipe</CardDescription>
            </CardHeader>
            <CardContent>
              {campaignsQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              ) : !campaignsQuery.data || campaignsQuery.data.length === 0 ? (
                <div className="text-center py-8 text-sm text-muted-foreground">
                  Nenhuma campanha enviada ainda. Crie sua primeira campanha acima!
                </div>
              ) : (
                <div className="space-y-3">
                  {campaignsQuery.data.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border p-4 bg-card"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-foreground">{c.title}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {SEGMENT_LABELS[c.segment] || c.segment}
                          </Badge>
                          <Badge
                            variant="secondary"
                            className={`text-[10px] ${
                              c.status === "queued"
                                ? "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                            }`}
                          >
                            {c.status === "queued" ? "Na fila" : "Concluída"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-2">{c.message}</p>
                        <p className="text-[11px] text-muted-foreground/80">
                          Enviada em {format(new Date(c.createdAt), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <p className="text-xs font-semibold text-foreground flex items-center justify-end gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            {c.inAppSentCount} no painel
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {c.sendEmail ? `${c.emailSentCount} e-mails` : "Somente no painel"}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog de Confirmação de Envio */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar envio da campanha?</AlertDialogTitle>
            <AlertDialogDescription>
              A notificação <strong>{campaignTitle}</strong> será enviada para{" "}
              <strong>
                {selectedSegmentCount} {selectedSegmentCount === 1 ? "cliente" : "clientes"}
              </strong>{" "}
              ({SEGMENT_LABELS[campaignSegment]})
              {campaignSendEmail
                ? " no painel do consumidor e por e-mail (para clientes com conta ativa e opt-in)."
                : " apenas no painel do consumidor (In-App)."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmSendCampaign}
              className="bg-accent hover:bg-accent/90 text-white"
            >
              Confirmar Envio
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

interface TriggerConfigCardProps {
  icon: React.ReactNode
  title: string
  description: string
  enabled: boolean
  emailEnabled: boolean
  templateTitle: string
  templateBody: string
  restaurantName: string
  pointName: string
  extraField?: React.ReactNode
  onEnabledChange: (val: boolean) => void
  onEmailEnabledChange: (val: boolean) => void
  onTitleChange: (val: string) => void
  onBodyChange: (val: string) => void
  onTestEmail: () => void
  testingEmail: boolean
}

function TriggerConfigCard({
  icon,
  title,
  description,
  enabled,
  emailEnabled,
  templateTitle,
  templateBody,
  restaurantName,
  pointName,
  extraField,
  onEnabledChange,
  onEmailEnabledChange,
  onTitleChange,
  onBodyChange,
  onTestEmail,
  testingEmail,
}: TriggerConfigCardProps) {
  return (
    <Card className={!enabled ? "opacity-75" : ""}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              {icon}
              {title}
            </CardTitle>
            <CardDescription className="text-xs">{description}</CardDescription>
          </div>
          <Switch checked={enabled} onCheckedChange={onEnabledChange} />
        </div>
      </CardHeader>
      <CardContent className="space-y-3.5">
        <div className="flex items-center justify-between rounded-lg border px-3 py-2 bg-muted/20">
          <Label className="text-xs font-medium flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-primary" />
            Disparar também por E-mail (Resend)
          </Label>
          <Switch checked={emailEnabled} disabled={!enabled} onCheckedChange={onEmailEnabledChange} />
        </div>

        {extraField}

        <div className="space-y-1.5">
          <Label className="text-xs">Título</Label>
          <Input
            disabled={!enabled}
            maxLength={160}
            value={templateTitle}
            onChange={(e) => onTitleChange(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Mensagem</Label>
          <Textarea
            disabled={!enabled}
            rows={3}
            maxLength={1000}
            value={templateBody}
            onChange={(e) => onBodyChange(e.target.value)}
          />
        </div>

        <div className="rounded-lg bg-muted/40 border border-border/60 p-3 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Prévia rápida
          </p>
          <p className="text-xs font-bold text-foreground">
            {previewTemplate(templateTitle, restaurantName, pointName)}
          </p>
          <p className="text-xs text-muted-foreground">
            {previewTemplate(templateBody, restaurantName, pointName)}
          </p>
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-primary hover:bg-primary/10"
            disabled={!enabled || testingEmail}
            onClick={onTestEmail}
          >
            <FlaskConical className="w-3.5 h-3.5 mr-1.5" />
            Enviar e-mail de teste
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
