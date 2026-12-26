import { Suspense } from "react"
import { Loader2 } from "lucide-react"
import { CounterPosView } from "@/features/pdv/pos/counter-pos-view"

export default function PdvCounterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full w-full items-center justify-center bg-background">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <CounterPosView />
    </Suspense>
  )
}
