CREATE TABLE private.meta_facebook_page_publish_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  page_connection_id uuid NOT NULL,
  page_id text NOT NULL,
  page_name text NOT NULL,
  generation_id text REFERENCES public.generations(id) ON DELETE SET NULL,
  media_path text,
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 2200),
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','processing','completed','failed','cancelled')),
  post_id text,
  attempts integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (media_path IS NOT NULL OR char_length(trim(caption)) > 0)
);
CREATE INDEX meta_facebook_page_publish_due ON private.meta_facebook_page_publish_jobs(status, scheduled_at, next_attempt_at, lease_until);
CREATE INDEX meta_facebook_page_publish_owner ON private.meta_facebook_page_publish_jobs(user_id, created_at DESC);
ALTER TABLE private.meta_facebook_page_publish_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.meta_facebook_page_publish_jobs FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_meta_facebook_page_publish_job(p_user_id uuid,p_page_connection_id uuid,p_generation_id text,p_caption text,p_scheduled_at timestamptz)
RETURNS TABLE(id uuid,source_media_path text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE page_row record; generation_row record; new_id uuid; source_path text := NULL; BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=p_user_id AND p.role='admin') THEN RAISE EXCEPTION 'admin required'; END IF;
 IF char_length(coalesce(p_caption,''))>2200 OR p_scheduled_at<now()+interval '2 minutes' OR p_scheduled_at>now()+interval '365 days' THEN RAISE EXCEPTION 'invalid Facebook publishing options'; END IF;
 SELECT f.id,f.page_id,f.page_name,f.permissions INTO page_row FROM private.meta_facebook_pages f WHERE f.id=p_page_connection_id AND f.user_id=p_user_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Facebook Page publishing permission unavailable'; END IF;
 IF NOT ('pages_manage_posts'=ANY(page_row.permissions)) THEN RAISE EXCEPTION 'Facebook Page publishing permission unavailable'; END IF;
 IF p_generation_id IS NOT NULL THEN
  SELECT g.id,g.user_id,g.type,g.status,coalesce(nullif(g.storage_path,''),CASE WHEN split_part(g.url,'?',1)~'^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/' THEN regexp_replace(split_part(g.url,'?',1),'^https?://[^/]+/storage/v1/object/(authenticated|sign|public)/media/','') ELSE NULL END) AS resolved_storage_path INTO generation_row FROM public.generations g WHERE g.id=p_generation_id AND g.user_id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Facebook image is unavailable'; END IF;
  IF generation_row.status<>'completed' OR generation_row.type<>'image' OR generation_row.resolved_storage_path IS NULL THEN RAISE EXCEPTION 'Facebook image is unavailable'; END IF;
  IF NOT (generation_row.resolved_storage_path LIKE p_user_id::text||'/%' OR generation_row.resolved_storage_path LIKE 'openai/'||p_user_id::text||'/%') THEN RAISE EXCEPTION 'Facebook image is outside account storage'; END IF;
  source_path := generation_row.resolved_storage_path;
 END IF;
 INSERT INTO private.meta_facebook_page_publish_jobs(user_id,page_connection_id,page_id,page_name,generation_id,media_path,caption,scheduled_at)
 VALUES(p_user_id,p_page_connection_id,page_row.page_id,page_row.page_name,p_generation_id,source_path,coalesce(p_caption,''),p_scheduled_at) RETURNING meta_facebook_page_publish_jobs.id INTO new_id;
 RETURN QUERY SELECT new_id,source_path;
END; $$;

