import { createPortal } from 'react-dom';
import { InstagramPhonePreview } from './InstagramPhonePreview';
import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { CalendarClock, Check, Instagram, LoaderCircle, Sparkles, X } from 'lucide-react';
import type { GeneratedMedia } from '../types';
import { readVideoDuration } from '../lib/video/mediaDuration';
import { createMetaPublishJobs, listMetaAccounts, type MetaInstagramAccount, type MetaPublishJob } from '../services/metaAccounts';
import { getGeminiClient } from '../services/geminiClient';
import { resolveTextModelPreferences } from '../lib/prompts/textModels';

const localDateTime = (date: Date) => {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0,16);
};
const suggestedScheduleTime = () => localDateTime(new Date(Date.now() + 15 * 60_000));

export function MetaPublishDialog({ media }: { media: GeneratedMedia; key?: string }) {
  const { t: __bsT, language } = useLocale();
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<MetaInstagramAccount[]>([]);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [mediaType, setMediaType] = useState<MetaPublishJob['media_type']>(media.mediaType === 'video' ? 'REEL' : 'POST');
  const [caption, setCaption] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(suggestedScheduleTime);
  const [detectedVideoSeconds, setDetectedVideoSeconds] = useState<number>();
  const [checkingVideoDuration, setCheckingVideoDuration] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const videoSeconds = Number(media.videoOutputDuration || detectedVideoSeconds);
  const hasVideoDuration = media.mediaType === 'video' && Number.isFinite(videoSeconds) && videoSeconds > 0;
  const videoSizeBytes = Number(media.videoOutputSizeBytes);
  const hasVideoSize = media.mediaType === 'video' && Number.isFinite(videoSizeBytes) && videoSizeBytes > 0;
  const supportedInstagramVideo = media.mediaType !== 'video' || /\.(mp4|mov)$/i.test(media.storagePath || '');
  const supportsStory = (!hasVideoDuration || (videoSeconds >= 3 && videoSeconds <= 60)) && (!hasVideoSize || videoSizeBytes <= 100 * 1024 * 1024);
  const supportsReel = (!hasVideoDuration || (videoSeconds >= 3 && videoSeconds <= 900)) && (!hasVideoSize || videoSizeBytes <= 300 * 1024 * 1024);
  const publishAccounts = accounts.filter(account => account.permissions?.includes('instagram_business_content_publish'));
  const selectedAccountCount = accountIds.filter(id => publishAccounts.some(account => account.id === id)).length;
  useEffect(() => {
    if (!open || media.mediaType !== 'video' || Number(media.videoOutputDuration) > 0) return;
    let active = true;
    setDetectedVideoSeconds(undefined);
    setCheckingVideoDuration(true);
    void readVideoDuration(media.url).then(duration => {
      if (active && duration && Number.isFinite(duration) && duration > 0) setDetectedVideoSeconds(duration);
    }).finally(() => { if (active) setCheckingVideoDuration(false); });
    return () => { active = false; };
  }, [open, media.id, media.url, media.mediaType, media.videoOutputDuration, media.videoDuration]);
  useEffect(() => { if (open) void listMetaAccounts().then(rows => { setAccounts(rows); const allowed = rows.filter(row => row.permissions?.includes('instagram_business_content_publish')); setAccountIds(current => current.filter(id => allowed.some(account => account.id === id)).length ? current.filter(id => allowed.some(account => account.id === id)) : allowed.slice(0, 1).map(account => account.id)); }).catch(reason => setError((reason as Error).message)); }, [open]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (!supportedInstagramVideo) throw new Error('Instagram video publishing requires an MP4 or MOV file.');
      if (media.mediaType === 'video' && mediaType === 'STORY' && hasVideoSize && videoSizeBytes > 100 * 1024 * 1024) throw new Error('Instagram Story videos must be 100 MB or smaller.');
      if (media.mediaType === 'video' && mediaType === 'REEL' && hasVideoSize && videoSizeBytes > 300 * 1024 * 1024) throw new Error('Instagram Reels must be 300 MB or smaller.');
      if (media.mediaType === 'video' && !hasVideoDuration) throw new Error('Could not verify this video’s duration. Reload the media and try again before scheduling.');
      if (media.mediaType === 'video' && mediaType === 'STORY' && !supportsStory) throw new Error('Instagram Story videos must be 3 to 60 seconds long.');
      if (media.mediaType === 'video' && mediaType === 'REEL' && !supportsReel) throw new Error('Instagram Reels must be 3 seconds to 15 minutes long.');
      const selectedAccountIds = accountIds.filter(id => publishAccounts.some(account => account.id === id));
      if (!selectedAccountIds.length) throw new Error(accounts.length ? 'Reconnect an Instagram account and grant publishing access first.' : 'Connect an Instagram account in AI settings first.');
      // The database rejects jobs scheduled less than two minutes ahead. Add
      // one minute of transport margin; the minute-based worker publishes next.
      const publishTime = publishNow ? new Date(Date.now() + 3 * 60_000) : new Date(scheduledAt);
      await createMetaPublishJobs({ accountIds: selectedAccountIds, generationId: media.id, mediaType, caption: mediaType === 'STORY' ? '' : caption, scheduledAt: publishTime.toISOString() });
      window.dispatchEvent(new Event('banana-meta-publish-jobs-changed'));
      setSaved(true);
      setOpen(false);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };
  const generateCaption = async () => {
    setGeneratingCaption(true); setError('');
    try {
      const preferences = await resolveTextModelPreferences();
      const prompt = `Write a polished Instagram ${mediaType === 'REEL' ? 'Reel' : 'image post'} caption in ${language === 'tr' ? 'Turkish' : 'English'}. Use the image prompt as context, do not claim facts not present, use a natural engaging tone and a gentle call to action. Include 3-5 relevant hashtags. Return only the caption, maximum 1800 characters.\n\nImage prompt: ${media.prompt}\n\nOriginal image prompt: ${media.originalPrompt || ''}`;
      const result = await getGeminiClient().models.generateContent({
        model: preferences.model, contents: { parts: [{ text: prompt }] },
        config: { thinkingConfig: { thinkingLevel: preferences.thinkingLevel } },
        reasoningEffort: preferences.reasoningEffort,
        usageContext: { action: 'variation', prompt: `[instagram-caption] ${prompt.slice(0, 360)}` },
      });
      const text = result.text?.trim();
      if (!text) throw new Error('The AI provider returned an empty caption.');
      setCaption(text.slice(0, 2200));
    } catch (reason) { setError((reason as Error).message); }
    finally { setGeneratingCaption(false); }
  };
  return <>
    <button type="button" onClick={event => { event.stopPropagation(); setError(''); setScheduledAt(suggestedScheduleTime()); setOpen(true); }} className="w-full py-3 bg-fuchsia-700/80 hover:bg-fuchsia-600 text-white rounded-xl flex items-center justify-center gap-2 transition-colors border border-fuchsia-400/30 font-medium">{saved ? <Check className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}{saved ? __bsT("Instagram content scheduled") : __bsT("Schedule Instagram")}</button>
    {open && createPortal(<div onKeyDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 p-4" onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) setOpen(false); }}>
      <form role="dialog" aria-modal="true" aria-labelledby="meta-publish-title" onSubmit={event => { event.preventDefault(); event.stopPropagation(); void submit(event); }} className="max-h-[92vh] overflow-y-auto w-full max-w-5xl rounded-2xl border border-white/10 bg-[#161b22] p-6 text-white shadow-2xl">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_340px]"><div className="min-w-0 space-y-4">
        <div className="flex items-center justify-between"><div><h2 id="meta-publish-title" className="text-lg font-semibold">{__bsT("Schedule Instagram content")}</h2><p className="mt-1 text-xs text-gray-400">{__bsT("Choose one or more accounts, format and publish time.")}</p></div><button type="button" aria-label={__bsT("Close")} onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-400 hover:bg-white/5"><X size={18} /></button></div>
        <fieldset className="space-y-2"><legend className="mb-1 text-xs text-gray-300">{__bsT("Instagram accounts · up to 20 per schedule")}</legend>{publishAccounts.length ? publishAccounts.map(account => <label key={account.id} className="flex items-center gap-2 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm"><input type="checkbox" checked={accountIds.includes(account.id)} onChange={event => setAccountIds(current => event.target.checked ? [...new Set([...current, account.id])] : current.filter(id => id !== account.id))} className="accent-violet-500" />@{account.username}</label>) : <p className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-xs text-gray-400">{accounts.length ? __bsT("Reconnect and grant publishing access") : __bsT("No connected account")}</p>}</fieldset>
        {selectedAccountCount > 20 && <p role="alert" className="text-xs text-amber-200">{__bsT("Choose at most 20 accounts for one schedule. Uncheck") + " "}{selectedAccountCount - 20} {__bsT("account")}{selectedAccountCount - 20 === 1 ? __bsT("") : __bsT("s")} {__bsT("to continue.")}</p>}
        <label className="block space-y-1.5"><span className="text-xs text-gray-300">{__bsT("Format")}</span><select disabled={generatingCaption || busy} value={mediaType} onChange={event => { setMediaType(event.target.value as MetaPublishJob['media_type']); }} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm">{media.mediaType === 'image' ? <><option value="POST">{__bsT("Image post")}</option><option value="STORY">{__bsT("Story")}</option></> : <><option value="REEL" disabled={!supportsReel}>{__bsT("Reel")}{supportsReel ? __bsT("") : __bsT(" · 3s–15m / 300 MB")}</option><option value="STORY" disabled={!supportsStory}>{__bsT("Story")}{supportsStory ? __bsT("") : __bsT(" · 3s–60s / 100 MB")}</option></>}</select></label>
        {media.mediaType === 'video' && <p className="-mt-2 text-[10px] text-gray-500">{hasVideoSize ? `Saved video: ${(videoSizeBytes / (1024 * 1024)).toFixed(1)} MB.` : __bsT("The server checks the saved video size when scheduling.")}{hasVideoDuration ? ` Duration: ${videoSeconds.toFixed(1)} seconds.` : checkingVideoDuration ? __bsT(" Checking video duration…") : __bsT(" Could not read video duration.")} {__bsT("Reels: 3 seconds–15 minutes, up to 300 MB · Stories: 3–60 seconds, up to 100 MB.")}</p>}
        {mediaType !== 'STORY' && <div className="space-y-1.5"><label className="block text-xs text-gray-300">{__bsT("Caption")}</label><textarea aria-label={__bsT("Caption")} disabled={generatingCaption || busy} value={caption} onChange={event => setCaption(event.target.value)} maxLength={2200} rows={4} placeholder={__bsT("Write a caption…")} className="w-full resize-y rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm placeholder:text-gray-600" /><div className="flex items-center justify-between"><span className="text-[10px] text-gray-500">{caption.length}/2200</span><button type="button" disabled={generatingCaption || busy} onClick={() => void generateCaption()} className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 px-2.5 py-1.5 text-xs text-violet-200 disabled:opacity-50"><Sparkles size={13} />{generatingCaption ? __bsT("Generating…") : __bsT("Generate with AI")}</button></div></div>}
        <fieldset className="space-y-2"><legend className="text-xs text-gray-300">{__bsT("When to publish")}</legend><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setPublishNow(true)} className={`rounded-lg border px-3 py-2 text-sm ${publishNow ? 'border-violet-400 bg-violet-500/15 text-white' : 'border-gray-700 bg-gray-900 text-gray-400'}`}>{__bsT("Publish as soon as possible")}</button><button type="button" onClick={() => setPublishNow(false)} className={`rounded-lg border px-3 py-2 text-sm ${!publishNow ? 'border-violet-400 bg-violet-500/15 text-white' : 'border-gray-700 bg-gray-900 text-gray-400'}`}>{__bsT("Schedule")}</button></div></fieldset>
        {!publishNow && <label className="block space-y-1.5"><span className="text-xs text-gray-300">{__bsT("Publish at your local time")}</span><input type="datetime-local" required min={localDateTime(new Date(Date.now() + 2 * 60_000))} value={scheduledAt} onChange={event => setScheduledAt(event.target.value)} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2.5 text-sm [color-scheme:dark]" /></label>}
        {publishNow && <p className="text-[11px] leading-relaxed text-amber-200">{__bsT("Your post enters the publishing queue now and is sent on the next scheduler run. Instagram may take additional time to process it.")}</p>}
        <p className="text-[11px] leading-relaxed text-gray-500"><Instagram className="mr-1 inline h-3 w-3" />{__bsT("The server sends this to Instagram at the scheduled time. The original media stays in your private gallery.")}</p>
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
        {!supportedInstagramVideo && <p role="alert" className="text-xs text-amber-200">{__bsT("Instagram accepts MP4 or MOV video files. This saved file cannot be scheduled.")}</p>}
        {media.mediaType === 'video' && hasVideoSize && videoSizeBytes > 300 * 1024 * 1024 && <p role="alert" className="text-xs text-amber-200">{__bsT("This video exceeds Instagram’s 300 MB Reel limit.")}</p>}
        <button type="submit" disabled={busy || generatingCaption || !publishAccounts.length || selectedAccountCount === 0 || selectedAccountCount > 20 || !supportedInstagramVideo || media.mediaType === 'video' && !hasVideoDuration || media.mediaType === 'video' && mediaType === 'STORY' && !supportsStory || media.mediaType === 'video' && mediaType === 'REEL' && !supportsReel} className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-3 text-sm font-semibold disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <CalendarClock size={16} />}{publishNow ? __bsT("Publish as soon as possible") : selectedAccountCount ? `Schedule for ${selectedAccountCount} account${selectedAccountCount === 1 ? '' : 's'}` : __bsT("Select an account")}</button>
        </div><InstagramPhonePreview media={media} format={mediaType} caption={caption} username={publishAccounts.find(account => accountIds.includes(account.id))?.username || 'instagram'} /></div>
      </form>
    </div>, document.body)}
  </>;
}
