import { api } from "@/lib/api/client"

const STORAGE_KEY = "pontus-consumer-signup"

/** Guardado no aparelho para a pessoa poder ir ao caixa e voltar. Nunca inclui senha nem CPF. */
export interface PendingConsumerSignup {
  requestId: string
  maskedEmail: string
  step: "email" | "counter" | "password"
  counterCode?: string
  tenantName?: string
}

export function loadPendingSignup(): PendingConsumerSignup | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null")
  } catch {
    return null
  }
}

export function savePendingSignup(pending: PendingConsumerSignup | null) {
  try {
    if (pending) localStorage.setItem(STORAGE_KEY, JSON.stringify(pending))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Sem armazenamento local o cadastro ainda funciona enquanto a página estiver aberta
  }
}

type SignupStatus =
  | { status: "READY" }
  | { status: "EMAIL_PENDING" }
  | { status: "COUNTER_CONFIRMATION_REQUIRED"; tenantName: string }

type VerifyEmailResult =
  | { status: "READY" }
  | { status: "COUNTER_CONFIRMATION_REQUIRED"; tenantName: string; counterCode: string }

export async function requestConsumerSignupCode(input: { name: string; cpf: string; email: string; termsConsent: boolean }) {
  const res = await api.post<{ data: { requestId: string; maskedEmail: string } }>(
    "/public/consumer/signup/request-code",
    input
  )
  return res.data
}

export async function verifyConsumerSignupEmail(requestId: string, code: string) {
  const res = await api.post<{ data: VerifyEmailResult }>("/public/consumer/signup/verify-email", { requestId, code })
  return res.data
}

export async function getConsumerSignupStatus(requestId: string) {
  const res = await api.post<{ data: SignupStatus }>("/public/consumer/signup/status", { requestId })
  return res.data
}

export async function completeConsumerSignup(requestId: string, password: string) {
  const res = await api.post<{ data: { session: unknown } }>("/public/consumer/signup", { requestId, password })
  return res.data
}
