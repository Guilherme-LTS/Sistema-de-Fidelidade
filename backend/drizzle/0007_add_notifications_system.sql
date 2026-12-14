-- Migration 0007: Sistema de Notificações Personalizadas (B2B + B2C)

CREATE TABLE IF NOT EXISTS "tenant_notification_settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL UNIQUE REFERENCES "tenants"("id") ON DELETE CASCADE,
  "points_earned_enabled" boolean DEFAULT true NOT NULL,
  "points_earned_email" boolean DEFAULT true NOT NULL,
  "points_earned_title" varchar(160) DEFAULT 'Você ganhou {{pontos}} {{moeda}}!' NOT NULL,
  "points_earned_body" text DEFAULT 'Olá {{nome}}! Sua compra em {{restaurante}} rendeu {{pontos}} {{moeda}}. Saldo disponível: {{saldo}} {{moeda}}.' NOT NULL,
  "reward_unlocked_enabled" boolean DEFAULT true NOT NULL,
  "reward_unlocked_email" boolean DEFAULT true NOT NULL,
  "reward_unlocked_title" varchar(160) DEFAULT 'Prêmio desbloqueado em {{restaurante}}!' NOT NULL,
  "reward_unlocked_body" text DEFAULT 'Parabéns {{nome}}! Você já tem {{moeda}} suficientes para resgatar: {{premio}}.' NOT NULL,
  "reward_redeemed_enabled" boolean DEFAULT true NOT NULL,
  "reward_redeemed_email" boolean DEFAULT true NOT NULL,
  "reward_redeemed_title" varchar(160) DEFAULT 'Resgate confirmado: {{premio}}' NOT NULL,
  "reward_redeemed_body" text DEFAULT 'Olá {{nome}}, seu resgate de {{premio}} ({{pontos}} {{moeda}}) em {{restaurante}} foi confirmado!' NOT NULL,
  "points_expiring_enabled" boolean DEFAULT true NOT NULL,
  "points_expiring_email" boolean DEFAULT true NOT NULL,
  "points_expiring_days_before" integer DEFAULT 7 NOT NULL,
  "points_expiring_title" varchar(160) DEFAULT 'Seus {{moeda}} estão quase vencendo!' NOT NULL,
  "points_expiring_body" text DEFAULT 'Atenção {{nome}}! Você tem {{pontos}} {{moeda}} em {{restaurante}} que expiram nos próximos {{dias}} dias.' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "consumer_notification_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "consumer_profile_id" uuid NOT NULL UNIQUE REFERENCES "consumer_profiles"("id") ON DELETE CASCADE,
  "in_app_enabled" boolean DEFAULT true NOT NULL,
  "email_points_earned" boolean DEFAULT true NOT NULL,
  "email_reward_unlocked" boolean DEFAULT true NOT NULL,
  "email_reward_redeemed" boolean DEFAULT true NOT NULL,
  "email_points_expiring" boolean DEFAULT true NOT NULL,
  "email_promotions" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "notification_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "created_by" uuid,
  "title" varchar(160) NOT NULL,
  "message" text NOT NULL,
  "segment" varchar(40) NOT NULL,
  "send_email" boolean DEFAULT false NOT NULL,
  "cta_label" varchar(80),
  "recipients_count" integer DEFAULT 0 NOT NULL,
  "in_app_sent_count" integer DEFAULT 0 NOT NULL,
  "email_sent_count" integer DEFAULT 0 NOT NULL,
  "status" varchar(30) DEFAULT 'sent' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_notification_campaigns_tenant_created"
  ON "notification_campaigns" ("tenant_id", "created_at");

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "consumer_profile_id" uuid NOT NULL REFERENCES "consumer_profiles"("id") ON DELETE CASCADE,
  "campaign_id" uuid REFERENCES "notification_campaigns"("id") ON DELETE SET NULL,
  "type" varchar(40) NOT NULL,
  "title" varchar(200) NOT NULL,
  "body" text NOT NULL,
  "metadata" jsonb,
  "dedupe_key" varchar(160),
  "is_read" boolean DEFAULT false NOT NULL,
  "read_at" timestamp with time zone,
  "email_sent" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_notifications_consumer_created"
  ON "notifications" ("consumer_profile_id", "created_at");

CREATE INDEX IF NOT EXISTS "idx_notifications_consumer_unread"
  ON "notifications" ("consumer_profile_id", "is_read");

CREATE INDEX IF NOT EXISTS "idx_notifications_tenant_created"
  ON "notifications" ("tenant_id", "created_at");

CREATE UNIQUE INDEX IF NOT EXISTS "idx_notifications_consumer_dedupe_unique"
  ON "notifications" ("consumer_profile_id", "dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;

-- Row Level Security (RLS)
ALTER TABLE "tenant_notification_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consumer_notification_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_notification_settings" ON "tenant_notification_settings";
CREATE POLICY "tenant_isolation_notification_settings" ON "tenant_notification_settings"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );

DROP POLICY IF EXISTS "tenant_isolation_notification_campaigns" ON "notification_campaigns";
CREATE POLICY "tenant_isolation_notification_campaigns" ON "notification_campaigns"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );

DROP POLICY IF EXISTS "tenant_isolation_notifications" ON "notifications";
CREATE POLICY "tenant_isolation_notifications" ON "notifications"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );
