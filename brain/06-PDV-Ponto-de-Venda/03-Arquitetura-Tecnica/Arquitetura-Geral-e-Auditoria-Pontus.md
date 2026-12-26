---
title: PDV — Arquitetura Geral e Auditoria de Prontidão do Codebase Pontus
tags:
  - pontus
  - pdv
  - arquitetura
  - auditoria
  - backend
updated: 2026-12-26
summary: Auditoria real do codebase Pontus (pontos fortes + 12 gaps P0/P1/P2 com arquivo e linha), topologia modular Fastify e contrato de isolamento zero-regressão para tenants sem PDV.
---

# 🏗️ Arquitetura Geral e Auditoria do Codebase Pontus

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Backend-Frontend-e-Integracoes]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Seguranca-LGPD-e-Escalabilidade]] | [[01-Arquitetura/Mapa-de-Modulos]]

---

## 1. O Que a Arquitetura Atual Já Suporta Muito Bem `[FATO VERIFICADO]`

1. **Padrão monetário em centavos inteiros BRL & `bps`:** `backend/src/modules/cashback/cashback.calculator.ts` e `schema.ts:623-748` já operam 100% em inteiros sem float.
2. **Gancho explícito para PDV já plantado no schema:** `transactions.externalOrderRef` (`schema.ts:153`), `cashbackLots.externalOrderRef` (`schema.ts:665`) e `cashbackRedemptions.externalOrderRef` (`schema.ts:690`).
3. **Engine ACID de cashback pronto para reuso:** `cashbackService.processOrder` (`cashback.service.ts:774-1205`) com `FOR UPDATE` em `customers` (`L390`), dedução FIFO, `idempotencyKey` (`:earn`/`:redeem`), modo híbrido e estornos (`reverseCreditLot` `L1211`, `reverseRedemption` `L1323`).
4. **Subledger append-only & Outbox com `FOR UPDATE SKIP LOCKED`:** `cashback_ledger` e `notification_outbox` (`outbox.service.ts`) com backoff exponencial e `dedupe_key`.
5. **Isolamento por Feature Flags modulares:** `tenants.loyaltyEnabled` / `cashbackEnabled` (`schema.ts:28-29`) propagados em `requireAuth` e `/auth/me` — padrão exato para `pdv_enabled`.
6. **Stripe resiliente a corridas:** `stripe_webhook_events` (PK idempotente), `FOR UPDATE` em `tenants`, `stripeSubscriptionLastEventAt`, `maxNetworkRetries: 3`.
7. **Monolito modular limpo:** Fastify 5 + Drizzle + Next.js 16 + TanStack Query v5 com segregação B2B (`app.usepontus.com.br`) vs B2C (`www.usepontus.com.br`).

---

## 2. Os 12 Gaps Críticos de Prontidão (Auditoria Real do Código) `[FATO VERIFICADO]`

| Sev | Gap Verificado | Evidência Exata | Impacto no PDV em Produção |
| :--- | :--- | :--- | :--- |
| **P0** | **RLS desativado na prática (`DATABASE_URL` bypassa RLS)** | `db.ts:9-22`, `rls.ts:14-39` (**0 callers**), `Dividas-Tecnicas-e-Auditorias.md:29-31` | +21 novas tabelas financeiras; um único `WHERE tenant_id` esquecido expõe faturamento de outro restaurante. |
| **P0** | **Roundtrip HTTPS ao Supabase Auth em TODA request** | `require-auth.ts:50` → `supabase-auth.gateway.ts:24-30` | Pico de salão (10–30 req/s) sofre latência externa + risco de rate-limit no Auth API. |
| **P0** | **Falta de composabilidade `*InTx(tx)` no core** | `cashback.service.ts:801`, `transacoes.service.ts:22-138`, `resgates.service.ts:52`, `audit.service.ts:50` | Impede atomicidade ACID entre fechamento/estorno da venda PDV, caixa, cashback e pontos. |
| **P0** | **RBAC plano sem papéis operacionais nem PIN** | `schema.ts:53,65`, `require-role.ts:7`, `plan-limit.service.ts:87,101` | Sem `gerente`/`garcom`/`cozinha`, sem aprovação por PIN; `planLimitService` só conta `role === 'operador'`. |
| **P0** | **Billing acoplado a único `subscriptionPriceId`** | `tenants.subscriptionPriceId` (`schema.ts:39`), `stripe.service.ts:175,264,528,685,696` (`items.data[0]`) | Impede add-ons (Fiscal NFC-e, terminais extras) na mesma assinatura Stripe. |
| **P0** | **Sem camada de Realtime (KDS / Mesas / Caixa)** | `backend/package.json:38` (nenhum canal Realtime/SSE/WS ativo) | Garçons sobrescrevem mesas e cozinha não recebe pedidos/cancelamentos em sub-segundo. |
| **P1** | **Render Starter (SPOF) + Pool PG sem tuning + Cron lento** | `render.yaml:6` (512MB, 1 instância), `db.ts:9-20` (sem `max`/`statement_timeout`) | Queda em deploy, locks sem timeout e GitHub Actions Cron inviável para SLA de NFC-e (< 5s). |
| **P1** | **Rate Limit `300 req/min` em memória por `tenant:ip`** | `app.ts:22-60` | 10 celulares + 2 caixas + 2 KDS atrás do mesmo NAT estouram 300 req/min no jantar; quebra com ≥2 instâncias. |
| **P1** | **`apiRequest` hostil a rede instável / terminal PDV** | `frontend/src/lib/api/client.ts:80-100` (redirect cego em `401`) | Expiração momentânea de JWT ou queda de Wi-Fi destrói carrinho aberto no caixa. |
| **P1** | **`requireSubscription` bloqueia mutações sem tolerância** | `require-subscription.ts:17-45` (`HTTP 402` imediato) | Falha de cartão na sexta às 19h59 impede receber mesas abertas e fechar o caixa. |
| **P2** | **Ausência de `organizations` (Redes / Franquias)** | `schema.ts:8-45` (`tenants` plano) | Sem cardápio mestre nem cashback cross-store ainda. |
| **P2** | **Dívidas herdadas** | `stripe.service.ts:166,612` (`Date.now()`); Next.js 16 `middleware.ts` → `proxy.ts` | Baixo risco, resolver durante o hardening. |

