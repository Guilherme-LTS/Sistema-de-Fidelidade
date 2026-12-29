"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { ClienteDetails, excluirDadosCliente, limparCpf } from "../clientes.api"
import { formatCPF } from "@/lib/masks"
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

interface ExcluirClienteModalProps {
  cliente: ClienteDetails
  open: boolean
  onOpenChange: (open: boolean) => void
  onExcluido: () => void
}

export function ExcluirClienteModal({ cliente, open, onOpenChange, onExcluido }: ExcluirClienteModalProps) {
  const queryClient = useQueryClient()
  const [cpf, setCpf] = useState("")
  const [pedidoConfirmado, setPedidoConfirmado] = useState(false)
  const cpfConfere = limparCpf(cpf) === limparCpf(cliente.document)

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCpf("")
      setPedidoConfirmado(false)
    }
    onOpenChange(next)
  }

  const mutation = useMutation({
    mutationFn: () => excluirDadosCliente({ id: cliente.id!, document: limparCpf(cpf), pedidoConfirmado }),
    onSuccess: () => {
      toast.success("Dados do cliente excluídos.")
      handleOpenChange(false)
      onExcluido()
      queryClient.removeQueries({ queryKey: ["cliente-extrato", limparCpf(cliente.document)] })
      // O cliente aparece em listas, painel, extratos e auditoria
      queryClient.invalidateQueries()
    },
    onError: (error: Error) => toast.error(error.message || "Não foi possível excluir. Tente de novo."),
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (cpfConfere && pedidoConfirmado && !mutation.isPending) mutation.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !mutation.isPending && handleOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[480px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Excluir dados de {cliente.nome || "cliente sem nome"}?</DialogTitle>
            <DialogDescription>
              Use quando o cliente pedir para sair do programa ou apagar os dados dele. Não dá para desfazer.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4 text-sm">
            <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
              <li>
                <strong className="text-foreground">O cliente perde todo o saldo</strong> nesta loja, de pontos e de cashback.
              </li>
              <li>Nome, CPF e contatos saem da sua lista e do histórico interno.</li>
              <li>Valores e datas das compras ficam sem identificação, para seus totais não mudarem.</li>
              <li>
                Se ele tiver conta no Pontus ou cadastro em outras lojas, isso continua. Para apagar tudo, ele usa Meu Perfil na conta
                dele.
              </li>
            </ul>
            <div className="grid gap-2">
              <Label htmlFor="excluir-cpf">Digite o CPF do cliente para confirmar</Label>
              <Input
                id="excluir-cpf"
                inputMode="numeric"
                autoComplete="off"
                value={cpf}
                onChange={(e) => setCpf(formatCPF(e.target.value))}
                placeholder="000.000.000-00"
                maxLength={14}
                aria-invalid={limparCpf(cpf).length === 11 && !cpfConfere}
                aria-describedby="excluir-cpf-erro"
              />
              <p id="excluir-cpf-erro" role="alert" className="text-xs text-destructive empty:hidden">
                {limparCpf(cpf).length === 11 && !cpfConfere ? "Este CPF não é o do cliente aberto." : null}
              </p>
            </div>
            <div className="flex items-start gap-2">
              <Checkbox
                id="excluir-pedido"
                checked={pedidoConfirmado}
                onCheckedChange={(checked) => setPedidoConfirmado(checked === true)}
              />
              <Label htmlFor="excluir-pedido" className="text-sm font-normal leading-snug">
                Confirmei que o pedido veio do próprio cliente ou do responsável por ele.
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={mutation.isPending || !cpfConfere || !pedidoConfirmado}>
              {mutation.isPending && <Spinner className="mr-2 h-4 w-4" />}
              Excluir dados
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
