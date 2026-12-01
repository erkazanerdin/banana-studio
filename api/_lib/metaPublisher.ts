import sharp from 'sharp';
import { decryptServerSecret, encryptServerSecret } from './secretEncryption.js';

const graphVersion = () => process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
const graphUrl = (path: string) => `https://graph.facebook.com/${graphVersion()}/${path}`;
const instagramGraphUrl = (path: string) => `https://graph.instagram.com/${graphVersion()}/${path}`;
export const META_PUBLISH_QUOTA_WAIT_MESSAGE = 'Instagram publishing quota reached. This post will retry automatically.';
const request = async (url: string, init?: RequestInit) => {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new MetaPublishError(typeof data?.error?.message === 'string' ? data.error.message : 'Meta rejected the publishing request.', response.status);
  return data;
};

export class MetaPublishError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = status === undefined || status === 408 || status === 429 || status >= 500) { super(message); }
}

type StoredMetaCredentials = {
  version?: number;
  authMethod?: string;
  accessToken?: string;
  userAccessToken?: string;
  pageAccessToken?: string;
  pageId?: string;
};

function readStoredCredentials(job: any): StoredMetaCredentials {
  const decrypted = decryptServerSecret(`meta-instagram:${job.user_id}:${job.instagram_user_id}:v1`, {
    ciphertext: job.token_ciphertext, nonce: job.token_nonce, auth_tag: job.token_auth_tag,
  });
  try { return JSON.parse(decrypted) as StoredMetaCredentials; }
  catch { throw new MetaPublishError('Instagram account credentials are invalid. Reconnect the account.', 401, false); }
}

function apiUrl(job: any, path: string) {
  const credentials = readStoredCredentials(job);
  return credentials.authMethod === 'instagram_login' && credentials.version === 3
    ? instagramGraphUrl(path)
    : graphUrl(path);
}

async function persistCredentials(db: any, job: any, credentials: StoredMetaCredentials, expiresIn: number) {
  const encrypted = encryptServerSecret(`meta-instagram:${job.user_id}:${job.instagram_user_id}:v1`, JSON.stringify(credentials));
  const { error } = await db.rpc('refresh_meta_instagram_token', {
    p_user_id: job.user_id, p_account_id: job.account_id, p_ciphertext: encrypted.ciphertext,
    p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
    p_token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
  });
  if (error) throw new MetaPublishError('Refreshed Instagram token could not be saved.', 503);
}

export async function resolveMetaToken(db: any, job: any): Promise<string> {
  let credentials = readStoredCredentials(job);
  const expiresAt = Date.parse(job.token_expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new MetaPublishError('Instagram access expired. Reconnect the account.', 401, false);

  if (credentials.version === 3 && credentials.authMethod === 'instagram_login' && credentials.accessToken) {
    if (expiresAt - Date.now() < 7 * 24 * 60 * 60_000) {
      const refreshUrl = new URL('https://graph.instagram.com/refresh_access_token');
      refreshUrl.search = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: credentials.accessToken }).toString();
      const refreshed = await request(refreshUrl.toString()) as { access_token?: string; expires_in?: number };
      const expiresIn = Number(refreshed.expires_in);
      if (!refreshed.access_token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
        throw new MetaPublishError('Instagram Login token refresh response was incomplete.', 502, false);
      }
      credentials = { ...credentials, accessToken: refreshed.access_token };
      await persistCredentials(db, job, credentials, expiresIn);
    }
    return credentials.accessToken;
  }

  if (credentials.version !== 2 || !credentials.userAccessToken || !credentials.pageAccessToken || !credentials.pageId) {
    throw new MetaPublishError('Instagram account credentials are unsupported. Reconnect the account.', 401, false);
  }
  // Facebook user tokens are refreshed before expiry, then Meta returns a new
  // Page access token for this account. Publishing calls must use that Page token.
  if (expiresAt - Date.now() < 7 * 24 * 60 * 60_000) {
    const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
    const appSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
    if (!appId || !appSecret) throw new MetaPublishError('Facebook Login token refresh is not configured.', 503, false);
    const refreshUrl = new URL(graphUrl('oauth/access_token'));
    refreshUrl.search = new URLSearchParams({
      grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret,
      fb_exchange_token: credentials.userAccessToken,
    }).toString();
    const refreshed = await request(refreshUrl.toString()) as { access_token?: string; expires_in?: number };
    if (!refreshed.access_token || !refreshed.expires_in) throw new MetaPublishError('Facebook token refresh response was incomplete.', 502, false);
    const pageListUrl = new URL(graphUrl('me/accounts'));
    pageListUrl.search = new URLSearchParams({
      fields: 'id,access_token,instagram_business_account{id}', limit: '100',
    }).toString();
    const pageList = await request(pageListUrl.toString(), { headers: { Authorization: `Bearer ${refreshed.access_token}` } }) as {
      data?: Array<{ id?: string | number; access_token?: string; instagram_business_account?: { id?: string | number } }>;
    };
    const page = pageList.data?.find(item => String(item.id || '') === credentials.pageId
      && String(item.instagram_business_account?.id || '') === String(job.instagram_user_id));
    if (!page?.access_token) throw new MetaPublishError('The Instagram account is no longer connected to its Facebook Page. Reconnect it.', 401, false);
    credentials = { ...credentials, userAccessToken: refreshed.access_token, pageAccessToken: page.access_token };
    await persistCredentials(db, job, credentials, refreshed.expires_in);
  }
  return credentials.pageAccessToken;
}

