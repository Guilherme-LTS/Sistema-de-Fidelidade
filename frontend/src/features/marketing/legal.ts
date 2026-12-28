import { CONTATO } from "./content"

/**
 * Textos redigidos em 28/12/2026 com regras decididas a pedido do fundador.
 * Falta apenas a identificação de quem opera o Pontus (exigida pelo Decreto
 * 7.962/2013). Com os três campos preenchidos, Termos e Privacidade entram em
 * produção sozinhos. Atualize `vigencia` para a data real da publicação.
 */
export const TEXTO_LEGAL_APROVADO: boolean = true

export const LEGAL: Record<"razaoSocial" | "cnpj" | "endereco" | "emailContato" | "vigencia", string | null> = {
  razaoSocial: null,
  cnpj: null,
  endereco: null,
  emailContato: CONTATO.email,
  vigencia: "28 de dezembro de 2026",
}

export const LEGAL_PUBLICADO = TEXTO_LEGAL_APROVADO && Object.values(LEGAL).every(Boolean)

/** Fora de produção o rascunho fica visível para revisão. */
export const LEGAL_VISIVEL = LEGAL_PUBLICADO || process.env.NODE_ENV !== "production"
