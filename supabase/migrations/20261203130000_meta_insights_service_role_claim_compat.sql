-- Supabase service-role keys may expose the JWT role through the consolidated
-- request.jwt.claims setting instead of the legacy request.jwt.claim.role.
-- Keep the Insights credential RPCs consistent with the other service-only RPCs.
DO $migration$
DECLARE
  fn record;
  definition text;
  legacy_guard text := 'current_setting(''request.jwt.claim.role'', true) IS DISTINCT FROM ''service_role''';
  robust_guard text := 'COALESCE(NULLIF(current_setting(''request.jwt.claim.role'', true), ''''), NULLIF(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'') IS DISTINCT FROM ''service_role''';
BEGIN
  FOR fn IN
    SELECT p.oid
    FROM pg_catalog.pg_proc p
    WHERE p.oid IN (
      'public.save_meta_instagram_insights_access(uuid,uuid,text,text,text,text,timestamptz,text[])'::regprocedure,
      'public.get_meta_instagram_insights_access(uuid,uuid)'::regprocedure
    )
  LOOP
    definition := pg_catalog.pg_get_functiondef(fn.oid);
    definition := replace(definition, legacy_guard, robust_guard);
    EXECUTE definition;
  END LOOP;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
