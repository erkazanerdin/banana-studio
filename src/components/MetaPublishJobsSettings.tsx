import { useLocale } from '../i18n/LocaleProvider';
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, LoaderCircle, X } from 'lucide-react';
import { cancelMetaPublishJob, listMetaPublishJobs, type MetaPublishJob, type MetaPublishJobsCursor } from '../services/metaAccounts';

const mergeJobs = (current: MetaPublishJob[], incoming: MetaPublishJob[]) => {
  const byId = new Map(current.map(job => [job.id, job]));
  for (const job of incoming) byId.set(job.id, job);
  return [...byId.values()].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at) || a.id.localeCompare(b.id));
};

export function MetaPublishJobsSettings() {
  const { t: __bsT } = useLocale();
  const [jobs, setJobs] = useState<MetaPublishJob[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<MetaPublishJobsCursor | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const page = await listMetaPublishJobs();
      setJobs(current => mergeJobs(current, page.jobs));
      setNextCursor(current => current || page.nextCursor);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
      throw reason;
    }
  }, []);
  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true); setError('');
    try {
      const page = await listMetaPublishJobs(nextCursor);
      setJobs(current => mergeJobs(current, page.jobs));
      setNextCursor(page.nextCursor);
    } catch (reason) { setError((reason as Error).message); }
    finally { setLoadingMore(false); }
  };
  useEffect(() => {
    void refresh().catch(reason => setError((reason as Error).message));
    const listener = () => { void refresh().catch(reason => setError((reason as Error).message)); };
    window.addEventListener('banana-meta-publish-jobs-changed', listener);
    const timer = window.setInterval(() => { void refresh().catch(reason => setError((reason as Error).message)); }, 30_000);
    return () => { window.removeEventListener('banana-meta-publish-jobs-changed', listener); window.clearInterval(timer); };
  }, [refresh]);
  const cancel = async (id: string) => {
    setBusy(id); setError('');
    try { await cancelMetaPublishJob(id); await refresh(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(null); }
  };
  return <section className="space-y-3 border-t border-white/10 pt-5" aria-labelledby="meta-jobs-title">
    <div className="flex items-center gap-2"><CalendarClock size={16} className="text-fuchsia-300" /><h3 id="meta-jobs-title" className="font-semibold">{__bsT("Scheduled Instagram posts")}</h3></div>
    {jobs.length === 0 && <p className="text-xs text-gray-500">{__bsT("No scheduled posts yet.")}</p>}
    <div className="max-h-72 space-y-2 overflow-y-auto">{jobs.map(job => <div key={job.id} className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/10 p-3"><div className="min-w-0"><div className="text-xs font-medium text-gray-200">@{job.username} · {job.media_type} · <span className="capitalize">{job.status}</span> · <span className="text-violet-300">{job.source === 'automatic' ? __bsT("Auto") : __bsT("Scheduled")}</span></div><div className="mt-1 text-[11px] text-gray-500">{new Date(job.scheduled_at).toLocaleString()}</div>{job.error && <p className={`mt-1 text-[11px] ${job.status === 'scheduled' ? 'text-amber-200' : 'text-red-300'}`}>{job.error}</p>}</div>{job.status === 'scheduled' && <button type="button" disabled={busy !== null} onClick={() => void cancel(job.id)} aria-label={__bsT("Cancel scheduled post")} className="rounded-lg border border-white/10 p-1.5 text-gray-400 disabled:opacity-40">{busy === job.id ? <LoaderCircle size={14} className="animate-spin" /> : <X size={14} />}</button>}</div>)}</div>
    {nextCursor && <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300 disabled:opacity-50">{loadingMore && <LoaderCircle size={13} className="animate-spin" />}{__bsT("Load more scheduled posts")}</button>}
    {error && <p role="status" className="text-xs text-red-300">{error}</p>}
  </section>;
}
