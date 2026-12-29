import type React from "react"
import type { Metadata } from "next"
import { Inter, Plus_Jakarta_Sans } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import { ThemeProvider } from "@/components/theme-provider"
import { QueryProvider } from "@/components/query-provider"
import { Toaster } from "@/components/ui/sonner"
import { SHARE_IMAGE, SITE_URL } from "@/features/marketing/lib/page-metadata"
import "./globals.css"

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" })
const plusJakartaSans = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-plus-jakarta" })

const title = "Pontus | Programa de fidelidade e cashback"
const description = "Pontos, cashback e avaliações para bares, cafés, lanchonetes e restaurantes."

// Sem canonical aqui: ele seria herdado por todas as páginas e apontaria para a home.
export const metadata: Metadata = {
  title,
  description,
  metadataBase: new URL(SITE_URL),
  openGraph: { title, description, siteName: "Pontus", images: [SHARE_IMAGE], locale: "pt_BR", type: "website" },
  twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className={`${inter.variable} ${plusJakartaSans.variable} font-sans antialiased`}>
        <ThemeProvider defaultTheme="light" storageKey="tasko-theme">
          <QueryProvider>
            {children}
          </QueryProvider>
        </ThemeProvider>
        <Toaster closeButton position="top-right" />
        {process.env.VERCEL === "1" && <Analytics />}
      </body>
    </html>
  )
}

