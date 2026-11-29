import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, requireUser } from '../../auth.js';

const stateKey = () => {
  const value = process.env.BANANA_USER_KEYS_ENCRYPTION_KEY?.trim();
  if (!value) throw new Error('Secure credential storage is not configured.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('Secure credential storage is misconfigured.');
  return key;
};

export function createMetaState(userId: string) {
  const payload = Buffer.from(JSON.stringify({ userId, issuedAt: Date.now(), nonce: randomBytes(16).toString('base64url') })).toString('base64url');
  const signature = createHmac('sha256', stateKey()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyMetaState(state: string) {
  const [payload, signature, ...extra] = state.split('.');
  if (!payload || !signature || extra.length || state.length > 2048) throw new Error('Invalid Meta authorization state.');
  const expected = createHmac('sha256', stateKey()).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw new Error('Invalid Meta authorization state.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (typeof decoded.userId !== 'string' || !Number.isFinite(decoded.issuedAt) || Date.now() - decoded.issuedAt > 10 * 60_000 || decoded.issuedAt > Date.now() + 60_000) throw new Error('Meta authorization expired. Please reconnect.');
  return decoded.userId as string;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const appId = process.env.META_INSTAGRAM_APP_ID?.trim();
  const redirectUri = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  if (!appId || !redirectUri) return res.status(503).json({ error: 'Meta Instagram Login is not configured on the server.' });
  try {
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', appId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    // Instagram Login uses the current `...content_publishing` permission.
    // The older `...content_publish` value belongs to legacy/Facebook Login
    // integrations and can make Instagram reject the authorization URL.
    url.searchParams.set('scope', 'instagram_business_basic,instagram_business_content_publishing');
    url.searchParams.set('state', createMetaState(user.id));
    return res.status(200).json({ url: url.toString() });
  } catch (error) { return res.status(503).json({ error: (error as Error).message }); }
}
