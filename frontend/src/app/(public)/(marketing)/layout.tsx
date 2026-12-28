import type { ReactNode } from "react"
import { ClickTracker } from "@/features/marketing/components/click-tracker"
import { SiteFooter } from "@/features/marketing/components/site-footer"
import { SiteHeader } from "@/features/marketing/components/site-header"

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="force-light min-h-screen bg-background text-foreground">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-foreground focus:px-4 focus:py-3 focus:text-background"
      >
        Pular para o conteúdo
      </a>
      <SiteHeader />
      <main id="conteudo">{children}</main>
      <SiteFooter />
      <ClickTracker />
    </div>
  )
}
