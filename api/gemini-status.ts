import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, requireUser } from './_lib/auth.js';
import { providerAvailabilityForUser } from './_lib/providerSecrets.js';

/**
 * Lightweight status endpoint so the client can decide whether to surface
 * the "API key required" UI without leaking any actual credentials.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const user = await requireUser(req, res);
  if (!user) return;

  const providers = await providerAvailabilityForUser(user.id);
  const configured = Boolean(providers.gemini || providers.openrouter);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ configured, providers,
    openRouterConfigured: Boolean(providers.openrouter) && process.env.OPENROUTER_ENABLED !== 'false',
  });
}
