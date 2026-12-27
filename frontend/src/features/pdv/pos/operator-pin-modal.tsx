"use client"

import { useState, useEffect, useCallback } from "react"
import { Delete, KeyRound, Loader2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { setPdvOperatorToken } from "@/lib/api/client"
import { verifyOperatorPin, type VerifyPinOperator } from "./pdv-order-actions"
import { usePdv } from "./pdv-context"

interface NumericPinPadProps {
  value: string
  onChange: (next: string) => void
  maxLength?: number
  disabled?: boolean
}

export function NumericPinPad({
  value,
  onChange,
  maxLength = 6,
  disabled = false,
}: NumericPinPadProps) {
  const pushDigit = (d: string) => {
    if (disabled || value.length >= maxLength) return
    onChange(value + d)
  }

  const popDigit = () => {
    if (disabled || value.length === 0) return
    onChange(value.slice(0, -1))
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-center gap-2 py-2">
        {Array.from({ length: maxLength }).map((_, idx) => {
          const filled = idx < value.length
          return (
            <span
              key={idx}
              className={`h-4 w-4 rounded-full border-2 transition-all ${
                filled
                  ? "border-primary bg-primary scale-105"
                  : "border-border bg-muted/50"
              }`}
            />
          )
        })}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled}
            onClick={() => pushDigit(digit)}
            className="h-14 min-w-[48px] rounded-xl border bg-card font-heading text-xl font-bold tabular-nums text-foreground transition-colors hover:bg-muted active:scale-[0.98] disabled:opacity-50"
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange("")}
          className="h-14 min-w-[48px] rounded-xl border bg-muted/60 text-xs font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:bg-muted active:scale-[0.98] disabled:opacity-50"
        >
          Limpar
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => pushDigit("0")}
          className="h-14 min-w-[48px] rounded-xl border bg-card font-heading text-xl font-bold tabular-nums text-foreground transition-colors hover:bg-muted active:scale-[0.98] disabled:opacity-50"
        >
          0
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={popDigit}
          aria-label="Apagar dígito"
          className="flex h-14 min-w-[48px] items-center justify-center rounded-xl border bg-muted/60 text-foreground transition-colors hover:bg-muted active:scale-[0.98] disabled:opacity-50"
        >
          <Delete className="h-5 w-5" />
        </button>
      </div>
    </div>
  )
}

interface OperatorPinModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onVerified: (operator: VerifyPinOperator) => void
  title?: string
  description?: string
}

export function OperatorPinModal({
  open,
  onOpenChange,
  onVerified,
  title = "Troca Rápida de Operador",
  description = "Digite seu PIN de 4 a 6 dígitos para operar este terminal sem encerrar a sessão principal.",
}: OperatorPinModalProps) {
  const [pin, setPin] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { isOperatorSwitched, clearSwitchedOperator, activeOperator } = usePdv()

  const handleReturnToMainSession = useCallback(() => {
    setPdvOperatorToken(null)
    clearSwitchedOperator()
    toast.success("Retornado para o usuário principal da sessão.")
    onOpenChange(false)
  }, [clearSwitchedOperator, onOpenChange])

  useEffect(() => {
    if (open) {
      setPin("")
      setError(null)
    }
  }, [open])

  const submitPin = useCallback(async () => {
    if (pin.length < 4 || pin.length > 6) {
      setError("Informe entre 4 e 6 dígitos.")
      return
    }
    setLoading(true)
    setError(null)
    try {
      const operator = await verifyOperatorPin(pin)
      toast.success(`Operador ativo: ${operator.name}`)
      onVerified(operator)
      onOpenChange(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "PIN inválido."
      setError(msg)
      setPin("")
    } finally {
      setLoading(false)
    }
  }, [pin, onVerified, onOpenChange])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (loading) return
      if (/^\d$/.test(e.key)) {
        e.preventDefault()
        setPin((prev) => (prev.length < 6 ? prev + e.key : prev))
      } else if (e.key === "Backspace") {
        e.preventDefault()
        setPin((prev) => prev.slice(0, -1))
      } else if (e.key === "Enter" && pin.length >= 4) {
        e.preventDefault()
        void submitPin()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, loading, pin, submitPin])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading">
            <KeyRound className="h-5 w-5 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <NumericPinPad value={pin} onChange={setPin} disabled={loading} />

        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-center text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        <Button
          type="button"
          onClick={() => void submitPin()}
          disabled={loading || pin.length < 4}
          className="h-12 w-full text-base font-bold"
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Validando...
            </>
          ) : (
            <>
              <ShieldCheck className="mr-2 h-5 w-5" />
              Confirmar PIN [Enter]
            </>
          )}
        </Button>

        {isOperatorSwitched && (
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={handleReturnToMainSession}
            className="h-10 w-full text-xs font-semibold"
          >
            Voltar para usuário principal (sair de {activeOperator?.name || "operador"})
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
