import { PageContainer } from "@/components/layout/page-container"
import { CardapioAdminView } from "@/features/pdv/admin/cardapio-admin-view"

export default function PdvCardapioPage() {
  return (
    <PageContainer
      title="Cardápio & Modo 86"
      description="Gerencie categorias, produtos, complementos reutilizáveis, dados fiscais e pausa rápida de itens esgotados."
    >
      <CardapioAdminView />
    </PageContainer>
  )
}
