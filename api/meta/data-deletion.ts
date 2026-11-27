import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createServiceRoleClient } from '../_lib/auth.js';
import { createMetaDeletionReceipt, getApplicationOrigin, readMetaDeletionUserId } from '../_lib/metaDataDeletion.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  let body: any = req.body;
  if (typeof body === 'string') {
    try {
      body = (req.headers['content-type'] || '').includes('application/x-www-form-urlencoded')
        ? Object.fromEntries(new URLSearchParams(body))
        : JSON.parse(body);
    } catch { body = null; }
  }
  const signedRequest = typeof body?.signed_request === 'string' ? body.signed_request : '';
  if (!signedRequest) return res.status(400).json({ error: 'Missing signed request.' });

  let instagramUserId: string;
  try { instagramUserId = readMetaDeletionUserId(signedRequest); }
  catch { return res.status(400).json({ error: 'Invalid Meta deletion request.' }); }

  let statusUrl: URL;
  let confirmationCode: string;
  try {
    const receipt = createMetaDeletionReceipt();
    confirmationCode = receipt.code;
    statusUrl = new URL('/api/meta/data-deletion-status', getApplicationOrigin());
    statusUrl.search = new URLSearchParams(receipt).toString();
  } catch {
    return res.status(503).json({ error: 'Data deletion is temporarily unavailable.' });
  }

  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Data deletion is temporarily unavailable.' });
  const { error } = await db.rpc('delete_meta_instagram_data', { p_instagram_user_id: instagramUserId });
  if (error) {
    console.error('Meta Instagram data deletion failed.');
    return res.status(503).json({ error: 'Data deletion is temporarily unavailable.' });
  }

  return res.status(200).json({ url: statusUrl.toString(), confirmation_code: confirmationCode });
}
