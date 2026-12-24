"use client"

import { useRef, useState, useSyncExternalStore } from "react"
import { QRCodeCanvas } from "qrcode.react"
import {
  Mail,
  MessageCircle,
  Star,
  QrCode,
  Copy,
  Download,
  ShieldCheck,
  Save,
  Sparkles,
  Check,
  AlertTriangle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from "lucide-react"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { toast } from "sonner"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { DOMAINS } from "@/config/domains"
import { useAuth } from "@/lib/auth/auth-context"
import { getPointName } from "@/lib/utils"
import {
  useBonusConfig,
  useTenantReviews,
  useUpdateBonusConfig,
} from "../hooks/use-captacao"
import type { BonusConfig, UpdateBonusConfigPayload } from "../captacao.api"

const subscribeNoop = () => () => {}

function useClientOrigin(): string {
  return useSyncExternalStore(
    subscribeNoop,
    () => DOMAINS.landing || window.location.origin,
    () => DOMAINS.landing || "https://www.usepontus.com.br"
  )
}

interface BonusFormProps {
  initialConfig: BonusConfig
  isSaving: boolean
  onSave: (payload: UpdateBonusConfigPayload) => void
}

function BonusConfigForm({ initialConfig, isSaving, onSave }: BonusFormProps) {
  const [form, setForm] = useState<UpdateBonusConfigPayload>({
    emailCaptureEnabled: initialConfig.emailCaptureEnabled,
    emailCaptureBonusPoints: initialConfig.emailCaptureBonusPoints,
    phoneCaptureEnabled: initialConfig.phoneCaptureEnabled,
    phoneCaptureBonusPoints: initialConfig.phoneCaptureBonusPoints,
    reviewCaptureEnabled: initialConfig.reviewCaptureEnabled,
    reviewCaptureBonusPoints: initialConfig.reviewCaptureBonusPoints,
    reviewCooldownDays: initialConfig.reviewCooldownDays,
    requirePurchaseBeforeBonus: initialConfig.requirePurchaseBeforeBonus,
  })

  const pointLabel = getPointName(initialConfig.pointName).toLowerCase()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onSave({
      ...form,
      emailCaptureBonusPoints: Math.max(0, Math.min(1000, Number(form.emailCaptureBonusPoints) || 0)),
      phoneCaptureBonusPoints: Math.max(0, Math.min(1000, Number(form.phoneCaptureBonusPoints) || 0)),
      reviewCaptureBonusPoints: Math.max(0, Math.min(1000, Number(form.reviewCaptureBonusPoints) || 0)),
      reviewCooldownDays: Math.max(1, Math.min(365, Number(form.reviewCooldownDays) || 30)),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* 1. Bônus por E-mail */}
      <div className="rounded-xl border p-4 space-y-3 bg-card">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary" />
              <span className="font-semibold text-sm">Verificação de E-mail (Código OTP 6 dígitos)</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Ao consultar o saldo por CPF, o cliente confirma o e-mail sem precisar criar senha e ganha bônus na hora.
            </p>
          </div>
          <Switch
            checked={form.emailCaptureEnabled}
            onCheckedChange={(checked) =>
              setForm((prev) => ({ ...prev, emailCaptureEnabled: checked }))
            }
          />
        </div>
        {form.emailCaptureEnabled && (
          <div className="pt-2 border-t flex items-center gap-3">
            <Label htmlFor="emailBonusPoints" className="text-xs whitespace-nowrap">
              Bônus ({pointLabel}):
            </Label>
            <Input
              id="emailBonusPoints"
              type="number"
              min={0}
              max={1000}
              value={form.emailCaptureBonusPoints}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  emailCaptureBonusPoints: Number(e.target.value),
                }))
              }
              className="w-28 h-8"
            />
          </div>
        )}
      </div>

      {/* 2. Bônus por WhatsApp / Telefone */}
      <div className="rounded-xl border p-4 space-y-3 bg-card">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-primary" />
              <span className="font-semibold text-sm">Cadastro de WhatsApp / Celular (Opt-in LGPD)</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Capta o celular do cliente com consentimento explícito para futuras campanhas via WhatsApp Oficial e SMS.
            </p>
          </div>
          <Switch
            checked={form.phoneCaptureEnabled}
            onCheckedChange={(checked) =>
              setForm((prev) => ({ ...prev, phoneCaptureEnabled: checked }))
            }
          />
        </div>
        {form.phoneCaptureEnabled && (
          <div className="pt-2 border-t flex items-center gap-3">
            <Label htmlFor="phoneBonusPoints" className="text-xs whitespace-nowrap">
              Bônus ({pointLabel}):
            </Label>
            <Input
              id="phoneBonusPoints"
              type="number"
              min={0}
              max={1000}
              value={form.phoneCaptureBonusPoints}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  phoneCaptureBonusPoints: Number(e.target.value),
                }))
              }
              className="w-28 h-8"
            />
          </div>
        )}
      </div>

      {/* 3. Avaliação via QR Code / Tag NFC */}
      <div className="rounded-xl border p-4 space-y-3 bg-card">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Star className="w-4 h-4 text-accent" />
              <span className="font-semibold text-sm">Avaliação na Mesa (QR Code ou Tag NFC)</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Cliente avalia de 1 a 5 estrelas direto no celular, informa CPF/WhatsApp e ganha pontos respeitando o cooldown.
            </p>
          </div>
          <Switch
            checked={form.reviewCaptureEnabled}
            onCheckedChange={(checked) =>
              setForm((prev) => ({ ...prev, reviewCaptureEnabled: checked }))
            }
          />
        </div>
        {form.reviewCaptureEnabled && (
          <div className="pt-2 border-t grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="reviewBonusPoints" className="text-xs whitespace-nowrap">
                Bônus ({pointLabel}):
              </Label>
              <Input
                id="reviewBonusPoints"
                type="number"
                min={0}
                max={1000}
                value={form.reviewCaptureBonusPoints}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    reviewCaptureBonusPoints: Number(e.target.value),
                  }))
                }
                className="w-24 h-8"
              />
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="reviewCooldownDays" className="text-xs whitespace-nowrap">
                Cooldown (dias):
              </Label>
              <Input
                id="reviewCooldownDays"
                type="number"
                min={1}
                max={365}
                value={form.reviewCooldownDays}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    reviewCooldownDays: Number(e.target.value),
                  }))
                }
                className="w-24 h-8"
              />
            </div>
          </div>
        )}
      </div>

      {/* 4. Trava Anti-Fraude */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-50/40 dark:bg-amber-950/10 p-4 flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-600" />
            <span className="font-semibold text-sm">Exigir pelo menos 1 compra anterior (Anti-fraude)</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Quando ativado, o cliente precisa ter pelo menos um lançamento de compra no caixa para receber pontos bônus. O contato/avaliação continua sendo salvo normalmente.
          </p>
        </div>
        <Switch
          checked={form.requirePurchaseBeforeBonus}
          onCheckedChange={(checked) =>
            setForm((prev) => ({ ...prev, requirePurchaseBeforeBonus: checked }))
          }
        />
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={isSaving}>
          {isSaving ? <Spinner className="mr-2" /> : <Save className="w-4 h-4 mr-2" />}
          Salvar Regras de Captação
        </Button>
      </div>
    </form>
  )
}

