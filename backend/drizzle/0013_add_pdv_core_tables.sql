-- Migration 0013: Pontus PDV Core Tables (21 tables)
-- Monetary values in integer centavos BRL, rates in bps, quantities in quantity_millis (bigint).
-- Fully idempotent with RLS hardening and anon revocation matching Migration 0011.

-- 1. pos_terminals
CREATE TABLE IF NOT EXISTS public.pos_terminals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code varchar(30) NOT NULL,
  name varchar(80) NOT NULL,
  terminal_type varchar(20) NOT NULL DEFAULT 'counter' CHECK (terminal_type IN ('counter', 'waiter_mobile', 'kds_screen', 'totem')),
  device_fingerprint varchar(128),
  printer_config jsonb,
  is_active boolean NOT NULL DEFAULT true,
  last_seen_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_terminals_tenant_code_active
  ON public.pos_terminals (tenant_id, code)
  WHERE deleted_at IS NULL;

-- 2. tenant_sequences (atomic counters for order numbers, etc.)
CREATE TABLE IF NOT EXISTS public.tenant_sequences (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  seq_key varchar(60) NOT NULL,
  current_value bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, seq_key)
);

-- 3. kds_stations
CREATE TABLE IF NOT EXISTS public.kds_stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  slug varchar(60) NOT NULL,
  target_prep_seconds integer NOT NULL DEFAULT 900 CHECK (target_prep_seconds > 0),
  alert_prep_seconds integer NOT NULL DEFAULT 1500 CHECK (alert_prep_seconds > 0),
  printer_config jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_kds_stations_tenant_slug_active
  ON public.kds_stations (tenant_id, slug)
  WHERE deleted_at IS NULL;

