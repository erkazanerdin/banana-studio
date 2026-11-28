import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireAdmin } from '../auth.js';
import { encryptServerSecret } from '../secretEncryption.js';
import { checkHermesConnection, readHermesProviderSettings, validateHermesBaseUrl, validateHermesModel } from '../hermesSettings.js';

const SECRET_CONTEXT = 'workspace:hermes-provider:v1';
export const config = { api: { bodyParser: { sizeLimit: '8kb' } }, maxDuration: 20 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method || '')) return res.status(405).json({ error: 'Method not allowed' });
  const admin = await requireAdmin(req, res); if (!admin) return;
  if (req.method === 'GET') {
    try {
      const settings = await readHermesProviderSettings();
      return res.status(200).json({ baseUrl: settings.baseUrl, model: settings.model, keyConfigured: Boolean(settings.apiKey) });
    } catch (error) { return res.status(503).json({ error: (error as Error).message }); }
  }
  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body.' }); }

  if (body?.action === 'test') {
    try {
      const settings = await readHermesProviderSettings();
      const result = await checkHermesConnection(settings);
      return res.status(200).json({ ok: true, model: settings.model, ...result });
    } catch (error) { return res.status(400).json({ error: (error as Error).message }); }
  }
  if (body?.action !== 'save') return res.status(400).json({ error: 'Unsupported action.' });
  const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim().replace(/\/$/, '') : '';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  const key = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const baseUrlError = validateHermesBaseUrl(baseUrl);
  const modelError = validateHermesModel(model);
  if (baseUrlError || modelError) return res.status(400).json({ error: baseUrlError || modelError });
  if (key.length > 4096) return res.status(400).json({ error: 'The Hermes API key is too long.' });
  const keepKey = !key && body.clearKey !== true;
  if (!keepKey && body.clearKey !== true && !key) return res.status(400).json({ error: 'Enter the Hermes API key.' });
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Secure Hermes settings storage is unavailable.' });
  let encrypted: ReturnType<typeof encryptServerSecret> | null = null;
  try { if (key) encrypted = encryptServerSecret(SECRET_CONTEXT, key); }
  catch (error) { return res.status(503).json({ error: (error as Error).message }); }
  const { error } = await db.rpc('save_hermes_provider_settings', {
    p_base_url: baseUrl, p_model: model,
    p_ciphertext: encrypted?.ciphertext ?? null, p_nonce: encrypted?.nonce ?? null, p_auth_tag: encrypted?.auth_tag ?? null,
    p_keep_key: keepKey, p_updated_by: admin.id,
  });
  if (error) return res.status(503).json({ error: 'Hermes settings could not be saved. Check the Hermes settings migration.' });
  return res.status(200).json({ baseUrl, model, keyConfigured: keepKey || Boolean(encrypted) });
}
