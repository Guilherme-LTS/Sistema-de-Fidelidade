import { api } from "@/lib/api/client"
import type { TeamRole } from "@/lib/api/types"

export type { TeamRole }

export interface Usuario {
  id: string
  tenantId: string
  userId: string | null
  name: string
  email: string | null
  phone: string | null
  role: TeamRole
  isActive: boolean
  status?: "active" | "pending" | "declined" | "revoked"
  maxDiscountBps?: number
  hasPin?: boolean
  pinHash?: string | null
  permissions?: Record<string, boolean> | null
  createdAt: string
  updatedAt: string
}

export interface CriarUsuarioDTO {
  name?: string
  email: string
  password?: string
  role: TeamRole
}

export interface AtualizarUsuarioDTO {
  name?: string
  role?: TeamRole
}

export interface AtualizarPermissoesDTO {
  maxDiscountBps?: number
  role?: TeamRole
  permissions?: Record<string, boolean> | null
}

export const usuariosApi = {
  listar: async (): Promise<Usuario[]> => {
    const res = await api.get<{ success: boolean; data: Usuario[] }>("/usuarios")
    return res.data
  },

  criar: async (data: CriarUsuarioDTO): Promise<Usuario> => {
    const res = await api.post<{ success: boolean; data: Usuario }>("/usuarios", data)
    return res.data
  },

  atualizar: async (id: string, data: AtualizarUsuarioDTO): Promise<Usuario> => {
    const res = await api.put<{ success: boolean; data: Usuario }>(`/usuarios/${id}`, data)
    return res.data
  },

  alterarStatus: async (id: string, isActive: boolean): Promise<Usuario> => {
    const res = await api.patch<{ success: boolean; data: Usuario }>(`/usuarios/${id}/status`, { isActive })
    return res.data
  },

  excluir: async (id: string): Promise<void> => {
    await api.delete(`/usuarios/${id}`)
  },

  definirPin: async (id: string, pin: string): Promise<{ id: string; hasPin: boolean }> => {
    const res = await api.put<{ success: boolean; data: { id: string; hasPin: boolean } }>(`/usuarios/${id}/pin`, { pin })
    return res.data
  },

  atualizarPermissoes: async (id: string, data: AtualizarPermissoesDTO): Promise<{
    id: string
    name: string
    role: TeamRole
    maxDiscountBps: number
    permissions: Record<string, boolean> | null
  }> => {
    const res = await api.put<{
      success: boolean
      data: {
        id: string
        name: string
        role: TeamRole
        maxDiscountBps: number
        permissions: Record<string, boolean> | null
      }
    }>(`/usuarios/${id}/permissions`, data)
    return res.data
  },
}
