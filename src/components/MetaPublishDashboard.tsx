import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, AlertTriangle, BarChart3, CalendarClock, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, ExternalLink, Film, Image as ImageIcon, List, LoaderCircle, Music2, RefreshCw, Search, Send, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import { cancelMetaFacebookPublishJob, cancelMetaPublishJob, listMetaFacebookPublishJobs, listMetaPublishJobs, type MetaFacebookPublishJob, type MetaPublishJob, type MetaPublishJobsCursor } from '../services/metaAccounts';
import type { GeneratedMedia } from '../types';
import { InstagramAnalyticsPanel } from './InstagramAnalyticsPanel';

type JobFilter = 'all' | MetaPublishJob['status'];

function PublishMediaPreview({ job, images }: { job: MetaPublishJob; images: GeneratedMedia[] }) {
  const media = job.generation_id ? images.find(item => item.id === job.generation_id) : undefined;
  return <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0b1018] sm:h-32 sm:w-32">
    {job.media_url && job.media_kind === 'video' ? <video src={job.media_url} controls preload="metadata" className="h-full w-full object-cover" /> : job.media_url ? <img src={job.media_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : media?.url && media.mediaType === 'image' ? <img src={media.thumbnailUrl || media.url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-violet-300">{job.media_type === 'REEL' || job.media_kind === 'video' || media?.mediaType === 'video' ? <Film size={25} /> : <ImageIcon size={25} />}</div>}
  </div>;
}

export function MetaPublishDashboard({ onClose, onOpenMedia, images, isAdmin = false }: { onClose: () => void; onOpenMedia?: (id: string) => void; images: GeneratedMedia[]; isAdmin?: boolean }) {
  const { t, language } = useLocale();
  const [jobs, setJobs] = useState<MetaPublishJob[]>([]);
  const [facebookJobs, setFacebookJobs] = useState<MetaFacebookPublishJob[]>([]);
  const [channel, setChannel] = useState<'instagram' | 'facebook'>('instagram');
  const [facebookLoading, setFacebookLoading] = useState(false);
  const [expandedDetailsIds, setExpandedDetailsIds] = useState<Set<string>>(() => new Set());
  const [cursor, setCursor] = useState<MetaPublishJobsCursor | null>(null);
  const [filter, setFilter] = useState<JobFilter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [visibleCount, setVisibleCount] = useState(20);
  const [view, setView] = useState<'list' | 'calendar' | 'analytics'>('list');
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDay, setSelectedDay] = useState(() => localDateKey(new Date()));
  const [expandedCaptionIds, setExpandedCaptionIds] = useState<Set<string>>(() => new Set());
  const busyIdRef = useRef<string | null>(null);
  busyIdRef.current = busyId;

  const refresh = useCallback(async () => {
    try {
      const page = await listMetaPublishJobs();
      setJobs(current => current.length ? [...new Map([...current, ...page.jobs].map(job => [job.id, job])).values()] : page.jobs);
      setCursor(current => current || page.nextCursor);
      setError('');
    } catch (cause) { setError((cause as Error).message || t('Publishing schedule could not be loaded.')); }
    finally { setLoading(false); }
  }, [t]);

  const refreshFacebook = useCallback(async () => {
    if (!isAdmin) return;
    setFacebookLoading(true);
    try { setFacebookJobs(await listMetaFacebookPublishJobs()); }
    catch (cause) { setError((cause as Error).message || t('Facebook Page publishing history could not be loaded.')); }
    finally { setFacebookLoading(false); }
  }, [isAdmin, t]);

  useEffect(() => {
    void refresh();
    void refreshFacebook();
    const listener = () => { void refresh(); };
    const facebookListener = () => { void refreshFacebook(); };
    window.addEventListener('banana-meta-publish-jobs-changed', listener);
    window.addEventListener('banana-facebook-page-publish-jobs-changed', facebookListener);
    const refreshTimer = window.setInterval(() => { void refresh(); }, 30_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 15_000);
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busyIdRef.current) onClose(); };
    window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('banana-meta-publish-jobs-changed', listener); window.removeEventListener('banana-facebook-page-publish-jobs-changed', facebookListener); window.removeEventListener('keydown', keydown); window.clearInterval(refreshTimer); window.clearInterval(clockTimer); };
  }, [refresh, refreshFacebook, onClose]);

  const counts = useMemo(() => ({
    all: jobs.length,
    scheduled: jobs.filter(job => job.status === 'scheduled').length,
    processing: jobs.filter(job => job.status === 'processing').length,
    completed: jobs.filter(job => job.status === 'completed').length,
    failed: jobs.filter(job => job.status === 'failed').length,
    cancelled: jobs.filter(job => job.status === 'cancelled').length,
  }), [jobs]);
  const successRate = counts.completed + counts.failed ? Math.round(counts.completed / (counts.completed + counts.failed) * 100) : null;
  const filteredJobs = useMemo(() => jobs.filter(job => {
    if (filter !== 'all' && job.status !== filter) return false;
    return `${job.username} ${job.caption} ${job.media_type} ${job.source} ${job.post_id || ''}`.toLocaleLowerCase(language === 'tr' ? 'tr-TR' : 'en-US').includes(query.trim().toLocaleLowerCase(language === 'tr' ? 'tr-TR' : 'en-US'));
  }).sort((a, b) => {
    const aActive = a.status === 'scheduled' || a.status === 'processing';
    const bActive = b.status === 'scheduled' || b.status === 'processing';
    if (aActive !== bActive) return aActive ? -1 : 1;
    if (aActive) return a.scheduled_at.localeCompare(b.scheduled_at);
    return b.scheduled_at.localeCompare(a.scheduled_at);
  }), [jobs, filter, query, language]);
  const filteredFacebookJobs = useMemo(() => facebookJobs.filter(job => {
    if (filter !== 'all' && job.status !== filter) return false;
    const snapshot = job.publication_snapshot || {};
    return `${job.page_name} ${job.caption} ${job.post_id || ''} ${snapshot.caption_instruction || ''} ${snapshot.media_prompt || ''}`.toLocaleLowerCase(language === 'tr' ? 'tr-TR' : 'en-US').includes(query.trim().toLocaleLowerCase(language === 'tr' ? 'tr-TR' : 'en-US'));
  }), [facebookJobs, filter, query, language]);
  const calendarCells = useMemo(() => {
    const first = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    const offset = (first.getDay() - (language === 'tr' ? 1 : 0) + 7) % 7;
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
    const count = Math.ceil((offset + new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate()) / 7) * 7;
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      const key = localDateKey(date);
      return { date, key, jobs: filteredJobs.filter(job => localDateKey(new Date(job.scheduled_at)) === key) };
    });
  }, [calendarMonth, filteredJobs, language]);
  const selectedDayJobs = useMemo(() => filteredJobs.filter(job => localDateKey(new Date(job.scheduled_at)) === selectedDay), [filteredJobs, selectedDay]);
  const weekdayLabels = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const day = new Date(2024, 0, (language === 'tr' ? 1 : 7) + index);
    return new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-US', { weekday: 'short' }).format(day);
  }), [language]);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true); setError('');
    try {
      const page = await listMetaPublishJobs(cursor);
      setJobs(current => [...new Map([...current, ...page.jobs].map(job => [job.id, job])).values()]);
      setCursor(page.nextCursor);
    } catch (cause) { setError((cause as Error).message || t('Publishing schedule could not be loaded.')); }
    finally { setLoadingMore(false); }
  };

  const cancel = async (job: MetaPublishJob) => {
    if (!window.confirm(t('Cancel this scheduled Instagram post?'))) return;
    setBusyId(job.id); setError('');
    try { await cancelMetaPublishJob(job.id); await refresh(); }
    catch (cause) { setError((cause as Error).message || t('Scheduled post could not be cancelled.')); }
    finally { setBusyId(null); }
  };

  const statusLabel = (job: MetaPublishJob) => {
    if (job.status === 'scheduled' && Date.parse(job.scheduled_at) <= now) return t('Past due · waiting in queue');
    return t(({ scheduled: 'Scheduled', processing: 'Publishing now', completed: 'Published', failed: 'Failed', cancelled: 'Cancelled' } as const)[job.status]);
  };
  const formatDate = (value: string) => new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  const formatDay = (key: string) => new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-US', { dateStyle: 'full' }).format(new Date(`${key}T12:00:00`));
  const moveMonth = (delta: number) => setCalendarMonth(current => {
    const next = new Date(current.getFullYear(), current.getMonth() + delta, 1);
    const selected = new Date(`${selectedDay}T12:00:00`);
    if (selected.getFullYear() !== next.getFullYear() || selected.getMonth() !== next.getMonth()) setSelectedDay(localDateKey(next));
    return next;
  });
  const relativeTime = (job: MetaPublishJob) => {
    const diff = Date.parse(job.scheduled_at) - now;
    if (job.status === 'completed') return t('Planned for {time}').replace('{time}', formatDate(job.scheduled_at));
    if (job.status === 'scheduled' && diff <= 0) return t('Waiting {time}').replace('{time}', formatDate(job.scheduled_at));
    if (job.status !== 'scheduled' && job.status !== 'processing') return formatDate(job.scheduled_at);
    const minutes = Math.max(1, Math.ceil(Math.abs(diff) / 60_000));
    if (minutes < 60) return diff >= 0 ? t('In {count} min').replace('{count}', String(minutes)) : t('{count} min late').replace('{count}', String(minutes));
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return diff >= 0 ? t('In {count} hr').replace('{count}', String(hours)) : t('{count} hr late').replace('{count}', String(hours));
    return formatDate(job.scheduled_at);
  };

  const tabs: Array<{ id: JobFilter; label: string; count: number }> = [
    { id: 'all', label: t('All'), count: counts.all }, { id: 'scheduled', label: t('Scheduled'), count: counts.scheduled },
    { id: 'processing', label: t('Publishing now'), count: counts.processing }, { id: 'completed', label: t('Published'), count: counts.completed },
    { id: 'failed', label: t('Failed'), count: counts.failed }, { id: 'cancelled', label: t('Cancelled'), count: counts.cancelled },
  ];

  return createPortal(<div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busyId) onClose(); }} className="fixed inset-0 z-[300] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6">
    <section role="dialog" aria-modal="true" aria-labelledby="publish-dashboard-title" className="mobile-fullscreen-dialog flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101720] text-white shadow-2xl">
      <header className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6"><div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-fuchsia-500/10 text-fuchsia-300"><Send size={18} /></span><div className="min-w-0"><h2 id="publish-dashboard-title" className="truncate text-base font-semibold">{t('Publishing manager')}</h2><p className="mt-1 text-[11px] text-gray-400">{t('Manage scheduled posts, delivery status and published content.')}</p></div></div><div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => { setLoading(true); void Promise.all([refresh(), refreshFacebook()]); }} disabled={loading || facebookLoading} aria-label={t('Refresh')} title={t('Refresh')} className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/5 disabled:opacity-50">{loading || facebookLoading ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={16} />}</button><button type="button" onClick={onClose} aria-label={t('Close')} className="rounded-lg p-2 text-gray-400 hover:bg-white/5"><X size={18} /></button></div></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap gap-2 border-b border-white/[0.08] pb-3">
          <button type="button" onClick={() => setChannel('instagram')} aria-pressed={channel === 'instagram'} className={`rounded-lg border px-3 py-2 text-xs ${channel === 'instagram' ? 'border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-100' : 'border-white/[0.08] text-gray-400 hover:bg-white/[0.04]'}`}>Instagram</button>
          {isAdmin && <button type="button" onClick={() => setChannel('facebook')} aria-pressed={channel === 'facebook'} className={`rounded-lg border px-3 py-2 text-xs ${channel === 'facebook' ? 'border-blue-400/40 bg-blue-500/15 text-blue-100' : 'border-white/[0.08] text-gray-400 hover:bg-white/[0.04]'}`}>{t('Facebook Page')}</button>}
        </div>
        {channel === 'facebook' ? <>
          <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="text-sm font-semibold">{t('Facebook Page publishing history')}</h3><p className="mt-1 text-[11px] text-gray-400">{t('Review the exact post text, prompts, media and publishing options saved with each Facebook post.')}</p></div><span className="text-[10px] text-gray-500">{t('Showing {shown} of {total} loaded records').replace('{shown}', String(filteredFacebookJobs.length)).replace('{total}', String(facebookJobs.length))}</span></div>
          <div className="mt-4 flex flex-wrap gap-2">{tabs.map(tab => <button key={tab.id} type="button" onClick={() => setFilter(tab.id)} aria-pressed={filter === tab.id} className={`rounded-lg border px-3 py-2 text-xs ${filter === tab.id ? 'border-blue-400/40 bg-blue-500/15 text-blue-100' : 'border-white/[0.08] text-gray-400 hover:bg-white/[0.04]'}`}>{tab.label}<span className="ml-1.5 text-[10px] opacity-70">{tab.id === 'all' ? facebookJobs.length : facebookJobs.filter(job => job.status === tab.id).length}</span></button>)}</div>
          <label className="relative mt-4 block"><span className="sr-only">{t('Search posts')}</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('Search by account, caption, format or post ID')} className="w-full rounded-xl border border-white/10 bg-[#0b1018] py-2.5 pl-10 pr-3 text-sm outline-none placeholder:text-gray-500 focus:border-blue-400/50" /></label>
          {error && <p role="alert" className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">{error}</p>}
          {facebookLoading && !facebookJobs.length ? <div role="status" className="grid min-h-48 place-items-center text-sm text-gray-400"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" />{t('Loading publishing history…')}</span></div> : !filteredFacebookJobs.length ? <div className="mt-4 grid min-h-36 place-items-center rounded-xl border border-dashed border-white/10 px-4 text-center text-sm text-gray-500">{t(facebookJobs.length ? 'No posts match these filters.' : 'No Facebook Page posts or schedules yet.')}</div> : <div className="mt-4 space-y-3">{filteredFacebookJobs.map(job => {
            const snapshot = job.publication_snapshot || {};
            const expanded = expandedDetailsIds.has(`fb-${job.id}`);
            const statusName = ({ scheduled: 'Scheduled', processing: 'Publishing now', completed: 'Published', failed: 'Failed', cancelled: 'Cancelled' } as const)[job.status];
            const sources = Array.isArray(snapshot.sources) ? snapshot.sources as Array<{ title?: string; url?: string; domain?: string }> : [];
            return <article key={job.id} className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3 sm:flex-row sm:items-start sm:p-4">
              <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0b1018]">{job.media_url ? <img src={job.media_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-blue-300"><Send size={24} /></div>}</div>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{job.page_name}</span><span className={`rounded-full border px-2 py-0.5 text-[10px] ${job.status === 'completed' ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200' : job.status === 'failed' ? 'border-rose-400/20 bg-rose-400/10 text-rose-200' : 'border-white/10 bg-white/[0.04] text-gray-300'}`}>{t(statusName)}</span></div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-400"><span>{t('Publish time')}: {formatDate(job.scheduled_at)}</span><span>{job.completed_at ? `${t('Published at')}: ${formatDate(job.completed_at)}` : `${t('Added')}: ${formatDate(job.created_at)}`}</span></div>
                {job.caption && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-300">{job.caption}</p>}
                {job.error && <p className="mt-2 rounded-lg bg-rose-400/5 px-2.5 py-2 text-[11px] text-rose-200">{job.error}</p>}
                {job.post_id && <p className="mt-2 break-all text-[10px] text-gray-500">{t('Facebook post ID')}: {job.post_id}</p>}
                <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => setExpandedDetailsIds(current => { const next = new Set(current); expanded ? next.delete(`fb-${job.id}`) : next.add(`fb-${job.id}`); return next; })} aria-expanded={expanded} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/5"><ChevronDown size={13} className={expanded ? 'rotate-180' : ''} />{t(expanded ? 'Hide publication details' : 'View publication details')}</button>{job.status === 'scheduled' && <button type="button" disabled={busyId !== null} onClick={async () => { if (!window.confirm(t('Cancel this scheduled Facebook post?'))) return; setBusyId(job.id); try { await cancelMetaFacebookPublishJob(job.id); await refreshFacebook(); } catch (cause) { setError((cause as Error).message); } finally { setBusyId(null); } }} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/20 px-2.5 py-1.5 text-[11px] text-rose-200 disabled:opacity-50">{t('Cancel schedule')}</button>}{job.status === 'completed' && job.post_id && <a href={`https://www.facebook.com/${encodeURIComponent(job.post_id)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/5"><ExternalLink size={13} />{t('Open published post')}</a>}</div>
                {expanded && <div className="mt-3 grid gap-3 rounded-xl border border-white/[0.08] bg-black/20 p-3 sm:grid-cols-2"><SnapshotField label={t('Caption instructions')} value={snapshot.caption_instruction} /><SnapshotField label={t('Image generation prompt')} value={snapshot.media_prompt} /><SnapshotField label={t('Original image prompt')} value={snapshot.original_media_prompt} /><SnapshotField label={t('Publishing options')} value={`${t(snapshot.publish_now === true ? 'Publish as soon as possible' : 'Schedule')} · ${formatDate(job.scheduled_at)} · ${t(snapshot.research_sources === true ? 'Web research enabled' : 'Web research disabled')}`} />{sources.length > 0 && <div className="sm:col-span-2"><p className="text-[10px] font-semibold text-gray-400">{t('Research sources')}</p><ul className="mt-1 space-y-1">{sources.map((source, index) => <li key={`${source.url}-${index}`} className="truncate text-[10px]">{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">{source.title || source.url}</a> : source.title}</li>)}</ul></div>}</div>}
              </div>
            </article>;
          })}</div>}
        </> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <SummaryCard icon={<CalendarClock size={17} />} label={t('Scheduled')} value={counts.scheduled} tone="violet" />
          <SummaryCard icon={<Activity size={17} />} label={t('Publishing now')} value={counts.processing} tone="sky" />
          <SummaryCard icon={<CheckCircle2 size={17} />} label={t('Published')} value={counts.completed} tone="emerald" />
          <SummaryCard icon={<AlertTriangle size={17} />} label={t('Failed')} value={counts.failed} tone="rose" />
          <SummaryCard icon={<BarChart3 size={17} />} label={t('Delivery success rate')} value={successRate === null ? '—' : `${successRate}%`} tone="amber" />
        </div>
        {view === 'analytics' ? <><div className="mt-5 flex items-center justify-between border-b border-white/[0.08] pb-3"><h3 className="text-sm font-semibold">{t('Instagram analytics')}</h3><button type="button" onClick={() => setView('list')} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300 hover:bg-white/5"><List size={14} />{t('Back to publishing history')}</button></div><InstagramAnalyticsPanel /></> : <>
        <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-white/[0.08] pb-3">{tabs.map(tab => <button key={tab.id} type="button" onClick={() => { setFilter(tab.id); setVisibleCount(20); }} aria-pressed={filter === tab.id} className={`rounded-lg border px-3 py-2 text-xs transition ${filter === tab.id ? 'border-violet-400/40 bg-violet-500/15 text-violet-100' : 'border-white/[0.08] text-gray-400 hover:bg-white/[0.04]'}`}>{tab.label}<span className="ml-1.5 text-[10px] opacity-70">{tab.count}</span></button>)}<div className="ml-auto flex rounded-lg border border-white/10 p-1"><button type="button" onClick={() => setView('list')} aria-pressed={view === 'list'} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${view === 'list' ? 'bg-violet-500/20 text-violet-100' : 'text-gray-400 hover:bg-white/5'}`}><List size={14} />{t('List')}</button><button type="button" onClick={() => setView('calendar')} aria-pressed={view === 'calendar'} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs ${view === 'calendar' ? 'bg-violet-500/20 text-violet-100' : 'text-gray-400 hover:bg-white/5'}`}><CalendarClock size={14} />{t('Calendar')}</button><button type="button" onClick={() => setView('analytics')} aria-pressed={false} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-gray-400 hover:bg-white/5"><BarChart3 size={14} />{t('Analytics')}</button></div></div>
        <label className="relative mt-4 block"><span className="sr-only">{t('Search posts')}</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" /><input value={query} onChange={event => { setQuery(event.target.value); setVisibleCount(20); }} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} placeholder={t('Search by account, caption, format or post ID')} className="w-full rounded-xl border border-white/10 bg-[#0b1018] py-2.5 pl-10 pr-3 text-sm outline-none placeholder:text-gray-500 focus:border-violet-400/50" /></label>
        <div className="mb-3 mt-3 flex items-center justify-between gap-2 text-[10px] text-gray-500"><span>{t('Showing {shown} of {total} loaded records').replace('{shown}', String(Math.min(visibleCount, filteredJobs.length))).replace('{total}', String(filteredJobs.length))}</span><span className="inline-flex items-center gap-1"><Clock3 size={12} />{t('Live status refreshes every 30 seconds')}</span></div>
        {error && <p role="alert" className="mb-3 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">{error}</p>}
        {view === 'calendar' && <section aria-label={t('Publishing calendar')} className="mb-4 rounded-2xl border border-white/[0.08] bg-black/10 p-3 sm:p-4"><div className="mb-3 flex items-center justify-between"><button type="button" onClick={() => moveMonth(-1)} aria-label={t('Previous month')} className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/5"><ChevronLeft size={16} /></button><h3 className="text-sm font-semibold capitalize">{new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-US', { month: 'long', year: 'numeric' }).format(calendarMonth)}</h3><button type="button" onClick={() => moveMonth(1)} aria-label={t('Next month')} className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/5"><ChevronRight size={16} /></button></div><div className="grid grid-cols-7 gap-1.5">{weekdayLabels.map((label, index) => <div key={`${label}-${index}`} className="px-1 py-1 text-center text-[10px] font-medium text-gray-500">{label}</div>)}{calendarCells.map(cell => { const inMonth = cell.date.getMonth() === calendarMonth.getMonth(); const hasFailure = cell.jobs.some(job => job.status === 'failed'); const hasScheduled = cell.jobs.some(job => job.status === 'scheduled' || job.status === 'processing'); const hasPublished = cell.jobs.some(job => job.status === 'completed'); return <button key={cell.key} type="button" onClick={() => setSelectedDay(cell.key)} aria-pressed={selectedDay === cell.key} className={`min-h-[68px] rounded-xl border p-1.5 text-left transition sm:min-h-[82px] sm:p-2 ${selectedDay === cell.key ? 'border-violet-400/60 bg-violet-500/15' : 'border-white/[0.06] hover:border-white/20 hover:bg-white/[0.03]'} ${inMonth ? 'text-gray-200' : 'text-gray-600'}`}><span className="flex items-center justify-between text-[11px]"><span>{cell.date.getDate()}</span>{cell.jobs.length > 0 && <span className="rounded-full bg-white/10 px-1.5 text-[9px]">{cell.jobs.length}</span>}</span><span className="mt-2 flex gap-1">{hasScheduled && <i className="h-1.5 w-1.5 rounded-full bg-violet-300" />}{hasPublished && <i className="h-1.5 w-1.5 rounded-full bg-emerald-300" />}{hasFailure && <i className="h-1.5 w-1.5 rounded-full bg-rose-300" />}</span></button>; })}</div><div className="mt-3 flex flex-wrap gap-4 text-[10px] text-gray-500"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-violet-300" />{t('Scheduled')}</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-emerald-300" />{t('Published')}</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-rose-300" />{t('Failed')}</span></div><h4 className="mb-2 mt-4 text-xs font-semibold capitalize text-gray-200">{formatDay(selectedDay)} · {t('{count} posts').replace('{count}', String(selectedDayJobs.length))}</h4></section>}
        {loading && !jobs.length ? <div role="status" className="grid min-h-52 place-items-center text-sm text-gray-400"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" />{t('Loading publishing history…')}</span></div> : !(view === 'calendar' ? selectedDayJobs : filteredJobs).length ? <div className="grid min-h-36 place-items-center rounded-xl border border-dashed border-white/10 px-4 text-center text-sm text-gray-500">{query || filter !== 'all' ? t('No posts match these filters.') : view === 'calendar' ? t('No posts on this day.') : t('No Instagram posts or schedules yet.')}</div> : <div className="space-y-3">{(view === 'calendar' ? selectedDayJobs : filteredJobs.slice(0, visibleCount)).map(job => {
          const overdue = job.status === 'scheduled' && Date.parse(job.scheduled_at) <= now;
          const statusTone = job.status === 'completed' ? 'emerald' : job.status === 'failed' || overdue ? 'rose' : job.status === 'processing' ? 'sky' : job.status === 'cancelled' ? 'gray' : 'violet';
          return <article key={job.id} className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3 sm:flex-row sm:items-start sm:gap-4 sm:p-4">
            <PublishMediaPreview job={job} images={images} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-gray-100">@{job.username}</span><span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-gray-400">{t(job.media_type === 'POST' ? 'Image post' : job.media_type === 'REEL' ? 'Reel' : 'Story')}</span><span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-gray-400">{job.source === 'automatic' ? t('Automatic') : t('Manual')}</span><span className={`rounded-full border px-2 py-0.5 text-[10px] ${statusTone === 'emerald' ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200' : statusTone === 'rose' ? 'border-rose-400/20 bg-rose-400/10 text-rose-200' : statusTone === 'sky' ? 'border-sky-400/20 bg-sky-400/10 text-sky-200' : statusTone === 'gray' ? 'border-white/10 bg-white/[0.04] text-gray-400' : 'border-violet-400/20 bg-violet-400/10 text-violet-200'}`}>{statusLabel(job)}</span></div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-400"><span>{t('Publish time')}: {formatDate(job.scheduled_at)}</span><span className={overdue ? 'font-medium text-rose-300' : 'text-violet-300'}>{relativeTime(job)}</span><span>{job.completed_at ? `${t('Published at')}: ${formatDate(job.completed_at)}` : `${t('Added')}: ${formatDate(job.created_at)}`}</span></div>
              {job.caption && <><p className={`mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-300 ${expandedCaptionIds.has(job.id) ? '' : 'line-clamp-3'}`}>{job.caption}</p>{job.caption.length > 180 && <button type="button" onClick={() => setExpandedCaptionIds(current => { const next = new Set(current); next.has(job.id) ? next.delete(job.id) : next.add(job.id); return next; })} className="mt-1 text-[10px] text-violet-300 underline">{t(expandedCaptionIds.has(job.id) ? 'Show less' : 'Show full caption')}</button>}</>}
              {job.audio_title && <p className="mt-2 flex items-center gap-1.5 text-[11px] text-violet-200"><Music2 size={12} />{job.audio_title}{job.audio_artist ? ` · ${job.audio_artist}` : ''}</p>}
              {expandedDetailsIds.has(`ig-${job.id}`) && <div className="mt-3 grid gap-3 rounded-xl border border-white/[0.08] bg-black/20 p-3 sm:grid-cols-2">{job.publication_snapshot?.campaign === true && <SnapshotField label={t('Campaign headline')} value={job.publication_snapshot?.headline} />}<SnapshotField label={t('Caption instructions')} value={job.publication_snapshot?.caption_instruction} /><SnapshotField label={t('Image generation prompt')} value={job.publication_snapshot?.media_prompt} /><SnapshotField label={job.publication_snapshot?.campaign === true ? t('Campaign visual prompt') : t('Original image prompt')} value={job.publication_snapshot?.campaign === true ? job.publication_snapshot?.campaign_visual_prompt : job.publication_snapshot?.original_media_prompt} /><SnapshotField label={t('Publishing options')} value={`${t(job.publication_snapshot?.publish_now === true ? 'Publish as soon as possible' : 'Schedule')} · ${formatDate(job.scheduled_at)} · ${t(job.publication_snapshot?.research_sources === true ? 'Web research enabled' : 'Web research disabled')}${job.audio_title ? ` · ${job.audio_title}${job.audio_artist ? ` — ${job.audio_artist}` : ''} · ${t('Music volume')} ${job.audio_volume ?? 100}% · ${t('Original video volume')} ${job.video_volume ?? 100}%` : ''}`} />{Array.isArray(job.publication_snapshot?.sources) && job.publication_snapshot.sources.length > 0 && <div className="sm:col-span-2"><p className="text-[10px] font-semibold text-gray-400">{t('Research sources')}</p><ul className="mt-1 space-y-1">{(job.publication_snapshot.sources as Array<{ title?: string; url?: string }>).map((source, index) => <li key={`${source.url}-${index}`} className="truncate text-[10px]">{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">{source.title || source.url}</a> : source.title}</li>)}</ul></div>}</div>}
              {job.error && <p className={`mt-2 rounded-lg px-2.5 py-2 text-[11px] leading-relaxed ${job.status === 'scheduled' ? 'bg-amber-400/5 text-amber-200' : 'bg-rose-400/5 text-rose-200'}`}>{job.error}</p>}
              {job.post_id && <p className="mt-2 break-all text-[10px] text-gray-500">{t('Instagram media ID')}: {job.post_id}</p>}
              <div className="mt-3 flex flex-wrap gap-2">{onOpenMedia && job.generation_id && <button type="button" onClick={() => onOpenMedia(job.generation_id!)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/5"><ImageIcon size={13} />{t('View source in gallery')}</button>}<button type="button" onClick={() => setExpandedDetailsIds(current => { const next = new Set(current); const id = `ig-${job.id}`; next.has(id) ? next.delete(id) : next.add(id); return next; })} aria-expanded={expandedDetailsIds.has(`ig-${job.id}`)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/5"><ChevronDown size={13} className={expandedDetailsIds.has(`ig-${job.id}`) ? 'rotate-180' : ''} />{t(expandedDetailsIds.has(`ig-${job.id}`) ? 'Hide publication details' : 'View publication details')}</button>{job.status === 'scheduled' && <button type="button" disabled={busyId !== null} onClick={() => void cancel(job)} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/20 px-2.5 py-1.5 text-[11px] text-rose-200 hover:bg-rose-400/10 disabled:opacity-50">{busyId === job.id ? <LoaderCircle size={13} className="animate-spin" /> : <X size={13} />}{t('Cancel schedule')}</button>}{job.status === 'completed' && <a href={job.published_permalink || `https://www.instagram.com/${job.username}/`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-gray-300 hover:bg-white/5"><ExternalLink size={13} />{t(job.published_permalink ? 'Open published post' : 'Open Instagram profile')}</a>}</div>
            </div>
          </article>;
        })}</div>}
        {view === 'list' && filteredJobs.length > visibleCount && <button type="button" onClick={() => setVisibleCount(value => value + 20)} className="mx-auto mt-4 block rounded-lg border border-white/10 px-4 py-2 text-xs text-gray-300 hover:bg-white/5">{t('Show more')}</button>}
        {(view === 'calendar' || filteredJobs.length <= visibleCount) && cursor && <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="mx-auto mt-4 flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-xs text-gray-300 disabled:opacity-50">{loadingMore && <LoaderCircle size={13} className="animate-spin" />}{t('Load older records')}</button>}
        <p className="mt-5 text-[10px] leading-relaxed text-gray-500">{t('Delivery status comes from Atomic Studio. Open Analytics for account insights; Meta may delay metric updates by up to 48 hours.')}</p>
        </>}
        </>}
      </div>
    </section>
  </div>, document.body);
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function SummaryCard({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string | number; tone: 'violet' | 'sky' | 'emerald' | 'rose' | 'amber' }) {
  const toneClass = { violet: 'text-violet-300 bg-violet-400/10', sky: 'text-sky-300 bg-sky-400/10', emerald: 'text-emerald-300 bg-emerald-400/10', rose: 'text-rose-300 bg-rose-400/10', amber: 'text-amber-300 bg-amber-400/10' }[tone];
  return <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3"><div className="flex items-center gap-2"><span className={`grid h-7 w-7 place-items-center rounded-lg ${toneClass}`}>{icon}</span><span className="text-[10px] leading-tight text-gray-400">{label}</span></div><div className="mt-2 text-xl font-semibold text-white">{value}</div></div>;
}

function SnapshotField({ label, value }: { label: string; value: unknown }) {
  const text = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
  return <div className="min-w-0"><p className="text-[10px] font-semibold text-gray-400">{label}</p><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-200">{text || '—'}</p></div>;
}
