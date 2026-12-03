import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from '../../auth.js';
import { decryptServerSecret } from '../../secretEncryption.js';

const API_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v27.0';
const METRICS = ['reach', 'views', 'total_interactions', 'accounts_engaged'] as const;
type InsightMetric = typeof METRICS[number];
type PublishedItem = { id: string; account_id: string; status: string; media_type: string; caption: string; scheduled_at: string; post_id: string; published_permalink: string | null };

async function readMediaInsights(host: string, mediaId: string, token: string) {
  const url = new URL(`https://${host}/${API_VERSION}/${encodeURIComponent(mediaId)}/insights`);
  url.searchParams.set('metric', 'reach,views,total_interactions');
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000) });
  const payload = await response.json().catch(() => ({})) as {
    data?: Array<{ name?: string; values?: Array<{ value?: number }>; total_value?: { value?: number } }>;
  };
  if (!response.ok) return null;
  const metrics = Object.fromEntries((payload.data || []).map(metric => {
    const value = Number(metric.total_value?.value ?? metric.values?.[0]?.value);
    return [metric.name || '', Number.isFinite(value) ? value : null];
  }));
  return { reach: metrics.reach ?? null, views: metrics.views ?? null, interactions: metrics.total_interactions ?? null };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' });
  const user = await requireUser(req, res);
  if (!user) return;

  const accountId = typeof req.query?.accountId === 'string' ? req.query.accountId : '';
  const days = Number(typeof req.query?.days === 'string' ? req.query.days : '30');
  if (!/^[0-9a-f-]{36}$/i.test(accountId) || ![7, 30, 90].includes(days)) {
    return res.status(400).json({ error: 'Choose a valid Instagram account and reporting period.' });
  }
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Instagram insights are temporarily unavailable.' });
  const { data: rows, error } = await db.rpc('get_meta_instagram_account', { p_user_id: user.id, p_id: accountId });
  const account = Array.isArray(rows) ? rows[0] : null;
  if (error || !account) return res.status(404).json({ error: 'Instagram account not found.' });

  let token = '';
  let host = 'graph.instagram.com';
  const { data: insightRows } = await db.rpc('get_meta_instagram_insights_access', { p_user_id: user.id, p_account_id: accountId });
  const separateInsightAccess = Array.isArray(insightRows) ? insightRows[0] : null;
  if (separateInsightAccess) {
    const insightPermissions = separateInsightAccess.permissions || [];
    if (!insightPermissions.includes('instagram_business_manage_insights') && !insightPermissions.includes('instagram_manage_insights')) {
      return res.status(403).json({ error: 'Reconnect this account and approve Instagram Insights access to view analytics.', code: 'INSIGHTS_PERMISSION_REQUIRED' });
    }
    if (separateInsightAccess.expires_at && Date.parse(separateInsightAccess.expires_at) <= Date.now()) {
      return res.status(401).json({ error: 'Reconnect this Instagram account to renew access.', code: 'TOKEN_EXPIRED' });
    }
    try {
      const credentials = JSON.parse(decryptServerSecret(`meta-insights:${user.id}:${account.instagram_user_id}:v1`, {
        ciphertext: separateInsightAccess.ciphertext, nonce: separateInsightAccess.nonce, auth_tag: separateInsightAccess.auth_tag,
      }));
      token = typeof credentials.accessToken === 'string' ? credentials.accessToken : '';
      if (credentials.authMethod === 'instagram_unified_login') host = 'graph.facebook.com';
    } catch { /* handled by the missing token guard below */ }
  } else {
    const hasLegacyInsightsPermission = account.permissions?.includes('instagram_business_manage_insights')
      || account.permissions?.includes('instagram_manage_insights');
    if (!hasLegacyInsightsPermission) {
      return res.status(403).json({ error: 'Reconnect this account and approve Instagram Insights access to view analytics.', code: 'INSIGHTS_PERMISSION_REQUIRED' });
    }
    if (Date.parse(account.token_expires_at) <= Date.now()) {
      return res.status(401).json({ error: 'Reconnect this Instagram account to renew access.', code: 'TOKEN_EXPIRED' });
    }
    try {
      const credentials = JSON.parse(decryptServerSecret(`meta-instagram:${user.id}:${account.instagram_user_id}:v1`, {
        ciphertext: account.ciphertext, nonce: account.nonce, auth_tag: account.auth_tag,
      }));
      const instagramLogin = credentials.authMethod === 'instagram_login';
      token = instagramLogin ? credentials.accessToken : credentials.userAccessToken;
      if (!instagramLogin) host = 'graph.facebook.com';
    } catch { /* handled by the missing token guard below */ }
  }
  if (!token) return res.status(401).json({ error: 'Reconnect this Instagram account before loading analytics.', code: 'TOKEN_INVALID' });

  const until = new Date();
  const since = new Date(until.getTime() - Number(days) * 24 * 60 * 60_000);
  const url = new URL(`https://${host}/${API_VERSION}/${encodeURIComponent(String(account.instagram_user_id))}/insights`);
  url.searchParams.set('metric', METRICS.join(','));
  url.searchParams.set('period', 'day');
  url.searchParams.set('metric_type', 'total_value');
  url.searchParams.set('since', String(Math.floor(since.getTime() / 1000)));
  url.searchParams.set('until', String(Math.floor(until.getTime() / 1000)));

  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    const payload = await response.json().catch(() => ({})) as {
      data?: Array<{ name?: string; total_value?: { value?: number }; values?: Array<{ value?: number }> }>;
      error?: { message?: string; code?: number };
    };
    if (!response.ok) {
      const permissionError = response.status === 403 || payload.error?.code === 10 || payload.error?.code === 200;
      return res.status(permissionError ? 403 : response.status === 401 ? 401 : 502).json({
        error: permissionError
          ? 'Meta did not grant Instagram Insights access. Check app review and reconnect with the Insights permission.'
          : response.status === 401 ? 'Instagram access expired. Reconnect this account.' : 'Meta could not load Instagram analytics. Try again shortly.',
        code: permissionError ? 'INSIGHTS_ACCESS_DENIED' : response.status === 401 ? 'TOKEN_EXPIRED' : 'INSIGHTS_UPSTREAM_ERROR',
      });
    }
    const found = new Map((payload.data || []).map(metric => {
      const value = Number(metric.total_value?.value ?? metric.values?.[0]?.value);
      return [metric.name || '', Number.isFinite(value) ? value : null] as const;
    }));
    const metrics = METRICS.map((name: InsightMetric) => ({ name, value: found.get(name) ?? null }));
    const { data: history, error: historyError } = await db.rpc('list_meta_publish_jobs_history_page', {
      p_user_id: user.id, p_before_created_at: null, p_before_id: null, p_limit: 100,
    });
    if (historyError) console.warn('[meta-insights] recent publication history is unavailable');
    const cutoff = since.getTime();
    const recent = (historyError ? [] : (history || []) as PublishedItem[])
      .filter(job => job.account_id === account.id && job.status === 'completed' && job.post_id && Date.parse(job.scheduled_at) >= cutoff)
      .slice(0, 12);
    const posts = await Promise.all(recent.map(async job => {
      try {
        return { id: job.id, media_type: job.media_type, caption: job.caption, published_at: job.scheduled_at, permalink: job.published_permalink, metrics: await readMediaInsights(host, job.post_id, token) };
      } catch {
        return { id: job.id, media_type: job.media_type, caption: job.caption, published_at: job.scheduled_at, permalink: job.published_permalink, metrics: null };
      }
    }));
    return res.status(200).json({ username: account.username, period_days: days, fetched_at: new Date().toISOString(), metrics, posts });
  } catch {
    return res.status(503).json({ error: 'Meta could not be reached. Try loading analytics again.', code: 'INSIGHTS_NETWORK_ERROR' });
  }
}
