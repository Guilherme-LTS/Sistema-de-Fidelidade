"use client"

import { useState } from "react"
import { CheckCircle2, Undo2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { ApiError } from "@/lib/api/client"
import { useAuth } from "@/lib/auth/auth-context"
import { cn, formatPoints, getPointName } from "@/lib/utils"
import { applyCpfMask } from "@/lib/validators/cpf"
import { useClienteComExtrato } from "@/features/clientes/hooks/use-clientes"
import { useRecompensas } from "@/features/recompensas/hooks/use-recompensas"
import { useClientOrigin } from "@/features/captacao/hooks/use-link-da-loja"
import { linkDoAviso } from "../aviso-whatsapp"
import type { LancarPontosResponse } from "../transacoes.api"
import { AvisoWhatsapp } from "./aviso-whatsapp"
import { DesfazerLancamentoDialog, type LancamentoParaDesfazer } from "./desfazer-lancamento-dialog"
import { LancamentoForm } from "./lancamento-form"
import { PremiosDoCliente } from "./premios-do-cliente"
import { UltimasMovimentacoes } from "./ultimas-movimentacoes"

interface Props {
  cpf: string
  /** Lançamento ou troca em andamento: sair agora esconderia o resultado. */
  ocupado: boolean
  onProximo: () => void
}

export function AtendimentoCliente({ cpf, ocupado, onProximo }: Props) {
  const { user } = useAuth()
  const pointName = getPointName(user?.point_name)
  const { data, error, isError, isLoading, isFetching, refetch } = useClienteComExtrato(cpf)
  const { recompensas } = useRecompensas()
  const origin = useClientOrigin()
  const [ultimo, setUltimo] = useState<LancarPontosResponse | null>(null)
  const [paraDesfazer, setParaDesfazer] = useState<LancamentoParaDesfazer | null>(null)

  if (isLoading) {
    return (
      <Card className="flex min-h-40 items-center justify-center" role="status" aria-label="Buscando cliente">
        <Spinner className="h-6 w-6 text-primary" />
      </Card>
    )
  }

  if (data === undefined) {
    return (
      <Card className="items-center gap-3 p-8 text-center" role="alert">
        <p className="font-semibold">Não foi possível buscar este cliente</p>
        <p className="text-sm text-muted-foreground">{error instanceof ApiError ? error.message : "Verifique a internet e tente de novo."}</p>
        <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>Tentar de novo</Button>
      </Card>
    )
  }

  // `null` é "não encontrado". Queda de internet cai no erro acima e não vira um cadastro.
  const clienteNovo = data === null
  const cliente = data?.cliente
  // A última atualização falhou: o saldo guardado pode não incluir o que acabou de ser lançado.
  const desatualizado = isError
  const saldo = cliente?.pontosDisponiveis ?? 0
  const pendentes = cliente?.pontosPendentes ?? 0
  const ativos = recompensas.filter((r) => r.isActive).sort((a, b) => a.pointsCost - b.pointsCost)
  const premiosPara = (pontos: number) => ({
    melhorPremio: ativos.filter((r) => r.pointsCost <= pontos).at(-1),
    proximoPremio: ativos.find((r) => r.pointsCost > pontos),
  })
  const { melhorPremio, proximoPremio } = premiosPara(saldo)

  const saldoConfirmado = cliente && !isFetching && !desatualizado

  // Enquanto o saldo novo não chega, os textos previstos ficam invisíveis guardando o espaço.
  // Sem isso os botões descem bem na hora do clique.
  const saldoDaFrase = saldoConfirmado || !ultimo || ultimo.liberadoEm ? saldo : saldo + ultimo.pontosGanhos
  const premiosDaFrase = premiosPara(saldoDaFrase)

  return (
    <div className="space-y-4">
      <Card className="flex-row flex-wrap items-center justify-between gap-4 p-4 sm:p-6">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold">
            {cliente || ultimo ? (cliente ?? ultimo?.cliente)?.nome || "Cliente sem nome" : "Primeira compra nesta loja"}
          </h2>
          <p className="text-sm text-muted-foreground">CPF {applyCpfMask(cpf)}</p>
        </div>
        {(cliente || ultimo) && !desatualizado && (
          <div className="sm:text-right">
            <p className="text-sm text-muted-foreground">Saldo para usar</p>
            <p className={cn("text-3xl font-bold text-primary", !cliente && "invisible")}>
              {formatPoints(cliente ? saldo : saldoDaFrase, pointName)}
            </p>
            {(pendentes > 0 || ultimo?.liberadoEm) && (
              <p className={cn("text-sm text-muted-foreground", !pendentes && "invisible")}>
                Mais {formatPoints(pendentes || ultimo?.pontosGanhos || 0, pointName)} em carência
              </p>
            )}
          </div>
        )}
        {desatualizado && (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-muted-foreground">Não foi possível atualizar o saldo.</p>
            <Button variant="outline" className="h-11" onClick={() => refetch()} disabled={isFetching}>Atualizar saldo</Button>
          </div>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="gap-4 p-4 sm:p-6">
          {ultimo ? (
            <div className="space-y-5" role="status">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-success" aria-hidden />
                <div className="space-y-1">
                  <h3 className="text-2xl font-bold">+{formatPoints(ultimo.pontosGanhos, pointName)}</h3>
                  <p className={cn("text-muted-foreground", !saldoConfirmado && "invisible")}>
                    {premiosDaFrase.melhorPremio ? (
                      <>Avise o cliente: já pode trocar por <strong className="text-foreground">{premiosDaFrase.melhorPremio.name}</strong>.</>
                    ) : premiosDaFrase.proximoPremio ? (
                      <>
                        Falta juntar {formatPoints(premiosDaFrase.proximoPremio.pointsCost - saldoDaFrase, pointName)} para ganhar{" "}
                        <strong className="text-foreground">{premiosDaFrase.proximoPremio.name}</strong>.
                      </>
                    ) : (
                      <>Total agora: {formatPoints(saldoDaFrase, pointName)}.</>
                    )}
                  </p>
                </div>
              </div>
              {/* Servidor ou sessão de antes desta versão não trazem estes dados. */}
              {ultimo.whatsapp && user?.tenant_slug && (
                <AvisoWhatsapp
                  clienteId={ultimo.cliente.id}
                  whatsapp={ultimo.whatsapp}
                  onMudou={(whatsapp) => setUltimo((atual) => atual && { ...atual, whatsapp })}
                  montarLink={(telefone) =>
                    linkDoAviso({
                      telefone,
                      nome: ultimo.cliente.nome,
                      loja: user.tenant_name,
                      pointName,
                      pontosGanhos: ultimo.pontosGanhos,
                      liberadoEm: ultimo.liberadoEm,
                      saldo: saldoConfirmado ? saldo : null,
                      melhorPremio: melhorPremio?.name,
                      proximoPremio: proximoPremio && { nome: proximoPremio.name, faltam: proximoPremio.pointsCost - saldo },
                      url: `${origin}/fidelidade/${user.tenant_slug}`,
                    })
                  }
                />
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                {/* aria-disabled em vez de disabled: um botão desligado perderia o foco automático. */}
                <Button
                  className="h-12 flex-1 text-base aria-disabled:opacity-50"
                  aria-disabled={ocupado}
                  onClick={() => !ocupado && onProximo()}
                  autoFocus
                >
                  Próximo cliente
                </Button>
                <Button variant="outline" className="h-12" onClick={() => setParaDesfazer({ id: ultimo.transacaoId, pontos: ultimo.pontosGanhos })}>
                  <Undo2 aria-hidden /> Desfazer
                </Button>
              </div>
            </div>
          ) : (
            <LancamentoForm cpf={cpf} clienteNovo={clienteNovo} onLancado={setUltimo} />
          )}
        </Card>

        <PremiosDoCliente cpf={cpf} saldo={desatualizado ? null : saldo} />
      </div>

      {data && data.extrato.length > 0 && (
        <UltimasMovimentacoes extrato={data.extrato} onDesfazer={setParaDesfazer} />
      )}

      <DesfazerLancamentoDialog
        cpf={cpf}
        lancamento={paraDesfazer}
        onFechar={() => setParaDesfazer(null)}
        onDesfeito={(id) => {
          if (ultimo?.transacaoId === id) setUltimo(null)
        }}
      />
    </div>
  )
}
