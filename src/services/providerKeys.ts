import { supabase } from './authService';

export type ProviderKeyName = 'openai' | 'openrouter' | 'anthropic' | 'gemini' | 'fal' | 'evolink' | 'youtube';
export const PROVIDER_KEY_LABELS: Record<ProviderKeyName, string> = {
  openai: 'OpenAI', openrouter: 'OpenRouter', anthropic: 'Anthropic', gemini: 'Google Gemini', fal: 'fal.ai', evolink: 'EvoLink', youtube: 'YouTube Data API',
};
export type ProviderKeyStatuses = Record<ProviderKeyName, { saved: boolean; available: boolean; workspaceConfigured: boolean }>;

async function request(body?: unknown) {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error('Sign in before managing provider keys.');
  const response = await fetch('/api/provider-keys', {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Provider key request failed.');
  return result.providers as ProviderKeyStatuses;
}
export const getProviderKeyStatuses = () => request();
export const saveProviderKey = (provider: ProviderKeyName, key: string) => request({ action: 'save', provider, key });
export const removeProviderKey = (provider: ProviderKeyName) => request({ action: 'remove', provider });
