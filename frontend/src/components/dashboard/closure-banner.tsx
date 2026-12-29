"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { CalendarX } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { desistirDoEncerramento, formatarDataDoEncerramento } from "@/features/configuracoes/encerramento.api"
import { useAuth } from "@/lib/auth/auth-context"

export function ClosureBanner() {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const desistir = useMutation({
    mutationFn: desistirDoEncerramento,
    onSuccess: async () => {
      toast.success("Encerramento cancelado. Se a assinatura foi cancelada, reative em Assinatura.")
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["encerramento"] }),
        queryClient.invalidateQueries({ queryKey: ["auth-profile"] }),
      ])
    },
    onError: (error) => toast.error(error.message || "Não foi possível cancelar agora. Tente de novo."),
  })

  if (!user?.closure_scheduled_at) return null
  const isAdmin = user.role === "admin"

  return (
    <div
      role="status"
      className="mb-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-foreground sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-2.5">
        <CalendarX className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
        <p className="text-sm">
          <strong>Esta conta será encerrada em {formatarDataDoEncerramento(user.closure_scheduled_at)}.</strong>{" "}
          {isAdmin
            ? "Avise seus clientes para usarem o saldo e baixe a cópia dos dados em Configurações."
            : "Avise os clientes para usarem o saldo até lá."}
        </p>
      </div>
      {isAdmin && (
        <Button
          variant="outline"
          className="min-h-11 shrink-0 sm:min-h-9"
          disabled={desistir.isPending}
          onClick={() => desistir.mutate()}
        >
          {desistir.isPending && <Spinner className="mr-2 h-4 w-4" />}
          Desistir do encerramento
        </Button>
      )}
    </div>
  )
}
