import type { VercelRequest, VercelResponse } from '@vercel/node';
import { MODEL_ROUTES, type ProviderChoice } from '../../../src/lib/providers.js';
import { applyCors, createServiceRoleClient, requireUser } from '../auth.js';

const readPreferences = async (db: any, userId: string) => {
  const { data, error } = await db.rpc('list_user_provider_preferences', { p_user_id: userId });
  if (error) throw new Error('Provider preferences could not be loaded.');
  return Object.fromEntries((data || []).map((row: { model: string; provider: ProviderChoice }) => [row.model, row.provider]));
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET','POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Provider preference storage is unavailable.' });
  if (req.method === 'GET') {
    try { return res.status(200).json({ preferences: await readPreferences(db, user.id) }); }
    catch (error) { return res.status(503).json({ error: (error as Error).message }); }
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  const preferences = body?.preferences;
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences) || Object.keys(preferences).length > 16) return res.status(400).json({ error: 'Invalid provider preferences.' });
  for (const [model, provider] of Object.entries(preferences)) {
    if (!MODEL_ROUTES[model] || typeof provider !== 'string' || (provider !== 'auto' && (provider === 'codex' || !MODEL_ROUTES[model].includes(provider as any)))) {
      return res.status(400).json({ error: 'One or more provider choices are not available for that model.' });
    }
  }
  const { error } = await db.rpc('save_user_provider_preferences', { p_user_id: user.id, p_preferences: preferences });
  if (error) return res.status(400).json({ error: 'Provider preferences could not be saved.' });
  try { return res.status(200).json({ preferences: await readPreferences(db, user.id) }); }
  catch (error) { return res.status(503).json({ error: (error as Error).message }); }
}
