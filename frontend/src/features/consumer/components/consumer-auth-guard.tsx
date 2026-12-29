"use client"

import { useConsumerAuth } from "@/features/consumer/contexts/consumer-auth-context"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, ReactNode } from "react"
import { Spinner } from "@/components/ui/spinner"

interface ConsumerAuthGuardProps {
  children: ReactNode
}

export function ConsumerAuthGuard({ children }: ConsumerAuthGuardProps) {
  const { data, loading } = useConsumerAuth()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (!loading && !data) {
      // Os e-mails levam a /painel/<loja>. Quem não tem conta vê o saldo na página dessa loja.
      const loja = pathname.match(/^\/painel\/([^/]+)$/)?.[1]
      router.push(loja ? `/fidelidade/${loja}` : "/acesso")
    }
  }, [data, loading, pathname, router])

  if (loading || !data) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-2">
          <Spinner className="h-8 w-8 text-primary" />
          <p className="text-xs text-muted-foreground animate-pulse">Verificando acesso...</p>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
