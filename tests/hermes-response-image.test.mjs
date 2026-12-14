import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { hermesImageGenerationTool } from '../api/_lib/hermesImage.ts';

const compiled = await build({
  entryPoints: ['api/_lib/hermesResponse.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stub-raster-decoder', setup(builder) {
    builder.onResolve({ filter: /hermesImage\.js$/ }, () => ({ path: fileURLToPath(new URL('../api/_lib/hermesImage.ts', import.meta.url)) }));
    builder.onResolve({ filter: /^sharp$/ }, () => ({ path: 'sharp', namespace: 'sharp-stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'sharp-stub' }, () => ({ contents: 'export default function sharp() { throw new Error("not used in parser test"); }', loader: 'js' }));
  } }],
});
const { findHermesResponseImage } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

test('extracts image data from a Responses image_generation_call result', () => {
  const result = findHermesResponseImage({
    output: [{ type: 'image_generation_call', result: `data:image/png;base64,${'a'.repeat(300)}` }],
  });
  assert.equal(result?.kind, 'data');
  assert.equal(result?.mediaType, 'image/png');
});

test('extracts output_image blocks inside a completed message', () => {
  const result = findHermesResponseImage({
    output: [{ type: 'message', content: [{ type: 'output_image', image_url: { url: 'https://hermes.example/media/created.png' } }] }],
  });
  assert.equal(result?.kind, 'url');
  assert.equal(result?.value, 'https://hermes.example/media/created.png');
});

test('extracts a returned image from an image_generate function tool result', () => {
  const result = findHermesResponseImage({
    type: 'function_call_output', call_id: 'call-1', output: 'C:\\images\\new.png',
  }, new Map([['call-1', 'image_generate']]));
  assert.equal(result?.kind, 'path');
  assert.match(result?.value || '', /new\.png$/);
});

test('accepts an explicit MEDIA image URL in the completed response text', () => {
  const result = findHermesResponseImage({ output_text: 'MEDIA: https://hermes.example/output/generated.webp' });
  assert.equal(result?.kind, 'url');
  assert.equal(result?.value, 'https://hermes.example/output/generated.webp');
});

test('does not mistake ordinary product links in response text for generated images', () => {
  const result = findHermesResponseImage({
    output: [{ type: 'message', content: [{ type: 'output_text', text: 'I used https://www.novaglutensiz.com/product/ for context.' }] }],
  });
  assert.equal(result, null);
});

test('requests a complete PNG using the Responses API output_format field', () => {
  const tool = hermesImageGenerationTool(false, { size: '1024x1536', quality: 'high', background: 'opaque' });
  assert.equal(tool.action, 'generate');
  assert.equal(tool.output_format, 'png');
  assert.equal('format' in tool, false);
  assert.equal(tool.size, '1024x1536');
});

test('reference edits also force PNG and omit unsupported automatic size', () => {
  const tool = hermesImageGenerationTool(true, { size: 'auto' });
  assert.equal(tool.action, 'edit');
  assert.equal(tool.output_format, 'png');
  assert.equal('size' in tool, false);
});
