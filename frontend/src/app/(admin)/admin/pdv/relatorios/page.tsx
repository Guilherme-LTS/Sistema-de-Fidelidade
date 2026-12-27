import { PageContainer } from "@/components/layout/page-container"
import { AuthGuard } from "@/features/auth/components/auth-guard"
import { RelatoriosPdvView } from "@/features/pdv/admin/relatorios-pdv-view"

export default function PdvRelatoriosPage() {
  return (
    <AuthGuard allowedRoles={["admin", "gerente"]}>
      <PageContainer
        title="Relatórios do PDV"
        description="Analise vendas por hora, canais, meios de pagamento, comparativo Pontus vs avulsos, curva ABC e exceções antifraude."
      >
        <RelatoriosPdvView />
      </PageContainer>
    </AuthGuard>
  )
}
