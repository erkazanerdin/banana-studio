CREATE TABLE private.meta_instagram_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instagram_user_id text NOT NULL,
  username text NOT NULL,
  account_type text NOT NULL,
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  auth_tag text NOT NULL,
  token_expires_at timestamptz NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, instagram_user_id)
);

REVOKE ALL ON private.meta_instagram_accounts FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.list_meta_instagram_accounts(p_user_id uuid)
RETURNS TABLE(id uuid, instagram_user_id text, username text, account_type text, token_expires_at timestamptz, permissions text[], created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT a.id, a.instagram_user_id, a.username, a.account_type, a.token_expires_at, a.permissions, a.created_at
    FROM private.meta_instagram_accounts a WHERE a.user_id = p_user_id ORDER BY a.created_at;
END; $$;

CREATE FUNCTION public.get_meta_instagram_account(p_user_id uuid, p_id uuid)
RETURNS TABLE(id uuid, instagram_user_id text, username text, account_type text, ciphertext text, nonce text, auth_tag text, token_expires_at timestamptz, permissions text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT a.id, a.instagram_user_id, a.username, a.account_type, a.ciphertext, a.nonce, a.auth_tag, a.token_expires_at, a.permissions
    FROM private.meta_instagram_accounts a WHERE a.user_id = p_user_id AND a.id = p_id;
END; $$;

CREATE FUNCTION public.save_meta_instagram_account(p_user_id uuid, p_instagram_user_id text, p_username text, p_account_type text, p_ciphertext text, p_nonce text, p_auth_tag text, p_token_expires_at timestamptz, p_permissions text[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE saved_id uuid; BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  INSERT INTO private.meta_instagram_accounts(user_id, instagram_user_id, username, account_type, ciphertext, nonce, auth_tag, token_expires_at, permissions, updated_at)
  VALUES (p_user_id, p_instagram_user_id, p_username, p_account_type, p_ciphertext, p_nonce, p_auth_tag, p_token_expires_at, p_permissions, now())
  ON CONFLICT (user_id, instagram_user_id) DO UPDATE SET username = EXCLUDED.username, account_type = EXCLUDED.account_type,
    ciphertext = EXCLUDED.ciphertext, nonce = EXCLUDED.nonce, auth_tag = EXCLUDED.auth_tag,
    token_expires_at = EXCLUDED.token_expires_at, permissions = EXCLUDED.permissions, updated_at = now()
  RETURNING id INTO saved_id;
  RETURN saved_id;
END; $$;

CREATE FUNCTION public.delete_meta_instagram_account(p_user_id uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  DELETE FROM private.meta_instagram_accounts WHERE user_id = p_user_id AND id = p_id;
END; $$;

REVOKE ALL ON FUNCTION public.list_meta_instagram_accounts(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_meta_instagram_account(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_meta_instagram_account(uuid, text, text, text, text, text, text, timestamptz, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_meta_instagram_account(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_instagram_accounts(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_meta_instagram_account(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_meta_instagram_account(uuid, text, text, text, text, text, text, timestamptz, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_meta_instagram_account(uuid, uuid) TO service_role;
