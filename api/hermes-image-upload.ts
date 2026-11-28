import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createServiceRoleClient } from './_lib/auth.js';
import { hermesTransferPath, verifyHermesImageTransfer, type HermesImageExtension } from './_lib/hermesImageTransfer.js';
import sharp from 'sharp';

export const config = { api: { bodyParser: false }, maxDuration: 60 };
const limit = 25 * 1024 * 1024;
const mimeByExtension: Record<HermesImageExtension, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', tif: 'image/tiff', bmp: 'image/bmp' };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const auth = req.headers.authorization || '';
  const transfer = auth.startsWith('Bearer ') ? verifyHermesImageTransfer(auth.slice(7)) : null;
  if (!transfer) {
    console.warn('Hermes image upload rejected', { reason: 'invalid_or_expired_transfer' });
    return res.status(401).json({ error: 'Invalid or expired transfer.' });
  }
  const expectedType = mimeByExtension[transfer.extension];
  const contentType = (req.headers['content-type'] || '').split(';')[0].toLowerCase();
  if (contentType !== expectedType) {
    console.warn('Hermes image upload rejected', { reason: 'content_type_mismatch', extension: transfer.extension });
    return res.status(415).json({ error: 'Unsupported image type.' });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) {
        console.warn('Hermes image upload rejected', { reason: 'size_limit', extension: transfer.extension });
        return res.status(413).json({ error: 'Image exceeds the upload limit.' });
      }
      chunks.push(bytes);
    }
  } catch {
    console.warn('Hermes image upload interrupted', { extension: transfer.extension });
    return res.status(400).json({ error: 'Image upload was interrupted.' });
  }
  const bytes = Buffer.concat(chunks);
  try {
    const metadata = await sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' }).metadata();
    const expectedFormat = transfer.extension === 'jpg' ? 'jpeg' : transfer.extension === 'tif' ? 'tiff' : transfer.extension === 'avif' ? 'heif' : transfer.extension;
    if (metadata.format !== expectedFormat) return res.status(415).json({ error: 'Uploaded file does not match its image format.' });
  } catch { return res.status(415).json({ error: 'Uploaded file is not a supported raster image.' }); }
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Image storage is unavailable.' });
  const path = hermesTransferPath(transfer);
  const { error } = await db.storage.from('media').upload(path, bytes, { contentType: expectedType, upsert: false });
  if (error) {
    if (/already exists|duplicate/i.test(error.message || '')) {
      console.warn('Hermes image upload conflicted', { reason: 'duplicate_transfer', extension: transfer.extension, size: bytes.length });
      return res.status(409).json({ error: 'This transfer was already used.' });
    }
    console.error('Hermes image upload storage failed', { reason: error.name || 'storage_error', extension: transfer.extension, size: bytes.length });
    return res.status(503).json({ error: 'Image storage failed.' });
  }
  console.info('Hermes image upload stored', { extension: transfer.extension, size: bytes.length });
  return res.status(200).json({ ok: true, size: bytes.length });
}
