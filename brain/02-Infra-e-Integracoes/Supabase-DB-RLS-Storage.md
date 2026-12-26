---
title: Supabase — Banco de Dados, RLS, Auth e Storage
tags:
  - pontus
  - infra
  - supabase
  - database
  - rls
updated: 2026-12-26
summary: Arquitetura completa do Supabase no Pontus — conexões 6543 vs 5432, schema de 53 tabelas (incluindo Cashback `0011` e PDV `0012`/`0013`/`0014`), status real do RLS e buckets de storage.
---

# 🗄️ Supabase — Banco de Dados, RLS, Auth e Storage

Relacionado: [[00-INDEX]] | [[01-Arquitetura/Stack-e-Ambientes]] | [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]]

## 1. Conexões com o PostgreSQL (`backend/src/infra/database/db.ts`)

O backend instancia dois pools do `node-postgres` (`pg`) com Drizzle ORM:
1. **`db` (`DATABASE_URL` — Porta `6543`, Transaction Pooler)**:
   - Pool padrão utilizado pela maioria dos serviços e rotas administrativas/públicas.
2. **`appDb` (`APP_DATABASE_URL` — Porta `5432`, Direct Connection)**:
   - Usado para migrations do Drizzle (`drizzle.config.ts`) e pelo helper `withTenantTransaction` (`backend/src/infra/database/rls.ts`).

---

## 2. Schema Completo (`backend/src/infra/database/schema.ts`)

Total de **53 tabelas** (28 do core/cashback + **25 novas tabelas** das migrations `0012_pdv_foundation_and_entitlements.sql`, `0013_add_pdv_core_tables.sql` e `0014_fix_pin_hash_and_rls_policies.sql`):

### Núcleo B2B (Restaurantes & Equipe)
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `tenants` | `id` (`uuid`) | `name`, `slug` (único), `trading_name`, `document`, `phone`, `email`, endereço + `latitude`/`longitude`, `logo_url`, `regulation_notes`, `point_name` (nome customizado da moeda, ex: "Pontus"), `points_conversion_real` (default `1.00`), `loyalty_grace_period_days` (default `0`), `loyalty_expiration_days` (default `90`), **`loyalty_enabled`** (default `true`), **`cashback_enabled`** (default `false`), `business_hours` (jsonb), `social_links` (jsonb), campos de billing Stripe (`stripe_customer_id`, `stripe_subscription_id`, `subscription_status` default `'trialing'`, `subscription_current_period_end` default `now() + 14 days`). |
| `tenant_users` | `id` (`uuid`) | Vínculo funcionário ↔ restaurante: `tenant_id` (FK cascade), `user_id` (FK `auth.users.id`), `name`, `phone`, `role` (`admin` \| `operador` \| `novato`), `is_active`, `status` (`active` \| `pending` \| `declined`), `deleted_at` (soft delete). |
| `invitations` | `id` (`uuid`) | Convites de equipe: `tenant_id`, `email`, `role`, `token` (`uuid` único), `status` (`pending` \| `accepted` \| `expired` \| `revoked`), `expires_at`. |

### Núcleo B2C e Fidelidade (Consumidores, Pontos e Resgates)
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `consumer_profiles` | `id` (`uuid`) | **Perfil global do consumidor na plataforma**: `document` (CPF único de 11 dígitos), `auth_user_id` (FK `auth.users.id`), `name`, `phone`, `contact_email` (verificado por OTP sem senha), `email_verified_at`, `phone_verified_at`, `email_opt_in`, `whatsapp_opt_in`, `whatsapp_opt_in_at`, `sms_opt_in`, `lgpd_consent`, `consent_date`, `consent_ip`, `consent_user_agent`, `consent_operator_id`. |
| `customers` | `id` (`serial`) | **Vínculo local do consumidor com um restaurante específico**: `tenant_id`, `consumer_profile_id` (FK `consumer_profiles.id`), `deleted_at`. Índice único parcial `idx_customers_tenant_consumer_unique` onde `deleted_at IS NULL`. |
| `transactions` | `id` (`serial`) | Lançamento de pontos: `customer_id`, `tenant_id`, `operator_id`, `amount_spent` (numeric), `points_earned`, `remaining_points` (saldo restante deste lote para FIFO), `source` (`purchase` \| `bonus_email` \| `bonus_phone` \| `bonus_review` \| `manual`), `available_at`, `expires_at`, **`external_order_ref`** (`varchar(120)` para futura integração com PDV). |
| `rewards` | `id` (`serial`) | Catálogo de prêmios do tenant: `tenant_id`, `name`, `description`, `image_url`, `points_cost`, `is_active`, `deleted_at`. |
| `redemptions` | `id` (`serial`) | Cabeçalho de resgate: `customer_id`, `reward_id`, `points_spent`, `operator_id`, `tenant_id`. |
| `redemption_items` | `id` (`serial`) | **Ledger FIFO de resgate**: `redemption_id`, `transaction_id`, `points_deducted` (rastreia de qual transação vieram os pontos gastos). |
| `expirations` | `id` (`serial`) | Cabeçalho de expiração automática: `customer_id`, `tenant_id`, `points_expired`. |
| `expiration_items` | `id` (`serial`) | **Ledger de expiração**: `expiration_id`, `transaction_id`, `points_deducted`. |

