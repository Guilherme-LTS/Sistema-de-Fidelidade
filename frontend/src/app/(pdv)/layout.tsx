"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { ArrowLeft, MonitorOff } from "lucide-react"
import { AuthProvider, useAuth } from "@/lib/auth/auth-context"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { Button } from "@/components/ui/button"
import { PdvProvider, usePdv } from "@/features/pdv/pos/pdv-context"
import { PdvTopBar } from "@/features/pdv/pos/pdv-top-bar"
import { CashRegisterModal } from "@/features/pdv/pos/cash-register-modal"
import { OperatorPinModal } from "@/features/pdv/pos/operator-pin-modal"

function PdvGlobalModals() {
  const { pinModalOpen, setPinModalOpen, setActiveOperatorFromPin } = usePdv()
  return (
    <>
      <CashRegisterModal />
      <OperatorPinModal
        open={pinModalOpen}
        onOpenChange={setPinModalOpen}
        onVerified={(op) => setActiveOperatorFromPin(op)}
      />
    </>
  )
}

function PdvShellGate({ children }: { children: ReactNode }) {
  const { user } = useAuth()

  if (user && user.pdv_enabled !== true) {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <MonitorOff className="h-7 w-7" />
          </div>
          <h1 className="font-heading text-2xl font-bold text-foreground">
            Módulo PDV não ativado
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            O Ponto de Venda (Frente de Caixa, Mesas e KDS) ainda não está habilitado para{" "}
            <strong>{user.tenant_name || "seu estabelecimento"}</strong>.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <Button asChild className="h-12 font-bold">
              <Link href="/admin/configuracoes?tab=cashback">
                Ir para Configurações
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-11">
              <Link href="/admin/dashboard">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Voltar ao Painel
              </Link>
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <PdvProvider>
      <div className="flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground">
        <PdvTopBar />
        <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
        <PdvGlobalModals />
      </div>
    </PdvProvider>
  )
}

export default function PdvLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <AuthGuard allowedRoles={["admin", "gerente", "operador", "garcom", "cozinha"]}>
        <PdvShellGate>{children}</PdvShellGate>
      </AuthGuard>
    </AuthProvider>
  )
}
