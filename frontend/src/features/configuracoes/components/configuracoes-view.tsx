"use client"

import { useState, useEffect } from "react"
import { useSearchParams } from "next/navigation"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Building2, Gift, Sparkles, Wallet } from "lucide-react"

import { EncerrarContaCard } from "./encerrar-conta-card"
import { PerfilRestauranteTab } from "./tabs/perfil-restaurante-tab"
import { ProgramaFidelidadeTab } from "./tabs/programa-fidelidade-tab"
import { CaptacaoBonusTab } from "@/features/captacao/components/captacao-bonus-tab"
import { CashbackConfigTab } from "@/features/cashback/components/cashback-config-tab"

export function ConfiguracoesView() {
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = useState("restaurante")

  useEffect(() => {
    const tabParam = searchParams.get("tab")
    if (tabParam === "fidelidade" || tabParam === "captacao" || tabParam === "cashback") {
      setActiveTab(tabParam)
    } else {
      setActiveTab("restaurante")
    }
  }, [searchParams])

  return (
    <div className="w-full">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 bg-muted/50 p-1 lg:inline-flex lg:w-fit">
          <TabsTrigger value="restaurante" className="min-h-11 whitespace-normal data-[state=active]:bg-background lg:min-h-0 lg:whitespace-nowrap">
            <Building2 className="w-4 h-4 mr-2" />
            Perfil do Estabelecimento
          </TabsTrigger>

          <TabsTrigger value="fidelidade" className="min-h-11 whitespace-normal data-[state=active]:bg-background lg:min-h-0 lg:whitespace-nowrap">
            <Gift className="w-4 h-4 mr-2" />
            Programa de Fidelidade
          </TabsTrigger>

          <TabsTrigger value="captacao" className="min-h-11 whitespace-normal data-[state=active]:bg-background lg:min-h-0 lg:whitespace-nowrap">
            <Sparkles className="w-4 h-4 mr-2" />
            Captação &amp; Bônus
          </TabsTrigger>

          <TabsTrigger value="cashback" className="min-h-11 whitespace-normal data-[state=active]:bg-background lg:min-h-0 lg:whitespace-nowrap">
            <Wallet className="w-4 h-4 mr-2" />
            Programas &amp; Cashback
          </TabsTrigger>
        </TabsList>

        <TabsContent value="restaurante" className="space-y-6 focus-visible:outline-none">
          <PerfilRestauranteTab />
          <EncerrarContaCard />
        </TabsContent>

        <TabsContent value="fidelidade" className="focus-visible:outline-none">
          <ProgramaFidelidadeTab />
        </TabsContent>

        <TabsContent value="captacao" className="focus-visible:outline-none">
          <CaptacaoBonusTab />
        </TabsContent>

        <TabsContent value="cashback" className="focus-visible:outline-none">
          <CashbackConfigTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
