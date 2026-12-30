import { CONTATO } from "./content"

/**
 * Textos redigidos em 28/12/2026 com regras decididas a pedido do fundador.
 * A identificação de quem opera o Pontus é exigida pelo Decreto 7.962/2013. Com
 * todos os campos preenchidos, Termos e Privacidade aparecem em produção no
 * próximo deploy. Cada documento tem a própria vigência: atualize
 * só a do que mudou, para a data real da publicação.
 */
export const TEXTO_LEGAL_APROVADO: boolean = true

export const LEGAL: Record<"razaoSocial" | "cnpj" | "endereco" | "emailContato" | "vigenciaTermos" | "vigenciaPrivacidade", string | null> = {
  razaoSocial: "62.889.491 Guilherme Lucas Teixeira Silva",
  cnpj: "62.889.491/0001-20",
  endereco: "Rua José Romão, 1279, São José Operário, Manaus/AM, CEP 69085-288",
  emailContato: CONTATO.email,
  vigenciaTermos: "29 de dezembro de 2026",
  vigenciaPrivacidade: "30 de dezembro de 2026",
}

/**
 * Versão gravada no aceite de quem cria a conta da loja. Mude junto com a
 * `vigenciaTermos` sempre que o conteúdo dos Termos mudar.
 */
export const TERMOS_VERSAO = "2026-12-29.2"

export const LEGAL_PUBLICADO = TEXTO_LEGAL_APROVADO && Object.values(LEGAL).every(Boolean)

/** Fora de produção o rascunho fica visível para revisão. */
export const LEGAL_VISIVEL = LEGAL_PUBLICADO || process.env.NODE_ENV !== "production"
