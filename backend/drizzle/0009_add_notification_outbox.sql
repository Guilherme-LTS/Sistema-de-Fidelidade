-- Migration 0009: Transactional Outbox Multi-Canal (Email, WhatsApp Cloud API Oficial, SMS Zenvia)

CREATE TABLE IF NOT EXISTS "notification_outbox" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "consumer_profile_id" uuid NOT NULL REFERENCES "consumer_profiles"("id") ON DELETE CASCADE,
  "campaign_id" uuid REFERENCES "notification_campaigns"("id") ON DELETE SET NULL,
  "notification_id" uuid REFERENCES "notifications"("id") ON DELETE SET NULL,
  "channel" varchar(20) NOT NULL,
  "recipient_address" varchar(255) NOT NULL,
  "subject" varchar(200),
  "payload" jsonb NOT NULL,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 4 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "locked_at" timestamp with time zone,
  "sent_at" timestamp with time zone,
  "provider_message_id" varchar(160),
  "last_error" text,
  "dedupe_key" varchar(180),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_notification_outbox_pending"
  ON "notification_outbox" ("status", "next_attempt_at");

CREATE INDEX IF NOT EXISTS "idx_notification_outbox_tenant_created"
  ON "notification_outbox" ("tenant_id", "created_at");

CREATE UNIQUE INDEX IF NOT EXISTS "idx_notification_outbox_dedupe_unique"
  ON "notification_outbox" ("dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;

ALTER TABLE "notification_outbox" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_notification_outbox" ON "notification_outbox";
CREATE POLICY "tenant_isolation_notification_outbox" ON "notification_outbox"
  FOR ALL TO public
  USING (
    ((tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text))
    OR (tenant_id = (NULLIF(current_setting('app.current_tenant'::text, true), ''::text))::uuid)
  );
