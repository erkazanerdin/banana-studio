import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient } from '../../auth.js';
import { encryptServerSecret } from '../../secretEncryption.js';
import { verifyMetaAuthState } from './connect.js';

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
const graphUrl = (path: string) => new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
const appRoot = () => {
  const configured = process.env.APP_URL?.trim();
  if (configured) return new URL(configured).origin;
  const redirect = process.env.META_INSTAGRAM_LOGIN_REDIRECT_URI || process.env.META_INSTAGRAM_REDIRECT_URI;
  return redirect ? new URL(redirect).origin : 'http://localhost:3000';
};
const redirectWith = (res: VercelResponse, status: string) => res.redirect(303, `${appRoot()}/?meta=${encodeURIComponent(status)}`);
const safeMetaErrorCode = (value: unknown) => {
  const code = typeof value === 'string' ? value.trim() : '';
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(code) ? code : code ? 'other' : 'none';
};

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
type InstagramRef = { id?: string | number; username?: string };
type FacebookPage = {
  id?: string | number;
  name?: string;
  access_token?: string;
  tasks?: string[];
  instagram_business_account?: InstagramRef;
  connected_instagram_account?: InstagramRef;
};

// Meta can report publishing access as MANAGE for a business-owned Page, and
// PROFILE_PLUS_* tasks for Pages using the New Pages Experience. Accept those
// equivalent publishing roles as well as the classic CREATE_CONTENT task.
const canPublishToFacebookPage = (tasks: string[] | undefined) =>
  Array.isArray(tasks) && tasks.some(task => [
    'CREATE_CONTENT',
    'MANAGE',
    'PROFILE_PLUS_CREATE_CONTENT',
    'PROFILE_PLUS_FULL_CONTROL',
    'PROFILE_PLUS_MANAGE',
  ].includes(task));
type Permission = { permission?: string; status?: string };
type PermissionResponse = { data?: Permission[] };

const hasGranted = (permissions: Set<string>, aliases: string[]) => aliases.some(permission => permissions.has(permission));

type InstagramLoginToken = { access_token?: string; user_id?: string | number; permissions?: string | string[] };
type InstagramLoginResponse = InstagramLoginToken | { data?: InstagramLoginToken[]; error_message?: string; error_type?: string };
type InstagramLoginProfile = { id?: string | number; user_id?: string | number; username?: string; account_type?: string };

