import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function getPointName(customPointName?: string | null): string {
  if (!customPointName || !customPointName.trim()) {
    return "Pontos"
  }
  return customPointName.trim()
}


/** Singular do nome dos pontos ("Pontos" → "Ponto"). Nomes compostos ou com plural irregular ficam como estão. */
export function getPointNameSingular(customPointName?: string | null): string {
  const name = getPointName(customPointName)
  return /^\S+[ao]s$/i.test(name) ? name.slice(0, -1) : name
}

/** Quantidade com o nome dos pontos no número certo: "1 ponto", "28 pontos". */
export function formatPoints(amount: number, customPointName?: string | null): string {
  const name = amount === 1 ? getPointNameSingular(customPointName) : getPointName(customPointName)
  return `${amount.toLocaleString("pt-BR")} ${name.toLowerCase()}`
}
