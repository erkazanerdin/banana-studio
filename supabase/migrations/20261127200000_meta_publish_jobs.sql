CREATE TABLE private.meta_publish_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES private.meta_instagram_accounts(id) ON DELETE CASCADE,
  generation_id text NOT NULL REFERENCES public.generations(id) ON DELETE CASCADE,
  media_path text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('POST', 'REEL', 'STORY')),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 2200),
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','processing','completed','failed','cancelled')),
  container_id text,
  post_id text,
  container_created_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX meta_publish_due ON private.meta_publish_jobs(status, scheduled_at, next_attempt_at, lease_until);
CREATE INDEX meta_publish_owner ON private.meta_publish_jobs(user_id, created_at DESC);
REVOKE ALL ON private.meta_publish_jobs FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.create_meta_publish_job(p_user_id uuid, p_account_id uuid, p_generation_id text, p_media_type text, p_caption text, p_scheduled_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE generation_row record; job_id uuid; schedule_time timestamptz := p_scheduled_at;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_media_type NOT IN ('POST','REEL','STORY') OR char_length(coalesce(p_caption,'')) > 2200 THEN RAISE EXCEPTION 'invalid publishing options'; END IF;
  IF schedule_time < now() + interval '2 minutes' OR schedule_time > now() + interval '365 days' THEN RAISE EXCEPTION 'schedule time outside allowed window'; END IF;
  IF NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id = p_account_id AND a.user_id = p_user_id
    AND 'instagram_business_content_publish' = ANY(a.permissions)) THEN RAISE EXCEPTION 'publishing permission unavailable'; END IF;
  SELECT g.id, g.user_id, g.type, g.status,
    coalesce(nullif(g.storage_path,''), CASE
      WHEN split_part(g.url,'?',1) ~ '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/'
      THEN regexp_replace(split_part(g.url,'?',1), '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/', '')
      ELSE NULL END) AS resolved_storage_path
    INTO generation_row
    FROM public.generations g WHERE g.id = p_generation_id AND g.user_id = p_user_id;
  IF NOT FOUND OR generation_row.status <> 'completed' OR generation_row.resolved_storage_path IS NULL THEN RAISE EXCEPTION 'media not available'; END IF;
  IF NOT (generation_row.resolved_storage_path LIKE p_user_id::text || '/%' OR generation_row.resolved_storage_path LIKE 'openai/' || p_user_id::text || '/%') THEN RAISE EXCEPTION 'media is outside account storage'; END IF;
  IF (p_media_type = 'POST' AND generation_row.type <> 'image') OR (p_media_type = 'REEL' AND generation_row.type <> 'video') THEN RAISE EXCEPTION 'media type mismatch'; END IF;
  INSERT INTO private.meta_publish_jobs(user_id, account_id, generation_id, media_path, media_type, caption, scheduled_at)
  VALUES (p_user_id, p_account_id, generation_row.id, generation_row.resolved_storage_path, p_media_type, coalesce(p_caption,''), schedule_time)
  RETURNING id INTO job_id;
  RETURN job_id;
END; $$;

CREATE FUNCTION public.list_meta_publish_jobs(p_user_id uuid)
RETURNS TABLE(id uuid, account_id uuid, username text, generation_id text, media_type text, caption text, scheduled_at timestamptz, status text, post_id text, error text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT j.id, j.account_id, a.username, j.generation_id, j.media_type, j.caption, j.scheduled_at, j.status, j.post_id, j.error, j.created_at
    FROM private.meta_publish_jobs j JOIN private.meta_instagram_accounts a ON a.id = j.account_id
    WHERE j.user_id = p_user_id ORDER BY j.scheduled_at DESC LIMIT 100;
END; $$;

CREATE FUNCTION public.cancel_meta_publish_job(p_user_id uuid, p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE changed integer; BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  UPDATE private.meta_publish_jobs SET status='cancelled', lease_until=NULL, updated_at=now()
    WHERE id=p_id AND user_id=p_user_id AND status='scheduled';
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END; $$;

CREATE FUNCTION public.claim_meta_publish_jobs(p_limit integer DEFAULT 20)
RETURNS TABLE(id uuid, user_id uuid, account_id uuid, instagram_user_id text, media_path text, media_type text, caption text, scheduled_at timestamptz,
  container_id text, container_created_at timestamptz, attempts integer, token_ciphertext text, token_nonce text, token_auth_tag text, token_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY WITH due AS (
    SELECT j.id FROM private.meta_publish_jobs j
    WHERE j.status IN ('scheduled','processing') AND j.scheduled_at <= now() AND j.next_attempt_at <= now()
      AND (j.lease_until IS NULL OR j.lease_until < now())
    ORDER BY j.scheduled_at FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,20),40))
  ), claimed AS (
    UPDATE private.meta_publish_jobs j SET status='processing', lease_until=now()+interval '2 minutes', attempts=j.attempts+1, updated_at=now()
    FROM due WHERE j.id=due.id RETURNING j.*
  )
  SELECT j.id, j.user_id, j.account_id, a.instagram_user_id, j.media_path, j.media_type, j.caption, j.scheduled_at,
    j.container_id, j.container_created_at, j.attempts, a.ciphertext, a.nonce, a.auth_tag, a.token_expires_at
  FROM claimed j JOIN private.meta_instagram_accounts a ON a.id=j.account_id;
END; $$;

CREATE FUNCTION public.update_meta_publish_job(p_id uuid, p_status text, p_container_id text DEFAULT NULL, p_container_created_at timestamptz DEFAULT NULL,
  p_post_id text DEFAULT NULL, p_error text DEFAULT NULL, p_retry_seconds integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_status NOT IN ('scheduled','processing','completed','failed') THEN RAISE EXCEPTION 'invalid publishing state'; END IF;
  UPDATE private.meta_publish_jobs SET status=p_status,
    container_id=coalesce(p_container_id,container_id), container_created_at=coalesce(p_container_created_at,container_created_at),
    post_id=coalesce(p_post_id,post_id), error=p_error, lease_until=NULL,
    next_attempt_at=CASE WHEN p_retry_seconds IS NULL THEN next_attempt_at ELSE now()+make_interval(secs=>greatest(1,least(p_retry_seconds,600))) END,
    updated_at=now(), completed_at=CASE WHEN p_status='completed' THEN now() ELSE completed_at END
    WHERE id=p_id AND status='processing';
  IF NOT FOUND THEN RAISE EXCEPTION 'publishing lease lost'; END IF;
END; $$;

CREATE FUNCTION public.refresh_meta_instagram_token(p_user_id uuid, p_account_id uuid, p_ciphertext text, p_nonce text, p_auth_tag text, p_token_expires_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  UPDATE private.meta_instagram_accounts SET ciphertext=p_ciphertext, nonce=p_nonce, auth_tag=p_auth_tag, token_expires_at=p_token_expires_at, updated_at=now()
    WHERE user_id=p_user_id AND id=p_account_id;
END; $$;

REVOKE ALL ON FUNCTION public.create_meta_publish_job(uuid, uuid, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_meta_publish_jobs(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_meta_publish_job(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_meta_publish_jobs(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_meta_publish_job(uuid, text, text, timestamptz, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_meta_instagram_token(uuid, uuid, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_meta_publish_job(uuid, uuid, text, text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_meta_publish_jobs(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_meta_publish_job(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_meta_publish_jobs(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_meta_publish_job(uuid, text, text, timestamptz, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_meta_instagram_token(uuid, uuid, text, text, text, timestamptz) TO service_role;
