export const routes = {
  public: {
    home: "/",
    meusPontos: "/meus-pontos",
  },
  auth: {
    login: "/login",
    cadastro: "/cadastro",
  },
  pdv: {
    root: "/pdv",
    mesas: "/pdv/mesas",
    historico: "/pdv/historico",
    kds: "/kds",
  },
  admin: {
    root: "/admin",
    dashboard: "/admin/dashboard",
    clientes: "/admin/clientes",
    fidelidade: "/admin/fidelidade",
    cashback: "/admin/cashback",
    recompensas: "/admin/recompensas",
    notificacoes: "/admin/notificacoes",
    pdvCardapio: "/admin/pdv/cardapio",
    pdvMesas: "/admin/pdv/mesas",
    pdvRelatorios: "/admin/pdv/relatorios",
    configuracoes: "/admin/configuracoes",
    assinatura: "/admin/assinatura",
    auditoria: "/admin/auditoria",
    equipe: "/admin/equipe",
    perfil: "/admin/perfil",
  },
} as const

export function getDefaultHomeRoute(role?: string | null, _pdvEnabled?: boolean): string {
  switch (role) {
    case "cozinha":
      return routes.pdv.kds
    case "garcom":
      return routes.pdv.mesas
    case "novato":
      return routes.admin.fidelidade
    default:
      return routes.admin.dashboard
  }
}
