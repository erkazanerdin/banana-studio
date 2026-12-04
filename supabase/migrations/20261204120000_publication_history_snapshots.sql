-- Preserve the exact non-secret publishing brief and options beside each
-- publication so history remains useful after drafts and gallery rows change.
ALTER TABLE private.meta_publish_jobs
  ADD COLUMN IF NOT EXISTS publication_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE private.meta_facebook_page_publish_jobs
  ADD COLUMN IF NOT EXISTS publication_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Older queue rows already retain their caption and media reference. Recover
-- the saved gallery prompt when the referenced generation still exists.
UPDATE private.meta_publish_jobs j SET publication_snapshot = jsonb_build_object('version',1,'media_prompt',g.prompt,'legacy_backfill',true)
FROM public.generations g WHERE j.generation_id = g.id AND j.publication_snapshot = '{}'::jsonb AND g.prompt <> '';
UPDATE private.meta_facebook_page_publish_jobs j SET publication_snapshot = jsonb_build_object('version',1,'media_prompt',g.prompt,'legacy_backfill',true)
FROM public.generations g WHERE j.generation_id = g.id AND j.publication_snapshot = '{}'::jsonb AND g.prompt <> '';

CREATE OR REPLACE FUNCTION public.set_meta_publish_job_snapshot(p_user_id uuid, p_job_id uuid, p_snapshot jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$ BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF pg_column_size(p_snapshot) > 32768 OR jsonb_typeof(p_snapshot) <> 'object' THEN RAISE EXCEPTION 'invalid publication snapshot'; END IF;
  UPDATE private.meta_publish_jobs SET publication_snapshot = p_snapshot, updated_at = now() WHERE id = p_job_id AND user_id = p_user_id;
  RETURN FOUND;
END; $$;

CREATE OR REPLACE FUNCTION public.set_meta_facebook_page_publish_snapshot(p_user_id uuid, p_job_id uuid, p_snapshot jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$ BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF pg_column_size(p_snapshot) > 32768 OR jsonb_typeof(p_snapshot) <> 'object' THEN RAISE EXCEPTION 'invalid publication snapshot'; END IF;
  UPDATE private.meta_facebook_page_publish_jobs SET publication_snapshot = p_snapshot, updated_at = now() WHERE id = p_job_id AND user_id = p_user_id;
  RETURN FOUND;
END; $$;

REVOKE ALL ON FUNCTION public.set_meta_publish_job_snapshot(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_meta_facebook_page_publish_snapshot(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_meta_publish_job_snapshot(uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_meta_facebook_page_publish_snapshot(uuid, uuid, jsonb) TO service_role;

DROP FUNCTION IF EXISTS public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer);
CREATE FUNCTION public.list_meta_publish_jobs_history_page(
  p_user_id uuid,
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS TABLE(
  id uuid, account_id uuid, username text, generation_id text, media_type text,
  caption text, scheduled_at timestamptz, status text, source text, post_id text,
  error text, created_at timestamptz, completed_at timestamptz, media_path text,
  media_kind text, published_permalink text, audio_id text, audio_title text,
  audio_artist text, audio_volume smallint, video_volume smallint,
  publication_snapshot jsonb
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF (p_before_created_at IS NULL) <> (p_before_id IS NULL) THEN RAISE EXCEPTION 'invalid publishing history cursor'; END IF;
  RETURN QUERY SELECT j.id,j.account_id,coalesce(nullif(j.account_username,''),a.username,'Instagram'),j.generation_id,j.media_type,j.caption,j.scheduled_at,
    j.status,j.source,j.post_id,j.error,j.created_at,j.completed_at,j.media_path,j.media_kind,j.published_permalink,j.audio_id,j.audio_title,j.audio_artist,j.audio_volume,j.video_volume,j.publication_snapshot
    FROM private.meta_publish_jobs j
    LEFT JOIN private.meta_instagram_accounts a ON a.id=j.account_id AND a.user_id=j.user_id
    WHERE j.user_id=p_user_id AND (p_before_created_at IS NULL OR (j.created_at,j.id) < (p_before_created_at,p_before_id))
    ORDER BY j.created_at DESC,j.id DESC LIMIT greatest(1,least(coalesce(p_limit,100),100));
END; $$;

DROP FUNCTION IF EXISTS public.list_meta_facebook_page_publish_jobs(uuid);
CREATE FUNCTION public.list_meta_facebook_page_publish_jobs(p_user_id uuid)
RETURNS TABLE(
  id uuid, page_connection_id uuid, page_id text, page_name text, generation_id text,
  media_path text, caption text, scheduled_at timestamptz, status text, post_id text,
  error text, created_at timestamptz, completed_at timestamptz, publication_snapshot jsonb
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT j.id,j.page_connection_id,j.page_id,j.page_name,j.generation_id,j.media_path,j.caption,j.scheduled_at,j.status,j.post_id,j.error,j.created_at,j.completed_at,j.publication_snapshot
    FROM private.meta_facebook_page_publish_jobs j WHERE j.user_id=p_user_id ORDER BY j.scheduled_at DESC LIMIT 100;
END; $$;

REVOKE ALL ON FUNCTION public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.list_meta_facebook_page_publish_jobs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_facebook_page_publish_jobs(uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
