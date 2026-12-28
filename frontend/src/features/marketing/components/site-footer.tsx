import Image from "next/image"
import Link from "next/link"
import { CONTATO, LINKS, NAV_ITEMS } from "../content"
import { LEGAL_VISIVEL } from "../legal"

const linkClass = "inline-block py-3 text-white/75 hover:text-white hover:underline hover:underline-offset-4 lg:py-1.5"

export function SiteFooter() {
  return (
    <footer className="bg-foreground px-5 text-white lg:px-8">
      <div className="mx-auto max-w-6xl py-14">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 max-[18rem]:grid-cols-1 lg:grid-cols-[1.6fr_1fr_1fr_1.3fr]">
          <div className="max-lg:col-span-full">
            <Image src="/logo-light.png" alt="Pontus" width={148} height={37} className="box-content h-8 w-auto rounded-xl bg-white px-3 py-2" />
            <p className="mt-4 max-w-xs leading-7 text-white/75">Pontos e cashback para bares, cafés, lanchonetes e restaurantes.</p>
          </div>
          <div>
            <h2 className="font-semibold">O Pontus</h2>
            <ul className="mt-3 text-sm">
              {[...NAV_ITEMS, { href: "/simulador", label: "Simulador" }].map((item) => (
                <li key={item.href}><Link href={item.href} className={linkClass}>{item.label}</Link></li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-semibold">Acessos</h2>
            <ul className="mt-3 text-sm">
              <li><a href={LINKS.cadastro} data-evento="clicou_teste_gratis" data-local="rodape" className={linkClass}>Criar conta</a></li>
              <li><a href={LINKS.login} data-evento="clicou_entrar" data-local="rodape" className={linkClass}>Entrar no painel</a></li>
              <li><a href={LINKS.consumidor} data-evento="clicou_ver_pontos" data-local="rodape" className={linkClass}>Sou cliente, ver meus pontos</a></li>
            </ul>
          </div>
          <div className="max-lg:col-span-full">
            <h2 className="font-semibold">Fale com a gente</h2>
            <ul className="mt-3 text-sm">
              <li><a href={CONTATO.whatsappUrl} target="_blank" rel="noopener noreferrer" data-evento="clicou_whatsapp" data-local="rodape" className={linkClass}>WhatsApp {CONTATO.whatsapp}</a></li>
              <li><a href={`mailto:${CONTATO.email}`} data-evento="clicou_email" data-local="rodape" className={`${linkClass} break-all`}>{CONTATO.email}</a></li>
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-white/15 pt-6 text-sm text-white/75">
          <p>© {new Date().getFullYear()} Pontus. Todos os direitos reservados.</p>
          {LEGAL_VISIVEL && (
            <ul className="flex flex-wrap gap-x-6">
              <li><Link href="/termos" className={linkClass}>Termos de Uso</Link></li>
              <li><Link href="/privacidade" className={linkClass}>Política de Privacidade</Link></li>
            </ul>
          )}
        </div>
      </div>
    </footer>
  )
}
