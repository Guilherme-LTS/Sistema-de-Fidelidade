import type { ComponentProps } from "react"
import Link from "next/link"
import { cn } from "@/lib/utils"

/** Ação secundária com contorno. O laranja fica só para o teste grátis. */
export const SECONDARY_CLASS =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-[1.5px] border-foreground px-7 py-2 text-center font-semibold transition-colors hover:bg-muted"

export function SecondaryLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cn(SECONDARY_CLASS, className)} {...props} />
}
