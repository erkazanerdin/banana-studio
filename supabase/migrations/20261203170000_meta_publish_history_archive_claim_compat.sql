-- The archive writer also needs to accept Supabase's consolidated JWT claims.
-- Keep it usable if a fast queue sweep changes the job state before the archive
-- copy finishes; publication history should still retain the media snapshot.
CREATE OR REPLACE FUNCTION public.set_meta_publish_job_archive(
  p_user_id uuid,
  p_job_id uuid,
  p_media_path text,
  p_media_kind text,
  p_audio_title text DEFAULT NULL,
  p_audio_artist text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  ) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  IF p_media_path NOT LIKE 'published-history/' || p_user_id::text || '/%'
    OR p_media_kind NOT IN ('image','video') THEN
    RAISE EXCEPTION 'invalid history media path';
  END IF;

  UPDATE private.meta_publish_jobs
  SET media_path = p_media_path,
      media_kind = p_media_kind,
      audio_title = nullif(left(coalesce(p_audio_title,''), 300),''),
      audio_artist = nullif(left(coalesce(p_audio_artist,''), 300),''),
      updated_at = now()
  WHERE id = p_job_id AND user_id = p_user_id;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.set_meta_publish_job_archive(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_meta_publish_job_archive(uuid, uuid, text, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
