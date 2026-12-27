import { AuthGuard } from "@/features/auth/components/auth-guard"
import { HistoryView } from "@/features/pdv/pos/history-view"

export default function PdvHistoryPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente", "operador"]}>
      <HistoryView />
    </AuthGuard>
  )
}
