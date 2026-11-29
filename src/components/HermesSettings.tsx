import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, LoaderCircle, RefreshCw, Server, Trash2 } from 'lucide-react';
import { getHermesAdminSettings, saveHermesAdminSettings, testHermesAdminSettings, type HermesAdminSettings } from '../services/hermesSettings';

export function HermesSettings() {
  const { t: __bsT } = useLocale();
  const [settings, setSettings] = useState<HermesAdminSettings>({ baseUrl: 'https://hermes.novaglutensiz.com/v1', model: 'gpt-5.6-luna', keyConfigured: false });
  const [apiKey, setApiKey] = useState('');
  const [keyVisible, setKeyVisible] = useState(false);
  const [busy, setBusy] = useState<'load' | 'save' | 'test' | 'clear' | null>('load');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void getHermesAdminSettings().then(value => { if (active) setSettings(value); })
      .catch(reason => { if (active) setError((reason as Error).message); })
      .finally(() => { if (active) setBusy(null); });
    return () => { active = false; };
  }, []);

  const save = async (clearKey = false) => {
    if (busy) return;
    setBusy(clearKey ? 'clear' : 'save'); setError(''); setMessage(''); setAvailableModels([]);
    try {
      const next = await saveHermesAdminSettings({ baseUrl: settings.baseUrl, model: settings.model, apiKey: apiKey.trim() || undefined, ...(clearKey ? { clearKey: true } : {}) });
      setSettings(next); setApiKey(''); window.dispatchEvent(new Event('banana-provider-routes-changed')); setMessage(clearKey ? 'Hermes API key removed.' : 'Hermes settings saved securely.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(null); }
  };
  const test = async () => {
    if (busy) return;
    setBusy('test'); setError(''); setMessage(''); setAvailableModels([]);
    try {
      const result = await testHermesAdminSettings();
      setAvailableModels(result.models);
      setMessage(result.modelAvailable ? `Connected. ${result.model} is listed by Hermes.` : `Connected, but ${result.model} is not in the returned model list. The model may still be accepted as an alias.`);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(null); }
  };

  return <section className="mb-7 rounded-xl border border-violet-500/20 bg-violet-500/[0.04] p-4" aria-labelledby="hermes-settings-title">
    <div className="mb-4 flex items-start gap-3">
      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300"><Server className="h-4 w-4" /></div>
      <div><h3 id="hermes-settings-title" className="text-sm font-semibold text-white">{__bsT("Hermes image provider")}</h3>
        <p className="mt-1 text-xs leading-relaxed text-gray-400">{__bsT("Configure the shared OpenAI-compatible gateway. The API key is encrypted at rest and never returned to the browser. Model ID can be changed at any time.")}</p></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs text-gray-400">{__bsT("Base URL")}<input value={settings.baseUrl} onChange={event => setSettings(current => ({ ...current, baseUrl: event.target.value }))} spellCheck={false} autoCapitalize="none" autoCorrect="off" className="mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2.5 text-sm text-white focus:border-violet-400 focus:outline-none" placeholder={__bsT("https://hermes.novaglutensiz.com/v1")} />
      </label>
      <label className="text-xs text-gray-400">{__bsT("Image model ID")}<input value={settings.model} onChange={event => setSettings(current => ({ ...current, model: event.target.value }))} spellCheck={false} autoCapitalize="none" autoCorrect="off" className="mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2.5 text-sm text-white focus:border-violet-400 focus:outline-none" placeholder={__bsT("gpt-5.6-luna")} />
      </label>
    </div>
    <label className="mt-3 block text-xs text-gray-400">{__bsT("Hermes gateway API key")}<div className="relative mt-1.5">
        <input value={apiKey} onChange={event => setApiKey(event.target.value)} type={keyVisible ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} className="w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2.5 pr-10 text-sm text-white focus:border-violet-400 focus:outline-none" placeholder={settings.keyConfigured ? __bsT("Saved securely · enter a new key to replace") : __bsT("Paste API_SERVER_KEY value")} />
        <button type="button" onClick={() => setKeyVisible(current => !current)} aria-label={keyVisible ? __bsT("Hide API key") : __bsT("Show API key")} className="absolute right-2 top-2.5 p-1 text-gray-500 hover:text-white">{keyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
      </div>
    </label>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void save()} disabled={busy !== null || !settings.baseUrl.trim() || !settings.model.trim()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-violet-600 px-3 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-40">{busy === 'save' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{__bsT("Save settings")}</button>
      <button type="button" onClick={() => void test()} disabled={busy !== null || !settings.keyConfigured} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-700 px-3 text-xs font-medium text-gray-200 hover:bg-white/5 disabled:opacity-40">{busy === 'test' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{__bsT("Test connection")}</button>
      {settings.keyConfigured && <button type="button" onClick={() => void save(true)} disabled={busy !== null} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-900/50 px-3 text-xs text-red-300 hover:bg-red-950/40 disabled:opacity-40">{busy === 'clear' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{__bsT("Remove key")}</button>}
      {busy === 'load' && <span role="status" className="text-xs text-gray-500">{__bsT("Loading Hermes settings…")}</span>}
    </div>
    {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
    {message && <p role="status" className="mt-3 text-xs text-emerald-300">{message}</p>}
    {availableModels.length > 0 && <p className="mt-2 break-words text-[11px] text-gray-500">{__bsT("Models returned:") + " "}{availableModels.join(', ')}</p>}
  </section>;
}
