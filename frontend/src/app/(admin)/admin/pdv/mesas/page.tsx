import { PageContainer } from "@/components/layout/page-container"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { MesasAdminView } from "@/features/pdv/admin/mesas-admin-view"

export default function PdvMesasPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente"]}>
      <PageContainer
        title="Mesas, KDS & Terminais"
        description="Configure salões, mesas do atendimento, praças de preparo da cozinha (KDS) e terminais de caixa."
      >
        <MesasAdminView />
      </PageContainer>
    </AuthGuard>
  )
}
