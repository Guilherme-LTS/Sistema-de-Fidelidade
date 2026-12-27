"use client"

import Link from "next/link"
import { Settings, Store } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { routes } from "@/config/routes"

export function PdvDisabledCard({ tenantName }: { tenantName?: string | null }) {
  return (
    <div className="flex min-h-[420px] items-center justify-center p-4">
      <Card className="w-full max-w-md border-primary/20 shadow-sm">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <Store className="h-6 w-6" />
          </div>
          <CardTitle className="font-heading text-xl">Módulo PDV não ativado</CardTitle>
          <CardDescription>
            O Ponto de Venda (Frente de Caixa, Cardápio, Mesas e KDS) ainda não está habilitado para{" "}
            <strong className="text-foreground">{tenantName || "este estabelecimento"}</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row gap-2.5 justify-center">
          <Button asChild className="bg-primary text-primary-foreground">
            <Link href={`${routes.admin.configuracoes}?tab=cashback`}>
              <Settings className="mr-2 h-4 w-4" />
              Ir para Configurações
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={routes.admin.dashboard}>Voltar ao Painel</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
