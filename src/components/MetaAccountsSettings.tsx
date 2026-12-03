import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Facebook, Instagram, LoaderCircle, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { disconnectMetaAccount, getMetaConnectOptions, listMetaAccounts, startMetaConnect, type MetaConnectOptions, type MetaConnectProvider, type MetaInstagramAccount } from '../services/metaAccounts';
import { MetaPublishJobsSettings } from './MetaPublishJobsSettings';
import { MetaPublishAutomationSettings } from './MetaPublishAutomationSettings';

function canPublish(account: MetaInstagramAccount) {
  return Date.parse(account.token_expires_at) > Date.now()
    && account.permissions?.includes('instagram_business_content_publish');
}

export function MetaAccountsSettings({ onOpenPublishing }: { onOpenPublishing: () => void }) {
  const { t } = useLocale();
  const [accounts, setAccounts] = useState<MetaInstagramAccount[]>([]);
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
      setMessage(status === 'connected' ? 'Instagram account connected.' : status === 'insights_connected' ? 'Instagram Insights access connected.' : status === 'denied' ? 'Instagram connection was cancelled.' : 'Instagram could not be connected. Check the Meta app setup and try again.');
      const url = new URL(window.location.href); url.searchParams.delete('meta'); history.replaceState({}, '', url);
    }
    void refresh().catch(error => setMessage((error as Error).message));
    void getMetaConnectOptions().then(options => {
      setConnectOptions(options);
      setSelectedProvider(options.instagram_login ? 'instagram_login' : options.facebook_login ? 'facebook_login' : null);
    }).catch(error => setMessage((error as Error).message));
  }, []);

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
  const stepTwoDone = Boolean(selectedProvider);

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
    {message && <p role="status" className="text-xs text-gray-300">{t(message)}</p>}
    <MetaPublishAutomationSettings accounts={accounts} accountsLoaded={accountsLoaded} />
    <MetaPublishJobsSettings onOpenDashboard={onOpenPublishing} />
  </section>;
}
