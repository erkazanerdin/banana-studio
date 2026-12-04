import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../../auth.js';
import { cleanupPreparedImage } from '../../metaMediaCleanup.js';
import { decryptServerSecret } from '../../secretEncryption.js';

async function archiveQueuedMedia(db: any, userId: string, jobIds: string[], audio?: { title?: string; artist?: string }) {
  const copied: string[] = [];
  const archivedPaths: string[] = [];
  try {
    for (const jobId of jobIds) {
      // The publish RPC has already validated and stored the canonical media
      // path on the job. Read that snapshot instead of re-resolving a gallery
      // row, which can disappear or be hidden by schema/RLS changes between
      // queue creation and the history archive step.
      const { data: sourceRows, error: sourceError } = await db.rpc('get_meta_publish_job_archive_source', {
        p_user_id: userId, p_job_id: jobId,
      });
      const sourcePath = Array.isArray(sourceRows) ? sourceRows[0]?.media_path : null;
      if (sourceError || typeof sourcePath !== 'string') throw new Error('The selected media could not be archived for publication history.');
      if (!(sourcePath.startsWith(`${userId}/`) || sourcePath.startsWith(`openai/${userId}/`))) {
        throw new Error('The selected media is outside your private gallery and cannot be archived.');
      }
      const extension = sourcePath.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      if (!/^(mp4|mov|webm|png|jpe?g|webp|gif|avif|m4v)$/.test(extension)) throw new Error('This media file format cannot be kept in publication history.');
      const archivePath = `published-history/${userId}/${jobId}.${extension}`;
      const { error: copyError } = await db.storage.from('media').copy(sourcePath, archivePath);
      if (copyError) throw new Error('Publication media could not be copied to the private history archive.');
      copied.push(archivePath);
      const { data: persisted, error: saveError } = await db.rpc('set_meta_publish_job_archive', {
        p_user_id: userId, p_job_id: jobId, p_media_path: archivePath,
        p_media_kind: /^(mp4|mov|webm|m4v)$/.test(extension) ? 'video' : 'image',
        p_audio_title: audio?.title || null, p_audio_artist: audio?.artist || null,
      });
      if (saveError || persisted !== true) {
        console.error('[meta-publish-jobs] publication history archive RPC failed', {
          code: typeof saveError?.code === 'string' ? saveError.code : undefined,
          message: typeof saveError?.message === 'string' ? saveError.message : undefined,
          persisted,
        });
        throw new Error('Publication history could not be saved. Please retry.');
      }
      archivedPaths.push(archivePath);
    }
  } catch (cause) {
    const unsaved = copied.filter(path => !archivedPaths.includes(path));
    if (unsaved.length) await db.storage.from('media').remove(unsaved).catch(() => undefined);
    throw cause;
  }
}

const queueErrorReasons: Array<{ match: string; code: string; message: string }> = [
  { match: 'schedule time outside allowed window', code: 'SCHEDULE_TIME_OUT_OF_RANGE', message: 'Choose a publish time at least 2 minutes from now and within 365 days.' },
  { match: 'media not available', code: 'MEDIA_NOT_AVAILABLE', message: 'The selected media is still uploading or is not available in your gallery. Refresh the gallery and select it again.' },
  { match: 'media is outside account storage', code: 'MEDIA_STORAGE_MISMATCH', message: 'The selected video is not stored in your account’s cloud gallery. Upload it again before scheduling.' },
  { match: 'media type mismatch', code: 'MEDIA_TYPE_MISMATCH', message: 'Select a video for Reel publishing.' },
  { match: 'publishing permission unavailable', code: 'PUBLISH_PERMISSION_MISSING', message: 'Your Instagram account is missing publishing permission. Reconnect it in AI settings and grant publishing access.' },
  { match: 'invalid publishing options', code: 'INVALID_PUBLISH_OPTIONS', message: 'The publishing options are invalid. Check the selected account, caption, format, and schedule.' },
  { match: 'invalid Instagram Reel audio configuration', code: 'INVALID_REEL_AUDIO', message: 'Instagram music settings are invalid. Remove the track and retry, or reconnect the account through Facebook Login.' },
  { match: 'Instagram Reel audio could not be saved', code: 'REEL_AUDIO_SAVE_FAILED', message: 'Instagram music settings could not be saved for this Reel. Remove the track and retry.' },
  { match: 'Instagram Story videos must be 3 to 60 seconds long.', code: 'STORY_DURATION_UNSUPPORTED', message: 'Instagram Story videos must be 3 to 60 seconds long.' },
  { match: 'Instagram Reels must be 3 seconds to 15 minutes long.', code: 'REEL_DURATION_UNSUPPORTED', message: 'Instagram Reels must be 3 seconds to 15 minutes long.' },
  { match: 'Instagram Reels must be 15 minutes or shorter.', code: 'REEL_DURATION_UNSUPPORTED', message: 'Instagram Reels must be 15 minutes or shorter.' },
  { match: 'Instagram video publishing requires an MP4 or MOV file.', code: 'VIDEO_FORMAT_UNSUPPORTED', message: 'Instagram video publishing requires an MP4 or MOV file.' },
  { match: 'Instagram Story videos must be 100 MB or smaller.', code: 'STORY_FILE_TOO_LARGE', message: 'Instagram Story videos must be 100 MB or smaller.' },
  { match: 'Instagram Reels must be 300 MB or smaller.', code: 'REEL_FILE_TOO_LARGE', message: 'Instagram Reels must be 300 MB or smaller.' },
];

