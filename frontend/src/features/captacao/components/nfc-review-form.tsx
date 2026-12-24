"use client"

import { useState } from "react"
import Link from "next/link"
import { Star, Sparkles, CheckCircle2, MessageCircle, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Card, CardContent } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { formatCPF, formatPhone, isValidCPF } from "@/lib/masks"
import { getPointName } from "@/lib/utils"
import { submitReviewPublic, type PublicBonusOffersResponse } from "../captacao.api"

interface NfcReviewFormProps {
  tenantSlug: string
  initialData: PublicBonusOffersResponse
}

const RATING_LABELS: Record<number, string> = {
  1: "Precisa melhorar",
  2: "Abaixo do esperado",
  3: "Bom",
  4: "Muito bom!",
  5: "Excelente!",
}

export function NfcReviewForm({ tenantSlug, initialData }: NfcReviewFormProps) {
  const { tenant, offers } = initialData
  const pointLabel = getPointName(tenant.pointName).toLowerCase()

  const [rating, setRating] = useState<number>(5)
  const [hoveredRating, setHoveredRating] = useState<number | null>(null)
  const [comment, setComment] = useState("")
  const [cpf, setCpf] = useState("")
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [whatsappOptIn, setWhatsappOptIn] = useState(false)
  const [lgpdConsent, setLgpdConsent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submittedResult, setSubmittedResult] = useState<{
    rating: number
    bonusPointsAwarded: number
    cooldownActive: boolean
    requiresPurchaseForBonus: boolean
  } | null>(null)

  const totalPossibleBonus = offers.reviewBonusPoints + (phone.trim() && whatsappOptIn ? offers.phoneBonusPoints : 0)
  const activeStars = hoveredRating ?? rating

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!isValidCPF(cpf)) {
      toast.error("Informe um CPF válido para registrar sua avaliação.")
      return
    }
    if (!lgpdConsent) {
      toast.error("Aceite os termos de privacidade (LGPD) para continuar.")
      return
    }

    setSubmitting(true)
    try {
      const res = await submitReviewPublic({
        tenantSlug,
        cpf: cpf.replace(/\D/g, ""),
        rating,
        comment: comment.trim() || undefined,
        phone: phone.trim() || undefined,
        whatsappOptIn: phone.trim() ? whatsappOptIn : false,
        name: name.trim() || undefined,
        lgpdConsent,
      })

      setSubmittedResult({
        rating: res.rating,
        bonusPointsAwarded: res.bonusPointsAwarded,
        cooldownActive: res.cooldownActive,
        requiresPurchaseForBonus: res.requiresPurchaseForBonus,
      })

      if (res.bonusPointsAwarded > 0) {
        toast.success(`Obrigado pela avaliação! Você ganhou +${res.bonusPointsAwarded} ${pointLabel}!`)
      } else {
        toast.success("Avaliação registrada com sucesso! Obrigado pelo feedback.")
      }

      if (res.phoneSkippedReason === "AUTH_ACCOUNT_REQUIRED") {
        toast.info("Sua conta já possui senha: faça login no painel para cadastrar ou alterar seu WhatsApp.")
      } else if (res.phoneSkippedReason === "OPT_IN_REQUIRED") {
        toast.info("Avaliação salva, mas o WhatsApp não foi cadastrado pois a autorização LGPD não foi marcada.")
      } else if (res.phoneSkippedReason === "ALREADY_HAS_DIFFERENT_PHONE") {
        toast.info("Este CPF já possui outro WhatsApp cadastrado. Para alterá-lo, acesse sua conta com senha.")
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar avaliação.")
    } finally {
      setSubmitting(false)
    }
  }

  if (submittedResult) {
    return (
      <Card className="border-primary/20 shadow-xl bg-card">
        <CardContent className="p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-foreground">Avaliação enviada!</h2>
            <p className="text-sm text-muted-foreground">
              Sua opinião sobre <strong>{tenant.name}</strong> foi registrada com{" "}
              <strong>{submittedResult.rating} estrelas</strong>.
            </p>
          </div>

          {submittedResult.bonusPointsAwarded > 0 ? (
            <div className="rounded-xl bg-primary/10 border border-primary/20 p-4 space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                Bônus Creditado na Hora
              </p>
              <p className="text-3xl font-black text-primary">
                +{submittedResult.bonusPointsAwarded} {pointLabel}
              </p>
            </div>
          ) : submittedResult.cooldownActive ? (
            <div className="rounded-xl bg-muted/60 border p-3 text-xs text-muted-foreground">
              Obrigado pelo novo feedback! Você já recebeu o bônus de avaliação recentemente neste estabelecimento.
            </div>
          ) : submittedResult.requiresPurchaseForBonus ? (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
              Avaliação salva! Neste estabelecimento, os pontos bônus são liberados após sua 1ª compra informando o CPF no caixa.
            </div>
          ) : null}

          <div className="pt-2 flex flex-col gap-2">
            <Button asChild className="w-full h-11">
              <Link href={`/fidelidade/${tenantSlug}`}>
                Ver meus pontos em {tenant.name}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-border shadow-xl bg-card">
      <CardContent className="p-6 sm:p-8">
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Header do restaurante */}
          <div className="text-center space-y-2">
            {tenant.logoUrl ? (
              <img
                src={tenant.logoUrl}
                alt={tenant.name}
                className="w-16 h-16 rounded-2xl object-cover mx-auto border shadow-sm"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-primary text-white font-bold text-xl flex items-center justify-center mx-auto shadow-sm">
                {tenant.name.substring(0, 2).toUpperCase()}
              </div>
            )}
            <h1 className="text-xl font-bold text-foreground">
              Como foi sua experiência em {tenant.name}?
            </h1>
            {offers.reviewBonusPoints > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 text-accent px-3 py-1 text-xs font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                Avalie e ganhe +{offers.reviewBonusPoints} {pointLabel}
                {offers.phoneBonusPoints > 0 ? ` (+${offers.phoneBonusPoints} com WhatsApp!)` : ""}
              </div>
            )}
          </div>

          {/* Seletor 1 a 5 estrelas */}
          <div className="rounded-xl border bg-muted/20 p-4 text-center space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Toque nas estrelas para avaliar</p>
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onMouseEnter={() => setHoveredRating(star)}
                  onMouseLeave={() => setHoveredRating(null)}
                  onClick={() => setRating(star)}
                  aria-label={`${star} estrela${star > 1 ? "s" : ""}`}
                  className="p-1.5 transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                >
                  <Star
                    className={`w-9 h-9 transition-colors ${
                      star <= activeStars
                        ? "fill-amber-400 text-amber-400"
                        : "text-muted-foreground/30"
                    }`}
                  />
                </button>
              ))}
            </div>
            <p className="text-sm font-semibold text-foreground">
              {RATING_LABELS[activeStars]}
            </p>
          </div>

          {/* CPF */}
          <div className="space-y-1.5">
            <Label htmlFor="review-cpf">Seu CPF (para pontuar) *</Label>
            <Input
              id="review-cpf"
              type="tel"
              placeholder="000.000.000-00"
              value={cpf}
              onChange={(e) => setCpf(formatCPF(e.target.value))}
              className="h-11 text-base"
              required
            />
          </div>

          {/* Comentário */}
          <div className="space-y-1.5">
            <Label htmlFor="review-comment">Comentário (opcional)</Label>
            <Textarea
              id="review-comment"
              rows={2}
              maxLength={500}
              placeholder="Conte o que mais gostou ou o que podemos melhorar..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>

          {/* WhatsApp opcional */}
          <div className="rounded-xl border p-3.5 space-y-2.5 bg-primary/[0.02]">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="review-phone" className="text-xs font-semibold flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-primary" />
                WhatsApp (opcional)
              </Label>
              {offers.phoneBonusPoints > 0 && (
                <span className="text-[11px] font-bold text-accent">
                  +{offers.phoneBonusPoints} {pointLabel} extras
                </span>
              )}
            </div>
            <Input
              id="review-phone"
              type="tel"
              placeholder="(11) 99999-9999"
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
              className="h-10"
            />
            {phone.trim().length > 0 && (
              <div className="flex items-start gap-2">
                <Checkbox
                  id="review-whatsapp-optin"
                  checked={whatsappOptIn}
                  onCheckedChange={(v) => setWhatsappOptIn(v === true)}
                />
                <Label
                  htmlFor="review-whatsapp-optin"
                  className="text-[11px] leading-snug text-muted-foreground font-normal cursor-pointer"
                >
                  Autorizo receber avisos de pontos e novidades pelo WhatsApp (LGPD).
                </Label>
              </div>
            )}
          </div>

          {/* Nome opcional + LGPD */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="review-name">Seu nome (opcional)</Label>
              <Input
                id="review-name"
                placeholder="Como gostaria de ser chamado?"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-10"
              />
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-muted/30 p-3 border">
              <Checkbox
                id="review-lgpd"
                checked={lgpdConsent}
                onCheckedChange={(v) => setLgpdConsent(v === true)}
              />
              <Label
                htmlFor="review-lgpd"
                className="text-[11px] leading-snug text-muted-foreground font-normal cursor-pointer flex items-start gap-1"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <span>
                  Concordo com o cadastro do meu CPF no programa de fidelidade Pontus deste estabelecimento conforme a LGPD.
                </span>
              </Label>
            </div>
          </div>

          <Button
            type="submit"
            disabled={submitting}
            className="w-full h-12 text-base font-semibold bg-primary hover:bg-primary/90 text-white"
          >
            {submitting ? (
              <Spinner className="mr-2" />
            ) : totalPossibleBonus > 0 ? (
              `Enviar Avaliação e Ganhar +${totalPossibleBonus} ${pointLabel}`
            ) : (
              "Enviar Avaliação"
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
