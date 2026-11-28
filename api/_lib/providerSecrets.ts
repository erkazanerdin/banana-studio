import { PROVIDER_KEYS, resolveProvider, type AIProvider, type KeyedProvider } from '../../src/lib/providers.js';
import { createServiceRoleClient } from './auth.js';
import { codexAvailable } from './codexImage.js';
import { decryptServerSecret, encryptServerSecret } from './secretEncryption.js';
import { hermesAccessForUser, readHermesProviderSettings } from './hermesSettings.js';

export type StoredProvider = KeyedProvider | 'youtube';
export const KEYED_PROVIDERS: readonly StoredProvider[] = [...Object.keys(PROVIDER_KEYS) as KeyedProvider[], 'youtube'];
const ENV_KEYS: Record<StoredProvider, string> = { ...PROVIDER_KEYS, youtube: 'YOUTUBE_API_KEY' };
const aad = (userId: string, provider: StoredProvider) => Buffer.from(`${userId}:${provider}:v1`);

export function encryptProviderKey(userId: string, provider: StoredProvider, value: string) {
  return encryptServerSecret(aad(userId, provider).toString(), value);
}

function decryptProviderKey(userId: string, provider: StoredProvider, row: { ciphertext: string; nonce: string; auth_tag: string; key_version: number }) {
  if (row.key_version !== 1) throw new Error('Unsupported encrypted provider key version.');
  return decryptServerSecret(aad(userId, provider).toString(), row);
}

export async function providerKeyForUser(userId: string, provider: AIProvider | 'youtube'): Promise<string | undefined> {
  if (provider === 'codex') return undefined;
  if (provider === 'hermes') {
    if (!await hermesAccessForUser(userId)) return undefined;
    return (await readHermesProviderSettings()).apiKey?.trim() || undefined;
  }
  let userKey: string | undefined;
  if (process.env.BANANA_RUNTIME !== 'local') {
    const db = createServiceRoleClient();
    if (!db) throw new Error('Secure provider key storage is unavailable. Check the Supabase service key configuration.');
    const { data, error } = await db.rpc('get_user_provider_key', { p_user_id: userId, p_provider: provider });
    if (error) throw new Error('Saved provider key could not be loaded.');
    const row = data?.[0];
    if (row) userKey = decryptProviderKey(userId, provider as StoredProvider, row);
  }
  const key = userKey || process.env[ENV_KEYS[provider as StoredProvider]];
  return key?.trim() || undefined;
}

export async function providerAvailabilityForUser(userId: string): Promise<Record<AIProvider, boolean>> {
  if (process.env.BANANA_RUNTIME === 'local') {
    const keyed = Object.fromEntries(Object.entries(PROVIDER_KEYS).map(([provider, env]) => [provider, Boolean(process.env[env]?.trim()) && process.env[`${provider.toUpperCase()}_ENABLED`] !== 'false'])) as Record<KeyedProvider, boolean>;
    return { ...keyed, hermes: false, codex: codexAvailable() };
  }
  const saved = await savedProviderNames(userId);
  const keyed = Object.fromEntries(Object.entries(PROVIDER_KEYS).map(([provider, env]) => {
      const name = provider as KeyedProvider;
      return [name, (saved.has(name) || Boolean(process.env[env]?.trim())) && process.env[`${name.toUpperCase()}_ENABLED`] !== 'false'];
    })) as Record<KeyedProvider, boolean>;
  let hermes = false;
  if (await hermesAccessForUser(userId)) {
    try { hermes = Boolean((await readHermesProviderSettings()).apiKey); } catch { hermes = false; }
  }
  return { ...keyed, hermes, codex: false };
}

export async function chooseProviderForUser(userId: string, model: string, preference?: unknown) {
  return resolveProvider(model, preference, await providerAvailabilityForUser(userId), process.env.BANANA_RUNTIME === 'local' ? [] : ['codex']);
}

export async function providerKeyStatuses(userId: string) {
  const saved = await savedProviderNames(userId);
  return Object.fromEntries(KEYED_PROVIDERS.map(provider => {
    const workspaceConfigured = Boolean(process.env[ENV_KEYS[provider]]?.trim());
    const enabled = provider === 'youtube' || process.env[`${provider.toUpperCase()}_ENABLED`] !== 'false';
    return [provider, {
      saved: saved.has(provider),
      available: (saved.has(provider) || workspaceConfigured) && enabled,
      workspaceConfigured,
    }];
  }));
}

async function savedProviderNames(userId: string): Promise<Set<StoredProvider>> {
  if (process.env.BANANA_RUNTIME === 'local') return new Set();
  const db = createServiceRoleClient();
  if (!db) throw new Error('Secure provider key storage is unavailable. Check the Supabase service key configuration.');
  const { data, error } = await db.rpc('list_user_provider_keys', { p_user_id: userId });
  if (error) throw new Error('Provider key status could not be loaded.');
  return new Set((data || []).map((row: { provider: string }) => row.provider).filter((provider: string): provider is StoredProvider => (KEYED_PROVIDERS as readonly string[]).includes(provider)));
}
