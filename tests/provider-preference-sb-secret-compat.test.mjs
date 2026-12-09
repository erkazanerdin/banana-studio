import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('provider preference save accepts Supabase consolidated service-role claims', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261209120000_fix_provider_preference_save.sql', import.meta.url), 'utf8');
  assert.match(migration, /NULLIF\(current_setting\('request\.jwt\.claim\.role',\s*true\),\s*''\)/);
  assert.match(migration, /NULLIF\(current_setting\('request\.jwt\.claims',\s*true\),\s*''\)::jsonb\s*->>\s*'role'/);
  assert.match(migration, /IF v_role IS DISTINCT FROM 'service_role'/);
  assert.match(migration, /'gpt-image-2\.5-sunburst'.*'hermes'/s);
});
