-- Read the canonical path from the already validated publish job. This keeps
-- publication-history archiving independent from a second gallery-row lookup.
CREATE OR REPLACE FUNCTION public.get_meta_publish_job_archive_source(
  p_user_id uuid,
  p_job_id uuid
)
RETURNS TABLE(media_path text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  ) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;

  RETURN QUERY
  SELECT j.media_path
  FROM private.meta_publish_jobs j
  WHERE j.id = p_job_id
    AND j.user_id = p_user_id
    AND j.status = 'scheduled'
    AND (
      j.media_path LIKE p_user_id::text || '/%'
      OR j.media_path LIKE 'openai/' || p_user_id::text || '/%'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_meta_publish_job_archive_source(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_meta_publish_job_archive_source(uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
