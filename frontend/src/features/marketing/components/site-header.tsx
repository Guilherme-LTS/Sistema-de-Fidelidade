"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Menu, X } from "lucide-react"
import { CTA_LABEL, LINKS, NAV_ITEMS } from "../content"
import { CtaLink } from "./cta-link"

export function SiteHeader() {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const toggleRef = useRef<HTMLButtonElement>(null)

  // Fecha o menu em qualquer troca de página, inclusive ao voltar no navegador.
  const [lastPathname, setLastPathname] = useState(pathname)
  if (pathname !== lastPathname) {
    setLastPathname(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      setOpen(false)
      toggleRef.current?.focus()
    }
    // Voltar para uma âncora da mesma página (Termos, Recursos) não muda o pathname.
    const fechar = () => setOpen(false)
    document.addEventListener("keydown", onKeyDown)
    window.addEventListener("popstate", fechar)
    window.addEventListener("hashchange", fechar)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("popstate", fechar)
      window.removeEventListener("hashchange", fechar)
    }
  }, [open])

  return (
    <header
      onBlur={(event) => {
        // O foco saiu do cabeçalho: fecha o menu para não cobrir o próximo link.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      className="sticky top-0 z-50 border-b border-border bg-background px-5 lg:px-8"
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 max-[20.5rem]:gap-1 lg:h-20 lg:gap-6">
        <Link href="/" aria-label="Pontus, página inicial" onClick={() => setOpen(false)} className="shrink-0">
          <Image src="/logo-light.png" alt="Pontus" width={148} height={37} priority className="h-7 w-auto max-[14rem]:h-6 min-[24rem]:h-8" />
        </Link>

        <nav aria-label="Principal" className="hidden items-center gap-8 text-sm font-medium lg:flex">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={pathname === item.href ? "page" : undefined}
              className="py-2 underline-offset-8 hover:text-primary hover:underline aria-[current=page]:text-primary aria-[current=page]:underline"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-6 lg:flex">
          <a href={LINKS.login} data-evento="clicou_entrar" data-local="cabecalho" className="py-2 text-sm font-semibold hover:text-primary">
            Entrar
          </a>
          <CtaLink local="cabecalho" href={LINKS.cadastro} className="min-h-11 px-5 text-sm">
            {CTA_LABEL}
          </CtaLink>
        </div>

        <div className="flex items-center gap-3 max-[20.5rem]:gap-1 lg:hidden">
          {/* Com a letra do navegador muito grande não há espaço: o botão continua no menu. */}
          {!open && (
            <CtaLink local="cabecalho-celular" href={LINKS.cadastro} className="min-h-11 whitespace-nowrap px-4 text-sm max-[19rem]:hidden">
              Testar grátis
            </CtaLink>
          )}
          <button
            ref={toggleRef}
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="menu-celular"
            className="-mr-2 inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 text-sm font-semibold"
          >
            {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
            <span className={open ? undefined : "max-[24rem]:sr-only"}>{open ? "Fechar" : "Menu"}</span>
          </button>
        </div>
      </div>

      {open && (
        <div
          id="menu-celular"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-background px-5 pb-8 pt-2 lg:hidden"
        >
          <nav aria-label="Principal" className="flex flex-col divide-y divide-border text-lg font-medium">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={pathname === item.href ? "page" : undefined}
                className="py-4 aria-[current=page]:text-primary"
              >
                {item.label}
              </Link>
            ))}
            <a href={LINKS.login} data-evento="clicou_entrar" data-local="menu" className="py-4">Entrar no painel</a>
            <a href={LINKS.consumidor} data-evento="clicou_ver_pontos" data-local="menu" className="py-4">Sou cliente, ver meus pontos</a>
          </nav>
          <CtaLink local="menu" href={LINKS.cadastro} className="mt-6 w-full">
            {CTA_LABEL}
          </CtaLink>
        </div>
      )}
    </header>
  )
}
