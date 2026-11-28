import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createServiceRoleClient } from './_lib/auth.js';
import { hermesTransferPath, verifyHermesImageTransfer } from './_lib/hermesImageTransfer.js';

export const config = { api: { bodyParser: false }, maxDuration: 60 };
const limit = 25 * 1024 * 1024;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const auth = req.headers.authorization || '';
  const transfer = auth.startsWith('Bearer ') ? verifyHermesImageTransfer(auth.slice(7)) : null;
  if (!transfer) return res.status(401).json({ error: 'Invalid or expired transfer.' });
  const expectedType = transfer.extension === 'jpg' ? 'image/jpeg' : `image/${transfer.extension}`;
  const contentType = (req.headers['content-type'] || '').split(';')[0].toLowerCase();
  if (contentType !== expectedType) return res.status(415).json({ error: 'Unsupported image type.' });
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) return res.status(413).json({ error: 'Image exceeds the upload limit.' });
      chunks.push(bytes);
    }
  } catch { return res.status(400).json({ error: 'Image upload was interrupted.' }); }
  const bytes = Buffer.concat(chunks);
  const valid = transfer.extension === 'png'
    ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    : transfer.extension === 'jpg'
      ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!valid) return res.status(415).json({ error: 'Uploaded file is not a valid image.' });
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Image storage is unavailable.' });
  const path = hermesTransferPath(transfer);
  const { error } = await db.storage.from('media').upload(path, bytes, { contentType: expectedType, upsert: false });
  if (error) {
    if (/already exists|duplicate/i.test(error.message || '')) return res.status(409).json({ error: 'This transfer was already used.' });
    return res.status(503).json({ error: 'Image storage failed.' });
  }
  return res.status(200).json({ ok: true, size: bytes.length });
}