CREATE OR REPLACE FUNCTION public.set_meta_facebook_page_publish_media(p_user_id uuid,p_id uuid,p_media_path text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 IF NOT (p_media_path LIKE 'published-history-facebook/'||p_user_id::text||'/%') THEN RAISE EXCEPTION 'invalid Facebook archive path'; END IF;
 UPDATE private.meta_facebook_page_publish_jobs SET media_path=p_media_path,updated_at=now() WHERE id=p_id AND user_id=p_user_id AND status='scheduled';
 RETURN FOUND;
END; $$;

CREATE OR REPLACE FUNCTION public.list_meta_facebook_page_publish_jobs(p_user_id uuid)
RETURNS TABLE(id uuid,page_connection_id uuid,page_id text,page_name text,generation_id text,media_path text,caption text,scheduled_at timestamptz,status text,post_id text,error text,created_at timestamptz,completed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 RETURN QUERY SELECT j.id,j.page_connection_id,j.page_id,j.page_name,j.generation_id,j.media_path,j.caption,j.scheduled_at,j.status,j.post_id,j.error,j.created_at,j.completed_at FROM private.meta_facebook_page_publish_jobs j WHERE j.user_id=p_user_id ORDER BY j.scheduled_at DESC LIMIT 100;
END; $$;

CREATE OR REPLACE FUNCTION public.cancel_meta_facebook_page_publish_job(p_user_id uuid,p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE changed integer; BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 UPDATE private.meta_facebook_page_publish_jobs SET status='cancelled',lease_until=NULL,updated_at=now() WHERE id=p_id AND user_id=p_user_id AND status='scheduled'; GET DIAGNOSTICS changed=ROW_COUNT; RETURN changed=1;
END; $$;

CREATE OR REPLACE FUNCTION public.claim_meta_facebook_page_publish_jobs(p_limit integer DEFAULT 10)
RETURNS TABLE(id uuid,user_id uuid,page_connection_id uuid,page_id text,page_name text,permissions text[],media_path text,caption text,scheduled_at timestamptz,attempts integer,token_ciphertext text,token_nonce text,token_auth_tag text,token_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 RETURN QUERY WITH due AS (SELECT j.id FROM private.meta_facebook_page_publish_jobs j WHERE j.status IN('scheduled','processing') AND j.scheduled_at<=now() AND j.next_attempt_at<=now() AND (j.lease_until IS NULL OR j.lease_until<now()) ORDER BY j.scheduled_at FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,10),20))), claimed AS (UPDATE private.meta_facebook_page_publish_jobs j SET status='processing',lease_until=now()+interval '2 minutes',attempts=j.attempts+1,updated_at=now() FROM due WHERE j.id=due.id RETURNING j.*) SELECT j.id,j.user_id,j.page_connection_id,j.page_id,p.page_name,p.permissions,j.media_path,j.caption,j.scheduled_at,j.attempts,p.ciphertext,p.nonce,p.auth_tag,p.token_expires_at FROM claimed j LEFT JOIN private.meta_facebook_pages p ON p.id=j.page_connection_id AND p.user_id=j.user_id;
END; $$;

CREATE OR REPLACE FUNCTION public.update_meta_facebook_page_publish_job(p_id uuid,p_status text,p_post_id text DEFAULT NULL,p_error text DEFAULT NULL,p_retry_seconds integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 IF p_status NOT IN('scheduled','completed','failed') THEN RAISE EXCEPTION 'invalid publishing state'; END IF;
 UPDATE private.meta_facebook_page_publish_jobs SET status=p_status,post_id=coalesce(p_post_id,post_id),error=p_error,lease_until=NULL,next_attempt_at=CASE WHEN p_retry_seconds IS NULL THEN next_attempt_at ELSE now()+make_interval(secs=>greatest(1,least(p_retry_seconds,600))) END,updated_at=now(),completed_at=CASE WHEN p_status='completed' THEN now() ELSE completed_at END WHERE id=p_id AND status='processing';
 IF NOT FOUND THEN RAISE EXCEPTION 'publishing lease lost'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.delete_meta_facebook_page(p_user_id uuid,p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
 IF COALESCE(NULLIF(current_setting('request.jwt.claim.role',true),''),NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
 UPDATE private.meta_facebook_page_publish_jobs SET status='cancelled',lease_until=NULL,updated_at=now() WHERE user_id=p_user_id AND page_connection_id=p_id AND status='scheduled';
 DELETE FROM private.meta_facebook_pages WHERE user_id=p_user_id AND id=p_id;
END; $$;

REVOKE ALL ON FUNCTION public.create_meta_facebook_page_publish_job(uuid,uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_meta_facebook_page_publish_media(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.list_meta_facebook_page_publish_jobs(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.cancel_meta_facebook_page_publish_job(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_meta_facebook_page_publish_jobs(integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.update_meta_facebook_page_publish_job(uuid,text,text,text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.delete_meta_facebook_page(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_meta_facebook_page_publish_job(uuid,uuid,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_meta_facebook_page_publish_media(uuid,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_meta_facebook_page_publish_jobs(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_meta_facebook_page_publish_job(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_meta_facebook_page_publish_jobs(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_meta_facebook_page_publish_job(uuid,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_meta_facebook_page(uuid,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
