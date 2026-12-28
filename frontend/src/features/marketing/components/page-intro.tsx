import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export const H1_CLASS =
  "text-balance text-[min(2.35rem,10.5vw)] font-bold leading-[1.05] tracking-[-0.035em] sm:text-5xl lg:text-[3.45rem]"

/** Abertura igual em todas as páginas internas: título e uma frase. */
export function PageIntro({ title, text, center, className }: { title: string; text: ReactNode; center?: boolean; className?: string }) {
  return (
    <div className={cn("mx-auto max-w-6xl", center && "text-center", className)}>
      <h1 className={H1_CLASS}>{title}</h1>
      <p className={cn("mt-4 max-w-2xl text-lg leading-8 text-muted-foreground", center && "mx-auto")}>{text}</p>
    </div>
  )
}
