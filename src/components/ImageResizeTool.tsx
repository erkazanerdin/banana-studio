import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Scan, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleProvider';
import type { GeneratedMedia } from '../types';
import { refreshMediaAccessUrl, saveImage } from '../services/storageService';
import { fetchMediaBlob } from '../lib/gallery/mediaDownload';
import { resizePlacement, type ResizeFit } from '../lib/images/resizeLayout';
import { WORKSPACE_IMPORTED_EVENT } from '../lib/workspaceTransferEvents';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';

export function ImageResizeTool({ media }: { media: GeneratedMedia; key?: string }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-700 bg-gray-800 py-3 text-gray-200 hover:bg-gray-700"><Scan size={18} />{t('Resize image · no AI')}</button>{open && createPortal(<ResizeDialog media={media} onClose={() => setOpen(false)} />, document.body)}</>;
}
function ResizeDialog({media,onClose}:{media:GeneratedMedia;onClose:()=>void}) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [image,setImage] = useState<HTMLImageElement>();
  const [width,setWidth] = useState(1080), [height,setHeight] = useState(1920);
  const [locked,setLocked] = useState(false), [fit,setFit] = useState<ResizeFit>('contain');
  const [background,setBackground] = useState('#ffffff');
  const [error,setError] = useState(''), [busy,setBusy] = useState(false), [saved,setSaved] = useState(false);
  const saveId = useRef<string>();
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let active=true, url='';
    const controller=new AbortController();
    void (async()=>{
      const source=await refreshMediaAccessUrl(media.url,false);
      const blob=await fetchMediaBlob(source,(input,init)=>fetch(input,{...init,signal:controller.signal}));
      if(!active)return;
      url=URL.createObjectURL(blob);
      const loaded=new Image(); loaded.src=url; await loaded.decode();
      if(active)setImage(loaded);
    })().catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;controller.abort();if(url)URL.revokeObjectURL(url);};
  },[media.id,media.url]);
  let valid=true;
  try { resizePlacement(image?.naturalWidth||1,image?.naturalHeight||1,width,height,fit); } catch { valid=false; }
  useEffect(()=>{
    setSaved(false); saveId.current=undefined;
    if(!image||!canvas.current||!valid)return;
    const target=canvas.current; target.width=width; target.height=height;
    const ctx=target.getContext('2d'); if(!ctx)return;
    const placement=resizePlacement(image.naturalWidth,image.naturalHeight,width,height,fit);
    ctx.fillStyle=background;ctx.fillRect(0,0,width,height);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,placement.x,placement.y,placement.width,placement.height);
  },[image,width,height,fit,background,valid]);
  const changeSize=(axis:'width'|'height',value:number)=>{
    if(axis==='width'){setWidth(value);if(locked&&image)setHeight(Math.round(value*image.naturalHeight/image.naturalWidth));}
    else{setHeight(value);if(locked&&image)setWidth(Math.round(value*image.naturalWidth/image.naturalHeight));}
  };
  const exportImage=async(save:boolean)=>{
    if(!canvas.current||!valid||!image||busy)return;
    setBusy(true);setError('');let url='';
    try{
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.current!.toBlob(b=>b?resolve(b):reject(new Error(t('Image export failed.'))),'image/png'));
      url=URL.createObjectURL(blob);
      if(save){
        saveId.current??=crypto.randomUUID();
        const copy:GeneratedMedia={id:saveId.current,url:canvas.current!.toDataURL('image/png'),prompt:`${t('Resized copy')} · ${width}×${height}\n${media.prompt}`,createdAt:Date.now(),referenceImages:[],mediaType:'image',status:'completed',aspectRatio:media.aspectRatio,resolution:media.resolution,imageModel:media.imageModel,folderId:media.folderId,imageOutputSize:`${width}x${height}`,imageEditSourceId:media.id};
        // Explicitly saved utility copies must not trigger automatic social posts.
        const stored=await saveImage(copy,undefined,{workspaceArchiveImport:true});
        if(!stored&&!isLocalWorkspace())throw new Error(t('Cloud save failed. Download the image or retry.'));
        window.dispatchEvent(new Event(WORKSPACE_IMPORTED_EVENT));setSaved(true);
      }else{
        const link=document.createElement('a');link.href=url;link.download=`atomic-${width}x${height}.png`;document.body.appendChild(link);link.click();link.remove();
      }
    }catch(e){setError((e as Error).message);}finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),30_000);setBusy(false);}
  };
  return <dialog role="dialog" aria-modal="true" aria-labelledby="resize-title" ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onKeyDown={e=>e.stopPropagation()} className="m-auto max-h-[92vh] w-[min(960px,94vw)] overflow-y-auto rounded-2xl border border-gray-700 bg-[#161b22] p-5 text-white backdrop:bg-black/80">
    <div className="mb-5 flex items-center justify-between"><h2 id="resize-title" className="text-lg font-semibold">{t('Resize image · no AI')}</h2><button type="button" disabled={busy} aria-label={t('Close')} onClick={onClose}><X /></button></div>
    <div className="grid gap-6 md:grid-cols-[280px_1fr]"><div className="space-y-4">
      <label className="block text-sm">{t('Preset')}<select disabled={busy} value={["1080x1920","1080x1080","1080x1350","1920x1080"].includes(`${width}x${height}`) ? `${width}x${height}` : "custom"} onChange={e=>{if(e.target.value==='custom')return;const [w,h]=e.target.value.split('x').map(Number);setWidth(w);setHeight(h);setLocked(false);}} className="mt-1 w-full rounded-lg bg-gray-800 p-2"><option value="1080x1920">Instagram Story / Reels · 1080×1920</option><option value="1080x1080">Instagram · 1080×1080</option><option value="1080x1350">Instagram · 1080×1350</option><option value="1920x1080">YouTube · 1920×1080</option><option value="custom">{t('Custom size')}</option></select></label>
      <div className="grid grid-cols-2 gap-2">{(['width','height'] as const).map(axis=><label key={axis} className="text-sm">{t(axis==='width'?'Width (px)':'Height (px)')}<input disabled={busy} type="number" min={1} max={4096} value={axis==='width'?width:height} onChange={e=>changeSize(axis,Number(e.target.value))} className="mt-1 w-full rounded-lg bg-gray-800 p-2" /></label>)}</div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={locked} onChange={e=>setLocked(e.target.checked)} />{t('Lock source aspect ratio')}</label>
      <label className="block text-sm">{t('Fit mode')}<select disabled={busy} value={fit} onChange={e=>setFit(e.target.value as ResizeFit)} className="mt-1 w-full rounded-lg bg-gray-800 p-2"><option value="contain">{t('Fit with padding')}</option><option value="cover">{t('Fill and center crop')}</option><option value="stretch">{t('Stretch to size')}</option></select></label>
      <label className="flex items-center justify-between text-sm">{t('Padding color')}<input type="color" disabled={busy} value={background} onChange={e=>setBackground(e.target.value)} /></label>
      <p className="text-xs text-gray-400">{t('The original stays unchanged. Enlarging does not add new detail.')}</p>
      {image&&<p className="text-xs text-gray-400">{t('Original size')}: {image.naturalWidth}×{image.naturalHeight}</p>}
      {!valid&&<p role="alert" className="text-xs text-red-300">{t('Choose dimensions between 1 and 4096 px (maximum 16 megapixels).')}</p>}
      {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
      <button type="button" disabled={!image||!valid||busy} onClick={()=>void exportImage(false)} className="w-full rounded-lg bg-violet-600 p-3 disabled:opacity-40">{busy?t('Please wait…'):t('Download PNG')}</button>
      <button type="button" disabled={!image||!valid||busy||saved} onClick={()=>void exportImage(true)} className="w-full rounded-lg border border-violet-400 p-3 disabled:opacity-40">{saved?t('Saved to gallery'):t('Save a copy to gallery')}</button>
    </div><div className="grid min-h-60 place-items-center rounded-xl bg-black/40 p-4">{!image?<p>{t('Loading…')}</p>:<canvas ref={canvas} aria-label={t('Resize preview')} className="max-h-[65vh] max-w-full object-contain" style={{display:valid?'block':'none'}} />}</div></div>
  </dialog>;
}
