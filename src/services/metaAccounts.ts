import { supabase } from './authService';

export interface MetaInstagramAccount { id: string; instagram_user_id: string; username: string; account_type: string; token_expires_at: string; permissions: string[]; auth_method?: 'facebook_login'|'instagram_login'|'unknown'; }
export interface MetaInstagramAudio { audio_id: string; title: string; artist: string; duration_in_ms: number; cover_artwork_thumbnail_url: string | null; preview_url: string | null; preview_link: string | null; is_ads_eligible: boolean; }
export type MetaConnectProvider = 'instagram_login' | 'facebook_login';
export interface MetaConnectOptions { instagram_login: boolean; facebook_login: boolean; facebook_page?: boolean; }
export interface MetaFacebookPage { id: string; page_id: string; page_name: string; token_expires_at: string; permissions: string[]; created_at: string; }
export interface MetaFacebookPublishJob { id: string; page_connection_id: string; page_id: string; page_name: string; generation_id: string | null; media_url: string | null; caption: string; scheduled_at: string; status: 'scheduled'|'processing'|'completed'|'failed'|'cancelled'; post_id: string | null; error: string | null; created_at: string; completed_at: string | null; publication_snapshot?: Record<string, unknown>; }
export interface MetaFacebookPostDraft { id: string; generation_id: string | null; title: string; payload: Record<string, unknown>; updated_at: string; }
export interface MetaPublishJob { id: string; account_id: string | null; username: string; generation_id: string | null; media_type: 'POST'|'REEL'|'STORY'; media_kind?: 'image'|'video'; caption: string; scheduled_at: string; status: 'scheduled'|'processing'|'completed'|'failed'|'cancelled'; source: 'manual'|'automatic'; post_id?: string | null; published_permalink?: string | null; error?: string | null; created_at: string; completed_at?: string | null; media_url?: string | null; audio_id?: string | null; audio_title?: string | null; audio_artist?: string | null; audio_volume?: number | null; video_volume?: number | null; publication_snapshot?: Record<string, unknown>; }
export interface MetaPublishJobsCursor { createdAt: string; id: string; }
export interface MetaPublishJobsPage { jobs: MetaPublishJob[]; nextCursor: MetaPublishJobsCursor | null; }
export interface MetaInstagramPostDraft { id: string; generation_id: string; title: string; payload: Record<string, unknown>; updated_at: string; }
export interface MetaPublishAutomation { account_id: string; enabled: boolean; image_media_type: 'POST'|'STORY'|null; video_media_type: 'REEL'|'STORY'|null; delay_minutes: number; caption_template: string; }
const request = async (path: string, init?: RequestInit) => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to manage Instagram accounts.');
  const response = await fetch(path, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers || {}) }, cache: 'no-store' });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Instagram account request failed.');
  return payload;
};
export const listMetaAccounts = async (): Promise<MetaInstagramAccount[]> => (await request('/api/meta/accounts')).accounts;
export const searchMetaInstagramAudio = async (accountId: string, query = ''): Promise<MetaInstagramAudio[]> => {
  const params = new URLSearchParams({ accountId });
  if (query.trim()) params.set('q', query.trim());
  return (await request(`/api/meta/audio?${params}`)).audio;
};
export const getMetaInstagramAudio = async (accountId: string, audioId: string): Promise<MetaInstagramAudio | null> => {
  const params = new URLSearchParams({ accountId, audioId });
  const rows = (await request(`/api/meta/audio?${params}`)).audio;
  return Array.isArray(rows) ? rows[0] || null : null;
};
export const getMetaConnectOptions = async (): Promise<MetaConnectOptions> => (await request('/api/meta/connect?provider=options')).providers;
export const startMetaFacebookPageConnect = async (): Promise<string> => (await request('/api/meta/connect?provider=facebook_page')).url;
export const listMetaFacebookPages = async (): Promise<MetaFacebookPage[]> => (await request('/api/meta/facebook-pages')).pages;
export const disconnectMetaFacebookPage = async (id: string): Promise<void> => { await request('/api/meta/facebook-pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'disconnect', id }) }); };
export const createMetaFacebookPublishJob = async (input: { pageConnectionId: string; generationId?: string; caption: string; scheduledAt: string; publicationSnapshot?: Record<string, unknown> }): Promise<string> => (await request('/api/meta/facebook-publish-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).id;
export const listMetaFacebookDrafts = async (): Promise<MetaFacebookPostDraft[]> => (await request('/api/meta/facebook-publish-drafts')).drafts;
export const saveMetaFacebookDraft = async (input: { id?: string; generationId?: string | null; title: string; payload: Record<string, unknown> }): Promise<string> => (await request('/api/meta/facebook-publish-drafts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).id;
export const deleteMetaFacebookDraft = async (id: string): Promise<void> => { await request('/api/meta/facebook-publish-drafts', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }); };
export const listMetaFacebookPublishJobs = async (): Promise<MetaFacebookPublishJob[]> => (await request('/api/meta/facebook-publish-jobs')).jobs;
export const cancelMetaFacebookPublishJob = async (id: string): Promise<void> => { await request('/api/meta/facebook-publish-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel', id }) }); };
export const startMetaConnect = async (provider: MetaConnectProvider, includeInsights = false, accountId?: string, insightsOnly = false): Promise<string> => {
  const query = new URLSearchParams({ provider });
  if (includeInsights) query.set('insights', '1');
  if (insightsOnly) query.set('insightsOnly', '1');
  if (accountId) query.set('accountId', accountId);
  return (await request(`/api/meta/connect?${query}`)).url;
};
export interface MetaInstagramInsight { name: string; value: number | null; }
export interface MetaInstagramInsights { username: string; period_days: number; fetched_at: string; metrics: MetaInstagramInsight[]; posts: Array<{ id: string; media_type: string; caption: string; published_at: string; permalink: string | null; metrics: { reach: number | null; views: number | null; interactions: number | null } | null }>; }
export const getMetaInstagramInsights = async (accountId: string, days = 30): Promise<MetaInstagramInsights> => {
  const query = new URLSearchParams({ accountId, days: String(days) });
  return request(`/api/meta/insights?${query}`);
};
export const disconnectMetaAccount = async (id: string): Promise<void> => { await request('/api/meta/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'disconnect', id }) }); };
export const listMetaPublishJobs = async (cursor?: MetaPublishJobsCursor): Promise<MetaPublishJobsPage> => {
  const query = cursor ? `?beforeCreatedAt=${encodeURIComponent(cursor.createdAt)}&beforeId=${encodeURIComponent(cursor.id)}` : '';
  return request(`/api/meta/publish-jobs${query}`);
};
export const createMetaPublishJobs = async (input: { accountIds: string[]; generationId: string; mediaType: MetaPublishJob['media_type']; caption: string; scheduledAt: string; audioId?: string; audioTitle?: string; audioArtist?: string; audioVolume?: number; videoVolume?: number; publicationSnapshot?: Record<string, unknown> }): Promise<string[]> => (await request('/api/meta/publish-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).ids;
export const createMetaPublishCampaignJobs = async (input: { accountIds: string[]; items: Array<{ generationId: string; mediaType: MetaPublishJob['media_type']; caption: string; scheduledAt: string; headline?: string; visualPrompt?: string; mediaPrompt?: string }> }): Promise<string[]> => (await request('/api/meta/publish-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, campaign: true }) })).ids;
export const createMetaPublishJob = async (input: { accountId: string; generationId: string; mediaType: MetaPublishJob['media_type']; caption: string; scheduledAt: string }): Promise<string> => (await request('/api/meta/publish-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).id;
export const listMetaInstagramDrafts = async (): Promise<MetaInstagramPostDraft[]> => (await request('/api/meta/publish-drafts')).drafts;
export const saveMetaInstagramDraft = async (input: { id?: string; generationId: string; title: string; payload: Record<string, unknown> }): Promise<string> => (await request('/api/meta/publish-drafts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).id;
export const deleteMetaInstagramDraft = async (id: string): Promise<void> => { await request('/api/meta/publish-drafts', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }); };
export const cancelMetaPublishJob = async (id: string): Promise<void> => { await request('/api/meta/publish-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel', id }) }); };
export const getMetaPublishAutomation = async (): Promise<MetaPublishAutomation[]> => (await request('/api/meta/automation')).settings;
export const saveMetaPublishAutomation = async (settings: MetaPublishAutomation[]): Promise<MetaPublishAutomation[]> => (await request('/api/meta/automation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings }) })).settings;