### Auditoria e Billing
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `audit_logs` | `id` (`serial`) | `tenant_id`, `operator_id`, `action` (`ADD_POINTS`, `REDEEM_REWARD`, `POINTS_EXPIRED`, `UPDATE_PASSWORD`, etc.), `entity_type`, `entity_id`, `metadata` (JSON text), `status` (`SUCESSO`/`FALHA`), `ip_address`. |
| `stripe_webhook_events` | `id` (`varchar`) | ID do evento Stripe (`evt_...`) e `processed_at` — garante idempotência de webhooks. |
| `stripe_invoices` | `id` (`varchar`) | Espelho local das faturas (`in_...`): `tenant_id`, `amount` (em centavos), `status`, `pdf_url`, `receipt_url`, `created_at`. |

### Notificações Personalizadas (`0007_add_notifications_system.sql`)
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `tenant_notification_settings` | `id` (`uuid`) | 1:1 com `tenants`: toggles in-app/e-mail e templates customizáveis para 4 gatilhos (`points_earned`, `reward_unlocked`, `reward_redeemed`, `points_expiring` + `points_expiring_days_before`). |
| `consumer_notification_preferences` | `id` (`uuid`) | 1:1 com `consumer_profiles`: opt-in/opt-out LGPD (`in_app_enabled`, `email_points_earned`, `email_reward_unlocked`, `email_reward_redeemed`, `email_points_expiring`, `email_promotions`). |
| `notification_campaigns` | `id` (`uuid`) | Campanhas manuais B2B segmentadas (`all`, `with_points`, `active_30d`, `inactive_30d`), contadores de envio (`recipients_count`, `in_app_sent_count`, `email_sent_count`). |
| `notifications` | `id` (`uuid`) | Inbox in-app do consumidor com `is_read`, `read_at`, `metadata` (jsonb) e índice único parcial `(consumer_profile_id, dedupe_key)` para idempotência. |

### Captação de Leads, Bônus Configuráveis e Avaliações (`0008_add_lead_capture_and_bonus.sql`)
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `tenant_bonus_settings` | `id` (`uuid`) | Regras por restaurante (`email_capture_enabled`/`bonus_points`, `phone_capture_enabled`/`bonus_points`, `review_capture_enabled`/`bonus_points`, `review_cooldown_days`, `require_purchase_before_bonus`). |
| `customer_bonus_claims` | `id` (`uuid`) | Idempotência transacional de bônus (`email_verified`, `phone_verified`, `review_submitted`) com índice único parcial em `(tenant_id, consumer_profile_id, bonus_type)` para e-mail/telefone. |
| `contact_verifications` | `id` (`uuid`) | Tokens OTP 6 dígitos (hash SHA-256) com `attempts`, `max_attempts`, `expires_at` e `consumed_at` (RLS habilitado). |
| `tenant_reviews` | `id` (`uuid`) | Avaliações 1–5 estrelas via QR Code / Tag NFC na mesa com comentário opcional e bônus creditado. |

### Fila Outbox Multi-Canal (`0009_add_notification_outbox.sql`)
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `notification_outbox` | `id` (`uuid`) | Fila transacional persistente (`channel`: `email` \| `whatsapp` \| `sms`, `status`: `pending` \| `processing` \| `sent` \| `dead_letter`, `attempts`, `max_attempts`, `next_attempt_at`, `locked_at`, `provider_message_id`, `dedupe_key` único parcial) consumida com `FOR UPDATE SKIP LOCKED`. |

### Cashback Closed-Loop Multi-Tenant (`0011_add_cashback_module.sql`)
| Tabela | PK | Campos-Chave e Regras |
| :--- | :--- | :--- |
| `tenant_cashback_settings` | `id` (`uuid`) | 1:1 com `tenants`: `rate_bps` (default `500` = 5%), `min_purchase_cents`, `grace_period_days`, `expiration_days` (default `45`), `min_redemption_cents` (`100`), `min_order_for_redemption_cents`, `max_redemption_percent_bps` (`3000` = 30%), `earn_on_redemption_order` (`net_paid_only` \| `none`), `hybrid_earn_mode` (`both` \| `choose_at_checkout`), `allow_combined_redemption`, `require_pin_above_cents`, `expiring_reminder_days`, `regulation_notes`. |
| `cashback_lots` | `id` (`uuid`) | Lotes de crédito em centavos inteiros BRL para consumo FIFO e expiração: `amount_cents`, `remaining_cents`, `gross_order_cents`, `net_order_cents`, `rate_bps_applied`, `status` (`active` \| `consumed` \| `expired` \| `reversed`), `available_at`, `expires_at`, `external_order_ref`, `idempotency_key` único parcial por tenant. |
| `cashback_redemptions` | `id` (`uuid`) | Cabeçalho de abatimentos: `gross_order_cents`, `redeemed_cents`, `net_paid_cents`, `status` (`completed` \| `reversed`), `pin_verified`, `reversed_at`, `reversal_reason`, `external_order_ref`, `idempotency_key` único parcial por tenant. |
| `cashback_redemption_items` | `id` (`uuid`) | Vínculo FIFO (`redemption_id` → `lot_id`, `deducted_cents`) que viabiliza estorno cirúrgico devolvendo centavos aos lotes originais. |
| `cashback_ledger` | `id` (`uuid`) | Razão contábil append-only imutável (`entry_type`, `delta_cents`, `balance_after_cents >= 0`, `lot_id`, `redemption_id`, `reason`, `metadata`, `idempotency_key` único parcial). |

