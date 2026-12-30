"use client"

import { useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { routes } from "@/config/routes"
import { useBonusConfig } from "@/features/captacao/hooks/use-captacao"
import { useClientOrigin } from "@/features/captacao/hooks/use-link-da-loja"
import { useFidelidadeConfig, useRestaurante } from "@/features/configuracoes/hooks/use-configuracoes"
import { useRecompensas } from "@/features/recompensas/hooks/use-recompensas"
import { useAuth } from "@/lib/auth/auth-context"
import { formatPoints, getPointName } from "@/lib/utils"
import { Cartaz, type DadosDoCartaz } from "./cartaz"

const MAX_PREMIOS = 3
const MAX_TITULO = 30

const FOLHAS = {
  a4: { nome: "Um cartaz", detalhe: "Folha A4 inteira, para parede ou porta.", copias: 1, pagina: "A4 portrait" },
  a5: { nome: "Dois menores", detalhe: "Dois na mesma folha A4. Corte ao meio para balcão e mesas.", copias: 2, pagina: "A4 landscape" },
} as const

type Folha = keyof typeof FOLHAS

const semInscricao = () => () => {}

/** Cópia que só aparece no papel. Fica direto no `body` para o resto do painel poder sumir na impressão. */
function CartazParaImprimir({ folha, dados }: { folha: Folha; dados: DadosDoCartaz }) {
  const noNavegador = useSyncExternalStore(semInscricao, () => true, () => false)
  if (!noNavegador) return null

  const { copias, pagina } = FOLHAS[folha]
  return createPortal(
    <div id="cartaz-impressao" aria-hidden>
      <style>{`
        #cartaz-impressao { display: none; }
        @media print {
          @page { size: ${pagina}; margin: 0; }
          html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
          body > *:not(#cartaz-impressao) { display: none !important; }
          #cartaz-impressao { display: flex; width: 100%; break-inside: avoid; }
          #cartaz-impressao > div { flex: 0 0 ${100 / copias}%; width: ${100 / copias}%; }
          /* Folga mínima: sem ela, o arredondamento da altura cria uma segunda folha em branco. */
          #cartaz-impressao > div > div { width: 99.5%; margin: 0 auto; }
        }
      `}</style>
      {Array.from({ length: copias }, (_, i) => (
        <div key={i}><Cartaz {...dados} /></div>
      ))}
    </div>,
    document.body
  )
}

export function CartazView() {
  const { user } = useAuth()
  const origin = useClientOrigin()
  const loja = useBonusConfig(user?.tenant_id)
  const { query: restaurante } = useRestaurante()
  const { query: regra } = useFidelidadeConfig()
  const { recompensas, isLoading: carregandoPremios, isError: erroPremios } = useRecompensas()

  const soCashback = user?.loyalty_enabled === false
  const tituloPadrao = soCashback ? "Aqui sua compra dá cashback" : "Aqui seu CPF vale prêmio"

  const [folha, setFolha] = useState<Folha>("a4")
  const [titulo, setTitulo] = useState<string | null>(null)
  const [escolhidos, setEscolhidos] = useState<number[] | null>(null)

  const consultas = [loja, restaurante, regra]
  if (consultas.some((c) => c.isError) || erroPremios) {
    return (
      <Card className="items-center gap-3 p-8 text-center" role="alert">
        <p className="font-semibold">Não foi possível montar o cartaz</p>
        <p className="text-sm text-muted-foreground">Verifique a internet e tente de novo.</p>
        <Button variant="outline" className="h-11" onClick={() => window.location.reload()}>Tentar de novo</Button>
      </Card>
    )
  }
  if (!loja.data || !restaurante.data || !regra.data || carregandoPremios) {
    return <Skeleton className="h-96 w-full rounded-xl" />
  }
  if (soCashback && !user?.cashback_enabled) {
    return (
      <Card className="items-center gap-3 p-8 text-center">
        <p className="font-semibold">Ative pontos ou cashback para criar o cartaz</p>
        <p className="text-sm text-muted-foreground">Hoje a loja só cadastra clientes, então ainda não há benefício para anunciar.</p>
        <Button asChild className="h-11">
          <Link href={routes.admin.configuracoes}>Abrir configurações</Link>
        </Button>
      </Card>
    )
  }
  if (!loja.data.tenantSlug) {
    return (
      <Card className="items-center gap-3 p-8 text-center" role="alert">
        <p className="font-semibold">Sua loja ainda não tem um endereço na internet</p>
        <p className="text-sm text-muted-foreground">Sem ele o QR Code não funciona. Fale com o suporte do Pontus para criar.</p>
      </Card>
    )
  }

  const pontos = getPointName(regra.data.pointName).toLowerCase()
  const ativos = soCashback ? [] : recompensas.filter((r) => r.isActive).sort((a, b) => a.pointsCost - b.pointsCost)
  const sugeridos = ativos.slice(0, MAX_PREMIOS).map((r) => r.id)
  // Só conta prêmio ativo: um que saiu do ar e voltou não pode passar do limite.
  const soAtivos = (ids: number[]) => ids.filter((id) => ativos.some((r) => r.id === id)).slice(0, MAX_PREMIOS)
  const marcados = soAtivos(escolhidos ?? sugeridos)
  const premios = ativos.filter((r) => marcados.includes(r.id))
  const reaisPorPonto = Number(regra.data.pointsConversionReal)

  const ganho = `Cada ${reaisPorPonto.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} vale ${formatPoints(1, regra.data.pointName)}.`

  const dados: DadosDoCartaz = {
    loja: restaurante.data.tradingName || restaurante.data.name,
    logoUrl: restaurante.data.logoUrl,
    titulo: titulo?.trim() || tituloPadrao,
    // Sem prêmios, os passos já dizem para falar o CPF: não repete.
    regra: soCashback ? undefined : premios.length > 0 ? `Fale seu CPF ao pagar.\n${ganho}` : ganho,
    premios: premios.map((r) => ({ id: r.id, nome: r.name, custo: formatPoints(r.pointsCost, regra.data.pointName) })),
    passos: soCashback
      ? ["Fale seu CPF ao pagar", "Receba cashback", "Use em outra compra"]
      : ["Fale seu CPF ao pagar", `Junte ${pontos}`, "Troque por prêmios"],
    url: `${origin}/fidelidade/${loja.data.tenantSlug}`,
  }

  const alternar = (id: number) =>
    setEscolhidos((atuais) => {
      const base = soAtivos(atuais ?? sugeridos)
      return base.includes(id) ? base.filter((m) => m !== id) : [...base, id]
    })

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <Card className="gap-6 p-4 sm:p-6">
        <fieldset className="space-y-3">
          <legend className="text-base font-semibold">Tamanho</legend>
          <RadioGroup value={folha} onValueChange={(v) => setFolha(v as Folha)} className="gap-2">
            {(Object.keys(FOLHAS) as Folha[]).map((f) => (
              <Label key={f} htmlFor={`folha-${f}`} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal has-data-[state=checked]:border-primary">
                <RadioGroupItem id={`folha-${f}`} value={f} />
                <span>
                  <span className="block font-medium">{FOLHAS[f].nome}</span>
                  <span className="block text-sm text-muted-foreground">{FOLHAS[f].detalhe}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>

        <div className="space-y-2">
          <Label htmlFor="titulo-cartaz" className="text-base font-semibold">Frase principal</Label>
          <Input
            id="titulo-cartaz"
            className="h-11"
            value={titulo ?? tituloPadrao}
            maxLength={MAX_TITULO}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </div>

        {!soCashback && (
          <fieldset className="space-y-3">
            <legend className="text-base font-semibold">Prêmios no cartaz (até {MAX_PREMIOS})</legend>
            {ativos.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum prêmio ativo.{" "}
                <Link href={routes.admin.recompensas} className="font-medium text-primary underline underline-offset-4">
                  Cadastrar prêmio
                </Link>
              </p>
            ) : (
              <div className="max-h-72 divide-y overflow-y-auto">
                {ativos.map((r) => {
                  const marcado = marcados.includes(r.id)
                  return (
                    <Label key={r.id} htmlFor={`premio-${r.id}`} className="flex min-h-12 cursor-pointer items-center gap-3 py-2 font-normal">
                      <Checkbox
                        id={`premio-${r.id}`}
                        checked={marcado}
                        disabled={!marcado && premios.length >= MAX_PREMIOS}
                        onCheckedChange={() => alternar(r.id)}
                      />
                      <span className="min-w-0 flex-1 break-words">{r.name}</span>
                      <span className="max-w-[45%] shrink-0 text-right text-sm text-muted-foreground [overflow-wrap:anywhere]">{formatPoints(r.pointsCost, regra.data.pointName)}</span>
                    </Label>
                  )
                })}
              </div>
            )}
          </fieldset>
        )}

        <div className="space-y-2">
          <Button className="h-12 w-full text-base" onClick={() => window.print()}>
            <Printer aria-hidden /> Imprimir ou salvar em PDF
          </Button>
          <p className="text-sm text-muted-foreground">
            Para mandar a uma gráfica, escolha &quot;Salvar como PDF&quot; na janela de impressão. Se mudar um prêmio ou a regra de pontos, imprima de novo.
          </p>
        </div>
      </Card>

      <div className="overflow-hidden rounded-lg border shadow-sm" role="img" aria-label={`Prévia do cartaz: ${dados.titulo}`}>
        <Cartaz {...dados} />
      </div>

      <CartazParaImprimir folha={folha} dados={dados} />
    </div>
  )
}
