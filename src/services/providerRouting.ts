import { supabase } from './authService';
import { MODEL_ROUTES, resolveProvider, type ProviderAvailability, type ProviderChoice } from '../lib/providers';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';

// Preferences contain only route names. Credentials stay in the native vault/server.
const storageKey = (userId: string) => `banana-provider-routes-v1:${userId}`;
const readStoredPreferences = (userId: string): Record<string, ProviderChoice> => {
  try { return JSON.parse(localStorage.getItem(storageKey(userId)) || '{}'); } catch { return {}; }
};
const validPreferences = (value: unknown): Record<string, ProviderChoice> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([model, provider]) => !!MODEL_ROUTES[model]
    && typeof provider === 'string' && (provider === 'auto' || provider !== 'codex' && MODEL_ROUTES[model].includes(provider as any))) as Array<[string, ProviderChoice]>);
};
const requestCloudPreferences = async (preferences?: Record<string, ProviderChoice>) => {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error('Sign in before saving settings.');
  const response = await fetch('/api/provider-preferences', {
    method: preferences ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${data.session.access_token}`, ...(preferences ? { 'Content-Type': 'application/json' } : {}) },
    ...(preferences ? { body: JSON.stringify({ preferences }) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Provider preferences could not be loaded.');
  return validPreferences(payload.preferences);
};
export async function getProviderPreferences(): Promise<Record<string, ProviderChoice>> {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user.id) return {};
  if (isLocalWorkspace()) {
    const result = await supabase.rpc('get_provider_preferences');
    if (result.error) throw new Error('Provider preferences could not be loaded.');
    return result.data || {};
  }
  const saved = await requestCloudPreferences();
  // Carry browser-local route choices forward once for users upgrading from
  // releases that stored cloud workspace routes only in localStorage.
  const legacy = validPreferences(readStoredPreferences(data.session.user.id));
  const missing = Object.fromEntries(Object.entries(legacy).filter(([model]) => !(model in saved)));
  return Object.keys(missing).length ? requestCloudPreferences(missing) : saved;
}
export async function saveProviderPreference(model: string, value: ProviderChoice) {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user.id) throw new Error('Sign in before saving settings.');
  if (isLocalWorkspace()) {
    const result = await supabase.rpc('save_provider_preference',{p_model:model,p_provider:value});
    if (result.error) throw new Error('Provider preferences could not be saved.');
    return;
  }
  if (!MODEL_ROUTES[model] || (value !== 'auto' && (value === 'codex' || !MODEL_ROUTES[model].includes(value)))) throw new Error('This provider is not available for the selected model in a web workspace.');
  await requestCloudPreferences({ [model]: value });
}
export async function getProviderAvailability(signal?: AbortSignal): Promise<ProviderAvailability> {
  const { data } = await supabase.auth.getSession();
  const response = await fetch('/api/gemini-status', { cache: 'no-store', signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${data.session?.access_token || ''}` } });
  if (!response.ok) throw new Error('Provider availability could not be checked. No generation was submitted.');
  const payload = await response.json();
  return { ...(payload.providers || {}), ...(typeof payload.hermesModel === 'string' ? { hermesModel: payload.hermesModel } : {}) };
}
export async function selectProvider(model: string, signal?: AbortSignal) {
  const [preferences, available] = await Promise.all([getProviderPreferences(), getProviderAvailability(signal)]);
  return resolveProvider(model, preferences[model], available, isLocalWorkspace() ? [] : ['codex']);
}
