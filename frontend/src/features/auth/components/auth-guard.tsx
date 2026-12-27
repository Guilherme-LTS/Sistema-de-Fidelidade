"use client"

import { useAuth } from "@/lib/auth/auth-context"
import { useRouter } from "next/navigation"
import { useEffect, ReactNode } from "react"
import { getDefaultHomeRoute, routes } from "@/config/routes"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

interface AuthGuardProps {
  children: ReactNode
  allowedRoles?: string[]
}

export function AuthGuard({ children, allowedRoles }: AuthGuardProps) {
  const { user, loading, logout } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!loading && !user) {
      router.push(routes.auth.login)
    }
  }, [user, loading, router])

  if (loading || !user) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-2">
          <Spinner className="h-8 w-8 text-primary" />
          <p className="text-xs text-muted-foreground animate-pulse">Verificando credenciais...</p>
        </div>
      </div>
    )
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="flex h-[80vh] w-full items-center justify-center">
        <div className="text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
            <span className="text-destructive text-xl font-bold">!</span>
          </div>
          <h2 className="text-xl font-semibold">Acesso Negado</h2>
          <p className="text-muted-foreground max-w-sm">
            Seu perfil ({user.role}) não possui permissão para acessar esta página.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
            <Button onClick={() => router.push(getDefaultHomeRoute(user.role, user.pdv_enabled))}>
              Ir para minha área inicial
            </Button>
            <Button variant="outline" onClick={() => void logout()}>
              Sair da conta
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
