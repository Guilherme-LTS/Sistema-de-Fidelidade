---
title: Tags, SEO e Analytics
tags:
  - pontus
  - infra
  - seo
  - analytics
  - tags
updated: 2026-12-28
summary: Estado atual das tags de rastreamento, SEO, JSON-LD e metadados no frontend Next.js.
---

# 📈 Tags, SEO e Analytics

Relacionado: [[00-INDEX]] | [[01-Arquitetura/Dominios-DNS-e-Roteamento]]

## 1. O que está instalado atualmente

### Vercel Analytics (`frontend/src/app/layout.tsx`)
- Pacote: `@vercel/analytics` (`1.3.1`).
- Componente `<Analytics />` importado de `@vercel/analytics/next` e renderizado no final do `<body>` do `RootLayout`.

### Medição de cliques do site (`frontend/src/features/marketing/components/click-tracker.tsx`)
- Um único ouvinte no layout de marketing envia eventos ao Vercel Analytics a partir de `data-evento` e `data-local`. Para medir algo novo, basta marcar o elemento.
- Eventos: `clicou_teste_gratis` (`local`: cabecalho, cabecalho-celular, menu, topo, preco-mensal, preco-anual, final, rodape), `clicou_entrar` (cabecalho, menu, rodape), `clicou_ver_pontos` (menu, rodape), `clicou_whatsapp` (duvidas, sobre, rodape), `clicou_email` (sobre, rodape), `usou_demonstracao` e `usou_simulador` (os dois últimos contam uma vez por visita à página).
- Não envia texto digitado nem valores do simulador. **No plano Hobby atual os eventos personalizados não estão disponíveis** (exigem Pro ou Enterprise): só visitas são medidas, até 50 mil eventos por mês. O código já está pronto para quando houver upgrade.

### SEO & Metadados
- **Padrão do site** em `frontend/src/app/layout.tsx`, sem `canonical` (seria herdado e apontaria páginas internas para a home).
- **Páginas de marketing** usam `pageMetadata()` (`features/marketing/lib/page-metadata.ts`): título, descrição, canonical, OpenGraph e Twitter.
- **Imagem de compartilhamento**: `frontend/public/compartilhamento.png` (1200x630).
- **Dados estruturados (JSON-LD)**: só na home, em `features/marketing/components/structured-data.tsx` (`Organization`, `WebSite` e `SoftwareApplication` com R$ 99 e R$ 948 vindos de `PLANO`).
- **Sitemap & Robots**:
  - `frontend/src/app/sitemap.ts`, `frontend/src/app/manifest.ts` e `frontend/public/robots.txt`.
  - No backend (`backend/src/app.ts`), todas as rotas da API enviam o header `X-Robots-Tag: noindex, nofollow`.

### Google Search Console (DNS)
- Registro TXT ativo na zona DNS de `usepontus.com.br`:
  `"google-site-verification=c2c3ZZEc7-gCj22yID01Jj2ExsKDt3z_01IdGMPo3Go"`

---

## 2. O que NÃO está instalado ainda (Oportunidade Comercial / Marketing)

Na varredura do código (`frontend/src/`), **ainda não existem**:
- ❌ **Google Tag Manager (GTM)** (`GTM-XXXXXXX`)
- ❌ **Google Analytics 4 (GA4)** (`G-XXXXXXXXXX` / `gtag.js`)
- ❌ **Meta Pixel (Facebook/Instagram Ads)** (`fbq`)
- ❌ **Microsoft Clarity / Hotjar** (mapas de calor e gravação de sessão na Landing Page)
- ❌ **Conversões depois do clique**: conclusão de `/cadastro` B2B, início de Checkout Stripe e assinatura paga. Os cliques no site já são medidos.

> **Recomendação quando for iniciar tráfego pago / vendas**: Instalar o container do **Google Tag Manager** ou `@next/third-parties/google` no `frontend/src/app/layout.tsx` e disparar eventos customizados na criação de conta (`/cadastro`) e retorno de sucesso do Stripe Checkout.
