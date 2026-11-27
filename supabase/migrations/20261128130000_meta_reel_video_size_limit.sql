-- Keep manual schedules and automatic queues aligned with Instagram's
-- published 300 MB maximum for Reel videos.
CREATE OR REPLACE FUNCTION public.create_meta_publish_jobs(p_user_id uuid, p_account_ids uuid[], p_generation_id text,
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
    IF p_media_type='REEL' AND video_size_bytes > 314572800 THEN RAISE EXCEPTION 'Instagram Reels must be 300 MB or smaller.'; END IF;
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

CREATE OR REPLACE FUNCTION private.enqueue_meta_publish_automation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  rule record;
  target_type text;
  media_path text;
  caption text;
  duration_seconds numeric;
  video_size_bytes numeric;
  failure_message text;
BEGIN
  IF NEW.status <> 'completed' OR NEW.type NOT IN ('image','video') THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' AND coalesce(OLD.storage_path,'') = coalesce(NEW.storage_path,'') THEN RETURN NEW; END IF;

  media_path := coalesce(nullif(NEW.storage_path,''), CASE
    WHEN split_part(NEW.url,'?',1) ~ '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/'
    THEN regexp_replace(split_part(NEW.url,'?',1), '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/', '')
    ELSE NULL END);
  IF media_path IS NULL OR NOT (media_path LIKE NEW.user_id::text || '/%'
    OR media_path LIKE 'openai/' || NEW.user_id::text || '/%') THEN RETURN NEW; END IF;

  FOR rule IN SELECT a.account_id,a.image_media_type,a.video_media_type,a.delay_minutes,a.caption_template
    FROM private.meta_publish_automation a
    JOIN private.meta_instagram_accounts i ON i.id=a.account_id AND i.user_id=a.user_id
    WHERE a.user_id=NEW.user_id AND a.enabled
      AND 'instagram_business_content_publish'=ANY(i.permissions)
  LOOP
    target_type := CASE WHEN NEW.type='image' THEN rule.image_media_type ELSE rule.video_media_type END;
    IF target_type IS NULL THEN CONTINUE; END IF;

    IF NEW.type='video' THEN
      failure_message := NULL;
      IF coalesce(nullif(NEW.metadata->>'videoOutputDuration',''), nullif(NEW.metadata->>'videoDuration',''), '') ~ '^[0-9]+([.][0-9]+)?$' THEN
        duration_seconds := coalesce(nullif(NEW.metadata->>'videoOutputDuration',''), NEW.metadata->>'videoDuration')::numeric;
        IF target_type='STORY' AND (duration_seconds < 3 OR duration_seconds > 60) THEN failure_message := 'Instagram Story videos must be 3 to 60 seconds long.'; END IF;
        IF target_type='REEL' AND duration_seconds < 3 THEN failure_message := 'Instagram Reels must be 3 seconds to 15 minutes long.'; END IF;
        IF target_type='REEL' AND duration_seconds > 900 THEN failure_message := 'Instagram Reels must be 15 minutes or shorter.'; END IF;
      ELSE
        failure_message := 'Could not verify Instagram video duration.';
      END IF;
      video_size_bytes := private.media_size_bytes(media_path);
      IF video_size_bytes IS NULL AND coalesce(NEW.metadata->>'videoOutputSizeBytes','') ~ '^[0-9]+$' THEN
        video_size_bytes := (NEW.metadata->>'videoOutputSizeBytes')::numeric;
      END IF;
      IF target_type='STORY' AND video_size_bytes > 104857600 THEN failure_message := 'Instagram Story videos must be 100 MB or smaller.'; END IF;
      IF target_type='REEL' AND video_size_bytes > 314572800 THEN failure_message := 'Instagram Reels must be 300 MB or smaller.'; END IF;
      IF failure_message IS NULL AND media_path !~* '\.(mp4|mov)$' THEN failure_message := 'Instagram video publishing requires an MP4 or MOV file.'; END IF;
      IF failure_message IS NOT NULL THEN
        INSERT INTO private.meta_publish_jobs(user_id,account_id,generation_id,media_path,media_type,caption,scheduled_at,status,error,source)
        VALUES (NEW.user_id,rule.account_id,NEW.id,media_path,target_type,'',now(),'failed',failure_message,'automatic')
        ON CONFLICT (generation_id,account_id) WHERE source='automatic' DO NOTHING;
        CONTINUE;
      END IF;
    END IF;

    caption := coalesce(rule.caption_template,'');
    caption := replace(caption,'{model}',coalesce(NEW.image_model,''));
    caption := replace(caption,'{type}',CASE WHEN NEW.type='image' THEN 'image' ELSE 'video' END);
    caption := replace(caption,'{prompt}',coalesce(NEW.prompt,''));
    IF target_type='STORY' THEN caption := ''; END IF;
    INSERT INTO private.meta_publish_jobs(user_id,account_id,generation_id,media_path,media_type,caption,scheduled_at,source)
    VALUES (NEW.user_id,rule.account_id,NEW.id,media_path,target_type,left(caption,2200),
      now()+make_interval(mins=>rule.delay_minutes),'automatic')
    ON CONFLICT (generation_id,account_id) WHERE source='automatic' DO NOTHING;
  END LOOP;
  RETURN NEW;
END; $$;

REVOKE ALL ON FUNCTION public.create_meta_publish_jobs(uuid, uuid[], text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_meta_publish_jobs(uuid, uuid[], text, text, text, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION private.enqueue_meta_publish_automation() FROM PUBLIC, anon, authenticated, service_role;
