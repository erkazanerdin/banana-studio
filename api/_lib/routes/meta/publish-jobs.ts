import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../../auth.js';
import { cleanupPreparedImage } from '../../metaMediaCleanup.js';
import { decryptServerSecret } from '../../secretEncryption.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET','POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Publishing storage is unavailable.' });
  if (req.method === 'GET') {
    const before = typeof req.query?.beforeCreatedAt === 'string' ? req.query.beforeCreatedAt : null;
    const beforeId = typeof req.query?.beforeId === 'string' ? req.query.beforeId : null;
    if ((before === null) !== (beforeId === null) || before !== null && (!Number.isFinite(Date.parse(before)) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(beforeId || ''))) {
      return res.status(400).json({ error: 'Invalid publishing history cursor.' });
    }
    const { data, error } = await db.rpc('list_meta_publish_jobs_history_page', {
      p_user_id: user.id,
      // Preserve database timestamp precision so a record is never repeated at page boundaries.
      p_before_created_at: before,
      p_before_id: beforeId,
      p_limit: 100,
    });
    if (error) return res.status(503).json({ error: 'Publishing history could not be loaded.' });
    const jobs = data || [];
    const last = jobs.at(-1);
    const nextCursor = jobs.length === 100 && last ? { createdAt: last.created_at, id: last.id } : null;
    return res.status(200).json({ jobs, nextCursor });
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  if (body?.action === 'cancel') {
    if (typeof body?.id !== 'string') return res.status(400).json({ error: 'Invalid scheduled post.' });
    const { data, error } = await db.rpc('cancel_meta_publish_job', { p_user_id: user.id, p_id: body.id });
    if (error) return res.status(503).json({ error: 'Scheduled post could not be cancelled.' });
    if (data !== true) return res.status(409).json({ error: 'This post is already being published or has finished.' });
    await cleanupPreparedImage(db, body.id);
    return res.status(200).json({ ok: true });
  }
  const { generationId, mediaType, caption, scheduledAt, audioId, audioVolume = 100, videoVolume = 100 } = body || {};
  const accountIds: unknown = Array.isArray(body?.accountIds) ? body.accountIds : typeof body?.accountId === 'string' ? [body.accountId] : null;
  if (body?.campaign === true) {
    if (body.audioId) return res.status(400).json({ error: 'Instagram music can be selected for an individual Reel schedule.' });
    const items: unknown = body.items;
    if (!Array.isArray(accountIds) || accountIds.length < 1 || accountIds.length > 20
      || accountIds.some(id => typeof id !== 'string' || !id) || new Set(accountIds).size !== accountIds.length
      || !Array.isArray(items) || items.length < 1 || items.length > 14
      || items.some(item => !item || typeof item.generationId !== 'string' || !item.generationId
        || !['POST','REEL','STORY'].includes(item.mediaType) || typeof item.caption !== 'string' || item.caption.length > 2200
        || typeof item.scheduledAt !== 'string' || !Number.isFinite(Date.parse(item.scheduledAt)))) {
      return res.status(400).json({ error: 'Choose eligible media and valid schedule details for every campaign day.' });
    }
    const normalized = items.map(item => ({ ...item, scheduledAt: new Date(item.scheduledAt).toISOString() }));
    const earliestAllowed = Date.now() + 10 * 60_000;
    if (normalized.some(item => Date.parse(item.scheduledAt) < earliestAllowed || Date.parse(item.scheduledAt) > Date.now() + 365 * 24 * 60 * 60_000)) {
      return res.status(400).json({ error: 'Campaign schedules must start at least ten minutes from now and within 365 days.' });
    }
    const ids: string[] = [];
    for (const item of normalized) {
      const { data, error } = await db.rpc('create_meta_publish_jobs', {
        p_user_id: user.id, p_account_ids: accountIds, p_generation_id: item.generationId,
        p_media_type: item.mediaType, p_caption: item.caption, p_scheduled_at: item.scheduledAt,
      });
      if (error) {
        for (const id of ids) {
          await db.rpc('cancel_meta_publish_job', { p_user_id: user.id, p_id: id });
          await cleanupPreparedImage(db, id);
        }
        const allowedErrors = [
          'Instagram Story videos must be 3 to 60 seconds long.',
          'Instagram Reels must be 3 seconds to 15 minutes long.',
          'Instagram Reels must be 15 minutes or shorter.',
          'Instagram video publishing requires an MP4 or MOV file.',
          'Instagram Story videos must be 100 MB or smaller.',
          'Instagram Reels must be 300 MB or smaller.',
        ];
        const message = allowedErrors.find(candidate => error.message?.includes(candidate));
        return res.status(400).json({ error: message || 'Campaign could not be fully scheduled. Any earlier items were cancelled.' });
      }
      if (Array.isArray(data)) ids.push(...data);
    }
    return res.status(201).json({ ids });
  }
  if (!Array.isArray(accountIds) || accountIds.length < 1 || accountIds.length > 20
    || accountIds.some(id => typeof id !== 'string' || !id) || new Set(accountIds).size !== accountIds.length
    || typeof generationId !== 'string' || !['POST','REEL','STORY'].includes(mediaType)
    || typeof caption !== 'string' || caption.length > 2200 || typeof scheduledAt !== 'string' || !Number.isFinite(Date.parse(scheduledAt))) {
    return res.status(400).json({ error: 'Choose one or more unique accounts and enter valid media, caption and schedule details.' });
  }
  if (audioId !== undefined && audioId !== null && audioId !== ''
    && (typeof audioId !== 'string' || !/^\d{5,30}$/.test(audioId) || mediaType !== 'REEL'
      || !Number.isInteger(audioVolume) || audioVolume < 1 || audioVolume > 100
      || !Number.isInteger(videoVolume) || videoVolume < 1 || videoVolume > 100)) {
    return res.status(400).json({ error: 'Instagram music can only be attached to Reels. Choose a valid track and volume.' });
  }
  if (audioId) {
    for (const accountId of accountIds as string[]) {
      const { data: rows, error: accountError } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: accountId });
      const account = Array.isArray(rows) ? rows[0] : null;
      if (accountError || !account) return res.status(400).json({ error: 'An Instagram account could not be verified for music publishing.' });
      try {
        const credentials = JSON.parse(decryptServerSecret(`meta-instagram:${user.id}:${account.instagram_user_id}:v1`, {
          ciphertext: account.ciphertext, nonce: account.nonce, auth_tag: account.auth_tag,
        }));
        if (credentials.version !== 2 || credentials.authMethod === 'instagram_login' || !credentials.userAccessToken) {
          return res.status(409).json({ error: 'Instagram music is available only for accounts connected through Facebook Login. Remove Instagram Login accounts from this schedule.' });
        }
      } catch (cause) {
        if (cause instanceof SyntaxError) return res.status(401).json({ error: 'Reconnect an Instagram account before scheduling music.' });
        return res.status(401).json({ error: 'Reconnect an Instagram account before scheduling music.' });
      }
    }
  }
  const { data, error } = audioId
    ? await db.rpc('create_meta_publish_jobs_with_audio', {
      p_user_id: user.id, p_account_ids: accountIds, p_generation_id: generationId,
      p_media_type: mediaType, p_caption: caption, p_scheduled_at: new Date(scheduledAt).toISOString(),
      p_audio_id: audioId, p_audio_volume: audioVolume, p_video_volume: videoVolume,
    })
    : await db.rpc('create_meta_publish_jobs', {
      p_user_id: user.id, p_account_ids: accountIds, p_generation_id: generationId,
      p_media_type: mediaType, p_caption: caption, p_scheduled_at: new Date(scheduledAt).toISOString(),
    });
  if (error) {
    const allowedErrors = [
      'Instagram Story videos must be 3 to 60 seconds long.',
      'Instagram Reels must be 3 seconds to 15 minutes long.',
      'Instagram Reels must be 15 minutes or shorter.',
      'Instagram video publishing requires an MP4 or MOV file.',
      'Instagram Story videos must be 100 MB or smaller.',
      'Instagram Reels must be 300 MB or smaller.',
    ];
    const message = allowedErrors.find(candidate => error.message?.includes(candidate));
    return res.status(400).json({ error: message || 'The media or schedule is not eligible for publishing.' });
  }
  return res.status(201).json({ ids: data, id: Array.isArray(data) ? data[0] : null });
}
