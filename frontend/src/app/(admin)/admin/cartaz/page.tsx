import { PageContainer } from "@/components/layout/page-container"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { CartazView } from "@/features/cartaz/components/cartaz-view"

export default function CartazPage() {
  return (
    <AuthGuard allowedRoles={["admin"]}>
      <PageContainer
        title="Cartaz da loja"
        description="Imprima e deixe no balcão para o cliente saber que pode juntar e trocar."
      >
        <CartazView />
      </PageContainer>
    </AuthGuard>
  )
}
