---
title: PDV — Planos, Evolução Stripe, Posicionamento e Go-to-Market
tags:
  - pontus
  - pdv
  - stripe
  - planos
  - go-to-market
updated: 2026-12-26
summary: Tabela oficial proposta de planos e add-ons, política de grandfathering, refatoração técnica Stripe (multi-item, trials in-app, Grace Period + Closing-Only Mode), posicionamento na Landing e GTM em 3 ondas.
---

# 🚀 Planos, Evolução Stripe e Go-to-Market (`ADR-07`)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Precificacao-e-Unit-Economics]] | [[02-Infra-e-Integracoes/Stripe-Billing-e-Planos]] | [[04-Produto-e-Design/Cashback-Estrategia-Comercial-e-Marketing]]

---

## 1. Escada de Planos Proposta (Good / Better / Best)

| Recurso / Limite | **Pontus Fidelidade** *(atual Pro)* | **Pontus PDV** *(Balcão — Popular)* | **Pontus Completo** *(Salão & Fiscal)* | **Pontus Rede** *(Futuro)* |
| :--- | :---: | :---: | :---: | :---: |
| **Mensal** | **R\$ 99,00/mês** | **R\$ 189,00/mês** | **R\$ 299,00/mês** | **≥ R\$ 249/loja** *(consulta)* |
| **Anual** *(equiv./mês)* | **R\$ 948/ano** *(R\$ 79 · -20%)* | **R\$ 1.908/ano** *(R\$ 159 · -16%)* | **R\$ 2.988/ano** *(R\$ 249 · -17%)* | Sob medida |
| **ICP Ideal** | Já tem PDV e quer reter | Balcão: café, burger, açaí, sorveteria | Restaurante salão, bar, pizzaria c/ NFC-e | Redes / franquias (3+ CNPJs) |
| **Fidelidade (Pontos + Cashback 4 modos)** | ✅ Completo | ✅ **Automático no caixa** | ✅ **Automático no caixa** | ✅ Cross-store ou isolado |
| **QR/NFC + Avaliações + E-mail Outbox** | ✅ | ✅ | ✅ | ✅ |
| **Clientes / Operadores Ativos** | Ilim. / até **10** | Ilim. / até **10** | Ilim. / até **25** *(caixa+garçom)* | Ilim. / Ilim. |
| **PDV Frente de Caixa + Impressão Térmica** | ❌ | ✅ **1 terminal** *(não-fiscal)* | ✅ **Até 3 terminais** | ✅ Sob medida |
| **Mesas & Comandas** | ❌ | Até **15 mesas** | ✅ **Ilimitadas** + Garçom Mobile | ✅ Ilimitadas |
| **KDS (Monitor de Cozinha)** | ❌ | ❌ | ✅ Incluso | ✅ Incluso |
| **Emissão NFC-e (SEFAZ + XML 5 anos)** | ❌ | Add-on **+R\$ 79/mês** *(R\$ 69 anual)* | ✅ **Incluso** *(flat-CNPJ)* | ✅ Por CNPJ |
| **Suporte** | Comercial | Estendido (almoço/jantar) | **Prioritário + fins de semana** | SLA dedicado |

### Add-ons Cirúrgicos (Na Mesma Stripe Subscription)
- **Add-on Fiscal NFC-e** *(p/ `Pontus PDV`)*: **+R\$ 79,00/mês** (R\$ 69/mês anual).
- **Caixa / Terminal Simultâneo Extra:** **+R\$ 39,00/mês**.
- **Implantação Assistida VIP (opcional; self-service segue R\$ 0):** **R\$ 297,00 único** (importa cardápio + configura impressora + testa A1/CSC + treino 1h — elimina custo oculto do mês 1!).
- **Pacotes WhatsApp Oficial (Meta Cloud API — futuro):** franquia pré-paga/mensal (jamais ilimitado).

---

## 2. Refatoração Técnica na Stripe & Proteção Operacional (`ADR-07`)

