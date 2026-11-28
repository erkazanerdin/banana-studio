import { getGeminiClient } from './geminiClient';
import { resolveTextModelPreferences } from '../lib/prompts/textModels';

export type CampaignFormat = 'text' | 'image' | 'carousel' | 'story' | 'reel';
export interface CampaignDay {
  day: number;
  theme: string;
  goal: string;
  format: CampaignFormat;
  structure: string;
  headline: string;
  caption: string;
  visualPrompt: string;
  hashtags: string[];
  previewMediaId?: string;
}
export interface CampaignPreviewMedia {
  id: string;
  url: string;
  thumbnailUrl?: string;
  prompt: string;
  originalPrompt?: string;
  mediaType: 'image' | 'video';
  aspectRatio?: string;
}
export interface CampaignPlan {
  title: string;
  audience: string;
  days: CampaignDay[];
}

const FORMATS = new Set<CampaignFormat>(['text', 'image', 'carousel', 'story', 'reel']);

export const campaignPrompt = (input: { brief: string; platform: string; audience: string; voice: string; days: number }) => `Create a practical ${input.days}-day social media content campaign in Turkish.
User brief: ${input.brief.trim()}
Platform: ${input.platform}
Audience: ${input.audience || 'Infer a suitable audience from the brief.'}
Brand voice: ${input.voice || 'Warm, clear, trustworthy and natural.'}

Return ONLY valid JSON, no Markdown, in this exact shape:
{"title":"...","audience":"...","days":[{"day":1,"theme":"...","goal":"...","format":"text|image|carousel|story|reel","structure":"...","headline":"...","caption":"...","visualPrompt":"...","hashtags":["#..."]}]}

Requirements:
- Return exactly ${input.days} days, numbered 1 to ${input.days}, with a different useful theme each day and a varied mix of the requested formats.
- Every caption must be ready to edit and publish, helpful and specific, with an appropriate call to action. Never fabricate research, statistics, endorsements, or product details.
- Make structure useful for its format: a post layout for image, a slide-by-slide outline for carousel, 3 concise frames for story, or a hook, short spoken script, shot list and CTA for reel. For text format, say that no visual is required.
- Provide a visualPrompt for every day, including text-first formats, so the user can optionally make an accompanying visual. Describe a complete image or video-cover frame in English but keep any requested visible copy in Turkish and quote it exactly.
- Keep hashtags relevant and modest (3–6 per day). Avoid repetitive captions.
- For celiac disease or gluten-free living topics, avoid diagnosing, treatment promises, or medical advice. Do not imply that a product is safe unless that fact is supplied in the brief. Encourage checking labels/cross-contamination details when relevant.
- Return a complete JSON object with all fields. Do not ask follow-up questions; make sensible assumptions.`;

const extractJson = (raw: string): unknown => {
  const stripped = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(stripped); } catch { /* find a JSON object in occasional provider preamble */ }
  const start = stripped.indexOf('{'), end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(stripped.slice(start, end + 1));
  throw new Error('Kampanya planı geçerli JSON olarak alınamadı. Yeniden deneyin.');
};

export const normalizeCampaignPlan = (raw: string, expectedDays: number): CampaignPlan => {
  const value = extractJson(raw) as any;
  if (!value || typeof value !== 'object' || !Array.isArray(value.days) || value.days.length !== expectedDays) {
    throw new Error(`Model ${expectedDays} günlük eksiksiz bir plan döndürmedi. Lütfen yeniden deneyin.`);
  }
  const days = value.days.map((item: any, index: number): CampaignDay => {
    if (!item || typeof item !== 'object') throw new Error(`Planın ${index + 1}. günü eksik.`);
    const text = (field: string, max: number) => typeof item[field] === 'string' ? item[field].trim().slice(0, max) : '';
    const format = FORMATS.has(item.format) ? item.format : 'image';
    const hashtags = Array.isArray(item.hashtags) ? item.hashtags.filter((tag: unknown): tag is string => typeof tag === 'string').slice(0, 8).map((tag: string) => tag.trim().startsWith('#') ? tag.trim() : `#${tag.trim()}`) : [];
    return {
      day: index + 1,
      theme: text('theme', 160), goal: text('goal', 240), format,
      structure: text('structure', 2000),
      headline: text('headline', 180), caption: text('caption', 2400),
      visualPrompt: text('visualPrompt', 2400), hashtags,
    };
  });
  if (days.some(day => !day.theme || !day.caption || !day.visualPrompt || !day.structure)) {
    throw new Error('Planın bazı günlerinde içerik yapısı, metin veya görsel fikri eksik. Lütfen yeniden deneyin.');
  }
  return {
    title: typeof value.title === 'string' && value.title.trim() ? value.title.trim().slice(0, 180) : 'İçerik kampanyası',
    audience: typeof value.audience === 'string' ? value.audience.trim().slice(0, 240) : '',
    days,
  };
};

export const createCampaignPlan = async (input: { brief: string; platform: string; audience: string; voice: string; days: number }, signal?: AbortSignal) => {
  const preferences = await resolveTextModelPreferences();
  signal?.throwIfAborted();
  const result = await getGeminiClient().models.generateContent({
    model: preferences.model,
    contents: { parts: [{ text: campaignPrompt(input) }] },
    config: { thinkingConfig: { thinkingLevel: preferences.thinkingLevel } },
    reasoningEffort: preferences.reasoningEffort,
    usageContext: { action: 'variation', prompt: `[content-campaign:${input.days}d] ${input.brief}` },
  }, { signal });
  return normalizeCampaignPlan(result.text || '', input.days);
};
