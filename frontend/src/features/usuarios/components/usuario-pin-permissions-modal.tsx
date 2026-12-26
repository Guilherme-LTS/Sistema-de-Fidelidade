"use client"

import { useEffect, useState } from "react"
import { KeyRound, Percent } from "lucide-react"
import { toast } from "sonner"

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { useUsuarios } from "../hooks/use-usuarios"
import type { Usuario } from "../usuarios.api"

interface UsuarioPinPermissionsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  usuario: Usuario | null
}

export function UsuarioPinPermissionsModal({
  open,
  onOpenChange,
  usuario,
}: UsuarioPinPermissionsModalProps) {
  const { definirPin, atualizarPermissoes } = useUsuarios()
  const [pin, setPin] = useState("")
  const [maxDiscountPercent, setMaxDiscountPercent] = useState("0")

  useEffect(() => {
    if (open && usuario) {
      setPin("")
      setMaxDiscountPercent(String((usuario.maxDiscountBps ?? 0) / 100).replace(".", ","))
    }
  }, [open, usuario])

  if (!usuario) return null

  const handleSavePin = () => {
    if (!/^\d{4,6}$/.test(pin)) {
      toast.error("O PIN deve conter entre 4 e 6 dígitos numéricos.")
      return
    }
    definirPin.mutate(
      { id: usuario.id, pin },
      {
        onSuccess: () => {
          setPin("")
        },
      }
    )
  }

  const handleSaveDiscount = () => {
    const parsed = Number(maxDiscountPercent.replace(",", "."))
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      toast.error("O desconto máximo deve estar entre 0% e 100%.")
      return
    }
    const maxDiscountBps = Math.round(parsed * 100)
    atualizarPermissoes.mutate(
      { id: usuario.id, data: { maxDiscountBps } },
      {
        onSuccess: () => {
          onOpenChange(false)
        },
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>PIN &amp; Alçada de Desconto</DialogTitle>
          <DialogDescription>
            Configure o PIN de troca rápida no PDV e o limite máximo de desconto sem aprovação para{" "}
            <strong className="text-foreground">{usuario.name}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-2">
          <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4 text-accent" />
              PIN de Acesso Rápido (4–6 dígitos)
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="Ex: 1234"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="tracking-widest tabular-nums bg-background"
              />
              <Button
                type="button"
                onClick={handleSavePin}
                disabled={definirPin.isPending || pin.length < 4}
                className="shrink-0"
              >
                {definirPin.isPending ? <Spinner className="h-4 w-4" /> : "Salvar PIN"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Permite desbloquear o caixa rapidamente e autorizar ações conforme o cargo.
            </p>
          </div>

          <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Percent className="h-4 w-4 text-primary" />
              Desconto Máximo Permitido (%)
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={maxDiscountPercent}
                onChange={(e) => setMaxDiscountPercent(e.target.value)}
                className="max-w-[140px] tabular-nums bg-background"
              />
              <span className="text-xs text-muted-foreground">
                Acima deste percentual, o PDV exigirá PIN de gerente/admin.
              </span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          <Button
            type="button"
            onClick={handleSaveDiscount}
            disabled={atualizarPermissoes.isPending}
          >
            {atualizarPermissoes.isPending ? <Spinner className="h-4 w-4 mr-2" /> : null}
            Salvar Desconto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
