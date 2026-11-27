CREATE OR REPLACE FUNCTION public.claim_meta_publish_jobs(p_limit integer DEFAULT 20)
RETURNS TABLE(id uuid, user_id uuid, account_id uuid, instagram_user_id text, media_path text, media_type text, caption text, scheduled_at timestamptz,
  container_id text, container_created_at timestamptz, attempts integer, token_ciphertext text, token_nonce text, token_auth_tag text, token_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY WITH due AS (
    SELECT j.id FROM private.meta_publish_jobs j
    WHERE j.status IN ('scheduled','processing') AND j.scheduled_at <= now() AND j.next_attempt_at <= now()
      AND (j.lease_until IS NULL OR j.lease_until < now())
      AND NOT EXISTS (
        SELECT 1 FROM private.meta_publish_account_leases l
        WHERE l.account_id=j.account_id AND l.lease_until > now()
      )
      AND NOT EXISTS (
        SELECT 1 FROM private.meta_publish_jobs running
        WHERE running.account_id=j.account_id AND running.status='processing' AND running.lease_until > now()
      )
      AND NOT EXISTS (
        SELECT 1 FROM private.meta_publish_jobs earlier
        WHERE earlier.account_id=j.account_id AND earlier.status IN ('scheduled','processing')
          AND earlier.scheduled_at <= now() AND earlier.next_attempt_at <= now()
          AND (earlier.lease_until IS NULL OR earlier.lease_until < now())
          AND (earlier.scheduled_at, earlier.id) < (j.scheduled_at, j.id)
      )
    ORDER BY j.scheduled_at, j.id
    FOR UPDATE OF j SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,20),40))
  ), claimed AS (
    UPDATE private.meta_publish_jobs j SET status='processing', lease_until=now()+interval '2 minutes', attempts=j.attempts+1, updated_at=now()
    FROM due WHERE j.id=due.id RETURNING j.*
  )
  SELECT j.id, j.user_id, j.account_id, a.instagram_user_id, j.media_path, j.media_type, j.caption, j.scheduled_at,
    j.container_id, j.container_created_at, j.attempts, a.ciphertext, a.nonce, a.auth_tag, a.token_expires_at
  FROM claimed j JOIN private.meta_instagram_accounts a ON a.id=j.account_id;
END; $$;

REVOKE ALL ON FUNCTION public.claim_meta_publish_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_meta_publish_jobs(integer) TO service_role;
