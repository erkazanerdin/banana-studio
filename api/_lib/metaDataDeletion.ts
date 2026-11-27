import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const appSecret = () => {
  const value = process.env.META_INSTAGRAM_APP_SECRET?.trim();
  if (!value) throw new Error('Meta Instagram app secret is not configured.');
  return value;
};

export function readMetaDeletionUserId(signedRequest: string): string {
  const [signature, payload, ...extra] = signedRequest.split('.');
  if (!signature || !payload || extra.length || signedRequest.length > 8192) throw new Error('Invalid Meta signed request.');
  const expected = createHmac('sha256', appSecret()).update(payload).digest();
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(expected, received)) throw new Error('Invalid Meta signed request.');
  let data: any;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
  catch { throw new Error('Invalid Meta signed request.'); }
  if (data?.algorithm !== 'HMAC-SHA256' || !['string', 'number'].includes(typeof data.user_id)
    || !String(data.user_id).trim() || String(data.user_id).length > 128) throw new Error('Invalid Meta signed request.');
  return String(data.user_id);
}

export function createMetaDeletionReceipt() {
  const code = randomBytes(16).toString('hex');
  const proof = createHmac('sha256', appSecret()).update(`meta-data-deletion:v1:${code}`).digest('hex');
  return { code, proof };
}

export function verifyMetaDeletionReceipt(code: string, proof: string): boolean {
  if (!/^[a-f0-9]{32}$/.test(code) || !/^[a-f0-9]{64}$/.test(proof)) return false;
  const expected = createHmac('sha256', appSecret()).update(`meta-data-deletion:v1:${code}`).digest();
  const received = Buffer.from(proof, 'hex');
  return received.length === expected.length && timingSafeEqual(expected, received);
}

export function getApplicationOrigin(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return new URL(configured).origin;
  const redirect = process.env.META_INSTAGRAM_REDIRECT_URI?.trim();
  if (redirect) return new URL(redirect).origin;
  throw new Error('Set APP_URL or META_INSTAGRAM_REDIRECT_URI on the server.');
}
