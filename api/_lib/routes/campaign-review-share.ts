import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash, randomBytes } from 'node:crypto';
import { createServiceRoleClient, requireUser } from '../auth.js';

const validId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const user = await requireUser(req, res); if (!user) return;
  const { campaignId, action } = req.body || {};
  if (!validId(campaignId) || !['status', 'create', 'revoke'].includes(action)) return res.status(400).json({ error: 'Invalid campaign review request.' });
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Campaign review is unavailable.' });
  try {
    const { data: draft, error: draftError } = await db.from('campaign_drafts').select('id,title,status,brief,platform,audience,voice,day_count,plan').eq('id', campaignId).eq('user_id', user.id).maybeSingle();
    if (draftError) throw draftError;
    if (!draft) return res.status(404).json({ error: 'Save this campaign before creating a review link.' });
    if (action === 'revoke') {
      const { error } = await db.from('campaign_review_links').delete().eq('campaign_id', campaignId).eq('user_id', user.id);
      if (error) throw error;
      return res.status(200).json({ active: false });
    }
    if (action === 'create') {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 14 * 86400000).toISOString();
      const snapshot = { id: draft.id, title: draft.title, status: draft.status, brief: draft.brief, platform: draft.platform, audience: draft.audience, voice: draft.voice, dayCount: draft.day_count, plan: draft.plan };
      const { error } = await db.from('campaign_review_links').upsert({
        campaign_id: draft.id, user_id: user.id, share_token: token,
        token_hash: createHash('sha256').update(token).digest('hex'), snapshot,
        review_status: 'pending', reviewer_name: '', review_comment: '', review_day: null,
        expires_at: expiresAt, updated_at: new Date().toISOString(),
      }, { onConflict: 'campaign_id' });
      if (error) throw error;
      return res.status(200).json({ active: true, token, expiresAt, reviewStatus: 'pending', reviewerName: '', reviewComment: '', reviewDay: null });
    }
    const { data, error } = await db.from('campaign_review_links').select('id,share_token,token_hash,expires_at,review_status,reviewer_name,review_comment,review_day').eq('campaign_id', campaignId).eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    const active = !!data && Date.parse(data.expires_at) > Date.now() && createHash('sha256').update(data.share_token).digest('hex') === data.token_hash;
    if (!active) return res.status(200).json({ active: false });
    const { data: comments, error: commentsError } = await db.from('campaign_review_comments').select('id,reviewer_name,comment,day,decision,created_at').eq('link_id', data.id).order('created_at', { ascending: false }).limit(100);
    if (commentsError) throw commentsError;
    return res.status(200).json({ active: true, token: data.share_token, expiresAt: data.expires_at, reviewStatus: data.review_status, reviewerName: data.reviewer_name, reviewComment: data.review_comment, reviewDay: data.review_day, comments: comments || [] });
  } catch {
    return res.status(503).json({ error: 'Campaign review link could not be updated.' });
  }
}
