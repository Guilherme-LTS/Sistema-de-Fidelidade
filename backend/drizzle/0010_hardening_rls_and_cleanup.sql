-- Migration 0010: Hardening RLS em consumer_profiles e _migrations + limpeza de dados inconsistentes

-- 1. Remover policy legada permissiva que expunha todos os perfis via PostgREST (anon)
DROP POLICY IF EXISTS "consumer_profile_isolation" ON public.consumer_profiles;

-- 2. Revogar acesso direto do role anon em consumer_profiles
REVOKE ALL ON TABLE public.consumer_profiles FROM anon;

-- 3. Restringir policies de tenant em consumer_profiles apenas para authenticated (nunca public/anon)
DROP POLICY IF EXISTS "Tenant pode atualizar perfis vinculados" ON public.consumer_profiles;
CREATE POLICY "Tenant pode atualizar perfis vinculados"
  ON public.consumer_profiles
  FOR UPDATE
  TO authenticated
  USING (COALESCE(((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text), ''::text) <> ''::text)
  WITH CHECK (COALESCE(((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text), ''::text) <> ''::text);

DROP POLICY IF EXISTS "Tenant pode criar perfis" ON public.consumer_profiles;
CREATE POLICY "Tenant pode criar perfis"
  ON public.consumer_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (COALESCE(((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text), ''::text) <> ''::text);

DROP POLICY IF EXISTS "Tenant pode excluir perfis vinculados" ON public.consumer_profiles;
CREATE POLICY "Tenant pode excluir perfis vinculados"
  ON public.consumer_profiles
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.consumer_profile_id = consumer_profiles.id
        AND (c.tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text)
        AND c.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Tenant pode ler perfis vinculados" ON public.consumer_profiles;
CREATE POLICY "Tenant pode ler perfis vinculados"
  ON public.consumer_profiles
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.customers c
      WHERE c.consumer_profile_id = consumer_profiles.id
        AND (c.tenant_id)::text = ((current_setting('request.jwt.claims'::text, true))::json ->> 'tenant_id'::text)
        AND c.deleted_at IS NULL
    )
  );

-- 4. Permitir que o próprio consumidor autenticado leia/atualize apenas seu próprio perfil
DROP POLICY IF EXISTS "Consumer self access" ON public.consumer_profiles;
CREATE POLICY "Consumer self access"
  ON public.consumer_profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = auth_user_id);

DROP POLICY IF EXISTS "Consumer self update" ON public.consumer_profiles;
CREATE POLICY "Consumer self update"
  ON public.consumer_profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = auth_user_id)
  WITH CHECK (auth.uid() = auth_user_id);

-- 5. Proteger tabela interna de migrations contra leitura/escrita pública
ALTER TABLE public._migrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._migrations FROM anon, authenticated;

-- 6. Normalizar telefones salvos como string vazia e reverter registro de dev afetado pelo TC-API-27
UPDATE public.consumer_profiles
SET
  phone = NULL,
  phone_verified_at = NULL,
  whatsapp_opt_in = false,
  whatsapp_opt_in_at = NULL,
  sms_opt_in = false
WHERE (phone IS NOT NULL AND trim(phone) = '')
   OR document = '70439493277';
