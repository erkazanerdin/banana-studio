import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../../auth.js';
import { decryptServerSecret } from '../../secretEncryption.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res); if (!user) return;
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Secure account storage is unavailable.' });
  if (req.method === 'GET') {
    const { data, error } = await db.rpc('list_meta_instagram_accounts', { p_user_id: user.id });
    if (error) return res.status(503).json({ error: 'Instagram accounts could not be loaded.' });
    const accounts = await Promise.all((data || []).map(async (account: any) => {
      const { data: credentialRows, error: credentialError } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: account.id });
      if (credentialError || !Array.isArray(credentialRows) || !credentialRows[0]) {
        return { ...account, auth_method: 'unknown' };
      }
      try {
        const stored = credentialRows[0];
        const credentials = JSON.parse(decryptServerSecret(`meta-instagram:${user.id}:${account.instagram_user_id}:v1`, {
          ciphertext: stored.ciphertext, nonce: stored.nonce, auth_tag: stored.auth_tag,
        }));
        return { ...account, auth_method: credentials.authMethod === 'instagram_login' ? 'instagram_login' : credentials.version === 2 ? 'facebook_login' : 'unknown' };
      } catch {
        return { ...account, auth_method: 'unknown' };
      }
    }));
    return res.status(200).json({ accounts });
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }
  if (body?.action !== 'disconnect' || typeof body.id !== 'string') return res.status(400).json({ error: 'Invalid disconnect request.' });
  const { error } = await db.rpc('delete_meta_instagram_account', { p_user_id: user.id, p_id: body.id });
  if (error) return res.status(503).json({ error: 'Instagram account could not be disconnected.' });
  return res.status(200).json({ ok: true });
}
