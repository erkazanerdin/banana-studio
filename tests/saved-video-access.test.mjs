import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = await build({
  entryPoints: ['./api/_lib/providerTasks.ts'], absWorkingDir: root,
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'auth-stub', setup(builder) {
    builder.onResolve({ filter: /(^|\/)auth\.js$/ }, () => ({ path: 'auth', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `
      export const createServiceRoleClient=()=>null;
      export const createUserScopedClient=()=>({from:table=>({
        select:()=>({eq:(_,id)=>({eq:(__,userId)=>({maybeSingle:async()=>{
          globalThis.__reads.push({table,id,userId}); return globalThis.__readResult;
        }})})}),
        update:patch=>({eq:(_,id)=>({eq:(__,userId)=>({select:()=>({maybeSingle:async()=>{
          globalThis.__updates.push({table,id,userId,patch}); return globalThis.__updateResult;
        }})})})}),
      })});
    `, loader: 'js' }));
  } }],
});
const tasks = await import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
const response = () => ({ statusCode: 0, body: undefined, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } });

test('saved video ownership is checked with the caller session and owner filter', async () => {
  globalThis.__reads = [];
  globalThis.__readResult = { data: { id: 'g-1', type: 'video' }, error: null };
  const res = response();
  assert.equal(await tasks.requireSavedVideo({ headers: {} }, res, 'g-1', 'u-1'), true);
  assert.deepEqual(globalThis.__reads, [{ table: 'generations', id: 'g-1', userId: 'u-1' }]);
});

test('missing and non-video saved media are rejected before a paid request can be sent', async () => {
  globalThis.__reads = [];
  for (const data of [null, { id: 'g-1', type: 'image' }]) {
    globalThis.__readResult = { data, error: null };
    const res = response();
    assert.equal(await tasks.requireSavedVideo({ headers: {} }, res, 'g-1', 'u-1'), false);
    assert.equal(res.statusCode, 404);
  }
});

test('ownership lookup failures return a safe no-provider-request response', async () => {
  globalThis.__reads = [];
  globalThis.__readResult = { data: null, error: { code: 'PGRST000', message: 'private details' } };
  const res = response();
  assert.equal(await tasks.requireSavedVideo({ headers: {} }, res, 'g-1', 'u-1'), false);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /No provider request was sent/);
  assert.doesNotMatch(JSON.stringify(res.body), /private details/);
});

test('accepted provider task is attached to the same user-owned video row', async () => {
  globalThis.__updates = [];
  globalThis.__updateResult = { data: { id: 'g-1' }, error: null };
  assert.equal(await tasks.saveGenerationTask({ headers: {} }, 'g-1', 'u-1', 'task-1'), true);
  assert.deepEqual(globalThis.__updates, [{ table: 'generations', id: 'g-1', userId: 'u-1', patch: { task_id: 'task-1' } }]);
});
