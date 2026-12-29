import { PLANO } from "../content"
import { SITE_URL } from "../lib/page-metadata"

const dados = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organizacao`,
      name: "Pontus",
      url: SITE_URL,
      logo: `${SITE_URL}/android-chrome-512x512.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#site`,
      name: "Pontus",
      url: SITE_URL,
      inLanguage: "pt-BR",
      publisher: { "@id": `${SITE_URL}/#organizacao` },
    },
    {
      "@type": "SoftwareApplication",
      name: "Pontus",
      url: SITE_URL,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: "Programa de pontos, cashback e avaliações para bares, cafés, lanchonetes e restaurantes.",
      publisher: { "@id": `${SITE_URL}/#organizacao` },
      offers: [
        { nome: "Mensal", preco: PLANO.mensal, unidade: "MON" },
        { nome: "Anual", preco: PLANO.anualTotal, unidade: "ANN" },
      ].map((oferta) => ({
        "@type": "Offer",
        name: oferta.nome,
        price: oferta.preco,
        priceCurrency: "BRL",
        url: `${SITE_URL}/planos`,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: oferta.preco,
          priceCurrency: "BRL",
          unitCode: oferta.unidade,
        },
      })),
    },
  ],
}

/** Dados para buscadores, com os mesmos preços exibidos na página. */
export function StructuredData() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(dados).replace(/</g, "\\u003c") }}
    />
  )
}
