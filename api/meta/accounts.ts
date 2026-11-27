import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../_lib/auth.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Secure account storage is unavailable.' });
  if (req.method === 'GET') {
    const { data, error } = await db.rpc('list_meta_instagram_accounts', { p_user_id: user.id });
    if (error) return res.status(503).json({ error: 'Instagram accounts could not be loaded.' });
    return res.status(200).json({ accounts: data || [] });
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  if (body?.action !== 'disconnect' || typeof body.id !== 'string') return res.status(400).json({ error: 'Invalid disconnect request.' });
  const { error } = await db.rpc('delete_meta_instagram_account', { p_user_id: user.id, p_id: body.id });
  if (error) return res.status(503).json({ error: 'Instagram account could not be disconnected.' });
  return res.status(200).json({ ok: true });
}
