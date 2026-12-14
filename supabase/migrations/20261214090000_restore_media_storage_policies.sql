-- Restore the private media bucket's RLS policies when moving the application
-- database to a fresh Supabase Storage installation. The storage schema is
-- managed separately from the app's public/private schemas, so a custom
-- database restore may omit these policies even when app migrations exist.
GRANT USAGE ON SCHEMA private TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_authorized(), public.is_admin() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_access_media(text, text) TO anon, authenticated;

DROP POLICY IF EXISTS media_access_guard ON storage.objects;
DROP POLICY IF EXISTS media_owner_read ON storage.objects;
DROP POLICY IF EXISTS media_owner_insert ON storage.objects;
DROP POLICY IF EXISTS media_owner_update ON storage.objects;
DROP POLICY IF EXISTS media_owner_delete ON storage.objects;

CREATE POLICY media_access_guard ON storage.objects AS RESTRICTIVE FOR ALL TO public
  USING (bucket_id <> 'media' OR private.can_access_media(name, owner_id))
  WITH CHECK (bucket_id <> 'media' OR ((SELECT public.is_authorized()) AND (
    private.can_access_media(name, owner_id)
    OR name LIKE (SELECT auth.uid())::text || '/%'
    OR name LIKE 'openai/' || (SELECT auth.uid())::text || '/%'
  )));

CREATE POLICY media_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'media' AND private.can_access_media(name, owner_id));
CREATE POLICY media_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'media' AND (SELECT public.is_authorized()) AND (
    name LIKE (SELECT auth.uid())::text || '/%'
    OR name LIKE 'openai/' || (SELECT auth.uid())::text || '/%'
  ));
CREATE POLICY media_owner_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'media' AND private.can_access_media(name, owner_id))
  WITH CHECK (bucket_id = 'media' AND private.can_access_media(name, owner_id));
CREATE POLICY media_owner_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'media' AND private.can_access_media(name, owner_id));

UPDATE storage.buckets SET public = false WHERE id = 'media';
