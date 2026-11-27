import React, { useEffect, useState } from 'react';
import { Bot, LoaderCircle } from 'lucide-react';
import { getMetaPublishAutomation, saveMetaPublishAutomation, type MetaInstagramAccount, type MetaPublishAutomation } from '../services/metaAccounts';

const EMPTY: MetaPublishAutomation = {
  account_id: null, enabled: false, image_media_type: null, video_media_type: null, delay_minutes: 15, caption_template: '',
};

export function MetaPublishAutomationSettings({ accounts, accountsLoaded }: { accounts: MetaInstagramAccount[]; accountsLoaded: boolean }) {
  const [settings, setSettings] = useState<MetaPublishAutomation>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const availableAccounts = accounts.filter(account => account.permissions?.includes('instagram_business_content_publish'));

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
    if (loaded && accountsLoaded && settings.account_id && !accounts.some(account => account.id === settings.account_id && account.permissions?.includes('instagram_business_content_publish'))) {
      setSettings(previous => ({ ...previous, account_id: null, enabled: false }));
    }
  }, [accounts, accountsLoaded, loaded, settings.account_id]);

  const update = (patch: Partial<MetaPublishAutomation>) => setSettings(previous => ({ ...previous, ...patch }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage(''); setError('');
    try {
      const saved = await saveMetaPublishAutomation(settings);
      setSettings(saved);
      setMessage(saved.enabled ? 'Automatic publishing is on for future completed generations.' : 'Automatic publishing settings saved and disabled.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };

  return <form onSubmit={event => void save(event)} className="space-y-3 rounded-xl border border-violet-400/15 bg-violet-500/[0.04] p-4">
    <div className="flex items-start gap-2.5"><Bot className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" /><div><h4 className="text-sm font-semibold text-gray-100">Automatic publishing</h4><p className="mt-1 text-[11px] leading-relaxed text-gray-400">New completed generations can enter your Instagram queue automatically. The delay gives you time to cancel them from Scheduled posts. Turning this off stops future items; jobs already in the queue remain scheduled until you cancel them there.</p></div></div>
    <label className="flex items-center gap-2 text-xs text-gray-200"><input type="checkbox" checked={settings.enabled} disabled={!loaded || busy} onChange={event => update({ enabled: event.target.checked })} className="accent-violet-500" />Automatically queue future generations</label>
    {settings.enabled && <p className="text-[10px] leading-relaxed text-amber-200/80">This applies to every new matching result, including each image in a batch. Existing gallery items are not queued.</p>}
    {settings.enabled && <div className="space-y-3 border-l border-violet-400/20 pl-3">
      <label className="block space-y-1"><span className="text-[11px] text-gray-400">Instagram account</span><select required value={settings.account_id || ''} onChange={event => update({ account_id: event.target.value || null })} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs">{availableAccounts.map(account => <option key={account.id} value={account.id}>@{account.username}</option>)}{!availableAccounts.length && <option value="">Connect an account with publishing access</option>}</select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1"><span className="text-[11px] text-gray-400">Generated images</span><select value={settings.image_media_type || ''} onChange={event => update({ image_media_type: (event.target.value || null) as MetaPublishAutomation['image_media_type'] })} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs"><option value="">Do not auto-publish</option><option value="POST">Image post</option><option value="STORY">Story</option></select></label>
        <label className="block space-y-1"><span className="text-[11px] text-gray-400">Generated videos</span><select value={settings.video_media_type || ''} onChange={event => update({ video_media_type: (event.target.value || null) as MetaPublishAutomation['video_media_type'] })} className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs"><option value="">Do not auto-publish</option><option value="REEL">Reel</option><option value="STORY">Story</option></select></label>
      </div>
      <label className="block space-y-1"><span className="text-[11px] text-gray-400">Queue after (minutes)</span><input type="number" min={2} max={10080} required value={settings.delay_minutes} onChange={event => update({ delay_minutes: Number(event.target.value) })} className="w-32 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs" /><span className="block text-[10px] text-gray-500">Allowed range: 2 minutes to 7 days.</span></label>
      {settings.image_media_type === 'POST' || settings.video_media_type === 'REEL' ? <label className="block space-y-1"><span className="text-[11px] text-gray-400">Default post / Reel caption</span><textarea value={settings.caption_template} maxLength={2200} rows={3} onChange={event => update({ caption_template: event.target.value })} placeholder="Optional. Use {prompt}, {model} or {type}." className="w-full resize-y rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-xs placeholder:text-gray-600" /><span className="block text-[10px] text-gray-500">Stories do not use captions. Placeholders: {'{prompt}'} (generation prompt), {'{model}'} and {'{type}'} (image/video). Leave blank to publish without a caption.</span></label> : null}
    </div>}
    {!availableAccounts.length && <p className="text-[10px] text-gray-500">Connect an Instagram professional account with publishing permission to enable this rule.</p>}
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}{message && <p role="status" className="text-xs text-emerald-300">{message}</p>}
    <button type="submit" disabled={!loaded || busy} className="flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs font-medium text-gray-200 disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : null}Save automation</button>
  </form>;
}
