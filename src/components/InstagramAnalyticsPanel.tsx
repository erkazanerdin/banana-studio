import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import { getMetaInstagramInsights, listMetaAccounts, startMetaConnect, type MetaInstagramAccount, type MetaInstagramInsights } from '../services/metaAccounts';

const metricLabels: Record<string, string> = {
  reach: 'Reach', views: 'Views', total_interactions: 'Total interactions', accounts_engaged: 'Accounts engaged',
};

export function InstagramAnalyticsPanel() {
  const { t, language } = useLocale();
  const [accounts, setAccounts] = useState<MetaInstagramAccount[]>([]);
  const [accountId, setAccountId] = useState('');
  const [days, setDays] = useState(30);
  const [data, setData] = useState<MetaInstagramInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [permissionMissing, setPermissionMissing] = useState(false);
  const [reload, setReload] = useState(0);
  const selectedAccount = useMemo(() => accounts.find(account => account.id === accountId) || null, [accounts, accountId]);

  useEffect(() => {
    let active = true;
    void listMetaAccounts().then(rows => {
      if (!active) return;
      setAccounts(rows);
      setAccountId(current => current || rows[0]?.id || '');
      setLoading(false);
    }).catch(cause => { if (active) { setError((cause as Error).message || t('Instagram accounts could not be loaded.')); setLoading(false); } });
    return () => { active = false; };
  }, [t]);

  useEffect(() => {
    if (!accountId) { setData(null); setLoading(false); return; }
    let active = true;
    setLoading(true); setError(''); setPermissionMissing(false); setData(null);
    void getMetaInstagramInsights(accountId, days).then(result => { if (active) setData(result); }).catch(cause => {
      if (!active) return;
      const message = (cause as Error).message || t('Instagram analytics could not be loaded.');
      setError(message);
      setPermissionMissing(/Insights access|Insights permission|INSIGHTS_PERMISSION_REQUIRED|Reconnect this Instagram account/i.test(message));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accountId, days, reload, t]);

  const enableInsights = async () => {
    if (!selectedAccount) return;
    setBusy(true); setError('');
    try {
      // Request an Instagram Login insights token separately so legacy Facebook
      // Login credentials, music publishing, and the account's main token stay intact.
      window.location.assign(await startMetaConnect('instagram_login', true, selectedAccount.id, true));
    } catch (cause) { setError((cause as Error).message || t('Instagram Insights authorization could not be started.')); setBusy(false); }
  };

  const locale = language === 'tr' ? 'tr-TR' : 'en-US';
  const updatedAt = data ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.fetched_at)) : '';
  const metricValue = (value: number | null) => value === null ? '—' : new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);

  return <section className="mt-5 space-y-4" aria-label={t('Instagram analytics')}>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="insights-account">{t('Instagram account')}</label>
        <select id="insights-account" value={accountId} onChange={event => setAccountId(event.target.value)} className="min-w-44 rounded-lg border border-white/10 bg-[#0b1018] px-3 py-2 text-xs text-gray-200 outline-none focus:border-violet-400/50">
          {accounts.map(account => <option key={account.id} value={account.id}>@{account.username}</option>)}
        </select>
        <label className="sr-only" htmlFor="insights-period">{t('Reporting period')}</label>
        <select id="insights-period" value={days} onChange={event => setDays(Number(event.target.value))} className="rounded-lg border border-white/10 bg-[#0b1018] px-3 py-2 text-xs text-gray-200 outline-none focus:border-violet-400/50">
          <option value={7}>{t('Last 7 days')}</option><option value={30}>{t('Last 30 days')}</option><option value={90}>{t('Last 90 days')}</option>
        </select>
      </div>
      <div className="flex items-center gap-2"><span className="text-[10px] text-gray-500">{data ? `${t('Updated')}: ${updatedAt}` : t('Live data from Meta')}</span><button type="button" aria-label={t('Refresh analytics')} title={t('Refresh analytics')} onClick={() => setReload(value => value + 1)} disabled={loading} className="rounded-lg border border-white/10 p-2 text-gray-300 hover:bg-white/5 disabled:opacity-50"><RefreshCw size={14} /></button></div>
    </div>

    {error && <div role="alert" className="flex gap-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] p-3 text-xs leading-relaxed text-amber-100"><AlertTriangle size={15} className="mt-0.5 shrink-0" /><span>{t(error)}</span></div>}
    {permissionMissing && selectedAccount && <div className="rounded-xl border border-violet-400/20 bg-violet-400/[0.05] p-4"><p className="text-sm font-medium text-violet-100">{t('Enable Instagram analytics')}</p><p className="mt-1 text-xs leading-relaxed text-gray-400">{t('Reconnect and approve Instagram Insights access. Meta may require Advanced Access review before other users can use this permission.')}</p><button type="button" disabled={busy} onClick={() => void enableInsights()} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <ShieldCheck size={14} />}{t('Enable Insights access')}</button></div>}
    {loading && <div role="status" className="grid min-h-40 place-items-center text-sm text-gray-400"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" />{t('Loading Instagram analytics…')}</span></div>}
    {!loading && !accounts.length && <div className="grid min-h-40 place-items-center rounded-xl border border-dashed border-white/10 px-5 text-center text-sm text-gray-400">{t('Connect an Instagram professional account to view analytics.')}</div>}
    {!loading && data && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{data.metrics.map(metric => <article key={metric.name} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"><div className="flex items-center gap-2 text-xs text-gray-400"><span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-400/10 text-violet-200"><BarChart3 size={16} /></span>{t(metricLabels[metric.name] || metric.name)}</div><div className="mt-3 text-2xl font-semibold text-white">{metricValue(metric.value)}</div></article>)}</div>
      <div className="space-y-2"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-gray-100">{t('Recent published content')}</h3><span className="text-[10px] text-gray-500">{t('Showing up to 12 items')}</span></div>{data.posts.length === 0 ? <p className="rounded-xl border border-dashed border-white/10 p-4 text-xs text-gray-500">{t('No published posts in this period.')}</p> : data.posts.map(post => <article key={post.id} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><span className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-gray-400">{t(post.media_type === 'POST' ? 'Image post' : post.media_type === 'REEL' ? 'Reel' : 'Story')}</span><time className="ml-2 text-[10px] text-gray-500">{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(post.published_at))}</time>{post.caption && <p className="mt-2 line-clamp-2 break-words text-xs leading-relaxed text-gray-300">{post.caption}</p>}</div>{post.permalink && <a href={post.permalink} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-md border border-white/10 px-2 py-1 text-[10px] text-violet-200 hover:bg-white/5">{t('Open published post')}</a>}</div><div className="mt-3 flex flex-wrap gap-2">{(['reach', 'views', 'interactions'] as const).map(key => <span key={key} className="rounded-lg bg-black/20 px-2 py-1 text-[10px] text-gray-400">{t(key === 'reach' ? 'Reach' : key === 'views' ? 'Views' : 'Total interactions')}: <b className="text-gray-200">{post.metrics ? metricValue(post.metrics[key]) : '—'}</b></span>)}</div></article>)}</div>
      <p className="rounded-xl border border-white/[0.06] bg-white/[0.015] p-3 text-[10px] leading-relaxed text-gray-500">{t('Insights are supplied by Meta and can be delayed by up to 48 hours. An unavailable metric appears as a dash, not zero.')}</p>
    </>}
  </section>;
}