export async function ensurePublishContainer(db: any, job: any, token: string): Promise<string> {
  if (job.container_id) return job.container_id;
  const storage = db.storage.from('media');
  const { data: signed, error: signedUrlError } = await storage.createSignedUrl(job.media_path, 6 * 60 * 60);
  if (signedUrlError || !signed?.signedUrl) throw new MetaPublishError('Saved media could not be opened for publishing.', 404, false);
  let mediaUrl = signed.signedUrl;
  const isVideo = /\.(mp4|mov|m4v|webm)(?:$|\?)/i.test(job.media_path);
  if (job.media_type !== 'REEL' && !isVideo) {
    const imageResponse = await fetch(mediaUrl, { signal: AbortSignal.timeout(15_000) });
    if (!imageResponse.ok) throw new MetaPublishError('Saved image could not be read for publishing.', imageResponse.status);
    const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
    // Apply EXIF orientation before reading dimensions: metadata() reports the
    // stored pixel dimensions, while rotate() swaps them for portrait photos.
    // Cropping with the pre-rotation dimensions can otherwise select outside
    // the normalized image and fail the scheduled post.
    const orientedBytes = await sharp(imageBytes).rotate().toBuffer();
    const source = sharp(orientedBytes);
    const imageSize = await source.metadata();
    if (!imageSize.width || !imageSize.height) throw new MetaPublishError('Image dimensions could not be read.', 422, false);
    const ratio = imageSize.width / imageSize.height;
    let normalized = source;
    if (job.media_type === 'POST' && ratio < 0.8) {
      const cropHeight = Math.max(1, Math.floor(imageSize.width / 0.8));
      normalized = source.extract({ left: 0, top: Math.max(0, Math.floor((imageSize.height - cropHeight) / 2)), width: imageSize.width, height: Math.min(imageSize.height, cropHeight) });
    } else if (job.media_type === 'POST' && ratio > 1.91) {
      const cropWidth = Math.max(1, Math.floor(imageSize.height * 1.91));
      normalized = source.extract({ left: Math.max(0, Math.floor((imageSize.width - cropWidth) / 2)), top: 0, width: Math.min(imageSize.width, cropWidth), height: imageSize.height });
    }
    const maxImageBytes = 8 * 1024 * 1024;
    let quality = 86;
    let width = 1440;
    let height = job.media_type === 'STORY' ? 2560 : 1800;
    let jpeg = Buffer.alloc(0);
    for (let attempt = 0; attempt < 10; attempt++) {
      jpeg = await normalized.clone().resize({ width, height, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true }).toBuffer();
      if (jpeg.length <= maxImageBytes) break;
      if (quality > 56) quality = Math.max(56, quality - 10);
      else if (width > 320) {
        width = Math.max(320, Math.floor(width * 0.85));
        height = Math.max(400, Math.floor(height * 0.85));
      } else break;
    }
    if (jpeg.length > maxImageBytes) throw new MetaPublishError('Instagram images must be 8 MB or smaller after conversion.', 413, false);
    const jpegPath = `meta-publish/${job.id}.jpg`;
    const { error: uploadError } = await storage.upload(jpegPath, jpeg, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
    if (uploadError) throw new MetaPublishError('Instagram image could not be prepared.', 503);
    const { data: jpegSigned, error: signError } = await storage.createSignedUrl(jpegPath, 6 * 60 * 60);
    if (signError || !jpegSigned?.signedUrl) throw new MetaPublishError('Prepared Instagram image could not be opened.', 503);
    mediaUrl = jpegSigned.signedUrl;
  }
  const fields = new URLSearchParams();
  if (job.media_type === 'POST') { fields.set('media_type', 'IMAGE'); fields.set('image_url', mediaUrl); }
  else if (job.media_type === 'REEL') { fields.set('media_type', 'REELS'); fields.set('video_url', mediaUrl); fields.set('share_to_feed', 'true'); }
  else {
    fields.set('media_type', 'STORIES');
    fields.set(isVideo ? 'video_url' : 'image_url', mediaUrl);
  }
  if (job.audio_id) {
    if (job.media_type !== 'REEL') throw new MetaPublishError('Instagram music can only be attached to Reels.', 422, false);
    fields.set('audio_configuration', JSON.stringify({
      audio_id: String(job.audio_id),
      audio_volume: Math.min(100, Math.max(1, Number(job.audio_volume) || 100)),
      video_volume: Math.min(100, Math.max(0, Number.isFinite(Number(job.video_volume)) ? Number(job.video_volume) : 100)),
    }));
  }
  fields.set('is_ai_generated', 'true');
  if (job.caption && job.media_type !== 'STORY') fields.set('caption', job.caption);
  const created = await request(apiUrl(job, `${encodeURIComponent(job.instagram_user_id)}/media`), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: fields,
  }) as { id?: string };
  if (!created.id) throw new MetaPublishError('Meta did not create a media container.', 502);
  const { error: persistError } = await db.rpc('update_meta_publish_job', {
    p_id: job.id, p_status: 'processing', p_container_id: created.id, p_container_created_at: new Date().toISOString(),
    p_error: null, p_retry_seconds: 60,
  });
  if (persistError) throw new MetaPublishError('Instagram media container could not be recorded.', 503);
  return created.id;
}

