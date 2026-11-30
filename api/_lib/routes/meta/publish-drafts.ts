import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../../auth.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET','POST','DELETE'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Publishing storage is unavailable.' });
  if (req.method === 'GET') {
    const { data, error } = await db.rpc('list_meta_instagram_post_drafts', { p_user_id: user.id });
    if (error) {
      console.error('Instagram drafts list RPC failed:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      return res.status(503).json({ error: 'Instagram taslakları yüklenemedi. Sunucu günlüklerinde listeleme hatasının ayrıntıları bulunuyor.' });
    }
    return res.status(200).json({ drafts: data || [] });
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  if (req.method === 'DELETE') {
    if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) return res.status(400).json({ error: 'Invalid draft.' });
    const { data, error } = await db.rpc('delete_meta_instagram_post_draft', { p_user_id: user.id, p_id: body.id });
    if (error) return res.status(503).json({ error: 'Instagram draft could not be deleted.' });
    if (!data) return res.status(404).json({ error: 'Instagram draft not found.' });
    return res.status(200).json({ ok: true });
  }
  const { id = null, generationId, title, payload } = body || {};
  if (id !== null && (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))
    || typeof generationId !== 'string' || generationId.length > 100
    || typeof title !== 'string' || !title.trim() || title.length > 100
    || !payload || typeof payload !== 'object' || Array.isArray(payload)
    || JSON.stringify(payload).length > 30000) return res.status(400).json({ error: 'Choose a saved image and provide valid draft content.' });
  const { data, error } = await db.rpc('save_meta_instagram_post_draft', {
    p_user_id: user.id, p_id: id, p_generation_id: generationId, p_title: title.trim(), p_payload: payload,
  });
  if (error) {
    console.error('Instagram draft save RPC failed:', {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    return res.status(400).json({ error: error.message?.includes('invalid Instagram draft') ? 'The selected image is not available for a draft.' : 'Instagram draft could not be saved.' });
  }
  return res.status(200).json({ id: data });
}
