import { createServiceRoleClient } from './auth.js';
import { decryptServerSecret } from './secretEncryption.js';

const SECRET_CONTEXT = 'workspace:hermes-provider:v1';
export const DEFAULT_HERMES_BASE_URL = 'https://hermes.novaglutensiz.com/v1';
export const DEFAULT_HERMES_MODEL = 'gpt-5.6-luna';

export interface HermesProviderSettings {
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export async function readHermesProviderSettings(): Promise<HermesProviderSettings> {
  const db = createServiceRoleClient();
  if (!db) throw new Error('Secure Hermes settings storage is unavailable.');
  const { data, error } = await db.rpc('get_hermes_provider_settings');
  if (error) throw new Error('Hermes settings could not be loaded. Apply the Hermes settings database migration.');
  const row = data?.[0];
  if (!row) return { baseUrl: DEFAULT_HERMES_BASE_URL, model: DEFAULT_HERMES_MODEL };
  const apiKey = row.ciphertext ? decryptServerSecret(SECRET_CONTEXT, row) : undefined;
  return { baseUrl: row.base_url, model: row.model, ...(apiKey ? { apiKey } : {}) };
}

export const hermesAccessForUser = async (userId: string): Promise<boolean> => {
  const db = createServiceRoleClient();
  if (!db) return false;
  const { data, error } = await db.rpc('user_has_hermes_access', { p_user_id: userId });
  if (error) return false;
  return data === true;
};

export const validateHermesBaseUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 300) return 'Enter a valid Hermes Base URL.';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.hostname !== 'hermes.novaglutensiz.com' || url.port || url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)) {
      return 'Use the HTTPS Hermes endpoint https://hermes.novaglutensiz.com/v1.';
    }
    return null;
  } catch { return 'Enter a valid Hermes Base URL.'; }
};

export const validateHermesModel = (value: unknown): string | null =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(value.trim())
    ? null : 'Enter a valid model ID (up to 128 letters, numbers, dots, underscores, slashes, or hyphens).';

export const checkHermesConnection = async (settings: HermesProviderSettings) => {
  if (!settings.apiKey) throw new Error('Add the Hermes API key before testing the connection.');
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/models`;
  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${settings.apiKey}`, Accept: 'application/json' } });
  } catch { throw new Error('Hermes could not be reached from the app server. Check the URL and server network access.'); }
  if (response.status === 401 || response.status === 403) throw new Error('Hermes rejected the API key. Check the gateway API key and save it again.');
  if (!response.ok) throw new Error(`Hermes connection check failed (HTTP ${response.status}).`);
  const payload = await response.json().catch(() => null);
  const models = Array.isArray(payload?.data) ? payload.data.map((entry: any) => entry?.id).filter((id: unknown): id is string => typeof id === 'string').slice(0, 100) : [];
  return { modelAvailable: models.includes(settings.model), models };
};