async function connectInstagramLogin(res: VercelResponse, userId: string, code: string, authState: { purpose: 'connect' | 'insights'; accountId?: string }) {
  const appId = process.env.META_INSTAGRAM_LOGIN_APP_ID?.trim();
  const appSecret = process.env.META_INSTAGRAM_LOGIN_APP_SECRET?.trim();
  const redirectUri = process.env.META_INSTAGRAM_LOGIN_REDIRECT_URI?.trim() || process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const db = createServiceRoleClient();
  if (!code || !appId || !appSecret || !redirectUri || !db) return redirectWith(res, 'error');

  try {
    const form = new FormData();
    form.set('client_id', appId);
    form.set('client_secret', appSecret);
    form.set('grant_type', 'authorization_code');
    form.set('redirect_uri', redirectUri);
    form.set('code', code);
    const shortResponse = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST', body: form, signal: AbortSignal.timeout(15_000),
    });
    const shortBody = await shortResponse.json().catch(() => ({})) as InstagramLoginResponse;
    const short = Array.isArray((shortBody as { data?: InstagramLoginToken[] }).data)
      ? (shortBody as { data: InstagramLoginToken[] }).data[0]
      : shortBody as InstagramLoginToken;
    if (!shortResponse.ok || !short?.access_token) {
      const error = shortBody as { error_message?: string };
      throw new Error(error.error_message || 'Instagram authorization code could not be exchanged.');
    }
    const granted = new Set((Array.isArray(short.permissions) ? short.permissions : String(short.permissions || '').split(',')).map(value => value.trim()).filter(Boolean));
    if (!granted.has('instagram_business_basic')
      || authState.purpose === 'connect' && !granted.has('instagram_business_content_publish')
      || authState.purpose === 'insights' && !granted.has('instagram_business_manage_insights')) {
      throw new Error(authState.purpose === 'insights' ? 'Instagram Insights permission was not granted.' : 'Instagram profile and publishing permissions were not granted.');
    }

    const longUrl = new URL('https://graph.instagram.com/access_token');
    longUrl.search = new URLSearchParams({
      grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: short.access_token,
    }).toString();
    const longResponse = await fetch(longUrl, { signal: AbortSignal.timeout(15_000) });
    const long = await longResponse.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: { message?: string } };
    const expiresIn = Number(long.expires_in);
    if (!longResponse.ok || !long.access_token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error(long.error?.message || 'Instagram did not return a valid long-lived access token.');
    }

    const profileUrl = new URL(`https://graph.instagram.com/${GRAPH_VERSION}/me`);
    profileUrl.search = new URLSearchParams({ fields: 'user_id,username,account_type' }).toString();
    const profileResponse = await fetch(profileUrl, {
      headers: { Authorization: `Bearer ${long.access_token}` }, signal: AbortSignal.timeout(15_000),
    });
    const profileBody = await profileResponse.json().catch(() => ({})) as InstagramLoginProfile | { data?: InstagramLoginProfile[]; error?: { message?: string } };
    const profile = Array.isArray((profileBody as { data?: InstagramLoginProfile[] }).data)
      ? (profileBody as { data: InstagramLoginProfile[] }).data[0]
      : profileBody as InstagramLoginProfile;
    const instagramUserId = profile.user_id || profile.id || short.user_id;
    if (!profileResponse.ok || !instagramUserId || !profile.username) {
      const error = profileBody as { error?: { message?: string } };
      throw new Error(error.error?.message || 'Instagram professional account details could not be read.');
    }
    const accountType = /creator/i.test(profile.account_type || '') ? 'Creator' : 'Business';
    if (authState.purpose === 'insights') {
      if (!authState.accountId) throw new Error('Select the connected Instagram account again and retry.');
      const encryptedInsights = encryptServerSecret(`meta-insights:${userId}:${instagramUserId}:v1`, JSON.stringify({
        version: 1, authMethod: 'instagram_login', accessToken: long.access_token,
      }));
      const { data: saved, error: saveError } = await db.rpc('save_meta_instagram_insights_access', {
        p_user_id: userId, p_account_id: authState.accountId, p_instagram_user_id: String(instagramUserId),
        p_ciphertext: encryptedInsights.ciphertext, p_nonce: encryptedInsights.nonce, p_auth_tag: encryptedInsights.auth_tag,
        p_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(), p_permissions: [...granted],
      });
      if (saveError || saved !== true) throw new Error('Instagram Insights access did not match the selected connected account.');
      return redirectWith(res, 'insights_connected');
    }
    const encrypted = encryptServerSecret(`meta-instagram:${userId}:${instagramUserId}:v1`, JSON.stringify({
      version: 3, authMethod: 'instagram_login', accessToken: long.access_token,
    }));
    const permissions = [...granted];
    const { error } = await db.rpc('save_meta_instagram_account', {
      p_user_id: userId, p_instagram_user_id: String(instagramUserId), p_username: profile.username,
      p_account_type: accountType, p_ciphertext: encrypted.ciphertext,
      p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
      p_token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(), p_permissions: permissions,
    });
    if (error) throw new Error('Instagram account could not be saved.');
    return redirectWith(res, 'connected');
  } catch (error) {
    console.error('Instagram Login callback failed:', (error as Error).message);
    return redirectWith(res, 'error');
  }
}

