import Link from "next/link"
import { SearchX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

export default function AvaliarNotFound() {
  return (
    <div className="min-h-screen bg-[#F4FAF6] flex flex-col justify-between py-8 px-4">
      <div className="max-w-md w-full mx-auto space-y-6 my-auto">
        <div className="text-center">
          <Link
            href="/acesso"
            className="inline-flex items-center gap-1 font-bold text-xl text-[#006323]"
          >
            Pont<span className="text-[#E8762C]">us</span>
          </Link>
        </div>

        <Card className="border-border shadow-xl bg-card">
          <CardContent className="p-6 sm:p-8 text-center space-y-5">
            <div className="mx-auto w-14 h-14 rounded-full bg-[#006323]/10 text-[#006323] flex items-center justify-center">
              <SearchX className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-[#0D1F16]">
                Estabelecimento não encontrado
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                O link ou QR Code acessado não corresponde a um programa de fidelidade ativo na Pontus.
              </p>
            </div>

            <Button asChild className="w-full h-11 bg-[#006323] hover:bg-[#004f1c] text-white">
              <Link href="/acesso">Consultar meus pontos por CPF</Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <footer className="mt-10 text-center text-xs text-muted-foreground">
        Programa de fidelidade operado com segurança pela plataforma <strong>Pontus</strong>.
      </footer>
    </div>
  )
}
