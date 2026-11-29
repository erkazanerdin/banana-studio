import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient } from '../../auth.js';
import { encryptServerSecret } from '../../secretEncryption.js';
import { verifyMetaState } from './connect.js';

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
const graphUrl = (path: string) => new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
const appRoot = () => {
  const configured = process.env.APP_URL?.trim();
  if (configured) return new URL(configured).origin;
  const redirect = process.env.META_INSTAGRAM_REDIRECT_URI;
  return redirect ? new URL(redirect).origin : 'http://localhost:3000';
};
const redirectWith = (res: VercelResponse, status: string) => res.redirect(303, `${appRoot()}/?meta=${encodeURIComponent(status)}`);

type GraphError = { error?: { message?: string } };
async function graphGet<T>(path: string, token?: string): Promise<T> {
  const url = graphUrl(path);
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({})) as T & GraphError;
  if (!response.ok) throw new Error(typeof body.error?.message === 'string' ? body.error.message : 'Meta Graph API request failed.');
  return body;
}

type FbToken = { access_token?: string; token_type?: string; expires_in?: number };
type DebugToken = { data?: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number } };
type InstagramRef = { id?: string | number; username?: string; account_type?: string };
type FacebookPage = {
  id?: string | number;
  access_token?: string;
  instagram_business_account?: InstagramRef;
  connected_instagram_account?: InstagramRef;
};
type Permission = { permission?: string; status?: string };
type PermissionResponse = { data?: Permission[] };

const hasGranted = (permissions: Set<string>, aliases: string[]) => aliases.some(permission => permissions.has(permission));
const normalizedAccountType = (value?: string) => /creator/i.test(value || '') ? 'Creator' : 'Business';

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
    const exchangeUrl = graphUrl('oauth/access_token');
    exchangeUrl.search = new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code }).toString();
    const short = await graphGet<FbToken>(exchangeUrl.pathname.replace(`/${GRAPH_VERSION}/`, '') + exchangeUrl.search, undefined);
    if (!short.access_token) throw new Error('Meta did not return a Facebook access token.');

    const longUrl = graphUrl('oauth/access_token');
    longUrl.search = new URLSearchParams({
      grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token,
    }).toString();
    const long = await graphGet<FbToken>(longUrl.pathname.replace(`/${GRAPH_VERSION}/`, '') + longUrl.search, undefined);
    if (!long.access_token) throw new Error('Meta did not return a long-lived access token.');
    // Some Graph API responses omit `expires_in`; use Meta's token metadata
    // endpoint instead of guessing an expiry or rejecting a valid token.
    let expiresIn = Number(long.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      const debugUrl = graphUrl('debug_token');
      debugUrl.searchParams.set('input_token', long.access_token);
      debugUrl.searchParams.set('access_token', `${appId}|${appSecret}`);
      const metadata = await graphGet<DebugToken>(`debug_token${debugUrl.search}`);
      const expiresAt = Number(metadata.data?.expires_at);
      // Meta documents expires_at as a Unix timestamp. A value of 0 means
      // the token has no fixed expiry; data_access_expires_at still bounds
      // the saved connection when Meta provides it.
      if (!metadata.data?.is_valid || !Number.isFinite(expiresAt) || (expiresAt > 0 && expiresAt * 1000 <= Date.now())) {
        throw new Error('Meta did not return valid expiry metadata for the long-lived access token.');
      }
      const dataAccessExpiresAt = Number(metadata.data?.data_access_expires_at);
      const effectiveExpiry = expiresAt > 0
        ? expiresAt
        : Number.isFinite(dataAccessExpiresAt) && dataAccessExpiresAt > Date.now() / 1000
          ? dataAccessExpiresAt
          : Date.now() / 1000 + 60 * 24 * 60 * 60;
      expiresIn = Math.floor(effectiveExpiry - Date.now() / 1000);
    }

    const permissionData = await graphGet<PermissionResponse>('me/permissions', long.access_token);
    const granted = new Set((permissionData.data || []).filter(item => item.status === 'granted').map(item => item.permission || ''));
    if (!hasGranted(granted, ['instagram_basic', 'instagram_business_basic'])
      || !hasGranted(granted, ['instagram_content_publish', 'instagram_content_publishing', 'instagram_business_content_publish', 'instagram_business_content_publishing'])
      || !granted.has('pages_read_engagement') || !granted.has('pages_show_list') || !granted.has('business_management')) {
      throw new Error('Instagram publishing, profile, or Page access permissions were not granted.');
    }

    const pageResponse = await graphGet<{ data?: FacebookPage[] }>(
      // `account_type` is not selectable on the Page edge's nested IG field.
      // Read it from the Instagram user node below instead.
      'me/accounts?fields=id,access_token,instagram_business_account{id,username}&limit=100',
      long.access_token,
    );
    const pages = Array.isArray(pageResponse.data) ? pageResponse.data : [];
    const instagramById = new Map<string, { account: InstagramRef; pageId: string; pageToken: string }>();
    for (const page of pages) {
      const pageId = page.id ? String(page.id) : '';
      const pageToken = page.access_token || '';
      const account = page.instagram_business_account;
      if (!pageId || !pageToken || !account?.id) continue;
      instagramById.set(String(account.id), { account, pageId, pageToken });
    }
    if (!instagramById.size) return redirectWith(res, 'no_accounts');

    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
    const permissions = [...new Set([
      ...granted,
      // Existing SQL policies and saved rows use the Instagram Login spelling.
      // Keep a compatibility alias for this equivalent Facebook Login scope.
      ...(hasGranted(granted, ['instagram_content_publish', 'instagram_content_publishing']) ? ['instagram_business_content_publish'] : []),
      ...(hasGranted(granted, ['instagram_business_basic']) ? [] : ['instagram_business_basic']),
    ])];

    for (const [instagramUserId, linked] of instagramById) {
      const profile = linked.account.username && linked.account.account_type
        ? linked.account
        : await graphGet<InstagramRef>(`${encodeURIComponent(instagramUserId)}?fields=id,username,account_type`, linked.pageToken);
      const username = profile.username;
      if (!username) throw new Error('Instagram account details could not be read.');
      const encrypted = encryptServerSecret(`meta-instagram:${userId}:${instagramUserId}:v1`, JSON.stringify({
        version: 2,
        userAccessToken: long.access_token,
        pageAccessToken: linked.pageToken,
        pageId: linked.pageId,
      }));
      const { error } = await db.rpc('save_meta_instagram_account', {
        p_user_id: userId, p_instagram_user_id: instagramUserId, p_username: username,
        p_account_type: normalizedAccountType(profile.account_type), p_ciphertext: encrypted.ciphertext,
        p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
        p_token_expires_at: expiresAt, p_permissions: permissions,
      });
      if (error) throw new Error('Instagram account could not be saved.');
    }
    return redirectWith(res, 'connected');
  } catch (error) {
    console.error('Meta Instagram callback failed:', (error as Error).message);
    return redirectWith(res, 'error');
  }
}
