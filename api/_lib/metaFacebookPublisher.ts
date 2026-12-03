import sharp from 'sharp';
import { decryptServerSecret, encryptServerSecret } from './secretEncryption.js';

const version = () => process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
const graph = (path: string) => `https://graph.facebook.com/${version()}/${path}`;

export class FacebookPublishError extends Error {
  constructor(message: string, readonly status?: number, readonly publishedPostId?: string) { super(message); }
  get retryable() { return this.status === undefined || this.status === 408 || this.status === 429 || (this.status ?? 0) >= 500; }
}

async function graphRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000) });
  const body: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof body?.error?.message === 'string' ? body.error.message : 'Meta rejected the Facebook Page publication.';
    throw new FacebookPublishError(message, response.status);
  }
  return body as T;
}

function credentials(job: any) {
  if (!job.token_ciphertext || !job.token_nonce || !job.token_auth_tag) throw new FacebookPublishError('The connected Facebook Page was removed. Reconnect it before publishing.', 401);
  try {
    return JSON.parse(decryptServerSecret(`meta-facebook-page:${job.user_id}:${job.page_id}:v1`, {
      ciphertext: job.token_ciphertext, nonce: job.token_nonce, auth_tag: job.token_auth_tag,
    })) as { version?: number; userAccessToken?: string; pageAccessToken?: string };
  } catch {
    throw new FacebookPublishError('Facebook Page credentials could not be decrypted. Reconnect the Page.', 401);
  }
}

async function pageToken(db: any, job: any) {
  let stored = credentials(job);
  if (stored.version !== 1 || !stored.pageAccessToken || !stored.userAccessToken) throw new FacebookPublishError('Facebook Page credentials are incomplete. Reconnect the Page.', 401);
  const expires = Date.parse(job.token_expires_at);
  if (!Number.isFinite(expires) || expires <= Date.now()) throw new FacebookPublishError('Facebook access expired. Reconnect the Page.', 401);
  if (expires - Date.now() < 7 * 24 * 60 * 60_000) {
    const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
    const appSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
    if (!appId || !appSecret) throw new FacebookPublishError('Facebook Page token refresh is not configured.', 503);
    const refreshUrl = new URL(graph('oauth/access_token'));
    refreshUrl.search = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: stored.userAccessToken }).toString();
    const refreshed = await graphRequest<{ access_token?: string; expires_in?: number }>(refreshUrl.toString());
    if (!refreshed.access_token || !Number.isFinite(Number(refreshed.expires_in)) || Number(refreshed.expires_in) <= 0) throw new FacebookPublishError('Facebook token refresh response was incomplete.', 502);
    const pagesUrl = new URL(graph('me/accounts'));
    pagesUrl.search = new URLSearchParams({ fields: 'id,name,access_token,tasks', limit: '100' }).toString();
    const pages = await graphRequest<{ data?: Array<{ id?: string; access_token?: string; tasks?: string[] }> }>(pagesUrl.toString(), { headers: { Authorization: `Bearer ${refreshed.access_token}` } });
    const page = pages.data?.find(item => item.id === job.page_id && item.tasks?.includes('CREATE_CONTENT'));
    if (!page?.access_token) throw new FacebookPublishError('Publishing access to this Facebook Page was removed. Reconnect the Page.', 401);
    stored = { version: 1, userAccessToken: refreshed.access_token, pageAccessToken: page.access_token };
    const encrypted = encryptServerSecret(`meta-facebook-page:${job.user_id}:${job.page_id}:v1`, JSON.stringify(stored));
    const { error } = await db.rpc('save_meta_facebook_page', {
      p_user_id: job.user_id, p_page_id: job.page_id, p_page_name: job.page_name,
      p_ciphertext: encrypted.ciphertext, p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
      p_token_expires_at: new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString(),
      p_permissions: job.permissions || [],
    });
    if (error) throw new FacebookPublishError('Facebook Page token refresh could not be saved.', 503);
  }
  return stored.pageAccessToken;
}

async function preparePhoto(db: any, job: any): Promise<{ url: string; path: string }> {
  const { data: original, error: signedError } = await db.storage.from('media').createSignedUrl(job.media_path, 3600);
  if (signedError || !original?.signedUrl) throw new FacebookPublishError('Saved Facebook image could not be opened.', 404);
  const response = await fetch(original.signedUrl, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new FacebookPublishError('Saved Facebook image could not be read.', response.status);
  const source = Buffer.from(await response.arrayBuffer());
  let output = Buffer.alloc(0);
  let quality = 88;
  let width = 2048;
  for (let attempt = 0; attempt < 8; attempt++) {
    output = await sharp(source).rotate().resize({ width, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (output.length <= 9 * 1024 * 1024) break;
    if (quality > 58) quality -= 8;
    else width = Math.max(320, Math.floor(width * 0.8));
  }
  if (output.length > 9 * 1024 * 1024) throw new FacebookPublishError('Facebook image is too large after preparation.', 413);
  const path = `facebook-publish/${job.id}.jpg`;
  const { error: uploadError } = await db.storage.from('media').upload(path, output, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
  if (uploadError) throw new FacebookPublishError('Prepared Facebook image could not be saved.', 503);
  const { data: prepared, error: preparedError } = await db.storage.from('media').createSignedUrl(path, 3600);
  if (preparedError || !prepared?.signedUrl) throw new FacebookPublishError('Prepared Facebook image could not be opened.', 503);
  return { url: prepared.signedUrl, path };
}

export async function publishFacebookPageJob(db: any, job: any): Promise<string> {
  const token = await pageToken(db, job);
  const form = new URLSearchParams({ access_token: token });
  let endpoint: string;
  let preparedPath: string | undefined;
  try {
    if (job.media_path) {
      const prepared = await preparePhoto(db, job);
      preparedPath = prepared.path;
      endpoint = graph(`${encodeURIComponent(job.page_id)}/photos`);
      form.set('url', prepared.url);
      form.set('caption', job.caption || '');
      form.set('published', 'true');
    } else {
      endpoint = graph(`${encodeURIComponent(job.page_id)}/feed`);
      form.set('message', job.caption);
    }
    const result = await graphRequest<{ id?: string; post_id?: string }>(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
    });
    const postId = result.post_id || result.id;
    if (!postId) throw new FacebookPublishError('Meta accepted no Facebook post identifier.', 502);
    const { error } = await db.rpc('update_meta_facebook_page_publish_job', { p_id: job.id, p_status: 'completed', p_post_id: postId, p_error: null, p_retry_seconds: null });
    if (error) throw new FacebookPublishError('Facebook post was created, but its status could not be confirmed. Check the Page before retrying.', 409, postId);
    return postId;
  } finally {
    if (preparedPath) await db.storage.from('media').remove([preparedPath]).catch(() => undefined);
  }
}
