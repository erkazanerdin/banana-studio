import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, createUserScopedClient, requireAdmin, requireUser } from '../../auth.js';

const stateKey = () => {
  const value = process.env.BANANA_USER_KEYS_ENCRYPTION_KEY?.trim();
  if (!value) throw new Error('Secure credential storage is not configured.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('Secure credential storage is misconfigured.');
  return key;
};

type MetaAuthProvider = 'facebook' | 'facebook_page' | 'instagram_login';
type MetaAuthPurpose = 'connect' | 'insights';

export function createMetaState(userId: string, provider: MetaAuthProvider = 'facebook', purpose: MetaAuthPurpose = 'connect', accountId?: string) {
  const payload = Buffer.from(JSON.stringify({ userId, provider, purpose, ...(accountId ? { accountId } : {}), issuedAt: Date.now(), nonce: randomBytes(16).toString('base64url') })).toString('base64url');
  const signature = createHmac('sha256', stateKey()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyMetaAuthState(state: string): { userId: string; provider: MetaAuthProvider; purpose: MetaAuthPurpose; accountId?: string } {
  const [payload, signature, ...extra] = state.split('.');
  if (!payload || !signature || extra.length || state.length > 2048) throw new Error('Invalid Meta authorization state.');
  const expected = createHmac('sha256', stateKey()).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw new Error('Invalid Meta authorization state.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (typeof decoded.userId !== 'string' || !Number.isFinite(decoded.issuedAt) || Date.now() - decoded.issuedAt > 10 * 60_000 || decoded.issuedAt > Date.now() + 60_000) throw new Error('Meta authorization expired. Please reconnect.');
  const purpose = decoded.purpose === 'insights' ? 'insights' : 'connect';
  if (purpose === 'insights' && (decoded.provider !== 'instagram_login' || typeof decoded.accountId !== 'string' || !/^[0-9a-f-]{36}$/i.test(decoded.accountId))) throw new Error('Invalid Instagram Insights authorization state.');
  const provider: MetaAuthProvider = decoded.provider === 'instagram_login' ? 'instagram_login' : decoded.provider === 'facebook_page' ? 'facebook_page' : 'facebook';
  if (provider === 'facebook_page' && purpose !== 'connect') throw new Error('Invalid Facebook Page authorization state.');
  return { userId: decoded.userId as string, provider, purpose, ...(purpose === 'insights' ? { accountId: decoded.accountId as string } : {}) };
}

export const verifyMetaState = (state: string) => verifyMetaAuthState(state).userId;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const query = req.query as Record<string, string | string[] | undefined>;
  const requestedProvider = typeof query.provider === 'string' ? query.provider : '';
  const instagramAppId = process.env.META_INSTAGRAM_LOGIN_APP_ID?.trim();
  const instagramAppSecret = process.env.META_INSTAGRAM_LOGIN_APP_SECRET?.trim();
  const instagramRedirectUri = process.env.META_INSTAGRAM_LOGIN_REDIRECT_URI?.trim() || process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const legacyAppId = process.env.META_INSTAGRAM_APP_ID?.trim();
  const legacyAppSecret = process.env.META_INSTAGRAM_APP_SECRET?.trim();
  const legacyRedirectUri = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  const unifiedLoginConfigId = process.env.META_INSTAGRAM_LOGIN_CONFIG_ID?.trim();
  const facebookPageLoginConfigId = process.env.META_FACEBOOK_PAGE_LOGIN_CONFIG_ID?.trim();
  const unifiedLoginAvailable = Boolean(legacyAppId && legacyAppSecret && legacyRedirectUri && unifiedLoginConfigId);
  const instagramLoginAvailable = Boolean(instagramAppId && instagramAppSecret && instagramRedirectUri);
  const facebookLoginConfigured = Boolean(legacyAppId && legacyAppSecret && legacyRedirectUri);
  const facebookPageLoginConfigured = Boolean(facebookLoginConfigured && facebookPageLoginConfigId);
  if (requestedProvider === 'options') {
    const { data: profile, error } = await createUserScopedClient(req).from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (error) return res.status(503).json({ error: 'Instagram connection options could not be loaded.' });
    return res.status(200).json({ providers: {
      instagram_login: instagramLoginAvailable,
      facebook_login: profile?.role === 'admin' && facebookLoginConfigured,
      facebook_page: profile?.role === 'admin' && facebookPageLoginConfigured,
    } });
  }
  if (requestedProvider && !['instagram_login', 'facebook_login', 'facebook_page'].includes(requestedProvider)) {
    return res.status(400).json({ error: 'Unsupported Instagram connection method.' });
  }
  const shouldUseInstagramLogin = requestedProvider === 'instagram_login'
    || (!requestedProvider && instagramLoginAvailable);
  if (requestedProvider === 'facebook_page') {
    if (!await requireAdmin(req, res)) return;
    if (!facebookPageLoginConfigured || !legacyAppId || !legacyRedirectUri || !facebookPageLoginConfigId) return res.status(503).json({ error: 'Facebook Page connection is not configured on the server. Add META_FACEBOOK_PAGE_LOGIN_CONFIG_ID.' });
    const url = new URL('https://www.facebook.com/dialog/oauth');
    url.searchParams.set('client_id', legacyAppId);
    url.searchParams.set('config_id', facebookPageLoginConfigId);
    url.searchParams.set('redirect_uri', legacyRedirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('override_default_response_type', 'true');
    url.searchParams.set('display', 'popup');
    url.searchParams.set('state', createMetaState(user.id, 'facebook_page'));
    return res.status(200).json({ url: url.toString() });
  }
  const includeInsights = query.insights === '1';
  const insightsOnly = query.insightsOnly === '1';
  const insightsAccountId = typeof query.accountId === 'string' ? query.accountId : '';
  if (insightsOnly && (!includeInsights || requestedProvider !== 'instagram_login' || !/^[0-9a-f-]{36}$/i.test(insightsAccountId))) {
    return res.status(400).json({ error: 'Choose a connected Instagram account before enabling insights.' });
  }
  if (includeInsights && requestedProvider === 'facebook_login' && !insightsOnly) {
    return res.status(400).json({ error: 'Connect Instagram Insights separately through Instagram Login to keep this Facebook Login account unchanged.' });
  }
  // Insights authorization uses Meta's Unified Login configuration. Newer Meta
  // apps no longer expose the standalone Instagram Login product, so this must
  // use the existing Meta app credentials and a config with only the requested
  // Instagram permissions.
  if (insightsOnly && unifiedLoginAvailable) {
    const db = createServiceRoleClient();
    if (!db) return res.status(503).json({ error: 'Secure Instagram account storage is unavailable.' });
    const { data: accountRows, error: accountError } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: insightsAccountId });
    if (accountError || !Array.isArray(accountRows) || !accountRows[0]) return res.status(404).json({ error: 'Instagram account not found.' });
    const url = new URL('https://www.facebook.com/dialog/oauth');
    url.searchParams.set('client_id', legacyAppId!);
    url.searchParams.set('config_id', unifiedLoginConfigId!);
    url.searchParams.set('redirect_uri', legacyRedirectUri!);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('override_default_response_type', 'true');
    url.searchParams.set('display', 'popup');
    url.searchParams.set('prompt', 'login');
    url.searchParams.set('state', createMetaState(user.id, 'instagram_login', 'insights', insightsAccountId));
    return res.status(200).json({ url: url.toString() });
  }
  if (shouldUseInstagramLogin && !instagramLoginAvailable) {
    if (insightsOnly) {
      return res.status(503).json({ error: 'Instagram Insights needs a Meta Unified Login configuration. Add META_INSTAGRAM_LOGIN_CONFIG_ID after creating a configuration with instagram_basic and instagram_manage_insights.' });
    }
    return res.status(503).json({ error: 'Direct Instagram connection is not available yet. The app administrator needs to finish Instagram Login setup.' });
  }
  if (shouldUseInstagramLogin) {
    if (insightsOnly) {
      const db = createServiceRoleClient();
      if (!db) return res.status(503).json({ error: 'Secure Instagram account storage is unavailable.' });
      const { data: accountRows, error: accountError } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: insightsAccountId });
      if (accountError || !Array.isArray(accountRows) || !accountRows[0]) return res.status(404).json({ error: 'Instagram account not found.' });
    }
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', instagramAppId!);
    url.searchParams.set('redirect_uri', instagramRedirectUri!);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', insightsOnly
      ? 'instagram_business_basic,instagram_business_manage_insights'
      : `instagram_business_basic,instagram_business_content_publish${includeInsights ? ',instagram_business_manage_insights' : ''}`);
    url.searchParams.set('enable_fb_login', 'false');
    url.searchParams.set('state', createMetaState(user.id, 'instagram_login', insightsOnly ? 'insights' : 'connect', insightsOnly ? insightsAccountId : undefined));
    return res.status(200).json({ url: url.toString() });
  }
  if (!await requireAdmin(req, res)) return;
  if (!facebookLoginConfigured) {
    if (requestedProvider === 'facebook_login') return res.status(503).json({ error: 'Facebook Page connection is not configured on the server.' });
    return res.status(503).json({ error: 'Meta Instagram publishing is not configured on the server.' });
  }
  const appId = legacyAppId;
  const redirectUri = legacyRedirectUri;
  if (!appId || !redirectUri) return res.status(503).json({ error: 'Facebook Login for Instagram is not fully configured.' });

  try {
    const version = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
    const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
    url.searchParams.set('client_id', appId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'instagram_basic,instagram_content_publish,pages_read_engagement,pages_show_list,business_management');
    url.searchParams.set('auth_type', 'rerequest');
    url.searchParams.set('state', createMetaState(user.id, 'facebook'));
    return res.status(200).json({ url: url.toString() });
  } catch (error) { return res.status(503).json({ error: (error as Error).message }); }
}
