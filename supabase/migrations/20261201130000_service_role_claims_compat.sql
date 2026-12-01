-- Support both Supabase legacy service_role JWTs and current sb_secret API
-- keys. Audio-enabled publishing RPCs were added after the first compatibility
-- migration and still checked only the legacy claim setting.
DO $migration$
DECLARE
  fn record;
  definition text;
  legacy_guard text := 'current_setting(''request.jwt.claim.role'', true) IS DISTINCT FROM ''service_role''';
  compatible_guard text := 'COALESCE(current_setting(''request.jwt.claim.role'', true), NULLIF(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'') IS DISTINCT FROM ''service_role''';
  robust_guard text := 'COALESCE(NULLIF(current_setting(''request.jwt.claim.role'', true), ''''), NULLIF(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'') IS DISTINCT FROM ''service_role''';
BEGIN
  FOR fn IN
    SELECT p.oid
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prokind = 'f'
      AND (
        p.prosrc LIKE '%' || legacy_guard || '%'
        OR p.prosrc LIKE '%' || compatible_guard || '%'
      )
  LOOP
    definition := pg_catalog.pg_get_functiondef(fn.oid);
    definition := replace(definition, legacy_guard, robust_guard);
    definition := replace(definition, compatible_guard, robust_guard);
    EXECUTE definition;
  END LOOP;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
