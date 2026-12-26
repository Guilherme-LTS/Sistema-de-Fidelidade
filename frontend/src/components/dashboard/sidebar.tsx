"use client"

import {
  LayoutDashboard,
  Users,
  Gift,
  Settings,
  Trophy,
  LogOut,
  ShieldCheck,
  UsersRound,
  UserCircle,
  CreditCard,
  Bell,
  Wallet,
  MonitorSmartphone,
  UtensilsCrossed,
  LayoutGrid,
  BarChart3,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { routes } from "@/config/routes"
import { useAuth } from "@/lib/auth/auth-context"
import { WorkspaceSwitcher } from "./workspace-switcher"

type SidebarItem = {
  icon: typeof LayoutDashboard
  label: string
  href: string
  roles: string[]
  requireLoyalty?: boolean
  requireCashback?: boolean
  requirePdv?: boolean
  highlight?: boolean
}

const sidebarGroups: Array<{ title: string; items: SidebarItem[] }> = [
  {
    title: "Visão Geral",
    items: [
      { icon: LayoutDashboard, label: "Dashboard", href: routes.admin.dashboard, roles: ["admin", "gerente", "operador"] },
    ],
  },
  {
    title: "Operação",
    items: [
      {
        icon: MonitorSmartphone,
        label: "Abrir PDV",
        href: routes.pdv.root,
        roles: ["admin", "gerente", "operador"],
        requirePdv: true,
        highlight: true,
      },
      { icon: Users, label: "Clientes", href: routes.admin.clientes, roles: ["admin", "gerente", "operador", "novato"] },
      { icon: Trophy, label: "Fidelidade", href: routes.admin.fidelidade, roles: ["admin", "gerente", "operador", "novato"], requireLoyalty: true },
      { icon: Wallet, label: "Cashback", href: routes.admin.cashback, roles: ["admin", "gerente", "operador", "novato"], requireCashback: true },
      { icon: Gift, label: "Recompensas", href: routes.admin.recompensas, roles: ["admin", "gerente", "operador", "novato"], requireLoyalty: true },
      { icon: Bell, label: "Notificações", href: routes.admin.notificacoes, roles: ["admin", "gerente"] },
    ],
  },
  {
    title: "Ponto de Venda",
    items: [
      { icon: UtensilsCrossed, label: "Cardápio", href: routes.admin.pdvCardapio, roles: ["admin", "gerente"], requirePdv: true },
      { icon: LayoutGrid, label: "Mesas & KDS", href: routes.admin.pdvMesas, roles: ["admin", "gerente"], requirePdv: true },
      { icon: BarChart3, label: "Relatórios PDV", href: routes.admin.pdvRelatorios, roles: ["admin", "gerente"], requirePdv: true },
    ],
  },
  {
    title: "Administração",
    items: [
      { icon: UsersRound, label: "Equipe", href: routes.admin.equipe, roles: ["admin", "gerente"] },
      { icon: ShieldCheck, label: "Auditoria", href: routes.admin.auditoria, roles: ["admin", "gerente"] },
    ],
  },
  {
    title: "Configurações",
    items: [
      { icon: CreditCard, label: "Assinatura", href: routes.admin.assinatura, roles: ["admin"] },
      { icon: Settings, label: "Configurações", href: routes.admin.configuracoes, roles: ["admin"] },
    ],
  },
  {
    title: "Conta",
    items: [
      { icon: UserCircle, label: "Meu Perfil", href: routes.admin.perfil, roles: ["admin", "gerente", "operador", "novato"] },
    ],
  },
]

export function Sidebar() {
  const [hoveredItem, setHoveredItem] = useState<string | null>(null)
  const pathname = usePathname()
  const { user, logout } = useAuth()

  return (
    <aside className="fixed top-0 left-0 w-64 bg-card border-r border-border/60 p-4 h-screen flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-5 pb-4">
        <div className="flex items-center gap-2 px-2 group cursor-pointer">
          <Link href={routes.admin.dashboard} className="flex items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Image src="/logo-light.png" alt="Pontus Logo" width={200} height={23} className="dark:hidden" priority style={{ width: "auto", height: "auto" }} />
              <Image src="/logo-dark.png" alt="Pontus Logo" width={200} height={23} className="hidden dark:block" priority style={{ width: "auto", height: "auto" }} />
            </div>
          </Link>
        </div>

        <WorkspaceSwitcher />

        <div className="space-y-4">
          {sidebarGroups.map((group) => {
            const visibleItems = group.items.filter((item) => {
              if (user && !item.roles.includes(user.role)) return false
              if (item.requireLoyalty && user && user.loyalty_enabled === false) {
                return false
              }
              if (item.requireCashback && (!user || user.cashback_enabled !== true)) {
                return false
              }
              if (item.requirePdv && (!user || user.pdv_enabled !== true)) {
                return false
              }
              return true
            })
            if (visibleItems.length === 0) return null

            return (
              <div key={group.title} className="space-y-1">
                <p className="px-2.5 text-[10px] font-semibold text-muted-foreground/60 uppercase tracking-wider mb-1.5">
                  {group.title}
                </p>
                <nav className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`)
                    return (
                      <Link
                        key={item.label}
                        href={item.href}
                        onMouseEnter={() => setHoveredItem(item.label)}
                        onMouseLeave={() => setHoveredItem(null)}
                        className={cn(
                          "w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-sm font-medium transition-all duration-200",
                          item.highlight
                            ? "bg-[#E8762C] text-white font-semibold shadow-sm hover:bg-[#d56821]"
                            : isActive
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/10"
                              : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
                          hoveredItem === item.label && !isActive && !item.highlight && "translate-x-0.5"
                        )}
                      >
                        <item.icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    )
                  })}
                </nav>
              </div>
            )
          })}
        </div>
      </div>

      <div className="shrink-0 border-t border-border/40 pt-3 bg-card">
        <button
          onClick={logout}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-sm font-medium text-destructive hover:bg-destructive/10 transition-all duration-200 cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sair da conta</span>
        </button>
      </div>
    </aside>
  )
}
