import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createUserScopedClient, requireAdmin, requireUser } from '../../auth.js';

const stateKey = () => {
  const value = process.env.BANANA_USER_KEYS_ENCRYPTION_KEY?.trim();
  if (!value) throw new Error('Secure credential storage is not configured.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('Secure credential storage is misconfigured.');
  return key;
};

type MetaAuthProvider = 'facebook' | 'instagram_login';

export function createMetaState(userId: string, provider: MetaAuthProvider = 'facebook') {
  const payload = Buffer.from(JSON.stringify({ userId, provider, issuedAt: Date.now(), nonce: randomBytes(16).toString('base64url') })).toString('base64url');
  const signature = createHmac('sha256', stateKey()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyMetaAuthState(state: string): { userId: string; provider: MetaAuthProvider } {
  const [payload, signature, ...extra] = state.split('.');
  if (!payload || !signature || extra.length || state.length > 2048) throw new Error('Invalid Meta authorization state.');
  const expected = createHmac('sha256', stateKey()).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw new Error('Invalid Meta authorization state.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (typeof decoded.userId !== 'string' || !Number.isFinite(decoded.issuedAt) || Date.now() - decoded.issuedAt > 10 * 60_000 || decoded.issuedAt > Date.now() + 60_000) throw new Error('Meta authorization expired. Please reconnect.');
  return { userId: decoded.userId as string, provider: decoded.provider === 'instagram_login' ? 'instagram_login' : 'facebook' };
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
  const instagramLoginAvailable = Boolean(instagramAppId && instagramAppSecret && instagramRedirectUri);
  const facebookLoginConfigured = Boolean(legacyAppId && legacyAppSecret && legacyRedirectUri);
  if (requestedProvider === 'options') {
    const { data: profile, error } = await createUserScopedClient(req).from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (error) return res.status(503).json({ error: 'Instagram connection options could not be loaded.' });
    return res.status(200).json({ providers: {
      instagram_login: instagramLoginAvailable,
      facebook_login: profile?.role === 'admin' && facebookLoginConfigured,
    } });
  }
  if (requestedProvider && !['instagram_login', 'facebook_login'].includes(requestedProvider)) {
    return res.status(400).json({ error: 'Unsupported Instagram connection method.' });
  }
  const shouldUseInstagramLogin = requestedProvider === 'instagram_login'
    || (!requestedProvider && instagramLoginAvailable);
  const includeInsights = query.insights === '1';
  if (shouldUseInstagramLogin && !instagramLoginAvailable) {
    return res.status(503).json({ error: 'Direct Instagram connection is not available yet. The app administrator needs to finish Instagram Login setup.' });
  }
  if (shouldUseInstagramLogin) {
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', instagramAppId!);
    url.searchParams.set('redirect_uri', instagramRedirectUri!);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', `instagram_business_basic,instagram_business_content_publish${includeInsights ? ',instagram_business_manage_insights' : ''}`);
    url.searchParams.set('enable_fb_login', 'false');
    url.searchParams.set('state', createMetaState(user.id, 'instagram_login'));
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
    url.searchParams.set('scope', `instagram_basic,instagram_content_publish,pages_read_engagement,pages_show_list,business_management${includeInsights ? ',instagram_manage_insights' : ''}`);
    url.searchParams.set('auth_type', 'rerequest');
    url.searchParams.set('state', createMetaState(user.id, 'facebook'));
    return res.status(200).json({ url: url.toString() });
  } catch (error) { return res.status(503).json({ error: (error as Error).message }); }
}