async function connectUnifiedLoginInsights(res: VercelResponse, userId: string, code: string, accountId: string) {
  const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
  const appSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
  const redirectUri = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const configId = process.env.META_INSTAGRAM_LOGIN_CONFIG_ID?.trim();
  const db = createServiceRoleClient();
  if (!code || !appId || !appSecret || !redirectUri || !configId || !db) return redirectWith(res, 'error');

  try {
    const exchangeUrl = graphUrl('oauth/access_token');
    exchangeUrl.search = new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code }).toString();
    const tokenResponse = await fetch(exchangeUrl, { signal: AbortSignal.timeout(15_000) });
    const tokenBody = await tokenResponse.json().catch(() => ({})) as FbToken & GraphError;
    if (!tokenResponse.ok || !tokenBody.access_token) throw new Error(tokenBody.error?.message || 'Meta authorization code could not be exchanged.');

    const permissionData = await graphGet<PermissionResponse>('me/permissions', tokenBody.access_token);
    const granted = new Set((permissionData.data || []).filter(item => item.status === 'granted').map(item => item.permission || ''));
    if (!granted.has('instagram_basic') || !granted.has('instagram_manage_insights')) {
      throw new Error('The Unified Login configuration must grant instagram_basic and instagram_manage_insights.');
    }

    const { data: accountRows, error: accountError } = await db.rpc('get_meta_instagram_account', { p_user_id: userId, p_id: accountId });
    const savedAccount = Array.isArray(accountRows) ? accountRows[0] : null;
    if (accountError || !savedAccount?.instagram_user_id) throw new Error('The selected Instagram account could not be loaded.');

    // accountId is the app's internal UUID; Meta returns its own Instagram user ID.
    // Compare Meta's account list against the saved Instagram ID, not the internal UUID.
    const assigned = await graphGet<{ data?: InstagramRef[] }>(
      'me/assigned_instagram_accounts?fields=id,username&limit=100', tokenBody.access_token,
    );
    const linked = (assigned.data || []).find(item => String(item.id || '') === String(savedAccount.instagram_user_id));
    if (!linked?.id) throw new Error('The Instagram account selected for Insights was not included in this authorization.');
    if (savedAccount.username && linked.username && savedAccount.username.toLowerCase() !== linked.username.toLowerCase()) {
      throw new Error('The authorized Instagram account does not match the selected account.');
    }

    const encrypted = encryptServerSecret(`meta-insights:${userId}:${linked.id}:v1`, JSON.stringify({
      version: 1, authMethod: 'instagram_unified_login', accessToken: tokenBody.access_token, configId,
    }));
    const expiresIn = Number(tokenBody.expires_in);
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0
      ? new Date(Date.now() + expiresIn * 1000).toISOString()
      : null;
    const { data: saved, error: saveError } = await db.rpc('save_meta_instagram_insights_access', {
      p_user_id: userId, p_account_id: accountId, p_instagram_user_id: String(linked.id),
      p_ciphertext: encrypted.ciphertext, p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
      p_expires_at: expiresAt, p_permissions: [...granted],
    });
    if (saveError) {
      throw new Error(`Instagram Insights credential save failed (${saveError.code || 'database error'}): ${saveError.message}`);
    }
    if (saved !== true) {
      throw new Error('Instagram Insights credential save matched no connected account after Meta account verification.');
    }
    return redirectWith(res, 'insights_connected');
  } catch (error) {
    console.error('Meta Unified Login Insights callback failed:', (error as Error).message);
    return redirectWith(res, 'error');
  }
}

async function connectFacebookPages(res: VercelResponse, userId: string, code: string) {
  const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
  const appSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
  const redirectUri = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const db = createServiceRoleClient();
  if (!code || !appId || !appSecret || !redirectUri || !db) return redirectWith(res, 'error');
  try {
    const { data: profile, error: profileError } = await db.from('profiles').select('role').eq('id', userId).maybeSingle();
    if (profileError) {
      console.error('Facebook Page callback admin profile lookup failed.');
      return redirectWith(res, 'facebook_pages_profile_error');
    }
    if (profile?.role !== 'admin') {
      console.warn('Facebook Page callback blocked: signed-in app user is not an admin.');
      return redirectWith(res, 'facebook_pages_admin_required');
    }
    const exchangeUrl = graphUrl('oauth/access_token');
    exchangeUrl.search = new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code }).toString();
    const short = await graphGet<FbToken>(exchangeUrl.pathname.replace(`/${GRAPH_VERSION}/`, '') + exchangeUrl.search, undefined);
    if (!short.access_token) throw new Error('Meta did not return a Facebook access token.');
    const longUrl = graphUrl('oauth/access_token');
    longUrl.search = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token }).toString();
    const long = await graphGet<FbToken>(longUrl.pathname.replace(`/${GRAPH_VERSION}/`, '') + longUrl.search, undefined);
    if (!long.access_token) throw new Error('Meta did not return a long-lived Facebook token.');
    const permissionData = await graphGet<PermissionResponse>('me/permissions', long.access_token);
    const granted = new Set((permissionData.data || []).filter(item => item.status === 'granted').map(item => item.permission || ''));
    if (!['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'].every(permission => granted.has(permission))) {
      throw new Error('Facebook Page publishing permissions were not granted.');
    }
    const pageResponse = await graphGet<{ data?: FacebookPage[] }>('me/accounts?fields=id,name,access_token,tasks&limit=100', long.access_token);
    const pages = (Array.isArray(pageResponse.data) ? pageResponse.data : []).filter(page => page.id && page.access_token && canPublishToFacebookPage(page.tasks));
    if (!pages.length) return redirectWith(res, 'no_facebook_pages');
    const expiresIn = Number.isFinite(Number(long.expires_in)) && Number(long.expires_in) > 0 ? Number(long.expires_in) : 60 * 24 * 60 * 60;
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
    for (const page of pages) {
      const pageId = String(page.id);
      const encrypted = encryptServerSecret(`meta-facebook-page:${userId}:${pageId}:v1`, JSON.stringify({ version: 1, userAccessToken: long.access_token, pageAccessToken: page.access_token }));
      const { error } = await db.rpc('save_meta_facebook_page', {
        p_user_id: userId, p_page_id: pageId, p_page_name: page.name || `Facebook Page ${pageId}`,
        p_ciphertext: encrypted.ciphertext, p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
        p_token_expires_at: expiresAt, p_permissions: [...granted],
      });
      if (error) throw new Error('Facebook Page connection could not be saved.');
    }
    return redirectWith(res, 'facebook_pages_connected');
  } catch (error) {
    console.error('Facebook Page callback failed:', (error as Error).message);
    return redirectWith(res, 'error');
  }
}

