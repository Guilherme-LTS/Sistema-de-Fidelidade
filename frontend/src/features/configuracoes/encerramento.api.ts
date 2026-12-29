import { api } from "@/lib/api/client"

export interface ResumoEncerramento {
  scheduledFor: string | null
  noticeDays: number
  customers: number
  customersWithBalance: number
  points: number
  cashbackCents: number
  subscriptionPeriodEnd: string | null
  /** Fim do teste grátis de quem ainda não assinou. */
  trialEnd: string | null
}

export const COPIAS = [
  { tipo: "clientes", nome: "Clientes" },
  { tipo: "compras", nome: "Compras e pontos" },
  { tipo: "resgates", nome: "Prêmios resgatados" },
  { tipo: "cashback", nome: "Cashback" },
  { tipo: "avaliacoes", nome: "Avaliações" },
] as const

export type TipoDeCopia = (typeof COPIAS)[number]["tipo"]

export async function obterEncerramento() {
  return (await api.get<{ data: ResumoEncerramento }>("/encerramento")).data
}

export async function solicitarEncerramento(input: { currentPassword: string; confirmName: string }) {
  return (await api.post<{ data: { scheduledFor: string } }>("/encerramento", input)).data
}

export async function desistirDoEncerramento() {
  await api.post("/encerramento/desistir")
}

export async function baixarCopia(tipo: TipoDeCopia) {
  const csv = await api.get<string>(`/encerramento/copia/${tipo}`)
  // O navegador descarta a marca de UTF-8 ao ler a resposta; sem ela o Excel estraga os acentos.
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = `pontus-${tipo}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function formatarDataDoEncerramento(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" })
}
