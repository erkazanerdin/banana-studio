import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createServiceRoleClient } from '../../auth.js';
import { cleanupPreparedImage } from '../../metaMediaCleanup.js';
import { ensurePublishContainer, hasPublishCapacity, META_PUBLISH_QUOTA_WAIT_MESSAGE, MetaPublishError, publishReadyContainer, resolveMetaToken } from '../../metaPublisher.js';
import { FacebookPublishError, publishFacebookPageJob } from '../../metaFacebookPublisher.js';

export const config = { maxDuration: 60 };
const update = (db: any, id: string, status: 'scheduled'|'failed', error: string, retry?: number) => db.rpc('update_meta_publish_job', {
  p_id: id, p_status: status, p_error: error.slice(0, 500), p_retry_seconds: retry ?? null,
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control','no-store');
  const expected = process.env.CRON_SECRET ? Buffer.from(`Bearer ${process.env.CRON_SECRET}`) : null;
  const authorization = req.headers?.['x-banana-cron-secret'] || req.headers?.authorization || req.headers?.Authorization;
  const actual = Buffer.from(typeof authorization === 'string' ? authorization : '');
        if (!expected || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
          return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') return res.status(503).json({ error: 'Production scheduler only' });
  const db = createServiceRoleClient(); if (!db) return res.status(503).json({ error: 'Publishing storage unavailable' });
  const { data: refreshAccounts, error: refreshClaimError } = await db.rpc('claim_meta_instagram_token_refreshes', { p_limit: 20 });
  if (refreshClaimError) { console.error('Instagram token refresh RPC failed:', refreshClaimError.code || 'unknown', refreshClaimError.message.slice(0, 240)); return res.status(503).json({ error: 'Instagram token refresh queue unavailable' }); }
  if (!Array.isArray(refreshAccounts)) return res.status(503).json({ error: 'Instagram token refresh queue unavailable' });
  const refreshOutcomes = await Promise.allSettled(refreshAccounts.map(async (account: any) => {
    const leaseToken = randomUUID();
    const { data: locked, error: lockError } = await db.rpc('acquire_meta_publish_account_lease', {
      p_account_id: account.account_id, p_lease_token: leaseToken,
    });
    if (lockError) throw new MetaPublishError('Instagram account refresh lock is unavailable.', 503);
    if (locked !== true) return 'waiting';
    try {
      await resolveMetaToken(db, account);
      return 'refreshed';
    } finally {
      const { error: releaseError } = await db.rpc('release_meta_publish_account_lease', {
        p_account_id: account.account_id, p_lease_token: leaseToken,
      });
      if (releaseError) console.error('Instagram token refresh lock release failed; it will expire automatically.');
    }
  }));
  const { data: jobs, error } = await db.rpc('claim_meta_publish_jobs_with_audio', { p_limit: 12 });
  if (error) { console.error('Meta publishing RPC failed:', error.code || 'unknown', error.message.slice(0, 240)); return res.status(503).json({ error: 'Publishing queue unavailable' }); }
  if (!Array.isArray(jobs)) return res.status(503).json({ error: 'Publishing queue unavailable' });
  const outcomes = await Promise.allSettled(jobs.map(async (job: any) => {
    try {
      const leaseToken = randomUUID();
      const { data: locked, error: lockError } = await db.rpc('acquire_meta_publish_account_lease', {
        p_account_id: job.account_id, p_lease_token: leaseToken,
      });
      if (lockError) throw new MetaPublishError('Instagram account publishing lock is unavailable.', 503);
      if (locked !== true) {
        const deferred = await db.rpc('update_meta_publish_job', { p_id: job.id, p_status: 'scheduled', p_retry_seconds: 60, p_error: null });
        if (deferred.error) throw new MetaPublishError('Publishing job could not be deferred.', 503);
        return 'waiting';
      }
      try {
        const token = await resolveMetaToken(db, job);
        if (!job.container_id && !await hasPublishCapacity(job, token)) {
          const saved = await db.rpc('update_meta_publish_job', { p_id: job.id, p_status: 'scheduled', p_retry_seconds: 600, p_error: META_PUBLISH_QUOTA_WAIT_MESSAGE });
          if (saved.error) throw new MetaPublishError('Publishing limit wait could not be saved.', 503);
          return 'waiting';
        }
        const container = await ensurePublishContainer(db, job, token);
        // Keep media preparation and status polling in separate minute-based
        // invocations so video creation cannot consume the worker's full limit.
        if (!job.container_id) return 'waiting';
        const outcome = await publishReadyContainer(db, job, token, container);
        if (outcome === 'completed') await cleanupPreparedImage(db, job.id);
        return outcome;
      } finally {
        // If a function is terminated before release, the two-minute lease
        // expires automatically. Token matching avoids releasing a newer lock.
        try {
          const { error: releaseError } = await db.rpc('release_meta_publish_account_lease', { p_account_id: job.account_id, p_lease_token: leaseToken });
          if (releaseError) console.error('Instagram publishing lease release failed; it will expire automatically.');
        } catch {
          console.error('Instagram publishing lease release failed; it will expire automatically.');
        }
      }
    } catch (error) {
      const failure = error instanceof MetaPublishError ? error : new MetaPublishError('Publishing could not be completed.');
      const retry = failure.retryable && job.attempts < 8;
      const saved = await update(db, job.id, retry ? 'scheduled' : 'failed', failure.message, retry ? Math.min(600, job.attempts * 45) : undefined);
      if (saved.error) throw new Error('Publishing job state could not be saved.');
      if (!retry) await cleanupPreparedImage(db, job.id);
      if (retry) throw failure;
      return 'failed';
    }
  }));
  const { data: facebookJobs, error: facebookClaimError } = await db.rpc('claim_meta_facebook_page_publish_jobs', { p_limit: 8 });
  if (facebookClaimError || !Array.isArray(facebookJobs)) {
    console.error('Facebook Page publishing RPC failed:', facebookClaimError?.code || 'unknown', facebookClaimError?.message?.slice(0, 220) || 'Invalid result');
    return res.status(503).json({ error: 'Facebook Page publishing queue unavailable' });
  }
  const facebookOutcomes = await Promise.allSettled(facebookJobs.map(async (job: any) => {
    try {
      await publishFacebookPageJob(db, job);
      return 'completed';
    } catch (cause) {
      const failure = cause instanceof FacebookPublishError ? cause : new FacebookPublishError('Facebook Page publication could not be completed.');
      const retry = failure.retryable && job.attempts < 8;
      const { error: stateError } = await db.rpc('update_meta_facebook_page_publish_job', {
        p_id: job.id, p_status: retry ? 'scheduled' : 'failed', p_post_id: failure.publishedPostId || null,
        p_error: failure.message.slice(0, 500), p_retry_seconds: retry ? Math.min(600, job.attempts * 45) : null,
      });
      if (stateError) throw new Error('Facebook publishing job state could not be saved.');
      if (retry) throw failure;
      return 'failed';
    }
  }));
  const failed = outcomes.filter(result => result.status === 'rejected').length;
  const facebookFailed = facebookOutcomes.filter(result => result.status === 'rejected').length;
  const refreshFailures = refreshOutcomes.filter(result => result.status === 'rejected').length;
  return res.status(failed || facebookFailed || refreshFailures ? 503 : 200).json({ checked: jobs.length, published: outcomes.filter(result => result.status === 'fulfilled' && result.value === 'completed').length, deferred: outcomes.filter(result => result.status === 'fulfilled' && result.value === 'waiting').length, retried: failed, facebookChecked: facebookJobs.length, facebookPublished: facebookOutcomes.filter(result => result.status === 'fulfilled' && result.value === 'completed').length, facebookRetried: facebookFailed, refreshedTokens: refreshOutcomes.filter(result => result.status === 'fulfilled' && result.value === 'refreshed').length, tokenRefreshFailures: refreshFailures });
}
