-- Migration 0013: o gatilho de auth.users deixa de vincular CPF a login (tomada de conta por CPF)
-- ORDEM: 0012 (tabela) -> publicar backend e frontend novos -> 0013. Aplicada antes, quebra o cadastro antigo.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  v_tenant_id uuid;
  v_tenant_name text;
  v_admin_name text;
  v_document text;
  v_phone text;
  v_slug text;
BEGIN
  -- Read from raw_user_meta_data
  v_tenant_name := NEW.raw_user_meta_data->>'tenantName';
  v_admin_name := NEW.raw_user_meta_data->>'adminName';
  v_document := NEW.raw_user_meta_data->>'document';
  v_phone := NEW.raw_user_meta_data->>'phone';

  -- FLOW 1: B2B Signup (Restaurant Owner)
  IF v_tenant_name IS NOT NULL THEN
    -- Generate slug: replace non-alphanumeric with hyphens, trim, and append 8 chars of id
    v_slug := lower(regexp_replace(v_tenant_name, '[^a-zA-Z0-9]+', '-', 'g'));
    v_slug := regexp_replace(v_slug, '^-|-$', '', 'g');
    v_slug := v_slug || '-' || substring(NEW.id::text from 1 for 8);

    -- Insert into tenants
    INSERT INTO public.tenants (id, name, slug, document, phone, email)
    VALUES (
      NEW.id, 
      v_tenant_name, 
      v_slug,
      v_document, 
      v_phone, 
      NEW.email
    )
    RETURNING id INTO v_tenant_id;

    -- Insert into tenant_users
    INSERT INTO public.tenant_users (tenant_id, user_id, name, phone, role)
    VALUES (
      v_tenant_id, 
      NEW.id, 
      v_admin_name, 
      v_phone, 
      'admin'
    );
  END IF;

  -- O perfil de consumidor NÃO é criado nem vinculado aqui: raw_user_meta_data é escolhido por quem
  -- chama o signUp. O vínculo CPF -> login é feito só pelo backend, depois das provas exigidas.

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
