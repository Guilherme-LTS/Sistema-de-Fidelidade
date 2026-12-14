-- Migration 0008: Captação de Leads Sem Atrito, Pontos Bônus Configuráveis e Avaliações QR/NFC

-- 1. Campos de contato verificado e opt-ins LGPD em consumer_profiles
ALTER TABLE "consumer_profiles"
  ADD COLUMN IF NOT EXISTS "contact_email" varchar(255),
  ADD COLUMN IF NOT EXISTS "email_verified_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "phone_verified_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "email_opt_in" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "whatsapp_opt_in" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "whatsapp_opt_in_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "sms_opt_in" boolean DEFAULT false NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_consumer_profiles_contact_email"
  ON "consumer_profiles" ("contact_email")
  WHERE "contact_email" IS NOT NULL;

-- 2. Origem do lançamento de pontos em transactions
ALTER TABLE "transactions"
  ADD COLUMN IF NOT EXISTS "source" varchar(40) DEFAULT 'purchase' NOT NULL;

-- 3. Configurações de bônus por restaurante
CREATE TABLE IF NOT EXISTS "tenant_bonus_settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL UNIQUE REFERENCES "tenants"("id") ON DELETE CASCADE,
  "email_capture_enabled" boolean DEFAULT false NOT NULL,
  "email_capture_bonus_points" integer DEFAULT 10 NOT NULL,
  "phone_capture_enabled" boolean DEFAULT false NOT NULL,
  "phone_capture_bonus_points" integer DEFAULT 10 NOT NULL,
  "review_capture_enabled" boolean DEFAULT false NOT NULL,
  "review_capture_bonus_points" integer DEFAULT 5 NOT NULL,
  "review_cooldown_days" integer DEFAULT 30 NOT NULL,
  "require_purchase_before_bonus" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

-- 4. Registro idempotente de bônus concedidos por cliente/tenant
CREATE TABLE IF NOT EXISTS "customer_bonus_claims" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "customer_id" integer NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE,
  "consumer_profile_id" uuid NOT NULL REFERENCES "consumer_profiles"("id") ON DELETE CASCADE,
  "bonus_type" varchar(40) NOT NULL,
  "points_awarded" integer NOT NULL,
  "transaction_id" integer REFERENCES "transactions"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_customer_bonus_claims_once"
  ON "customer_bonus_claims" ("tenant_id", "consumer_profile_id", "bonus_type")
  WHERE "bonus_type" IN ('email_verified', 'phone_verified');

CREATE INDEX IF NOT EXISTS "idx_customer_bonus_claims_lookup"
  ON "customer_bonus_claims" ("tenant_id", "consumer_profile_id", "created_at");

-- 5. Verificações OTP sem senha (hash SHA-256)
CREATE TABLE IF NOT EXISTS "contact_verifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "consumer_profile_id" uuid NOT NULL REFERENCES "consumer_profiles"("id") ON DELETE CASCADE,
  "tenant_id" uuid REFERENCES "tenants"("id") ON DELETE SET NULL,
  "channel" varchar(20) NOT NULL,
  "target_value" varchar(255) NOT NULL,
  "code_hash" varchar(128) NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 5 NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_contact_verifications_target"
  ON "contact_verifications" ("consumer_profile_id", "target_value", "created_at");

-- 6. Avaliações de clientes via QR Code / NFC na mesa
CREATE TABLE IF NOT EXISTS "tenant_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "customer_id" integer REFERENCES "customers"("id") ON DELETE SET NULL,
  "consumer_profile_id" uuid NOT NULL REFERENCES "consumer_profiles"("id") ON DELETE CASCADE,
  "rating" integer NOT NULL CHECK ("rating" >= 1 AND "rating" <= 5),
  "comment" text,
  "source" varchar(30) DEFAULT 'qr_nfc' NOT NULL,
  "bonus_points_awarded" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_tenant_reviews_tenant_created"
  ON "tenant_reviews" ("tenant_id", "created_at");

CREATE INDEX IF NOT EXISTS "idx_tenant_reviews_tenant_consumer"
  ON "tenant_reviews" ("tenant_id", "consumer_profile_id", "created_at");

-- 7. Row Level Security (RLS)
ALTER TABLE "tenant_bonus_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_bonus_claims" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact_verifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_reviews" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_bonus_settings" ON "tenant_bonus_settings";
CREATE POLICY "tenant_isolation_bonus_settings" ON "tenant_bonus_settings"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );

DROP POLICY IF EXISTS "tenant_isolation_bonus_claims" ON "customer_bonus_claims";
CREATE POLICY "tenant_isolation_bonus_claims" ON "customer_bonus_claims"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );

DROP POLICY IF EXISTS "tenant_isolation_reviews" ON "tenant_reviews";
CREATE POLICY "tenant_isolation_reviews" ON "tenant_reviews"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );
