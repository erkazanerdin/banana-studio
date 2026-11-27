-- Create one scheduled job per selected account as a single database transaction.
CREATE FUNCTION public.create_meta_publish_jobs(p_user_id uuid, p_account_ids uuid[], p_generation_id text,
  p_media_type text, p_caption text, p_scheduled_at timestamptz)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE
  generation_row record;
  account_id uuid;
  job_id uuid;
  job_ids uuid[] := ARRAY[]::uuid[];
  schedule_time timestamptz := p_scheduled_at;
  duration_seconds numeric;
  video_size_bytes numeric;
  account_count integer;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_account_ids IS NULL OR cardinality(p_account_ids) NOT BETWEEN 1 AND 20
    OR array_position(p_account_ids, NULL::uuid) IS NOT NULL
    OR (SELECT count(DISTINCT u.id) FROM unnest(p_account_ids) AS u(id)) <> cardinality(p_account_ids) THEN
    RAISE EXCEPTION 'choose between one and twenty unique Instagram accounts';
  END IF;
  IF p_media_type NOT IN ('POST','REEL','STORY') OR char_length(coalesce(p_caption,'')) > 2200 THEN RAISE EXCEPTION 'invalid publishing options'; END IF;
  IF schedule_time < now() + interval '2 minutes' OR schedule_time > now() + interval '365 days' THEN RAISE EXCEPTION 'schedule time outside allowed window'; END IF;
  SELECT count(*) INTO account_count FROM private.meta_instagram_accounts a WHERE a.id=ANY(p_account_ids)
    AND a.user_id=p_user_id AND 'instagram_business_content_publish'=ANY(a.permissions);
  IF account_count <> cardinality(p_account_ids) THEN RAISE EXCEPTION 'publishing permission unavailable'; END IF;

  SELECT g.id, g.user_id, g.type, g.status, g.metadata,
    coalesce(nullif(g.storage_path,''), CASE
      WHEN split_part(g.url,'?',1) ~ '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/'
      THEN regexp_replace(split_part(g.url,'?',1), '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/', '')
      ELSE NULL END) AS resolved_storage_path
    INTO generation_row FROM public.generations g
    WHERE g.id=p_generation_id AND g.user_id=p_user_id;
  IF NOT FOUND OR generation_row.status <> 'completed' OR generation_row.resolved_storage_path IS NULL THEN RAISE EXCEPTION 'media not available'; END IF;
  IF NOT (generation_row.resolved_storage_path LIKE p_user_id::text || '/%'
    OR generation_row.resolved_storage_path LIKE 'openai/' || p_user_id::text || '/%') THEN RAISE EXCEPTION 'media is outside account storage'; END IF;
  IF (p_media_type='POST' AND generation_row.type <> 'image') OR (p_media_type='REEL' AND generation_row.type <> 'video') THEN RAISE EXCEPTION 'media type mismatch'; END IF;
  IF generation_row.type='video' AND coalesce(generation_row.metadata->>'videoOutputDuration','') ~ '^[0-9]+([.][0-9]+)?$' THEN
    duration_seconds := (generation_row.metadata->>'videoOutputDuration')::numeric;
    IF p_media_type='STORY' AND (duration_seconds < 3 OR duration_seconds > 60) THEN RAISE EXCEPTION 'Instagram Story videos must be 3 to 60 seconds long.'; END IF;
    IF p_media_type='REEL' AND duration_seconds < 3 THEN RAISE EXCEPTION 'Instagram Reels must be 3 seconds to 15 minutes long.'; END IF;
    IF p_media_type='REEL' AND duration_seconds > 900 THEN RAISE EXCEPTION 'Instagram Reels must be 15 minutes or shorter.'; END IF;
  END IF;
  IF generation_row.type='video' THEN
    video_size_bytes := private.media_size_bytes(generation_row.resolved_storage_path);
    IF video_size_bytes IS NULL AND coalesce(generation_row.metadata->>'videoOutputSizeBytes','') ~ '^[0-9]+$' THEN
      video_size_bytes := (generation_row.metadata->>'videoOutputSizeBytes')::numeric;
    END IF;
    IF p_media_type='STORY' AND video_size_bytes > 104857600 THEN RAISE EXCEPTION 'Instagram Story videos must be 100 MB or smaller.'; END IF;
    IF p_media_type='REEL' AND video_size_bytes > 1073741824 THEN RAISE EXCEPTION 'Instagram Reels must be 1 GB or smaller.'; END IF;
    IF generation_row.resolved_storage_path !~* '\.(mp4|mov)$' THEN RAISE EXCEPTION 'Instagram video publishing requires an MP4 or MOV file.'; END IF;
  END IF;

  FOREACH account_id IN ARRAY p_account_ids LOOP
    INSERT INTO private.meta_publish_jobs(user_id,account_id,generation_id,media_path,media_type,caption,scheduled_at)
    VALUES (p_user_id,account_id,generation_row.id,generation_row.resolved_storage_path,p_media_type,coalesce(p_caption,''),schedule_time)
    RETURNING id INTO job_id;
    job_ids := array_append(job_ids,job_id);
  END LOOP;
  RETURN job_ids;
END; $$;

REVOKE ALL ON FUNCTION public.create_meta_publish_jobs(uuid, uuid[], text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_meta_publish_jobs(uuid, uuid[], text, text, text, timestamptz) TO service_role;
