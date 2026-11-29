import { useLocale } from '../i18n/LocaleProvider';
import React, { useEffect, useState } from 'react';
import { Bot, LoaderCircle } from 'lucide-react';
import { getMetaPublishAutomation, saveMetaPublishAutomation, type MetaInstagramAccount, type MetaPublishAutomation } from '../services/metaAccounts';

const emptyRule = (account_id: string): MetaPublishAutomation => ({
  account_id, enabled: false, image_media_type: null, video_media_type: null, delay_minutes: 15, caption_template: '',
});

export function MetaPublishAutomationSettings({ accounts, accountsLoaded }: { accounts: MetaInstagramAccount[]; accountsLoaded: boolean }) {
  const { t: __bsT } = useLocale();
  const [settings, setSettings] = useState<MetaPublishAutomation[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const availableAccounts = accounts.filter(account => account.permissions?.includes('instagram_business_content_publish'));
  const invalidRules = availableAccounts.filter(account => {
    const rule = settings.find(item => item.account_id === account.id);
    return rule?.enabled && !rule.image_media_type && !rule.video_media_type;
  });

  useEffect(() => {
    let active = true;
    void getMetaPublishAutomation().then(value => {
      if (active) { setSettings(value); setLoaded(true); }
    }).catch(reason => {
      if (active) { setError((reason as Error).message); setLoaded(true); }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!loaded || !accountsLoaded) return;
    setSettings(previous => availableAccounts.map(account => previous.find(rule => rule.account_id === account.id) || emptyRule(account.id)));
  }, [accounts, accountsLoaded, loaded]);

  const update = (accountId: string, patch: Partial<MetaPublishAutomation>) => {
    setSettings(previous => previous.map(rule => rule.account_id === accountId ? { ...rule, ...patch } : rule));
    setError(''); setMessage('');
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage(''); setError('');
    try {
      const saved = await saveMetaPublishAutomation(settings);
      setSettings(availableAccounts.map(account => saved.find(rule => rule.account_id === account.id) || emptyRule(account.id)));
      const enabledCount = saved.filter(rule => rule.enabled).length;
      setMessage(enabledCount ? `Automatic publishing is on for ${enabledCount} account${enabledCount === 1 ? '' : 's'}.` : 'Automatic publishing settings saved and disabled.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };

  return <form onSubmit={event => void save(event)} className="space-y-3 rounded-xl border border-violet-400/15 bg-violet-500/[0.04] p-4">
    <div className="flex items-start gap-2.5"><Bot className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" /><div><h4 className="text-sm font-semibold text-gray-100">{__bsT("Automatic publishing")}</h4><p className="mt-1 text-[11px] leading-relaxed text-gray-400">{__bsT("Set a separate format, delay and caption for each Instagram account. New completed generations enter the selected account queues after the delay, leaving time to cancel them. Existing gallery items are not queued.")}</p></div></div>
    {!availableAccounts.length && <p className="text-xs text-gray-400">{__bsT("Connect an Instagram professional account with publishing permission to configure automatic publishing.")}</p>}
    <div className="space-y-3">
      {availableAccounts.map(account => {
        const rule = settings.find(item => item.account_id === account.id) || emptyRule(account.id);
        const hasCaptionTarget = rule.image_media_type === 'POST' || rule.video_media_type === 'REEL';
        return <fieldset key={account.id} disabled={!loaded || busy} className="space-y-3 rounded-lg border border-white/10 bg-black/10 p-3 disabled:opacity-60">
          <legend className="px-1 text-xs font-semibold text-gray-200">@{account.username}</legend>
          <label className="flex items-center gap-2 text-xs text-gray-200"><input type="checkbox" checked={rule.enabled} onChange={event => update(account.id, { enabled: event.target.checked })} className="accent-violet-500" />{__bsT("Automatically queue future generations for this account")}</label>
          {rule.enabled && <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1"><span className="text-[11px] text-gray-400">{__bsT("Generated images")}</span><select value={rule.image_media_type || ''} onChange={event => update(account.id, { image_media_type: (event.target.value || null) as MetaPublishAutomation['image_media_type'] })} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs"><option value="">{__bsT("Do not auto-publish")}</option><option value="POST">{__bsT("Image post")}</option><option value="STORY">{__bsT("Story")}</option></select></label>
              <label className="block space-y-1"><span className="text-[11px] text-gray-400">{__bsT("Generated videos")}</span><select value={rule.video_media_type || ''} onChange={event => update(account.id, { video_media_type: (event.target.value || null) as MetaPublishAutomation['video_media_type'] })} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs"><option value="">{__bsT("Do not auto-publish")}</option><option value="REEL">{__bsT("Reel")}</option><option value="STORY">{__bsT("Story")}</option></select></label>
            </div>
            <label className="block space-y-1"><span className="text-[11px] text-gray-400">{__bsT("Queue after (minutes)")}</span><input type="number" min={2} max={10080} required value={rule.delay_minutes} onChange={event => update(account.id, { delay_minutes: Number(event.target.value) })} className="w-32 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs" /><span className="block text-[10px] text-gray-500">{__bsT("Allowed range: 2 minutes to 7 days.")}</span></label>
            {hasCaptionTarget && <label className="block space-y-1"><span className="text-[11px] text-gray-400">{__bsT("Default post / Reel caption")}</span><textarea value={rule.caption_template} maxLength={2200} rows={3} onChange={event => update(account.id, { caption_template: event.target.value })} placeholder={__bsT("Optional. Use {prompt}, {model} or {type}.")} className="w-full resize-y rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs placeholder:text-gray-600" /><span className="block text-[10px] text-gray-500">{__bsT("Stories do not use captions. Placeholders:") + " "}{__bsT("{prompt}")} {__bsT("(generation prompt),") + " "}{__bsT("{model}")} {__bsT("and") + " "}{__bsT("{type}")} {__bsT("(image/video).")}</span></label>}
          </>}
        </fieldset>;
      })}
    </div>
    {invalidRules.length > 0 && <p role="alert" className="text-xs text-amber-200">{__bsT("Choose an image or video format for each enabled account:") + " "}{invalidRules.map(account => `@${account.username}`).join(', ')}.</p>}
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}{message && <p role="status" className="text-xs text-emerald-300">{message}</p>}
    <button type="submit" disabled={!loaded || busy || !availableAccounts.length || invalidRules.length > 0} className="flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs font-medium text-gray-200 disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : null}{__bsT("Save automation")}</button>
  </form>;
}
