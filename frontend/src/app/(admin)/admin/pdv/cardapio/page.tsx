import { PageContainer } from "@/components/layout/page-container"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { CardapioAdminView } from "@/features/pdv/admin/cardapio-admin-view"

export default function PdvCardapioPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente"]}>
      <PageContainer
        title="Cardápio & Modo 86"
        description="Gerencie categorias, produtos, complementos reutilizáveis, dados fiscais e pausa rápida de itens esgotados."
      >
        <CardapioAdminView />
      </PageContainer>
    </AuthGuard>
  )
}
