"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { MessageCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { formatPhone } from "@/lib/masks"
import { useWhatsappDoCliente } from "../hooks/use-whatsapp-do-cliente"
import type { WhatsappDoCliente } from "../transacoes.api"

interface Props {
  clienteId: number
  whatsapp: WhatsappDoCliente
  /** Monta o endereço da conversa para o número autorizado. */
  montarLink: (telefone: string) => string
  onMudou: (whatsapp: WhatsappDoCliente) => void
}

export function AvisoWhatsapp({ clienteId, whatsapp, montarLink, onMudou }: Props) {
  const { autorizar, remover } = useWhatsappDoCliente(clienteId)
  const [editando, setEditando] = useState(false)
  const acao = useRef<HTMLAnchorElement & HTMLButtonElement>(null)
  const fechou = useRef(false)
  const [telefone, setTelefone] = useState("")
  const [autorizou, setAutorizou] = useState(false)
  const [erro, setErro] = useState<{ campo: "telefone" | "autorizou"; texto: string } | null>(null)
  const salvando = autorizar.isPending || remover.isPending

  // Ao fechar o formulário, o foco vai para a ação que ele liberou.
  useEffect(() => {
    if (!editando && fechou.current) acao.current?.focus()
    fechou.current = false
  }, [editando])

  const fechar = () => {
    fechou.current = true
    setEditando(false)
    setTelefone("")
    setAutorizou(false)
    setErro(null)
  }
  const aoSalvar = {
    onSuccess: (novo: WhatsappDoCliente) => {
      onMudou(novo)
      fechar()
    },
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    if (salvando) return
    if (telefone.replace(/\D/g, "").length < 10) return setErro({ campo: "telefone", texto: "Digite o número com DDD." })
    if (!autorizou) {
      return setErro({ campo: "autorizou", texto: "Pergunte ao cliente e marque a autorização para continuar." })
    }
    setErro(null)
    autorizar.mutate(telefone, aoSalvar)
  }

  if (editando) {
    return (
      <form onSubmit={enviar} className="space-y-4 rounded-lg border p-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor="whatsapp-cliente">WhatsApp do cliente</Label>
          <Input
            id="whatsapp-cliente"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            placeholder="(11) 99999-9999"
            value={telefone}
            onChange={(e) => {
              setTelefone(formatPhone(e.target.value))
              setErro(null)
            }}
            aria-invalid={erro?.campo === "telefone"}
            aria-describedby={erro?.campo === "telefone" ? "whatsapp-cliente-erro" : undefined}
            className="h-11"
          />
          {erro?.campo === "telefone" && (
            <p id="whatsapp-cliente-erro" role="alert" className="text-sm text-destructive">{erro.texto}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="whatsapp-autorizou" className="flex cursor-pointer items-start gap-3 font-normal leading-snug">
            <Checkbox
              id="whatsapp-autorizou"
              checked={autorizou}
              onCheckedChange={(v) => {
                setAutorizou(v === true)
                setErro(null)
              }}
              aria-invalid={erro?.campo === "autorizou"}
              className="mt-0.5 size-5"
            />
            <span>O cliente autorizou esta loja a enviar avisos do programa de fidelidade pelo WhatsApp.</span>
          </Label>
          {erro?.campo === "autorizou" && <p role="alert" className="text-sm text-destructive">{erro.texto}</p>}
        </div>
        <div className="flex gap-2">
          <Button type="submit" className="h-11 flex-1" disabled={salvando}>
            {autorizar.isPending ? <><Spinner /> Salvando...</> : "Salvar WhatsApp"}
          </Button>
          <Button type="button" variant="outline" className="h-11" onClick={fechar} disabled={salvando}>Cancelar</Button>
        </div>
        {whatsapp.telefone && (
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full text-destructive hover:text-destructive"
            onClick={() => remover.mutate(undefined, aoSalvar)}
            disabled={salvando}
          >
            Cliente não quer mais avisos
          </Button>
        )}
      </form>
    )
  }

  if (whatsapp.telefone) {
    return (
      <div className="space-y-1">
        <Button asChild variant="outline" className="h-12 w-full text-base">
          <a ref={acao} href={montarLink(whatsapp.telefone)} target="_blank" rel="noopener noreferrer">
            <MessageCircle aria-hidden /> Avisar no WhatsApp
          </a>
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-muted-foreground">
          <span>Número com final {whatsapp.telefone.slice(-4)}. Você revisa e envia.</span>
          {!whatsapp.temConta && (
            <Button variant="link" className="h-11 px-0" onClick={() => setEditando(true)}>Trocar número</Button>
          )}
        </div>
      </div>
    )
  }

  if (whatsapp.temConta) {
    return (
      <p className="text-sm text-muted-foreground">
        Para receber avisos no WhatsApp, o cliente liga essa opção no perfil dele no Pontus.
      </p>
    )
  }

  return (
    <Button variant="outline" className="h-12 w-full" onClick={() => setEditando(true)} ref={acao}>
      <MessageCircle aria-hidden /> Cadastrar WhatsApp do cliente
    </Button>
  )
}
