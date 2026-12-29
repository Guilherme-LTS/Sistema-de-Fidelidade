import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

interface CtaLinkProps extends ComponentProps<"a"> {
  /** Posição do botão na página, usada para comparar qual converte mais. */
  local: "cabecalho" | "cabecalho-celular" | "menu" | "topo" | "preco-mensal" | "preco-anual" | "final"
}

/**
 * Ação principal do site. Texto escuro sobre laranja para manter contraste AA.
 * O contorno de foco é escuro; sobre fundo verde ou escuro, passe `focus-visible:outline-white`.
 */
export function CtaLink({ className, local, ...props }: CtaLinkProps) {
  return (
    <a
      data-evento="clicou_teste_gratis"
      data-local={local}
      className={cn(
        "inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-7 py-2 text-center text-base font-semibold text-foreground transition-colors hover:bg-[#f28a45] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground",
        className,
      )}
      {...props}
    />
  )
}
