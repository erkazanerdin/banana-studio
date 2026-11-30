import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
const require = createRequire(import.meta.url);
const out = await build({ entryPoints: ['api/_lib/storyResize.ts'], bundle:true, write:false, platform:'node', format:'cjs', external:['sharp'] });
const mod = { exports:{} };
new Function('module','exports','require',out.outputFiles[0].text)(mod, mod.exports, require);
const { isStoryResizeOnly, resizeStoryImage } = mod.exports;
const sharp = require('sharp');
test('explicit Turkish resize-only prompt selects deterministic Story conversion', () => {
 assert.equal(isStoryResizeOnly('görselin üzerinde oynamadan sadece dosya boyutlarını instagram hikayesinde kullanabileceğim standarta getir',1),true);
 for (const prompt of ['Instagram hikayesi oluştur', 'Sadece Instagram için boyutları değiştir ve yeni arka plan çiz', 'Instagram story resize only']) assert.equal(isStoryResizeOnly(prompt,1),false);
 assert.equal(isStoryResizeOnly('Instagram story resize only without changing the image',2),false);
});
test('Story conversion has exact dimensions, preserves square content and pads without cropping', async () => {
 const original = await sharp({create:{width:1080,height:1080,channels:3,background:{r:220,g:30,b:80}}}).png().toBuffer();
 const result = await resizeStoryImage(original);
 const {data,info} = await sharp(result).removeAlpha().raw().toBuffer({resolveWithObject:true});
 assert.equal(info.width,1080); assert.equal(info.height,1920);
 const pixel = (x,y) => [...data.subarray((y*1080+x)*3,(y*1080+x)*3+3)];
 assert.deepEqual(pixel(0,0),[255,255,255]);
 assert.deepEqual(pixel(0,420),[220,30,80]);
 assert.deepEqual(pixel(1079,1499),[220,30,80]);
 assert.deepEqual(pixel(0,1500),[255,255,255]);
});
