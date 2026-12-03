ALTER TABLE private.meta_instagram_accounts
  ADD COLUMN IF NOT EXISTS insights_ciphertext text,
  ADD COLUMN IF NOT EXISTS insights_nonce text,
  ADD COLUMN IF NOT EXISTS insights_auth_tag text,
  ADD COLUMN IF NOT EXISTS insights_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS insights_permissions text[] NOT NULL DEFAULT '{}';

CREATE FUNCTION public.save_meta_instagram_insights_access(
  p_user_id uuid, p_account_id uuid, p_instagram_user_id text,
  p_ciphertext text, p_nonce text, p_auth_tag text,
  p_expires_at timestamptz, p_permissions text[]
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE changed integer; BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  UPDATE private.meta_instagram_accounts SET
    insights_ciphertext=p_ciphertext, insights_nonce=p_nonce, insights_auth_tag=p_auth_tag,
    insights_expires_at=p_expires_at, insights_permissions=coalesce(p_permissions,'{}'), updated_at=now()
  WHERE user_id=p_user_id AND id=p_account_id AND instagram_user_id=p_instagram_user_id;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END; $$;

CREATE FUNCTION public.get_meta_instagram_insights_access(p_user_id uuid, p_account_id uuid)
RETURNS TABLE(instagram_user_id text, ciphertext text, nonce text, auth_tag text, expires_at timestamptz, permissions text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT a.instagram_user_id, a.insights_ciphertext, a.insights_nonce, a.insights_auth_tag, a.insights_expires_at, a.insights_permissions
    FROM private.meta_instagram_accounts a WHERE a.user_id=p_user_id AND a.id=p_account_id
      AND a.insights_ciphertext IS NOT NULL;
END; $$;

REVOKE ALL ON FUNCTION public.save_meta_instagram_insights_access(uuid, uuid, text, text, text, text, timestamptz, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_meta_instagram_insights_access(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_meta_instagram_insights_access(uuid, uuid, text, text, text, text, timestamptz, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_meta_instagram_insights_access(uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