-- 4. catalog_categories
CREATE TABLE IF NOT EXISTS public.catalog_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  color varchar(20),
  kds_station_id uuid REFERENCES public.kds_stations(id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

CREATE INDEX IF NOT EXISTS idx_catalog_categories_tenant_sort
  ON public.catalog_categories (tenant_id, sort_order)
  WHERE deleted_at IS NULL;

-- 5. catalog_products
CREATE TABLE IF NOT EXISTS public.catalog_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.catalog_categories(id) ON DELETE SET NULL,
  sku varchar(60),
  barcode varchar(60),
  name varchar(120) NOT NULL,
  short_name varchar(40),
  description text,
  image_url text,
  unit varchar(10) NOT NULL DEFAULT 'UN' CHECK (unit IN ('UN', 'KG', 'G', 'L', 'ML')),
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  cost_cents integer CHECK (cost_cents IS NULL OR cost_cents >= 0),
  ncm varchar(10),
  cest varchar(10),
  cfop_default varchar(6) NOT NULL DEFAULT '5102',
  csosn_cst varchar(6) NOT NULL DEFAULT '102',
  origin_code smallint NOT NULL DEFAULT 0,
  tax_rules jsonb,
  track_inventory boolean NOT NULL DEFAULT false,
  stock_quantity_millis bigint NOT NULL DEFAULT 0,
  min_stock_millis bigint NOT NULL DEFAULT 0,
  loyalty_eligible boolean NOT NULL DEFAULT true,
  is_alcoholic boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_available boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_products_tenant_barcode_active
  ON public.catalog_products (tenant_id, barcode)
  WHERE barcode IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_products_tenant_sku_active
  ON public.catalog_products (tenant_id, sku)
  WHERE sku IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_products_tenant_category
  ON public.catalog_products (tenant_id, category_id, sort_order)
  WHERE deleted_at IS NULL;

-- 6. catalog_modifier_groups
CREATE TABLE IF NOT EXISTS public.catalog_modifier_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  min_select integer NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select integer NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  allow_repeat boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

-- 7. catalog_modifier_options
CREATE TABLE IF NOT EXISTS public.catalog_modifier_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.catalog_modifier_groups(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  price_delta_cents integer NOT NULL DEFAULT 0,
  linked_product_id uuid REFERENCES public.catalog_products(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_available boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_catalog_modifier_options_group
  ON public.catalog_modifier_options (group_id, sort_order);

-- 8. catalog_product_modifier_groups
CREATE TABLE IF NOT EXISTS public.catalog_product_modifier_groups (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.catalog_products(id) ON DELETE CASCADE,
  modifier_group_id uuid NOT NULL REFERENCES public.catalog_modifier_groups(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, modifier_group_id)
);

-- 9. dining_areas
CREATE TABLE IF NOT EXISTS public.dining_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

-- 10. dining_tables
CREATE TABLE IF NOT EXISTS public.dining_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  area_id uuid REFERENCES public.dining_areas(id) ON DELETE SET NULL,
  code varchar(20) NOT NULL,
  label varchar(60),
  capacity integer NOT NULL DEFAULT 4 CHECK (capacity >= 1),
  status varchar(20) NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'occupied', 'bill_requested', 'reserved', 'blocked')),
  current_order_id uuid,
  pos_x integer NOT NULL DEFAULT 0,
  pos_y integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  deleted_at timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dining_tables_tenant_code_active
  ON public.dining_tables (tenant_id, code)
  WHERE deleted_at IS NULL;

-- 11. cash_shifts
CREATE TABLE IF NOT EXISTS public.cash_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  terminal_id uuid NOT NULL REFERENCES public.pos_terminals(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL,
  closed_by uuid,
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closing', 'closed')),
  opening_float_cents integer NOT NULL CHECK (opening_float_cents >= 0),
  expected_cash_cents integer NOT NULL DEFAULT 0,
  counted_cash_cents integer,
  variance_cents integer,
  closing_totals_by_method jsonb,
  closing_declared_by_method jsonb,
  bleed_alert_limit_cents integer,
  notes text,
  version integer NOT NULL DEFAULT 1,
  opened_at timestamp with time zone NOT NULL DEFAULT now(),
  closed_at timestamp with time zone
);

-- CRITICAL invariant: at most one open/closing shift per terminal per tenant
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_shifts_one_open_per_terminal
  ON public.cash_shifts (tenant_id, terminal_id)
  WHERE status IN ('open', 'closing');

CREATE INDEX IF NOT EXISTS idx_cash_shifts_tenant_opened
  ON public.cash_shifts (tenant_id, opened_at);

-- 12. orders
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_number integer NOT NULL,
  channel varchar(20) NOT NULL CHECK (channel IN ('counter', 'table', 'comanda', 'takeout', 'delivery')),
  table_id uuid REFERENCES public.dining_tables(id) ON DELETE SET NULL,
  comanda_code varchar(30),
  guest_count smallint NOT NULL DEFAULT 1 CHECK (guest_count >= 1),
  customer_label varchar(80),
  delivery_info jsonb,
  terminal_id uuid REFERENCES public.pos_terminals(id) ON DELETE SET NULL,
  cash_shift_id uuid REFERENCES public.cash_shifts(id) ON DELETE SET NULL,
  customer_id integer REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_document_snapshot varchar(14),
  customer_name_snapshot varchar(120),
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_paid', 'paid', 'canceled', 'refunded')),
  delivery_status varchar(30),
  subtotal_cents integer NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  discount_cents integer NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  discount_reason text,
  discount_approved_by uuid,
  service_fee_bps integer NOT NULL DEFAULT 0 CHECK (service_fee_bps >= 0 AND service_fee_bps <= 3000),
  service_fee_cents integer NOT NULL DEFAULT 0 CHECK (service_fee_cents >= 0),
  delivery_fee_cents integer NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
  total_cents integer NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  paid_cents integer NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  change_cents integer NOT NULL DEFAULT 0 CHECK (change_cents >= 0),
  eligible_loyalty_cents integer NOT NULL DEFAULT 0 CHECK (eligible_loyalty_cents >= 0),
  loyalty_points_tx_id integer REFERENCES public.transactions(id) ON DELETE SET NULL,
  cashback_lot_id uuid REFERENCES public.cashback_lots(id) ON DELETE SET NULL,
  cashback_redemption_id uuid REFERENCES public.cashback_redemptions(id) ON DELETE SET NULL,
  notes text,
  opened_by uuid NOT NULL,
  closed_by uuid,
  canceled_by uuid,
  cancel_reason text,
  idempotency_key varchar(120),
  version integer NOT NULL DEFAULT 1,
  pre_bill_print_count integer NOT NULL DEFAULT 0,
  opened_at timestamp with time zone NOT NULL DEFAULT now(),
  closed_at timestamp with time zone,
  canceled_at timestamp with time zone,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_tenant_idemp_unique
  ON public.orders (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_tenant_open_comanda_unique
  ON public.orders (tenant_id, comanda_code)
  WHERE comanda_code IS NOT NULL AND status IN ('open', 'partially_paid');

CREATE INDEX IF NOT EXISTS idx_orders_tenant_status_opened
  ON public.orders (tenant_id, status, opened_at);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_table_status
  ON public.orders (tenant_id, table_id, status)
  WHERE table_id IS NOT NULL;

-- 13. inventory_movements (append-only)
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.catalog_products(id) ON DELETE RESTRICT,
  order_id uuid,
  delta_millis bigint NOT NULL CHECK (delta_millis <> 0),
  balance_after_millis bigint NOT NULL,
  reason varchar(30) NOT NULL CHECK (reason IN ('sale', 'sale_reversal', 'restock', 'waste', 'audit_adjust')),
  operator_id uuid,
  notes text,
  idempotency_key varchar(120),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_tenant_idemp_unique
  ON public.inventory_movements (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_movements_tenant_product_created
  ON public.inventory_movements (tenant_id, product_id, created_at);

-- 14. order_items (immutable product snapshots)
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.catalog_products(id) ON DELETE SET NULL,
  kds_station_id uuid REFERENCES public.kds_stations(id) ON DELETE SET NULL,
  product_name_snapshot varchar(120) NOT NULL,
  sku_snapshot varchar(60),
  ncm_snapshot varchar(10),
  cfop_snapshot varchar(6),
  csosn_snapshot varchar(6),
  unit_snapshot varchar(10) NOT NULL DEFAULT 'UN',
  unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
  quantity_millis integer NOT NULL CHECK (quantity_millis > 0),
  modifiers_total_cents integer NOT NULL DEFAULT 0,
  discount_cents integer NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  line_total_cents integer NOT NULL CHECK (line_total_cents >= 0),
  loyalty_eligible boolean NOT NULL DEFAULT true,
  is_alcoholic boolean NOT NULL DEFAULT false,
  notes text,
  seat_label varchar(20),
  kds_status varchar(20) NOT NULL DEFAULT 'pending' CHECK (kds_status IN ('pending', 'sent', 'preparing', 'ready', 'served', 'canceled')),
  was_produced boolean NOT NULL DEFAULT false,
  added_by uuid NOT NULL,
  canceled_by uuid,
  cancel_reason text,
  canceled_at timestamp with time zone,
  idempotency_key varchar(120),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  sent_to_kds_at timestamp with time zone,
  ready_at timestamp with time zone
);

CREATE INDEX IF NOT EXISTS idx_order_items_order
  ON public.order_items (order_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_order_items_tenant_idemp_unique
  ON public.order_items (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 15. order_item_modifiers
CREATE TABLE IF NOT EXISTS public.order_item_modifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  modifier_option_id uuid,
  name_snapshot varchar(80) NOT NULL,
  price_delta_cents integer NOT NULL DEFAULT 0,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1)
);

CREATE INDEX IF NOT EXISTS idx_order_item_modifiers_item
  ON public.order_item_modifiers (order_item_id);

-- 16. order_events (append-only audit trail)
CREATE TABLE IF NOT EXISTS public.order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type varchar(40) NOT NULL,
  actor_id uuid NOT NULL,
  supervisor_id uuid,
  terminal_id uuid,
  payload jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_events_order_created
  ON public.order_events (order_id, created_at);

-- 17. sale_payments
CREATE TABLE IF NOT EXISTS public.sale_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  cash_shift_id uuid NOT NULL REFERENCES public.cash_shifts(id) ON DELETE RESTRICT,
  method varchar(30) NOT NULL CHECK (method IN ('cash', 'pix_static', 'pix_dynamic', 'credit_card', 'debit_card', 'voucher_meal', 'cashback', 'store_credit', 'other')),
  status varchar(20) NOT NULL DEFAULT 'captured' CHECK (status IN ('pending', 'authorized', 'captured', 'failed', 'voided', 'refunded')),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  tendered_cents integer NOT NULL CHECK (tendered_cents >= amount_cents),
  change_cents integer NOT NULL CHECK (change_cents = tendered_cents - amount_cents),
  fiscal_treatment varchar(20) NOT NULL DEFAULT 'payment' CHECK (fiscal_treatment IN ('payment', 'discount')),
  card_brand varchar(30),
  installments integer NOT NULL DEFAULT 1 CHECK (installments >= 1),
  nsu varchar(60),
  auth_code varchar(60),
  acquirer varchar(40),
  provider_ref varchar(120),
  cashback_redemption_id uuid REFERENCES public.cashback_redemptions(id) ON DELETE SET NULL,
  operator_id uuid NOT NULL,
  idempotency_key varchar(120),
  paid_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sale_payments_tenant_idemp_unique
  ON public.sale_payments (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sale_payments_order
  ON public.sale_payments (order_id);

CREATE INDEX IF NOT EXISTS idx_sale_payments_shift
  ON public.sale_payments (cash_shift_id);

-- 18. sale_refunds
CREATE TABLE IF NOT EXISTS public.sale_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_id uuid NOT NULL REFERENCES public.sale_payments(id) ON DELETE RESTRICT,
  cash_shift_id uuid REFERENCES public.cash_shifts(id) ON DELETE SET NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  refund_method varchar(30) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed', 'manual_required')),
  reason text NOT NULL,
  provider_refund_ref varchar(120),
  operator_id uuid NOT NULL,
  supervisor_id uuid NOT NULL,
  idempotency_key varchar(120),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  completed_at timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sale_refunds_tenant_idemp_unique
  ON public.sale_refunds (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sale_refunds_order
  ON public.sale_refunds (order_id);

-- 19. cash_movements (append-only)
CREATE TABLE IF NOT EXISTS public.cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  cash_shift_id uuid NOT NULL REFERENCES public.cash_shifts(id) ON DELETE RESTRICT,
  order_id uuid,
  payment_id uuid,
  refund_id uuid,
  type varchar(30) NOT NULL CHECK (type IN ('opening_float', 'sale_cash_in', 'change_out', 'supply_in', 'bleed_out', 'expense_out', 'refund_cash_out', 'closing_variance')),
  amount_cents integer NOT NULL CHECK (amount_cents <> 0),
  balance_after_cents integer NOT NULL,
  reason text,
  operator_id uuid NOT NULL,
  supervisor_id uuid,
  idempotency_key varchar(120),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_movements_tenant_idemp_unique
  ON public.cash_movements (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cash_movements_shift_created
  ON public.cash_movements (cash_shift_id, created_at);

-- 20. kds_tickets
CREATE TABLE IF NOT EXISTS public.kds_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  station_id uuid NOT NULL REFERENCES public.kds_stations(id) ON DELETE RESTRICT,
  order_number_snapshot integer NOT NULL,
  channel_snapshot varchar(20) NOT NULL,
  table_label_snapshot varchar(40),
  customer_label_snapshot varchar(80),
  status varchar(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'in_progress', 'ready', 'bumped', 'canceled')),
  priority smallint NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  fired_at timestamp with time zone NOT NULL DEFAULT now(),
  started_at timestamp with time zone,
  ready_at timestamp with time zone,
  bumped_at timestamp with time zone
);

CREATE INDEX IF NOT EXISTS idx_kds_tickets_station_status_fired
  ON public.kds_tickets (tenant_id, station_id, status, fired_at ASC);

-- 21. kds_ticket_items
CREATE TABLE IF NOT EXISTS public.kds_ticket_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL REFERENCES public.kds_tickets(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  status varchar(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'in_progress', 'ready', 'bumped', 'canceled'))
);

CREATE INDEX IF NOT EXISTS idx_kds_ticket_items_ticket
  ON public.kds_ticket_items (ticket_id);

-- 22. Hardening RLS & explicit revocation of anon for ALL 21 PDV tables
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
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

-- 23. Grants for application role pontus_app (when present)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pontus_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      public.pos_terminals,
      public.tenant_sequences,
      public.kds_stations,
      public.catalog_categories,
      public.catalog_products,
      public.catalog_modifier_groups,
      public.catalog_modifier_options,
      public.catalog_product_modifier_groups,
      public.inventory_movements,
      public.cash_shifts,
      public.cash_movements,
      public.dining_areas,
      public.dining_tables,
      public.orders,
      public.order_items,
      public.order_item_modifiers,
      public.order_events,
      public.sale_payments,
      public.sale_refunds,
      public.kds_tickets,
      public.kds_ticket_items
    TO pontus_app;
  END IF;
END $$;
