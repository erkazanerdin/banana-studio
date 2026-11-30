import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Instagram, KeyRound, Library, Settings, X } from 'lucide-react';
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

export function WorkspaceBar({ profile, onOpenAdmin, onSignOut, onOpenMedia, images, storageKey, onOpenInstagramDraft, onOpenCampaign }: { profile: UserProfile | null; onOpenAdmin: () => void; onSignOut: () => Promise<void>; onOpenMedia?: (id: string) => void; images: GeneratedMedia[]; storageKey: string; onOpenInstagramDraft: (draft: MetaInstagramPostDraft) => void; onOpenCampaign: (id: string) => void }) {
  const { t: __bsT } = useLocale();
  const local = isLocalWorkspace();
  const { language, setLanguage, t } = useLocale();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [publishingOpen, setPublishingOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsTarget, setSettingsTarget] = useState<'provider-keys' | 'meta-accounts' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closePublishing = useCallback(() => setPublishingOpen(false), []);
  useEffect(() => {
    if (local || !new URLSearchParams(window.location.search).has('meta')) return;
    setSettingsTarget('meta-accounts');
    setSettingsOpen(true);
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
  return <>
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#0d1117] px-5 py-2.5 text-xs">
      <div className="flex min-w-0 items-center"><img src="/atomic-studio-icon-192.png" alt="" className="mr-2 h-6 w-6 rounded-md" /><span className="font-semibold text-white">Atomic Studio</span><span className="ml-3 truncate text-gray-500">{local ? `${t('Local workspace')} · ${t('This computer')}` : profile?.display_name || t('Your workspace')}</span></div>
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="interface-language">{t('Interface language')}</label>
        <select data-tour="language" id="interface-language" aria-label={t('Interface language')} value={language} onChange={event => setLanguage(event.target.value as 'tr' | 'en')} className="rounded-lg border border-white/[0.08] bg-[#161b22] px-2.5 py-2 text-gray-300 outline-none focus:border-violet-400/50"><option value="tr">{__bsT("TR")}</option><option value="en">{__bsT("EN")}</option></select>
        {!local && <button type="button" onClick={() => setPublishingOpen(true)} className="flex items-center gap-2 rounded-lg border border-fuchsia-400/20 bg-fuchsia-500/10 px-3 py-2 text-fuchsia-200 hover:bg-fuchsia-500/20"><Instagram size={14} /><span className="hidden sm:inline">{t('Posts and schedule')}</span></button>}
        {!local && <button type="button" onClick={() => setLibraryOpen(true)} className="flex items-center gap-2 rounded-lg border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-violet-200 hover:bg-violet-500/20"><Library size={14} /><span>{t('Content library')}</span></button>}
        <button data-tour="ai-settings" type="button" onClick={() => { setSettingsTarget(null); setSettingsOpen(true); }} className="flex items-center gap-2 rounded-lg px-3 py-2 text-gray-300 hover:bg-white/5"><Settings size={14} />{t('AI settings')}</button>
        {!local && <button type="button" onClick={() => { setSettingsTarget('provider-keys'); setSettingsOpen(true); }} className="flex items-center gap-2 rounded-lg border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-violet-300 hover:bg-violet-500/20"><KeyRound size={14} />{t('Provider keys')}</button>}
        {!local && profile?.role === 'admin' && <button type="button" onClick={onOpenAdmin} className="rounded-lg px-3 py-2 text-violet-300 hover:bg-white/5">{t('Workspace admin')}</button>}
        {!local && <button type="button" onClick={() => void onSignOut()} className="rounded-lg px-3 py-2 text-gray-400 hover:bg-white/5">{t('Sign out')}</button>}
        {local && <button type="button" onClick={() => postNativeAction('keys')} className="flex items-center gap-2 rounded-lg border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-violet-300 hover:bg-violet-500/20"><KeyRound size={14} />{t('Provider keys')}</button>}
      </div>
    </header>
    <dialog ref={dialog} onCancel={event => { event.preventDefault(); setSettingsOpen(false); }} onClick={event => { if (event.target === event.currentTarget) setSettingsOpen(false); }} aria-labelledby="local-ai-settings" className="max-h-[85vh] w-[calc(100%-3rem)] max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#161b22] p-0 text-white backdrop:bg-black/75">
      <section className="p-6">
        <div className="mb-6 flex items-center justify-between"><h2 id="local-ai-settings" className="text-lg font-semibold">{t('AI settings')}</h2><button autoFocus type="button" aria-label={t('Close AI settings')} onClick={() => setSettingsOpen(false)}><X size={20} /></button></div>
        {settingsOpen && <React.Suspense fallback={<p role="status" className="text-sm text-gray-400">{t('Loading AI settings…')}</p>}><TextModelSettings />{!local && <><ProviderKeysSettings /><MetaAccountsSettings isAdmin={profile?.role === 'admin'} onOpenPublishing={() => { setSettingsOpen(false); setPublishingOpen(true); }} /></>}<ProviderRoutingSettings /><WorkspaceTransfer /></React.Suspense>}
      </section>
    </dialog>
    {publishingOpen && <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[300] grid place-items-center bg-black/75 text-sm text-gray-300">{t('Loading publishing dashboard…')}</div>}><MetaPublishDashboard onClose={closePublishing} onOpenMedia={onOpenMedia ? id => { closePublishing(); onOpenMedia(id); } : undefined} images={images} /></React.Suspense>}
    {libraryOpen && <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[300] grid place-items-center bg-black/75 text-sm text-gray-300">{t('Loading content library…')}</div>}><ContentLibraryDashboard onClose={() => setLibraryOpen(false)} storageKey={storageKey} images={images} onOpenInstagramDraft={draft => { setLibraryOpen(false); onOpenInstagramDraft(draft); }} onOpenCampaign={id => { setLibraryOpen(false); onOpenCampaign(id); }} /></React.Suspense>}
  </>;
}
