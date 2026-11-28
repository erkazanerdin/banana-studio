-- Supabase's current sb_secret API keys expose the JWT claims through the
-- consolidated request.jwt.claims setting. Older code read only the legacy
-- request.jwt.claim.role setting, which caused valid service-role RPC calls
-- to be rejected by the token refresh worker.
CREATE OR REPLACE FUNCTION public.claim_meta_instagram_token_refreshes(p_limit integer DEFAULT 20)
RETURNS TABLE(account_id uuid, user_id uuid, instagram_user_id text, token_ciphertext text,
  token_nonce text, token_auth_tag text, token_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    current_setting('request.jwt.claim.role', true),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_role IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;

  RETURN QUERY WITH due AS (
    SELECT a.id FROM private.meta_instagram_accounts a
    WHERE a.token_expires_at > now() AND a.token_expires_at <= now() + interval '7 days'
      AND (a.token_refresh_checked_at IS NULL OR a.token_refresh_checked_at <= now() - interval '6 hours')
      AND NOT EXISTS (
        SELECT 1 FROM private.meta_publish_account_leases l
        WHERE l.account_id=a.id AND l.lease_until > now()
      )
    ORDER BY a.token_expires_at, a.id
    FOR UPDATE OF a SKIP LOCKED
    LIMIT greatest(1,least(coalesce(p_limit,20),50))
  ), claimed AS (
    UPDATE private.meta_instagram_accounts a
      SET token_refresh_checked_at=now()
      FROM due WHERE a.id=due.id
      RETURNING a.id,a.user_id,a.instagram_user_id,a.ciphertext,a.nonce,a.auth_tag,a.token_expires_at
  )
  SELECT c.id,c.user_id,c.instagram_user_id,c.ciphertext,c.nonce,c.auth_tag,c.token_expires_at FROM claimed c;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_meta_instagram_token_refreshes(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_meta_instagram_token_refreshes(integer) TO service_role;
