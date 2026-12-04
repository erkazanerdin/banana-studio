CREATE TABLE private.meta_facebook_page_post_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  generation_id text REFERENCES public.generations(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) <= 100),
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meta_facebook_page_post_drafts_owner ON private.meta_facebook_page_post_drafts(user_id, updated_at DESC);
ALTER TABLE private.meta_facebook_page_post_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.meta_facebook_page_post_drafts FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.list_meta_facebook_page_post_drafts(p_user_id uuid)
RETURNS TABLE(id uuid, generation_id text, title text, payload jsonb, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private AS $$
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  RETURN QUERY SELECT d.id,d.generation_id,d.title,d.payload,d.updated_at FROM private.meta_facebook_page_post_drafts d
    WHERE d.user_id=p_user_id ORDER BY d.updated_at DESC LIMIT 100;
END; $$;

CREATE FUNCTION public.save_meta_facebook_page_post_draft(p_user_id uuid,p_id uuid,p_generation_id text,p_title text,p_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private AS $$
DECLARE result_id uuid := coalesce(p_id, gen_random_uuid());
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF char_length(coalesce(p_title,'')) NOT BETWEEN 1 AND 100 OR octet_length(p_payload::text)>30000
    OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_generation_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.generations g WHERE g.id=p_generation_id AND g.user_id=p_user_id AND g.status='completed')) THEN
    RAISE EXCEPTION 'invalid Facebook draft';
  END IF;
  INSERT INTO private.meta_facebook_page_post_drafts(id,user_id,generation_id,title,payload,updated_at)
    VALUES(result_id,p_user_id,p_generation_id,p_title,p_payload,now())
    ON CONFLICT(id) DO UPDATE SET generation_id=excluded.generation_id,title=excluded.title,payload=excluded.payload,updated_at=now()
    WHERE private.meta_facebook_page_post_drafts.user_id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'draft not found'; END IF;
  RETURN result_id;
END; $$;

CREATE FUNCTION public.delete_meta_facebook_page_post_draft(p_user_id uuid,p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private AS $$
DECLARE removed integer;
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  DELETE FROM private.meta_facebook_page_post_drafts WHERE id=p_id AND user_id=p_user_id;
  GET DIAGNOSTICS removed=ROW_COUNT; RETURN removed=1;
END; $$;

REVOKE ALL ON FUNCTION public.list_meta_facebook_page_post_drafts(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_meta_facebook_page_post_draft(uuid,uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_meta_facebook_page_post_draft(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_meta_facebook_page_post_drafts(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_meta_facebook_page_post_draft(uuid,uuid,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_meta_facebook_page_post_draft(uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
