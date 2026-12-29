import type { LucideIcon } from "lucide-react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"

export interface IconListItem {
  icon?: LucideIcon
  text: string
}

/** Lista curta com ícone. Sem ícone próprio, usa o visto. */
export function IconList({ items, className, iconClassName }: { items: IconListItem[]; className?: string; iconClassName?: string }) {
  return (
    <ul className={cn("space-y-3", className)}>
      {items.map(({ icon: Icon = Check, text }) => (
        <li key={text} className="flex items-start gap-3 font-medium leading-6">
          <Icon className={cn("mt-0.5 size-5 shrink-0 text-primary", iconClassName)} aria-hidden="true" />
          <span className="min-w-0">{text}</span>
        </li>
      ))}
    </ul>
  )
}
