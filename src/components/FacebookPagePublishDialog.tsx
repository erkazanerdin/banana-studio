import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarClock, Facebook, LoaderCircle, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import type { GeneratedMedia } from '../types';
import { createMetaFacebookPublishJob, listMetaFacebookPages, type MetaFacebookPage } from '../services/metaAccounts';

const localDateTime = (date: Date) => {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
};

export function FacebookPagePublishDialog({ media }: { media?: GeneratedMedia; key?: string }) {
  const { t, language } = useLocale();
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<MetaFacebookPage[]>([]);
  const [pageId, setPageId] = useState('');
  const [caption, setCaption] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [scheduledAt, setScheduledAt] = useState(() => localDateTime(new Date(Date.now() + 15 * 60_000)));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setError(''); setSaved(false);
    void listMetaFacebookPages().then(rows => {
      if (!active) return;
      const eligible = rows.filter(page => page.permissions.includes('pages_manage_posts'));
      setPages(eligible);
      setPageId(current => eligible.some(page => page.id === current) ? current : eligible[0]?.id || '');
      if (!eligible.length) setError(t('No Facebook Pages with publishing permission are connected.'));
    }).catch(cause => { if (active) setError((cause as Error).message || t('Facebook Pages could not be loaded.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, t]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !pageId) return;
    setSaving(true); setError('');
    try {
      const date = publishNow ? new Date(Date.now() + 3 * 60_000) : new Date(scheduledAt);
      if (!Number.isFinite(date.getTime())) throw new Error(t('Choose a valid publishing time.'));
      await createMetaFacebookPublishJob({ pageConnectionId: pageId, ...(media ? { generationId: media.id } : {}), caption, scheduledAt: date.toISOString() });
      setSaved(true);
      window.dispatchEvent(new Event('banana-facebook-page-publish-jobs-changed'));
    } catch (cause) {
      setError((cause as Error).message || t('Facebook post could not be queued.'));
    } finally { setSaving(false); }
  };

  return <>
    <button type="button" onClick={event => { event.stopPropagation(); setOpen(true); }} className="w-full rounded-xl border border-blue-400/30 bg-blue-700/70 py-3 text-white hover:bg-blue-600 flex items-center justify-center gap-2 transition-colors font-medium">
      <Facebook size={16} />{t('Publish to Facebook')}
    </button>
    {open && createPortal(<div className="fixed inset-0 z-[500] flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="facebook-publish-title" className="my-auto grid max-h-[min(90vh,850px)] w-full max-w-4xl grid-cols-1 overflow-hidden rounded-2xl border border-white/10 bg-[#141922] shadow-2xl md:grid-cols-[minmax(0,1fr)_300px]">
        <form onSubmit={submit} className="min-h-0 overflow-y-auto p-5 sm:p-6">
          <header className="mb-5 flex items-start justify-between gap-3">
            <div><h2 id="facebook-publish-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Facebook size={18} className="text-blue-300" />{t('Facebook Page post')}</h2><p className="mt-1 text-xs text-gray-400">{t('Publish a text or image post now or schedule it.')}</p></div>
            <button type="button" aria-label={t('Close')} onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-400 hover:bg-white/5"><X size={18} /></button>
          </header>
          {loading ? <div role="status" className="flex items-center gap-2 py-8 text-sm text-gray-400"><LoaderCircle className="animate-spin" size={17} />{t('Loading Facebook Pages…')}</div> : <>
            <label className="mb-4 block space-y-1.5"><span className="text-xs text-gray-300">{t('Facebook Page')}</span><select value={pageId} onChange={event => setPageId(event.target.value)} required className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm text-white">{pages.map(page => <option key={page.id} value={page.id}>{page.page_name}</option>)}</select></label>
            <label className="mb-2 block space-y-1.5"><span className="text-xs text-gray-300">{t('Post text')}</span><textarea value={caption} onChange={event => setCaption(event.target.value)} maxLength={2200} rows={6} placeholder={t('Write a caption…')} className="w-full resize-y rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm text-white placeholder:text-gray-500" /></label>
            <div className="mb-4 flex justify-end text-[10px] text-gray-500">{caption.length}/2200</div>
            <div className="mb-4 grid grid-cols-2 gap-2"><button type="button" onClick={() => setPublishNow(true)} className={`rounded-lg border px-3 py-2.5 text-xs ${publishNow ? 'border-blue-400 bg-blue-400/15 text-blue-100' : 'border-gray-700 text-gray-400'}`}>{t('Publish as soon as possible')}</button><button type="button" onClick={() => setPublishNow(false)} className={`rounded-lg border px-3 py-2.5 text-xs ${!publishNow ? 'border-blue-400 bg-blue-400/15 text-blue-100' : 'border-gray-700 text-gray-400'}`}>{t('Schedule')}</button></div>
            {!publishNow && <label className="mb-4 block space-y-1.5"><span className="text-xs text-gray-300">{t('Publishing time')}</span><input type="datetime-local" value={scheduledAt} min={localDateTime(new Date(Date.now() + 3 * 60_000))} onChange={event => setScheduledAt(event.target.value)} required className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm text-white" /></label>}
          </>}
          {error && <p role="alert" className="mb-3 rounded-lg border border-rose-400/20 bg-rose-400/5 p-3 text-xs text-rose-200">{error}</p>}
          {saved && <p role="status" className="mb-3 rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs text-emerald-100">{t('Facebook post was added to the queue.')}</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-white/10 pt-4">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-gray-700 px-4 py-2.5 text-xs text-gray-300">{t('Close')}</button>
            {!saved && <button type="submit" disabled={loading || saving || !pages.length || !pageId || !media && !caption.trim()} className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{saving ? <LoaderCircle size={14} className="animate-spin" /> : <CalendarClock size={14} />}{saving ? t('Adding to queue…') : publishNow ? t('Add to publishing queue') : t('Schedule Facebook post')}</button>}
          </div>
        </form>
        <aside className="hidden min-h-0 overflow-y-auto border-l border-white/10 bg-[#0c1118] p-5 md:block">
          <p className="mb-3 text-xs font-semibold text-gray-300">{t('Preview')}</p>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-white text-gray-900 shadow-lg">
            <div className="flex items-center gap-2 p-3"><span className="grid h-8 w-8 place-items-center rounded-full bg-blue-600 text-white"><Facebook size={16} /></span><div className="min-w-0"><p className="truncate text-xs font-semibold">{pages.find(page => page.id === pageId)?.page_name || t('Facebook Page')}</p><p className="text-[10px] text-gray-500">{t('Preview')}</p></div></div>
            {media?.mediaType === 'image' && <img src={media.url} alt={media.prompt || ''} className="max-h-[390px] w-full object-contain bg-black" />}
            <div className="min-h-20 whitespace-pre-wrap break-words p-3 text-xs">{caption || (!media && <span className="text-gray-400">{t('Your post text will appear here.')}</span>)}</div>
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-gray-500">{t('Facebook may crop or resize images when publishing.')}</p>
          <p className="mt-2 text-[10px] text-gray-600">{language === 'tr' ? 'Yayın zamanı seçtiğin saat dilimine göre hesaplanır.' : 'Publish time uses your selected time zone.'}</p>
        </aside>
      </section>
    </div>, document.body)}
  </>;
}
