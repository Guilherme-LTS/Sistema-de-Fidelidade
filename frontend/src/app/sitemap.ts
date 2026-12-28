import { MetadataRoute } from 'next'
import { LEGAL_PUBLICADO } from '@/features/marketing/legal'

export default function sitemap(): MetadataRoute.Sitemap {
  const landingUrl = 'https://www.usepontus.com.br'

  return [
    {
      url: `${landingUrl}/`,
      changeFrequency: 'monthly',
      priority: 1,
    },
    ...['/como-funciona', '/recursos', '/planos', '/simulador', '/duvidas', '/sobre', ...(LEGAL_PUBLICADO ? ['/termos', '/privacidade'] : [])].map((path) => ({
      url: `${landingUrl}${path}`,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
  ]
}
