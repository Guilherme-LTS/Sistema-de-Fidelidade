import { useSyncExternalStore } from "react"
import { DOMAINS } from "@/config/domains"

const subscribeNoop = () => () => {}

/** Endereço público usado nos QR Codes. Nunca aponta para o domínio do painel em produção. */
export function useClientOrigin(): string {
  return useSyncExternalStore(
    subscribeNoop,
    () => DOMAINS.landing || window.location.origin,
    () => DOMAINS.landing || "https://www.usepontus.com.br"
  )
}
