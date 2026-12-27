-- Migration 0016: P1 RLS & Ledger Immutability Hardening
-- 1. Torna ledgers/eventos imutáveis para roles de aplicação (append-only)
-- 2. Impede DELETE em pagamentos e estornos de venda
-- 3. Garante que pontus_app herde authenticated e respeite as mesmas restrições
-- 4. Envolve request.jwt.claims em NULLIF(..., '') nas 5 policies RLS de cashback (Migration 0011)

REVOKE UPDATE, DELETE ON TABLE
  public.cash_movements,
  public.inventory_movements,
  public.order_events,
  public.cashback_ledger
FROM authenticated;

REVOKE DELETE ON TABLE
  public.sale_payments,
  public.sale_refunds
FROM authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pontus_app') THEN
    REVOKE UPDATE, DELETE ON TABLE
      public.cash_movements,
      public.inventory_movements,
      public.order_events,
      public.cashback_ledger
    FROM pontus_app;

    REVOKE DELETE ON TABLE
      public.sale_payments,
      public.sale_refunds
    FROM pontus_app;

    GRANT authenticated TO pontus_app;
  END IF;
END $$;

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
    EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation_%s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_isolation_%s" ON public.%I FOR ALL TO authenticated USING (((tenant_id)::text = ((NULLIF(current_setting(''request.jwt.claims''::text, true), ''''::text))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid)) WITH CHECK (((tenant_id)::text = ((NULLIF(current_setting(''request.jwt.claims''::text, true), ''''::text))::json ->> ''tenant_id''::text)) OR (tenant_id = (NULLIF(current_setting(''app.current_tenant''::text, true), ''''::text))::uuid))',
      tbl,
      tbl
    );
  END LOOP;
END $$;
