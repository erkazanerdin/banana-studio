import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Instagram, KeyRound, Library, LogOut, Megaphone, PanelsTopLeft, Settings, Shield, X } from 'lucide-react';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import type { GeneratedMedia, UserProfile } from '../types';
import { postNativeAction } from '../../desktop/shared/nativeBridge';
import { WorkspaceTransfer } from './WorkspaceTransfer';
import { useLocale } from '../i18n/LocaleProvider';
import type { MetaInstagramPostDraft } from '../services/metaAccounts';

const TextModelSettings = React.lazy(() => import('./TextModelSettings').then(module => ({ default: module.TextModelSettings })));
const ProviderRoutingSettings = React.lazy(() => import('./ProviderRoutingSettings').then(module => ({ default: module.ProviderRoutingSettings })));
const ProviderKeysSettings = React.lazy(() => import('./ProviderKeysSettings').then(module => ({ default: module.ProviderKeysSettings })));
const MetaAccountsSettings = React.lazy(() => import('./MetaAccountsSettings').then(module => ({ default: module.MetaAccountsSettings })));
const MetaPublishDashboard = React.lazy(() => import('./MetaPublishDashboard').then(module => ({ default: module.MetaPublishDashboard })));
const ContentLibraryDashboard = React.lazy(() => import('./ContentLibraryDashboard').then(module => ({ default: module.ContentLibraryDashboard })));

type WorkspaceBarProps = {
  profile: UserProfile | null;
  onOpenAdmin: () => void;
  onSignOut: () => Promise<void>;
  onOpenMedia?: (id: string) => void;
  images: GeneratedMedia[];
  storageKey: string;
  onOpenInstagramDraft: (draft: MetaInstagramPostDraft) => void;
  onOpenCampaign: (id: string) => void;
  onCreateCampaign: () => void;
};