export const config = { maxDuration: 60 };
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  const query = req.query as Record<string, string | string[] | undefined>;
  const state = typeof query.state === 'string' ? query.state : '';
  let authState: { userId: string; provider: 'facebook' | 'facebook_page' | 'instagram_login'; purpose: 'connect' | 'insights'; accountId?: string };
  try { authState = verifyMetaAuthState(state); }
  catch { return redirectWith(res, 'error'); }
  if (typeof query.error === 'string' || typeof query.error_reason === 'string') {
    const errorCode = safeMetaErrorCode(query.error);
    const reasonCode = safeMetaErrorCode(query.error_reason);
    if (authState.provider === 'facebook_page') {
      console.warn('Facebook Page authorization was rejected by Meta.', { errorCode, reasonCode });
      return redirectWith(res, 'facebook_pages_meta_denied');
    }
    return redirectWith(res, 'denied');
  }
  const code = typeof query.code === 'string' ? query.code.replace(/#_$/, '') : '';
  if (authState.provider === 'instagram_login' && authState.purpose === 'insights' && process.env.META_INSTAGRAM_LOGIN_CONFIG_ID?.trim()) {
    return connectUnifiedLoginInsights(res, authState.userId, code, authState.accountId || '');
  }
  if (authState.provider === 'instagram_login') return connectInstagramLogin(res, authState.userId, code, authState);
  if (authState.provider === 'facebook_page') return connectFacebookPages(res, authState.userId, code);
  const userId = authState.userId;
  const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
  const appSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
  const redirectUri = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const db = createServiceRoleClient();
  if (!code || !appId || !appSecret || !redirectUri || !db) return redirectWith(res, 'error');
  const { data: profile, error: profileError } = await db.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (profileError || profile?.role !== 'admin') return redirectWith(res, 'denied');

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
      'me/accounts?fields=id,access_token,instagram_business_account{id,username},connected_instagram_account{id,username}&limit=100',
      long.access_token,
    );
    const pages = Array.isArray(pageResponse.data) ? pageResponse.data : [];
    const instagramById = new Map<string, { account: InstagramRef; pageId: string; pageToken: string; accountType: 'Business' | 'Creator' }>();
    for (const page of pages) {
      const pageId = page.id ? String(page.id) : '';
      const pageToken = page.access_token || '';
      if (!pageId || !pageToken) continue;
      for (const [account, accountType] of [
        [page.instagram_business_account, 'Business'],
        [page.connected_instagram_account, 'Creator'],
      ] as const) {
        if (!account?.id) continue;
        instagramById.set(String(account.id), { account, pageId, pageToken, accountType });
      }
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
      const profile = linked.account.username
        ? linked.account
        : await graphGet<InstagramRef>(`${encodeURIComponent(instagramUserId)}?fields=id,username`, linked.pageToken);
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
        p_account_type: linked.accountType, p_ciphertext: encrypted.ciphertext,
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
