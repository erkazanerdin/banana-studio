import { supabase } from './authService';

export interface WebResearchSource {
  title: string;
  url: string;
  domain: string;
  content: string;
}

/** Fetch cited page context on the authenticated server, keeping external HTML out of the browser. */
export async function researchWebSources(prompt: string): Promise<WebResearchSource[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Your session expired. Sign in again to research web sources.');
  const response = await fetch('/api/web-research', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `Web research failed (HTTP ${response.status}).`);
  if (!Array.isArray(data?.sources) || !data.sources.length) throw new Error('No reliable web sources were found. Adjust your instructions or turn off web research.');
  return data.sources as WebResearchSource[];
}
