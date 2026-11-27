import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const key = () => {
  const value = process.env.BANANA_USER_KEYS_ENCRYPTION_KEY?.trim();
  if (!value) throw new Error('Secure credential storage is not configured. Set BANANA_USER_KEYS_ENCRYPTION_KEY on the server.');
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length !== 32 || decoded.toString('base64') !== value) throw new Error('BANANA_USER_KEYS_ENCRYPTION_KEY must be a canonical base64 encoded 32-byte key.');
  return decoded;
};

export function encryptServerSecret(context: string, value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), nonce);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), nonce: nonce.toString('base64'), auth_tag: cipher.getAuthTag().toString('base64') };
}

export function decryptServerSecret(context: string, row: { ciphertext: string; nonce: string; auth_tag: string }) {
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(row.nonce, 'base64'));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(row.auth_tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
