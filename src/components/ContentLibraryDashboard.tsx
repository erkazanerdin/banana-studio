import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Clock3, Image as ImageIcon, Instagram, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import { deleteCampaignDraft, listCampaignDrafts, type CampaignDraft } from '../services/campaignDrafts';
import { deleteMetaInstagramDraft, listMetaInstagramDrafts, type MetaInstagramPostDraft } from '../services/metaAccounts';
import type { GeneratedMedia } from '../types';

type LibraryTab = 'instagram' | 'campaigns';

export function ContentLibraryDashboard({ onClose, storageKey, images, onOpenInstagramDraft, onOpenCampaign, onCreateCampaign, initialTab = 'instagram', campaignOnly = false }: {
  onClose: () => void;
  storageKey: string;
  images: GeneratedMedia[];
  onOpenInstagramDraft: (draft: MetaInstagramPostDraft) => void;
  onOpenCampaign: (id: string) => void;
  onCreateCampaign?: () => void;
  initialTab?: LibraryTab;
  campaignOnly?: boolean;
}) {
  const { t, language } = useLocale();
  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const [instagramDrafts, setInstagramDrafts] = useState<MetaInstagramPostDraft[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignDraft[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const locale = language === 'tr' ? 'tr-TR' : 'en-US';

  useEffect(() => {
    let active = true;
    setLoading(true);
    const loadRows = campaignOnly
      ? listCampaignDrafts(storageKey).then(campaignRows => [[], campaignRows] as [MetaInstagramPostDraft[], CampaignDraft[]])
      : Promise.all([listMetaInstagramDrafts(), listCampaignDrafts(storageKey)]);
    void loadRows.then(([draftRows, campaignRows]) => {
      if (!active) return;
      setInstagramDrafts(draftRows);
      setCampaigns(campaignRows);
      setError('');
    }).catch(cause => { if (active) setError((cause as Error).message || t('Saved content could not be loaded.')); })
      .finally(() => { if (active) setLoading(false); });
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busyId) onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => { active = false; window.removeEventListener('keydown', closeOnEscape); };
  }, [storageKey, t, onClose, campaignOnly]);

  const filteredInstagram = useMemo(() => instagramDrafts.filter(draft => `${draft.title} ${draft.payload.caption || ''} ${draft.payload.captionInstruction || ''}`.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))), [instagramDrafts, locale, query]);
  const filteredCampaigns = useMemo(() => campaigns.filter(draft => `${draft.title} ${draft.brief} ${draft.platform} ${draft.status}`.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))), [campaigns, locale, query]);
  const removeInstagramDraft = async (draft: MetaInstagramPostDraft) => {
    if (!window.confirm(t('Delete this Instagram draft?'))) return;
    setBusyId(draft.id);
    try { await deleteMetaInstagramDraft(draft.id); setInstagramDrafts(rows => rows.filter(row => row.id !== draft.id)); }
    catch (cause) { setError((cause as Error).message || t('Instagram draft could not be deleted.')); }
    finally { setBusyId(''); }
  };
  const removeCampaign = async (draft: CampaignDraft) => {
    if (!window.confirm(t('Delete this saved campaign?'))) return;
    setBusyId(draft.id);
    try { await deleteCampaignDraft(storageKey, draft.id); setCampaigns(rows => rows.filter(row => row.id !== draft.id)); }
    catch (cause) { setError((cause as Error).message || t('Campaign draft could not be deleted.')); }
    finally { setBusyId(''); }
  };
  const fieldClass = 'rounded-xl border border-white/[0.08] bg-white/[0.03]';

  return createPortal(<div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busyId) onClose(); }} className="fixed inset-0 z-[14000] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6">
    <section role="dialog" aria-modal="true" aria-labelledby="content-library-title" className="mobile-fullscreen-dialog flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101720] text-white shadow-2xl">
      <header className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
        <div><h2 id="content-library-title" className="text-base font-semibold">{campaignOnly ? t('Campaign management') : t('Content library')}</h2><p className="mt-1 text-xs text-gray-400">{campaignOnly ? t('Create, find and edit your saved campaigns.') : t('Manage Instagram drafts and saved campaigns from one place.')}</p></div>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="rounded-lg p-2 text-gray-400 hover:bg-white/5 hover:text-white"><X size={18} /></button>
      </header>
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] px-5 py-3">
        {!campaignOnly && <button type="button" onClick={() => setTab('instagram')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${tab === 'instagram' ? 'bg-fuchsia-500/15 text-fuchsia-200' : 'text-gray-400 hover:bg-white/5'}`}><Instagram size={14} />{t('Instagram drafts')}<span className="text-[10px] opacity-70">{instagramDrafts.length}</span></button>}
        {!campaignOnly && <button type="button" onClick={() => setTab('campaigns')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${tab === 'campaigns' ? 'bg-violet-500/15 text-violet-200' : 'text-gray-400 hover:bg-white/5'}`}><CalendarDays size={14} />{t('Saved campaigns')}<span className="text-[10px] opacity-70">{campaigns.length}</span></button>}
        {campaignOnly && <span className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 px-3 py-2 text-xs text-violet-200"><CalendarDays size={14} />{t('Saved campaigns')}<span className="text-[10px] opacity-70">{campaigns.length}</span></span>}
        {campaignOnly && onCreateCampaign && <button type="button" onClick={onCreateCampaign} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-500"><Plus size={14} />{t('New campaign')}</button>}
        <label className="relative ml-auto block min-w-[220px] flex-1 sm:max-w-sm"><span className="sr-only">{tab === 'instagram' ? t('Search Instagram drafts') : t('Search saved campaigns')}</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={tab === 'instagram' ? t('Search Instagram drafts') : t('Search saved campaigns')} className="w-full rounded-xl border border-gray-700 bg-gray-900 py-2 pl-9 pr-3 text-xs outline-none focus:border-violet-400/60" /></label>
      </div>
      {error && <div role="alert" className="mx-5 mt-4 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">{error}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {loading ? <div role="status" className="grid min-h-40 place-items-center text-sm text-gray-400"><span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t('Loading…')}</span></div> : tab === 'instagram' ? filteredInstagram.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filteredInstagram.map(draft => {
          const media = images.find(item => item.id === draft.generation_id);
          const caption = typeof draft.payload.caption === 'string' ? draft.payload.caption : '';
          const mediaType = typeof draft.payload.mediaType === 'string' ? draft.payload.mediaType : 'POST';
          return <article key={draft.id} className={`${fieldClass} flex min-h-36 gap-3 p-3`}>
            <div className="h-24 w-20 shrink-0 overflow-hidden rounded-lg bg-black/25">{media?.thumbnailUrl || media?.url ? <img src={media.thumbnailUrl || media.url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-gray-600"><ImageIcon size={20} /></div>}</div>
            <div className="flex min-w-0 flex-1 flex-col"><div className="flex items-start justify-between gap-2"><button type="button" onClick={() => onOpenInstagramDraft(draft)} disabled={!!busyId} className="line-clamp-2 text-left text-sm font-semibold hover:text-fuchsia-200">{draft.title}</button><button type="button" onClick={() => void removeInstagramDraft(draft)} disabled={!!busyId} aria-label={`${t('Delete draft')}: ${draft.title}`} title={t('Delete draft')} className="shrink-0 rounded-md p-1.5 text-gray-500 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50">{busyId === draft.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}</button></div><p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-gray-400">{caption || String(draft.payload.captionInstruction || '')}</p><div className="mt-auto flex items-center justify-between gap-2 pt-2 text-[10px] text-gray-500"><span>{mediaType}</span><span className="inline-flex items-center gap-1"><Clock3 size={11} />{new Date(draft.updated_at).toLocaleString(locale)}</span></div><button type="button" onClick={() => onOpenInstagramDraft(draft)} disabled={!!busyId} className="mt-2 self-start rounded-lg bg-fuchsia-500/15 px-2.5 py-1.5 text-[11px] font-medium text-fuchsia-200 hover:bg-fuchsia-500/25 disabled:opacity-50">{t('Open and edit')}</button></div>
          </article>;
        })}</div> : <EmptyState>{query ? t('No matching Instagram drafts') : t('No saved drafts yet')}</EmptyState> : filteredCampaigns.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filteredCampaigns.map(draft => <article key={draft.id} className={`${fieldClass} flex min-h-36 flex-col p-4`}><div className="flex items-start justify-between gap-2"><button type="button" onClick={() => onOpenCampaign(draft.id)} disabled={!!busyId} className="line-clamp-2 text-left text-sm font-semibold hover:text-violet-200">{draft.title}</button><button type="button" onClick={() => void removeCampaign(draft)} disabled={!!busyId} aria-label={`${t('Delete saved campaign')}: ${draft.title}`} title={t('Delete saved campaign')} className="shrink-0 rounded-md p-1.5 text-gray-500 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50">{busyId === draft.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}</button></div><p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-gray-400">{draft.brief}</p><div className="mt-auto flex items-center justify-between gap-2 pt-3 text-[10px] text-gray-500"><span className="rounded-full bg-white/[0.06] px-2 py-1">{t(draft.status === 'ready' ? 'Ready to publish' : 'Draft')}</span><span>{draft.dayCount} {t('days')} · {new Date(draft.updatedAt).toLocaleDateString(locale)}</span></div><button type="button" onClick={() => onOpenCampaign(draft.id)} disabled={!!busyId} className="mt-3 self-start rounded-lg bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-50">{t('Open and edit')}</button></article>)}</div> : <EmptyState>{query ? t('No matching campaigns') : t('No saved campaigns yet')}</EmptyState>}
      </div>
      <footer className="border-t border-white/[0.08] px-5 py-3 text-[10px] text-gray-500">{tab === 'instagram' ? `${filteredInstagram.length} / ${instagramDrafts.length}` : `${filteredCampaigns.length} / ${campaigns.length}`}</footer>
    </section>
  </div>, document.body);
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-48 place-items-center rounded-xl border border-dashed border-white/10 px-4 text-center text-xs text-gray-500">{children}</div>;
}
