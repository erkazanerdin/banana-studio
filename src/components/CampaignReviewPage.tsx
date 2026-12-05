import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BadgeCheck, CalendarDays, Check, ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, MessageSquareText, Send, Sparkles } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import { loadCampaignReview, respondToCampaignReview } from '../services/campaignReviews';

type ReviewPayload = {
  snapshot: { title: string; brief: string; platform: string; audience: string; voice: string; dayCount: number; plan: { title: string; audience: string; days: Array<{ day: number; theme: string; format: string; goal: string; structure: string; headline: string; caption: string; hashtags: string[]; visualPrompt: string; previewMediaId?: string }> } };
  expiresAt: string; reviewStatus: 'pending' | 'approved' | 'changes_requested'; reviewerName: string; reviewComment: string; reviewDay: number | null;
  comments: Array<{ id: string; reviewer_name: string; comment: string; day: number | null; decision: 'approved' | 'changes_requested'; created_at: string }>;
  media: Record<string, { url: string; mediaType: 'image' | 'video' }>;
};

export function CampaignReviewPage() {
  const { t, language } = useLocale();
  const token = useMemo(() => window.location.hash.slice(1), []);
  const [data, setData] = useState<ReviewPayload | null>(null);
  const [selectedDay, setSelectedDay] = useState(0);
  const [reviewerName, setReviewerName] = useState('');
  const [comment, setComment] = useState('');
  const [feedbackDay, setFeedbackDay] = useState('');
  const [busy, setBusy] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) { setBusy(false); setError(t('This campaign review link is unavailable or expired.')); return; }
    let cancelled = false;
    void loadCampaignReview(token).then(value => { if (!cancelled) setData(value as ReviewPayload); })
      .catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : t('Campaign review is temporarily unavailable. Please try again.')); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [token, t]);

  const day = data?.snapshot.plan.days[selectedDay];
  const media = day?.previewMediaId ? data?.media[day.previewMediaId] : undefined;
  const sendFeedback = async (decision: 'approved' | 'changes_requested') => {
    if (!token || sending || !reviewerName.trim() || !comment.trim()) return;
    setSending(true); setError(''); setSent(false);
    try {
      const result = await respondToCampaignReview({ token, reviewerName, comment, day: feedbackDay ? Number(feedbackDay) : null, decision });
      setData(current => current ? { ...current, reviewStatus: result.reviewStatus, reviewerName: result.reviewerName, reviewComment: result.reviewComment, reviewDay: result.reviewDay,
        comments: [{ id: crypto.randomUUID(), reviewer_name: result.reviewerName, comment: result.reviewComment, day: result.reviewDay, decision, created_at: new Date().toISOString() }, ...current.comments] } : current);
      setSent(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Your review could not be sent.')); }
    finally { setSending(false); }
  };

  const dateLabel = data?.expiresAt ? new Date(data.expiresAt).toLocaleDateString(language === 'tr' ? 'tr-TR' : 'en-US') : '';
  const reviewLabel = data?.reviewStatus === 'approved' ? t('Reviewer approved this campaign') : data?.reviewStatus === 'changes_requested' ? t('Reviewer requested changes') : t('Waiting for review');

  return <main className="min-h-[100dvh] bg-[#0d1117] px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 text-slate-100 sm:px-6 sm:pt-8">
    <div className="mx-auto max-w-6xl">
      <header className="mb-5 flex items-center gap-3 sm:mb-7"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-500/15 text-violet-300"><CalendarDays className="h-5 w-5" /></span><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-300">Atomic Studio Social</p><h1 className="mt-0.5 truncate text-lg font-semibold sm:text-2xl">{t('Campaign review')}</h1></div></header>
      {busy ? <div role="status" className="rounded-2xl border border-white/10 bg-[#141b25] p-8 text-center text-sm text-slate-400"><Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin text-violet-300" />{t('Loading campaign review…')}</div>
        : error && !data ? <div role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/5 p-5 text-sm text-rose-200"><AlertCircle className="mb-2 h-5 w-5" />{error}</div>
          : data && day ? <>
            <section className="mb-4 rounded-2xl border border-white/10 bg-[#141b25] p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-violet-300">{data.snapshot.platform} · {data.snapshot.dayCount} {t('days')}</p><h2 className="mt-1 break-words text-xl font-semibold sm:text-2xl">{data.snapshot.title || data.snapshot.plan.title}</h2><p className="mt-2 max-w-3xl whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">{data.snapshot.brief}</p></div><span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-slate-300"><Sparkles className="h-3.5 w-3.5 text-violet-300" />{reviewLabel}</span></div>
              <p className="mt-3 text-[11px] text-slate-500">{t('Review link expires')} {dateLabel}. {t('This review does not publish or approve the campaign in the owner’s account.')}</p>
            </section>
            <nav aria-label={t('Campaign days')} className="mb-4 flex snap-x gap-2 overflow-x-auto pb-2">{data.snapshot.plan.days.map((item, index) => <button key={item.day} type="button" onClick={() => setSelectedDay(index)} aria-pressed={selectedDay === index} className={`min-h-12 min-w-24 snap-start rounded-xl border px-3 py-2 text-left ${index === selectedDay ? 'border-violet-400/50 bg-violet-500/15' : 'border-white/10 bg-[#141b25]'}`}><span className="block text-[10px] uppercase text-slate-500">{t('Day')} {item.day}</span><span className="mt-1 block max-w-36 truncate text-xs font-medium">{item.theme}</span></button>)}</nav>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,380px)]">
              <article className="min-w-0 rounded-2xl border border-white/10 bg-[#141b25] p-4 sm:p-6">
                <div className="mb-4 flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-xs text-violet-300">{t('Day')} {day.day} · {t(day.format === 'story' ? 'Story' : day.format === 'reel' ? 'Reel' : day.format === 'carousel' ? 'Carousel' : day.format === 'image' ? 'Image post' : 'Text only')}</p><h3 className="mt-1 break-words text-lg font-semibold">{day.theme}</h3></div><div className="flex gap-1"><button type="button" disabled={selectedDay === 0} onClick={() => setSelectedDay(value => Math.max(0, value - 1))} aria-label={t('Previous day')} className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 disabled:opacity-35"><ChevronLeft className="h-4 w-4" /></button><button type="button" disabled={selectedDay >= data.snapshot.plan.days.length - 1} onClick={() => setSelectedDay(value => Math.min(data.snapshot.plan.days.length - 1, value + 1))} aria-label={t('Next day')} className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 disabled:opacity-35"><ChevronRight className="h-4 w-4" /></button></div></div>
                <dl className="space-y-4"><div><dt className="text-[11px] font-medium text-slate-500">{t('Goal')}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{day.goal}</dd></div><div><dt className="text-[11px] font-medium text-slate-500">{t('Content structure')}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{day.structure}</dd></div><div><dt className="text-[11px] font-medium text-slate-500">{t('Headline')}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium">{day.headline}</dd></div><div><dt className="text-[11px] font-medium text-slate-500">{t('Caption')}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{day.caption}</dd></div>{day.hashtags.length > 0 && <div><dt className="text-[11px] font-medium text-slate-500">{t('Hashtags')}</dt><dd className="mt-1 break-words text-sm text-sky-300">{day.hashtags.join(' ')}</dd></div>}</dl>
                <details className="mt-5 rounded-xl border border-white/[0.08] bg-black/10 p-3"><summary className="min-h-8 cursor-pointer text-xs font-medium text-slate-300">{t('Show visual prompt')}</summary><p className="mt-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-400">{day.visualPrompt}</p></details>
              </article>
              <aside className="min-w-0 space-y-4 lg:sticky lg:top-4">
                <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#141b25]"><h3 className="px-4 py-3 text-sm font-semibold">{t('Campaign media preview')}</h3><div className="grid min-h-48 place-items-center bg-black/20 sm:min-h-64">{media ? media.mediaType === 'video' ? <video src={media.url} controls playsInline className="max-h-[70dvh] w-full object-contain" /> : <img src={media.url} alt={day.theme} className="max-h-[70dvh] w-full object-contain" /> : <div className="px-6 py-10 text-center text-xs text-slate-500"><ImageIcon className="mx-auto mb-2 h-7 w-7 text-slate-600" />{t('No media is attached to this day.')}</div>}</div></section>
                <section className="rounded-2xl border border-white/10 bg-[#141b25] p-4"><h3 className="flex items-center gap-2 text-sm font-semibold"><MessageSquareText className="h-4 w-4 text-violet-300" />{t('Leave review feedback')}</h3>{data.comments?.length > 0 && <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">{data.comments.map(item => <article key={item.id} className="rounded-xl bg-black/20 p-3 text-xs leading-relaxed text-slate-300"><p className="mb-1 flex flex-wrap items-center justify-between gap-1 font-semibold text-white"><span>{item.reviewer_name}{item.day ? ` · ${t('Day')} ${item.day}` : ` · ${t('Entire campaign')}`}</span><span className={item.decision === 'approved' ? 'text-emerald-300' : 'text-amber-200'}>{t(item.decision === 'approved' ? 'Reviewer approved this campaign' : 'Reviewer requested changes')}</span></p><p className="whitespace-pre-wrap break-words">{item.comment}</p><time className="mt-2 block text-[10px] text-slate-500">{new Date(item.created_at).toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US')}</time></article>)}</div>}<label className="mt-3 block text-xs text-slate-400">{t('Feedback applies to')}<select value={feedbackDay} onChange={event => setFeedbackDay(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#0b1018] px-3 text-sm text-white outline-none focus:border-violet-400/60"><option value="">{t('Entire campaign')}</option>{data.snapshot.plan.days.map(item => <option key={item.day} value={item.day}>{t('Day')} {item.day} · {item.theme}</option>)}</select></label><label className="mt-3 block text-xs text-slate-400">{t('Your name')}<input value={reviewerName} onChange={event => setReviewerName(event.target.value)} maxLength={100} autoComplete="name" className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#0b1018] px-3 text-sm text-white outline-none focus:border-violet-400/60" /></label><label className="mt-3 block text-xs text-slate-400">{t('Comment or requested changes')}<textarea value={comment} onChange={event => setComment(event.target.value)} maxLength={2000} rows={4} className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0b1018] p-3 text-sm leading-relaxed text-white outline-none focus:border-violet-400/60" /></label>{error && <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p>}{sent && <p role="status" className="mt-3 flex items-center gap-1.5 text-xs text-emerald-300"><Check className="h-4 w-4" />{t('Your review was sent to the campaign owner.')}</p>}<div className="mt-3 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => void sendFeedback('changes_requested')} disabled={sending || !reviewerName.trim() || !comment.trim()} className="min-h-11 rounded-xl border border-amber-300/25 px-3 text-xs font-semibold text-amber-100 disabled:opacity-40">{t('Request changes')}</button><button type="button" onClick={() => void sendFeedback('approved')} disabled={sending || !reviewerName.trim() || !comment.trim()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-40">{sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}{t('Approve review')}</button></div><p className="mt-2 text-[10px] leading-relaxed text-slate-500">{t('Review does not publish the campaign. The owner decides when to mark it ready and schedule it.')}</p></section>
              </aside>
            </div>
          </>
          : <div className="rounded-xl border border-rose-400/20 p-4 text-sm text-rose-200">{t('Campaign review is temporarily unavailable. Please try again.')}</div>}
    </div>
  </main>;
}
