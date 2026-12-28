"use client"

import { useState } from "react"
import { MailCheck, Store } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { ApiError } from "@/lib/api/client"
import {
  completeConsumerSignup,
  getConsumerSignupStatus,
  verifyConsumerSignupEmail,
  type PendingConsumerSignup,
} from "../consumer-signup.api"

interface ConsumerSignupVerificationProps {
  pending: PendingConsumerSignup
  /** Senha digitada no formulário; fica só em memória e some se a página for recarregada. */
  password: string
  onChange: (pending: PendingConsumerSignup) => void
  onCancel: () => void
  onSession: (session: unknown) => Promise<void>
}

export function ConsumerSignupVerification({
  pending,
  password,
  onChange,
  onCancel,
  onSession,
}: ConsumerSignupVerificationProps) {
  const [code, setCode] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [loading, setLoading] = useState(false)

  const run = async (action: () => Promise<void>) => {
    setLoading(true)
    try {
      await action()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao continuar o cadastro.")
      // Pedido expirado ou CPF em conflito: não há como continuar deste ponto
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) onCancel()
    } finally {
      setLoading(false)
    }
  }

  const finish = async (chosenPassword: string) => {
    const { session } = await completeConsumerSignup(pending.requestId, chosenPassword)
    await onSession(session)
  }

  const handleVerifyEmail = (e: React.FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const result = await verifyConsumerSignupEmail(pending.requestId, code)
      if (result.status === "READY") {
        onChange({ ...pending, step: "password" })
        if (password) await finish(password)
        return
      }
      onChange({ ...pending, step: "counter", counterCode: result.counterCode, tenantName: result.tenantName })
    })
  }

  const handleCheckCounter = () =>
    run(async () => {
      const result = await getConsumerSignupStatus(pending.requestId)
      if (result.status !== "READY") {
        toast.info("O caixa ainda não confirmou seu acesso.")
        return
      }
      onChange({ ...pending, step: "password" })
      if (password) await finish(password)
    })

  const handlePassword = (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      toast.error("A senha deve ter no mínimo 8 caracteres, uma letra maiúscula e um número.")
      return
    }
    void run(() => finish(newPassword))
  }

  return (
    <div className="space-y-4">
      {pending.step === "email" && (
        <form onSubmit={handleVerifyEmail} className="space-y-4">
          <div className="space-y-2 text-center">
            <MailCheck className="mx-auto h-8 w-8 text-primary" aria-hidden />
            <h3 className="font-semibold text-lg">Confirme seu e-mail</h3>
            <p className="text-sm text-muted-foreground">
              Enviamos um código de 6 dígitos para <strong className="text-foreground">{pending.maskedEmail}</strong>. Ele
              vale por 15 minutos.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="signup-code">Código</Label>
            <Input
              id="signup-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="text-center text-lg font-bold tracking-[0.25em]"
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading || code.length !== 6}>
            {loading ? <Spinner className="mr-2" /> : "Confirmar e-mail"}
          </Button>
        </form>
      )}

      {pending.step === "counter" && (
        <div className="space-y-4 text-center">
          <Store className="mx-auto h-8 w-8 text-primary" aria-hidden />
          <h3 className="font-semibold text-lg">Confirme no caixa</h3>
          <p className="text-sm text-muted-foreground">
            Este CPF já tem histórico. Para proteger seu saldo, vá ao caixa de{" "}
            <strong className="text-foreground">{pending.tenantName}</strong> com um documento com foto e mostre este código:
          </p>
          <p className="rounded-xl border bg-muted/30 py-4 text-3xl font-bold tracking-[0.25em] text-foreground">
            {pending.counterCode}
          </p>
          <p className="text-xs text-muted-foreground">
            O código vale por 7 dias. Você pode fechar esta página e voltar por este mesmo aparelho.
          </p>
          <Button type="button" className="w-full" onClick={handleCheckCounter} disabled={loading}>
            {loading ? <Spinner className="mr-2" /> : "O caixa já confirmou"}
          </Button>
        </div>
      )}

      {pending.step === "password" && (
        <form onSubmit={handlePassword} className="space-y-4">
          <h3 className="text-center font-semibold text-lg">Crie sua senha</h3>
          <div className="space-y-2">
            <Label htmlFor="signup-final-password">Senha</Label>
            <Input
              id="signup-final-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Mínimo de 8 caracteres, com letra maiúscula e número.</p>
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Spinner className="mr-2" /> : "Criar conta"}
          </Button>
        </form>
      )}

      <Button type="button" variant="ghost" className="w-full" onClick={onCancel} disabled={loading}>
        Recomeçar cadastro
      </Button>
    </div>
  )
}
