import { getSession } from './authService';

export interface CampaignReviewLink {
  active: boolean;
  token?: string;
  expiresAt?: string;
  reviewStatus?: 'pending' | 'approved' | 'changes_requested';
  reviewerName?: string;
  reviewComment?: string;
  reviewDay?: number | null;
  comments?: Array<{ id: string; reviewer_name: string; comment: string; day: number | null; decision: 'approved' | 'changes_requested'; created_at: string }>;
}

const request = async (path: string, body: Record<string, unknown>, authenticated: boolean) => {
  const session = authenticated ? await getSession() : null;
  if (authenticated && !session?.access_token) throw new Error('Sign in again to manage this review link.');
  const response = await fetch(`/api/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(body), cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Campaign review could not be loaded.');
  return payload;
};

export const manageCampaignReview = (campaignId: string, action: 'status' | 'create' | 'revoke') =>
  request('campaign-review-share', { campaignId, action }, true) as Promise<CampaignReviewLink>;

export const loadCampaignReview = (token: string) => request('campaign-review', { token, action: 'load' }, false);

export const respondToCampaignReview = (input: { token: string; reviewerName: string; comment: string; day: number | null; decision: 'approved' | 'changes_requested' }) =>
  request('campaign-review', { ...input, action: 'respond' }, false);