/** Avoid creating a container when Meta already reports a full publishing
 * quota. `publishReadyContainer` checks again at the publish endpoint. */
export async function hasPublishCapacity(job: any, token: string): Promise<boolean> {
  const limitUrl = new URL(apiUrl(job, `${encodeURIComponent(job.instagram_user_id)}/content_publishing_limit`));
  limitUrl.search = new URLSearchParams({ fields: 'quota_usage,config' }).toString();
  const limit = await request(limitUrl.toString(), { headers: { Authorization: `Bearer ${token}` } }) as { data?: Array<{ quota_usage?: number; config?: { quota_total?: number } }> };
  const quota = limit.data?.[0];
  if (!quota || !Number.isFinite(Number(quota.quota_usage))) throw new MetaPublishError('Instagram publishing quota could not be read.', 502);
  // Prefer Meta's current endpoint config (quota_total is currently 50).
  // Keep the fallback conservative if that field is missing.
  const configuredTotal = Number(quota.config?.quota_total);
  const total = Number.isSafeInteger(configuredTotal) && configuredTotal > 0 ? configuredTotal : 50;
  return Number(quota.quota_usage) < total;
}

export async function publishReadyContainer(db: any, job: any, token: string, containerId: string): Promise<'waiting'|'completed'> {
  const statusUrl = new URL(apiUrl(job, encodeURIComponent(containerId)));
  // The Instagram container status endpoint exposes `status_code` and `status`.
  // Asking for `error_code` makes Graph API reject the entire request with
  // (#100) Tried accessing nonexisting field (error_code), preventing every
  // Reel from reaching media_publish.
  statusUrl.search = new URLSearchParams({ fields: 'status_code,status' }).toString();
  const status = await request(statusUrl.toString(), { headers: { Authorization: `Bearer ${token}` } }) as { status_code?: string; status?: string };
  if (status.status_code === 'PUBLISHED') {
    const { error } = await db.rpc('update_meta_publish_job', { p_id: job.id, p_status: 'completed', p_error: null });
    if (error) throw new MetaPublishError('Published status could not be saved.', 503);
    return 'completed';
  }
  if (status.status_code === 'IN_PROGRESS') {
    const age = job.container_created_at ? Date.now() - Date.parse(job.container_created_at) : 0;
    if (age > 5 * 60_000) throw new MetaPublishError('Instagram media processing timed out. Try scheduling this post again.', 422, false);
    const { error } = await db.rpc('update_meta_publish_job', { p_id: job.id, p_status: 'scheduled', p_retry_seconds: 60, p_error: null });
    if (error) throw new MetaPublishError('Media processing status could not be saved.', 503);
    return 'waiting';
  }
  if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
    const detail = typeof status.status === 'string' && status.status.trim() && status.status.trim().toUpperCase() !== status.status_code
      ? status.status.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
      : '';
    if (status.status_code === 'ERROR' && /2207082/.test(detail) && Number(job.transcode_retries || 0) === 0) {
      const { data: retried, error } = await db.rpc('retry_meta_publish_transcode', { p_id: job.id });
      if (error || retried !== true) throw new MetaPublishError('Instagram could not process this media. The automatic fresh-container retry could not be scheduled.', 503);
      return 'waiting';
    }
    const explanation = detail ? ` ${detail}` : ' Try an H.264 MP4 video and try again.';
    throw new MetaPublishError(`Instagram could not process this media.${explanation}`, 422, false);
  }
  if (status.status_code !== 'FINISHED') throw new MetaPublishError('Instagram returned an unknown media status.', 502);
  // Meta enforces the rolling publishing limit at media_publish. Recheck here
  // because a container may have been created before the account reached quota.
  if (!await hasPublishCapacity(job, token)) {
    const { error } = await db.rpc('update_meta_publish_job', {
      p_id: job.id, p_status: 'scheduled', p_error: META_PUBLISH_QUOTA_WAIT_MESSAGE, p_retry_seconds: 600,
    });
    if (error) throw new MetaPublishError('Instagram publishing limit wait could not be saved.', 503);
    return 'waiting';
  }
  const result = await request(apiUrl(job, `${encodeURIComponent(job.instagram_user_id)}/media_publish`), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ creation_id: containerId }),
  }) as { id?: string };
  if (!result.id) throw new MetaPublishError('Instagram did not confirm the published post.', 502);
  const { error } = await db.rpc('update_meta_publish_job', { p_id: job.id, p_status: 'completed', p_post_id: result.id, p_error: null });
  if (error) throw new MetaPublishError('Published status could not be saved.', 503);
  try {
    const permalinkUrl = new URL(apiUrl(job, encodeURIComponent(result.id)));
    permalinkUrl.search = new URLSearchParams({ fields: 'permalink' }).toString();
    const published = await request(permalinkUrl.toString(), { headers: { Authorization: `Bearer ${token}` } }) as { permalink?: string };
    if (published.permalink) await db.rpc('set_meta_publish_permalink', { p_id: job.id, p_permalink: published.permalink });
  } catch (error) {
    // Permalink enrichment is best-effort; a successful Instagram publication
    // must remain completed even when the extra metadata lookup is unavailable.
    console.warn('[meta-publisher] published permalink unavailable', { jobId: job.id, error: error instanceof Error ? error.message : String(error) });
  }
  return 'completed';
}
