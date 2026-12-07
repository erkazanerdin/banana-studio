import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, Bookmark, CalendarClock, CalendarDays, Check, Clipboard, Copy, ExternalLink, Heart, Image as ImageIcon, Instagram, Link as LinkIcon, Loader2, MessageCircle, Package, RefreshCw, Save, Search, Send, Sparkles, Trash2, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import { createCampaignPlan, regenerateCampaignDay, regenerateCampaignField, type CampaignDay, type CampaignDraftStatus, type CampaignFormat, type CampaignPlan, type CampaignPreviewMedia, type CampaignRewriteField } from '../services/campaignPlanner';
import { deleteCampaignDraft, listCampaignDrafts, saveCampaignDraft, type CampaignDraft } from '../services/campaignDrafts';
import { createMetaPublishCampaignJobs, listMetaAccounts, type MetaInstagramAccount, type MetaPublishJob } from '../services/metaAccounts';
import { loadNovaProductCatalog, type NovaCatalogProduct } from '../services/productCatalog';
import { manageCampaignReview, type CampaignReviewLink } from '../services/campaignReviews';

const STORAGE_PREFIX = 'banana-studio-campaign-draft:';
const FORMATS: CampaignFormat[] = ['text', 'image', 'carousel', 'story', 'reel'];
const localDateValue = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const localDateOffset = (value: string, days: number) => { const date = new Date(`${value}T12:00:00`); date.setDate(date.getDate() + days); return localDateValue(date); };
const defaultCampaignDate = () => { const date = new Date(); date.setDate(date.getDate() + 1); return localDateValue(date); };

