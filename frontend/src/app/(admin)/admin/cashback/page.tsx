import { PageContainer } from "@/components/layout/page-container"
import { CashbackAdminView } from "@/features/cashback/components/cashback-admin-view"

export default function CashbackPage() {
  return (
    <PageContainer
      title="Cashback"
      description="Lance compras, aplique abatimentos no balcão e acompanhe o extrato contábil com estornos."
    >
      <CashbackAdminView />
    </PageContainer>
  )
}
