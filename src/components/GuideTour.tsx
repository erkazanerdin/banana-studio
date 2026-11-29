import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Play, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';

const TOUR_STEPS = [
  { target: 'language', title: 'Choose your language', body: 'Switch the interface between Turkish and English. Your choice is saved on this device.' },
  { target: 'ai-settings', title: 'AI settings', body: 'Choose the text model and reasoning level used for Enhance, Brainstorm and other AI text tasks.' },
  { target: 'mode', title: 'Image or video', body: 'Choose what you want to create. Available models and controls change with the selected mode.' },
  { target: 'model', title: 'Choose a model', body: 'Select the model that fits your task. Aspect ratio, size, provider and available options appear beside it.' },
  { target: 'references', title: 'Add references', body: 'Attach images, video or audio to guide a generation. Use @ in the prompt to refer to an attached item.' },
  { target: 'prompt', title: 'Describe the result', body: 'Write what you want to see or change. Keep the main subject and desired result clear.' },
  { target: 'enhance', title: 'Improve your prompt', body: 'Enhance expands a short idea into a more detailed prompt for the selected model. Review it before generating.' },
  { target: 'brainstorm', title: 'Explore ideas', body: 'Brainstorm proposes image concepts and can generate a batch of visual ideas from your brief.' },
  { target: 'campaign', title: 'Plan a campaign', body: 'Create an editable multi-day content plan with captions and visual prompts. It stays a draft until you approve it.' },
  { target: 'generate', title: 'Generate', body: 'Choose model, format, size and quantity, then start generation. Cost estimates appear on the button when available.' },
  { target: 'gallery-search', title: 'Find your work', body: 'Search prompts, folders and generations in your gallery. Press Ctrl/⌘ + K or / to open search.' },
    { target: 'help', title: 'Help and shortcuts', body: 'Open the help center any time. Shortcuts include Ctrl/⌘ + Enter to generate, Ctrl/⌘ + Shift + E to Enhance, Ctrl/⌘ + Shift + S for simple Brainstorm, and C to compare selected gallery images.' },
] as const;

const TARGET = (name: string) => `[data-tour="${name}"]`;

