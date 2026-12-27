import { AuthGuard } from "@/features/auth/components/auth-guard"
import { TablesView } from "@/features/pdv/pos/tables-view"

export default function PdvTablesPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente", "operador", "garcom"]}>
      <TablesView />
    </AuthGuard>
  )
}
