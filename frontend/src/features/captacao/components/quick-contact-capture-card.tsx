"use client"

import { useState } from "react"
import { CheckCircle2, Mail, MessageCircle, Sparkles, ArrowRight } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Spinner } from "@/components/ui/spinner"
import { formatPhone } from "@/lib/masks"
import {
  capturePhonePublic,
  requestEmailOtp,
  verifyEmailOtp,
} from "../captacao.api"

interface QuickContactCaptureCardProps {
  tenantSlug: string
  tenantName?: string
  cpf: string
  pointName: string
  contactStatus?: {
    hasPhone: boolean
    whatsappOptIn: boolean
  }
  bonusOffers?: {
    emailCaptureEnabled?: boolean
    phoneCaptureEnabled?: boolean
    emailBonusPoints: number
    phoneBonusPoints: number
    emailClaimed: boolean
    phoneClaimed: boolean
  } | null
  onBonusAwarded: () => void
}

export function QuickContactCaptureCard({
  tenantSlug,
  tenantName,
  cpf,
  pointName,
  contactStatus,
  bonusOffers,
  onBonusAwarded,
}: QuickContactCaptureCardProps) {
  const [emailInput, setEmailInput] = useState("")
  const [emailConsent, setEmailConsent] = useState(false)
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState("")
  const [sendingOtp, setSendingOtp] = useState(false)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [emailVerifiedNow, setEmailVerifiedNow] = useState(false)

  const [phoneInput, setPhoneInput] = useState("")
  const [whatsappOptIn, setWhatsappOptIn] = useState(false)
  const [smsOptIn, setSmsOptIn] = useState(false)
  const [savingPhone, setSavingPhone] = useState(false)
  const [phoneSentNow, setPhoneSentNow] = useState(false)

  const canCaptureEmail = Boolean(bonusOffers?.emailCaptureEnabled)
  const canCapturePhone = Boolean(bonusOffers?.phoneCaptureEnabled)

  // A API responde igual para qualquer CPF, sem dizer se ele já tem conta, e-mail ou telefone.
  // Por isso os avisos abaixo valem para todos os casos.
  const hasEmailDone = emailVerifiedNow || Boolean(bonusOffers?.emailClaimed)
  const hasPhoneDone = phoneSentNow || Boolean(contactStatus?.hasPhone && contactStatus?.whatsappOptIn)

  const showEmailForm = canCaptureEmail && !hasEmailDone
  const showPhoneForm = canCapturePhone && !hasPhoneDone

  if (!canCaptureEmail && !canCapturePhone) {
    return null
  }

  const emailPoints = !bonusOffers?.emailClaimed ? (bonusOffers?.emailBonusPoints ?? 0) : 0
  const phonePoints = !bonusOffers?.phoneClaimed ? (bonusOffers?.phoneBonusPoints ?? 0) : 0
  const pointLabel = pointName.toLowerCase()

  const phoneSentNotice = phoneSentNow && (
    <div className="rounded-lg border bg-muted/60 p-3 text-xs text-muted-foreground" role="status">
      Recebemos seu WhatsApp. Se houver bônus, ele aparece no seu saldo. Já tem conta ou quer trocar o número?
      Entre com sua senha e altere no seu perfil.
    </div>
  )

  if (!showEmailForm && !showPhoneForm) {
    if (phoneSentNotice) return phoneSentNotice
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 px-4 py-3 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>Seus contatos elegíveis para bônus já estão verificados.</span>
      </div>
    )
  }

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!emailInput.trim()) return
    if (!emailConsent) {
      toast.error("Marque a autorização para confirmar seu e-mail.")
      return
    }
    setSendingOtp(true)
    try {
      const res = await requestEmailOtp({
        tenantSlug,
        cpf,
        email: emailInput.trim(),
        lgpdConsent: emailConsent,
      })
      setOtpSentTo(res.maskedEmail)
      toast.success("Pedido recebido. Confira seu e-mail.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar código.")
    } finally {
      setSendingOtp(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (otpCode.trim().length !== 6) {
      toast.error("Digite os 6 dígitos enviados ao seu e-mail.")
      return
    }
    setVerifyingOtp(true)
    try {
      const res = await verifyEmailOtp({
        tenantSlug,
        cpf,
        email: emailInput.trim(),
        code: otpCode.trim(),
      })
      setEmailVerifiedNow(true)
      setOtpSentTo(null)
      if (res.bonusPointsAwarded > 0) {
        toast.success(`E-mail confirmado! Você ganhou +${res.bonusPointsAwarded} ${pointLabel}!`)
      } else if (res.requiresPurchaseForBonus) {
        toast.success("E-mail confirmado! O bônus será liberado após sua 1ª compra.")
      } else {
        toast.success("E-mail verificado com sucesso!")
      }
      onBonusAwarded()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Código inválido.")
    } finally {
      setVerifyingOtp(false)
    }
  }

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!phoneInput.trim()) return
    if (!whatsappOptIn) {
      toast.error("Marque a autorização para confirmar seu WhatsApp.")
      return
    }
    setSavingPhone(true)
    try {
      await capturePhonePublic({
        tenantSlug,
        cpf,
        phone: phoneInput,
        whatsappOptIn,
        smsOptIn: smsOptIn || undefined,
        lgpdConsent: whatsappOptIn,
      })
      setPhoneSentNow(true)
      toast.success("Recebemos seu WhatsApp.")
      onBonusAwarded()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cadastrar WhatsApp.")
    } finally {
      setSavingPhone(false)
    }
  }

  return (
    <div className="rounded-xl border border-primary/25 bg-primary/[0.03] p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-accent shrink-0" />
          <div>
            <p className="text-sm font-bold text-foreground">
              {emailPoints > 0 || phonePoints > 0
                ? "Complete seus contatos e ganhe bônus!"
                : "Mantenha seus contatos atualizados"}
            </p>
            {tenantName && (
              <p className="text-[11px] text-muted-foreground">
                Bônus válido em <strong>{tenantName}</strong>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* E-mail OTP sem senha */}
      {showEmailForm && (
        <div className="space-y-2 rounded-lg bg-background p-3 border">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="quick-email-input" className="text-xs font-semibold flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-primary" />
              Confirmar E-mail
            </Label>
            {emailPoints > 0 && (
              <Badge variant="secondary" className="text-[11px] bg-accent/15 text-accent font-bold">
                +{emailPoints} {pointLabel}
              </Badge>
            )}
          </div>

          {!otpSentTo ? (
            <form onSubmit={handleRequestOtp} className="space-y-2.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="quick-email-input"
                  type="email"
                  placeholder="seu@email.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="h-9 text-sm"
                  required
                />
                <Button type="submit" size="sm" disabled={sendingOtp} className="shrink-0">
                  {sendingOtp ? <Spinner /> : <>Enviar código <ArrowRight className="w-3.5 h-3.5 ml-1" /></>}
                </Button>
              </div>
              <div className="flex items-start gap-2">
                <Checkbox
                  id="quick-email-consent"
                  checked={emailConsent}
                  onCheckedChange={(v) => setEmailConsent(v === true)}
                />
                <Label
                  htmlFor="quick-email-consent"
                  className="text-[11px] leading-snug text-muted-foreground font-normal cursor-pointer"
                >
                  Autorizo o uso do meu e-mail neste programa de fidelidade para avisos de pontos e novidades (LGPD).
                </Label>
              </div>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-2">
              <p className="text-[11px] text-muted-foreground">
                Se este CPF puder usar <strong>{otpSentTo}</strong>, o código chega em instantes. Não chegou? Você
                pode já ter uma conta ou outro e-mail confirmado: entre com sua senha.
              </p>
              <div className="flex gap-2">
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  className="h-9 text-center tracking-[0.25em] font-mono font-bold"
                  required
                />
                <Button type="submit" size="sm" disabled={verifyingOtp} className="shrink-0 bg-accent hover:bg-accent/90 text-white">
                  {verifyingOtp ? <Spinner /> : "Confirmar"}
                </Button>
              </div>
              <button
                type="button"
                onClick={() => setOtpSentTo(null)}
                className="text-[11px] text-primary underline cursor-pointer"
              >
                Alterar e-mail
              </button>
            </form>
          )}
        </div>
      )}

      {/* WhatsApp / Celular com opt-in LGPD */}
      {showPhoneForm && (
        <form onSubmit={handleSavePhone} className="space-y-2.5 rounded-lg bg-background p-3 border">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="quick-phone-input" className="text-xs font-semibold flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5 text-primary" />
              Cadastrar WhatsApp
            </Label>
            {phonePoints > 0 && (
              <Badge variant="secondary" className="text-[11px] bg-accent/15 text-accent font-bold">
                +{phonePoints} {pointLabel}
              </Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              id="quick-phone-input"
              type="tel"
              placeholder="(11) 99999-9999"
              value={phoneInput}
              onChange={(e) => setPhoneInput(formatPhone(e.target.value))}
              className="h-9 text-sm"
              required
            />
            <Button type="submit" size="sm" disabled={savingPhone} className="shrink-0">
              {savingPhone ? <Spinner /> : "Salvar"}
            </Button>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="quick-whatsapp-optin"
              checked={whatsappOptIn}
              onCheckedChange={(v) => setWhatsappOptIn(v === true)}
            />
            <Label
              htmlFor="quick-whatsapp-optin"
              className="text-[11px] leading-snug text-muted-foreground font-normal cursor-pointer"
            >
              Autorizo o uso do meu número neste programa de fidelidade para avisos de pontos e novidades pelo
              WhatsApp (LGPD).
            </Label>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="quick-sms-optin"
              checked={smsOptIn}
              onCheckedChange={(v) => setSmsOptIn(v === true)}
            />
            <Label
              htmlFor="quick-sms-optin"
              className="text-[11px] leading-snug text-muted-foreground font-normal cursor-pointer"
            >
              Também aceito receber por SMS (opcional).
            </Label>
          </div>
        </form>
      )}
      {phoneSentNotice}
    </div>
  )
}
