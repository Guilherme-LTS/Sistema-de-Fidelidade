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

/**
 * Versão gravada no aceite de quem cria a conta da loja. Mude junto com a
 * `vigencia` sempre que o conteúdo dos Termos mudar.
 */
export const TERMOS_VERSAO = "2026-12-28"

export const LEGAL_PUBLICADO = TEXTO_LEGAL_APROVADO && Object.values(LEGAL).every(Boolean)

/** Fora de produção o rascunho fica visível para revisão. */
export const LEGAL_VISIVEL = LEGAL_PUBLICADO || process.env.NODE_ENV !== "production"
