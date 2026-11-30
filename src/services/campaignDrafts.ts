import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import { getSession } from './authService';
import type { CampaignDraftStatus, CampaignPlan } from './campaignPlanner';

export interface CampaignDraft {
  id: string;
  title: string;
  status: CampaignDraftStatus;
  brief: string;
  platform: string;
  audience: string;
  voice: string;
  dayCount: number;
  plan: CampaignPlan;
  updatedAt: string;
}

const LOCAL_PREFIX = 'banana-studio-campaign-library:';
const getLocalDrafts = (storageKey: string): CampaignDraft[] => {
  try {
    const value = JSON.parse(localStorage.getItem(`${LOCAL_PREFIX}${storageKey}`) || '[]');
    return Array.isArray(value) ? value : [];
  } catch { return []; }
};
const setLocalDrafts = (storageKey: string, drafts: CampaignDraft[]) => {
  localStorage.setItem(`${LOCAL_PREFIX}${storageKey}`, JSON.stringify(drafts));
};

const cloudRequest = async (init?: RequestInit) => {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Yeniden giriş yapıp taslak işlemini tekrar deneyin.');
  const response = await fetch('/api/campaign-drafts', {
    ...init,
    headers: { Authorization: `Bearer ${session.access_token}`, ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Kampanya taslakları kaydedilemedi.');
  return payload;
};

export const listCampaignDrafts = async (storageKey: string): Promise<CampaignDraft[]> => {
  if (isLocalWorkspace()) return getLocalDrafts(storageKey).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (await cloudRequest()).drafts as CampaignDraft[];
};

export const saveCampaignDraft = async (storageKey: string, draft: Omit<CampaignDraft, 'updatedAt'>): Promise<CampaignDraft> => {
  const next: CampaignDraft = { ...draft, updatedAt: new Date().toISOString() };
  if (isLocalWorkspace()) {
    const drafts = getLocalDrafts(storageKey);
    const index = drafts.findIndex(item => item.id === next.id);
    if (index >= 0) drafts[index] = next; else drafts.unshift(next);
    setLocalDrafts(storageKey, drafts);
    return next;
  }
  return (await cloudRequest({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) })).draft as CampaignDraft;
};

export const deleteCampaignDraft = async (storageKey: string, id: string): Promise<void> => {
  if (isLocalWorkspace()) {
    setLocalDrafts(storageKey, getLocalDrafts(storageKey).filter(draft => draft.id !== id));
    return;
  }
  await cloudRequest({ method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
};
