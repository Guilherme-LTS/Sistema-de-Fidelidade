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
