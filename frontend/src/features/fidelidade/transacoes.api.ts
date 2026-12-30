import { api } from "@/lib/api/client"

export interface LancarPontosInput {
  document: string
  valor: number
  nome?: string
  lgpdConsentimento?: boolean
}

export interface LancarPontosResponse {
  transacaoId: number
  pontosGanhos: number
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

export async function desfazerLancamento(transacaoId: number): Promise<{ pontosDesfeitos: number }> {
  const response = await api.post<{ success: boolean; data: { pontosDesfeitos: number } }>(`/transacoes/${transacaoId}/desfazer`)
  return response.data
}
