-- Migration 0012: pedidos de cadastro do consumidor (código por e-mail + confirmação no caixa)
CREATE TABLE IF NOT EXISTS "consumer_signup_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "document" varchar(14) NOT NULL,
  "name" varchar(255) NOT NULL,
  "email" varchar(255) NOT NULL,
  "email_code_hash" varchar(128) NOT NULL,
  "email_attempts" integer DEFAULT 0 NOT NULL,
  "email_verified_at" timestamp with time zone,
  "counter_code_hash" varchar(128),
  "counter_attempts" integer DEFAULT 0 NOT NULL,
  "counter_confirmed_at" timestamp with time zone,
  "counter_confirmed_tenant_id" uuid REFERENCES "tenants"("id") ON DELETE SET NULL,
  "counter_confirmed_by" uuid,
  "consent_ip" varchar(45),
  "consent_user_agent" text,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_consumer_signup_requests_document"
  ON "consumer_signup_requests" ("document", "created_at");
CREATE INDEX IF NOT EXISTS "idx_consumer_signup_requests_email"
  ON "consumer_signup_requests" ("email", "created_at");

-- Só o backend acessa: sem policies, e sem acesso via PostgREST.
ALTER TABLE "consumer_signup_requests" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "consumer_signup_requests" FROM anon, authenticated;