1. **Multi-Item na Mesma Subscription:** manter 1 única `Stripe.Subscription` por tenant, substituindo a leitura fixa de `items.data[0]` pela sincronização completa em **`tenant_subscription_items`**. *Regra Stripe:* todo add-on deve usar o **Price ID do mesmo intervalo** (`month` ou `year`) do plano base.
2. **Entitlements Separados de Feature Flags:**
   - **Pago/Trial:** `tenant_entitlements` (`pdv_core`, `pdv_tables_kds`, `pdv_fiscal_nfce`, `max_terminals`, `max_operators`).
   - **Escolha do lojista:** `tenants.pdv_enabled` / `loyalty_enabled` / `cashback_enabled`.
   - Acesso efetivo = `entitlement && flag`. Novo middleware `requireEntitlement` retorna **`HTTP 403 PLAN_UPGRADE_REQUIRED`** (modal contextual de upgrade), distinto do `402` de inadimplência.
3. **Proteção Dupla contra Travamento no Pico (`past_due`):**
   - **Camada 1 — Grace Period (5–7 dias):** após `invoice.payment_failed` (`past_due_since`), **não travar o caixa**. Exibir banner apenas para `admin`/`gerente` enquanto o *Smart Retries* recobra.
   - **Camada 2 — Closing-Only Mode:** expirada a carência, permite **receber mesas já abertas e fechar o turno em andamento**; bloqueia apenas novas vendas e abertura de novo turno (`HTTP 402`).
4. **Upgrade, Downgrade e Retenção Legal (5 anos):**
   - *Upgrade:* `proration_behavior: "always_invoice"` + `payment_behavior: "pending_if_incomplete"`.
   - *Downgrade:* **Stripe Subscription Schedules** efetivando somente em `current_period_end`.
   - *Cancelamento/Downgrade:* **NUNCA deletar** pedidos, fechamentos de caixa ou XMLs (guarda obrigatória de 5 anos — CTN Arts. 173–174); rotas `GET` e exportação `.zip` XML permanecem 100% livres.
5. **Trial do PDV em 2 Trilhos:**
   - *Lead Novo:* 14 dias grátis de `Pontus PDV` (não-fiscal/sandbox fiscal — nunca liberar emissão fiscal real em trial sem cartão).
   - *Cliente Atual Pagante (`Pontus Fidelidade`):* **Grandfathering total** do preço R\$ 99/mês + tabela **`tenant_feature_trials`** liberando **14 dias grátis do PDV em 1 clique sem tocar na assinatura Stripe ativa** (+ condição *Early Adopter* opcional R\$ 159/mês no 1º ano mensal).

---

## 3. Posicionamento, Landing Page e Go-to-Market em 3 Ondas

- **Headline/Posicionamento:** *"O primeiro PDV de Recorrência do Brasil — Feito para quem tem restaurante, não para quem tem TI."*
- **Duas portas claras na Landing (`www.usepontus.com.br`):**
  1. *Já tem PDV?* Comece com **Fidelidade + Cashback** sem mexer no caixa (**R\$ 99/mês**).
  2. *Quer velocidade total no balcão?* Use o **Pontus PDV** com Fidelidade e Cashback no mesmo clique (**a partir de R\$ 189/mês**).
  - *Ação pré-lançamento obrigatória:* corrigir `R$ 139,90` e o depoimento *placeholder* em `frontend/src/app/(public)/page.tsx`.
- **GTM em 3 Ondas `[HIPÓTESE A VALIDAR]`:**
  1. **Onda 1 — Beta Fechado (5–10 negócios):** balcão rápido (sorveteria, cafeteria, burger) validando tempo `< 8s`, impressão térmica e chamados reais de suporte.
  2. **Onda 2 — Land & Expand na Base (10–50 lojas):** Trial in-app de 14 dias para assinantes atuais do `Pontus Fidelidade` (CAC zero, ciclo 3x menor).
  3. **Onda 3 — Escala Fria + Canal Contadores (50+ lojas):** tráfego pago (GTM/GA4/Pixel instalados) + **parceria com contadores** (revshare 15%–20% — maior influenciador na escolha do PDV/NFC-e no Brasil!).
