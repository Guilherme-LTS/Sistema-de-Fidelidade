---
title: Nova Landing Page e Site Institucional — Plano de Implementação
tags:
  - pontus
  - landing
  - marketing
  - seo
  - plano
updated: 2026-12-28
summary: Diagnóstico da landing atual, posicionamento, estrutura seção a seção, páginas de apoio (Como funciona, Planos, Sobre), etapas técnicas e decisões abertas. Etapas 1 a 6 concluídas em feat/site-institucional (textos legais aguardam dados da empresa e revisão jurídica).
---

# Nova Landing Page: Plano de Implementação

Relacionado: [[00-INDEX]] | [[04-Produto-e-Design/Identidade-Visual-e-UI]] | [[04-Produto-e-Design/Cashback-Estrategia-Comercial-e-Marketing]] | [[02-Infra-e-Integracoes/Tags-SEO-e-Analytics]] | [[05-Operacao/QA-Site-Institucional]]

> **Atenção:** a estrutura e os textos do site foram refeitos em 2026-12-28. A versão atual está em [[04-Produto-e-Design/Site-V2-Proposta-UI-UX]]; esta nota fica como histórico e para as pendências legais.

> **Status:** etapas 1 a 6 concluídas (SEO, medição de cliques, landing, `/como-funciona`, `/planos`, `/sobre`, `/termos` e `/privacidade`) em `feat/site-institucional`, ainda sem commit nem publicação. **Termos e Privacidade** respondem 404 em produção enquanto faltar razão social, CNPJ ou endereço em `LEGAL` (`frontend/src/features/marketing/legal.ts`). **Atenção:** `TEXTO_LEGAL_APROVADO` já está em `true`, então preencher os três campos publica as duas páginas no próximo deploy, mesmo sem a revisão do advogado. Para esperar a revisão, volte o valor para `false` (decisão do fundador). Falta do fundador: dados da empresa, revisão por advogado, história para a página Sobre e plano da Vercel (o Hobby é só para uso pessoal ou não comercial). O diagnóstico abaixo descreve a página anterior.

## 1. Diagnóstico da página atual

Arquivo: `frontend/src/app/(public)/page.tsx`, avaliado na branch `feat/ponto-de-venda`, em desktop e celular.

### Por que ela parece simples
- **Não mostra o produto.** O único visual é um painel genérico com números inventados. Caixa, mesas, cozinha, cashback e a tela do cliente não aparecem.
- **Vende recurso, não resultado.** Não fala da dor do dono (cliente que não volta, comissão de delivery, cartão de papel) nem faz conta nenhuma.
- **O melhor do produto está escondido.** Cashback, QR/NFC na mesa, avaliações e PDV integrado só aparecem como itens na lista de planos.
- **Ritmo repetitivo.** Quase tudo é ícone + título + texto em cartões, sem movimento nem interação.
- **Falta confiança.** Não há página Sobre, contato, termos, política de privacidade nem prova de uso real.
- **No celular** o menu some sem substituto e a página fica com cerca de 8.450 px de altura.

### Promessas que precisam ser corrigidas
| Texto atual | O que o código faz |
| :--- | :--- |
| Pontos "por produto ou por visita" | Só existe pontuação por valor gasto (`pointsConversionReal`) |
| Três planos com botão de assinar | A Stripe só tem `pro_mensal` e `pro_anual`. Não há como contratar PDV (R$ 189) nem Completo (R$ 299) |
| "Até 15 mesas", "1 caixa", "até 3 caixas" | Não encontrei bloqueio de mesas nem uso de `maxTerminals` fora do cálculo. O teste e o plano base liberam PDV e KDS |
| "Começar grátis" | São 14 dias grátis, sem cartão. O prazo não é informado na página |
| "Em menos de 3 segundos" | Sem medição real. Não usar como número até medir |

### Problemas técnicos
- `main` ainda tem R$ 139,90/mês e R$ 1.299/ano, contra R$ 99 e R$ 948 na assinatura, além de um depoimento de exemplo. Se produção acompanha `main`, isso está no ar.
- A página inteira é `"use client"`, embora só preços e FAQ precisem de interação.
- O `canonical` do layout raiz aponta para a home. Páginas novas herdariam isso e perderiam indexação própria.
- A imagem de compartilhamento é o logo (2000x500), declarado como 1200x630.
- `/regulamento`, usado como "Termos de Uso" no cadastro do consumidor, não existe.
- Não há medição de cliques em CTA, só Vercel Analytics básico.

