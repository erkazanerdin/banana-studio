ALTER TABLE private.meta_publish_jobs
  ADD COLUMN audio_id text,
  ADD COLUMN audio_volume smallint NOT NULL DEFAULT 100 CHECK (audio_volume BETWEEN 1 AND 100),
  ADD COLUMN video_volume smallint NOT NULL DEFAULT 100 CHECK (video_volume BETWEEN 1 AND 100);

-- Keep the existing publishing RPC unchanged for every current workflow.
-- Music is an optional Reel-only extension and is persisted atomically with
-- the scheduled jobs created by the existing validated function.
CREATE FUNCTION public.create_meta_publish_jobs_with_audio(
  p_user_id uuid,
  p_account_ids uuid[],
  p_generation_id text,
  p_media_type text,
  p_caption text,
  p_scheduled_at timestamptz,
  p_audio_id text,
  p_audio_volume integer DEFAULT 100,
  p_video_volume integer DEFAULT 100
)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE job_ids uuid[];
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_media_type <> 'REEL' OR coalesce(p_audio_id, '') !~ '^[0-9]{5,30}$'
    OR p_audio_volume NOT BETWEEN 1 AND 100 OR p_video_volume NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid Instagram Reel audio configuration';
  END IF;
  job_ids := public.create_meta_publish_jobs(p_user_id, p_account_ids, p_generation_id, p_media_type, p_caption, p_scheduled_at);
  UPDATE private.meta_publish_jobs
    SET audio_id = p_audio_id, audio_volume = p_audio_volume, video_volume = p_video_volume
    WHERE id = ANY(job_ids) AND user_id = p_user_id AND media_type = 'REEL';
  IF NOT FOUND THEN RAISE EXCEPTION 'Instagram Reel audio could not be saved'; END IF;
  RETURN job_ids;
END; $$;

REVOKE ALL ON FUNCTION public.create_meta_publish_jobs_with_audio(uuid, uuid[], text, text, text, timestamptz, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_meta_publish_jobs_with_audio(uuid, uuid[], text, text, text, timestamptz, text, integer, integer) TO service_role;

-- The legacy claim function remains available for rollback. The worker uses
-- this compatible version to receive the optional audio fields with each job.
CREATE FUNCTION public.claim_meta_publish_jobs_with_audio(p_limit integer DEFAULT 20)
RETURNS TABLE(
  id uuid, user_id uuid, account_id uuid, instagram_user_id text, media_path text, media_type text, caption text, scheduled_at timestamptz,
  container_id text, container_created_at timestamptz, attempts integer, token_ciphertext text, token_nonce text, token_auth_tag text,
  token_expires_at timestamptz, audio_id text, audio_volume smallint, video_volume smallint
)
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
    j.container_id, j.container_created_at, j.attempts, a.ciphertext, a.nonce, a.auth_tag, a.token_expires_at,
    j.audio_id, j.audio_volume, j.video_volume
  FROM claimed j JOIN private.meta_instagram_accounts a ON a.id=j.account_id;
END; $$;

REVOKE ALL ON FUNCTION public.claim_meta_publish_jobs_with_audio(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_meta_publish_jobs_with_audio(integer) TO service_role;

NOTIFY pgrst, 'reload schema';
