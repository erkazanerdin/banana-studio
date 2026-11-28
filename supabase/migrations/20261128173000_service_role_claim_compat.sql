-- Supabase sb_secret API keys expose role in the consolidated JWT claims
-- setting. Update all SECURITY DEFINER RPC guards that only read the legacy
-- request.jwt.claim.role setting, while preserving each function's ACL.
DO $migration$
DECLARE
  fn record;
  definition text;
  legacy_guard text := 'current_setting(''request.jwt.claim.role'', true) IS DISTINCT FROM ''service_role''';
  compatible_guard text := 'COALESCE(current_setting(''request.jwt.claim.role'', true), NULLIF(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'') IS DISTINCT FROM ''service_role''';
BEGIN
  FOR fn IN
    SELECT p.oid
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prokind = 'f'
      AND p.prosrc LIKE '%' || legacy_guard || '%'
  LOOP
    definition := pg_catalog.pg_get_functiondef(fn.oid);
    definition := replace(definition, legacy_guard, compatible_guard);
    EXECUTE definition;
  END LOOP;
END;
$migration$;
