import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Heart, Image as ImageIcon, Instagram, MessageCircle, MoreHorizontal, Plus, Search, Send, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';

export type CampaignInstagramDay = {
  day: number;
  theme: string;
  format: string;
  headline: string;
  caption: string;
  hashtags: string[];
  previewMediaId?: string;
};

export type CampaignInstagramMedia = { url: string; mediaType: 'image' | 'video'; aspectRatio?: string };

type Props = {
  days: CampaignInstagramDay[];
  media: Record<string, CampaignInstagramMedia>;
  selectedIndex: number;
  onSelectedIndexChange: (index: number) => void;
};

const isVertical = (format: string) => format === 'story' || format === 'reel';
const formatName = (format: string, t: (value: string) => string) => format === 'story' ? t('Story') : format === 'reel' ? t('Reels') : t('Suggested for you');

export function CampaignInstagramSimulator({ days, media, selectedIndex, onSelectedIndexChange }: Props) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const [likedDays, setLikedDays] = useState<Set<number>>(() => new Set());
  const [loadedRatios, setLoadedRatios] = useState<Record<string, string>>({});
  const feedRef = useRef<HTMLDivElement>(null);
  const selected = days[selectedIndex] || days[0];
  const selectedMedia = selected?.previewMediaId ? media[selected.previewMediaId] : undefined;

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', closeOnEscape);
    requestAnimationFrame(() => document.getElementById(`campaign-review-day-${selected?.day}`)?.scrollIntoView({ block: 'start' }));
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', closeOnEscape); };
  }, [expanded]); // Open at the selected campaign day; scrolling inside the simulator remains independent.

  const jumpToDay = (index: number) => {
    onSelectedIndexChange(index);
    const day = days[index];
    if (day) document.getElementById(`campaign-review-day-${day.day}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const updateSelectionFromScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const feed = event.currentTarget;
    const cards = Array.from(feed.querySelectorAll('[data-campaign-day]')) as HTMLElement[];
    if (!cards.length) return;
    const feedTop = feed.getBoundingClientRect().top;
    const nearest = cards.reduce<{ index: number; distance: number }>((best, card, index) => {
      const distance = Math.abs(card.getBoundingClientRect().top - feedTop - 12);
      return distance < best.distance ? { index, distance } : best;
    }, { index: 0, distance: Number.POSITIVE_INFINITY });
    if (nearest.index !== selectedIndex) onSelectedIndexChange(nearest.index);
  };

  const toggleLike = (day: number) => setLikedDays(current => {
    const next = new Set(current);
    if (next.has(day)) next.delete(day); else next.add(day);
    return next;
  });

  const renderMedia = (day: CampaignInstagramDay, fullScreen = false) => {
    const item = day.previewMediaId ? media[day.previewMediaId] : undefined;
    const ratio = isVertical(day.format) ? '9 / 16' : loadedRatios[day.previewMediaId || ''] || item?.aspectRatio?.replace(':', ' / ') || (fullScreen ? '4 / 5' : '1 / 1');
    return <div className={`relative grid w-full place-items-center overflow-hidden bg-gradient-to-br from-violet-950/40 via-[#202836] to-rose-950/30 ${fullScreen && isVertical(day.format) ? 'mx-auto max-h-[76dvh] max-w-[430px]' : ''}`} style={{ aspectRatio: ratio }}>
      {item?.mediaType === 'video' ? <video src={item.url} controls playsInline onLoadedMetadata={event => { const video = event.currentTarget; if (video.videoWidth && video.videoHeight && day.previewMediaId) setLoadedRatios(current => ({ ...current, [day.previewMediaId!]: `${video.videoWidth} / ${video.videoHeight}` })); }} className="h-full w-full object-contain" />
        : item ? <img src={item.url} alt={day.theme} onLoad={event => { const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight && day.previewMediaId) setLoadedRatios(current => ({ ...current, [day.previewMediaId!]: `${image.naturalWidth} / ${image.naturalHeight}` })); }} className="h-full w-full object-contain" />
          : <div className="max-w-[220px] px-5 py-10 text-center"><ImageIcon className="mx-auto h-8 w-8 text-violet-300/50" /><p className="mt-2 text-[11px] leading-relaxed text-gray-400">{t('No media is attached to this day.')}</p></div>}
      {isVertical(day.format) && day.headline && <div className="pointer-events-none absolute inset-x-3 bottom-4 rounded-lg bg-black/45 p-2 text-xs font-semibold leading-snug text-white drop-shadow">{day.headline}</div>}
    </div>;
  };

  if (!selected || !days.length) return null;

  return <>
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#141b25]" aria-label={t('Instagram preview')}>
      <div className="flex items-center justify-between gap-2 px-4 py-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><Instagram className="h-4 w-4 text-pink-300" />{t('Instagram preview')}</h3><span className="text-[10px] text-gray-500">{t('Live preview')}</span></div>
      <button type="button" onClick={() => setExpanded(true)} aria-label={t('Open full-screen Instagram preview')} className="mx-auto mb-3 block h-[min(68dvh,700px)] min-h-[360px] w-full max-w-[300px] rounded-[2rem] border-[5px] border-[#252c37] bg-[#070a0f] p-1.5 text-left shadow-xl shadow-black/30 transition hover:border-violet-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 sm:min-h-[480px]">
        <div className="h-full overflow-y-auto overscroll-contain rounded-[1.45rem] border border-white/10 bg-[#141b25] [scrollbar-width:thin] [scrollbar-color:#475569_transparent]">
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-white/[0.06] bg-[#141b25]/95 px-3 py-2.5 backdrop-blur"><span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 text-[10px] font-bold text-white">N</span><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold text-white">@novaglutensiz</p><p className="text-[9px] text-gray-500">{formatName(selected.format, t)}</p></div><MoreHorizontal className="h-4 w-4 text-gray-400" /></div>
          {renderMedia(selected)}
          <div className="px-3 pb-5 pt-2"><div className="mb-2 flex items-center gap-3 text-white"><Heart className="h-4 w-4" /><MessageCircle className="h-4 w-4" /><Send className="h-4 w-4" /><Bookmark className="ml-auto h-4 w-4" /></div><p className="text-[11px] font-semibold text-white">{selected.headline || '@novaglutensiz'}</p><p className="mt-1 whitespace-pre-wrap break-words text-[10px] leading-relaxed text-gray-200">{selected.caption}</p>{selected.hashtags?.length > 0 && <p className="mt-1 break-words text-[10px] text-sky-300">{selected.hashtags.join(' ')}</p>}<p className="mt-3 text-[9px] uppercase tracking-wide text-gray-500">{t('Day')} {selected.day}</p></div>
        </div>
      </button>
      <p className="px-4 pb-4 text-[10px] leading-relaxed text-gray-500">{t('Scroll inside the phone to see the full caption. Preview updates as you edit; Instagram may render the published post differently.')}</p>
    </section>

    {expanded && <div role="dialog" aria-modal="true" aria-label={t('Instagram preview')} className="fixed inset-0 z-[20000] flex h-[100dvh] flex-col bg-black text-white">
      <header className="z-20 flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-[#090b0f] px-4 sm:px-6"><div className="flex items-center gap-3"><Instagram className="h-5 w-5 text-pink-300" /><span className="font-semibold tracking-tight">Instagram</span><span className="hidden rounded-full border border-violet-400/20 px-2 py-1 text-[9px] uppercase tracking-wider text-violet-200 sm:inline">{t('Campaign preview')}</span></div><button type="button" onClick={() => setExpanded(false)} aria-label={t('Close full-screen preview')} className="grid h-10 w-10 place-items-center rounded-full text-gray-300 hover:bg-white/10"><X className="h-5 w-5" /></button></header>
      <nav aria-label={t('Campaign days')} className="flex shrink-0 gap-3 overflow-x-auto border-b border-white/10 bg-[#101318] px-4 py-3 [scrollbar-width:none]">{days.map((item, index) => <button key={item.day} type="button" onClick={() => jumpToDay(index)} aria-pressed={index === selectedIndex} className="flex w-16 shrink-0 flex-col items-center gap-1.5"><span className={`grid h-11 w-11 place-items-center rounded-full border-2 ${index === selectedIndex ? 'border-violet-300' : 'border-white/20'}`}><span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 text-xs font-bold">N</span></span><span className="max-w-16 truncate text-[10px] text-gray-300">{t('Day')} {item.day}</span></button>)}</nav>
      <div ref={feedRef} onScroll={updateSelectionFromScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#08090b]">
        <div className="mx-auto w-full max-w-[620px] pb-8">{days.map((item, index) => <article key={item.day} id={`campaign-review-day-${item.day}`} data-campaign-day className="scroll-mt-3 border-b border-white/10 bg-[#0d0f12]">
          <header className="flex items-center gap-3 px-4 py-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 text-xs font-bold">N</span><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">@novaglutensiz</p><p className="text-[10px] text-gray-400">{formatName(item.format, t)} · {t('Day')} {item.day}</p></div><MoreHorizontal className="h-5 w-5 text-gray-300" /></header>
          {renderMedia(item, true)}
          <div className="px-4 pb-5 pt-3"><div className="mb-3 flex items-center gap-4"><button type="button" onClick={() => toggleLike(item.day)} aria-label={t(likedDays.has(item.day) ? 'Unlike preview' : 'Like preview')} aria-pressed={likedDays.has(item.day)} className="text-white"><Heart className={`h-6 w-6 ${likedDays.has(item.day) ? 'fill-rose-500 text-rose-500' : ''}`} /></button><button type="button" aria-label={t('Leave review feedback')} className="text-white"><MessageCircle className="h-6 w-6" /></button><Send className="h-6 w-6" /><Bookmark className="ml-auto h-6 w-6" /></div><p className="text-xs font-semibold">{item.headline || '@novaglutensiz'}</p><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-200">{item.caption}</p>{item.hashtags?.length > 0 && <p className="mt-1 break-words text-xs text-sky-300">{item.hashtags.join(' ')}</p>}<p className="mt-3 text-[10px] text-gray-500">{t('Day')} {item.day} · {item.theme}</p></div>
        </article>)}</div>
      </div>
      <footer className="z-20 flex h-12 shrink-0 items-center justify-around border-t border-white/10 bg-[#090b0f] px-4 pb-[env(safe-area-inset-bottom)] text-gray-300"><Instagram className="h-5 w-5 text-white" /><Search className="h-5 w-5" /><Plus className="h-5 w-5" /><Send className="h-5 w-5" /><span className="h-6 w-6 rounded-full bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600" /></footer>
    </div>}
  </>;
}
