"use client"

import { useEffect } from "react"
import { track } from "@vercel/analytics"

/**
 * Mede os elementos marcados com `data-evento` (nome) e `data-local` (posição).
 * `data-evento-unico` conta só o primeiro uso por visita à página.
 * Nunca envia texto digitado nem valores do simulador. Fora da Vercel não envia nada.
 */
export function ClickTracker() {
  useEffect(() => {
    const contados = new Set<string>()

    const medir = (event: Event) => {
      if (!(event.target instanceof Element)) return
      const alvo = event.target.closest<HTMLElement>("[data-evento]")
      if (!alvo?.dataset.evento) return
      // Controles deslizantes disparam `change`; o resto, `click`.
      const deslizante = event.target instanceof HTMLInputElement && event.target.type === "range"
      if (deslizante !== (event.type === "change")) return

      const { evento, local } = alvo.dataset
      if ("eventoUnico" in alvo.dataset) {
        const chave = `${window.location.pathname}:${evento}`
        if (contados.has(chave)) return
        contados.add(chave)
      }
      track(evento, local ? { local } : undefined)
    }

    document.addEventListener("click", medir)
    document.addEventListener("change", medir)
    return () => {
      document.removeEventListener("click", medir)
      document.removeEventListener("change", medir)
    }
  }, [])

  return null
}
