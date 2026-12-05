import { createHmac, timingSafeEqual } from 'node:crypto';

export type HermesImageExtension = 'png'|'jpg'|'webp'|'avif'|'gif'|'tif'|'bmp';
export type HermesImageTransfer = { userId: string; generationId: string; extension: HermesImageExtension; expiresAt: number };
const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');

export const issueHermesImageTransfer = (value: HermesImageTransfer) => {
  if (!secret()) throw new Error('Hermes image transfer signing is unavailable.');
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${payload}.${sign(payload)}`;
};

export const verifyHermesImageTransfer = (token: string): HermesImageTransfer | null => {
  if (!secret() || token.length > 2048) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return null;
  const expected = Buffer.from(sign(payload));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!value || !/^[0-9a-f-]{36}$/i.test(value.userId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(value.generationId)
      || !['png','jpg','webp','avif','gif','tif','bmp'].includes(value.extension) || !Number.isSafeInteger(value.expiresAt)
      || value.expiresAt < Date.now() || value.expiresAt > Date.now() + 5 * 60_000) return null;
    return value as HermesImageTransfer;
  } catch { return null; }
};

// Keep temporary files beneath the owning user's storage prefix so RLS permits
// a narrowly scoped signed upload URL, without granting access to other users.
export const hermesTransferPath = (value: HermesImageTransfer) => `${value.userId}/hermes-transfer/${value.generationId}.${value.extension}`;

/** Retry-safe signed upload for Hermes' one-generation temporary object. */
export const createHermesTransferUploadUrl = async (storage: {
  createSignedUploadUrl(path: string, options: { upsert: boolean }): Promise<{ data: { signedUrl?: string } | null; error: unknown }>;
}, path: string) => {
  const { data, error } = await storage.createSignedUploadUrl(path, { upsert: true });
  if (error || !data?.signedUrl) throw new Error('The temporary image upload could not be prepared.');
  return data;
};
