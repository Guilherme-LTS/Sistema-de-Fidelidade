---
title: PDV — Banco de Dados, Integridade Financeira e Estorno Atômico
tags:
  - pontus
  - pdv
  - banco-de-dados
  - schema
  - postgresql
  - concorrencia
updated: 2026-12-26
summary: Diagrama ER, Migration 0012 (extensões do core), especificação das 21 novas tabelas PDV em centavos BRL e quantity_millis, RLS/append-only, hierarquia de locks e sequência ACID do estorno.
---

# 🗄️ Banco de Dados e Integridade Financeira (`ADR-02`)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Arquitetura-Geral-e-Auditoria-Pontus]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Backend-Frontend-e-Integracoes]] | [[02-Infra-e-Integracoes/Supabase-DB-RLS-Storage]]

> [!IMPORTANT] Regras de Ouro de Modelagem Monetária
> - **Dinheiro:** 100% em `integer` **centavos BRL** (`amount_cents`).
> - **Percentuais / Taxas:** 100% em **basis points (`bps`)** (`1000 = 10%`).
> - **Quantidades:** `quantity_millis integer` (`1000 = 1,000 un/kg/L`; `350 = 0,350 kg`). Fórmula exata sem float: `line_subtotal_cents = Math.round((unit_price_cents * quantity_millis) / 1000)`.

---

