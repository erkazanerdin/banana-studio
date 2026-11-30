import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '../i18n/LocaleProvider';
import type { GeneratedMedia } from '../types';
import { refreshMediaAccessUrl, saveImage } from '../services/storageService';
import { fetchMediaBlob } from '../lib/gallery/mediaDownload';
import { WORKSPACE_IMPORTED_EVENT } from '../lib/workspaceTransferEvents';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';

type TextLayer = { text: string; x: number; y: number; size: number; color: string; font: string; align: CanvasTextAlign; background: boolean };
export function InstagramImageEditor({ media, onSave }: { media: GeneratedMedia; onSave: (media: GeneratedMedia) => void }) {
  const { t } = useLocale(); const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-gray-700 px-3 py-2 text-xs text-gray-200 hover:bg-gray-800">{t('Add text or link to image')}</button>{open && createPortal(<EditorDialog media={media} onClose={() => setOpen(false)} onSave={value => { onSave(value); setOpen(false); }} />, document.body)}</>;
}
function EditorDialog({ media, onClose, onSave }: { media: GeneratedMedia; onClose: () => void; onSave: (media: GeneratedMedia) => void }) {
  const { t } = useLocale(); const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null), image = useRef<HTMLImageElement>();
  const [loaded, setLoaded] = useState(false), [layer, setLayer] = useState<TextLayer>({ text: '', x: .5, y: .5, size: 56, color: '#ffffff', font: 'Arial', align: 'center', background: true });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''); const dragging = useRef(false);
  useEffect(() => { dialog.current?.showModal(); let active = true, objectUrl = ''; const controller = new AbortController();
    void (async () => { const src = await refreshMediaAccessUrl(media.url, false); const blob = await fetchMediaBlob(src, (url, init) => fetch(url, { ...init, signal: controller.signal })); objectUrl = URL.createObjectURL(blob); const img = new Image(); img.src = objectUrl; await img.decode(); if (active) { image.current = img; setLoaded(true); } })().catch(e => { if (active) setError((e as Error).message); });
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [media.id, media.url]);
  useEffect(() => { const img = image.current, c = canvas.current; if (!loaded || !img || !c) return; c.width = img.naturalWidth; c.height = img.naturalHeight; const ctx = c.getContext('2d'); if (!ctx) return; ctx.drawImage(img, 0, 0); if (!layer.text.trim()) return;
    const lines = layer.text.split('\n'); ctx.font = `600 ${layer.size}px ${layer.font}`; ctx.textAlign = layer.align; ctx.textBaseline = 'middle'; const x = layer.x * c.width, lineH = layer.size * 1.25, totalH = lineH * lines.length; const widths = lines.map(line => ctx.measureText(line).width); const max = Math.max(...widths); const left = layer.align === 'center' ? x - max / 2 : layer.align === 'right' ? x - max : x;
    if (layer.background) { ctx.fillStyle = 'rgba(0,0,0,.58)'; ctx.fillRect(left - layer.size * .25, layer.y * c.height - totalH / 2 - layer.size * .15, max + layer.size * .5, totalH + layer.size * .3); }
    ctx.fillStyle = layer.color; ctx.shadowColor = '#000'; ctx.shadowBlur = layer.background ? 0 : layer.size * .12; lines.forEach((line, i) => ctx.fillText(line, x, layer.y * c.height - totalH / 2 + lineH * (i + .5), c.width * .9)); ctx.shadowBlur = 0;
  }, [loaded, layer]);
  const drag = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!dragging.current || !canvas.current) return; const rect = canvas.current.getBoundingClientRect(); setLayer(v => ({ ...v, x: Math.max(.02, Math.min(.98, (e.clientX - rect.left) / rect.width)), y: Math.max(.02, Math.min(.98, (e.clientY - rect.top) / rect.height)) })); };
  const save = async () => { const c = canvas.current; if (!c || !layer.text.trim() || busy) return; setBusy(true); setError(''); let url = '';
    try { const blob = await new Promise<Blob>((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new Error(t('Image export failed.'))), 'image/png')); url = URL.createObjectURL(blob); const id = crypto.randomUUID(); const output: GeneratedMedia = { ...media, id, url, thumbnailUrl: undefined, storagePath: undefined, thumbnailPath: undefined, createdAt: Date.now(), prompt: `${t('Text overlay copy')} · ${media.prompt}`, originalPrompt: media.prompt, imageEditSourceId: media.id, referenceImages: [], status: 'completed', isFavorite: false };
      const stored = await saveImage(output, undefined, { workspaceArchiveImport: true }); if (!stored && !isLocalWorkspace()) throw new Error(t('Cloud save failed. Download the image or retry.')); const saved = stored ? { ...output, url: stored.publicUrl, thumbnailUrl: stored.thumbnailUrl, storagePath: stored.storagePath, thumbnailPath: stored.thumbnailPath, syncStatus: 'synced' as const } : output; window.dispatchEvent(new Event(WORKSPACE_IMPORTED_EVENT)); onSave(saved);
    } catch (e) { setError((e as Error).message); } finally { if (url) URL.revokeObjectURL(url); setBusy(false); }
  };
  return <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} onKeyDown={e => e.stopPropagation()} className="m-auto max-h-[94vh] w-[min(1100px,96vw)] overflow-y-auto rounded-2xl border border-gray-700 bg-[#161b22] p-5 text-white backdrop:bg-black/80">
    <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-semibold">{t('Add text or link to image')}</h2><p className="text-xs text-gray-400">{t('Drag the text on the preview. A URL on an image is visual text, not a clickable Instagram link.')}</p></div><button type="button" onClick={onClose}>✕</button></div>
    <div className="grid gap-5 md:grid-cols-[300px_1fr]"><div className="space-y-3"><label className="block text-xs">{t('Text or URL')}<textarea value={layer.text} onChange={e => setLayer(v => ({ ...v, text: e.target.value }))} maxLength={400} rows={4} className="mt-1 w-full rounded-lg bg-gray-900 p-2.5" placeholder="https://…" /></label>
      <label className="block text-xs">{t('Font')}<select value={layer.font} onChange={e => setLayer(v => ({ ...v, font: e.target.value }))} className="mt-1 w-full rounded-lg bg-gray-900 p-2"><option>Arial</option><option>Georgia</option><option>Verdana</option><option>Trebuchet MS</option><option>Courier New</option></select></label>
      <label className="block text-xs">{t('Font size')} · {layer.size}px<input type="range" min="16" max={Math.max(72, Math.min(180, Math.floor((image.current?.naturalWidth || 1080) / 5)))} value={layer.size} onChange={e => setLayer(v => ({ ...v, size: Number(e.target.value) }))} className="mt-2 w-full" /></label>
      <label className="flex items-center justify-between text-xs">{t('Text color')}<input type="color" value={layer.color} onChange={e => setLayer(v => ({ ...v, color: e.target.value }))} /></label>
      <label className="block text-xs">{t('Alignment')}<select value={layer.align} onChange={e => setLayer(v => ({ ...v, align: e.target.value as CanvasTextAlign }))} className="mt-1 w-full rounded-lg bg-gray-900 p-2"><option value="left">{t('Left')}</option><option value="center">{t('Center')}</option><option value="right">{t('Right')}</option></select></label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={layer.background} onChange={e => setLayer(v => ({ ...v, background: e.target.checked }))} />{t('Readable dark background')}</label>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}<button type="button" disabled={!loaded || !layer.text.trim() || busy} onClick={() => void save()} className="w-full rounded-lg bg-violet-600 p-3 text-sm disabled:opacity-40">{busy ? t('Please wait…') : t('Save edited copy to gallery')}</button>
    </div><div className="grid min-h-60 place-items-center rounded-xl bg-black/30 p-3">{!loaded ? <p>{t('Loading…')}</p> : <canvas ref={canvas} onPointerDown={e => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={drag} onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} className="max-h-[70vh] max-w-full touch-none cursor-move object-contain" />}</div></div>
  </dialog>;
}
