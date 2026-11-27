ALTER TABLE private.meta_publish_jobs
  ADD COLUMN source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','automatic'));
CREATE UNIQUE INDEX meta_publish_automatic_generation ON private.meta_publish_jobs(generation_id)
  WHERE source = 'automatic';

CREATE FUNCTION private.media_size_bytes(p_path text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT CASE WHEN coalesce(o.metadata->>'size','') ~ '^[0-9]+$'
    THEN (o.metadata->>'size')::numeric ELSE NULL END
  FROM storage.objects o
  WHERE o.bucket_id='media' AND o.name=p_path
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION private.media_size_bytes(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE private.meta_publish_automation (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid REFERENCES private.meta_instagram_accounts(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  image_media_type text CHECK (image_media_type IN ('POST','STORY')),
  video_media_type text CHECK (video_media_type IN ('REEL','STORY')),
  delay_minutes integer NOT NULL DEFAULT 15 CHECK (delay_minutes BETWEEN 2 AND 10080),
  caption_template text NOT NULL DEFAULT '' CHECK (char_length(caption_template) <= 2200),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT enabled OR (account_id IS NOT NULL AND (image_media_type IS NOT NULL OR video_media_type IS NOT NULL)))
);
REVOKE ALL ON private.meta_publish_automation FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE private.meta_publish_account_leases (
  account_id uuid PRIMARY KEY REFERENCES private.meta_instagram_accounts(id) ON DELETE CASCADE,
  lease_token uuid NOT NULL,
  lease_until timestamptz NOT NULL
);
REVOKE ALL ON private.meta_publish_account_leases FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.acquire_meta_publish_account_lease(p_account_id uuid, p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE changed integer; BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  INSERT INTO private.meta_publish_account_leases(account_id,lease_token,lease_until)
  VALUES (p_account_id,p_lease_token,now()+interval '2 minutes')
  ON CONFLICT (account_id) DO UPDATE SET lease_token=EXCLUDED.lease_token,lease_until=EXCLUDED.lease_until
    WHERE private.meta_publish_account_leases.lease_until <= now();
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed=1;
END; $$;

CREATE FUNCTION public.release_meta_publish_account_lease(p_account_id uuid, p_lease_token uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  DELETE FROM private.meta_publish_account_leases WHERE account_id=p_account_id AND lease_token=p_lease_token;
END; $$;

DROP FUNCTION public.list_meta_publish_jobs(uuid);
CREATE FUNCTION public.list_meta_publish_jobs(p_user_id uuid)
RETURNS TABLE(id uuid, account_id uuid, username text, generation_id text, media_type text, caption text,
  scheduled_at timestamptz, status text, source text, post_id text, error text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT j.id,j.account_id,a.username,j.generation_id,j.media_type,j.caption,j.scheduled_at,j.status,j.source,j.post_id,j.error,j.created_at
    FROM private.meta_publish_jobs j JOIN private.meta_instagram_accounts a ON a.id=j.account_id
    WHERE j.user_id=p_user_id ORDER BY j.scheduled_at DESC LIMIT 100;
END; $$;
REVOKE ALL ON FUNCTION public.list_meta_publish_jobs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_publish_jobs(uuid) TO service_role;

DROP FUNCTION public.create_meta_publish_job(uuid, uuid, text, text, text, timestamptz);
CREATE FUNCTION public.create_meta_publish_job(p_user_id uuid, p_account_id uuid, p_generation_id text, p_media_type text, p_caption text, p_scheduled_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE generation_row record; job_id uuid; schedule_time timestamptz := p_scheduled_at; duration_seconds numeric; video_size_bytes numeric;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_media_type NOT IN ('POST','REEL','STORY') OR char_length(coalesce(p_caption,'')) > 2200 THEN RAISE EXCEPTION 'invalid publishing options'; END IF;
  IF schedule_time < now() + interval '2 minutes' OR schedule_time > now() + interval '365 days' THEN RAISE EXCEPTION 'schedule time outside allowed window'; END IF;
  IF NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id = p_account_id AND a.user_id = p_user_id
    AND 'instagram_business_content_publish' = ANY(a.permissions)) THEN RAISE EXCEPTION 'publishing permission unavailable'; END IF;
  SELECT g.id, g.user_id, g.type, g.status, g.metadata,
    coalesce(nullif(g.storage_path,''), CASE
      WHEN split_part(g.url,'?',1) ~ '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/'
      THEN regexp_replace(split_part(g.url,'?',1), '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/', '')
      ELSE NULL END) AS resolved_storage_path
    INTO generation_row
    FROM public.generations g WHERE g.id = p_generation_id AND g.user_id = p_user_id;
  IF NOT FOUND OR generation_row.status <> 'completed' OR generation_row.resolved_storage_path IS NULL THEN RAISE EXCEPTION 'media not available'; END IF;
  IF NOT (generation_row.resolved_storage_path LIKE p_user_id::text || '/%' OR generation_row.resolved_storage_path LIKE 'openai/' || p_user_id::text || '/%') THEN RAISE EXCEPTION 'media is outside account storage'; END IF;
  IF (p_media_type = 'POST' AND generation_row.type <> 'image') OR (p_media_type = 'REEL' AND generation_row.type <> 'video') THEN RAISE EXCEPTION 'media type mismatch'; END IF;
  IF generation_row.type = 'video' AND coalesce(generation_row.metadata->>'videoOutputDuration','') ~ '^[0-9]+([.][0-9]+)?$' THEN
    duration_seconds := (generation_row.metadata->>'videoOutputDuration')::numeric;
    IF p_media_type = 'STORY' AND (duration_seconds < 3 OR duration_seconds > 60) THEN RAISE EXCEPTION 'Instagram Story videos must be 3 to 60 seconds long.'; END IF;
    IF p_media_type = 'REEL' AND duration_seconds < 3 THEN RAISE EXCEPTION 'Instagram Reels must be 3 seconds to 15 minutes long.'; END IF;
    IF p_media_type = 'REEL' AND duration_seconds > 900 THEN RAISE EXCEPTION 'Instagram Reels must be 15 minutes or shorter.'; END IF;
  END IF;
  IF generation_row.type = 'video' THEN
    video_size_bytes := private.media_size_bytes(generation_row.resolved_storage_path);
    IF video_size_bytes IS NULL AND coalesce(generation_row.metadata->>'videoOutputSizeBytes','') ~ '^[0-9]+$' THEN
      video_size_bytes := (generation_row.metadata->>'videoOutputSizeBytes')::numeric;
    END IF;
    IF p_media_type='STORY' AND video_size_bytes > 104857600 THEN RAISE EXCEPTION 'Instagram Story videos must be 100 MB or smaller.'; END IF;
    IF p_media_type='REEL' AND video_size_bytes > 1073741824 THEN RAISE EXCEPTION 'Instagram Reels must be 1 GB or smaller.'; END IF;
  END IF;
  IF generation_row.type = 'video' AND generation_row.resolved_storage_path !~* '\.(mp4|mov)$' THEN RAISE EXCEPTION 'Instagram video publishing requires an MP4 or MOV file.'; END IF;
  INSERT INTO private.meta_publish_jobs(user_id, account_id, generation_id, media_path, media_type, caption, scheduled_at)
  VALUES (p_user_id, p_account_id, generation_row.id, generation_row.resolved_storage_path, p_media_type, coalesce(p_caption,''), schedule_time)
  RETURNING id INTO job_id;
  RETURN job_id;
END; $$;
REVOKE ALL ON FUNCTION public.create_meta_publish_job(uuid, uuid, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_meta_publish_job(uuid, uuid, text, text, text, timestamptz) TO service_role;

CREATE FUNCTION public.get_meta_publish_automation(p_user_id uuid)
RETURNS TABLE(account_id uuid, enabled boolean, image_media_type text, video_media_type text,
  delay_minutes integer, caption_template text, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT a.account_id, a.enabled, a.image_media_type, a.video_media_type,
    a.delay_minutes, a.caption_template, a.updated_at
    FROM private.meta_publish_automation a WHERE a.user_id = p_user_id;
END; $$;

CREATE FUNCTION public.save_meta_publish_automation(p_user_id uuid, p_account_id uuid, p_enabled boolean,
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
  IF p_enabled AND NOT EXISTS (SELECT 1 FROM private.meta_instagram_accounts a WHERE a.id=p_account_id
    AND a.user_id=p_user_id AND 'instagram_business_content_publish'=ANY(a.permissions)) THEN
    RAISE EXCEPTION 'Instagram publishing permission unavailable';
  END IF;
  INSERT INTO private.meta_publish_automation(user_id,account_id,enabled,image_media_type,video_media_type,delay_minutes,caption_template,updated_at)
  VALUES (p_user_id,p_account_id,coalesce(p_enabled,false),p_image_media_type,p_video_media_type,p_delay_minutes,coalesce(p_caption_template,''),now())
  ON CONFLICT (user_id) DO UPDATE SET account_id=EXCLUDED.account_id,enabled=EXCLUDED.enabled,
    image_media_type=EXCLUDED.image_media_type,video_media_type=EXCLUDED.video_media_type,
    delay_minutes=EXCLUDED.delay_minutes,caption_template=EXCLUDED.caption_template,updated_at=now();
END; $$;

CREATE FUNCTION private.enqueue_meta_publish_automation()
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
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'completed' AND coalesce(OLD.storage_path,'') = coalesce(NEW.storage_path,'') THEN RETURN NEW; END IF;
  END IF;

  SELECT a.account_id,a.image_media_type,a.video_media_type,a.delay_minutes,a.caption_template
    INTO rule FROM private.meta_publish_automation a
    JOIN private.meta_instagram_accounts i ON i.id=a.account_id AND i.user_id=a.user_id
    WHERE a.user_id=NEW.user_id AND a.enabled
      AND 'instagram_business_content_publish'=ANY(i.permissions);
  IF NOT FOUND THEN RETURN NEW; END IF;

  target_type := CASE WHEN NEW.type='image' THEN rule.image_media_type ELSE rule.video_media_type END;
  IF target_type IS NULL THEN RETURN NEW; END IF;
  media_path := coalesce(nullif(NEW.storage_path,''), CASE
    WHEN split_part(NEW.url,'?',1) ~ '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/'
    THEN regexp_replace(split_part(NEW.url,'?',1), '^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/', '')
    ELSE NULL END);
  IF media_path IS NULL OR NOT (media_path LIKE NEW.user_id::text || '/%'
    OR media_path LIKE 'openai/' || NEW.user_id::text || '/%') THEN RETURN NEW; END IF;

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
      ON CONFLICT (generation_id) WHERE source='automatic' DO NOTHING;
      RETURN NEW;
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
  ON CONFLICT (generation_id) WHERE source='automatic' DO NOTHING;
  RETURN NEW;
END; $$;

CREATE FUNCTION private.stop_meta_publishing_without_permission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF 'instagram_business_content_publish'=ANY(NEW.permissions) THEN RETURN NEW; END IF;

  UPDATE private.meta_publish_automation
    SET enabled=false, updated_at=now()
    WHERE account_id=NEW.id AND enabled;
  UPDATE private.meta_publish_jobs
    SET status='cancelled', lease_until=NULL, error='Instagram publishing permission was revoked. Reconnect the account and schedule this post again.', updated_at=now()
    WHERE account_id=NEW.id AND status='scheduled';
  RETURN NEW;
END; $$;

REVOKE ALL ON FUNCTION public.get_meta_publish_automation(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_meta_publish_automation(uuid, uuid, boolean, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_meta_publish_automation(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_meta_publish_automation(uuid, uuid, boolean, text, text, integer, text) TO service_role;
REVOKE ALL ON FUNCTION public.acquire_meta_publish_account_lease(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_meta_publish_account_lease(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_meta_publish_account_lease(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_meta_publish_account_lease(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION private.enqueue_meta_publish_automation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enqueue_meta_publish_automation
  AFTER INSERT OR UPDATE OF status, storage_path ON public.generations
  FOR EACH ROW EXECUTE FUNCTION private.enqueue_meta_publish_automation();
CREATE TRIGGER stop_meta_publishing_without_permission
  AFTER UPDATE OF permissions ON private.meta_instagram_accounts
  FOR EACH ROW WHEN (OLD.permissions IS DISTINCT FROM NEW.permissions)
  EXECUTE FUNCTION private.stop_meta_publishing_without_permission();
REVOKE ALL ON FUNCTION private.stop_meta_publishing_without_permission() FROM PUBLIC, anon, authenticated;
