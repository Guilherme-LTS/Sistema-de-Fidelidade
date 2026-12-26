---
title: PDV — Precificação, Unit Economics e Modelos de Monetização
tags:
  - pontus
  - pdv
  - precificacao
  - unit-economics
  - saas
updated: 2026-12-26
summary: Auditoria comercial real (incluindo bug R$ 139,90 na Landing vs R$ 99,00 na Stripe), avaliação dos 4 modelos de monetização, custos reais Brasil (API fiscal, Stripe 4,69%, suporte fds), demonstrativo de margem bruta e break-even.
---

# 💰 Precificação e Unit Economics Realista (Brasil)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Planos-Stripe-e-Go-To-Market]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]] | [[02-Infra-e-Integracoes/Stripe-Billing-e-Planos]]

---

## 1. Raio-X Comercial Atual & Bug Crítico na Landing `[FATO VERIFICADO]`

- **Assinatura real na Stripe (`assinatura-view.tsx:81-82`):** **Pontus Pro = R\$ 99,00/mês** (`pro_mensal`) ou **R\$ 948,00/ano = R\$ 79,00/mês** (`pro_anual`, -20%), Trial 14 dias sem cartão, 10 operadores, clientes ilimitados.
- **Cashback entregue (`69e8005`):** 4 modos, QR/NFC, avaliações e Outbox multicanal já agregam alto valor à base atual.
- > [!CAUTION] Divergência Comercial Encontrada no Código `[FATO VERIFICADO]`
  > `frontend/src/app/(public)/page.tsx:34-37` exibe **R\$ 139,90/mês** e **R\$ 1.299,00/ano** (além de depoimento *placeholder* na linha `96`), enquanto a Stripe e `assinatura-view.tsx` cobram **R\$ 99,00/mês** e **R\$ 948,00/ano**. **Corrigir imediatamente antes de lançar o PDV!**

---

## 2. Avaliação Crítica dos 4 Modelos de Monetização

| Modelo | Veredito | Motivo Principal |
| :--- | :---: | :--- |
| **A. PDV incluso no plano R\$ 99/mês** | ❌ **REJEITAR** | **Margem bruta de -44,3% com NFC-e** (e sinalização de baixa qualidade para um coração de caixa). |
| **B. PDV só como Add-on sobre o Pro** | ⚠️ **PARCIAL** | Gera atrito de "taxímetro" na compra fria + exige mesmo intervalo mensal/anual na Stripe. |
| **C. Escada Good / Better / Best + Add-ons cirúrgicos** | ✅ **RECOMENDADO** | Clareza na vitrine; captura quem já tem PDV (R\$ 99) e quem quer trocar (R\$ 189–299); protege margem em custos variáveis. |
| **D. Eixo de Cobrança** | ✅ **CNPJ + Terminal** | **Cobrar por loja (1 CNPJ = 1 A1) + terminal extra (+R\$ 39/mês).** Jamais cobrar por nº de pedidos/notas (cheira a comissão disfarçada!). |

---

## 3. Custos Reais de Terceiros no Brasil

1. **API Fiscal:** usar provedor **flat por CNPJ** (ex.: **Brasil NFe R\$ 49,90/CNPJ** `[FATO]`, ou acordo **PlugNotas** em escala `[ESTIMATIVA]` R\$ 20–40/CNPJ). *Nunca* prometer NFC-e ilimitada em API cobrada por documento (ex.: Focus NFe R\$ 0,11–0,125/nota = R\$ 187–562/mês/loja!).
2. **Stripe Brasil `[FATO VERIFICADO]` (`stripe.com/br`):** Cartão nacional **3,99% + R\$ 0,39** + Stripe Billing **+0,7%** = **4,69% + R\$ 0,39 por fatura**! Pix à vista: **1,19%**; Boleto: R\$ 3,45. *Atenção:* Stripe Brasil **não suporta parcelamento 12x** no cartão → habilitar Pix no checkout anual (ou ciclo semestral -8% a -10%).
3. **Infra Cloud Produção PDV `[ESTIMATIVA a R\$ 5,60/USD]`:** Render Pro (\$25) + 2x Standard (\$50) + Worker + Supabase Pro/Compute/PITR (\$140–175) + Vercel Pro (\$20) + Resend Pro (\$20) + Observabilidade/R2 (\$30) ≈ **R\$ 1.600–1.800/mês** (~R\$ 18–25/tenant estabilizado em ~100 lojas).
4. **Impostos SaaS `[ESTIMATIVA]`:** Simples Nacional Anexo III (**com Fator R ≥ 28%**) ≈ **~8% efetivo** nas faixas iniciais *(sem Fator R cai no Anexo V: ≥ 15,5%!)*.
5. **Suporte Operacional Invisível `[ESTIMATIVA CRÍTICA]`:** Fidelidade pura custa ~**R\$ 15/tenant/mês** (assíncrono). PDV opera no pico **almoço (11h–15h), jantar e fds (18h–23h)** → 1 analista (R\$ 4.500/mês) sustenta ~65–90 lojas → custo real de **R\$ 45/tenant (sem NFC-e)** a **R\$ 65/tenant (completo + fiscal)** *(+ R\$ 120–250 no mês 1 se onboarding manual não for self-service ou taxa VIP)*.