---

## 3. Topologia Modular do PDV (`ADR-01`) `[DECISÃO]`

Manter **Monolito Modular** em Fastify 5 com **fronteiras rígidas de escrita**: nenhum módulo faz `INSERT/UPDATE` direto nas tabelas de outro — toda comunicação ocorre via `*InTx(tx, ...)` ou `domain_outbox`.

```mermaid
flowchart TB
    subgraph Clients["Clientes (Vercel / PWA / Tauri v2)"]
        POS["PDV Balcao & Caixa<br/>Web PWA / Tauri v2"]
        WAITER["App Garcom<br/>Mesas & Comandas (PWA)"]
        KDSUI["Tela KDS Cozinha/Bar<br/>Realtime Broadcast"]
        ADMIN["Painel Admin<br/>/admin/pdv/* & Fidelidade"]
    end

    subgraph Edge["Fastify 5 API"]
        SEC["Pipeline Seguranca<br/>1. verifyJwtLocal (JWKS)<br/>2. Tenant + Terminal/PIN<br/>3. requireEntitlement<br/>4. requirePermission<br/>5. withTenantTransaction (RLS)"]
    end

    subgraph PDV["Modulos PDV (tenants.pdv_enabled = true)"]
        CAT["catalog"]
        REG["cash-register"]
        TBL["tables"]
        ORD["orders (Agregado Raiz)"]
        PAY["payments"]
        KDS["kds"]
        FIS["fiscal-gateway (FiscalProviderPort)"]
    end

    subgraph Core["Core Existente (Intacto p/ pdv_enabled = false)"]
        CBK["cashback (*InTx)"]
        TRX["transacoes (*InTx)"]
        NOT["notificacoes (outbox)"]
        BIL["billing (Stripe Multi-Item)"]
    end

    subgraph Infra["Infraestrutura"]
        PG[("Supabase PostgreSQL<br/>RLS pontus_app + domain_outbox")]
        RT["Supabase Realtime<br/>Private Broadcast"]
        WRK["Render Background Worker<br/>Poll 2-5s SKIP LOCKED"]
        EXT["API Fiscal flat/CNPJ<br/>Pix / TEF / Resend / Meta"]
    end

    POS & WAITER & KDSUI & ADMIN -->|HTTPS + Idempotency-Key| SEC
    KDSUI & WAITER & POS <-->|WebSocket Sub-50ms| RT
    SEC --> CAT & REG & TBL & ORD & PAY & KDS & FIS & CBK & TRX & BIL
    ORD -->|InTx| CAT & REG & TBL & KDS & PAY
    ORD -.->|PdvLoyaltyBridge InTx| CBK & TRX
    ORD -->|InTx| PG
    PG --> WRK
    WRK --> FIS --> EXT
    WRK --> NOT --> EXT
    ORD -.->|Post-commit Broadcast| RT
    KDS -.->|Post-commit Broadcast| RT
    TBL -.->|Post-commit Broadcast| RT
```

### Contrato Zero-Regressão (`tenants.pdv_enabled = false`)
- Tenants atuais permanecem com `pdv_enabled = false`.
- Todas as rotas `/pdv/*` exigem `[requireAuth, requireEntitlement("pdv_core")]` (retorna `403 PLAN_UPGRADE_REQUIRED` distinto do `402` de inadimplência).
- Rotas legadas (`/transacoes`, `/resgates`, `/cashback/*`) continuam funcionando sem exigir `cash_shift_id` nem `order_id`.
