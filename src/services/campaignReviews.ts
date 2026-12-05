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

const request = async (path: string, body: Record<string, unknown>, accessToken?: string) => {
  const response = await fetch(`/api/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify(body), cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Campaign review could not be loaded.');
  return payload;
};

export const manageCampaignReview = async (campaignId: string, action: 'status' | 'create' | 'revoke') => {
  // Public reviewers do not need a workspace/Supabase client. Load auth only
  // when the signed-in campaign owner manages a review link.
  const { getSession } = await import('./authService');
  const session = await getSession();
  if (!session?.access_token) throw new Error('Sign in again to manage this review link.');
  return request('campaign-review-share', { campaignId, action }, session.access_token) as Promise<CampaignReviewLink>;
};

export const loadCampaignReview = (token: string) => request('campaign-review', { token, action: 'load' });

export const respondToCampaignReview = (input: { token: string; reviewerName: string; comment: string; day: number | null; decision: 'approved' | 'changes_requested' }) =>
  request('campaign-review', { ...input, action: 'respond' });
