import { cn } from "@/lib/utils"

interface SectionHeadingProps {
  title: string
  text?: string
  className?: string
  textClassName?: string
}

export function SectionHeading({ title, text, className, textClassName }: SectionHeadingProps) {
  return (
    <div className={cn("max-w-2xl", className)}>
      <h2 className="text-balance text-[min(1.8rem,9.5vw)] font-bold leading-[1.12] tracking-tight sm:text-4xl lg:text-[2.6rem]">{title}</h2>
      {text && <p className={cn("mt-4 text-lg leading-8 text-muted-foreground", textClassName)}>{text}</p>}
    </div>
  )
}
