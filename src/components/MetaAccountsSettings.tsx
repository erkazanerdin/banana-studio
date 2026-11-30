import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { Instagram, LoaderCircle, Trash2 } from 'lucide-react';
import { disconnectMetaAccount, listMetaAccounts, startMetaConnect, type MetaInstagramAccount } from '../services/metaAccounts';
import { MetaPublishJobsSettings } from './MetaPublishJobsSettings';
import { MetaPublishAutomationSettings } from './MetaPublishAutomationSettings';

export function MetaAccountsSettings({ onOpenPublishing }: { onOpenPublishing: () => void }) {
  const { t: __bsT } = useLocale();
  const [accounts, setAccounts] = useState<MetaInstagramAccount[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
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
  }, []);
  const connect = async () => {
    setBusy(true); setMessage('');
    try { window.location.assign(await startMetaConnect()); }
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
    <button type="button" disabled={busy} onClick={() => void connect()} className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Instagram size={16} />}{__bsT("Connect Instagram professional account")}</button>
    {message && <p role="status" className="text-xs text-gray-300">{message}</p>}
    <MetaPublishAutomationSettings accounts={accounts} accountsLoaded={accountsLoaded} />
    <MetaPublishJobsSettings onOpenDashboard={onOpenPublishing} />
  </section>;
}