export function CaptacaoBonusTab() {
  const { user } = useAuth()
  const tenantId = user?.tenant_id
  const [reviewsPage, setReviewsPage] = useState(1)
  const configQuery = useBonusConfig(tenantId)
  const updateMutation = useUpdateBonusConfig(tenantId)
  const reviewsQuery = useTenantReviews(tenantId, reviewsPage, 8)
  const origin = useClientOrigin()
  const qrWrapperRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  const tenantSlug = configQuery.data?.tenantSlug
  const reviewUrl = tenantSlug ? `${origin}/fidelidade/${tenantSlug}/avaliar` : ""

  const handleCopyLink = async () => {
    if (!reviewUrl) return
    try {
      await navigator.clipboard.writeText(reviewUrl)
      setCopied(true)
      toast.success("Link da página de avaliação copiado! Pronto para gravar na Tag NFC.")
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Não foi possível copiar o link automaticamente.")
    }
  }

  const handleDownloadQr = () => {
    const canvas = qrWrapperRef.current?.querySelector("canvas")
    if (!canvas) {
      toast.error("QR Code ainda não disponível para download.")
      return
    }
    const pngUrl = canvas.toDataURL("image/png")
    const link = document.createElement("a")
    link.href = pngUrl
    link.download = `qrcode-avaliacao-${tenantSlug || "pontus"}.png`
    link.click()
  }

  if (configQuery.isError) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="py-10 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              Não foi possível carregar as regras de captação e bônus.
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
    )
  }

  if (configQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary" />
              Captação de Leads & Pontos Bônus
            </CardTitle>
            <CardDescription>
              Recompense automaticamente clientes que confirmarem e-mail, WhatsApp ou avaliarem o atendimento pela mesa.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {configQuery.data && (
              <BonusConfigForm
                key={`${tenantId || "none"}-${configQuery.dataUpdatedAt}`}
                initialConfig={configQuery.data}
                isSaving={updateMutation.isPending}
                onSave={(payload) => updateMutation.mutate(payload)}
              />
            )}
          </CardContent>
        </Card>

        {/* QR Code & Link NFC da Mesa */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <QrCode className="w-5 h-5 text-primary" />
              Display de Mesa (QR / NFC)
            </CardTitle>
            <CardDescription>
              Imprima o QR Code para o display da mesa ou grave o link em uma tag NFC.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {reviewUrl ? (
              <>
                <div
                  ref={qrWrapperRef}
                  className="mx-auto w-fit rounded-xl border bg-white p-4 shadow-sm"
                >
                  <QRCodeCanvas
                    value={reviewUrl}
                    size={176}
                    bgColor="#FFFFFF"
                    fgColor="#0D1F16"
                    level="M"
                  />
                </div>
                <div className="rounded-lg bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground break-all font-mono border">
                  {reviewUrl}
                </div>
                <div className="flex flex-col gap-2">
                  <Button type="button" variant="outline" onClick={handleCopyLink}>
                    {copied ? (
                      <Check className="w-4 h-4 mr-2 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4 mr-2" />
                    )}
                    {copied ? "Link copiado!" : "Copiar Link (para Tag NFC)"}
                  </Button>
                  <Button type="button" onClick={handleDownloadQr} className="bg-primary text-white">
                    <Download className="w-4 h-4 mr-2" />
                    Baixar PNG do QR Code
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Defina os dados do restaurante na aba &quot;Restaurante&quot; para gerar o link público.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Avaliações Recebidas */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Star className="w-4 h-4 text-accent fill-accent" />
              Últimas Avaliações de Clientes
            </CardTitle>
            <CardDescription>
              Feedback coletado via QR Code e Tag NFC nas mesas.
            </CardDescription>
          </div>
          {reviewsQuery.data && (
            <div className="flex items-center gap-2 shrink-0">
              <Badge variant="secondary" className="text-xs px-3 py-1">
                Nota média: <strong className="ml-1">{reviewsQuery.data.summary.averageRating.toFixed(1)} ★</strong>
              </Badge>
              <Badge variant="outline" className="text-xs px-3 py-1">
                {reviewsQuery.data.summary.totalReviews} avaliações
              </Badge>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {reviewsQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : !reviewsQuery.data || reviewsQuery.data.reviews.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              Nenhuma avaliação recebida ainda. Ative a avaliação na mesa e compartilhe o QR Code!
            </p>
          ) : (
            <div className="divide-y">
              {reviewsQuery.data.reviews.map((rev) => (
                <div key={rev.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-foreground">
                        {rev.customerFirstName}
                      </span>
                      <span className="text-xs text-muted-foreground">({rev.maskedCpf})</span>
                      <span className="inline-flex items-center gap-0.5 text-amber-500 text-xs font-bold">
                        {Array.from({ length: rev.rating }).map((_, idx) => (
                          <Star key={idx} className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                        ))}
                      </span>
                    </div>
                    {rev.comment && (
                      <p className="text-xs text-muted-foreground">&quot;{rev.comment}&quot;</p>
                    )}
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    {rev.bonusPointsAwarded > 0 && (
                      <Badge variant="secondary" className="text-[11px] bg-emerald-50 text-emerald-700 border-emerald-200">
                        +{rev.bonusPointsAwarded} bônus
                      </Badge>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      {format(new Date(rev.createdAt), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                    </p>
                  </div>
                </div>
              ))}
              {reviewsQuery.data.totalPages > 1 && (
                <div className="pt-4 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    Página {reviewsQuery.data.page} de {reviewsQuery.data.totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={reviewsPage <= 1 || reviewsQuery.isFetching}
                      onClick={() => setReviewsPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                      Anterior
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={reviewsPage >= reviewsQuery.data.totalPages || reviewsQuery.isFetching}
                      onClick={() => setReviewsPage((p) => Math.min(reviewsQuery.data.totalPages, p + 1))}
                    >
                      Próxima
                      <ChevronRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
