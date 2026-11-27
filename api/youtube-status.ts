import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, requireUser } from './_lib/auth.js';
import { providerKeyForUser } from './_lib/providerSecrets.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const user = await requireUser(req, res);
  if (!user) return;

  const configured = Boolean(await providerKeyForUser(user.id, 'youtube'));
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ configured });
}
