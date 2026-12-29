"use client"

import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { useConsumerAuth } from "../contexts/consumer-auth-context"
import { excluirContaConsumer } from "../consumer.api"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"

export function ExcluirContaCard({ lojas }: { lojas: string[] }) {
  const { logout } = useConsumerAuth()
  const [open, setOpen] = useState(false)
  const [senha, setSenha] = useState("")

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setSenha("")
      mutation.reset()
    }
    setOpen(next)
  }

  const mutation = useMutation({
    mutationFn: () => excluirContaConsumer(senha),
    onSuccess: async () => {
      toast.success("Sua conta e seus dados foram excluídos.")
      await logout()
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (senha && !mutation.isPending) mutation.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Excluir minha conta</CardTitle>
        <CardDescription>
          Apaga seus dados pessoais do Pontus e encerra seu saldo em todos os estabelecimentos.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex justify-end">
        <Button
          variant="outline"
          className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setOpen(true)}
        >
          Excluir minha conta
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={(next) => !mutation.isPending && !mutation.isSuccess && handleOpenChange(next)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[480px]">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>Excluir sua conta?</DialogTitle>
              <DialogDescription>A exclusão é na hora e não dá para desfazer.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4 text-sm">
              <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                <li>
                  <strong className="text-foreground">Você perde todo o saldo</strong> de pontos e cashback
                  {lojas.length > 0 ? ` em: ${lojas.join(", ")}.` : "."}
                </li>
                <li>Apagamos nome, CPF, contatos, avisos, comentários e seu acesso com senha.</li>
                <li>
                  O que fica: valores e datas das compras e notas de avaliação, sem nada que identifique você, para as contas
                  do estabelecimento continuarem certas.
                </li>
                <li>Se você também trabalha em um estabelecimento no Pontus, esse acesso continua.</li>
              </ul>
              <div className="grid gap-2">
                <Label htmlFor="excluir-senha">Digite sua senha para confirmar</Label>
                <Input
                  id="excluir-senha"
                  type="password"
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  aria-invalid={mutation.isError}
                  aria-describedby="excluir-senha-erro"
                />
                <p id="excluir-senha-erro" role="alert" className="text-xs text-destructive empty:hidden">
                  {mutation.isError ? mutation.error.message || "Não foi possível excluir agora. Tente de novo." : null}
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => handleOpenChange(false)}
                disabled={mutation.isPending || mutation.isSuccess}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={!senha || mutation.isPending || mutation.isSuccess}>
                {mutation.isPending && <Spinner className="mr-2 h-4 w-4" />}
                Excluir minha conta
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
