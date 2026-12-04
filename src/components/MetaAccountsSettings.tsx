import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, ExternalLink, Facebook, Instagram, LoaderCircle, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { cancelMetaFacebookPublishJob, disconnectMetaAccount, disconnectMetaFacebookPage, getMetaConnectOptions, listMetaAccounts, listMetaFacebookPages, listMetaFacebookPublishJobs, startMetaConnect, startMetaFacebookPageConnect, type MetaConnectOptions, type MetaConnectProvider, type MetaFacebookPage, type MetaFacebookPublishJob, type MetaInstagramAccount } from '../services/metaAccounts';
import { MetaPublishJobsSettings } from './MetaPublishJobsSettings';
import { MetaPublishAutomationSettings } from './MetaPublishAutomationSettings';
import { FacebookPagePublishDialog } from './FacebookPagePublishDialog';

function canPublish(account: MetaInstagramAccount) {
  return Date.parse(account.token_expires_at) > Date.now()
    && account.permissions?.includes('instagram_business_content_publish');
}

export function MetaAccountsSettings({ onOpenPublishing, isAdmin = false }: { onOpenPublishing: () => void; isAdmin?: boolean }) {
  const { t } = useLocale();
  const [accounts, setAccounts] = useState<MetaInstagramAccount[]>([]);
  const [facebookPages, setFacebookPages] = useState<MetaFacebookPage[]>([]);
  const [facebookJobs, setFacebookJobs] = useState<MetaFacebookPublishJob[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [connectOptions, setConnectOptions] = useState<MetaConnectOptions | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<MetaConnectProvider | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = async () => {
    try { setAccounts(await listMetaAccounts()); }
    finally { setAccountsLoaded(true); }
  };

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('meta');
    if (status) {
      const statusMessages: Record<string, string> = {
        connected: 'Instagram account connected.',
        insights_connected: 'Instagram Insights access connected.',
        facebook_pages_connected: 'Facebook Pages connected.',
        no_facebook_pages: 'No Facebook Page with publishing access was found.',
        facebook_pages_meta_denied: 'Meta rejected the Facebook Page authorization. Check the Facebook Login configuration and app roles in Meta Developer, then try again.',
        facebook_pages_admin_required: 'Facebook Page connection is available only to an Atomic Studio administrator.',
        facebook_pages_profile_error: 'Atomic Studio could not verify your administrator access. Try again; if it repeats, the profile role needs checking.',
        denied: 'Meta authorization was cancelled.',
      };
      setMessage(statusMessages[status] || 'Meta connection failed. Check the Meta app setup and try again.');
      const url = new URL(window.location.href); url.searchParams.delete('meta'); history.replaceState({}, '', url);
    }
    void refresh().catch(error => setMessage((error as Error).message));
    const refreshFacebook = () => {
      void listMetaFacebookPages().then(setFacebookPages).catch(error => setMessage((error as Error).message));
      void listMetaFacebookPublishJobs().then(setFacebookJobs).catch(error => setMessage((error as Error).message));
    };
    if (isAdmin) {
      refreshFacebook();
      window.addEventListener('banana-facebook-page-publish-jobs-changed', refreshFacebook);
      window.addEventListener('focus', refreshFacebook);
    }
    void getMetaConnectOptions().then(options => {
      setConnectOptions(options);
      setSelectedProvider(options.instagram_login ? 'instagram_login' : options.facebook_login ? 'facebook_login' : null);
    }).catch(error => setMessage((error as Error).message));
    return () => {
      if (isAdmin) {
        window.removeEventListener('banana-facebook-page-publish-jobs-changed', refreshFacebook);
        window.removeEventListener('focus', refreshFacebook);
      }
    };
  }, [isAdmin]);

  const connect = async (provider = selectedProvider) => {
    if (!provider) return;
    setBusy(true); setMessage('');
    try { window.location.assign(await startMetaConnect(provider)); }
    catch (error) { setMessage((error as Error).message); setBusy(false); }
  };

  const connectInsights = async (account: MetaInstagramAccount) => {
    setBusy(true); setMessage('');
    try {
      // Insights uses a separate Meta credential so the existing publishing
      // connection for this account remains untouched.
      window.location.assign(await startMetaConnect('instagram_login', true, account.id, true));
    } catch (error) { setMessage((error as Error).message); setBusy(false); }
  };

  const connectFacebookPages = async () => {
    setBusy(true); setMessage('');
    try { window.location.assign(await startMetaFacebookPageConnect()); }
    catch (error) { setMessage((error as Error).message); setBusy(false); }
  };

  const disconnectFacebookPage = async (page: MetaFacebookPage) => {
    setBusy(true); setMessage('');
    try { await disconnectMetaFacebookPage(page.id); setFacebookPages(current => current.filter(item => item.id !== page.id)); setMessage('Facebook Page disconnected.'); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };

  const cancelFacebookJob = async (job: MetaFacebookPublishJob) => {
    if (!window.confirm(t('Cancel this scheduled Facebook post?'))) return;
    setBusy(true); setMessage('');
    try { await cancelMetaFacebookPublishJob(job.id); setFacebookJobs(current => current.map(item => item.id === job.id ? { ...item, status: 'cancelled' } : item)); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };

  const refreshAccounts = async () => {
    setRefreshing(true); setMessage('');
    try { await refresh(); }
    catch (error) { setMessage((error as Error).message); }
    finally { setRefreshing(false); }
  };

  const disconnect = async (account: MetaInstagramAccount) => {
    setBusy(true); setMessage('');
    try { await disconnectMetaAccount(account.id); await refresh(); setMessage(`@${account.username} disconnected.`); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };

  const hasReadyAccount = accounts.some(canPublish);
  const canSelectInstagram = Boolean(connectOptions?.instagram_login);
  // The server computes this option using the authenticated profile role and
  // configured credentials. Keep one source of truth so a stale client role
  // cannot make the admin-only method flash and then disappear.
  const canSelectFacebook = Boolean(connectOptions?.facebook_login);
  const stepOneDone = accounts.length > 0;
  const stepTwoDone = Boolean(connectOptions && (canSelectInstagram || canSelectFacebook));

  return <section id="meta-accounts" className="space-y-4 border-t border-white/10 pt-5" aria-labelledby="meta-accounts-title">
    <div className="flex items-start justify-between gap-3">
      <div><h3 id="meta-accounts-title" className="font-semibold">{t('Instagram accounts')}</h3><p className="mt-1 text-xs leading-relaxed text-gray-400">{t('Connect a Business or Creator account to schedule posts, Reels and Stories. Access tokens are encrypted and kept on the server.')}</p></div>
      <button type="button" disabled={refreshing || !accountsLoaded} onClick={() => void refreshAccounts()} title={t('Check account connection')} aria-label={t('Check account connection')} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 text-gray-400 hover:bg-white/5 disabled:opacity-40">{refreshing ? <LoaderCircle size={15} className="animate-spin" /> : <RefreshCw size={15} />}</button>
    </div>

    <div className={`rounded-xl border p-4 ${hasReadyAccount ? 'border-emerald-400/20 bg-emerald-400/[0.04]' : 'border-violet-400/20 bg-violet-400/[0.04]'}`}>
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg ${hasReadyAccount ? 'bg-emerald-400/10 text-emerald-300' : 'bg-violet-400/10 text-violet-200'}`}>{hasReadyAccount ? <ShieldCheck size={18} /> : <Instagram size={18} />}</span>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold text-white">{hasReadyAccount ? t('Instagram is ready') : t('Connect Instagram in 3 steps')}</h4>
          <p className="mt-1 text-xs leading-relaxed text-gray-400">{hasReadyAccount ? t('At least one account is connected, has publishing permission and has a valid token.') : t('Follow these steps once. You can connect more accounts later.')}</p>
        </div>
      </div>

      <ol className="mt-4 grid gap-2 sm:grid-cols-3">
        <li className="flex gap-2 rounded-lg border border-white/[0.07] bg-black/10 p-3">
          {stepOneDone ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-300" /> : <Circle size={16} className="mt-0.5 shrink-0 text-gray-500" />}
          <span><span className="block text-xs font-medium text-gray-200">{t('1. Use a professional account')}</span><span className="mt-1 block text-[10px] leading-relaxed text-gray-500">{t('Instagram must be set to Business or Creator. A personal account cannot publish through this connection.')}</span></span>
        </li>
        <li className="flex gap-2 rounded-lg border border-white/[0.07] bg-black/10 p-3">
          {stepTwoDone ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-300" /> : <Circle size={16} className="mt-0.5 shrink-0 text-gray-500" />}
          <span><span className="block text-xs font-medium text-gray-200">{t('2. Choose how to connect')}</span><span className="mt-1 block text-[10px] leading-relaxed text-gray-500">{t('For most users, direct Instagram login is the simplest option.')}</span></span>
        </li>
        <li className="flex gap-2 rounded-lg border border-white/[0.07] bg-black/10 p-3">
          {hasReadyAccount ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-300" /> : <Circle size={16} className="mt-0.5 shrink-0 text-gray-500" />}
          <span><span className="block text-xs font-medium text-gray-200">{t('3. Approve the requested access')}</span><span className="mt-1 block text-[10px] leading-relaxed text-gray-500">{t('Review Meta’s access screen and approve the Instagram profile and publishing access requested.')}</span></span>
        </li>
      </ol>

      <details className="mt-3 rounded-lg border border-white/[0.07] bg-black/10 p-3">
        <summary className="cursor-pointer text-xs font-medium text-gray-200">{t('What should I do on Meta’s permission screen?')}</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-4 text-[11px] leading-relaxed text-gray-400">
          <li>{t('Sign in to the Facebook or Instagram account that manages the professional Instagram profile.')}</li>
          <li>{t('Choose the correct business portfolio and the Instagram account you want to connect. If Meta asks for a Page, choose the Page linked to that Instagram account.')}</li>
          <li>{t('Review the requested access, enable the requested items, then choose Continue, Save or Finish. The exact button text can vary in Meta. If unrelated access appears, stop and ask the Atomic Studio administrator to check the setup.')}</li>
          <li>{t('Return here and refresh the account list. The status will show whether publishing access is ready.')}</li>
        </ol>
        <a href="https://www.facebook.com/business/instagram/getting-started" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-violet-200 underline underline-offset-2">{t('Instagram professional account guide')}<ExternalLink size={12} /></a>
        <p className="mt-3 border-t border-white/[0.07] pt-3 text-[10px] leading-relaxed text-amber-100/80">{t('If Meta says the app itself is missing access or approval, this is an Atomic Studio administrator task. Regular users cannot fix App Review or business verification.')}</p>
      </details>

      {isAdmin && <details className="mt-3 rounded-lg border border-violet-300/15 bg-violet-300/[0.035] p-3">
        <summary className="cursor-pointer text-xs font-medium text-violet-100">{t('Administrator: prepare Meta access for users')}</summary>
        <p className="mt-2 text-[11px] leading-relaxed text-gray-400">{t('Complete these one-time app-owner steps before customers connect. This is Meta’s developer and business setup; users should not need to create a Meta app or enter this dashboard.')}</p>
        <ol className="mt-3 space-y-3">
          <li className="flex items-start gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-300/10 text-[10px] text-violet-100">1</span><span className="flex-1"><span className="block text-[11px] font-medium text-gray-200">{t('Open the Atomic Studio app in Meta for Developers')}</span><span className="block text-[10px] leading-relaxed text-gray-500">{t('Check the Instagram product, OAuth callback, app mode and basic app details.')}</span><a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] text-violet-200 underline underline-offset-2">{t('Open Meta app dashboard')}<ExternalLink size={11} /></a></span></li>
          <li className="flex items-start gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-300/10 text-[10px] text-violet-100">2</span><span className="flex-1"><span className="block text-[11px] font-medium text-gray-200">{t('Request review for the permissions the product uses')}</span><span className="block text-[10px] leading-relaxed text-gray-500">{t('In App Review, request the required access for publishing and Insights, and explain each use. Advanced Access is needed for people who are not app-role testers.')}</span><span className="mt-2 block text-[10px] leading-relaxed text-gray-400">{t('Instagram Login permissions')}: <code className="text-violet-200">instagram_business_basic</code>, <code className="text-violet-200">instagram_business_content_publish</code>; Insights adds <code className="text-violet-200">instagram_business_manage_insights</code>. {t('Facebook Page login permissions')}: <code className="text-violet-200">instagram_basic</code>, <code className="text-violet-200">instagram_content_publish</code>, <code className="text-violet-200">pages_read_engagement</code>, <code className="text-violet-200">pages_show_list</code>, <code className="text-violet-200">business_management</code>. {t('Facebook Page publishing additionally needs')} <code className="text-violet-200">pages_manage_posts</code>. {t('Do not request messaging or comment permissions for this connection flow.')}</span><a href="https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction/" target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] text-violet-200 underline underline-offset-2">{t('Meta App Review instructions')}<ExternalLink size={11} /></a></span></li>
          <li className="flex items-start gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-violet-300/10 text-[10px] text-violet-100">3</span><span className="flex-1"><span className="block text-[11px] font-medium text-gray-200">{t('Complete business and technology-provider checks if Meta requires them')}</span><span className="block text-[10px] leading-relaxed text-gray-500">{t('Meta may require business verification and Tech Provider verification when the app serves other businesses. These are separate from the user’s account consent.')}</span><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1"><a href="https://business.facebook.com/settings/security" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] text-violet-200 underline underline-offset-2">{t('Open Business Security Center')}<ExternalLink size={11} /></a><a href="https://developers.facebook.com/docs/development/release/tech-providers/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] text-violet-200 underline underline-offset-2">{t('Tech Provider requirements')}<ExternalLink size={11} /></a></div></span></li>
        </ol>
        <p className="mt-3 border-t border-white/[0.07] pt-3 text-[10px] leading-relaxed text-gray-500">{t('Meta controls review decisions and may move dashboard sections. If a link opens a general dashboard, use the step name shown above to find the matching section.')}</p>
      </details>}

      {hasReadyAccount && <button type="button" aria-expanded={addAccountOpen} onClick={() => setAddAccountOpen(open => !open)} className="mt-4 rounded-lg border border-emerald-300/20 px-3 py-2 text-xs font-medium text-emerald-100 hover:bg-emerald-300/[0.06]">{addAccountOpen ? t('Hide connection options') : t('Connect another Instagram account')}</button>}
      {(!hasReadyAccount || addAccountOpen) && <div className="mt-3 space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          {canSelectInstagram && <button type="button" aria-pressed={selectedProvider === 'instagram_login'} disabled={busy} onClick={() => setSelectedProvider('instagram_login')} className={`flex min-h-[76px] items-start gap-3 rounded-lg border p-3 text-left transition-colors ${selectedProvider === 'instagram_login' ? 'border-violet-400/50 bg-violet-400/10' : 'border-white/10 bg-black/10 hover:bg-white/[0.04]'}`}><Instagram size={17} className="mt-0.5 shrink-0 text-fuchsia-300" /><span><span className="block text-xs font-semibold text-gray-100">{t('Connect directly with Instagram')}</span><span className="mt-1 block text-[10px] leading-relaxed text-gray-400">{t('No Facebook Page is needed. The Instagram account must be Business or Creator.')}</span></span></button>}
          {canSelectFacebook && <button type="button" aria-pressed={selectedProvider === 'facebook_login'} disabled={busy} onClick={() => setSelectedProvider('facebook_login')} className={`flex min-h-[76px] items-start gap-3 rounded-lg border p-3 text-left transition-colors ${selectedProvider === 'facebook_login' ? 'border-blue-400/50 bg-blue-400/10' : 'border-white/10 bg-black/10 hover:bg-white/[0.04]'}`}><Facebook size={17} className="mt-0.5 shrink-0 text-blue-300" /><span><span className="block text-xs font-semibold text-gray-100">{t('Connect through a Facebook Page')}</span><span className="mt-1 block text-[10px] leading-relaxed text-gray-400">{t('The professional Instagram account must be linked to a Facebook Page you can access.')}</span></span></button>}
        </div>
        {connectOptions && !canSelectInstagram && <p className="flex gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] p-3 text-[11px] leading-relaxed text-amber-100"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{t('Direct Instagram login is not configured yet. Ask the Atomic Studio administrator to finish Meta setup.')}</p>}
        {selectedProvider && <button type="button" disabled={busy || !accountsLoaded} onClick={() => void connect()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <>{t('Continue to Meta authorization')}<ArrowRight size={15} /></>}</button>}
      </div>}
    </div>

    {accounts.length > 0 && <div className="space-y-2">
      {accounts.map(account => {
        const ready = canPublish(account);
        const tokenValid = Date.parse(account.token_expires_at) > Date.now();
        return <div key={account.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/10 p-3">
          <div className="min-w-0"><div className="flex items-center gap-2"><span className="truncate text-sm text-gray-100">@{account.username}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] ${ready ? 'bg-emerald-400/10 text-emerald-200' : 'bg-amber-400/10 text-amber-100'}`}>{ready ? t('Ready to publish') : t('Needs attention')}</span></div><div className="mt-1 text-[11px] text-gray-500">{account.account_type} · {account.auth_method ? t(account.auth_method === 'facebook_login' ? 'Facebook Login' : 'Instagram Login') : t('Connection method unknown')} · {ready ? t('Publishing permission active') : !tokenValid ? t('Reconnect to renew access') : t('Reconnect to grant publishing permission')} · {t('Token expires')} {new Date(account.token_expires_at).toLocaleDateString()}</div></div>
          <div className="flex shrink-0 items-center gap-2"><button type="button" disabled={busy} onClick={() => void connectInsights(account)} className="rounded-lg border border-violet-400/20 px-2.5 py-2 text-[10px] text-violet-200 disabled:opacity-40">{t('Enable Insights access')}</button>{!ready && <button type="button" disabled={busy} onClick={() => void connect(account.auth_method === 'facebook_login' ? 'facebook_login' : 'instagram_login')} className="rounded-lg border border-violet-400/20 px-2.5 py-2 text-[10px] text-violet-200 disabled:opacity-40">{t('Reconnect')}</button>}<button type="button" disabled={busy} onClick={() => void disconnect(account)} aria-label={`${t('Disconnect')} @${account.username}`} className="rounded-lg border border-white/10 p-2 text-gray-400 disabled:opacity-40"><Trash2 size={15} /></button></div>
        </div>;
      })}
    </div>}
    {isAdmin && <div className="space-y-3 rounded-xl border border-blue-400/20 bg-blue-400/[0.035] p-4">
      <div className="flex items-start justify-between gap-3"><div><h4 className="flex items-center gap-2 text-sm font-semibold text-blue-100"><Facebook size={15} />{t('Facebook Pages')}</h4><p className="mt-1 text-[11px] leading-relaxed text-gray-400">{t('Admin-only connection for Facebook Page publishing. Instagram connections remain separate.')}</p><p className="mt-1 text-[10px] leading-relaxed text-blue-200/70">{t('Publish image posts now or schedule them from a gallery image.')}</p></div>{connectOptions?.facebook_page ? <button type="button" disabled={busy} onClick={() => void connectFacebookPages()} className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : t('Connect Facebook Page')}</button> : <span className="max-w-48 text-right text-[10px] leading-relaxed text-amber-200">{t('Facebook Page connection is not configured on the server.')}</span>}</div>
      {facebookPages.length > 0 ? <div className="space-y-2">{facebookPages.map(page => <div key={page.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/10 px-3 py-2.5"><div className="min-w-0"><p className="truncate text-xs font-medium text-gray-100">{page.page_name}</p><p className="mt-1 text-[10px] text-gray-500">{page.permissions.includes('pages_manage_posts') ? t('Facebook Page publishing access granted') : t('Reconnect to grant publishing permission')} · {t('Token expires')} {new Date(page.token_expires_at).toLocaleDateString()}</p></div><button type="button" disabled={busy} onClick={() => void disconnectFacebookPage(page)} aria-label={`${t('Disconnect')} ${page.page_name}`} title={t('Disconnect')} className="rounded-lg border border-white/10 p-2 text-gray-400 hover:text-rose-300 disabled:opacity-50"><Trash2 size={14} /></button></div>)}</div> : <p className="text-[10px] leading-relaxed text-gray-500">{t('No Facebook Pages connected yet.')}</p>}
      {facebookPages.some(page => page.permissions.includes('pages_manage_posts')) && <FacebookPagePublishDialog />}
      {facebookJobs.length > 0 && <div className="space-y-2 border-t border-white/10 pt-3"><h5 className="text-xs font-semibold text-gray-200">{t('Facebook Page publishing history')}</h5>{facebookJobs.map(job => <div key={job.id} className="flex gap-3 rounded-lg border border-white/10 bg-black/10 p-2.5">{job.media_url && <img src={job.media_url} alt="" className="h-14 w-14 rounded-md object-cover" />}<div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="truncate text-[11px] font-medium text-gray-100">{job.page_name}</span><span className={`rounded-full px-2 py-0.5 text-[9px] ${job.status === 'completed' ? 'bg-emerald-400/10 text-emerald-200' : job.status === 'failed' ? 'bg-rose-400/10 text-rose-200' : job.status === 'cancelled' ? 'bg-white/5 text-gray-400' : 'bg-blue-400/10 text-blue-200'}`}>{t(job.status === 'scheduled' ? 'Scheduled' : job.status === 'processing' ? 'Publishing' : job.status === 'completed' ? 'Published' : job.status === 'failed' ? 'Failed' : 'Cancelled')}</span></div><p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-[10px] text-gray-400">{job.caption || t('Image post')}</p><p className="mt-1 text-[9px] text-gray-500">{new Date(job.scheduled_at).toLocaleString()}</p>{job.error && <p className="mt-1 text-[10px] text-rose-200">{job.error}</p>}</div>{job.status === 'scheduled' && <button type="button" disabled={busy} onClick={() => void cancelFacebookJob(job)} className="self-start rounded border border-white/10 px-2 py-1 text-[9px] text-gray-300 disabled:opacity-50">{t('Cancel')}</button>}</div>)}</div>}
    </div>}
    {message && <p role="status" className="text-xs text-gray-300">{t(message)}</p>}
    <MetaPublishAutomationSettings accounts={accounts} accountsLoaded={accountsLoaded} />
    <MetaPublishJobsSettings onOpenDashboard={onOpenPublishing} />
  </section>;
}
