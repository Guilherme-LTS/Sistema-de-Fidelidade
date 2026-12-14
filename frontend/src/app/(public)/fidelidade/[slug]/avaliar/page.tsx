import { cache } from "react"
import { Metadata } from "next"
import { notFound } from "next/navigation"
import Link from "next/link"
import { NfcReviewForm } from "@/features/captacao/components/nfc-review-form"
import type { PublicBonusOffersResponse } from "@/features/captacao/captacao.api"

interface PageProps {
  params: Promise<{ slug: string }>
}

const getTenantBonusOffers = cache(async (slug: string): Promise<PublicBonusOffersResponse | null> => {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001"
  try {
    const res = await fetch(`${apiUrl}/public/captacao/tenants/${encodeURIComponent(slug)}/bonus-offers`, {
      cache: "no-store",
    })
    if (!res.ok) return null
    const json = await res.json()
    return json?.data || null
  } catch {
    return null
  }
})

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const data = await getTenantBonusOffers(slug)
  if (!data) {
    return { title: "Avaliação | Pontus" }
  }
  return {
    title: `Avalie ${data.tenant.name} | Pontus`,
    description: `Deixe sua avaliação em ${data.tenant.name} e acumule pontos no programa de fidelidade Pontus.`,
  }
}

export default async function PublicReviewPage({ params }: PageProps) {
  const { slug } = await params
  const data = await getTenantBonusOffers(slug)

  if (!data) {
    notFound()
  }

  return (
    <div className="min-h-screen bg-[#F4FAF6] flex flex-col justify-between py-8 px-4">
      <div className="max-w-md w-full mx-auto space-y-6">
        <div className="text-center">
          <Link href={`/fidelidade/${slug}`} className="inline-flex items-center gap-1 font-bold text-xl text-[#006323]">
            Pont<span className="text-[#E8762C]">us</span>
          </Link>
        </div>

        <NfcReviewForm tenantSlug={slug} initialData={data} />
      </div>

      <footer className="mt-10 text-center text-xs text-muted-foreground">
        Programa de fidelidade operado com segurança pela plataforma <strong>Pontus</strong>.
      </footer>
    </div>
  )
}
