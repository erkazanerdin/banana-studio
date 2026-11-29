import { useLocale } from '../i18n/LocaleProvider';
import { useRef, useState } from 'react';
import { Download, HardDriveUpload } from 'lucide-react';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import { exportLocalWorkspace, importWorkspaceArchive, type TransferProgress } from '../services/workspaceTransfer';

export function WorkspaceTransfer() {
  const { t: __bsT } = useLocale();
  const local = isLocalWorkspace();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const begin = async (action: () => Promise<void>) => {
    setBusy(true); setMessage(''); setError(''); setProgress(null);
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Workspace transfer failed.'); }
    finally { setBusy(false); }
  };

  const exportArchive = () => begin(async () => {
    await exportLocalWorkspace(setProgress);
    setMessage('Workspace archive downloaded. Import it from the web workspace to move your work.');
  });

  const importArchive = (file?: File) => {
    if (!file) return;
    void begin(async () => {
      const summary = await importWorkspaceArchive(file, setProgress);
      setMessage(`Imported ${summary.generations} gallery items, ${summary.folders} folders, ${summary.templates} templates, ${summary.references} saved references and ${summary.people} people.`);
    });
  };

  return <section aria-labelledby="workspace-transfer-title" className="mt-6 border-t border-white/10 pt-5">
    <h3 id="workspace-transfer-title" className="text-sm font-semibold text-gray-100">{__bsT("Workspace transfer")}</h3>
    <p className="mt-1 text-xs leading-relaxed text-gray-400">{__bsT("Move your gallery, folders, creative Library and provider routing preferences between the desktop and web workspaces. Provider keys and connected Meta accounts are never included.")}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {local ? <button type="button" disabled={busy} onClick={() => void exportArchive()} className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-gray-200 hover:bg-white/10 disabled:opacity-50"><Download size={14} />{__bsT("Export workspace archive")}</button>
        : <><input ref={input} type="file" accept=".zip,.banana.zip,application/zip" className="hidden" onChange={event => { importArchive(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} /><button type="button" disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-2 rounded-lg border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-xs text-violet-200 hover:bg-violet-500/20 disabled:opacity-50"><HardDriveUpload size={14} />{__bsT("Import workspace archive")}</button></>}
      {busy && <span role="status" className="self-center text-xs text-gray-400">{progress?.stage || 'Preparing…'}{progress && progress.total > 0 ? ` · ${progress.current}/${progress.total}` : __bsT("")}</span>}
    </div>
    {message && <p role="status" className="mt-3 text-xs text-emerald-300">{message}</p>}
    {error && <p role="alert" className="mt-3 text-xs leading-relaxed text-rose-300">{error}</p>}
  </section>;
}
