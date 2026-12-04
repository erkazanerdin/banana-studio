import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireAdmin } from '../../auth.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST', 'DELETE'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireAdmin(req, res); if (!user) return;
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Facebook draft storage is unavailable.' });

  if (req.method === 'GET') {
    const { data, error } = await db.rpc('list_meta_facebook_page_post_drafts', { p_user_id: user.id });
    if (error) return res.status(503).json({ error: 'Facebook drafts could not be loaded.' });
    return res.status(200).json({ drafts: data || [] });
  }

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }

  if (req.method === 'DELETE') {
    if (typeof body?.id !== 'string' || !uuid.test(body.id)) return res.status(400).json({ error: 'Invalid draft.' });
    const { data, error } = await db.rpc('delete_meta_facebook_page_post_draft', { p_user_id: user.id, p_id: body.id });
    if (error) return res.status(503).json({ error: 'Facebook draft could not be deleted.' });
    if (!data) return res.status(404).json({ error: 'Facebook draft not found.' });
    return res.status(200).json({ ok: true });
  }

  const { id = null, generationId = null, title, payload } = body || {};
  if (id !== null && (typeof id !== 'string' || !uuid.test(id))
    || generationId !== null && (typeof generationId !== 'string' || generationId.length > 100)
    || typeof title !== 'string' || !title.trim() || title.length > 100
    || !payload || typeof payload !== 'object' || Array.isArray(payload)
    || JSON.stringify(payload).length > 30000) return res.status(400).json({ error: 'Provide valid Facebook draft content.' });

  const { data, error } = await db.rpc('save_meta_facebook_page_post_draft', {
    p_user_id: user.id, p_id: id, p_generation_id: generationId, p_title: title.trim(), p_payload: payload,
  });
  if (error) {
    console.error('Facebook Page draft save RPC failed:', { code: error.code, message: error.message?.slice(0, 200) });
    return res.status(400).json({ error: error.message?.includes('invalid Facebook draft') ? 'The selected image is not available for a draft.' : 'Facebook draft could not be saved.' });
  }
  return res.status(200).json({ id: data });
}
