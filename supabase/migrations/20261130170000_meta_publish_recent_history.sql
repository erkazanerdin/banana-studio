-- Page the publishing manager from the newest records backward so current
-- schedules and recent delivery results appear before old publishing history.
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
  created_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ BEGIN
  -- API execution is restricted to service_role by the grants below.
  IF (p_before_created_at IS NULL) <> (p_before_id IS NULL) THEN RAISE EXCEPTION 'invalid publishing history cursor'; END IF;
  RETURN QUERY SELECT j.id,j.account_id,a.username,j.generation_id,j.media_type,j.caption,j.scheduled_at,
    j.status,j.source,j.post_id,j.error,j.created_at
    FROM private.meta_publish_jobs j
    JOIN private.meta_instagram_accounts a ON a.id=j.account_id AND a.user_id=j.user_id
    WHERE j.user_id=p_user_id
      AND (p_before_created_at IS NULL OR (j.created_at,j.id) < (p_before_created_at,p_before_id))
    ORDER BY j.created_at DESC,j.id DESC
    LIMIT greatest(1,least(coalesce(p_limit,100),100));
END; $$;

REVOKE ALL ON FUNCTION public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_publish_jobs_history_page(uuid, timestamptz, uuid, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