## 2. Posicionamento

**Ideia central:** a venda termina no caixa; o Pontus cuida da próxima.

- **Título:** *Seu cliente já veio uma vez. O Pontus faz ele voltar.*
- **Apoio:** *Pontos, cashback e avaliações para bares, cafés, lanchonetes e restaurantes. O cliente usa só o CPF, sem baixar aplicativo.*
- **CTA principal:** *Testar 14 dias grátis* · **Secundário:** *Ver como funciona*
- **Abaixo do CTA:** *Sem cartão de crédito. Sem comissão por venda. Cancele quando quiser.*

**Dois públicos, duas portas:**
1. *Já tenho um sistema de caixa:* Fidelidade + Cashback, sem trocar nada (R$ 99/mês).
2. *Quero caixa e fidelidade juntos:* Pontus PDV.

**Regra de conteúdo:** nada de depoimento, logo de cliente ou estatística inventada. Dados dentro das telas de demonstração são rotulados como exemplo.

## 3. Estrutura da nova landing (`/`)

| # | Seção | Objetivo | Visual |
| :-: | :--- | :--- | :--- |
| 1 | **Cabeçalho** | Navegar e converter | Como funciona, Planos, Sobre, Entrar, CTA. Menu lateral no celular e link "Sou cliente, ver meus pontos" |
| 2 | **Hero** | Explicar em 5 segundos | Cena em duas telas: compra lançada no caixa e saldo subindo no celular do cliente. Os pontos do logo ligam as duas |
| 3 | **O problema** | Gerar identificação | Três situações: cartão de papel perdido, cupom que não traz de volta, cliente que pertence ao app de delivery |
| 4 | **Do caixa ao retorno** | Mostrar o ciclo | Quatro passos com a tela mudando: compra, saldo, aviso, resgate |
| 5 | **Pontos, cashback ou os dois** | Destacar o diferencial | Seletor interativo que muda a tela do cliente conforme o modo |
| 6 | **Simulador** | Transformar interesse em conta | Controles de clientes, ticket, cashback e retorno (seção 4) |
| 7 | **QR/NFC na mesa** | Mostrar captação e avaliações | Plaquinha de mesa e fluxo de nota de 1 a 5 com bônus |
| 8 | **Pontus PDV** | Apresentar a segunda porta | Seção escura com balcão, mesas e cozinha. **Pronta, mas oculta** (`MOSTRAR_PDV = false`) |
| 9 | **Comparativo** | Tratar a objeção | Cartão de papel x cupom x Pontus, só com fatos verificáveis |
| 10 | **Planos** | Decidir | Resumo com link para `/planos` |
| 11 | **Dúvidas** | Remover atrito | Teste, cancelamento, maquininha, nota fiscal, LGPD, equipamento |
| 12 | **CTA final e rodapé** | Converter | Rodapé com páginas, contato, termos e privacidade |

Uma seção de **casos reais** entra entre 9 e 10 quando houver piloto autorizado, com nome, foto e número medido.

## 4. Simulador de retorno

Controles: clientes por mês, ticket médio, % de cashback e % que volta. Valores iniciais: 500, R$ 40, 8% e 20%.

- Clientes que voltam: 500 x 20% = **100**
- Vendas desses retornos: 100 x R$ 40 = **R$ 4.000**
- Cashback usado: 100 x R$ 3,20 = **R$ 320**
- Vendas menos cashback: **R$ 3.680**

O aumento de ticket de 18% citado na nota comercial fica de fora, porque ainda não é dado nosso. Texto obrigatório: *"Simulação com os valores que você informou. Não é garantia de resultado, e parte desses clientes poderia voltar de qualquer forma."*

## 5. Páginas de apoio

| Rota | Conteúdo | Prioridade |
| :--- | :--- | :---: |
| `/como-funciona` | Visão do dono, da equipe e do cliente; configuração inicial; pontos, cashback, QR/NFC e PDV em detalhe | Alta |
| `/planos` | Mensal/anual, tabela comparativa completa, dúvidas de cobrança | Alta |
| `/sobre` | Por que o Pontus existe, significado do nome, quem faz, contato. Depende da história real do fundador | Média |
| `/termos` e `/privacidade` | Exigem texto jurídico revisado; eu monto a página, não invento o texto legal | Alta, antes de tráfego pago |
| `/para/[segmento]` | Cafeterias, bares, sorveterias, hamburguerias | Futuro |

