import type { ReactNode } from "react"

export function StepNumber({ children }: { children: ReactNode }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary font-sans text-base font-bold tracking-normal text-white">
      {children}
    </span>
  )
}
