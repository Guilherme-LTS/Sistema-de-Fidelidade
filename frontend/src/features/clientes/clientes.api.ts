import { api, ApiError } from "@/lib/api/client"

export interface Cliente {
  id: string | null
  nome: string | null
  document: string
  isGlobalOnly?: boolean
  existsGlobally?: boolean
  hasActiveAccount?: boolean
}

export interface ClienteDetails extends Cliente {
  pontosDisponiveis: number
  pontosPendentes: number
  pontosExpirando: number
  dataProximaExpiracao?: string
}

export interface ExtratoItem {
  data: string
  tipo: "credito" | "debito" | "expirado"
  descricao: string
  pontos: number
  /** Só nos lançamentos de pontos. */
  transacaoId?: number
  podeDesfazer?: boolean
}

export interface ListarClientesInput {
  busca?: string
  page: number
  limit?: number
}

export interface ListarClientesResponse {
  clientes: Cliente[]
  total: number
  paginaAtual: number
  totalPaginas: number
}

export interface ConsultarClienteResponse {
  cliente: ClienteDetails
  extrato: ExtratoItem[]
}

export function limparCpf(cpf: string): string {
  return cpf.replace(/\D/g, "")
}

export async function listarClientes(params: ListarClientesInput): Promise<ListarClientesResponse> {
  const searchParams = new URLSearchParams()
  searchParams.set("page", params.page.toString())
  searchParams.set("limit", (params.limit || 15).toString())
  if (params.busca) {
    searchParams.set("busca", params.busca)
  }

  const response = await api.get<{ success: boolean; data: ListarClientesResponse }>(`/clientes?${searchParams.toString()}`)
  return response.data
}

/** `null` quer dizer que o CPF ainda não é cliente desta loja; qualquer outra falha é erro. */
export async function consultarClienteComExtrato(cpf: string): Promise<ConsultarClienteResponse | null> {
  try {
    const response = await api.get<{ success: boolean; data: ConsultarClienteResponse }>(`/clientes/${cpf}/saldo`)
    return response.data
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export async function cadastrarCliente(input: { nome?: string; document: string; lgpdConsentimento: boolean }): Promise<Cliente> {
  const response = await api.post<{ success: boolean; data: Cliente }>("/clientes", input)
  return response.data
}

export async function confirmarAcessoCliente(input: { document: string; code: string; identidadeConferida: boolean }) {
  const response = await api.post<{ success: boolean; data: { nome: string | null; maskedEmail: string } }>(
    "/clientes/confirmar-acesso",
    input
  )
  return response.data
}

/** Pedido do cliente (LGPD): tira os dados dele desta loja. Não tem volta. */
export async function excluirDadosCliente(input: { id: string; document: string; pedidoConfirmado: boolean }): Promise<void> {
  const { id, ...body } = input
  await api.post(`/clientes/${id}/excluir`, body)
}

export async function buscarClientePorCpf(cpf: string): Promise<Cliente | null> {
  const cpfLimpo = limparCpf(cpf)
  if (cpfLimpo.length !== 11) return null

  try {
    const response = await api.get<{ success: boolean; data: Cliente | null }>(`/clientes/documento/${cpfLimpo}`)
    return response.data
  } catch (error) {
    return null
  }
}