export function GuideTour({ userId }: { userId: string | null }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(-1);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardTop, setCardTop] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const storageKey = userId ? `banana-studio-guide-tour-v1:${userId}` : null;

  const close = useCallback((completed = false) => {
    setOpen(false);
    setRect(null);
    if (storageKey) {
      try { localStorage.setItem(storageKey, completed ? 'completed' : 'dismissed'); } catch { /* storage may be unavailable */ }
    }
  }, [storageKey]);

  const begin = useCallback(() => {
    setStep(-1);
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!storageKey) return;
    try {
      if (!localStorage.getItem(storageKey)) {
        const timer = window.setTimeout(() => setOpen(true), 900);
        return () => window.clearTimeout(timer);
      }
    } catch { /* Continue without first-run persistence. */ }
  }, [storageKey]);

  useEffect(() => {
    const onStart = () => begin();
    window.addEventListener('banana-start-guide-tour', onStart);
    return () => window.removeEventListener('banana-start-guide-tour', onStart);
  }, [begin]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'ArrowRight' && step >= 0) setStep(value => Math.min(TOUR_STEPS.length - 1, value + 1));
      if (event.key === 'ArrowLeft' && step > 0) setStep(value => value - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, step, close]);

  useLayoutEffect(() => {
    if (!open || step < 0) { setRect(null); setCardTop(null); return; }
    const target = document.querySelector<HTMLElement>(TARGET(TOUR_STEPS[step].target));
    if (!target) { setRect(null); setCardTop(null); return; }
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    const update = () => {
      const bounds = target.getBoundingClientRect();
      setRect(bounds);
      const cardHeight = cardRef.current?.getBoundingClientRect().height || 270;
      const below = bounds.bottom + 16;
      const top = below + cardHeight < window.innerHeight - 16
        ? below
        : bounds.top - cardHeight - 16 > 16
          ? bounds.top - cardHeight - 16
          : Math.max(16, window.innerHeight - cardHeight - 16);
      setCardTop(top);
    };
    const frame = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [open, step]);

  useEffect(() => {
    if (!open || step < 0 || !['brainstorm', 'campaign'].includes(TOUR_STEPS[step].target)) return;
    if (document.querySelector(TARGET(TOUR_STEPS[step].target))) return;
    const timer = window.setTimeout(() => setStep(value => Math.min(TOUR_STEPS.length - 1, value + 1)), 0);
    return () => window.clearTimeout(timer);
  }, [open, step]);

  if (!open) return null;
  const intro = step < 0;
  const current = intro ? null : TOUR_STEPS[step];
  const pad = 8;
  const left = rect ? Math.max(0, rect.left - pad) : 0;
  const top = rect ? Math.max(0, rect.top - pad) : 0;
  const right = rect ? Math.min(window.innerWidth, rect.right + pad) : 0;
  const bottom = rect ? Math.min(window.innerHeight, rect.bottom + pad) : 0;
  const cardWidth = Math.min(420, window.innerWidth - 32);
  const cardLeft = rect ? Math.min(Math.max(16, rect.left + rect.width / 2 - cardWidth / 2), window.innerWidth - cardWidth - 16) : Math.max(16, (window.innerWidth - cardWidth) / 2);

  return <div className="fixed inset-0 z-[10000]" aria-label={t('Interactive app tour')}>
    {rect ? <>
      <div className="pointer-events-auto fixed bg-black/75 backdrop-blur-[1px]" style={{ left: 0, top: 0, width: '100%', height: top }} />
      <div className="pointer-events-auto fixed bg-black/75 backdrop-blur-[1px]" style={{ left: 0, top: bottom, width: '100%', height: `calc(100% - ${bottom}px)` }} />
      <div className="pointer-events-auto fixed bg-black/75 backdrop-blur-[1px]" style={{ left: 0, top, width: left, height: bottom - top }} />
      <div className="pointer-events-auto fixed bg-black/75 backdrop-blur-[1px]" style={{ left: right, top, width: `calc(100% - ${right}px)`, height: bottom - top }} />
      <div className="pointer-events-none fixed rounded-xl border-2 border-violet-300 shadow-[0_0_0_2px_rgba(139,92,246,.55),0_0_32px_rgba(139,92,246,.4)]" style={{ left, top, width: right - left, height: bottom - top }} />
    </> : <div className="pointer-events-auto fixed inset-0 bg-black/75 backdrop-blur-sm" />}
    <div ref={cardRef} role="dialog" aria-modal="true" aria-labelledby="guide-tour-title" className={`fixed max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-violet-400/30 bg-[#111720] p-5 text-white shadow-2xl ${intro ? 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2' : ''}`} style={{ width: cardWidth, ...(!intro ? { left: cardLeft, top: cardTop ?? Math.max(16, window.innerHeight - 290) } : {}) }}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-500/15 text-violet-300"><Play size={18} /></span><div><p className="text-[11px] font-semibold uppercase tracking-[.16em] text-violet-300">{intro ? t('First steps') : `${t('Step')} ${step + 1} / ${TOUR_STEPS.length}`}</p><h2 id="guide-tour-title" className="mt-1 text-lg font-bold">{intro ? t('Welcome to Atomic Studio') : t(current!.title)}</h2></div></div>
        <button type="button" aria-label={t('Close guide')} onClick={() => close()} className="rounded-lg p-1.5 text-gray-400 hover:bg-white/5 hover:text-white"><X size={18} /></button>
      </div>
      <p className="text-sm leading-6 text-gray-300">{intro ? t('Take a quick interactive tour of the main controls. You can restart it any time from the Help Center.') : t(current!.body)}</p>
      <div className="mt-5 flex items-center justify-between gap-3">
        {intro ? <button type="button" onClick={() => close()} className="rounded-lg px-3 py-2 text-sm text-gray-400 hover:text-white">{t('Maybe later')}</button> : <button type="button" disabled={step === 0} onClick={() => setStep(value => value - 1)} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-300 disabled:opacity-40"><ArrowLeft size={15} />{t('Back')}</button>}
        {intro ? <button type="button" autoFocus onClick={() => setStep(0)} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold hover:bg-violet-500"><Play size={15} />{t('Start tour')}</button> : step === TOUR_STEPS.length - 1 ? <button type="button" onClick={() => close(true)} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold hover:bg-violet-500"><Check size={16} />{t('Finish tour')}</button> : <button type="button" onClick={() => setStep(value => value + 1)} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold hover:bg-violet-500">{t('Next')}<ArrowRight size={15} /></button>}
      </div>
    </div>
  </div>;
}
