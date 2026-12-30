"use client"

import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { useFidelidadeConfig } from "@/features/configuracoes/hooks/use-configuracoes"
import { useAuth } from "@/lib/auth/auth-context"
import { formatPoints, getPointName } from "@/lib/utils"
import { useLancarPontos } from "../hooks/use-transacoes"
import type { LancamentoParaDesfazer } from "./desfazer-lancamento-dialog"

const emReais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })

interface Props {
  cpf: string
  clienteNovo: boolean
  onLancado: (lancamento: LancamentoParaDesfazer) => void
}

export function LancamentoForm({ cpf, clienteNovo, onLancado }: Props) {
  const { user } = useAuth()
  const pointName = getPointName(user?.point_name)
  const { query: config } = useFidelidadeConfig()
  const lancar = useLancarPontos()
  const [centavos, setCentavos] = useState(0)
  const [nome, setNome] = useState("")
  const [autorizou, setAutorizou] = useState(false)
  const [erro, setErro] = useState<{ campo: "valor" | "autorizou"; texto: string } | null>(null)

  const reaisPorPonto = config.data?.pointsConversionReal
  const pontos = reaisPorPonto ? Math.floor(centavos / 100 / reaisPorPonto) : null

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (lancar.isPending) return
    if (centavos === 0) return setErro({ campo: "valor", texto: "Digite o valor da compra." })
    if (clienteNovo && !autorizou) {
      return setErro({ campo: "autorizou", texto: "Pergunte ao cliente e marque a autorização para continuar." })
    }
    setErro(null)

    lancar.mutate(
      {
        document: cpf,
        valor: centavos / 100,
        nome: clienteNovo && nome.trim() ? nome.trim() : undefined,
        lgpdConsentimento: clienteNovo ? autorizou : undefined,
      },
      { onSuccess: (r) => onLancado({ id: r.transacaoId, pontos: r.pontosGanhos }) }
    )
  }

  return (
    <form onSubmit={enviar} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="valor-compra" className="text-base font-semibold">Valor da compra</Label>
        <Input
          id="valor-compra"
          value={centavos ? emReais(centavos) : ""}
          onChange={(e) => {
            setCentavos(Number(e.target.value.replace(/\D/g, "").slice(0, 9)))
            setErro(null)
          }}
          placeholder="R$ 0,00"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          aria-invalid={erro?.campo === "valor"}
          aria-describedby="valor-compra-ajuda"
          className="h-14 text-2xl font-bold md:text-2xl"
        />
        <p id="valor-compra-ajuda" className="text-sm text-muted-foreground" aria-live="polite">
          {erro?.campo === "valor" ? (
            <span className="text-destructive">{erro.texto}</span>
          ) : reaisPorPonto && centavos > 0 && pontos === 0 ? (
            `Compra mínima para ganhar ${pointName.toLowerCase()}: ${emReais(reaisPorPonto * 100)}.`
          ) : pontos ? (
            <>O cliente vai ganhar <strong className="text-foreground">{formatPoints(pontos, pointName)}</strong>.</>
          ) : reaisPorPonto ? (
            `Cada ${emReais(reaisPorPonto * 100)} vale ${formatPoints(1, pointName)}.`
          ) : null}
        </p>
      </div>

      {clienteNovo && (
        <>
          <div className="space-y-2">
            <Label htmlFor="nome-cliente">Nome do cliente (opcional)</Label>
            <Input
              id="nome-cliente"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Maria Souza"
              autoComplete="off"
              maxLength={120}
              className="h-11"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="autorizou" className="flex cursor-pointer items-start gap-3 rounded-lg border p-4 font-normal leading-snug">
              <Checkbox
                id="autorizou"
                checked={autorizou}
                onCheckedChange={(v) => {
                  setAutorizou(v === true)
                  setErro(null)
                }}
                aria-invalid={erro?.campo === "autorizou"}
                className="mt-0.5 size-5"
              />
              <span>O cliente autorizou guardar o CPF e o nome para participar do programa de fidelidade.</span>
            </Label>
            {erro?.campo === "autorizou" && <p role="alert" className="text-sm text-destructive">{erro.texto}</p>}
          </div>
        </>
      )}

      <Button type="submit" className="h-12 w-full text-base" disabled={lancar.isPending || pontos === 0 && centavos > 0}>
        {lancar.isPending ? <><Spinner /> Lançando...</> : `Lançar ${pointName.toLowerCase()}`}
      </Button>
    </form>
  )
}