## 6. Direção visual

- **Paleta oficial** (`#006323`, `#2E9B4F`, `#0D1F16`, `#F4FAF6`), com laranja `#E8762C` reservado aos CTAs e aos pontos ganhos.
- **Elemento de assinatura:** a grade 3x3 do logo. Os pontos se preenchem conforme a pessoa avança pelo ciclo da compra.
- **Tipografia:** Plus Jakarta Sans nos títulos, em escala maior e com mais contraste; Inter no texto.
- **Telas do produto em HTML/CSS**, fiéis às telas reais: nítidas, leves e sem dados de clientes.
- **Composição alternada** entre cena, texto grande, interação e tabela, em vez de grades de cartões.
- **Movimento** em CSS, curto, respeitando `prefers-reduced-motion`. Sem nova biblioteca de animação.
- **Tema claro fixo** nas páginas públicas institucionais, para não misturar com o modo escuro salvo no painel.

## 7. Implementação técnica

```text
frontend/src/app/(public)/(marketing)/
  layout.tsx            cabeçalho e rodapé do site
  page.tsx              landing (substitui (public)/page.tsx, mesma URL)
  como-funciona/page.tsx
  planos/page.tsx
  sobre/page.tsx
frontend/src/features/marketing/
  content.ts            links, plano, FAQ e a chave MOSTRAR_PDV
  components/           cabeçalho, rodapé, telas de demonstração
  sections/             uma seção por arquivo
  lib/simular-retorno.ts  cálculo do simulador
```

- Seções como Server Components; só menu, seletor de modo, simulador e alternância de preço rodam no cliente.
- Rodapé próprio do site: o `Footer` atual também é usado no painel e na área do consumidor e não deve mudar.
- `middleware.ts`: incluir as novas rotas em `isConsumerB2CRoute` e no `matcher`, para `app.` redirecionar a `www.`.
- SEO: `metadata` e `canonical` por página, `sitemap.ts`, imagem de compartilhamento 1200x630 e JSON-LD com preços reais.
- CTAs entre subdomínios continuam com `<a>` e `DOMAINS.app`.

## 8. Etapas

| Etapa | Entrega | Pronto quando |
| :-: | :--- | :--- |
| 0 | Branch própria e decisões da seção 9 | Alterações atuais do PDV commitadas e escopo fechado |
| 1 | Base: layout, cabeçalho, rodapé, conteúdo central | Menu funciona em desktop e celular |
| 2 | **Landing completa** | 12 seções aprovadas por você no navegador |
| 3 | `/planos` e `/como-funciona` | Preços e recursos batem com o sistema |
| 4 | `/sobre`, `/termos`, `/privacidade` | Textos fornecidos ou aprovados |
| 5 | SEO e medição de CTA, simulador e cadastro | Eventos chegando e prévia de link correta |
| 6 | Verificação final e atualização do `brain/` | `pnpm check` passa; 375, 768, 1024 e 1440 px sem estouro; teclado e contraste AA; Lighthouse mobile com meta de 90+ |

A landing (etapas 1 e 2) pode ser publicada sozinha. Links para páginas ainda não prontas apontam para seções da própria landing.

## 9. Decisões abertas

1. **PDV (decidido em 2026-12-28).** A seção fica pronta no código e não aparece no site. Para publicar: `MOSTRAR_PDV = true` em `frontend/src/features/marketing/content.ts`. Planos PDV e Completo também saíram da página; só o Fidelidade (R$ 99 / R$ 948) é anunciado.
2. **Canal de contato (decidido em 2026-12-28).** E-mail e WhatsApp do fundador, por enquanto, em `CONTATO` (`content.ts`). O domínio raiz não recebe e-mail (Null MX).
3. **Sobre.** Nome, história e foto do fundador podem aparecer?
4. **Prova real.** Existe algum estabelecimento usando que autorize nome, foto ou depoimento?
5. **Preço em `main` (decidido em 2026-12-28).** O site será lançado sozinho, a partir da `main`, sem o PDV. O preço antigo de R$ 139,90 sai junto com essa publicação.
