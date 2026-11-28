import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');
const stubs = {
  name: 'campaign-planner-dependencies',
  setup(builder) {
    builder.onResolve({ filter: /geminiClient/ }, () => ({ path: 'gemini-client', namespace: 'campaign-stub' }));
    builder.onResolve({ filter: /textModels/ }, () => ({ path: 'text-models', namespace: 'campaign-stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'campaign-stub' }, args => ({
      contents: args.path === 'gemini-client'
        ? 'export const getGeminiClient = () => ({ models: { generateContent: async () => ({ text: "{}" }) } });'
        : 'export const resolveTextModelPreferences = async () => ({ model: "hermes", thinkingLevel: "MEDIUM", reasoningEffort: "medium" });',
      loader: 'js',
    }));
  },
};
const out = await build({ entryPoints: ['src/services/campaignPlanner.ts'], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', plugins: [stubs] });
const mod = { exports: {} };
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);
const { campaignPrompt, normalizeCampaignPlan } = mod.exports;

const plan = days => JSON.stringify({ title: 'Glutensiz yaşam haftası', audience: 'Glutensiz yaşayanlar', days: Array.from({ length: days }, (_, i) => ({
  day: i + 1, theme: `Tema ${i + 1}`, goal: 'Bilgilendir', format: i ? 'carousel' : 'text', structure: 'İçerik akışı', headline: `Başlık ${i + 1}`,
  caption: `Metin ${i + 1}`, visualPrompt: `Prompt ${i + 1}`, hashtags: ['glutensiz', '#çölyak'],
})) });

test('campaign planning prompt requests an exact, varied Turkish plan and cautious celiac content', () => {
  const prompt = campaignPrompt({ brief: 'Glutensiz yaşam', platform: 'Instagram', audience: '', voice: '', days: 7 });
  assert.match(prompt, /exactly 7 days/);
  assert.match(prompt, /varied mix/);
  assert.match(prompt, /avoid diagnosing, treatment promises, or medical advice/);
  assert.match(prompt, /cross-contamination/);
});

test('campaign plan normalizer preserves editable daily content and adds hashtag markers', () => {
  const result = normalizeCampaignPlan(plan(7), 7);
  assert.equal(result.days.length, 7);
  assert.equal(result.days[0].day, 1);
  assert.deepEqual(result.days[0].hashtags, ['#glutensiz', '#çölyak']);
  assert.equal(result.days[1].format, 'carousel');
});

test('campaign plan normalizer rejects incomplete day counts and missing visual prompts', () => {
  assert.throws(() => normalizeCampaignPlan(plan(6), 7), /7 günlük/);
  const broken = JSON.parse(plan(7));
  broken.days[4].visualPrompt = '';
  assert.throws(() => normalizeCampaignPlan(JSON.stringify(broken), 7), /görsel fikri eksik/);
  broken.days[4].visualPrompt = 'Görsel';
  broken.days[4].structure = '';
  assert.throws(() => normalizeCampaignPlan(JSON.stringify(broken), 7), /içerik yapısı/);
});

