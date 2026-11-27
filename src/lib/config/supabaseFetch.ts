/**
 * Older supabase-js versions send every API key as both `apikey` and a Bearer
 * token. Supabase's newer sb_publishable_/sb_secret_ keys are opaque values;
 * the gateway expects them only as `apikey` and mints the Postgres role JWT.
 * Preserve real user/session Bearer tokens and legacy JWT API keys unchanged.
 */
export const supabaseCompatibleFetch = (apiKey: string, baseFetch: typeof fetch = fetch): typeof fetch =>
  async (input, init) => {
    if (!apiKey.startsWith('sb_publishable_') && !apiKey.startsWith('sb_secret_')) return baseFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.get('Authorization') === `Bearer ${apiKey}`) headers.delete('Authorization');
    return baseFetch(input, { ...init, headers });
  };
