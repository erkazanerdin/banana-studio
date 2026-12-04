import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../auth.js';

const validPlan = (plan: any, dayCount: number) => !!plan && typeof plan === 'object' && !Array.isArray(plan)
  && typeof plan.title === 'string' && plan.title.length <= 180
  && typeof plan.audience === 'string' && plan.audience.length <= 240
  && (plan.productSources === undefined || Array.isArray(plan.productSources) && plan.productSources.length <= dayCount && plan.productSources.every((product: any) =>
    product && Number.isSafeInteger(product.id) && product.id > 0
    && typeof product.name === 'string' && product.name.length <= 180
    && typeof product.url === 'string' && /^https:\/\/(?:[a-z0-9-]+\.)*novaglutensiz\.com\//i.test(product.url)
    && typeof product.description === 'string' && product.description.length <= 1_200
    && typeof product.shortDescription === 'string' && product.shortDescription.length <= 360
    && Array.isArray(product.categories) && product.categories.length <= 8 && product.categories.every((category: unknown) => typeof category === 'string' && category.length <= 80)
    && (product.price === null || typeof product.price === 'number' && Number.isFinite(product.price) && product.price >= 0)
    && typeof product.currency === 'string' && product.currency.length <= 3
    && typeof product.imageUrl === 'string' && product.imageUrl.length <= 500
    && typeof product.inStock === 'boolean'))
  && Array.isArray(plan.days) && plan.days.length === dayCount && plan.days.every((day: any, index: number) =>
    day && typeof day === 'object' && day.day === index + 1
    && ['text', 'image', 'carousel', 'story', 'reel'].includes(day.format)
    && ['theme', 'goal', 'structure', 'headline', 'caption', 'visualPrompt'].every(key => typeof day[key] === 'string' && day[key].length <= 3000)
    && (day.productId === undefined || Number.isSafeInteger(day.productId) && plan.productSources?.some((product: any) => product.id === day.productId))
    && Array.isArray(day.hashtags) && day.hashtags.length <= 8 && day.hashtags.every((tag: unknown) => typeof tag === 'string' && tag.length <= 80));

const shapeDraft = (row: any) => ({
  id: row.id, title: row.title, status: row.status, brief: row.brief, platform: row.platform,
  audience: row.audience, voice: row.voice, dayCount: row.day_count, plan: row.plan, updatedAt: row.updated_at,
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST', 'DELETE'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Campaign draft storage is unavailable.' });

  if (req.method === 'GET') {
    const { data, error } = await db.from('campaign_drafts').select('*').eq('user_id', user.id).order('updated_at', { ascending: false }).limit(100);
    if (error) return res.status(503).json({ error: 'Campaign drafts could not be loaded. Check the campaign draft migration.' });
    return res.status(200).json({ drafts: (data || []).map(shapeDraft) });
  }

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  if (req.method === 'DELETE') {
    const { id } = body || {};
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: 'Invalid campaign draft.' });
    const { data, error } = await db.from('campaign_drafts').delete().eq('id', id).eq('user_id', user.id).select('id').maybeSingle();
    if (error) return res.status(503).json({ error: 'Campaign draft could not be deleted.' });
    if (!data) return res.status(404).json({ error: 'Campaign draft was not found.' });
    return res.status(200).json({ ok: true });
  }
  const { id, title, status, brief, platform, audience, voice, dayCount, plan } = body || {};
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    || typeof title !== 'string' || !title.trim() || title.length > 180
    || !['draft', 'ready'].includes(status)
    || typeof brief !== 'string' || !brief.trim() || brief.length > 3000
    || typeof platform !== 'string' || platform.length > 50
    || typeof audience !== 'string' || audience.length > 200
    || typeof voice !== 'string' || voice.length > 200
    || !Number.isInteger(dayCount) || dayCount < 3 || dayCount > 14
    || !validPlan(plan, dayCount) || JSON.stringify(plan).length > 150_000) {
    return res.status(400).json({ error: 'Campaign draft is incomplete or invalid.' });
  }

  const { data: existing, error: lookupError } = await db.from('campaign_drafts').select('user_id').eq('id', id).maybeSingle();
  if (lookupError) return res.status(503).json({ error: 'Campaign draft could not be checked before saving.' });
  if (existing && existing.user_id !== user.id) return res.status(404).json({ error: 'Campaign draft was not found.' });
  const { data, error } = await db.from('campaign_drafts').upsert({
    id, user_id: user.id, title: title.trim(), status, brief: brief.trim(), platform,
    audience, voice, day_count: dayCount, plan, updated_at: new Date().toISOString(),
  }, { onConflict: 'id' }).select('*').single();
  if (error) return res.status(400).json({ error: 'Campaign draft could not be saved.' });
  return res.status(200).json({ draft: shapeDraft(data) });
}
