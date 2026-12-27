import { clientEnv } from "@/config/env.client"
import { getStoredAdminToken, getStoredConsumerToken, clearStoredAdminToken, clearStoredConsumerToken, setStoredAdminToken } from "@/lib/auth/session"
import { supabaseAdminClient, supabaseConsumerClient } from "@/lib/supabase-clients"
import { toast } from "sonner"

export type RequestOptions = RequestInit & {
  authToken?: string | null
  idempotencyKey?: string
  terminalId?: string
  supervisorPin?: string
  skipAuthRedirect?: boolean
}

export class ApiError extends Error {
  constructor(
    public readonly message: string,
    public readonly status: number,
    public readonly payload?: unknown,
  ) {
    super(message)
    this.name = "ApiError"
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}, _retried = false): Promise<T> {
  const { authToken, idempotencyKey, terminalId, supervisorPin, skipAuthRedirect, headers, ...requestInit } = options

  // Obtém o token mantido atualizado pelo respectivo AuthContext
  let token = authToken
  const isConsumerPath = path.startsWith("/consumer") || path.startsWith("/public/consumer")
  if (token === undefined) {
    token = isConsumerPath ? getStoredConsumerToken() : getStoredAdminToken()
  }

  let activeTenantId: string | null = null
  if (typeof window !== "undefined" && !isConsumerPath) {
    activeTenantId = localStorage.getItem("activeTenantId")
  }

  const headersToUse: HeadersInit = {
    ...(requestInit.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(activeTenantId ? { "x-tenant-id": activeTenantId } : {}),
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    ...(terminalId ? { "X-Terminal-Id": terminalId } : {}),
    ...(supervisorPin ? { "X-Supervisor-Pin": supervisorPin } : {}),
    ...headers,
  }

  const response = await fetch(`${clientEnv.NEXT_PUBLIC_API_URL}${path}`, {
    ...requestInit,
    headers: headersToUse,
    cache: "no-store",
  })

  const contentType = response.headers.get("content-type")
  const payload = contentType?.includes("application/json") ? await response.json() : await response.text()

  if (!response.ok) {
    let message = `Erro na API (${response.status})`
    if (typeof payload === "object" && payload) {
      if ("error" in payload) {
        const errorObj = (payload as Record<string, unknown>).error
        if (typeof errorObj === "object" && errorObj !== null) {
          const err = errorObj as { message?: string; code?: string; details?: Array<{ message?: string; path?: string }> }
          if (err.message) {
            message = err.message
            if (err.code === "VALIDATION_ERROR" && Array.isArray(err.details)) {
              const detailsMsg = err.details
                .map((d) => d.message || `${d.path}: ${d.message}`)
                .join(", ")
              if (detailsMsg) {
                message = detailsMsg
              }
            }
          } else {
            message = JSON.stringify(errorObj)
          }
        } else if (typeof errorObj === "string") {
          message = errorObj
        }
      } else if ("message" in payload && typeof (payload as { message?: unknown }).message === "string") {
        message = (payload as { message: string }).message
      }
    }

    if (response.status === 401 && typeof window !== "undefined") {
      const currentPath = window.location.pathname
      const isPosOrKds =
        skipAuthRedirect === true ||
        currentPath.startsWith("/pdv") ||
        currentPath.startsWith("/kds")

      if (!isConsumerPath && isPosOrKds) {
        if (!_retried) {
          try {
            const { data } = await supabaseAdminClient.auth.refreshSession()
            const newToken = data.session?.access_token
            if (newToken) {
              setStoredAdminToken(newToken)
              return apiRequest<T>(path, { ...options, authToken: newToken }, true)
            }
          } catch {
            // Mantém o modo offline do PDV vivo lançando ApiError abaixo
          }
        }
        throw new ApiError(message, response.status, payload)
      }

      if (isConsumerPath) {
        clearStoredConsumerToken()
        supabaseConsumerClient.auth.signOut().then(() => {
          if (!window.location.pathname.includes("/acesso")) {
            window.location.href = `/acesso?expired=true`
          }
        })
      } else {
        clearStoredAdminToken()
        supabaseAdminClient.auth.signOut().then(() => {
          if (!window.location.pathname.includes("/login")) {
            window.location.href = `/login?expired=true`
          }
        })
      }
    }

    if (response.status === 402) {
      if (typeof window !== "undefined") {
        toast.error("Operação suspensa. Regularize sua assinatura para realizar novas ações.")
      }
    }

    throw new ApiError(message, response.status, payload)
  }

  return payload as T
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { method: "GET", ...options }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...options,
    }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, {
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...options,
    }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, {
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...options,
    }),
  delete: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { method: "DELETE", ...options }),
}

