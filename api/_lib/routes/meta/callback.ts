import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient } from '../../auth.js';
import { encryptServerSecret } from '../../secretEncryption.js';
import { verifyMetaState } from './connect.js';

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
const appRoot = () => {
  const configured = process.env.APP_URL?.trim();
  if (configured) return new URL(configured).origin;
  const redirect = process.env.META_INSTAGRAM_REDIRECT_URI;
  return redirect ? new URL(redirect).origin : 'http://localhost:3000';
};
const redirectWith = (res: VercelResponse, status: string) => res.redirect(303, `${appRoot()}/?meta=${encodeURIComponent(status)}`);

export const config = { maxDuration: 60 };
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  const query = req.query as Record<string, string | string[] | undefined>;
  const state = typeof query.state === 'string' ? query.state : '';
  let userId: string;
  try { userId = verifyMetaState(state); }
  catch { return redirectWith(res, 'error'); }
  if (typeof query.error === 'string' || typeof query.error_reason === 'string') return redirectWith(res, 'denied');
  const code = typeof query.code === 'string' ? query.code.replace(/#_$/, '') : '';
  const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
  const appSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
  const redirectUri = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const db = createServiceRoleClient();
  if (!code || !appId || !appSecret || !redirectUri || !db) return redirectWith(res, 'error');
  try {
    const form = new FormData();
    form.set('client_id', appId); form.set('client_secret', appSecret); form.set('grant_type', 'authorization_code'); form.set('redirect_uri', redirectUri); form.set('code', code);
    const shortResponse = await fetch('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form, signal: AbortSignal.timeout(15_000) });
    if (!shortResponse.ok) throw new Error('Instagram authorization code exchange failed.');
    const shortPayload = await shortResponse.json() as { data?: Array<{ access_token?: string; user_id?: string | number; permissions?: string | string[] }>; access_token?: string; user_id?: string | number; permissions?: string | string[] };
    const short = Array.isArray(shortPayload.data) ? shortPayload.data[0] : shortPayload;
    if (!short.access_token) throw new Error('Instagram did not return an access token.');
    const exchange = new URL('https://graph.instagram.com/access_token');
    exchange.search = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: short.access_token }).toString();
    const longResponse = await fetch(exchange, { signal: AbortSignal.timeout(15_000) });
    if (!longResponse.ok) throw new Error('Instagram long-lived token exchange failed.');
    const long = await longResponse.json() as { access_token?: string; expires_in?: number };
    if (!long.access_token || !long.expires_in) throw new Error('Instagram long-lived token response was incomplete.');
    const profileUrl = new URL(`https://graph.instagram.com/${GRAPH_VERSION}/me`);
    profileUrl.search = new URLSearchParams({ fields: 'user_id,username,account_type' }).toString();
    const profileResponse = await fetch(profileUrl, { headers: { Authorization: `Bearer ${long.access_token}` }, signal: AbortSignal.timeout(15_000) });
    if (!profileResponse.ok) throw new Error('Instagram account details could not be read.');
    const profile = await profileResponse.json() as { user_id?: string | number; username?: string; account_type?: string };
    if (!profile.user_id || !profile.username || !profile.account_type) throw new Error('Instagram account profile was incomplete.');
    const accountType = profile.account_type.toLowerCase().replace(/[^a-z]/g, '') === 'business'
      ? 'Business'
      : profile.account_type.toLowerCase().replace(/[^a-z]/g, '') === 'mediacreator'
        ? 'Creator'
        : null;
    if (!accountType) throw new Error('Instagram returned an unsupported professional account type.');
    if (short.user_id && String(short.user_id) !== String(profile.user_id)) throw new Error('Instagram account identity did not match the authorization response.');
    const encrypted = encryptServerSecret(`meta-instagram:${userId}:${profile.user_id}:v1`, long.access_token);
    const returnedPermissions = Array.isArray(short.permissions)
      ? short.permissions
      : typeof short.permissions === 'string'
        ? short.permissions.split(',').map(value => value.trim()).filter(Boolean)
        : [];
    // Existing publishing RPCs and rows use the legacy spelling. Preserve that
    // compatibility alias while storing the permission Meta now grants.
    const permissions = returnedPermissions.includes('instagram_business_content_publishing')
      ? [...new Set([...returnedPermissions, 'instagram_business_content_publish'])]
      : returnedPermissions;
    const { error } = await db.rpc('save_meta_instagram_account', {
      p_user_id: userId, p_instagram_user_id: String(profile.user_id), p_username: profile.username,
      p_account_type: accountType, p_ciphertext: encrypted.ciphertext, p_nonce: encrypted.nonce,
      p_auth_tag: encrypted.auth_tag, p_token_expires_at: new Date(Date.now() + long.expires_in * 1000).toISOString(),
      p_permissions: permissions,
    });
    if (error) throw new Error('Instagram account could not be saved.');
    return redirectWith(res, 'connected');
  } catch (error) {
    console.error('Meta Instagram callback failed:', (error as Error).message);
    return redirectWith(res, 'error');
  }
}