## 1. Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    tenants ||--o{ tenant_subscription_items : "multi-item Stripe"
    tenants ||--o{ tenant_entitlements : "capacidades"
    tenants ||--o{ tenant_feature_trials : "trials in-app"
    tenants ||--o{ pos_terminals : "opera"
    tenants ||--o{ kds_stations : "configura"
    tenants ||--o{ catalog_categories : "organiza"
    tenants ||--o{ dining_areas : "mapeia"
    tenants ||--o| tenant_fiscal_configs : "emite via"

    catalog_categories ||--o{ catalog_products : "contem"
    kds_stations ||--o{ catalog_categories : "roteia"
    catalog_products ||--o{ catalog_product_modifier_groups : "aceita"
    catalog_modifier_groups ||--o{ catalog_modifier_options : "opcoes"

    pos_terminals ||--o{ cash_shifts : "abre turnos"
    cash_shifts ||--o{ cash_movements : "append-only"
    cash_shifts ||--o{ orders : "recebe"
    cash_shifts ||--o{ sale_payments : "vincula"

    dining_areas ||--o{ dining_tables : "contem"
    dining_tables ||--o{ orders : "atende"
    customers ||--o{ orders : "opcional CPF"

    orders ||--o{ order_items : "snapshot imutavel"
    order_items ||--o{ order_item_modifiers : "adicionais"
    orders ||--o{ order_events : "audit trail"
    orders ||--o{ sale_payments : "split payment"
    sale_payments ||--o{ sale_refunds : "estornos"
    orders ||--o{ kds_tickets : "dispara"
    orders ||--o{ fiscal_documents : "NFC-e"
    orders ||--o{ inventory_movements : "delta estoque"

    orders |o--o| cashback_lots : "cashback_lot_id"
    orders |o--o| cashback_redemptions : "cashback_redemption_id"
    orders |o--o| transactions : "loyalty_points_tx_id"
```

---

## 2. Extensões do Core Existente (Migration `0012_pdv_foundation_and_entitlements.sql`)

1. **`tenants`:** adicionar `pdv_enabled boolean DEFAULT false`, `organization_id uuid NULL`, `fiscal_regime varchar(30) NULL`, `default_service_fee_bps integer DEFAULT 1000 CHECK (0..3000)`, `past_due_since timestamptz NULL`.
2. **`tenant_users` e `invitations` (`ADR-06`):**
   - Expandir `role` (`varchar(30)`): `'admin' | 'gerente' | 'operador' | 'garcom' | 'cozinha' | 'novato'` (`'operador'` preservado como Operador de Caixa/Balcão!).
   - Adicionar `pin_hash varchar(128) NULL` (scrypt/argon2id), `max_discount_bps integer DEFAULT 0 CHECK (0..10000)`, `permissions jsonb NULL`.
3. **`transactions` (hardening para PDV + estorno de pontos):**
   - Adicionar `amount_spent_cents integer NULL` (manter `amount_spent` numeric preenchido em paralelo até migrar leitores legados!), `status varchar(20) DEFAULT 'active' CHECK ('active','reversed')`, `reversed_at`, `reversal_reason`, `idempotency_key varchar(120) NULL`.
   - Índices: `(tenant_id, external_order_ref)` parcial e `UNIQUE (tenant_id, idempotency_key)` parcial.
4. **Billing Multi-Item & Entitlements (`ADR-07`):**
   - `tenant_subscription_items` (`stripe_subscription_item_id`, `stripe_price_id`, `catalog_key`, `item_type`, `quantity`, `interval`).
   - `tenant_entitlements` (`tenant_id`, `feature_key`, `status`, `quota_json`, `valid_until` — `UNIQUE (tenant_id, feature_key)`).
   - `tenant_feature_trials` (`tenant_id`, `feature_code`, `starts_at`, `ends_at`, `converted_at` — 1 trial 14d sem tocar na assinatura ativa).

---

## 3. As 21 Novas Tabelas dos Módulos PDV (Resumo Canônico)

| Domínio | Tabelas | Chaves / Invariantes Críticas |
| :--- | :--- | :--- |
| **Infra** | `pos_terminals`, `tenant_sequences`, `idempotency_records` | `UNIQUE (tenant_id, code)` ativo; `PK (tenant_id, seq_key)` p/ senhas `#001..#999` e NFC-e; TTL 24h em `idempotency_records` (`422` se reuso com hash distinto). |
| **Catálogo** | `catalog_categories`, `catalog_products`, `catalog_modifier_groups`, `catalog_modifier_options`, `catalog_product_modifier_groups`, `inventory_movements` | `price_cents`, `ncm`/`cest`/`cfop_default`/`csosn_cst`, `loyalty_eligible`, `is_available` (Modo 86), `UNIQUE barcode/sku` ativo; `inventory_movements` append-only por delta. |
| **Caixa** | `cash_shifts`, `cash_movements` | **`UNIQUE (tenant_id, terminal_id) WHERE status IN ('open','closing')`**; `cash_movements` estritamente append-only (`opening_float`, `sale_cash_in`, `change_out`, `supply_in`, `bleed_out`, `refund_cash_out`, `closing_variance`) com `supervisor_id` obrigatório em sangria/estorno. |
| **Salão** | `dining_areas`, `dining_tables` | `status IN ('free','occupied','bill_requested','reserved','blocked')`, `current_order_id`, `version` otimista. |
| **Pedidos** | `orders`, `order_items`, `order_item_modifiers`, `order_events` | **Snapshots imutáveis** em `order_items` (preço/NCM/nome congelados na venda); `eligible_loyalty_cents`; FKs `loyalty_points_tx_id`, `cashback_lot_id`, `cashback_redemption_id`; `order_events` append-only. |
| **Pagamentos** | `sale_payments`, `sale_refunds` | **`CHECK (change_cents = tendered_cents - amount_cents)`**; `fiscal_treatment IN ('payment','discount')`; `method` inclui `'cashback'`, `'voucher_meal'`, `'pix_dynamic'`; `sale_refunds` exige `supervisor_id`. |
| **KDS** | `kds_stations`, `kds_tickets`, `kds_ticket_items` | SLA (`target_prep_seconds = 900`, `alert_prep_seconds = 1500`); índice `(tenant_id, station_id, status, fired_at ASC)`. |
| **Fiscal & Async** | `tenant_fiscal_configs`, `fiscal_documents`, `domain_outbox` | `UNIQUE (tenant_id, model, series, number)`; `domain_outbox` processada por `FOR UPDATE SKIP LOCKED` (`attempts`, `next_attempt_at`, `dead_letter`, `dedupe_key` único). |

*(Nota: todas as tabelas nascem com `ENABLE/FORCE ROW LEVEL SECURITY`, `REVOKE ALL FROM anon`, policy `app.current_tenant` para `pontus_app`, e `REVOKE DELETE` + trigger de imutabilidade em `cash_movements`, `order_events`, `sale_payments`, `sale_refunds`, `inventory_movements` e `cashback_ledger`.)*

---

## 4. Concorrência, Hierarquia de Locks e Estorno Atômico

### 4.1 Ordem Canônica de `FOR UPDATE` (Zero Deadlocks)
Toda transação multi-tabela **DEVE** travar linhas nesta ordem estrita:
`1. cash_shifts` → `2. dining_tables (id ASC)` → `3. orders (id ASC)` → `4. catalog_products (id ASC, se track_inventory)` → `5. customers` *(compatível com `cashback.service.ts:390`)*.

### 4.2 Optimistic Locking (`version`)
- **Comandos comutativos (ex.: `POST /pdv/orders/:id/items`):** lock curto + `version++`. Dois garçons lançando simultaneamente na Mesa 12 **nunca** falham por conflito.
- **Comandos de estado/destrutivos** (desconto, taxa de serviço, transferir/juntar mesas, fechar/pagar, bump KDS): exigem `expectedVersion` (`If-Match`). Em divergência → **HTTP `409 Conflict`** com snapshot atualizado.

### 4.3 Sequência ACID do Estorno de Venda Paga

```mermaid
sequenceDiagram
    autonumber
    actor Sup as Gerente (PIN)
    participant API as OrdersService.cancelPaidOrder
    participant DB as PostgreSQL (ACID tx)
    participant BRG as PdvLoyaltyBridge (InTx)
    participant OUT as domain_outbox (InTx)
    participant WRK as Outbox Worker (2-5s)
    participant EXT as SEFAZ / PSP / Notif

    Sup->>API: POST /pdv/orders/:id/cancel (Idempotency-Key, PIN, reason)
    API->>API: Valida PIN + permissao gerente/admin
    API->>DB: BEGIN (withTenantTransaction RLS)
    API->>DB: 1. Lock cash_shifts + orders + catalog_products + customers
    API->>DB: 2. INSERT sale_refunds (por sale_payment capturado)
    API->>DB: 3. Se cash: INSERT cash_movements ('refund_cash_out') no turno ATUAL
    API->>BRG: 4. Reversao Fidelidade/Cashback (mesma tx!)
    BRG->>DB: reverseCreditLotInTx + reverseRedemptionInTx (+7d) + reverseTransactionInTx
    API->>DB: 5. Restaura estoque (sale_reversal) + UPDATE orders='canceled' + order_events
    API->>OUT: 6. Enfileira fiscal.cancel_nfce (<30min) / refund_external / notif
    API->>DB: COMMIT
    API-->>Sup: 200 OK (Resumo: caixa + cashback/pontos + status fiscal async)
    WRK->>OUT: Claim FOR UPDATE SKIP LOCKED
    WRK->>EXT: Cancela NFC-e SEFAZ / Estorna Pix/TEF / Envia aviso
    WRK->>DB: Atualiza fiscal_documents.status & sale_refunds.status
```
