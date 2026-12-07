import React, { useEffect, useState } from 'react';
import { Heart, MessageCircle, Send, Bookmark } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import { useGalleryImageSource } from './useGalleryImageSource';
import { instagramPostRatio } from '../lib/images/resizeLayout';
import type { GeneratedMedia } from '../types';

export function InstagramPhonePreview({ media, format, caption, username }: { media: GeneratedMedia; format: 'POST' | 'STORY' | 'REEL'; caption: string; username: string }) {
  const { t } = useLocale();
  const source = useGalleryImageSource(media.url, media.thumbnailUrl, media.mediaType === 'image');
  const [ratio, setRatio] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setExpanded(false); setRatio(1); setLiked(false); setSaved(false); }, [media.id, format]);
  const vertical = format !== 'POST';
  const mediaElement = media.mediaType === 'video'
    ? <video src={media.url} controls playsInline preload="metadata" className="h-full w-full object-contain" />
    : <img src={source.url || undefined} alt={t('Preview image')} onLoad={e => { source.onLoad(); setRatio(instagramPostRatio(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)); }} onError={source.onError} className={`h-full w-full ${vertical ? 'object-contain' : 'object-cover'}`} />;
  const actions = <div className="flex items-center gap-3 px-3 py-2">
    <button type="button" aria-label={t('Like preview')} aria-pressed={liked} onClick={() => setLiked(!liked)}><Heart size={19} fill={liked ? '#f43f5e' : 'none'} /></button>
    <MessageCircle size={19} /><Send size={19} />
    <button type="button" className="ml-auto" aria-label={t('Save preview')} aria-pressed={saved} onClick={() => setSaved(!saved)}><Bookmark size={19} fill={saved ? 'white' : 'none'} /></button>
  </div>;
  const description = <div className="px-3 pb-4 text-xs leading-relaxed break-words whitespace-pre-wrap"><strong>@{username}</strong>{' '}{expanded || caption.length <= 130 ? caption : caption.slice(0,130) + '…'}{caption.length > 130 && <button type="button" className="ml-1 text-gray-400 underline" onClick={() => setExpanded(!expanded)}>{t(expanded ? 'Show less' : 'Show more')}</button>}</div>;
  return <section className="min-w-0 space-y-3" aria-label={t('Instagram preview')}>
    <h3 className="text-sm font-semibold">{t('Instagram preview')} · {t('Live preview')}</h3>
    <div className="instagram-phone-preview-frame mx-auto w-full max-w-[320px] rounded-[36px] border-[6px] border-gray-700 bg-black p-1 shadow-xl">
      <div className="mx-auto my-1 h-3 w-20 rounded-full bg-gray-800" />
      <div className="h-[560px] max-h-[65vh] overflow-y-auto overscroll-contain rounded-[22px] bg-[#101318] text-white">
        <div className="flex items-center gap-2 p-3 text-xs"><div className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-amber-400 to-fuchsia-600">{username.slice(0,1).toUpperCase()}</div><strong>@{username}</strong><span className="ml-auto">•••</span></div>
        <div className="relative w-full overflow-hidden bg-black" style={{ aspectRatio: vertical ? '9 / 16' : ratio }}>
          {mediaElement}
          {source.failed && media.mediaType === 'image' && <button type="button" onClick={source.retry} className="absolute inset-x-5 top-1/2 rounded-lg bg-black/80 p-3 text-xs">{t('Retry preview')}</button>}
          {format === 'STORY' && <><div className="pointer-events-none absolute inset-x-3 top-2 h-0.5 bg-white/70" /><div className="pointer-events-none absolute inset-x-3 bottom-4 rounded-full border border-white/60 px-3 py-2 text-xs">{t('Send message')}</div></>}
          {format === 'REEL' && <div className="pointer-events-none absolute left-3 top-3 text-sm font-semibold">Reels</div>}
        </div>
        {format !== 'STORY' && <>{actions}{description}</>}
      </div><div className="mx-auto my-2 h-1 w-24 rounded-full bg-gray-400" />
    </div>
    <p className="text-xs leading-relaxed text-gray-400">{t('Scroll inside the phone to see the full caption. Preview updates as you edit; Instagram may render the published post differently.')}</p>
    {format === 'POST' && <p className="text-xs text-amber-200">{t('The preview uses the same centered feed crop as publishing.')}</p>}
  </section>;
}
