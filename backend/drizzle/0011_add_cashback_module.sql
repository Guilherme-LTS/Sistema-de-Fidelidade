-- Migration 0011: Sistema de Cashback Closed-Loop Multi-Tenant (Arquitetura C)
-- Feature flags independentes em tenants (4 modos de operação) + 5 tabelas de subledger + hardening RLS.

-- 1. Feature flags independentes de módulo em tenants
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS loyalty_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cashback_enabled boolean NOT NULL DEFAULT false;

-- 2. Referência externa opcional em transactions (preparação para feat/ponto-de-venda)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS external_order_ref varchar(120);

-- 3. Tabela 1: tenant_cashback_settings (regras configuráveis por estabelecimento)
CREATE TABLE IF NOT EXISTS public.tenant_cashback_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  rate_bps integer NOT NULL DEFAULT 500 CHECK (rate_bps >= 10 AND rate_bps <= 5000),
  min_purchase_cents integer NOT NULL DEFAULT 0 CHECK (min_purchase_cents >= 0),
  grace_period_days integer NOT NULL DEFAULT 0 CHECK (grace_period_days >= 0 AND grace_period_days <= 30),
  expiration_days integer NOT NULL DEFAULT 45 CHECK (expiration_days >= 7 AND expiration_days <= 365),
  min_redemption_cents integer NOT NULL DEFAULT 100 CHECK (min_redemption_cents >= 0),
  min_order_for_redemption_cents integer NOT NULL DEFAULT 0 CHECK (min_order_for_redemption_cents >= 0),
  max_redemption_percent_bps integer NOT NULL DEFAULT 3000 CHECK (max_redemption_percent_bps >= 500 AND max_redemption_percent_bps <= 10000),
  earn_on_redemption_order varchar(20) NOT NULL DEFAULT 'net_paid_only' CHECK (earn_on_redemption_order IN ('net_paid_only', 'none')),
  hybrid_earn_mode varchar(30) NOT NULL DEFAULT 'both' CHECK (hybrid_earn_mode IN ('both', 'choose_at_checkout')),
  allow_combined_redemption boolean NOT NULL DEFAULT false,
  require_pin_above_cents integer CHECK (require_pin_above_cents IS NULL OR require_pin_above_cents > 0),
  expiring_reminder_days integer NOT NULL DEFAULT 7 CHECK (expiring_reminder_days >= 1 AND expiring_reminder_days <= 30),
  regulation_notes text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- 4. Tabela 2: cashback_lots (lotes de crédito para consumo FIFO e expiração)
CREATE TABLE IF NOT EXISTS public.cashback_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  customer_id integer NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  source varchar(30) NOT NULL DEFAULT 'purchase',
  gross_order_cents integer NOT NULL DEFAULT 0 CHECK (gross_order_cents >= 0),
  net_order_cents integer NOT NULL DEFAULT 0 CHECK (net_order_cents >= 0),
  rate_bps_applied integer NOT NULL DEFAULT 0 CHECK (rate_bps_applied >= 0),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  remaining_cents integer NOT NULL CHECK (remaining_cents >= 0 AND remaining_cents <= amount_cents),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'consumed', 'expired', 'reversed')),
  available_at timestamp with time zone NOT NULL DEFAULT now(),
  expires_at timestamp with time zone NOT NULL,
  external_order_ref varchar(120),
  idempotency_key varchar(120),
  operator_id uuid,
  metadata jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cashback_lots_fifo
  ON public.cashback_lots (tenant_id, customer_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_cashback_lots_tenant_created
  ON public.cashback_lots (tenant_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cashback_lots_tenant_idempotency_unique
  ON public.cashback_lots (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Tabela 3: cashback_redemptions (cabeçalho de resgates/abatimentos)
CREATE TABLE IF NOT EXISTS public.cashback_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  customer_id integer NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  gross_order_cents integer NOT NULL CHECK (gross_order_cents > 0),
  redeemed_cents integer NOT NULL CHECK (redeemed_cents > 0 AND redeemed_cents <= gross_order_cents),
  net_paid_cents integer NOT NULL CHECK (net_paid_cents >= 0),
  status varchar(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  external_order_ref varchar(120),
  idempotency_key varchar(120),
  operator_id uuid,
  pin_verified boolean NOT NULL DEFAULT false,
  reversed_at timestamp with time zone,
  reversal_reason text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cashback_redemptions_tenant_created
  ON public.cashback_redemptions (tenant_id, created_at);

CREATE INDEX IF NOT EXISTS idx_cashback_redemptions_customer
  ON public.cashback_redemptions (tenant_id, customer_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cashback_redemptions_tenant_idempotency_unique
  ON public.cashback_redemptions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 6. Tabela 4: cashback_redemption_items (vínculo FIFO para estorno cirúrgico)
CREATE TABLE IF NOT EXISTS public.cashback_redemption_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  redemption_id uuid NOT NULL REFERENCES public.cashback_redemptions(id) ON DELETE CASCADE,
  lot_id uuid NOT NULL REFERENCES public.cashback_lots(id) ON DELETE RESTRICT,
  deducted_cents integer NOT NULL CHECK (deducted_cents > 0),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cashback_redemption_items_redemption
  ON public.cashback_redemption_items (redemption_id);

CREATE INDEX IF NOT EXISTS idx_cashback_redemption_items_lot
  ON public.cashback_redemption_items (lot_id);

-- 7. Tabela 5: cashback_ledger (razão contábil append-only imutável)
CREATE TABLE IF NOT EXISTS public.cashback_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  customer_id integer NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  entry_type varchar(40) NOT NULL,
  delta_cents integer NOT NULL CHECK (delta_cents <> 0),
  balance_after_cents integer NOT NULL CHECK (balance_after_cents >= 0),
  lot_id uuid REFERENCES public.cashback_lots(id) ON DELETE SET NULL,
  redemption_id uuid REFERENCES public.cashback_redemptions(id) ON DELETE SET NULL,
  reason text,
  operator_id uuid,
  idempotency_key varchar(120),
  metadata jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cashback_ledger_tenant_customer_created
  ON public.cashback_ledger (tenant_id, customer_id, created_at);

CREATE INDEX IF NOT EXISTS idx_cashback_ledger_tenant_created
  ON public.cashback_ledger (tenant_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cashback_ledger_tenant_idempotency_unique
  ON public.cashback_ledger (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 8. Hardening RLS & revogação explícita de anon (padrão Migration 0010)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'tenant_cashback_settings',
    'cashback_lots',
    'cashback_redemptions',
    'cashback_redemption_items',
    'cashback_ledger'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation_%s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation_%s" ON public.%I FOR ALL TO authenticated USING (((tenant_id)::text = ((current_setting(''request.jwt.claims''::text, true))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid)) WITH CHECK (((tenant_id)::text = ((current_setting(''request.jwt.claims''::text, true))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid))',
      tbl,
      tbl
    );
  END LOOP;
END $$;

-- 9. Grants para role de aplicação pontus_app (quando existir)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pontus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      public.tenant_cashback_settings,
      public.cashback_lots,
      public.cashback_redemptions,
      public.cashback_redemption_items,
      public.cashback_ledger
    TO pontus_app;
  END IF;
END $$;
