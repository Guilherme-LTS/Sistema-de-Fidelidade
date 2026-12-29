-- Migration 0014: grava na auditoria o aceite dos Termos no cadastro da loja
-- e mantém as letras acentuadas no endereço público ("Café do Zé" vira cafe-do-ze, não caf-do-z).
-- Lojas já cadastradas não mudam de endereço: há QR Codes impressos apontando para ele.
-- ORDEM: depois da 0013. Pode ser aplicada antes ou depois do frontend: sem termsVersion, nada muda.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  v_tenant_id uuid;
  v_tenant_name text;
  v_admin_name text;
  v_document text;
  v_phone text;
  v_slug text;
  v_terms_version text;
BEGIN
  -- Read from raw_user_meta_data
  v_tenant_name := NEW.raw_user_meta_data->>'tenantName';
  v_admin_name := NEW.raw_user_meta_data->>'adminName';
  v_document := NEW.raw_user_meta_data->>'document';
  v_phone := NEW.raw_user_meta_data->>'phone';

  -- FLOW 1: B2B Signup (Restaurant Owner)
  IF v_tenant_name IS NOT NULL THEN
    -- Generate slug: strip accents, replace non-alphanumeric with hyphens, trim, and append 8 chars of id
    v_slug := translate(
      lower(normalize(v_tenant_name, NFC)),
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn'
    );
    v_slug := regexp_replace(v_slug, '[^a-z0-9]+', '-', 'g');
    v_slug := regexp_replace(v_slug, '^-|-$', '', 'g');
    v_slug := coalesce(nullif(v_slug, ''), 'loja') || '-' || substring(NEW.id::text from 1 for 8);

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

    -- Prova do aceite dos Termos: a versão vem do cadastro e a data é a do servidor (created_at)
    v_terms_version := left(NEW.raw_user_meta_data->>'termsVersion', 20);
    IF v_terms_version <> '' THEN
      INSERT INTO public.audit_logs (tenant_id, operator_id, action, entity_type, entity_id, metadata, status)
      VALUES (
        v_tenant_id,
        NEW.id,
        'ACCEPT_TERMS',
        'TENANT_CONFIG',
        v_tenant_id::text,
        jsonb_build_object('termsVersion', v_terms_version, 'source', 'signup')::text,
        'SUCESSO'
      );
    END IF;
  END IF;

  -- O perfil de consumidor NÃO é criado nem vinculado aqui: raw_user_meta_data é escolhido por quem
  -- chama o signUp. O vínculo CPF -> login é feito só pelo backend, depois das provas exigidas.

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
