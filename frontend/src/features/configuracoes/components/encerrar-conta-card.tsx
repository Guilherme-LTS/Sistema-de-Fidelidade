"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/lib/auth/auth-context"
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
import {
  baixarCopia,
  COPIAS,
  formatarDataDoEncerramento,
  obterEncerramento,
  solicitarEncerramento,
  type ResumoEncerramento,
} from "../encerramento.api"

function textoDoSaldo({ customersWithBalance, points, cashbackCents }: ResumoEncerramento) {
  if (customersWithBalance === 0) return "Nenhum cliente tem saldo a usar agora."
  const partes = [
    points > 0 && `${points.toLocaleString("pt-BR")} ${points === 1 ? "ponto" : "pontos"}`,
    cashbackCents > 0 &&
      `${(cashbackCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} de cashback`,
  ].filter(Boolean)
  const clientes =
    customersWithBalance === 1
      ? "1 cliente ainda tem"
      : `${customersWithBalance.toLocaleString("pt-BR")} clientes ainda têm`
  return `${clientes} ${partes.join(" e ")}. Avise-os para usarem antes.`
}

export function EncerrarContaCard() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [nome, setNome] = useState("")
  const [senha, setSenha] = useState("")

  const isAdmin = user?.role === "admin"
  const { data: resumo, isError } = useQuery({
    queryKey: ["encerramento", user?.tenant_id],
    queryFn: obterEncerramento,
    enabled: isAdmin,
  })

  const copia = useMutation({
    mutationFn: baixarCopia,
    onError: () => toast.error("Não foi possível baixar agora. Tente de novo."),
  })

  const encerrar = useMutation({
    mutationFn: () => solicitarEncerramento({ currentPassword: senha, confirmName: nome }),
    onSuccess: async ({ scheduledFor }) => {
      handleOpenChange(false)
      toast.success(`Encerramento marcado para ${formatarDataDoEncerramento(scheduledFor)}.`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["encerramento"] }),
        queryClient.invalidateQueries({ queryKey: ["auth-profile"] }),
      ])
    },
  })

  function handleOpenChange(next: boolean) {
    if (!next) {
      setNome("")
      setSenha("")
      encerrar.reset()
    }
    setOpen(next)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (nome.trim() && senha && !encerrar.isPending) encerrar.mutate()
  }

  if (!isAdmin) return null

  const marcado = resumo?.scheduledFor
  const acabaAntes = (data: string | null | undefined) =>
    !!resumo && !!data && new Date(data).getTime() < Date.now() + resumo.noticeDays * 24 * 60 * 60 * 1000
  const assinaturaAcabaAntes = acabaAntes(resumo?.subscriptionPeriodEnd)

  return (
    <Card className="border-border/60 shadow-sm">
      <CardHeader>
        <CardTitle>Seus dados e encerramento da conta</CardTitle>
        <CardDescription>Baixe uma cópia do seu programa quando quiser ou encerre a conta do estabelecimento.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Baixar cópia dos dados</h4>
            <p className="text-sm text-muted-foreground">
              Planilhas que abrem no Excel. Elas têm CPF e contato dos clientes: guarde em lugar seguro.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {COPIAS.map(({ tipo, nome: rotulo }) => (
              <Button
                key={tipo}
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-9"
                disabled={copia.isPending}
                onClick={() => copia.mutate(tipo)}
              >
                {copia.isPending && copia.variables === tipo ? (
                  <Spinner className="mr-2 h-4 w-4" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                {rotulo}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Encerrar a conta</h4>
            <p className="text-sm text-muted-foreground">
              {isError
                ? "Não foi possível carregar esta parte. Atualize a página."
                : marcado
                  ? `Marcado para ${formatarDataDoEncerramento(marcado)}. Para desistir, use o aviso no topo da página.`
                  : `Apaga todos os dados do programa ${resumo?.noticeDays ?? 7} dias depois do pedido. Até lá, dá para desistir.`}
            </p>
          </div>
          {resumo && !marcado && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive sm:min-h-9"
              onClick={() => setOpen(true)}
            >
              Encerrar a conta
            </Button>
          )}
        </div>
      </CardContent>

      {resumo && (
        <Dialog open={open} onOpenChange={(next) => !encerrar.isPending && handleOpenChange(next)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
            <form onSubmit={handleSubmit}>
              <DialogHeader>
                <DialogTitle>Encerrar a conta de {user.tenant_name}?</DialogTitle>
                <DialogDescription>
                  Tudo é apagado {resumo.noticeDays} dias depois do pedido. Você pode desistir até lá; depois, não dá para
                  recuperar.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4 text-sm">
                <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                  <li>
                    <strong className="text-foreground">{textoDoSaldo(resumo)}</strong> Cumprir o que foi prometido continua
                    sendo responsabilidade do estabelecimento.
                  </li>
                  <li>Apagamos clientes, compras, pontos, cashback, prêmios, avaliações, imagens e o acesso da equipe.</li>
                  <li>Guardamos só os registros de cobrança, pelo prazo da lei, o aceite dos Termos e a prova do encerramento.</li>
                  {resumo.subscriptionPeriodEnd && (
                    <li>
                      A renovação da assinatura é cancelada agora e não volta sozinha se você desistir. O período já pago que
                      sobrar não é devolvido: para usá-lo até o fim, cancele só a assinatura e encerre a conta depois.
                      {assinaturaAcabaAntes &&
                        ` Sua assinatura termina em ${formatarDataDoEncerramento(resumo.subscriptionPeriodEnd)}, e nesse dia os lançamentos e resgates param.`}
                    </li>
                  )}
                  {resumo.trialEnd && new Date(resumo.trialEnd).getTime() > Date.now() && acabaAntes(resumo.trialEnd) && (
                    <li>
                      Seu teste grátis termina em {formatarDataDoEncerramento(resumo.trialEnd)}, e nesse dia os lançamentos e
                      resgates param.
                    </li>
                  )}
                </ul>
                <div className="grid gap-2">
                  <Label htmlFor="encerrar-nome">
                    Digite o nome do estabelecimento: <strong>{user.tenant_name}</strong>
                  </Label>
                  <Input id="encerrar-nome" autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="encerrar-senha">Digite sua senha</Label>
                  <Input
                    id="encerrar-senha"
                    type="password"
                    autoComplete="current-password"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    aria-invalid={encerrar.isError}
                    aria-describedby="encerrar-erro"
                  />
                  <p id="encerrar-erro" role="alert" className="text-xs text-destructive empty:hidden">
                    {encerrar.isError ? encerrar.error.message || "Não foi possível agora. Tente de novo." : null}
                  </p>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" type="button" onClick={() => handleOpenChange(false)} disabled={encerrar.isPending}>
                  Voltar
                </Button>
                <Button type="submit" variant="destructive" disabled={!nome.trim() || !senha || encerrar.isPending}>
                  {encerrar.isPending && <Spinner className="mr-2 h-4 w-4" />}
                  Encerrar em {resumo.noticeDays} dias
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  )
}