> Todas as 5 tabelas de cashback nasceram com **RLS habilitado**, `REVOKE ALL FROM anon`, policy `tenant_isolation_*` restrita a `authenticated` (validado via PostgREST `HEAD` retornando HTTP `401`).

### Fundação PDV & Módulo PDV Core (`0012`, `0013`, `0014`)
- **Extensões no core (`0012` + `0014`)**: `tenants` (`pdv_enabled`, `default_service_fee_bps`, `past_due_since`, `fiscal_regime`, `organization_id`), `tenant_users` (`pin_hash varchar(255)`, `max_discount_bps`, `permissions`, CHECK constraint `tenant_users_role_check` substituindo a legada `funcionarios_role_check`), `transactions` (`amount_spent_cents`, `status`, `reversed_at`, `reversal_reason`, `idempotency_key`).
- **4 tabelas de fundação (`0012`)**: `tenant_subscription_items`, `tenant_entitlements`, `tenant_feature_trials`, `idempotency_records`.
- **21 tabelas PDV (`0013`)** — 100% em centavos BRL, `bps` e `quantity_millis`: `pos_terminals`, `tenant_sequences`, `kds_stations`, `catalog_categories`, `catalog_products`, `catalog_modifier_groups`, `catalog_modifier_options`, `catalog_product_modifier_groups`, `inventory_movements`, `cash_shifts` (índice parcial único `idx_cash_shifts_one_open_per_terminal`), `cash_movements`, `dining_areas`, `dining_tables`, `orders`, `order_items`, `order_item_modifiers`, `order_events`, `sale_payments` (`CHECK (change_cents = tendered_cents - amount_cents)`), `sale_refunds`, `kds_tickets`, `kds_ticket_items`.
- **Hardening RLS (`0014`)**: todas as 25 tabelas possuem RLS ativo, `REVOKE ALL FROM anon` e policy `tenant_isolation_*` com `NULLIF(current_setting('request.jwt.claims', true), '')::json` (validado em teste **REAL** `NOBYPASSRLS` em `backend/tests/integration/pdv-rls-isolation.test.ts`!).

---

## 3. Isolamento Multi-Tenant e Status do RLS

1. **Filtro explícito na aplicação (Ativo em todos os módulos)**:
   - Todas as queries de `dashboard`, `clientes`, `transacoes`, `recompensas`, `resgates`, `auditoria`, `usuarios` e `configuracoes` filtram explicitamente por `eq(tabela.tenantId, user.tenantId)`.
2. **Políticas RLS no Postgres (`backend/src/infra/database/rls.ts` e `drizzle/0006_*.sql`)**:
   - Existe o helper `withTenantTransaction`, que executa `set_config('request.jwt.claims', ...)` e `set_config('app.current_tenant', tenantId, true)`.
   - **⚠️ Ponto de Atenção (documentado nas auditorias)**: Em produção/dev atual, `DATABASE_URL` conecta com o usuário `postgres` (`rolbypassrls = true`), que ignora RLS por padrão no PostgreSQL, e os módulos chamam `db` diretamente em vez de `withTenantTransaction`. Portanto, a segurança multi-tenant hoje depende **100% dos filtros `WHERE tenant_id = ...` no código**. Veja [[05-Operacao/Dividas-Tecnicas-e-Auditorias]].

3. **Hardening RLS (`backend/drizzle/0010_hardening_rls_and_cleanup.sql`)**:
   - Removida a policy legada permissiva `"consumer_profile_isolation"` (`qual = true`) de `consumer_profiles`, revogado acesso direto do role `anon`, policies de tenant restritas a `authenticated` e adicionadas policies de auto-acesso (`auth.uid() = auth_user_id`).
   - Habilitado RLS em `public._migrations` e revogados privilégios de `anon` e `authenticated`.
   - Telefones salvos como string vazia (`""`) normalizados para `NULL` (mantendo consistência entre SQL e JS).

---

## 4. Supabase Storage (`storage-rls.sql` e `storage.gateway.ts`)

- O upload é feito pelo backend via `storageGateway.uploadFile(bucket, path, file, contentType)` usando `SUPABASE_SECRET_KEY` e `upsert: true`.
- **Buckets configurados**:
  - `tenant-logos`: Logos dos restaurantes.
  - `tenant-rewards`: Fotos das recompensas/prêmios.
- **Políticas de Storage (`storage.objects`)**:
  - `SELECT`: liberado para `public` (necessário para exibir imagens no app/landing e permitir `upsert`).
  - `INSERT`, `UPDATE`, `DELETE`: liberados para `authenticated`.
