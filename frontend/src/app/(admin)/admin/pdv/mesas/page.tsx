import { PageContainer } from "@/components/layout/page-container"
import { MesasAdminView } from "@/features/pdv/admin/mesas-admin-view"

export default function PdvMesasPage() {
  return (
    <PageContainer
      title="Mesas, KDS & Terminais"
      description="Configure salões, mesas do atendimento, praças de preparo da cozinha (KDS) e terminais de caixa."
    >
      <MesasAdminView />
    </PageContainer>
  )
}
