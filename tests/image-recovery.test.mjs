import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// The row comes from a fake user-scoped client; an intact stored PNG exists at the pipeline path.
const stubs = {
  'auth.js': `export const applyCors=()=>{};export const requireUser=async()=>({id:'u1'});
    const blob=()=>({download:async(path)=>{const exists=path.includes('/hermes-transfer/')?globalThis.__transferPaths.has(path):(globalThis.__saved.has(path)||globalThis.__existing===path);return exists?{data:new Blob([new Uint8Array([1,2,3])]),error:null}:{data:null,error:{statusCode:404}}},
      upload:async(path)=>{globalThis.__saved.add(path);return{error:null}},remove:async(paths)=>{globalThis.__removed.push(...paths);return{error:null}}});
    export const createUserScopedClient=()=>({from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:globalThis.__row,error:null}),update:()=>q,then:(ok,fail)=>Promise.resolve({error:null}).then(ok,fail)};return q;},storage:{from:()=>({scope:'user',...blob()})}});
    export const createServiceRoleClient=()=>({storage:{from:()=>({scope:'service',...blob()})}});`,
  'imageStorage.js': `export const readStoredImage=async(storage,path)=>{
    if(globalThis.__storageError) throw Object.assign(new Error('Storage could not be checked.'),{name:'ImageStorageReadError',statusCode:globalThis.__storageError});
    if(globalThis.__storageErrorOnce && !globalThis.__storageErrorOnceUsed && path.startsWith('openai/')) { globalThis.__storageErrorOnceUsed=true; throw Object.assign(new Error('Storage could not be checked.'),{name:'ImageStorageReadError',statusCode:503}); }
    if(path.includes('/hermes-transfer/')) return storage.scope==='service'&&globalThis.__transferPaths.has(path)?{size:'1024x1024',bytes:2048}:null;
    return path.endsWith('.png')&&(globalThis.__saved.has(path)||globalThis.__existing===path)?{size:'1024x1024',bytes:2048}:null;
  };export const readStoredImageWithRetry=async(storage,path,hash)=>readStoredImage(storage,path,hash);
    export const signedMediaUrl=async(_storage,path)=>'https://media.example/'+path;`,
  'hermesImage.js': `export const normalizeHermesRaster=async bytes=>bytes;`,
};
const compiled = await build({entryPoints:['api/_lib/routes/openai-image-recover.ts'],absWorkingDir:fileURLToPath(new URL('..',import.meta.url)),bundle:true,write:false,format:'esm',platform:'node',
  plugins:[{name:'stubs',setup(b){
    b.onResolve({filter:/(?:_lib\/)?(?:auth|imageStorage|hermesImage)\.js$/},args=>({path:args.path.split('/').pop(),namespace:'stub'}));
    b.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:stubs[args.path],loader:'js'}));
    b.onResolve({filter:/^[^./]/},args=>({path:import.meta.resolve(args.path),external:true}));
  }}]});
const { default: recover } = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const recoverRow = async image_model => {
  globalThis.__row = { id: 'gen1', image_model, status: 'failed', metadata: { openaiImageOptions: { outputFormat: 'png' } } };
  globalThis.__saved = new Set(); globalThis.__removed = []; globalThis.__transferPaths = new Set(); globalThis.__existing = 'openai/u1/gen1.png';
  let status = 0, body; const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; return this; }, end() { return this; } };
  await recover({ method: 'POST', headers: {}, body: { id: 'gen1' } }, res);
  return { status, body };
};

test('every model saved by the durable image pipeline can recover its stored file', async () => {
  for (const model of ['gpt-image-2.5-sunburst', 'gemini-nano-banana-2.1', 'gemini-3-pro-image-preview']) {
    const result = await recoverRow(model);
    assert.equal(result.status, 200, model);
    assert.equal(result.body.url, 'https://media.example/openai/u1/gen1.png', model);
    assert.equal(result.body.storagePath, 'openai/u1/gen1.png', model);
  }
  assert.equal((await recoverRow('gemini-3.1-flash-image-preview')).status, 404);
});

test('Hermes transfer recovery uses privileged storage for unowned temporary objects, then copies into the user gallery', async () => {
  globalThis.__row = { id: 'gen1', image_model: 'gpt-image-2.5-sunburst', status: 'failed', metadata: { openaiImageOptions: { outputFormat: 'png' } } };
  globalThis.__saved = new Set(); globalThis.__removed = []; globalThis.__transferPaths = new Set(); globalThis.__existing = undefined;
  globalThis.__transferPaths.add('u1/hermes-transfer/gen1.png');
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; return this; }, end() { return this; } };
  await recover({ method: 'POST', headers: {}, body: { id: 'gen1' } }, res);
  assert.equal(status, 200);
  assert.equal(body.storagePath, 'openai/u1/gen1.png');
  assert.deepEqual(globalThis.__removed, ['u1/hermes-transfer/gen1.png']);
  assert.equal(globalThis.__saved.has('openai/u1/gen1.png'), true);
});

test('Hermes transfer recovery normalizes supported alternate file extensions to PNG', async () => {
  globalThis.__row = { id: 'gen1', image_model: 'gpt-image-2.5-sunburst', status: 'failed', metadata: { openaiImageOptions: { outputFormat: 'png' } } };
  globalThis.__saved = new Set(); globalThis.__removed = []; globalThis.__transferPaths = new Set(); globalThis.__existing = undefined;
  globalThis.__transferPaths.add('u1/hermes-transfer/gen1.avif');
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; return this; }, end() { return this; } };
  await recover({ method: 'POST', headers: {}, body: { id: 'gen1' } }, res);
  assert.equal(status, 200);
  assert.equal(body.storagePath, 'openai/u1/gen1.png');
  assert.ok(globalThis.__saved.has('openai/u1/gen1.png'));
  assert.deepEqual(globalThis.__removed, ['u1/hermes-transfer/gen1.avif']);
});

test('storage failures report the upstream status and never imply regeneration', async () => {
  globalThis.__row = { id: 'gen1', image_model: 'gpt-image-2.5-sunburst', status: 'failed', metadata: { openaiImageOptions: { outputFormat: 'png' } } };
  globalThis.__saved = new Set(); globalThis.__removed = []; globalThis.__transferPaths = new Set(); globalThis.__existing = undefined;
  globalThis.__storageError = 503;
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; return this; }, end() { return this; } };
  await recover({ method: 'POST', headers: {}, body: { id: 'gen1' } }, res);
  delete globalThis.__storageError;
  assert.equal(status, 503);
  assert.match(body.error, /Supabase Storage could not be checked \(HTTP 503\)/);
  assert.match(body.error, /image was not regenerated/);
});

test('a failed gallery-path check still recovers an intact Hermes transfer object', async () => {
  globalThis.__row = { id: 'gen1', image_model: 'gpt-image-2.5-sunburst', status: 'failed', metadata: { openaiImageOptions: { outputFormat: 'png' } } };
  globalThis.__saved = new Set(); globalThis.__removed = []; globalThis.__transferPaths = new Set(['u1/hermes-transfer/gen1.png']); globalThis.__existing = undefined;
  globalThis.__storageErrorOnce = true; globalThis.__storageErrorOnceUsed = false;
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; return this; }, end() { return this; } };
  await recover({ method: 'POST', headers: {}, body: { id: 'gen1' } }, res);
  delete globalThis.__storageErrorOnce; delete globalThis.__storageErrorOnceUsed;
  assert.equal(status, 200);
  assert.equal(body.storagePath, 'openai/u1/gen1.png');
  assert.equal(globalThis.__saved.has('openai/u1/gen1.png'), true);
});
