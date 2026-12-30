"use client"

import { useState } from "react"
import { useIsMutating } from "@tanstack/react-query"
import { Search } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { applyCpfMask, isValidCpf } from "@/lib/validators/cpf"
import { limparCpf } from "@/features/clientes/clientes.api"
import { OPERACAO_CAIXA } from "@/features/resgates/hooks/use-resgates"
import { useAuth } from "@/lib/auth/auth-context"
import { getPointName } from "@/lib/utils"
import { AtendimentoCliente } from "./atendimento-cliente"

/** O caixa digita o CPF uma vez e faz tudo ali: vê o saldo, lança, troca por prêmio e corrige. */
export function CaixaView() {
  const { user } = useAuth()
  const pointName = getPointName(user?.point_name).toLowerCase()
  const [cpf, setCpf] = useState("")
  // Trocar de CPF no meio da operação esconderia a confirmação dela.
  const ocupado = useIsMutating({ mutationKey: [OPERACAO_CAIXA] }) > 0

  if (user?.role === "novato") {
    return (
      <Card>
        <CardContent className="py-10 text-center">
          <p className="font-semibold">Seu acesso ainda não permite atender no caixa</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Peça a quem administra a loja para mudar o seu perfil para Operador em Equipe.
          </p>
        </CardContent>
      </Card>
    )
  }

  const completo = limparCpf(cpf).length === 11
  const valido = completo && isValidCpf(cpf)

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-6">
        <div className="max-w-md space-y-2">
          <Label htmlFor="cpf-caixa" className="text-base font-semibold">CPF do cliente</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              id="cpf-caixa"
              value={cpf}
              onChange={(e) => setCpf(applyCpfMask(e.target.value))}
              placeholder="000.000.000-00"
              readOnly={ocupado}
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={14}
              aria-invalid={completo && !valido}
              aria-describedby={valido ? undefined : "cpf-caixa-ajuda"}
              className="h-14 pl-12 text-xl font-semibold tracking-wide md:text-xl"
            />
          </div>
          {!valido && <p
            id="cpf-caixa-ajuda"
            role={completo && !valido ? "alert" : undefined}
            className={completo && !valido ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
          >
            {completo && !valido
              ? "CPF inválido. Confira os números com o cliente."
              : `Digite o CPF para ver o saldo, lançar ${pointName} ou trocar por prêmio.`}
          </p>}
        </div>
      </Card>

      {valido && (
        <AtendimentoCliente
          key={limparCpf(cpf)}
          cpf={limparCpf(cpf)}
          ocupado={ocupado}
          onProximo={() => {
            setCpf("")
            document.getElementById("cpf-caixa")?.focus()
          }}
        />
      )}
    </div>
  )
}
