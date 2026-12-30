import { PageContainer } from "@/components/layout/page-container"
import { CaixaView } from "@/features/fidelidade/components/caixa-view"

export default function FidelidadePage() {
  return (
    <PageContainer
      title="Caixa"
      description="Lance pontos e troque prêmios com o CPF do cliente."
    >
      <CaixaView />
    </PageContainer>
  )
}
