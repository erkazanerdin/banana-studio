import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../../auth.js';
import { decryptServerSecret } from '../../secretEncryption.js';
import { MetaPublishError, resolveMetaToken } from '../../metaPublisher.js';

const graphVersion = () => process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';

/** Search the Instagram licensed audio catalog without exposing account tokens. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  const accountId = typeof req.query?.accountId === 'string' ? req.query.accountId : '';
  const query = typeof req.query?.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const audioId = typeof req.query?.audioId === 'string' ? req.query.audioId : '';
  if (!/^[0-9a-f-]{36}$/i.test(accountId) || audioId && !/^\d{5,30}$/.test(audioId)) {
    return res.status(400).json({ error: 'Choose a valid Facebook Login Instagram account and audio track.' });
  }
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Instagram audio search is unavailable.' });
  const { data: rows, error } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: accountId });
  const account = Array.isArray(rows) ? rows[0] : null;
  if (error || !account) return res.status(404).json({ error: 'Instagram account not found.' });
  if (!account.permissions?.includes('instagram_business_content_publish')) {
    return res.status(403).json({ error: 'Reconnect this account and grant Instagram publishing access.' });
  }

  let credentials: any;
  const job = {
    user_id: user.id,
    account_id: account.id,
    instagram_user_id: account.instagram_user_id,
    token_ciphertext: account.ciphertext,
    token_nonce: account.nonce,
    token_auth_tag: account.auth_tag,
    token_expires_at: account.token_expires_at,
  };
  try {
    credentials = JSON.parse(decryptServerSecret(`meta-instagram:${user.id}:${account.instagram_user_id}:v1`, {
      ciphertext: account.ciphertext, nonce: account.nonce, auth_tag: account.auth_tag,
    }));
  } catch {
    return res.status(401).json({ error: 'Reconnect this Instagram account before searching for music.' });
  }
  if (credentials.version !== 2 || credentials.authMethod === 'instagram_login' || !credentials.userAccessToken) {
    return res.status(409).json({ error: 'Instagram music is available only for accounts connected through Facebook Login.' });
  }

  try {
    // Reuse the publisher's token-expiry handling, then read the refreshed user
    // token again. Meta's Audio API requires the Facebook User access token.
    await resolveMetaToken(db, job);
    const { data: refreshedRows, error: refreshedError } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: accountId });
    const refreshed = Array.isArray(refreshedRows) ? refreshedRows[0] : null;
    if (refreshedError || !refreshed) throw new MetaPublishError('Instagram account credentials could not be refreshed.', 503);
    credentials = JSON.parse(decryptServerSecret(`meta-instagram:${user.id}:${account.instagram_user_id}:v1`, {
      ciphertext: refreshed.ciphertext, nonce: refreshed.nonce, auth_tag: refreshed.auth_tag,
    }));
    if (credentials.version !== 2 || !credentials.userAccessToken) {
      throw new MetaPublishError('Instagram audio search needs a Facebook Login account.', 409, false);
    }

    const path = audioId ? encodeURIComponent(audioId) : 'ig_audio';
    const url = new URL(`https://graph.facebook.com/${graphVersion()}/${path}`);
    url.searchParams.set('user_id', String(account.instagram_user_id));
    url.searchParams.set('access_token', credentials.userAccessToken);
    if (!audioId) {
      url.searchParams.set('audio_type', 'music');
      if (query) url.searchParams.set('search_query', query);
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = typeof payload?.error?.message === 'string' ? payload.error.message : 'Meta could not load Instagram audio.';
      throw new MetaPublishError(message, response.status, response.status === 408 || response.status === 429 || response.status >= 500);
    }
    const assets = audioId ? [payload] : Array.isArray(payload?.audio) ? payload.audio : [];
    const audio = assets.map((item: any) => ({
      audio_id: String(item.audio_id || ''),
      title: String(item.title || ''),
      artist: typeof item.display_artist === 'string' ? item.display_artist : '',
      duration_in_ms: Number(item.duration_in_ms) || 0,
      cover_artwork_thumbnail_url: typeof item.cover_artwork_thumbnail_uri === 'string'
        ? item.cover_artwork_thumbnail_uri
        : typeof item.cover_artwork_thumbnail_url === 'string' ? item.cover_artwork_thumbnail_url : null,
      preview_url: typeof item.download_url === 'string' ? item.download_url : null,
      preview_link: typeof item.on_platform_audio_preview_link === 'string' ? item.on_platform_audio_preview_link : null,
      is_ads_eligible: item.is_ads_eligible === true,
    })).filter((item: any) => /^\d{5,30}$/.test(item.audio_id));
    return res.status(200).json({ audio });
  } catch (cause) {
    const failure = cause instanceof MetaPublishError ? cause : new MetaPublishError('Instagram audio could not be loaded.');
    const status = failure.status === 409 ? 409 : failure.status === 401 ? 401 : failure.status === 429 ? 429 : failure.status && failure.status >= 400 && failure.status < 500 ? 502 : 503;
    return res.status(status).json({ error: failure.message });
  }
}
