import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Star } from "lucide-react"
import { cn } from "@/lib/utils"

/** Peças das ilustrações do site. São decorativas: a informação sempre existe em texto ao lado. */

export function IconTile({ icon: Icon, accent, className }: { icon: LucideIcon; accent?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-12 shrink-0 place-items-center rounded-2xl max-[20rem]:size-9 max-[20rem]:rounded-xl",
        accent ? "bg-accent/20 text-[#A9470C]" : "bg-muted text-primary",
        className,
      )}
    >
      <Icon className="size-1/2" aria-hidden="true" />
    </span>
  )
}

/** Fundo verde claro onde a cena é montada. */
export function Scene({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("grid grid-cols-1 place-items-center overflow-hidden rounded-[1.75rem] bg-muted p-6 max-[20rem]:p-3", className)}>
      {children}
    </div>
  )
}

export function SceneCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("w-full max-w-sm min-w-0 rounded-[1.25rem] bg-white p-4 shadow-[0_8px_22px_rgba(0,60,20,.1)] sm:p-5", className)}>{children}</div>
}

export function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="@container rounded-[.7rem] border border-border px-2.5 py-2 sm:px-3.5">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="block whitespace-nowrap font-heading text-[min(1rem,10.6cqw)] font-bold tracking-tight">{value}</span>
    </div>
  )
}

/** Cartão fidelidade de dez pontos. O décimo é o prêmio. */
export function StampCard({ filled, className }: { filled: number; className?: string }) {
  return (
    <div className={cn("grid w-full grid-cols-5 gap-2", className)}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={cn("aspect-square rounded-full", i >= filled ? "bg-muted" : i === 9 ? "bg-accent" : "bg-primary")} />
      ))}
    </div>
  )
}

export function Phone({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-[2rem] border-8 border-foreground bg-white p-4", className)}>{children}</div>
}

export function Stars({ className }: { className?: string }) {
  return (
    <span className={cn("flex text-accent", className)}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} className="size-5 fill-current" />
      ))}
    </span>
  )
}

/** Linha curta com ícone, usada como aviso ou item de lista dentro das cenas. */
export function SceneRow({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5 rounded-[.7rem] bg-white px-3 py-2 text-sm font-medium">
      <Icon className="size-5 shrink-0 text-primary" />
      <span className="min-w-0">{children}</span>
    </span>
  )
}