export function CampaignPlannerDialog({ open, onClose, onUseVisualPrompt, storageKey, images, initialDraftId, onInitialDraftOpened }: {
  open: boolean; onClose: () => void; onUseVisualPrompt: (prompt: string) => void; storageKey: string; images: CampaignPreviewMedia[]; initialDraftId?: string; onInitialDraftOpened?: () => void;
}) {
  const { t: __bsT } = useLocale();
  const { t, language } = useLocale();
  const [brief, setBrief] = useState('Çölyak ve glutensiz yaşam konusu ile ilgili hesabımda her gün paylaşım yapabileceğim içerikler üret.');
  const [platform, setPlatform] = useState('Instagram');
  const [audience, setAudience] = useState('');
  const [voice, setVoice] = useState('');
  const [useProductCatalog, setUseProductCatalog] = useState(true);
  const [catalogProducts, setCatalogProducts] = useState<NovaCatalogProduct[]>([]);
  const [catalogRefreshedAt, setCatalogRefreshedAt] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [dayCount, setDayCount] = useState(7);
  const [plan, setPlan] = useState<CampaignPlan | null>(null);
  const [campaignTitle, setCampaignTitle] = useState('');
  const [showMobileSetup, setShowMobileSetup] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(true);
  const [selectedDay, setSelectedDay] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [hydratedStorageId, setHydratedStorageId] = useState('');
  const [loadedMediaRatio, setLoadedMediaRatio] = useState<string | undefined>();
  const [savedDrafts, setSavedDrafts] = useState<CampaignDraft[]>([]);
  const [savedDraftId, setSavedDraftId] = useState('');
  const [savedDraftSearch, setSavedDraftSearch] = useState('');
  const [isSavedCampaignPickerOpen, setIsSavedCampaignPickerOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState<CampaignDraftStatus>('draft');
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isReviewDialogOpen, setIsReviewDialogOpen] = useState(false);
  const [reviewLink, setReviewLink] = useState<CampaignReviewLink | null>(null);
  const [isReviewBusy, setIsReviewBusy] = useState(false);
  const [reviewCopied, setReviewCopied] = useState(false);
  const [deletingDraftId, setDeletingDraftId] = useState('');
  const [rewriting, setRewriting] = useState<string | null>(null);
  const [instagramAccounts, setInstagramAccounts] = useState<MetaInstagramAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [campaignStartDate, setCampaignStartDate] = useState(defaultCampaignDate);
  const [campaignPublishTime, setCampaignPublishTime] = useState('10:00');
  const [dayPublishTimes, setDayPublishTimes] = useState<Record<number, { date: string; time: string }>>({});
  const [scheduledDayNumbers, setScheduledDayNumbers] = useState<number[]>([]);
  const [isSchedulingDay, setIsSchedulingDay] = useState(false);
  const [isSchedulingCampaign, setIsSchedulingCampaign] = useState(false);
  const [scheduledCampaignCount, setScheduledCampaignCount] = useState(0);
  const storageId = useMemo(() => `${STORAGE_PREFIX}${storageKey}`, [storageKey]);

  useEffect(() => {
    if (!open) return;
    try {
      const saved = sessionStorage.getItem(storageId);
      if (!saved) { setHydratedStorageId(storageId); return; }
      const draft = JSON.parse(saved);
      if (typeof draft.brief === 'string') setBrief(draft.brief);
      if (typeof draft.platform === 'string') setPlatform(draft.platform);
      if (typeof draft.audience === 'string') setAudience(draft.audience);
      if (typeof draft.voice === 'string') setVoice(draft.voice);
      if ([3, 5, 7, 14].includes(draft.dayCount)) setDayCount(draft.dayCount);
      if (draft.plan?.days?.length) { setPlan(draft.plan); setSelectedDay(0); }
    } catch { /* Ignore an incomplete session draft. */ }
    finally { setHydratedStorageId(storageId); }
  }, [open, storageId]);

  useEffect(() => {
    if (!open || hydratedStorageId !== storageId) return;
    try { sessionStorage.setItem(storageId, JSON.stringify({ brief, platform, audience, voice, dayCount, plan })); } catch { /* Draft remains available until this dialog closes. */ }
  }, [open, storageId, hydratedStorageId, brief, platform, audience, voice, dayCount, plan]);

  useEffect(() => {
    if (!open) return;
    setIsLoadingDrafts(true);
    setDraftsLoaded(false);
    void listCampaignDrafts(storageKey).then(setSavedDrafts).catch(cause => setError(cause instanceof Error ? cause.message : t('Saved campaigns could not be loaded.'))).finally(() => { setIsLoadingDrafts(false); setDraftsLoaded(true); });
  }, [open, storageKey, t]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void listMetaAccounts().then(accounts => {
      if (!active) return;
      const available = accounts.filter(account => account.permissions?.includes('instagram_business_content_publish'));
      setInstagramAccounts(available);
      setSelectedAccountIds(current => current.filter(id => available.some(account => account.id === id)).length
        ? current.filter(id => available.some(account => account.id === id))
        : available.slice(0, 1).map(account => account.id));
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : t('Instagram accounts could not be loaded.')); });
    return () => { active = false; };
  }, [open, t]);

  useEffect(() => {
    if (!open || !plan || !images.length) return;
    setPlan(current => {
      if (!current) return current;
      let changed = false;
      const days = current.days.map(day => {
        if (day.previewMediaId) return day;
        const prompt = day.visualPrompt.trim();
        const match = images.find(image => image.prompt.trim() === prompt || image.originalPrompt?.trim() === prompt);
        if (!match) return day;
        changed = true;
        return { ...day, previewMediaId: match.id };
      });
      return changed ? { ...current, days } : current;
    });
  }, [open, plan, images]);

  useEffect(() => {
    if (!open) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isGenerating) return;
      if (isSavedCampaignPickerOpen) setIsSavedCampaignPickerOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [open, isGenerating, isSavedCampaignPickerOpen, onClose]);

  const selected = plan?.days[selectedDay];
  const previewMedia = selected?.previewMediaId ? images.find(image => image.id === selected.previewMediaId) : undefined;
  const filteredDrafts = savedDrafts.filter(draft => `${draft.title} ${draft.brief} ${draft.status}`.toLocaleLowerCase(language === 'tr' ? 'tr-TR' : 'en-US').includes(savedDraftSearch.trim().toLocaleLowerCase(language === 'tr' ? 'tr-TR' : 'en-US')));
  const campaignProducts = useMemo(() => {
    const merged = new Map<number, NovaCatalogProduct>();
    for (const product of plan?.productSources || []) merged.set(product.id, product);
    for (const product of catalogProducts) merged.set(product.id, product);
    return [...merged.values()];
  }, [catalogProducts, plan?.productSources]);
  const catalogCategories = useMemo(() => [...new Set<string>(catalogProducts.flatMap(product => product.categories))].sort((a, b) => a.localeCompare(b, language === 'tr' ? 'tr-TR' : 'en-US')), [catalogProducts, language]);
  const visibleCatalogProducts = useMemo(() => catalogProducts.filter(product => !catalogCategory || product.categories.includes(catalogCategory)), [catalogProducts, catalogCategory]);
  const selectedCatalogProduct = selected?.productId ? campaignProducts.find(product => product.id === selected.productId) : undefined;
  useEffect(() => { setLoadedMediaRatio(undefined); }, [previewMedia?.id]);

  const fieldClass = 'w-full rounded-xl border border-white/10 bg-[#0b1018] px-3 py-2.5 text-sm text-white outline-none placeholder:text-gray-500 focus:border-violet-400/60';
  const formatLabel = (format: CampaignFormat) => t(({ text: 'Text only', image: 'Image post', carousel: 'Carousel', story: 'Story', reel: 'Reel' } as const)[format]);
  const patchDay = (patch: Partial<CampaignDay>) => { setDraftStatus('draft'); setPlan(current => current ? ({ ...current, days: current.days.map((day, index) => index === selectedDay ? { ...day, ...patch } : day) }) : current); };
  const refreshProductCatalog = async () => {
    if (catalogLoading) return;
    setCatalogLoading(true); setCatalogError('');
    try {
      const snapshot = await loadNovaProductCatalog();
      setCatalogProducts(snapshot.products);
      setCatalogRefreshedAt(snapshot.refreshedAt);
    } catch (cause) {
      setCatalogError(cause instanceof Error ? cause.message : t('Product catalog could not be loaded.'));
    } finally { setCatalogLoading(false); }
  };
  const selectProductForDay = (value: string) => {
    const productId = value ? Number(value) : undefined;
    const product = productId ? campaignProducts.find(item => item.id === productId) : undefined;
    setDraftStatus('draft');
    setPlan(current => {
      if (!current) return current;
      const days = current.days.map((day, index) => index === selectedDay ? { ...day, ...(product ? { productId: product.id } : { productId: undefined }) } : day);
      const usedIds = new Set(days.map(day => day.productId).filter((id): id is number => typeof id === 'number'));
      const sources = new Map<number, NovaCatalogProduct>((current.productSources || []).map(item => [item.id, item]));
      if (product) sources.set(product.id, product);
      const productSources = [...sources.values()].filter(item => usedIds.has(item.id));
      return { ...current, ...(productSources.length ? { productSources } : { productSources: undefined }), days };
    });
  };
  const generate = async () => {
    if (!brief.trim() || isGenerating) return;
    setIsGenerating(true); setError('');
    try {
      let products: NovaCatalogProduct[] = [];
      let productCatalogUpdatedAt: string | undefined;
      if (useProductCatalog) {
        const stillFresh = catalogProducts.length > 0 && Date.now() - Date.parse(catalogRefreshedAt) < 10 * 60_000;
        if (stillFresh) {
          products = catalogProducts; productCatalogUpdatedAt = catalogRefreshedAt;
        } else {
          setCatalogLoading(true); setCatalogError('');
          try {
            const snapshot = await loadNovaProductCatalog();
            products = snapshot.products;
            productCatalogUpdatedAt = snapshot.refreshedAt;
            setCatalogProducts(snapshot.products); setCatalogRefreshedAt(snapshot.refreshedAt);
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : t('Product catalog could not be loaded.');
            setCatalogError(message);
            throw new Error(message);
          } finally { setCatalogLoading(false); }
        }
      }
      const result = await createCampaignPlan({ brief, platform, audience, voice, days: dayCount, language, ...(useProductCatalog ? { products, selectedProductIds, productCatalogUpdatedAt } : {}) });
      setPlan(result); setCampaignTitle(result.title); setSelectedDay(0); setSavedDraftId(''); setDraftStatus('draft'); setDayPublishTimes({}); setScheduledDayNumbers([]); setShowMobileSetup(false); setDraftStatus('draft');
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('Could not create the campaign plan.')); }
    finally { setIsGenerating(false); }
  };
  const openSavedDraft = (id: string) => {
    const draft = savedDrafts.find(item => item.id === id);
    if (!draft) return;
    setBrief(draft.brief); setPlatform(draft.platform); setAudience(draft.audience); setVoice(draft.voice); setDayCount(draft.dayCount);
    setUseProductCatalog(Boolean(draft.plan.productSources?.length)); setSelectedProductIds([...new Set(draft.plan.days.map(day => day.productId).filter((id): id is number => typeof id === 'number'))]);
    setPlan(draft.plan); setCampaignTitle(draft.title); setSelectedDay(0); setSavedDraftId(draft.id); setDraftStatus(draft.status); setDayPublishTimes({}); setScheduledDayNumbers([]); setShowMobileSetup(false); setError('');
  };
  useEffect(() => {
    if (!open || !initialDraftId || isLoadingDrafts || !draftsLoaded) return;
    const draft = savedDrafts.find(item => item.id === initialDraftId);
    if (!draft) { setError(t('Saved campaign could not be found.')); onInitialDraftOpened?.(); return; }
    openSavedDraft(draft.id);
    setIsSavedCampaignPickerOpen(false);
    onInitialDraftOpened?.();
  }, [open, initialDraftId, isLoadingDrafts, draftsLoaded, savedDrafts]);
  if (!open) return null;
  const persistDraft = async (status: CampaignDraftStatus, asCopy = false): Promise<CampaignDraft | null> => {
    if (!plan || isSavingDraft) return null;
    setIsSavingDraft(true); setError('');
    try {
      const title = campaignTitle.trim() || plan.title || brief.slice(0, 180);
      const savedTitle = asCopy ? `${title.slice(0, 172)} — ${t('Copy')}` : title;
      const draft = await saveCampaignDraft(storageKey, {
        id: asCopy || !savedDraftId ? crypto.randomUUID() : savedDraftId, title: savedTitle.slice(0, 180), status,
        brief, platform, audience, voice, dayCount, plan,
      });
      setSavedDraftId(draft.id); setCampaignTitle(draft.title); setDraftStatus(status);
      setSavedDrafts(current => [draft, ...current.filter(item => item.id !== draft.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      return draft;
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Campaign draft could not be saved.')); return null; }
    finally { setIsSavingDraft(false); }
  };
  const openReviewDialog = async () => {
    setIsReviewDialogOpen(true); setReviewCopied(false); setReviewLink(null); setError('');
    if (!savedDraftId) return;
    setIsReviewBusy(true);
    try { setReviewLink(await manageCampaignReview(savedDraftId, 'status')); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('Campaign review link could not be loaded.')); }
    finally { setIsReviewBusy(false); }
  };
  const createReviewLink = async () => {
    if (isReviewBusy || !plan) return;
    setIsReviewBusy(true); setError(''); setReviewCopied(false);
    try {
      const saved = await persistDraft(draftStatus);
      if (!saved) return;
      setReviewLink(await manageCampaignReview(saved.id, 'create'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Campaign review link could not be created.')); }
    finally { setIsReviewBusy(false); }
  };
  const revokeReviewLink = async () => {
    if (!savedDraftId || isReviewBusy) return;
    setIsReviewBusy(true); setError('');
    try { setReviewLink(await manageCampaignReview(savedDraftId, 'revoke')); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('Campaign review link could not be revoked.')); }
    finally { setIsReviewBusy(false); }
  };
  const reviewUrl = reviewLink?.active && reviewLink.token ? `${window.location.origin}/campaign-review.html#${reviewLink.token}` : '';
  const copyReviewUrl = async () => {
    try { await navigator.clipboard.writeText(reviewUrl); setReviewCopied(true); }
    catch { setError(t('Copy was blocked. Select the link and copy it manually.')); }
  };
  const removeSavedDraft = async (id: string) => {
    if (!window.confirm(t('Delete this saved campaign?'))) return;
    setDeletingDraftId(id); setError('');
    try {
      await deleteCampaignDraft(storageKey, id);
      setSavedDrafts(current => current.filter(item => item.id !== id));
      if (savedDraftId === id) { setSavedDraftId(''); setCampaignTitle(''); setDraftStatus('draft'); }
    } catch (cause) { const message = cause instanceof Error ? cause.message : ''; setError(!message || message === 'Campaign draft could not be deleted.' ? t('Campaign draft could not be deleted.') : message); }
    finally { setDeletingDraftId(''); }
  };
  const rewriteField = async (field: CampaignRewriteField) => {
    if (!plan || !selected || rewriting) return;
    setRewriting(field); setError('');
    try {
      const value = await regenerateCampaignField({ brief, platform, audience, voice, plan, day: selected, field });
      patchDay({ [field]: value });
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('AI could not rewrite this field.')); }
    finally { setRewriting(null); }
  };
  const rewriteDay = async () => {
    if (!plan || !selected || rewriting) return;
    setRewriting('day'); setError('');
    try { patchDay(await regenerateCampaignDay({ brief, platform, audience, voice, plan, day: selected })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t('AI could not rewrite this day.')); }
    finally { setRewriting(null); }
  };
  const rewriteButton = (field: CampaignRewriteField) => <button type="button" onClick={() => void rewriteField(field)} disabled={!!rewriting || isGenerating} title={t('Regenerate with AI')} aria-label={t('Regenerate with AI')} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-violet-400/20 px-2 py-1.5 text-[10px] font-medium text-violet-200 hover:bg-violet-500/10 disabled:opacity-50">{rewriting === field ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{t('Regenerate')}</button>;
  const copyCaption = async () => {
    if (!selected) return;
    const text = `${selected.headline}\n\n${selected.caption}\n\n${selected.hashtags.join(' ')}`.trim();
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError(t('Clipboard access is unavailable.')); }
  };
  const scheduleCampaign = async () => {
    if (!plan || draftStatus !== 'ready' || isSchedulingCampaign) return;
    const accountIds = selectedAccountIds.filter(id => instagramAccounts.some(account => account.id === id));
    if (!accountIds.length) { setError(t('Select at least one Instagram account with publishing access.')); return; }
    const firstPublishAt = new Date(`${campaignStartDate}T${campaignPublishTime}:00`);
    if (!Number.isFinite(firstPublishAt.getTime()) || firstPublishAt.getTime() < Date.now() + 10 * 60_000) { setError(t('Choose a first publish time at least ten minutes from now.')); return; }
    const items: Array<{ generationId: string; mediaType: MetaPublishJob['media_type']; caption: string; scheduledAt: string; headline?: string; visualPrompt?: string; mediaPrompt?: string }> = [];
    const itemsToSchedule = plan.days.map((day, index) => ({ day, index })).filter(({ day }) => !scheduledDayNumbers.includes(day.day));
    if (!itemsToSchedule.length) { setError(t('All campaign days are already in the publishing queue.')); return; }
    for (const { day, index } of itemsToSchedule) {
      const media = images.find(image => image.id === day.previewMediaId);
      if (!media) { setSelectedDay(index); setError(t('Select a generated image or video for every day before scheduling.')); return; }
      let mediaType: MetaPublishJob['media_type'];
      if (day.format === 'story') mediaType = 'STORY';
      else if (day.format === 'reel') {
        if (media.mediaType !== 'video') { setSelectedDay(index); setError(t('Reel days need a generated video.')); return; }
        mediaType = 'REEL';
      } else {
        if (media.mediaType !== 'image') { setSelectedDay(index); setError(t('Feed post days need a generated image.')); return; }
        mediaType = 'POST';
      }
      const scheduledForDay = new Date(firstPublishAt);
      scheduledForDay.setDate(scheduledForDay.getDate() + index);
      const caption = mediaType === 'STORY' ? '' : [day.headline, day.caption, day.hashtags.join(' ')].filter(Boolean).join('\n\n').slice(0, 2200);
      items.push({ generationId: media.id, mediaType, caption, scheduledAt: scheduledForDay.toISOString(), headline: day.headline, visualPrompt: day.visualPrompt, mediaPrompt: media.prompt });
    }
    setIsSchedulingCampaign(true); setError(''); setScheduledCampaignCount(0);
    try {
      await createMetaPublishCampaignJobs({ accountIds, items });
      setScheduledDayNumbers(current => [...new Set([...current, ...itemsToSchedule.map(({ day }) => day.day)])]);
      setScheduledCampaignCount(itemsToSchedule.length);
      window.dispatchEvent(new Event('banana-meta-publish-jobs-changed'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Campaign could not be scheduled.')); }
    finally { setIsSchedulingCampaign(false); }
  };
  const scheduleSelectedDay = async () => {
    if (!plan || !selected || draftStatus !== 'ready' || isSchedulingDay || isSchedulingCampaign) return;
    const accountIds = selectedAccountIds.filter(id => instagramAccounts.some(account => account.id === id));
    if (!accountIds.length) { setError(t('Select at least one Instagram account with publishing access.')); return; }
    if (scheduledDayNumbers.includes(selected.day)) { setError(t('This day is already in the publishing queue.')); return; }
    const schedule = dayPublishTimes[selected.day] || { date: localDateOffset(campaignStartDate, selectedDay), time: campaignPublishTime };
    const scheduledAt = new Date(`${schedule.date}T${schedule.time}:00`);
    if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() + 10 * 60_000) { setError(t('Choose a publish time at least ten minutes from now.')); return; }
    const media = images.find(image => image.id === selected.previewMediaId);
    if (!media) { setError(t('Select a generated image or video for this day before scheduling.')); return; }
    let mediaType: MetaPublishJob['media_type'];
    if (selected.format === 'story') mediaType = 'STORY';
    else if (selected.format === 'reel') {
      if (media.mediaType !== 'video') { setError(t('Reel days need a generated video.')); return; }
      mediaType = 'REEL';
    } else {
      if (media.mediaType !== 'image') { setError(t('Feed post days need a generated image.')); return; }
      mediaType = 'POST';
    }
    const caption = mediaType === 'STORY' ? '' : [selected.headline, selected.caption, selected.hashtags.join(' ')].filter(Boolean).join('\n\n').slice(0, 2200);
    setIsSchedulingDay(true); setError('');
    try {
      await createMetaPublishCampaignJobs({ accountIds, items: [{ generationId: media.id, mediaType, caption, scheduledAt: scheduledAt.toISOString(), headline: selected.headline, visualPrompt: selected.visualPrompt, mediaPrompt: media.prompt }] });
      setScheduledDayNumbers(current => [...new Set([...current, selected.day])]);
      setScheduledCampaignCount(1);
      window.dispatchEvent(new Event('banana-meta-publish-jobs-changed'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('Campaign could not be scheduled.')); }
    finally { setIsSchedulingDay(false); }
  };
  const selectedDaySchedule = selected ? dayPublishTimes[selected.day] || { date: localDateOffset(campaignStartDate, selectedDay), time: campaignPublishTime } : null;

  return createPortal(<>
  <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !isGenerating) onClose(); }} className="fixed inset-0 z-[12000] flex items-stretch justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-6">
    <section role="dialog" aria-modal="true" aria-labelledby="campaign-title" className="campaign-planner-dialog flex h-[100dvh] max-h-[100dvh] w-full max-w-6xl flex-col overflow-hidden rounded-none border border-white/10 bg-[#101720] shadow-2xl sm:h-auto sm:max-h-[94dvh] sm:rounded-2xl">
      <header className="campaign-planner-header sticky top-0 z-30 flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#101720] px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-500/15 text-violet-300 sm:h-10 sm:w-10"><CalendarDays className="h-5 w-5" /></span><div className="min-w-0"><h2 id="campaign-title" className="truncate font-semibold text-white">{t('Content campaign')}</h2><p className="mt-0.5 hidden text-xs text-gray-400 sm:block">{t('Turn one brief into a ready-to-edit publishing plan.')}</p></div></div>
        <button onClick={onClose} disabled={isGenerating} aria-label={t('Close')} className="rounded-lg p-2 text-gray-400 hover:bg-white/5 hover:text-white disabled:opacity-50"><X className="h-5 w-5" /></button>
      </header>
      <div className="campaign-planner-body grid min-h-0 flex-1 overflow-y-auto overscroll-contain lg:grid-cols-[330px_minmax(0,1fr)]">
        <aside className="border-b border-white/[0.08] p-3 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:p-5">
          {plan && <button type="button" onClick={() => setShowMobileSetup(value => !value)} aria-expanded={showMobileSetup} className="mb-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-left text-sm font-medium text-gray-200 lg:hidden"><span>{t('Campaign brief and settings')}</span><span className="text-xs text-violet-200">{showMobileSetup ? t('Hide') : t('Show')}</span></button>}
          <div className={`${plan && !showMobileSetup ? 'hidden lg:block' : ''} space-y-4`}>
          <label className="block text-xs font-medium text-gray-300">{t('What should this campaign achieve?')}<textarea value={brief} onChange={event => { setBrief(event.target.value); setDraftStatus('draft'); }} rows={5} maxLength={3000} className={`${fieldClass} mt-2 resize-y leading-relaxed`} placeholder={t('Describe the topic, offer, and what you want people to do.')} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-gray-300">{t('Platform')}<select value={platform} onChange={event => { setPlatform(event.target.value); setDraftStatus('draft'); }} className={`${fieldClass} mt-2`}><option>{__bsT("Instagram")}</option><option>{__bsT("TikTok")}</option><option>{__bsT("Facebook")}</option><option>{__bsT("LinkedIn")}</option><option>{t('Cross-platform')}</option></select></label>
            <label className="text-xs font-medium text-gray-300">{t('Duration')}<select value={dayCount} onChange={event => { setDayCount(Number(event.target.value)); setDraftStatus('draft'); }} className={`${fieldClass} mt-2`}>{[3, 5, 7, 14].map(value => <option key={value} value={value}>{t('{count} days').replace('{count}', String(value))}</option>)}</select></label>
          </div>
          <label className="block text-xs font-medium text-gray-300">{t('Audience (optional)')}<input value={audience} onChange={event => { setAudience(event.target.value); setDraftStatus('draft'); }} maxLength={200} className={`${fieldClass} mt-2`} placeholder={t('For example, people newly diagnosed with celiac disease')} /></label>
          <label className="block text-xs font-medium text-gray-300">{t('Brand voice (optional)')}<input value={voice} onChange={event => { setVoice(event.target.value); setDraftStatus('draft'); }} maxLength={200} className={`${fieldClass} mt-2`} placeholder={t('Warm, expert, playful…')} /></label>
          <section className="space-y-2 rounded-xl border border-violet-400/20 bg-violet-500/[0.06] p-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex min-w-0 items-center gap-2 text-xs font-medium text-gray-200"><input type="checkbox" checked={useProductCatalog} onChange={event => { setUseProductCatalog(event.target.checked); setDraftStatus('draft'); }} className="accent-violet-500" /><Package className="h-4 w-4 shrink-0 text-violet-300" />{t('Use Nova Glutensiz product catalog')}</label>
              <button type="button" onClick={() => void refreshProductCatalog()} disabled={!useProductCatalog || catalogLoading || isGenerating} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 px-2 py-1.5 text-[10px] text-gray-200 hover:bg-white/5 disabled:opacity-50" title={t('Load / refresh product catalog')}>
                {catalogLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{t('Load products')}
              </button>
            </div>
            <p className="text-[10px] leading-relaxed text-gray-400">{catalogProducts.length ? `${catalogProducts.length} ${t('products loaded')} · ${t('Catalog updated')} ${new Date(catalogRefreshedAt).toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US')}` : t('The planner can use product names, descriptions, categories, prices and stock as reference facts. Product photos are shown for your review.')}</p>
            {catalogError && <p role="alert" className="text-[10px] leading-relaxed text-rose-300">{catalogError}</p>}
            {useProductCatalog && catalogProducts.length > 0 && <>
              <label className="block text-[10px] text-gray-400">{t('Product category')}<select value={catalogCategory} onChange={event => setCatalogCategory(event.target.value)} className={`${fieldClass} mt-1 !py-2`}><option value="">{t('All categories')}</option>{catalogCategories.map(category => <option key={category} value={category}>{category}</option>)}</select></label>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-white/[0.07] bg-black/15 p-2">
                {visibleCatalogProducts.map(product => <label key={product.id} className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-white/[0.04]">
                  <input type="checkbox" checked={selectedProductIds.includes(product.id)} onChange={event => { setSelectedProductIds(current => event.target.checked ? [...new Set([...current, product.id])] : current.filter(id => id !== product.id)); setDraftStatus('draft'); }} className="mt-0.5 accent-violet-500" />
                  {product.imageUrl && <img src={product.imageUrl} alt="" loading="lazy" className="h-8 w-8 shrink-0 rounded-md bg-white/5 object-cover" />}
                  <span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-medium text-gray-200">{product.name}</span><span className="block truncate text-[9px] text-gray-500">{product.categories.join(' · ') || t('Uncategorized')}{product.price != null ? ` · ${new Intl.NumberFormat(language === 'tr' ? 'tr-TR' : 'en-US', { style: 'currency', currency: product.currency || 'TRY' }).format(product.price)}` : ''}</span></span>
                </label>)}
                {!visibleCatalogProducts.length && <p className="px-2 py-3 text-center text-[10px] text-gray-500">{t('No products in this category.')}</p>}
              </div>
              <p className="text-[9px] leading-relaxed text-gray-500">{selectedProductIds.length ? t('Selected products guide the plan; clear selections to let AI choose from the full catalog.') : t('No product selected: AI chooses relevant products from the full catalog.')}</p>
            </>}
          </section>
          <div className="rounded-xl border border-amber-400/15 bg-amber-300/[0.04] p-3 text-xs leading-relaxed text-amber-100/75">{t('Health-topic reminder: the planner avoids diagnosis and treatment promises. Check product and cross-contamination details before publishing.')}</div>
          <button onClick={generate} disabled={!brief.trim() || isGenerating || !!rewriting} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 text-sm font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">{isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{isGenerating ? t('Preparing your campaign…') : plan ? t('Create a new plan') : t('Create campaign plan')}</button>
          {error && <p role="alert" className="text-xs leading-relaxed text-rose-300">{error}</p>}
          <p className="text-[11px] leading-relaxed text-gray-500">{t('The plan is a draft. Nothing is published or scheduled automatically.')}</p>
          </div>
        </aside>
        <main className="campaign-planner-main min-h-0 p-3 pb-8 sm:p-4 lg:overflow-y-auto lg:p-6">
            <div className="mb-4 flex items-end gap-2">
            <label className="min-w-0 flex-1 text-[11px] text-gray-400">{t('Saved campaigns')}<input readOnly value={savedDrafts.find(draft => draft.id === savedDraftId)?.title || ''} placeholder={isLoadingDrafts ? t('Loading saved campaigns…') : t('Choose a saved campaign')} className={`${fieldClass} mt-1.5 !py-2 text-xs`} /></label>
            <button type="button" onClick={() => { setSavedDraftSearch(''); setIsSavedCampaignPickerOpen(true); }} aria-label={t('Search saved campaigns')} title={t('Search saved campaigns')} className="mt-5 inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-xl border border-violet-400/30 bg-violet-500/10 text-violet-200 transition hover:bg-violet-500/20"><Search className="h-4 w-4" /></button>
          </div>
          {plan && <label className="mb-5 block text-[11px] text-gray-400">{t('Campaign description (optional)')}<input value={campaignTitle} onChange={event => setCampaignTitle(event.target.value)} maxLength={180} placeholder={plan.title} className={`${fieldClass} mt-1.5 !py-2 text-xs`} /></label>}
          {!plan && <div className="grid h-full min-h-[330px] place-items-center rounded-2xl border border-dashed border-white/10 bg-white/[0.015] p-8 text-center"><div className="max-w-md"><CalendarDays className="mx-auto h-10 w-10 text-violet-300/70" /><h3 className="mt-4 text-lg font-semibold text-white">{t('A week of content, from one brief')}</h3><p className="mt-2 text-sm leading-relaxed text-gray-400">{t('The planner proposes varied daily formats, post goals, editable captions, hashtags and visual prompts. Review every day before using it.')}</p></div></div>}
          {plan && selected && <>
            <div className="mb-5 space-y-3"><div className="min-w-0"><p className="text-xs font-medium uppercase tracking-wider text-violet-300">{t('Draft campaign')}</p><h3 className="mt-1 break-words text-xl font-semibold leading-snug text-white">{plan.title}</h3><p className="mt-1 text-xs text-gray-400">{t('Audience')}: {plan.audience}</p><span className={`mt-2 inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] ${draftStatus === 'ready' ? 'border-emerald-400/20 bg-emerald-400/5 text-emerald-200' : 'border-white/10 text-gray-400'}`}>{draftStatus === 'ready' ? <BadgeCheck className="h-3 w-3" /> : <Save className="h-3 w-3" />}{t(draftStatus === 'ready' ? 'Ready to publish' : 'Draft')}</span></div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-white/10 px-3 py-1 text-xs text-gray-300">{plan.days.length} {t('days')} · {platform}</span><button type="button" onClick={() => void persistDraft('draft')} disabled={isSavingDraft || !!rewriting} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-gray-200 hover:bg-white/5 disabled:opacity-50">{isSavingDraft && draftStatus === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}{t('Save as draft')}</button><button type="button" onClick={() => void openReviewDialog()} disabled={isSavingDraft || !!rewriting} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-sky-400/25 bg-sky-400/[0.06] px-3 py-2 text-xs font-medium text-sky-100 hover:bg-sky-400/10 disabled:opacity-50"><LinkIcon className="h-3.5 w-3.5" />{t('Send for review')}</button><button type="button" onClick={() => void persistDraft('ready')} disabled={isSavingDraft || !!rewriting} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-600/90 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">{isSavingDraft && draftStatus !== 'ready' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="h-3.5 w-3.5" />}{t('Approve as ready')}</button><button type="button" onClick={() => void persistDraft(draftStatus, true)} disabled={isSavingDraft || !!rewriting} title={t('Save as a copy')} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-violet-400/30 px-3 py-2 text-xs text-violet-200 hover:bg-violet-500/10 disabled:opacity-50"><Bookmark className="h-3.5 w-3.5" />{t('Save as a copy')}</button></div></div>
            {error && <p role="alert" className="mb-4 rounded-lg border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">{error}</p>}
            {scheduledCampaignCount > 0 && <p role="status" className="mb-4 rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-xs text-emerald-200">{t('Campaign scheduled successfully.')} {scheduledCampaignCount} {t('days')} · {t('You can review or cancel every item in Posts and schedule.')}</p>}
            {platform === 'Instagram' && <section aria-label={t('Schedule campaign')} className="mb-5 space-y-3 rounded-2xl border border-fuchsia-400/20 bg-fuchsia-500/[0.04] p-4"><div className="flex items-start gap-2"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-fuchsia-200" /><div><h4 className="text-sm font-semibold text-white">{t('Schedule all campaign days')}</h4><p className="mt-1 text-[11px] leading-relaxed text-gray-400">{t('Choose the first day and time. The remaining days will be scheduled daily at the same local time. Select a generated image or video in each day preview first.')}</p></div></div>
              <fieldset className="space-y-2"><legend className="text-[11px] font-medium text-gray-300">{t('Instagram accounts')}</legend>{instagramAccounts.length ? <div className="flex flex-wrap gap-2">{instagramAccounts.map(account => <label key={account.id} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs ${selectedAccountIds.includes(account.id) ? 'border-fuchsia-400/40 bg-fuchsia-500/10 text-white' : 'border-white/10 bg-[#0b1018] text-gray-400'}`}><input type="checkbox" checked={selectedAccountIds.includes(account.id)} onChange={event => setSelectedAccountIds(current => event.target.checked ? [...current, account.id].slice(0, 20) : current.filter(id => id !== account.id))} className="accent-fuchsia-500" />@{account.username}</label>)}</div> : <p className="text-[11px] text-amber-200">{t('Connect an Instagram account with publishing access in AI settings.')}</p>}</fieldset>
              <div className="grid gap-3 sm:grid-cols-2"><label className="block text-[11px] text-gray-400">{t('First publish date')}<input type="date" value={campaignStartDate} onChange={event => setCampaignStartDate(event.target.value)} className={`${fieldClass} mt-1.5 [color-scheme:dark]`} /></label><label className="block text-[11px] text-gray-400">{t('Daily publish time')}<input type="time" value={campaignPublishTime} onChange={event => setCampaignPublishTime(event.target.value)} className={`${fieldClass} mt-1.5 [color-scheme:dark]`} /></label></div>
              <p className="text-[10px] leading-relaxed text-gray-500">{t('Text, feed and carousel days need an image and are queued as single-image posts. Reel days require a video. Story text is sent without a caption, so include any story copy in its image or video.')}</p>
              <div className="flex flex-wrap items-center gap-3"><button type="button" onClick={() => void scheduleCampaign()} disabled={isSchedulingCampaign || draftStatus !== 'ready' || !instagramAccounts.length || !selectedAccountIds.length} className="inline-flex items-center gap-2 rounded-lg bg-fuchsia-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-fuchsia-500 disabled:cursor-not-allowed disabled:opacity-50">{isSchedulingCampaign ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}{isSchedulingCampaign ? t('Scheduling campaign…') : t('Schedule all days')}</button>{draftStatus !== 'ready' && <span className="text-[10px] text-amber-200">{t('Approve this campaign before scheduling.')}</span>}</div>
            </section>}
            <div className="campaign-day-tabs mb-5 flex snap-x gap-2 overflow-x-auto pb-2">{plan.days.map((day, index) => <button key={day.day} onClick={() => { setSelectedDay(index); setCopied(false); }} aria-pressed={selectedDay === index} className={`min-h-12 min-w-24 snap-start rounded-xl border px-3 py-2 text-left transition ${selectedDay === index ? 'border-violet-400/50 bg-violet-500/15' : 'border-white/[0.08] bg-[#0b1018] hover:border-white/20'}`}><span className="block text-[10px] uppercase tracking-wide text-gray-500">{t('Day')} {day.day}{day.previewMediaId ? __bsT(" · ✓") : __bsT("")}</span><span className="mt-1 block max-w-32 truncate text-xs font-medium text-gray-200">{day.theme}</span></button>)}</div>
            {platform === 'Instagram' && selected && selectedDaySchedule && <section className="campaign-selected-day-schedule mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-white/[0.08] bg-[#0b1018] p-3" aria-label={t('Schedule selected day')}><div className="mr-auto min-w-0"><p className="text-xs font-semibold text-white">{t('Schedule selected day')} · {t('Day')} {selected.day}{scheduledDayNumbers.includes(selected.day) ? ` · ${t('Queued')}` : ''}</p><p className="mt-1 text-[10px] text-gray-500">{t('Choose an individual date and time for this day.')}</p></div><label className="text-[10px] text-gray-400">{t('Publish date')}<input type="date" value={selectedDaySchedule.date} onChange={event => setDayPublishTimes(current => ({ ...current, [selected.day]: { ...selectedDaySchedule, date: event.target.value } }))} className={`${fieldClass} mt-1 min-w-36 [color-scheme:dark]`} /></label><label className="text-[10px] text-gray-400">{t('Individual publish time')}<input type="time" value={selectedDaySchedule.time} onChange={event => setDayPublishTimes(current => ({ ...current, [selected.day]: { ...selectedDaySchedule, time: event.target.value } }))} className={`${fieldClass} mt-1 min-w-28 [color-scheme:dark]`} /></label><button type="button" onClick={() => void scheduleSelectedDay()} disabled={isSchedulingDay || isSchedulingCampaign || draftStatus !== 'ready' || !instagramAccounts.length || !selectedAccountIds.length || scheduledDayNumbers.includes(selected.day)} className="inline-flex items-center gap-2 rounded-lg border border-fuchsia-400/30 bg-fuchsia-500/15 px-3 py-2.5 text-xs font-semibold text-fuchsia-100 hover:bg-fuchsia-500/25 disabled:cursor-not-allowed disabled:opacity-50">{isSchedulingDay ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}{scheduledDayNumbers.includes(selected.day) ? t('Queued') : t('Schedule this day')}</button></section>}
            <div className="mb-4 flex justify-end"><button type="button" onClick={() => void rewriteDay()} disabled={!!rewriting || isGenerating} className="inline-flex items-center gap-2 rounded-lg border border-violet-400/25 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-100 hover:bg-violet-500/20 disabled:opacity-50">{rewriting === 'day' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{t('Regenerate this day')}</button></div>
            <button type="button" className="campaign-mobile-preview-toggle mb-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-pink-300/20 bg-pink-300/[0.05] px-3 text-left text-xs font-medium text-pink-100 xl:hidden" aria-expanded={showMobilePreview} onClick={() => setShowMobilePreview(value => !value)}><span className="inline-flex min-w-0 items-center gap-2"><Instagram className="h-4 w-4 shrink-0" />{t('Instagram preview')}</span><span className="text-[10px] text-gray-300">{showMobilePreview ? t('Hide') : t('Show')}</span></button>
            <div className={`campaign-day-editor-grid grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px] ${showMobilePreview ? 'campaign-day-editor-grid-preview' : ''}`}>
            <article className="campaign-day-fields space-y-4 rounded-2xl border border-white/[0.08] bg-[#0b1018] p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-[1fr_180px]"><label className="text-xs font-medium text-gray-400">{t('Theme')}<input value={selected.theme} onChange={event => patchDay({ theme: event.target.value })} className={`${fieldClass} mt-1.5`} /></label><label className="text-xs font-medium text-gray-400">{t('Format')}<select value={selected.format} onChange={event => patchDay({ format: event.target.value as CampaignFormat })} className={`${fieldClass} mt-1.5`}>{FORMATS.map(value => <option value={value} key={value}>{formatLabel(value)}</option>)}</select></label></div>
              {(campaignProducts.length > 0 || selected.productId) && <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><label className="text-xs font-medium text-gray-400">{t('Product focus')}<select value={selected.productId || ''} onChange={event => selectProductForDay(event.target.value)} className={`${fieldClass} mt-1.5`}><option value="">{t('No product assigned')}</option>{campaignProducts.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>{selectedCatalogProduct && <a href={selectedCatalogProduct.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/10 px-3 py-2.5 text-xs text-sky-200 hover:bg-white/5"><ExternalLink className="h-3.5 w-3.5" />{t('View product')}</a>}</div>}
              {selectedCatalogProduct && <div className="flex gap-3 rounded-xl border border-white/[0.08] bg-black/15 p-3">{selectedCatalogProduct.imageUrl && <a href={selectedCatalogProduct.url} target="_blank" rel="noopener noreferrer" className="shrink-0"><img src={selectedCatalogProduct.imageUrl} alt={selectedCatalogProduct.name} loading="lazy" className="h-20 w-20 rounded-lg bg-white/5 object-contain" /></a>}<div className="min-w-0"><p className="text-xs font-medium text-white">{selectedCatalogProduct.name}</p><p className="mt-1 text-[10px] text-gray-400">{selectedCatalogProduct.categories.join(' · ')}</p>{selectedCatalogProduct.price != null && <p className="mt-1 text-[10px] text-gray-300">{new Intl.NumberFormat(language === 'tr' ? 'tr-TR' : 'en-US', { style: 'currency', currency: selectedCatalogProduct.currency || 'TRY' }).format(selectedCatalogProduct.price)}{selectedCatalogProduct.inStock ? '' : ` · ${t('Out of stock')}`}</p>}<p className="mt-1 line-clamp-3 text-[10px] leading-relaxed text-gray-400">{selectedCatalogProduct.shortDescription || selectedCatalogProduct.description}</p></div></div>}
              <label className="block text-xs font-medium text-gray-400"><span className="flex items-center justify-between gap-2">{t('Goal')}{rewriteButton('goal')}</span><input value={selected.goal} onChange={event => patchDay({ goal: event.target.value })} className={`${fieldClass} mt-1.5`} /></label>
              <label className="block text-xs font-medium text-gray-400"><span className="flex items-center justify-between gap-2">{t('Content structure')}{rewriteButton('structure')}</span><textarea value={selected.structure} onChange={event => patchDay({ structure: event.target.value })} rows={4} className={`${fieldClass} mt-1.5 resize-y leading-relaxed`} /></label>
              <label className="block text-xs font-medium text-gray-400"><span className="flex items-center justify-between gap-2">{t('Headline')}{rewriteButton('headline')}</span><input value={selected.headline} onChange={event => patchDay({ headline: event.target.value })} className={`${fieldClass} mt-1.5`} /></label>
              <label className="block text-xs font-medium text-gray-400"><span className="flex items-center justify-between gap-2">{t('Caption')}{rewriteButton('caption')}</span><textarea value={selected.caption} onChange={event => patchDay({ caption: event.target.value })} rows={6} className={`${fieldClass} mt-1.5 resize-y leading-relaxed`} /></label>
              <label className="block text-xs font-medium text-gray-400">{t('Hashtags')}<input value={selected.hashtags.join(' ')} onChange={event => patchDay({ hashtags: event.target.value.split(/\s+/).filter(Boolean) })} className={`${fieldClass} mt-1.5`} /></label>
              <label className="block text-xs font-medium text-gray-400">{t('Visual prompt')}<textarea value={selected.visualPrompt} onChange={event => patchDay({ visualPrompt: event.target.value })} rows={4} className={`${fieldClass} mt-1.5 resize-y leading-relaxed`} /></label>
              <div className="flex flex-wrap gap-2 border-t border-white/[0.07] pt-4"><button onClick={copyCaption} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-gray-200 hover:bg-white/5">{copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Clipboard className="h-4 w-4" />}{copied ? t('Copied') : t('Copy caption')}</button><button onClick={() => onUseVisualPrompt(selected.visualPrompt)} className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 px-3 py-2 text-xs font-medium text-violet-200 hover:bg-violet-500/25"><ImageIcon className="h-4 w-4" />{t('Use prompt for an image')}</button></div>
            </article>
            <aside className={`campaign-preview-aside rounded-2xl border border-white/[0.08] bg-[#0b1018] p-4 xl:sticky xl:top-2 ${showMobilePreview ? 'campaign-preview-aside-open' : ''}`} aria-label={t('Instagram preview')}>
              <div className="mb-3 flex items-center justify-between"><h4 className="flex items-center gap-2 text-sm font-semibold text-white"><Instagram className="h-4 w-4 text-pink-300" />{t('Instagram preview')}</h4><span className="text-[10px] text-gray-500">{t('Live preview')}</span></div>
              <label className="mb-3 block text-[11px] text-gray-400">{t('Preview image')}
                <select value={selected.previewMediaId || ''} onChange={event => patchDay({ previewMediaId: event.target.value || undefined })} className={`${fieldClass} mt-1.5 !py-2`}>
                  <option value="">{t('No image selected')}</option>
                  {images.map(image => <option key={image.id} value={image.id}>{image.mediaType === 'video' ? __bsT("▶ ") : __bsT("")}{image.prompt.slice(0, 72) || image.id}</option>)}
                </select>
              </label>
              <div className="campaign-phone-frame mx-auto h-[min(68dvh,700px)] min-h-[360px] w-full max-w-[300px] rounded-[2rem] border-[5px] border-[#252c37] bg-[#070a0f] p-1.5 shadow-xl shadow-black/30 sm:min-h-[480px]">
                <div className="h-full overflow-y-auto overscroll-contain rounded-[1.45rem] border border-white/10 bg-[#141b25] [scrollbar-width:thin] [scrollbar-color:#475569_transparent]">
                <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-white/[0.06] bg-[#141b25]/95 px-3 py-2.5 backdrop-blur"><span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-amber-300 via-pink-500 to-violet-600 text-[10px] font-bold text-white">N</span><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-semibold text-white">{__bsT("@novaglutensiz")}</p><p className="text-[9px] text-gray-500">{selected.format === 'reel' ? t('Reels') : selected.format === 'story' ? t('Story') : t('Suggested for you')}</p></div><span className="text-gray-400">•••</span></div>
                <div className="relative grid w-full place-items-center overflow-hidden bg-gradient-to-br from-violet-950/40 via-[#202836] to-rose-950/30" style={{ aspectRatio: selected.format === 'story' || selected.format === 'reel' ? '9 / 16' : loadedMediaRatio || previewMedia?.aspectRatio?.replace(':', ' / ') || '1 / 1' }}>
                  {previewMedia?.mediaType === 'video' ? <video src={previewMedia.url} poster={previewMedia.thumbnailUrl} controls playsInline onLoadedMetadata={event => { const video = event.currentTarget; if (video.videoWidth && video.videoHeight) setLoadedMediaRatio(`${video.videoWidth} / ${video.videoHeight}`); }} className="h-full w-full object-contain" /> : previewMedia ? <img src={previewMedia.url} alt={selected.theme} onLoad={event => { const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight) setLoadedMediaRatio(`${image.naturalWidth} / ${image.naturalHeight}`); }} className="h-full w-full object-contain" /> : <div className="max-w-[190px] px-5 py-10 text-center"><ImageIcon className="mx-auto h-8 w-8 text-violet-300/50" /><p className="mt-2 text-[11px] leading-relaxed text-gray-400">{images.length ? t('Choose a generated image to see it here.') : t('Generated images will appear here after you create one.')}</p></div>}
                  {(selected.format === 'story' || selected.format === 'reel') && <div className="pointer-events-none absolute inset-x-3 bottom-4 rounded-lg bg-black/45 p-2 text-xs font-semibold leading-snug text-white drop-shadow">{selected.headline}</div>}
                </div>
                <div className="px-3 pb-4 pt-2"><div className="mb-2 flex items-center gap-3 text-white"><Heart className="h-4 w-4" /><MessageCircle className="h-4 w-4" /><Send className="h-4 w-4" /><Bookmark className="ml-auto h-4 w-4" /></div>
                  {selected.format !== 'story' && selected.format !== 'reel' && <><p className="text-[11px] font-semibold text-white">{selected.headline || '@novaglutensiz'}</p><p className="mt-1 whitespace-pre-wrap break-words text-[10px] leading-relaxed text-gray-200">{selected.caption}</p>{selected.hashtags.length > 0 && <p className="mt-1 break-words text-[10px] text-sky-300">{selected.hashtags.join(' ')}</p>}</>}
                  {(selected.format === 'story' || selected.format === 'reel') && <p className="whitespace-pre-wrap break-words text-[10px] leading-relaxed text-gray-200">{selected.caption} {selected.hashtags.join(' ')}</p>}
                </div>
                </div>
              </div>
              <p className="mt-3 text-[10px] leading-relaxed text-gray-500">{t('Scroll inside the phone to see the full caption. Preview updates as you edit; Instagram may render the published post differently.')}</p>
            </aside>
            </div>
          </>}
        </main>
      </div>
    </section>
  </div>
  {isSavedCampaignPickerOpen && <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setIsSavedCampaignPickerOpen(false); }} className="fixed inset-0 z-[13000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
    <section role="dialog" aria-modal="true" aria-labelledby="saved-campaigns-title" className="flex max-h-[82dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101720] shadow-2xl">
      <header className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4"><div><h2 id="saved-campaigns-title" className="text-sm font-semibold text-white">{t('Saved campaigns')}</h2><p className="mt-1 text-[11px] text-gray-500">{isLoadingDrafts ? t('Loading saved campaigns…') : `${savedDrafts.length} ${t('saved campaigns count')}`}</p></div><button type="button" onClick={() => setIsSavedCampaignPickerOpen(false)} aria-label={t('Close')} className="rounded-lg p-2 text-gray-400 hover:bg-white/5 hover:text-white"><X className="h-4 w-4" /></button></header>
      <div className="border-b border-white/[0.08] p-4"><label className="relative block"><span className="sr-only">{t('Search saved campaigns')}</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" /><input autoFocus value={savedDraftSearch} onChange={event => setSavedDraftSearch(event.target.value)} placeholder={t('Search saved campaigns')} className={`${fieldClass} !py-2.5 !pl-10`} /></label></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {isLoadingDrafts ? <div role="status" className="rounded-xl border border-dashed border-white/10 px-3 py-8 text-center text-xs text-gray-500">{t('Loading saved campaigns…')}</div> : !savedDrafts.length ? <div className="rounded-xl border border-dashed border-white/10 px-3 py-8 text-center text-xs text-gray-500">{t('No saved campaigns yet')}</div> : !filteredDrafts.length ? <div className="rounded-xl border border-dashed border-white/10 px-3 py-8 text-center text-xs text-gray-500">{t('No matching campaigns')}</div> : <div className="grid gap-2 sm:grid-cols-2">{filteredDrafts.map(draft => <div key={draft.id} className={`rounded-xl border p-3 transition ${savedDraftId === draft.id ? 'border-violet-400/40 bg-violet-500/10' : 'border-white/[0.08] bg-white/[0.02]'}`}><div className="flex items-start gap-2"><button type="button" onClick={() => { openSavedDraft(draft.id); setIsSavedCampaignPickerOpen(false); }} disabled={isSavingDraft || !!rewriting || !!deletingDraftId} aria-current={savedDraftId === draft.id ? 'true' : undefined} className="min-w-0 flex-1 text-left disabled:opacity-50"><span className="flex items-start justify-between gap-2"><span className="line-clamp-2 text-sm font-semibold leading-relaxed text-gray-100">{draft.title}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] ${draft.status === 'ready' ? 'bg-emerald-400/10 text-emerald-200' : 'bg-white/[0.07] text-gray-400'}`}>{t(draft.status === 'ready' ? 'Ready to publish' : 'Draft')}</span></span><span className="mt-2 block text-[10px] text-gray-500">{draft.dayCount} {t('days')} · {t('Updated')} {new Date(draft.updatedAt).toLocaleDateString(language === 'tr' ? 'tr-TR' : 'en-US')}</span><span className="mt-2 line-clamp-1 block text-[10px] text-gray-500">{draft.brief}</span></button><button type="button" onClick={() => void removeSavedDraft(draft.id)} disabled={!!deletingDraftId} aria-label={`${t('Delete saved campaign')}: ${draft.title}`} title={t('Delete saved campaign')} className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50">{deletingDraftId === draft.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</button></div></div>)}</div>}
      </div>
    </section>
  </div>}
  {isReviewDialogOpen && <div role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !isReviewBusy) setIsReviewDialogOpen(false); }} className="fixed inset-0 z-[14000] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
    <section role="dialog" aria-modal="true" aria-labelledby="campaign-review-link-title" className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101720] p-4 shadow-2xl sm:p-6">
      <header className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 id="campaign-review-link-title" className="flex items-center gap-2 text-base font-semibold text-white"><LinkIcon className="h-4 w-4 text-sky-300" />{t('Send campaign for review')}</h2><p className="mt-2 text-xs leading-relaxed text-gray-400">{t('Create a read-only link for a reviewer. They can inspect every day and leave feedback; this does not publish your campaign.')}</p></div><button type="button" onClick={() => setIsReviewDialogOpen(false)} disabled={isReviewBusy} aria-label={t('Close')} className="rounded-lg p-2 text-gray-400 hover:bg-white/5"><X className="h-4 w-4" /></button></header>
      {isReviewBusy && <p role="status" className="mt-4 flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />{t('Updating review link…')}</p>}
      {reviewLink?.active && reviewUrl && <>
        <div className="mt-4 flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] ${reviewLink.reviewStatus === 'approved' ? 'bg-emerald-400/10 text-emerald-200' : reviewLink.reviewStatus === 'changes_requested' ? 'bg-amber-300/10 text-amber-100' : 'bg-white/[0.06] text-gray-300'}`}>{reviewLink.reviewStatus === 'approved' ? t('Reviewer approved this campaign') : reviewLink.reviewStatus === 'changes_requested' ? t('Reviewer requested changes') : t('Waiting for review')}</span><span className="text-[10px] text-gray-500">{t('Expires')} {reviewLink.expiresAt ? new Date(reviewLink.expiresAt).toLocaleDateString(language === 'tr' ? 'tr-TR' : 'en-US') : ''}</span></div>
        {!!reviewLink.comments?.length ? <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">{reviewLink.comments.map(item => <article key={item.id} className="rounded-xl border border-white/[0.08] bg-black/20 p-3 text-xs leading-relaxed text-gray-300"><p className="mb-1 flex flex-wrap justify-between gap-2 font-semibold text-white"><span>{item.reviewer_name}{item.day ? ` · ${t('Day')} ${item.day}` : ` · ${t('Entire campaign')}`}</span><span className={item.decision === 'approved' ? 'text-emerald-300' : 'text-amber-200'}>{t(item.decision === 'approved' ? 'Reviewer approved this campaign' : 'Reviewer requested changes')}</span></p><p className="whitespace-pre-wrap break-words">{item.comment}</p><time className="mt-2 block text-[10px] text-gray-500">{new Date(item.created_at).toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US')}</time></article>)}</div> : reviewLink.reviewComment && <p className="mt-3 rounded-xl border border-white/[0.08] bg-black/20 p-3 text-xs leading-relaxed text-gray-300"><span className="mb-1 block font-semibold text-white">{reviewLink.reviewerName}{reviewLink.reviewDay ? ` · ${t('Day')} ${reviewLink.reviewDay}` : ''}</span>{reviewLink.reviewComment}</p>}
        <div className="mt-4 flex gap-2"><input aria-label={t('Campaign review URL')} readOnly value={reviewUrl} onFocus={event => event.target.select()} className={`${fieldClass} min-w-0 flex-1 !py-2 text-xs`} /><button type="button" onClick={() => void copyReviewUrl()} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500">{reviewCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{reviewCopied ? t('Copied') : t('Copy link')}</button></div>
        <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-10 items-center text-xs text-violet-200 hover:text-violet-100">{t('Open review page')}</a>
        <button type="button" onClick={() => void createReviewLink()} disabled={isReviewBusy || isSavingDraft} className="mt-3 flex min-h-10 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-gray-300 hover:bg-white/5 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />{t('Update review snapshot')}</button>
      </>}
      {(!reviewLink?.active || !reviewLink) && <button type="button" onClick={() => void createReviewLink()} disabled={isReviewBusy || isSavingDraft || !plan} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">{isReviewBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LinkIcon className="h-4 w-4" />}{t('Create review link')}</button>}
      {reviewLink?.active && <button type="button" onClick={() => void revokeReviewLink()} disabled={isReviewBusy} className="mt-3 min-h-10 rounded-lg border border-rose-400/20 px-3 text-xs text-rose-200 hover:bg-rose-400/10 disabled:opacity-50">{t('Revoke review link')}</button>}
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-400/5 p-3 text-xs text-rose-200">{error}</p>}
      <p className="mt-4 text-[10px] leading-relaxed text-gray-500">{t('Anyone with the link can review until it expires. You can revoke it at any time. Feedback is attached to this saved campaign.')}</p>
    </section>
  </div>}
  </>, document.body);
}
