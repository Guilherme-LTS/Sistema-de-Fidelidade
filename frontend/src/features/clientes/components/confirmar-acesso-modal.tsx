"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { confirmarAcessoCliente, limparCpf } from "../clientes.api"
import { formatCPF, isValidCPF } from "@/lib/masks"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"

interface ConfirmarAcessoModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ConfirmarAcessoModal({ open, onOpenChange }: ConfirmarAcessoModalProps) {
  const queryClient = useQueryClient()
  const [cpf, setCpf] = useState("")
  const [code, setCode] = useState("")
  const [identidadeConferida, setIdentidadeConferida] = useState(false)

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCpf("")
      setCode("")
      setIdentidadeConferida(false)
    }
    onOpenChange(next)
  }

  const mutation = useMutation({
    mutationFn: confirmarAcessoCliente,
    onSuccess: (data) => {
      toast.success(`Acesso de ${data.nome || "cliente"} confirmado para ${data.maskedEmail}.`)
      queryClient.invalidateQueries({ queryKey: ["auditoria"] })
      handleOpenChange(false)
    },
    onError: (error: Error) => toast.error(error.message || "Erro ao confirmar o acesso."),
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValidCPF(cpf)) {
      toast.error("CPF inválido. Verifique os números digitados.")
      return
    }
    mutation.mutate({ document: limparCpf(cpf), code, identidadeConferida })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Confirmar acesso do cliente</DialogTitle>
            <DialogDescription>
              Use quando o cliente estiver criando a conta e mostrar um código na tela dele. Só confirme com a pessoa
              presente, nunca por telefone ou mensagem.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="acesso-cpf">CPF do cliente</Label>
              <Input
                id="acesso-cpf"
                inputMode="numeric"
                value={cpf}
                onChange={(e) => setCpf(formatCPF(e.target.value))}
                placeholder="000.000.000-00"
                maxLength={14}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="acesso-codigo">Código na tela do cliente</Label>
              <Input
                id="acesso-codigo"
                inputMode="numeric"
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
                maxLength={6}
              />
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="acesso-identidade"
                checked={identidadeConferida}
                onCheckedChange={(checked) => setIdentidadeConferida(checked === true)}
              />
              <Label htmlFor="acesso-identidade" className="text-sm font-normal leading-snug">
                Conferi um documento com foto e o CPF é da pessoa presente.
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={mutation.isPending || code.length !== 6 || !identidadeConferida}>
              {mutation.isPending && <Spinner className="mr-2 h-4 w-4" />}
              Confirmar acesso
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