---

## 4. Demonstrativo de Unit Economics (~100 Tenants, Ciclo Mensal Cartão)

| Componente (R\$/tenant/mês) | ❌ Modelo A: PDV+NFC-e a R\$ 99 | `Fidelidade` (R\$ 99) | `Pontus PDV` s/ NFC-e (R\$ 189) | `PDV + Fiscal` (R\$ 268) | `Pontus Completo` (R\$ 299) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Receita Bruta (MRR)** | R\$ 99,00 | **R\$ 99,00** | **R\$ 189,00** | **R\$ 268,00** | **R\$ 299,00** |
| (-) Impostos (~8% Simples III) `[EST]` | R\$ 7,92 | R\$ 7,92 | R\$ 15,12 | R\$ 21,44 | R\$ 23,92 |
| (-) Stripe (4,69% + R\$ 0,39) `[FATO]` | R\$ 5,03 | R\$ 5,03 | R\$ 9,25 | R\$ 12,96 | R\$ 14,41 |
| (-) API Fiscal (flat/CNPJ) `[FATO]` | R\$ 49,90 | R\$ 0,00 | R\$ 0,00 | R\$ 49,90 | R\$ 49,90 |
| (-) Infra Cloud Rateada `[EST]` | R\$ 20,00 | R\$ 8,00 | R\$ 20,00 | R\$ 20,00 | R\$ 25,00 |
| (-) Suporte Operacional `[EST]` | R\$ 60,00 | R\$ 15,00 | R\$ 45,00 | R\$ 60,00 | R\$ 65,00 |
| **COGS Total** | **R\$ 142,85** | **R\$ 35,95** | **R\$ 89,37** | **R\$ 164,30** | **R\$ 178,23** |
| **Margem Bruta (R\$)** | **-R\$ 43,85** | **R\$ 63,05** | **R\$ 99,63** | **R\$ 103,70** | **R\$ 120,77** |
| **Margem Bruta (%)** | **-44,3% ❌** | **63,7% ✅** | **52,7% ✅** | **38,7% → 48%*** | **40,4% → 49%*** |

*\*Em escala (>100 CNPJs fiscais), renegociar PlugNotas para ~R\$ 25/CNPJ eleva a margem bruta fiscal para **48%–56%**.*

---

## 5. Regra do Desconto Anual & Ponto de Equilíbrio `[ESTIMATIVA]`

- **Desconto anual máximo nos planos PDV: ~16% (pague 10, leve 12)** — *não dar 25%*, pois o custo fiscal (R\$ 49,90) é fixo mensal sem desconto anual do fornecedor.
- **Break-even Fase Enxuta** (fixo ~R\$ 6.800/mês: infra R\$ 1.500 + contab./tools R\$ 800 + 1 suporte R\$ 4.500; sem pró-labore/CAC): **~50 clientes pagantes** (MRR ~**R\$ 9.000**).
- **Break-even Fase Estruturada PDV** (fixo ~R\$ 24.000/mês: infra R\$ 2.500 + 2 suportes escala fds R\$ 9.000 + 1 eng/ops R\$ 9.000 + mkt/tools R\$ 3.500): **~120 lojas PDV/Completo** ou **~170 no mix geral** (MRR ~**R\$ 28k–30k**).
