import { Suspense } from "react"
import { Loader2 } from "lucide-react"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { CounterPosView } from "@/features/pdv/pos/counter-pos-view"

export default function PdvCounterPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente", "operador", "garcom"]}>
      <Suspense
        fallback={
          <div className="flex h-full w-full items-center justify-center bg-background">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        }
      >
        <CounterPosView />
      </Suspense>
    </AuthGuard>
  )
}
