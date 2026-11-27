import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from './_lib/auth.js';
import { encryptProviderKey, KEYED_PROVIDERS, providerKeyStatuses } from './_lib/providerSecrets.js';

export const config = { api: { bodyParser: { sizeLimit: '8kb' } }, maxDuration: 15 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  if (req.method === 'GET') {
    try { return res.status(200).json({ providers: await providerKeyStatuses(user.id) }); }
    catch (error) { return res.status(503).json({ error: (error as Error).message }); }
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body' }); }
  if (!(KEYED_PROVIDERS as readonly string[]).includes(body?.provider)) return res.status(400).json({ error: 'Unsupported provider.' });
  if (!['save', 'remove'].includes(body?.action)) return res.status(400).json({ error: 'Unsupported action.' });
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Secure provider key storage is unavailable.' });
  const provider = body.provider as typeof KEYED_PROVIDERS[number];
  if (body.action === 'remove') {
    const { error } = await db.rpc('delete_user_provider_key', { p_user_id: user.id, p_provider: provider });
    if (error) return res.status(503).json({ error: 'Provider key could not be removed.' });
  } else {
    if (typeof body.key !== 'string' || !body.key.trim() || body.key.length > 4096) return res.status(400).json({ error: 'Enter a valid provider key.' });
    let encrypted;
    try { encrypted = encryptProviderKey(user.id, provider, body.key.trim()); }
    catch (error) { return res.status(503).json({ error: (error as Error).message }); }
    const { error } = await db.rpc('save_user_provider_key', {
      p_user_id: user.id, p_provider: provider,
      p_ciphertext: encrypted.ciphertext, p_nonce: encrypted.nonce, p_auth_tag: encrypted.auth_tag,
    });
    if (error) return res.status(503).json({ error: 'Provider key could not be saved.' });
  }
  return res.status(200).json({ providers: await providerKeyStatuses(user.id) });
}
