import { useRef } from "react"

/** Janelas abertas por estado, sem botão ligado a elas: ao fechar, o foco volta para quem abriu. */
export function useDevolverFoco() {
  const quemAbriu = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus: () => {
      quemAbriu.current = document.activeElement as HTMLElement | null
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault()
      if (quemAbriu.current?.isConnected) quemAbriu.current.focus()
    },
  }
}
