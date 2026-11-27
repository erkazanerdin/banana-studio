import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../_lib/auth.js';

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
    return res.status(200).json({ settings: data || [] });
  }

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  const settings = body?.settings;
  if (!Array.isArray(settings) || settings.length > 20) return res.status(400).json({ error: 'Invalid automatic publishing settings.' });
  const accountIds = new Set<string>();
  for (const setting of settings) {
    if (!setting || typeof setting !== 'object' || Array.isArray(setting)
      || typeof setting.account_id !== 'string' || !setting.account_id
      || accountIds.has(setting.account_id)
      || typeof setting.enabled !== 'boolean'
      || (setting.image_media_type !== null && !['POST', 'STORY'].includes(setting.image_media_type))
      || (setting.video_media_type !== null && !['REEL', 'STORY'].includes(setting.video_media_type))
      || !Number.isInteger(setting.delay_minutes) || setting.delay_minutes < 2 || setting.delay_minutes > 10080
      || typeof setting.caption_template !== 'string' || setting.caption_template.length > 2200
      || (setting.enabled && !setting.image_media_type && !setting.video_media_type)) {
      return res.status(400).json({ error: 'Choose a unique account, format and delay for each automatic publishing rule.' });
    }
    accountIds.add(setting.account_id);
  }

  for (const setting of settings) {
    const { error } = await db.rpc('save_meta_publish_automation', {
      p_user_id: user.id,
      p_account_id: setting.account_id,
      p_enabled: setting.enabled,
      p_image_media_type: setting.image_media_type,
      p_video_media_type: setting.video_media_type,
      p_delay_minutes: setting.delay_minutes,
      p_caption_template: setting.caption_template,
    });
    if (error) return res.status(400).json({ error: `Could not save automatic publishing for account ${setting.account_id}. Reconnect it with publishing permission and try again.` });
  }
  const { data, error } = await db.rpc('get_meta_publish_automation', { p_user_id: user.id });
  if (error) return res.status(503).json({ error: 'Automatic publishing settings could not be reloaded.' });
  return res.status(200).json({ settings: data || [] });
}
