-- Keep publication history independent from the source gallery item and the
-- connected Instagram account. Every new queue item gets an immutable media
-- copy in the owner's private storage namespace.
ALTER TABLE private.meta_publish_jobs
  ALTER COLUMN account_id DROP NOT NULL,
  ALTER COLUMN generation_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS account_username text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS media_kind text NOT NULL DEFAULT 'image' CHECK (media_kind IN ('image','video')),
  ADD COLUMN IF NOT EXISTS published_permalink text,
  ADD COLUMN IF NOT EXISTS audio_title text,
  ADD COLUMN IF NOT EXISTS audio_artist text;

ALTER TABLE private.meta_publish_jobs ALTER COLUMN account_username SET DEFAULT '';

ALTER TABLE private.meta_publish_jobs
  DROP CONSTRAINT IF EXISTS meta_publish_jobs_account_id_fkey,
  DROP CONSTRAINT IF EXISTS meta_publish_jobs_generation_id_fkey,
  ADD CONSTRAINT meta_publish_jobs_account_id_fkey
    FOREIGN KEY (account_id) REFERENCES private.meta_instagram_accounts(id) ON DELETE SET NULL,
  ADD CONSTRAINT meta_publish_jobs_generation_id_fkey
    FOREIGN KEY (generation_id) REFERENCES public.generations(id) ON DELETE SET NULL;

UPDATE private.meta_publish_jobs j
SET account_username = a.username
FROM private.meta_instagram_accounts a
WHERE a.id = j.account_id AND j.account_username = '';

UPDATE private.meta_publish_jobs j SET media_kind = g.type
FROM public.generations g WHERE g.id = j.generation_id AND g.type IN ('image','video') AND j.media_kind = 'image';

ALTER TABLE private.meta_publish_jobs ALTER COLUMN account_username SET NOT NULL;

CREATE OR REPLACE FUNCTION private.snapshot_meta_publish_account_username()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$
BEGIN
  IF NEW.account_username = '' AND NEW.account_id IS NOT NULL THEN
    SELECT a.username INTO NEW.account_username
    FROM private.meta_instagram_accounts a
    WHERE a.id = NEW.account_id AND a.user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS meta_publish_jobs_account_username_snapshot ON private.meta_publish_jobs;
CREATE TRIGGER meta_publish_jobs_account_username_snapshot
BEFORE INSERT ON private.meta_publish_jobs
FOR EACH ROW EXECUTE FUNCTION private.snapshot_meta_publish_account_username();

CREATE OR REPLACE FUNCTION public.set_meta_publish_job_archive(
  p_user_id uuid,
  p_job_id uuid,
  p_media_path text,
  p_media_kind text,
  p_audio_title text DEFAULT NULL,
  p_audio_artist text DEFAULT NULL
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_media_path NOT LIKE 'published-history/' || p_user_id::text || '/%' OR p_media_kind NOT IN ('image','video') THEN RAISE EXCEPTION 'invalid history media path'; END IF;
  UPDATE private.meta_publish_jobs
  SET media_path = p_media_path,
      media_kind = p_media_kind,
      audio_title = nullif(left(coalesce(p_audio_title,''), 300),''),
      audio_artist = nullif(left(coalesce(p_audio_artist,''), 300),''),
      updated_at = now()
  WHERE id = p_job_id AND user_id = p_user_id AND status = 'scheduled';
  RETURN FOUND;
END; $$;

REVOKE ALL ON FUNCTION public.set_meta_publish_job_archive(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_meta_publish_job_archive(uuid, uuid, text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.set_meta_publish_permalink(p_id uuid, p_permalink text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF p_permalink !~ '^https://(www\.)?instagram\.com/(p|reel|stories)/' THEN RAISE EXCEPTION 'invalid Instagram permalink'; END IF;
  UPDATE private.meta_publish_jobs SET published_permalink = left(p_permalink, 1000), updated_at = now()
  WHERE id = p_id AND status = 'completed';
END; $$;

REVOKE ALL ON FUNCTION public.set_meta_publish_permalink(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_meta_publish_permalink(uuid, text) TO service_role;

DROP FUNCTION IF EXISTS public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer);
CREATE FUNCTION public.list_meta_publish_jobs_history_page(
  p_user_id uuid,
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS TABLE(
  id uuid,
  account_id uuid,
  username text,
  generation_id text,
  media_type text,
  caption text,
  scheduled_at timestamptz,
  status text,
  source text,
  post_id text,
  error text,
  created_at timestamptz,
  completed_at timestamptz,
  media_path text,
  media_kind text,
  published_permalink text,
  audio_id text,
  audio_title text,
  audio_artist text,
  audio_volume smallint,
  video_volume smallint
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF (p_before_created_at IS NULL) <> (p_before_id IS NULL) THEN RAISE EXCEPTION 'invalid publishing history cursor'; END IF;
  RETURN QUERY SELECT j.id,j.account_id,coalesce(nullif(j.account_username,''),a.username,'Instagram'),j.generation_id,j.media_type,j.caption,j.scheduled_at,
    j.status,j.source,j.post_id,j.error,j.created_at,j.completed_at,j.media_path,j.media_kind,j.published_permalink,j.audio_id,j.audio_title,j.audio_artist,j.audio_volume,j.video_volume
    FROM private.meta_publish_jobs j
    LEFT JOIN private.meta_instagram_accounts a ON a.id=j.account_id AND a.user_id=j.user_id
    WHERE j.user_id=p_user_id
      AND (p_before_created_at IS NULL OR (j.created_at,j.id) < (p_before_created_at,p_before_id))
    ORDER BY j.created_at DESC,j.id DESC
    LIMIT greatest(1,least(coalesce(p_limit,100),100));
END; $$;

REVOKE ALL ON FUNCTION public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
