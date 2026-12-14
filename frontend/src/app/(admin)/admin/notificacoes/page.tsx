import { PageContainer } from "@/components/layout/page-container"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { NotificacoesAdminView } from "@/features/notificacoes/components/notificacoes-admin-view"

export default function NotificacoesPage() {
  return (
    <AuthGuard allowedRoles={["admin"]}>
      <PageContainer
        title="Notificações"
        description="Configure avisos automáticos e envie campanhas personalizadas para seus clientes."
      >
        <NotificacoesAdminView />
      </PageContainer>
    </AuthGuard>
  )
}
