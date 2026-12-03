CREATE TABLE IF NOT EXISTS private.meta_facebook_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  page_id text NOT NULL,
  page_name text NOT NULL,
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  auth_tag text NOT NULL,
  token_expires_at timestamptz NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, page_id)
);

ALTER TABLE private.meta_facebook_pages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.meta_facebook_pages FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_meta_facebook_pages(p_user_id uuid)
RETURNS TABLE(id uuid, page_id text, page_name text, token_expires_at timestamptz, permissions text[], created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT p.id, p.page_id, p.page_name, p.token_expires_at, p.permissions, p.created_at
    FROM private.meta_facebook_pages p WHERE p.user_id = p_user_id ORDER BY p.page_name;
END; $$;

CREATE OR REPLACE FUNCTION public.get_meta_facebook_page(p_user_id uuid, p_id uuid)
RETURNS TABLE(id uuid, page_id text, page_name text, ciphertext text, nonce text, auth_tag text, token_expires_at timestamptz, permissions text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT p.id, p.page_id, p.page_name, p.ciphertext, p.nonce, p.auth_tag, p.token_expires_at, p.permissions
    FROM private.meta_facebook_pages p WHERE p.user_id = p_user_id AND p.id = p_id;
END; $$;

CREATE OR REPLACE FUNCTION public.save_meta_facebook_page(p_user_id uuid, p_page_id text, p_page_name text, p_ciphertext text, p_nonce text, p_auth_tag text, p_token_expires_at timestamptz, p_permissions text[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE saved_id uuid; BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  INSERT INTO private.meta_facebook_pages(user_id, page_id, page_name, ciphertext, nonce, auth_tag, token_expires_at, permissions, updated_at)
  VALUES (p_user_id, p_page_id, left(p_page_name, 200), p_ciphertext, p_nonce, p_auth_tag, p_token_expires_at, p_permissions, now())
  ON CONFLICT (user_id, page_id) DO UPDATE SET page_name = EXCLUDED.page_name, ciphertext = EXCLUDED.ciphertext,
    nonce = EXCLUDED.nonce, auth_tag = EXCLUDED.auth_tag, token_expires_at = EXCLUDED.token_expires_at,
    permissions = EXCLUDED.permissions, updated_at = now()
  RETURNING id INTO saved_id;
  RETURN saved_id;
END; $$;

CREATE OR REPLACE FUNCTION public.delete_meta_facebook_page(p_user_id uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  DELETE FROM private.meta_facebook_pages WHERE user_id = p_user_id AND id = p_id;
END; $$;

REVOKE ALL ON FUNCTION public.list_meta_facebook_pages(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_meta_facebook_page(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_meta_facebook_page(uuid, text, text, text, text, text, timestamptz, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_meta_facebook_page(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_facebook_pages(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_meta_facebook_page(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_meta_facebook_page(uuid, text, text, text, text, text, timestamptz, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_meta_facebook_page(uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
