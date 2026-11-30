import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { Facebook, Instagram, LoaderCircle, Trash2 } from 'lucide-react';
import { disconnectMetaAccount, getMetaConnectOptions, listMetaAccounts, startMetaConnect, type MetaConnectOptions, type MetaConnectProvider, type MetaInstagramAccount } from '../services/metaAccounts';
import { MetaPublishJobsSettings } from './MetaPublishJobsSettings';
import { MetaPublishAutomationSettings } from './MetaPublishAutomationSettings';

export function MetaAccountsSettings({ isAdmin, onOpenPublishing }: { isAdmin: boolean; onOpenPublishing: () => void }) {
  const { t: __bsT } = useLocale();
  const [accounts, setAccounts] = useState<MetaInstagramAccount[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [connectOptions, setConnectOptions] = useState<MetaConnectOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const refresh = async () => {
    try { setAccounts(await listMetaAccounts()); }
    finally { setAccountsLoaded(true); }
  };
  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('meta');
    if (status) {
      setMessage(status === 'connected' ? 'Instagram account connected.' : status === 'denied' ? 'Instagram connection was cancelled.' : 'Instagram could not be connected. Check the Meta app setup and try again.');
      const url = new URL(window.location.href); url.searchParams.delete('meta'); history.replaceState({}, '', url);
    }
    void refresh().catch(error => setMessage((error as Error).message));
    void getMetaConnectOptions().then(setConnectOptions).catch(error => setMessage((error as Error).message));
  }, []);
  const connect = async (provider: MetaConnectProvider) => {
    setBusy(true); setMessage('');
    try { window.location.assign(await startMetaConnect(provider)); }
    catch (error) { setMessage((error as Error).message); setBusy(false); }
  };
  const disconnect = async (account: MetaInstagramAccount) => {
    setBusy(true); setMessage('');
    try { await disconnectMetaAccount(account.id); await refresh(); setMessage(`@${account.username} disconnected.`); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };
  return <section id="meta-accounts" className="space-y-4 border-t border-white/10 pt-5" aria-labelledby="meta-accounts-title">
    <div><h3 id="meta-accounts-title" className="font-semibold">{__bsT("Instagram accounts")}</h3><p className="mt-1 text-xs leading-relaxed text-gray-400">{__bsT("Connect a Business or Creator account to schedule posts, Reels and Stories. Access tokens are encrypted and kept on the server.")}</p></div>
    <div className="space-y-2">{accounts.map(account => <div key={account.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/10 p-3"><div className="min-w-0"><div className="truncate text-sm text-gray-100">@{account.username}</div><div className="mt-1 text-[11px] text-gray-500">{account.account_type} · {account.permissions?.includes('instagram_business_content_publish') ? __bsT("publishing access granted") : __bsT("reconnect to grant publishing access")} {__bsT("· token expires") + " "}{new Date(account.token_expires_at).toLocaleDateString()}</div></div><button type="button" disabled={busy} onClick={() => void disconnect(account)} aria-label={`Disconnect @${account.username}`} className="rounded-lg border border-white/10 p-2 text-gray-400 disabled:opacity-40"><Trash2 size={15} /></button></div>)}</div>
    <div className="grid gap-2 sm:grid-cols-2">
      <button type="button" disabled={busy || !connectOptions?.instagram_login} onClick={() => void connect('instagram_login')} className={`flex min-h-16 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50 ${!isAdmin || !connectOptions?.facebook_login ? 'sm:col-span-2' : ''}`}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Instagram size={16} />}{__bsT("Connect directly with Instagram")}</button>
      {isAdmin && connectOptions?.facebook_login && <button type="button" disabled={busy} onClick={() => void connect('facebook_login')} className="flex min-h-16 items-center justify-center gap-2 rounded-lg border border-blue-400/30 bg-blue-500/10 px-3 py-2.5 text-sm font-medium text-blue-100 disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Facebook size={16} />}{__bsT("Connect through a Facebook Page")}</button>}
    </div>
    <div className="grid gap-2 text-[11px] leading-relaxed text-gray-500 sm:grid-cols-2">
      <p className={!isAdmin || !connectOptions?.facebook_login ? 'sm:col-span-2' : ''}>{connectOptions?.instagram_login ? __bsT("No Facebook Page is needed. The Instagram account must be Business or Creator.") : __bsT("Direct Instagram login will be available after the app administrator finishes its Meta setup.")}</p>
      {isAdmin && connectOptions?.facebook_login && <p>{__bsT("Uses Facebook login. The professional Instagram account must be linked to a Facebook Page you can access.")}</p>}
    </div>
    {message && <p role="status" className="text-xs text-gray-300">{message}</p>}
    <MetaPublishAutomationSettings accounts={accounts} accountsLoaded={accountsLoaded} />
    <MetaPublishJobsSettings onOpenDashboard={onOpenPublishing} />
  </section>;
}
