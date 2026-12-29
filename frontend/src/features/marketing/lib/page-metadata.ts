import type { Metadata } from "next"

export const SITE_URL = "https://www.usepontus.com.br"

export const SHARE_IMAGE = {
  url: "/compartilhamento.png",
  width: 1200,
  height: 630,
  alt: "Programa de fidelidade que traz seu cliente de volta. Pontos e cashback só com o CPF.",
}

/** Metadados por página: título, descrição, canonical e cartão de compartilhamento. */
export function pageMetadata({ path, title, description }: { path: string; title: string; description: string }): Metadata {
  const url = `${SITE_URL}${path}`
  const images = [SHARE_IMAGE]
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: "Pontus", images, locale: "pt_BR", type: "website" },
    twitter: { card: "summary_large_image", title, description, images },
  }
}
