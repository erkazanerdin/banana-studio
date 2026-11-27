-- Preserve one automatic publishing rule per connected Instagram account.
DELETE FROM private.meta_publish_automation WHERE account_id IS NULL;
ALTER TABLE private.meta_publish_automation DROP CONSTRAINT meta_publish_automation_pkey;
ALTER TABLE private.meta_publish_automation ALTER COLUMN account_id SET NOT NULL;
ALTER TABLE private.meta_publish_automation ADD PRIMARY KEY (user_id, account_id);

DROP INDEX meta_publish_automatic_generation;
CREATE UNIQUE INDEX meta_publish_automatic_generation_account ON private.meta_publish_jobs(generation_id, account_id)
  WHERE source = 'automatic';

CREATE OR REPLACE FUNCTION public.get_meta_publish_automation(p_user_id uuid)
RETURNS TABLE(account_id uuid, enabled boolean, image_media_type text, video_media_type text,
  delay_minutes integer, caption_template text, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT a.account_id, a.enabled, a.image_media_type, a.video_media_type,
    a.delay_minutes, a.caption_template, a.updated_at
    FROM private.meta_publish_automation a WHERE a.user_id = p_user_id ORDER BY a.updated_at DESC;
END; $$;

CREATE OR REPLACE FUNCTION public.save_meta_publish_automation(p_user_id uuid, p_account_id uuid, p_enabled boolean,
  p_image_media_type text, p_video_media_type text, p_delay_minutes integer, p_caption_template text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_delay_minutes NOT BETWEEN 2 AND 10080 OR char_length(coalesce(p_caption_template,'')) > 2200
    OR (p_image_media_type IS NOT NULL AND p_image_media_type NOT IN ('POST','STORY'))
    OR (p_video_media_type IS NOT NULL AND p_video_media_type NOT IN ('REEL','STORY'))
    OR (p_enabled AND (p_account_id IS NULL OR (p_image_media_type IS NULL AND p_video_media_type IS NULL))) THEN
    RAISE EXCEPTION 'invalid automatic publishing options';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id=p_account_id AND a.user_id=p_user_id) THEN
    RAISE EXCEPTION 'Instagram account unavailable';
  END IF;
  IF p_enabled AND NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id=p_account_id
    AND a.user_id=p_user_id AND 'instagram_business_content_publish'=ANY(a.permissions)) THEN
    RAISE EXCEPTION 'Instagram publishing permission unavailable';
  END IF;
  INSERT INTO private.meta_publish_automation(user_id,account_id,enabled,image_media_type,video_media_type,delay_minutes,caption_template,updated_at)
  VALUES (p_user_id,p_account_id,coalesce(p_enabled,false),p_image_media_type,p_video_media_type,p_delay_minutes,coalesce(p_caption_template,''),now())
  ON CONFLICT (user_id,account_id) DO UPDATE SET enabled=EXCLUDED.enabled,
    image_media_type=EXCLUDED.image_media_type,video_media_type=EXCLUDED.video_media_type,
    delay_minutes=EXCLUDED.delay_minutes,caption_template=EXCLUDED.caption_template,updated_at=now();
END; $$;

CREATE FUNCTION public.save_meta_publish_automation_batch(p_user_id uuid, p_settings jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE setting record;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid automatic publishing settings';
  END IF;
  IF jsonb_array_length(p_settings) > 20 THEN RAISE EXCEPTION 'too many automatic publishing settings'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_settings) AS x(account_id text, enabled boolean,
      image_media_type text, video_media_type text, delay_minutes integer, caption_template text)
    WHERE account_id IS NULL OR account_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR enabled IS NULL OR delay_minutes IS NULL OR delay_minutes NOT BETWEEN 2 AND 10080
      OR char_length(coalesce(caption_template,'')) > 2200
      OR (image_media_type IS NOT NULL AND image_media_type NOT IN ('POST','STORY'))
      OR (video_media_type IS NOT NULL AND video_media_type NOT IN ('REEL','STORY'))
      OR (enabled AND image_media_type IS NULL AND video_media_type IS NULL)
  ) OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_settings) AS x(account_id text, enabled boolean,
      image_media_type text, video_media_type text, delay_minutes integer, caption_template text)
    GROUP BY account_id HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'invalid automatic publishing options'; END IF;

  FOR setting IN SELECT * FROM jsonb_to_recordset(p_settings) AS x(account_id uuid, enabled boolean,
    image_media_type text, video_media_type text, delay_minutes integer, caption_template text)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id=setting.account_id AND a.user_id=p_user_id) THEN
      RAISE EXCEPTION 'Instagram account unavailable';
    END IF;
    IF setting.enabled AND NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id=setting.account_id
      AND a.user_id=p_user_id AND 'instagram_business_content_publish'=ANY(a.permissions)) THEN
      RAISE EXCEPTION 'Instagram publishing permission unavailable';
    END IF;
    INSERT INTO private.meta_publish_automation(user_id,account_id,enabled,image_media_type,video_media_type,delay_minutes,caption_template,updated_at)
    VALUES (p_user_id,setting.account_id,setting.enabled,setting.image_media_type,setting.video_media_type,
      setting.delay_minutes,coalesce(setting.caption_template,''),now())
    ON CONFLICT (user_id,account_id) DO UPDATE SET enabled=EXCLUDED.enabled,
      image_media_type=EXCLUDED.image_media_type,video_media_type=EXCLUDED.video_media_type,
      delay_minutes=EXCLUDED.delay_minutes,caption_template=EXCLUDED.caption_template,updated_at=now();
  END LOOP;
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
      IF target_type='REEL' AND video_size_bytes > 1073741824 THEN failure_message := 'Instagram Reels must be 1 GB or smaller.'; END IF;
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

REVOKE ALL ON FUNCTION public.get_meta_publish_automation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_meta_publish_automation(uuid, uuid, boolean, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_meta_publish_automation(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_meta_publish_automation(uuid, uuid, boolean, text, text, integer, text) TO service_role;
REVOKE ALL ON FUNCTION public.save_meta_publish_automation_batch(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_meta_publish_automation_batch(uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.enqueue_meta_publish_automation() FROM PUBLIC, anon, authenticated;
