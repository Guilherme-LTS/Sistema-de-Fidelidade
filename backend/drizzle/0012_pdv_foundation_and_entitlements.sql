-- Migration 0012: PDV Foundation & Multi-Item Entitlements
-- Extends existing core tables (tenants, tenant_users, transactions) and adds
-- tenant_subscription_items, tenant_entitlements, tenant_feature_trials, idempotency_records.
-- Fully idempotent. Zero regressions for existing tenants (pdv_enabled = false).

-- 1. Extensions on public.tenants
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS pdv_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_service_fee_bps integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS past_due_since timestamp with time zone,
  ADD COLUMN IF NOT EXISTS fiscal_regime varchar(30),
  ADD COLUMN IF NOT EXISTS organization_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tenants_default_service_fee_bps_check'
      AND conrelid = 'public.tenants'::regclass
  ) THEN
    ALTER TABLE public.tenants
      ADD CONSTRAINT tenants_default_service_fee_bps_check
      CHECK (default_service_fee_bps >= 0 AND default_service_fee_bps <= 3000);
  END IF;
END $$;

-- 2. Extensions on public.tenant_users (expanded roles already stored as varchar)
ALTER TABLE public.tenant_users
  ADD COLUMN IF NOT EXISTS pin_hash varchar(255),
  ADD COLUMN IF NOT EXISTS max_discount_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS permissions jsonb;

ALTER TABLE public.tenant_users
  DROP CONSTRAINT IF EXISTS funcionarios_role_check;

ALTER TABLE public.tenant_users
  DROP CONSTRAINT IF EXISTS tenant_users_role_check;

ALTER TABLE public.tenant_users
  ADD CONSTRAINT tenant_users_role_check
  CHECK (role IN ('admin', 'gerente', 'operador', 'garcom', 'cozinha', 'novato'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tenant_users_max_discount_bps_check'
      AND conrelid = 'public.tenant_users'::regclass
  ) THEN
    ALTER TABLE public.tenant_users
      ADD CONSTRAINT tenant_users_max_discount_bps_check
      CHECK (max_discount_bps >= 0 AND max_discount_bps <= 10000);
  END IF;
END $$;

-- 3. Extensions on public.transactions (hardening for PDV + atomic reversal)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS amount_spent_cents integer,
  ADD COLUMN IF NOT EXISTS status varchar(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS reversed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS reversal_reason text,
  ADD COLUMN IF NOT EXISTS idempotency_key varchar(120);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'transactions_amount_spent_cents_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_amount_spent_cents_check
      CHECK (amount_spent_cents IS NULL OR amount_spent_cents >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'transactions_status_check'
      AND conrelid = 'public.transactions'::regclass
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT transactions_status_check
      CHECK (status IN ('active', 'reversed'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_transactions_tenant_ext_ref
  ON public.transactions (tenant_id, external_order_ref)
  WHERE external_order_ref IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_tenant_idemp_unique
  ON public.transactions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 4. Multi-item Stripe subscription tracking
CREATE TABLE IF NOT EXISTS public.tenant_subscription_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  stripe_subscription_item_id varchar(255) NOT NULL UNIQUE,
  stripe_price_id varchar(255) NOT NULL,
  catalog_key varchar(60) NOT NULL,
  item_type varchar(30) NOT NULL CHECK (item_type IN ('base_plan', 'addon_fiscal', 'addon_terminal', 'other')),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  "interval" varchar(20) NOT NULL DEFAULT 'month',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_subscription_items_tenant
  ON public.tenant_subscription_items (tenant_id);

-- 5. Per-tenant entitlements & quotas
CREATE TABLE IF NOT EXISTS public.tenant_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  feature_key varchar(60) NOT NULL,
  status varchar(20) NOT NULL CHECK (status IN ('active', 'trialing', 'grace_period', 'suspended', 'canceled')),
  stripe_subscription_item_id varchar(255),
  stripe_price_id varchar(255),
  quota_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  valid_until timestamp with time zone,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, feature_key)
);

CREATE INDEX IF NOT EXISTS idx_tenant_entitlements_tenant
  ON public.tenant_entitlements (tenant_id);

-- 6. In-app feature trials (1 trial per feature without altering active Stripe subscription)
CREATE TABLE IF NOT EXISTS public.tenant_feature_trials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  feature_code varchar(60) NOT NULL,
  starts_at timestamp with time zone NOT NULL DEFAULT now(),
  ends_at timestamp with time zone NOT NULL,
  converted_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, feature_code)
);

CREATE INDEX IF NOT EXISTS idx_tenant_feature_trials_tenant
  ON public.tenant_feature_trials (tenant_id);

-- 7. Generic idempotency store (TTL 24h)
CREATE TABLE IF NOT EXISTS public.idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  "key" varchar(120) NOT NULL,
  request_hash varchar(64) NOT NULL,
  response_status integer NOT NULL,
  response_body jsonb NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, "key")
);

CREATE INDEX IF NOT EXISTS idx_idempotency_records_expires_at
  ON public.idempotency_records (expires_at);

-- 8. Hardening RLS & explicit revocation of anon (Migration 0011 pattern)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'tenant_subscription_items',
    'tenant_entitlements',
    'tenant_feature_trials',
    'idempotency_records'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation_%s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation_%s" ON public.%I FOR ALL TO authenticated USING (((tenant_id)::text = ((NULLIF(current_setting(''request.jwt.claims''::text, true), ''''::text))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid)) WITH CHECK (((tenant_id)::text = ((NULLIF(current_setting(''request.jwt.claims''::text, true), ''''::text))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid))',
      tbl,
      tbl
    );
  END LOOP;
END $$;

-- 9. Grants for application role pontus_app (when present)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pontus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      public.tenant_subscription_items,
      public.tenant_entitlements,
      public.tenant_feature_trials,
      public.idempotency_records
    TO pontus_app;
  END IF;
END $$;
