import { supabase } from './authService';

export interface HermesAdminSettings { baseUrl: string; model: string; keyConfigured: boolean }
const request = async (body?: unknown) => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in as an admin to manage Hermes settings.');
  const response = await fetch('/api/hermes-settings', { method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Hermes settings request failed.');
  return payload;
};
export const getHermesAdminSettings = () => request() as Promise<HermesAdminSettings>;
export const saveHermesAdminSettings = (values: { baseUrl: string; model: string; apiKey?: string; clearKey?: boolean }) => request({ action: 'save', ...values }) as Promise<HermesAdminSettings>;
export const testHermesAdminSettings = () => request({ action: 'test' }) as Promise<{ ok: true; model: string; modelAvailable: boolean; models: string[] }>;
