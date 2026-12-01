ALTER TABLE private.meta_publish_jobs
  ADD COLUMN transcode_retries smallint NOT NULL DEFAULT 0
    CONSTRAINT meta_publish_jobs_transcode_retries_check CHECK (transcode_retries BETWEEN 0 AND 1);

ALTER TABLE private.meta_publish_jobs
  DROP CONSTRAINT meta_publish_jobs_video_volume_check,
  ADD CONSTRAINT meta_publish_jobs_video_volume_check CHECK (video_volume BETWEEN 0 AND 100);

-- Return a failed 2207082 media container to the queue once. The same stored
-- video is retained, but Instagram receives a fresh container for re-fetching
-- and transcoding. The counter prevents an endless retry loop.
CREATE FUNCTION public.retry_meta_publish_transcode(p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE changed integer;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  UPDATE private.meta_publish_jobs
    SET status = 'scheduled', container_id = NULL, container_created_at = NULL,
        transcode_retries = 1, lease_until = NULL, next_attempt_at = now() + interval '90 seconds',
        error = 'Instagram could not process the video on the first attempt. A single fresh-container retry is scheduled.',
        updated_at = now()
    WHERE id = p_id AND status = 'processing' AND media_type = 'REEL'
      AND container_id IS NOT NULL AND transcode_retries = 0;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END; $$;

REVOKE ALL ON FUNCTION public.retry_meta_publish_transcode(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retry_meta_publish_transcode(uuid) TO service_role;

-- Carry the retry counter to the worker without exposing private job rows.
DROP FUNCTION public.claim_meta_publish_jobs_with_audio(integer);
CREATE FUNCTION public.claim_meta_publish_jobs_with_audio(p_limit integer DEFAULT 20)
RETURNS TABLE(
  id uuid, user_id uuid, account_id uuid, instagram_user_id text, media_path text, media_type text, caption text, scheduled_at timestamptz,
  container_id text, container_created_at timestamptz, attempts integer, token_ciphertext text, token_nonce text, token_auth_tag text,
  token_expires_at timestamptz, audio_id text, audio_volume smallint, video_volume smallint, transcode_retries smallint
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
    j.audio_id, j.audio_volume, j.video_volume, j.transcode_retries
  FROM claimed j JOIN private.meta_instagram_accounts a ON a.id=j.account_id;
END; $$;

REVOKE ALL ON FUNCTION public.claim_meta_publish_jobs_with_audio(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_meta_publish_jobs_with_audio(integer) TO service_role;

NOTIFY pgrst, 'reload schema';
