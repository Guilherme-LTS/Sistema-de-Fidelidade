-- Migration 0014: Hardening pós-QA do PDV
-- 1. [P0] Aumenta tenant_users.pin_hash de varchar(128) para varchar(255) (hashPin scrypt gera 161 chars)
-- 2. [P0] Atualiza CHECK constraint legada funcionarios_role_check para incluir gerente/garcom/cozinha
-- 3. [P1] Envolve request.jwt.claims em NULLIF(..., '') nas policies RLS das 25 novas tabelas PDV/fundação

ALTER TABLE public.tenant_users
  ALTER COLUMN pin_hash TYPE varchar(255);

ALTER TABLE public.tenant_users
  DROP CONSTRAINT IF EXISTS funcionarios_role_check;

ALTER TABLE public.tenant_users
  DROP CONSTRAINT IF EXISTS tenant_users_role_check;

ALTER TABLE public.tenant_users
  ADD CONSTRAINT tenant_users_role_check
  CHECK (role IN ('admin', 'gerente', 'operador', 'garcom', 'cozinha', 'novato'));

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'tenant_subscription_items',
    'tenant_entitlements',
    'tenant_feature_trials',
    'idempotency_records',
    'pos_terminals',
    'tenant_sequences',
    'kds_stations',
    'catalog_categories',
    'catalog_products',
    'catalog_modifier_groups',
    'catalog_modifier_options',
    'catalog_product_modifier_groups',
    'inventory_movements',
    'cash_shifts',
    'cash_movements',
    'dining_areas',
    'dining_tables',
    'orders',
    'order_items',
    'order_item_modifiers',
    'order_events',
    'sale_payments',
    'sale_refunds',
    'kds_tickets',
    'kds_ticket_items'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation_%s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation_%s" ON public.%I FOR ALL TO authenticated USING (((tenant_id)::text = ((NULLIF(current_setting(''request.jwt.claims''::text, true), ''''::text))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid)) WITH CHECK (((tenant_id)::text = ((NULLIF(current_setting(''request.jwt.claims''::text, true), ''''::text))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid))',
      tbl,
      tbl
    );
  END LOOP;
END $$;
