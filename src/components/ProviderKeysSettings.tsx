import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, LoaderCircle, Trash2 } from 'lucide-react';
import { getProviderKeyStatuses, PROVIDER_KEY_LABELS, removeProviderKey, saveProviderKey, type ProviderKeyName, type ProviderKeyStatuses } from '../services/providerKeys';

const PROVIDERS = Object.keys(PROVIDER_KEY_LABELS) as ProviderKeyName[];
export function ProviderKeysSettings() {
  const { t: __bsT } = useLocale();
  const [statuses, setStatuses] = useState<ProviderKeyStatuses | null>(null);
  const [values, setValues] = useState<Partial<Record<ProviderKeyName, string>>>({});
  const [visible, setVisible] = useState<Partial<Record<ProviderKeyName, boolean>>>({});
  const [busy, setBusy] = useState<ProviderKeyName | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => { void getProviderKeyStatuses().then(setStatuses).catch(error => setMessage((error as Error).message)); }, []);
  const save = async (provider: ProviderKeyName) => {
    setBusy(provider); setMessage('');
    try { setStatuses(await saveProviderKey(provider, values[provider] || '')); setValues(current => ({ ...current, [provider]: '' })); window.dispatchEvent(new Event('banana-provider-routes-changed')); setMessage(`${PROVIDER_KEY_LABELS[provider]} ${__bsT('key saved securely.')}`); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(null); }
  };
  const remove = async (provider: ProviderKeyName) => {
    setBusy(provider); setMessage('');
    try { setStatuses(await removeProviderKey(provider)); window.dispatchEvent(new Event('banana-provider-routes-changed')); setMessage(`${PROVIDER_KEY_LABELS[provider]} ${__bsT('saved key removed.')}`); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(null); }
  };
  return <section id="provider-keys" className="space-y-4 border-t border-white/10 pt-5 scroll-mt-4" aria-labelledby="provider-keys-title">
    <div><h3 id="provider-keys-title" className="font-semibold">{__bsT("Provider keys")}</h3><p className="mt-1 text-xs leading-relaxed text-gray-400">{__bsT("Keys are encrypted before storage and used only for your account. A saved key takes priority over a workspace key. Blank fields keep the saved key.")}</p></div>
    <div className="space-y-3">{PROVIDERS.map(provider => {
      const status = statuses?.[provider];
      return <div key={provider} className="rounded-xl border border-white/10 bg-black/10 p-3">
        <div className="mb-2 flex items-center justify-between gap-2"><span className="text-sm text-gray-200">{PROVIDER_KEY_LABELS[provider]}</span><span className="text-[11px] text-gray-500">{status?.available ? status.saved ? __bsT("Personal key saved") : __bsT("Workspace key available") : status?.saved || status?.workspaceConfigured ? __bsT("Disabled by workspace") : __bsT("Not configured")}</span></div>
        <div className="flex gap-2"><div className="relative min-w-0 flex-1"><input aria-label={`${PROVIDER_KEY_LABELS[provider]} API key`} type={visible[provider] ? 'text' : 'password'} autoComplete="new-password" value={values[provider] || ''} onChange={event => setValues(current => ({ ...current, [provider]: event.target.value }))} placeholder={status?.saved ? __bsT("Saved key · enter a new key to replace") : __bsT("Paste API key")} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 pr-9 text-xs text-white placeholder:text-gray-600" /><button type="button" aria-label={visible[provider] ? __bsT("Hide key") : __bsT("Show key")} onClick={() => setVisible(current => ({ ...current, [provider]: !current[provider] }))} className="absolute right-2 top-2 text-gray-500">{visible[provider] ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
          <button type="button" disabled={busy !== null || !values[provider]?.trim()} onClick={() => void save(provider)} className="rounded-lg bg-violet-600 px-3 text-xs font-medium text-white disabled:opacity-40">{busy === provider ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />}</button>
          {status?.saved && <button type="button" disabled={busy !== null} onClick={() => void remove(provider)} aria-label={`Remove ${PROVIDER_KEY_LABELS[provider]} key`} className="rounded-lg border border-white/10 px-3 text-gray-400 disabled:opacity-40"><Trash2 size={15} /></button>}
        </div>
      </div>;
    })}</div>
    {message && <p role="status" className="text-xs text-gray-300">{message}</p>}
  </section>;
}
