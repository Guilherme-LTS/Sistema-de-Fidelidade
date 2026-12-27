import { AuthGuard } from "@/features/auth/components/auth-guard"
import { KdsView } from "@/features/pdv/pos/kds-view"

export default function KdsPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente", "operador", "cozinha"]}>
      <KdsView />
    </AuthGuard>
  )
}
