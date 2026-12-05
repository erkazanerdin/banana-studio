import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash } from 'node:crypto';
import { createServiceRoleClient } from '../auth.js';
import { getCloudWorkspaceConfig } from '../workspaceConfig.js';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const extractStoragePathFromUrl = (value: unknown, supabaseUrl: string): string | null => {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.origin !== new URL(supabaseUrl).origin) return null;
    const match = url.pathname.match(/^\/storage\/v1\/(?:object|render\/image)\/(?:public|sign|authenticated)\/media\/(.+)$/);
    if (!match) return null;
    const path = decodeURIComponent(match[1]);
    return path.split('/').some(part => !part || part === '.' || part === '..') ? null : path;
  } catch { return null; }
};

const normalizePrompt = (value: unknown): string => typeof value === 'string'
  ? value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9\u0131\u0600-\u06ff]+/g, ' ').trim().replace(/\s+/g, ' ')
  : '';

const promptMatchScore = (visualPrompt: unknown, row: any): number => {
  const target = normalizePrompt(visualPrompt);
  if (target.length < 24) return 0;
  const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const sources = [row.prompt, metadata.originalPrompt, metadata.imageGenerationPrompt]
    .map(normalizePrompt).filter((value: string) => value.length >= 24);
  let best = 0;
  for (const source of sources) {
    if (target === source) return 1;
    if (target.includes(source) || source.includes(target)) {
      best = Math.max(best, Math.min(target.length, source.length) / Math.max(target.length, source.length));
      continue;
    }
    const left = new Set(target.split(' ').filter((word: string) => word.length > 2));
    const right = new Set(source.split(' ').filter((word: string) => word.length > 2));
    const shared = [...left].filter(word => right.has(word)).length;
    const smaller = Math.min(left.size, right.size);
    const dice = left.size + right.size ? (2 * shared) / (left.size + right.size) : 0;
    const containment = smaller ? shared / smaller : 0;
    best = Math.max(best, dice, containment * 0.8);
  }
  return best;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const { token, action, reviewerName, comment, day } = req.body || {};
  if (typeof token !== 'string' || !tokenPattern.test(token) || !['load', 'respond'].includes(action)) return res.status(404).json({ error: 'This campaign review link is unavailable or expired.' });
  let phase = 'service';
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Campaign review is temporarily unavailable.' });
  try {
    phase = 'link';
    const hash = createHash('sha256').update(token).digest('hex');
    const { data: link, error } = await db.from('campaign_review_links').select('id,user_id,snapshot,expires_at,review_status,reviewer_name,review_comment,review_day').eq('token_hash', hash).maybeSingle();
    if (error) throw error;
    if (!link || Date.parse(link.expires_at) <= Date.now()) return res.status(404).json({ error: 'This campaign review link is unavailable or expired.' });
    if (action === 'respond') {
      if (typeof reviewerName !== 'string' || !reviewerName.trim() || reviewerName.trim().length > 100
        || typeof comment !== 'string' || !comment.trim() || comment.trim().length > 2000
        || !['approved', 'changes_requested'].includes(req.body?.decision)
        || (day !== null && day !== undefined && (!Number.isInteger(day) || day < 1 || day > 14))) return res.status(400).json({ error: 'Add your name and a comment before sending feedback.' });
      const { error: insertError } = await db.from('campaign_review_comments').insert({ link_id: link.id, reviewer_name: reviewerName.trim(), comment: comment.trim(), day: day ?? null, decision: req.body.decision });
      if (insertError) throw insertError;
      const { error: updateError } = await db.from('campaign_review_links').update({
        review_status: req.body.decision, reviewer_name: reviewerName.trim(), review_comment: comment.trim(), review_day: day ?? null, updated_at: new Date().toISOString(),
      }).eq('id', link.id).eq('token_hash', hash);
      if (updateError) throw updateError;
      return res.status(200).json({ ok: true, reviewStatus: req.body.decision, reviewerName: reviewerName.trim(), reviewComment: comment.trim(), reviewDay: day ?? null });
    }
    const snapshot = link.snapshot as any;
    phase = 'media-list';
    const planDays = Array.isArray(snapshot?.plan?.days) ? snapshot.plan.days : [];
    const mediaIds: string[] = [...new Set<string>(planDays.map((item: any) => item?.previewMediaId).filter((id: unknown): id is string => typeof id === 'string' && id.length <= 128))].slice(0, 14);
    let mediaRows: any[] = [];
    const mediaColumns = 'id,type,status,url,storage_path,thumbnail_url,thumbnail_path,aspect_ratio,metadata,prompt,created_at';
    const legacyMediaColumns = 'id,type,status,url,thumbnail_url,aspect_ratio,metadata,prompt,created_at';
    const lookup = async (columns: string, ids: string[]): Promise<any> => await db.from('generations').select(columns).eq('user_id', link.user_id).in('id', ids);
    if (mediaIds.length) {
      let result = await lookup(mediaColumns, mediaIds);
      // Older workspaces may not have the optional storage path columns yet.
      // A missing column must not turn the whole review into a text-only page.
      if (result.error?.code === '42703') {
        result = await lookup(legacyMediaColumns, mediaIds);
      }
      if (result.error) console.warn('Campaign review gallery lookup failed; returning text without media.', result.error.code || 'unknown');
      else mediaRows = result.data || [];
    }
    const unlinkedDays = planDays.filter((item: any) => typeof item?.visualPrompt === 'string'
      && (!item?.previewMediaId || !mediaRows.some(row => row.id === item.previewMediaId)));
    if (unlinkedDays.length) {
      let recent: any = await db.from('generations').select(mediaColumns).eq('user_id', link.user_id).eq('status', 'completed').order('created_at', { ascending: false }).limit(250);
      if (recent.error?.code === '42703') {
        recent = await db.from('generations').select(legacyMediaColumns).eq('user_id', link.user_id).eq('status', 'completed').order('created_at', { ascending: false }).limit(250);
      }
      if (recent.error) console.warn('Campaign review could not search for unlinked gallery images.', recent.error.code || 'unknown');
      else {
        const candidates = (recent.data || []).filter((row: any) => row.type === 'image' && !mediaRows.some(existing => existing.id === row.id));
        const assignedIds = new Set<string>();
        for (const item of unlinkedDays) {
          const matches = candidates.map((row: any) => ({ row, score: promptMatchScore(item.visualPrompt, row) }))
            .filter((entry: any) => entry.score >= 0.5 && !assignedIds.has(entry.row.id))
            .sort((a: any, b: any) => b.score - a.score);
          const match = matches[0];
          if (!match || (match.score < 1 && matches[1] && match.score - matches[1].score < 0.06)) continue;
          item.previewMediaId = match.row.id;
          assignedIds.add(match.row.id);
          mediaRows.push(match.row);
        }
      }
    }
    const supabaseUrl = getCloudWorkspaceConfig().supabaseUrl;
    const inferredStoragePaths = (id: string, mediaType: 'image' | 'video') => {
      const extensions = mediaType === 'video' ? ['mp4', 'mov'] : ['png', 'webp', 'jpg', 'jpeg'];
      return extensions.flatMap(extension => [`${link.user_id}/${id}.${extension}`, `openai/${link.user_id}/${id}.${extension}`]);
    };
    const galleryItems = (mediaRows || []).flatMap((row: any) => {
      if (row.status !== 'completed') return [];
      const owner = link.user_id;
      const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
      const fullPath = row.storage_path || metadata.imageStoragePath || metadata.videoStoragePath || metadata.storagePath || extractStoragePathFromUrl(row.url, supabaseUrl) || `${owner}/${row.id}.${row.type === 'video' ? 'mp4' : 'png'}`;
      const thumbPath = row.thumbnail_path || extractStoragePathFromUrl(row.thumbnail_url, supabaseUrl);
      const valid = (path: unknown): path is string => typeof path === 'string' && (path.startsWith(`${owner}/`) || path.startsWith(`openai/${owner}/`)) && !path.includes('..');
      const mediaType = row.type === 'video' ? 'video' as const : 'image' as const;
      const paths = [...new Set([row.type !== 'video' && valid(thumbPath) ? thumbPath : null, valid(fullPath) ? fullPath : null, ...inferredStoragePaths(row.id, mediaType)].filter((path): path is string => !!path))];
      return paths.length ? [{ id: row.id, paths, mediaType: row.type === 'video' ? 'video' as const : 'image' as const, aspectRatio: row.aspect_ratio || undefined }] : [];
    });
    // Some gallery items are recoverable from Storage even when their
    // generations row is missing or was saved before path metadata existed.
    // The app's canonical upload path is derived from the generation id.
    const knownMedia = new Set(galleryItems.map(item => item.id));
    for (const item of planDays) {
      const id = item?.previewMediaId;
      if (typeof id !== 'string' || knownMedia.has(id)) continue;
      const mediaType = item.format === 'reel' ? 'video' as const : 'image' as const;
      galleryItems.push({ id, paths: inferredStoragePaths(id, mediaType), mediaType, aspectRatio: undefined });
      knownMedia.add(id);
    }
    // Signed media URLs must remain usable for the lifetime of the share link.
    // A 10 minute cap made images disappear from otherwise valid review links.
    const ttl = Math.floor((Date.parse(link.expires_at) - Date.now()) / 1000);
    let signedItems: Array<{ path: string; signedUrl?: string; error?: unknown }> = [];
    const storagePaths = [...new Set(galleryItems.flatMap(item => item.paths))];
    if (storagePaths.length) {
      phase = 'media-signing';
      try {
        const signed = await db.storage.from('media').createSignedUrls(storagePaths, ttl);
        if (signed.error) console.warn('Campaign review media signing failed; returning text without media.', signed.error.message);
        else signedItems = (signed.data || []) as typeof signedItems;
      } catch (error: any) {
        console.warn('Campaign review media signing failed; returning text without media.', error?.message || 'unknown error');
      }
    }
    const urls = new Map(signedItems.flatMap(item => item.signedUrl && !item.error ? [[item.path, item.signedUrl] as const] : []));
    const media = Object.fromEntries(galleryItems.flatMap(item => {
      const url = item.paths.map(path => urls.get(path)).find(Boolean);
      return url ? [[item.id, { url, mediaType: item.mediaType, aspectRatio: item.aspectRatio }]] : [];
    }));
    phase = 'comments';
    const { data: comments, error: commentsError } = await db.from('campaign_review_comments').select('id,reviewer_name,comment,day,decision,created_at').eq('link_id', link.id).order('created_at', { ascending: false }).limit(100);
    if (commentsError) console.warn('Campaign review comments could not be loaded.', commentsError.code || 'unknown');
    return res.status(200).json({ snapshot, expiresAt: link.expires_at, reviewStatus: link.review_status, reviewerName: link.reviewer_name, reviewComment: link.review_comment, reviewDay: link.review_day, comments: commentsError ? [] : comments || [], media });
  } catch (error: any) {
    console.error('Campaign review request failed.', { phase, code: error?.code || 'unknown', message: String(error?.message || 'unknown error').slice(0, 240) });
    return res.status(503).json({ error: 'Campaign review is temporarily unavailable. Please try again.' });
  }
}
