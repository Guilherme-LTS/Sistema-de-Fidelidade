import { api } from "@/lib/api/client"

export interface LancarPontosInput {
  document: string
  valor: number
  nome?: string
  lgpdConsentimento?: boolean
}

export interface WhatsappDoCliente {
  /** `null` quando o cliente não autorizou esta loja. */
  telefone: string | null
  temConta: boolean
}

export interface LancarPontosResponse {
  transacaoId: number
  pontosGanhos: number
  liberadoEm: string | null
  whatsapp: WhatsappDoCliente
  cliente: {
    id: number
    nome: string | null
    document: string
  }
}

export async function lancarPontos(input: LancarPontosInput): Promise<LancarPontosResponse> {
  const response = await api.post<{ success: boolean; data: LancarPontosResponse }>("/transacoes", input)
  return response.data
}

/** Só chame com a autorização dita pelo cliente: o servidor registra quem marcou. */
export async function autorizarWhatsapp(clienteId: number, telefone: string): Promise<WhatsappDoCliente> {
  const response = await api.put<{ success: boolean; data: WhatsappDoCliente }>(`/clientes/${clienteId}/whatsapp`, {
    telefone,
    autorizado: true,
  })
  return response.data
}

export async function removerWhatsapp(clienteId: number): Promise<WhatsappDoCliente> {
  const response = await api.delete<{ success: boolean; data: WhatsappDoCliente }>(`/clientes/${clienteId}/whatsapp`)
  return response.data
}

export async function desfazerLancamento(transacaoId: number): Promise<{ pontosDesfeitos: number }> {
  const response = await api.post<{ success: boolean; data: { pontosDesfeitos: number } }>(`/transacoes/${transacaoId}/desfazer`)
  return response.data
}
