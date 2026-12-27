"use client"

import { useState, useEffect } from "react"
import { useSearchParams } from "next/navigation"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Building2, Gift, Sparkles, Wallet } from "lucide-react"

import { PerfilRestauranteTab } from "./tabs/perfil-restaurante-tab"
import { ProgramaFidelidadeTab } from "./tabs/programa-fidelidade-tab"
import { PdvModulosCard } from "./tabs/pdv-modulos-card"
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
        <TabsList className="bg-muted/50 p-1">
          <TabsTrigger value="restaurante" className="data-[state=active]:bg-background">
            <Building2 className="w-4 h-4 mr-2" />
            Perfil do Estabelecimento
          </TabsTrigger>

          <TabsTrigger value="fidelidade" className="data-[state=active]:bg-background">
            <Gift className="w-4 h-4 mr-2" />
            Programa de Fidelidade
          </TabsTrigger>

          <TabsTrigger value="captacao" className="data-[state=active]:bg-background">
            <Sparkles className="w-4 h-4 mr-2" />
            Captação &amp; Bônus
          </TabsTrigger>

          <TabsTrigger value="cashback" className="data-[state=active]:bg-background">
            <Wallet className="w-4 h-4 mr-2" />
            Módulos, PDV &amp; Cashback
          </TabsTrigger>
        </TabsList>

        <TabsContent value="restaurante" className="focus-visible:outline-none">
          <PerfilRestauranteTab />
        </TabsContent>

        <TabsContent value="fidelidade" className="focus-visible:outline-none">
          <ProgramaFidelidadeTab />
        </TabsContent>

        <TabsContent value="captacao" className="focus-visible:outline-none">
          <CaptacaoBonusTab />
        </TabsContent>

        <TabsContent value="cashback" className="focus-visible:outline-none space-y-6">
          <PdvModulosCard />
          <CashbackConfigTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