export function WorkspaceBar({ profile, onOpenAdmin, onSignOut, onOpenMedia, images, storageKey, onOpenInstagramDraft, onOpenCampaign, onCreateCampaign }: WorkspaceBarProps) {
  const { language, setLanguage, t } = useLocale();
  const local = isLocalWorkspace();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [publishingOpen, setPublishingOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryMode, setLibraryMode] = useState<'all' | 'campaigns'>('all');
  const [settingsTarget, setSettingsTarget] = useState<'provider-keys' | 'meta-accounts' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closePublishing = useCallback(() => setPublishingOpen(false), []);
  const closeLibrary = useCallback(() => setLibraryOpen(false), []);
  const openSettings = (target: typeof settingsTarget = null) => {
    setSettingsTarget(target);
    setSettingsOpen(true);
  };

  useEffect(() => {
    if (local || !new URLSearchParams(window.location.search).has('meta')) return;
    openSettings('meta-accounts');
  }, [local]);

  useEffect(() => {
    const element = dialog.current;
    if (settingsOpen && element && !element.open) element.showModal();
    if (!settingsOpen && element?.open) element.close();
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen || !dialog.current?.open) return;
    const element = dialog.current;
    let observer: MutationObserver | undefined;
    const frame = window.requestAnimationFrame(() => {
      const scrollToTarget = () => {
        if (settingsTarget) {
          const target = element.querySelector<HTMLElement>(`#${settingsTarget}`);
          if (!target) return false;
          target.scrollIntoView({ block: 'start' });
        } else {
          element.scrollTop = 0;
        }
        return true;
      };
      if (!scrollToTarget()) {
        observer = new MutationObserver(() => { if (scrollToTarget()) observer?.disconnect(); });
        observer.observe(element, { childList: true, subtree: true });
      }
    });
    return () => { window.cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [settingsOpen, settingsTarget]);

  const navButton = 'group flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] transition-colors';
  const inactive = 'text-slate-400 hover:bg-white/[0.055] hover:text-white';
  const navLabel = 'hidden truncate lg:inline';

  return <>
    <aside aria-label={t('Workspace navigation')} className="workspace-sidebar z-40 flex h-full w-[68px] shrink-0 flex-col border-r border-white/[0.07] bg-[#10151d] px-2 py-3 lg:w-[232px] lg:px-3 lg:py-4">
      <div className="workspace-brand flex min-h-12 items-center justify-center gap-3 px-1 lg:justify-start lg:px-2">
        <img src="/atomic-studio-icon-192.png" alt="" className="h-9 w-9 shrink-0 rounded-xl ring-1 ring-white/10" />
        <div className="hidden min-w-0 lg:block">
          <div className="truncate text-sm font-semibold tracking-tight text-white">Atomic Studio</div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500">{local ? t('Local workspace') : t('Creative workspace')}</div>
        </div>
      </div>

      <div className="my-5 hidden rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 lg:block">
        <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500">{t('Workspace')}</div>
        <div className="mt-1 truncate text-xs font-medium text-slate-200">{profile?.display_name || t('Your workspace')}</div>
      </div>
      <div className="workspace-mobile-divider my-4 h-px bg-white/[0.07] lg:hidden" />

      <nav className="workspace-main-nav space-y-1" aria-label={t('Main menu')}>
        <div className="mb-2 hidden px-3 pt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-600 lg:block">{t('Create and manage')}</div>
        <div aria-current="page" title={t('Studio')} className={`${navButton} bg-violet-500/[0.14] text-violet-200 ring-1 ring-inset ring-violet-400/20`}>
          <PanelsTopLeft size={17} className="shrink-0" /><span className={navLabel}>{t('Studio')}</span>
        </div>
        <button type="button" onClick={() => { setLibraryMode('all'); setLibraryOpen(true); }} title={t('Content library')} className={`${navButton} ${inactive}`}>
          <Library size={17} className="shrink-0" /><span className={navLabel}>{t('Content library')}</span>
        </button>
        <button type="button" onClick={() => { setLibraryMode('campaigns'); setLibraryOpen(true); }} title={t('Campaigns')} className={`${navButton} ${inactive}`}>
          <Megaphone size={17} className="shrink-0" /><span className={navLabel}>{t('Campaigns')}</span>
        </button>
        {!local && <button type="button" onClick={() => setPublishingOpen(true)} title={t('Publishing')} className={`${navButton} ${inactive}`}>
          <CalendarDays size={17} className="shrink-0" /><span className={navLabel}>{t('Publishing')}</span>
        </button>}
        {!local && <button type="button" onClick={() => openSettings('meta-accounts')} title={t('Instagram accounts')} className={`${navButton} ${inactive}`}>
          <Instagram size={17} className="shrink-0" /><span className={navLabel}>{t('Instagram accounts')}</span>
        </button>}
      </nav>

      <div className="workspace-preferences mt-auto space-y-1 border-t border-white/[0.07] pt-3">
        <div className="mb-2 hidden px-3 pt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-600 lg:block">{t('Preferences')}</div>
        <button type="button" onClick={() => openSettings()} title={t('AI settings')} className={`${navButton} ${inactive}`}>
          <Settings size={17} className="shrink-0" /><span className={navLabel}>{t('AI settings')}</span>
        </button>
        <button type="button" onClick={() => local ? postNativeAction('keys') : openSettings('provider-keys')} title={t('Provider keys')} className={`${navButton} ${inactive}`}>
          <KeyRound size={17} className="shrink-0" /><span className={navLabel}>{t('Provider keys')}</span>
        </button>
        {!local && profile?.role === 'admin' && <button type="button" onClick={onOpenAdmin} title={t('Workspace admin')} className={`${navButton} ${inactive}`}>
          <Shield size={17} className="shrink-0" /><span className={navLabel}>{t('Workspace admin')}</span>
        </button>}
        <div className="workspace-locale-actions flex items-center gap-2 px-1 pt-2 lg:px-2">
          <label className="sr-only" htmlFor="interface-language">{t('Interface language')}</label>
          <select data-tour="language" id="interface-language" aria-label={t('Interface language')} value={language} onChange={event => setLanguage(event.target.value as 'tr' | 'en')} className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#161b22] px-2 text-xs text-gray-300 outline-none focus:border-violet-400/50">
            <option value="tr">{t('Turkish')}</option><option value="en">{t('English')}</option>
          </select>
          {!local && <button type="button" title={t('Sign out')} aria-label={t('Sign out')} onClick={() => void onSignOut()} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-white/[0.055] hover:text-white"><LogOut size={16} /></button>}
        </div>
        <div className="hidden min-w-0 px-2 pt-1 text-[10px] text-slate-600 md:block">{t('Signed in as')} <span className="text-slate-400">{profile?.display_name || t('This computer')}</span></div>
      </div>
    </aside>

    <dialog ref={dialog} onCancel={event => { event.preventDefault(); setSettingsOpen(false); }} onClick={event => { if (event.target === event.currentTarget) setSettingsOpen(false); }} aria-labelledby="local-ai-settings" className="mobile-fullscreen-dialog max-h-[85vh] w-[calc(100%-3rem)] max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#161b22] p-0 text-white backdrop:bg-black/75">
      <section className="p-6">
        <div className="mb-6 flex items-center justify-between"><h2 id="local-ai-settings" className="text-lg font-semibold">{t('AI settings')}</h2><button autoFocus type="button" aria-label={t('Close AI settings')} onClick={() => setSettingsOpen(false)}><X size={20} /></button></div>
        {settingsOpen && <React.Suspense fallback={<p role="status" className="text-sm text-gray-400">{t('Loading AI settings…')}</p>}><TextModelSettings />{!local && <><ProviderKeysSettings /><MetaAccountsSettings isAdmin={profile?.role === 'admin'} onOpenPublishing={() => { setSettingsOpen(false); setPublishingOpen(true); }} /></>}<ProviderRoutingSettings /><WorkspaceTransfer /></React.Suspense>}
      </section>
    </dialog>
    {publishingOpen && <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[300] grid place-items-center bg-black/75 text-sm text-gray-300">{t('Loading publishing dashboard…')}</div>}><MetaPublishDashboard onClose={closePublishing} onOpenMedia={onOpenMedia ? id => { closePublishing(); onOpenMedia(id); } : undefined} images={images} isAdmin={profile?.role === 'admin'} /></React.Suspense>}
    {libraryOpen && <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[300] grid place-items-center bg-black/75 text-sm text-gray-300">{t('Loading content library…')}</div>}><ContentLibraryDashboard onClose={closeLibrary} storageKey={storageKey} images={images} initialTab={libraryMode === 'campaigns' ? 'campaigns' : 'instagram'} campaignOnly={libraryMode === 'campaigns'} onCreateCampaign={libraryMode === 'campaigns' ? () => { closeLibrary(); onCreateCampaign(); } : undefined} onOpenInstagramDraft={draft => { closeLibrary(); onOpenInstagramDraft(draft); }} onOpenCampaign={id => { closeLibrary(); onOpenCampaign(id); }} /></React.Suspense>}
  </>;
}
