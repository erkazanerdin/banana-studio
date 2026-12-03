-- A Reel without a source audio track must be sent with video_volume = 0 when
-- licensed music is attached. Keep the database RPC validation aligned with
-- the API and UI, both of which allow muting the original video audio.
ALTER TABLE private.meta_publish_jobs
  DROP CONSTRAINT IF EXISTS meta_publish_jobs_video_volume_check,
  ADD CONSTRAINT meta_publish_jobs_video_volume_check CHECK (video_volume BETWEEN 0 AND 100);

CREATE OR REPLACE FUNCTION public.create_meta_publish_jobs_with_audio(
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
  IF COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  ) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  IF p_media_type <> 'REEL' OR coalesce(p_audio_id, '') !~ '^[0-9]{5,30}$'
    OR p_audio_volume NOT BETWEEN 1 AND 100 OR p_video_volume NOT BETWEEN 0 AND 100 THEN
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

NOTIFY pgrst, 'reload schema';