function queueFailure(error: any, fallback: string, rollbackMessage?: string) {
  const databaseMessage = typeof error?.message === 'string' ? error.message : '';
  const reason = queueErrorReasons.find(item => databaseMessage.includes(item.match));
  if (reason) return { status: 400, body: { error: reason.message, errorCode: reason.code } };

  // Keep PostgREST's diagnostic on the server while returning no database
  // internals or user media paths to the browser.
  console.error('[meta-publish-jobs] queue RPC failed', {
    code: typeof error?.code === 'string' ? error.code : undefined,
    message: databaseMessage || 'Unknown database error',
  });
  return {
    status: 503,
    body: { error: rollbackMessage || fallback, errorCode: 'QUEUE_VALIDATION_FAILED' },
  };
}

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
    const paths: string[] = [...new Set<string>(jobs.map((job: any) => job.media_path).filter((path: unknown): path is string => typeof path === 'string'))];
    const signedResult = paths.length ? await db.storage.from('media').createSignedUrls(paths, 60 * 60) : { data: [], error: null };
    const signedByPath = new Map((signedResult.data || []).map((item: any) => [item.path, item.signedUrl]));
    const safeJobs = jobs.map(({ media_path, ...job }: any) => ({ ...job, media_url: signedByPath.get(media_path) || null }));
    const last = jobs.at(-1);
    const nextCursor = jobs.length === 100 && last ? { createdAt: last.created_at, id: last.id } : null;
    return res.status(200).json({ jobs: safeJobs, nextCursor });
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
  const publicationSnapshot = body?.publicationSnapshot && typeof body.publicationSnapshot === 'object' && !Array.isArray(body.publicationSnapshot) ? body.publicationSnapshot : {};
  if (Buffer.byteLength(JSON.stringify(publicationSnapshot), 'utf8') > 30_000) return res.status(400).json({ error: 'Publication details are too large to archive.' });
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
        const failure = queueFailure(error, 'Campaign could not be fully scheduled.', 'Campaign could not be fully scheduled. Any earlier items were cancelled.');
        return res.status(failure.status).json(failure.body);
      }
      if (Array.isArray(data)) ids.push(...data);
      try {
        const itemIds: string[] = Array.isArray(data) ? data : [];
        await archiveQueuedMedia(db, user.id, itemIds);
        const snapshot = { version: 1, campaign: true, headline: String(item.headline || '').slice(0, 500), caption_instruction: '', media_prompt: String(item.mediaPrompt || '').slice(0, 12_000), campaign_visual_prompt: String(item.visualPrompt || '').slice(0, 12_000), publish_now: false, research_sources: false, sources: [], media_type: item.mediaType, scheduled_at: item.scheduledAt };
        for (const id of itemIds) {
          const { data: persisted, error: snapshotError } = await db.rpc('set_meta_publish_job_snapshot', { p_user_id: user.id, p_job_id: id, p_snapshot: snapshot });
          if (snapshotError || persisted !== true) throw new Error('Publication details could not be saved. Please retry.');
        }
      }
      catch (cause) {
        for (const id of ids) {
          await db.rpc('cancel_meta_publish_job', { p_user_id: user.id, p_id: id });
          await cleanupPreparedImage(db, id);
        }
        const message = cause instanceof Error ? cause.message : 'Campaign media could not be archived.';
        return res.status(503).json({ error: message, errorCode: 'PUBLISH_HISTORY_ARCHIVE_FAILED' });
      }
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
      || !Number.isInteger(videoVolume) || videoVolume < 0 || videoVolume > 100)) {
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
    const failure = queueFailure(error, 'Queue could not be created because of a server error. Please try again.');
    return res.status(failure.status).json(failure.body);
  }
  try {
    const jobIds = Array.isArray(data) ? data : [];
    await archiveQueuedMedia(db, user.id, jobIds, audioId ? { title: body.audioTitle, artist: body.audioArtist } : undefined);
    const snapshot = {
      version: 1,
      ...publicationSnapshot,
      media_prompt: typeof publicationSnapshot.media_prompt === 'string' ? publicationSnapshot.media_prompt.slice(0, 12_000) : '',
      caption_instruction: typeof publicationSnapshot.caption_instruction === 'string' ? publicationSnapshot.caption_instruction.slice(0, 3_000) : '',
      research_sources: publicationSnapshot.research_sources === true,
      sources: Array.isArray(publicationSnapshot.sources) ? publicationSnapshot.sources.slice(0, 12).map((source: any) => ({ title: String(source?.title || '').slice(0, 300), url: String(source?.url || '').slice(0, 1000), domain: String(source?.domain || '').slice(0, 200) })) : [],
      account_ids: accountIds,
      media_type: mediaType,
      publish_now: publicationSnapshot.publish_now === true,
      scheduled_at: new Date(scheduledAt).toISOString(),
      audio_id: audioId || null,
      audio_title: body.audioTitle || null,
      audio_artist: body.audioArtist || null,
      audio_volume: audioId ? audioVolume : null,
      video_volume: audioId ? videoVolume : null,
    };
    for (const id of jobIds) {
      const { data: persisted, error: snapshotError } = await db.rpc('set_meta_publish_job_snapshot', { p_user_id: user.id, p_job_id: id, p_snapshot: snapshot });
      if (snapshotError || persisted !== true) throw new Error('Publication details could not be saved. Please retry.');
    }
  } catch (cause) {
    const jobIds = Array.isArray(data) ? data : [];
    for (const id of jobIds) {
      await db.rpc('cancel_meta_publish_job', { p_user_id: user.id, p_id: id });
      await cleanupPreparedImage(db, id);
    }
    return res.status(503).json({ error: cause instanceof Error ? cause.message : 'Publication history could not be saved.', errorCode: 'PUBLISH_HISTORY_ARCHIVE_FAILED' });
  }
  return res.status(201).json({ ids: data, id: Array.isArray(data) ? data[0] : null });
}
