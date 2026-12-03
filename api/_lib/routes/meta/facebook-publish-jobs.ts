import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireAdmin } from '../../auth.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireAdmin(req, res); if (!user) return;
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Facebook Page publishing storage is unavailable.' });

  if (req.method === 'GET') {
    const { data, error } = await db.rpc('list_meta_facebook_page_publish_jobs', { p_user_id: user.id });
    if (error) return res.status(503).json({ error: 'Facebook Page publishing history could not be loaded.' });
    const jobs = data || [];
    const paths = [...new Set<string>(jobs.map((job: any) => job.media_path).filter((path: unknown): path is string => typeof path === 'string'))];
    const signed = paths.length ? await db.storage.from('media').createSignedUrls(paths, 3600) : { data: [], error: null };
    const byPath = new Map((signed.data || []).map((item: any) => [item.path, item.signedUrl]));
    return res.status(200).json({ jobs: jobs.map(({ media_path, ...job }: any) => ({ ...job, media_url: media_path ? byPath.get(media_path) || null : null })) });
  }

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }

  if (body?.action === 'cancel') {
    if (typeof body.id !== 'string' || !uuid.test(body.id)) return res.status(400).json({ error: 'Invalid scheduled Facebook post.' });
    const { data, error } = await db.rpc('cancel_meta_facebook_page_publish_job', { p_user_id: user.id, p_id: body.id });
    if (error) return res.status(503).json({ error: 'Facebook post could not be cancelled.' });
    if (data !== true) return res.status(409).json({ error: 'This Facebook post is already publishing or has finished.' });
    return res.status(200).json({ ok: true });
  }

  const { pageConnectionId, generationId = null, caption, scheduledAt } = body || {};
  if (typeof pageConnectionId !== 'string' || !uuid.test(pageConnectionId)
    || generationId !== null && (typeof generationId !== 'string' || generationId.length > 160)
    || typeof caption !== 'string' || caption.length > 2200
    || !caption.trim() && !generationId
    || typeof scheduledAt !== 'string' || !Number.isFinite(Date.parse(scheduledAt))) {
    return res.status(400).json({ error: 'Choose a Facebook Page and provide post text or an image with a valid publishing time.' });
  }

  const { data, error } = await db.rpc('create_meta_facebook_page_publish_job', {
    p_user_id: user.id, p_page_connection_id: pageConnectionId, p_generation_id: generationId,
    p_caption: caption, p_scheduled_at: new Date(scheduledAt).toISOString(),
  });
  if (error) {
    const message = typeof error.message === 'string' ? error.message : '';
    if (message.includes('invalid Facebook publishing options')) return res.status(400).json({ error: 'Choose a time at least two minutes from now and within the next year.' });
    if (message.includes('Facebook Page publishing permission unavailable')) return res.status(409).json({ error: 'Reconnect this Facebook Page and grant publishing permission.' });
    if (message.includes('Facebook image')) return res.status(400).json({ error: 'The selected image is not available in your gallery.' });
    console.error('[facebook-publish-jobs] create failed', { code: error.code, message: message.slice(0, 200) });
    return res.status(503).json({ error: 'Facebook post could not be queued.' });
  }
  const row = Array.isArray(data) ? data[0] : null;
  if (!row?.id) return res.status(503).json({ error: 'Facebook post could not be queued.' });

  if (row.source_media_path) {
    const extension = row.source_media_path.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    if (!/^(png|jpe?g|webp|gif|avif|bmp|tiff?)$/.test(extension)) {
      await db.rpc('cancel_meta_facebook_page_publish_job', { p_user_id: user.id, p_id: row.id });
      return res.status(400).json({ error: 'Facebook Page posts support image files only for now.' });
    }
    const archivePath = `published-history-facebook/${user.id}/${row.id}.${extension}`;
    const { error: copyError } = await db.storage.from('media').copy(row.source_media_path, archivePath);
    if (copyError) {
      await db.rpc('cancel_meta_facebook_page_publish_job', { p_user_id: user.id, p_id: row.id });
      return res.status(503).json({ error: 'The image could not be saved to Facebook publication history.' });
    }
    const { data: saved, error: saveError } = await db.rpc('set_meta_facebook_page_publish_media', { p_user_id: user.id, p_id: row.id, p_media_path: archivePath });
    if (saveError || saved !== true) {
      await db.storage.from('media').remove([archivePath]);
      await db.rpc('cancel_meta_facebook_page_publish_job', { p_user_id: user.id, p_id: row.id });
      return res.status(503).json({ error: 'Facebook publication history could not be saved.' });
    }
  }
  return res.status(201).json({ id: row.id });
}
