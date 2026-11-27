import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../_lib/auth.js';

const defaults = {
  account_id: null,
  enabled: false,
  image_media_type: null,
  video_media_type: null,
  delay_minutes: 15,
  caption_template: '',
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Automatic publishing settings are unavailable.' });

  if (req.method === 'GET') {
    const { data, error } = await db.rpc('get_meta_publish_automation', { p_user_id: user.id });
    if (error) return res.status(503).json({ error: 'Automatic publishing settings could not be loaded.' });
    return res.status(200).json({ settings: data?.[0] || defaults });
  }

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  const settings = body?.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)
    || (settings.account_id !== null && typeof settings.account_id !== 'string')
    || typeof settings.enabled !== 'boolean'
    || (settings.image_media_type !== null && !['POST', 'STORY'].includes(settings.image_media_type))
    || (settings.video_media_type !== null && !['REEL', 'STORY'].includes(settings.video_media_type))
    || !Number.isInteger(settings.delay_minutes) || settings.delay_minutes < 2 || settings.delay_minutes > 10080
    || typeof settings.caption_template !== 'string' || settings.caption_template.length > 2200
    || (settings.enabled && !settings.image_media_type && !settings.video_media_type)) {
    return res.status(400).json({ error: 'Choose an account, format and delay for automatic publishing.' });
  }

  const { error } = await db.rpc('save_meta_publish_automation', {
    p_user_id: user.id,
    p_account_id: settings.account_id,
    p_enabled: settings.enabled,
    p_image_media_type: settings.image_media_type,
    p_video_media_type: settings.video_media_type,
    p_delay_minutes: settings.delay_minutes,
    p_caption_template: settings.caption_template,
  });
  if (error) return res.status(400).json({ error: 'Reconnect an account with publishing permission and check the automatic publishing options.' });
  const { data } = await db.rpc('get_meta_publish_automation', { p_user_id: user.id });
  return res.status(200).json({ settings: data?.[0] || defaults });
}
