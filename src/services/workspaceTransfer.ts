import JSZip from 'jszip';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import {
  getImages, getFolders, getTemplates, getReferenceGallery, getSavedPeople, getSavedPerson,
  saveFolder, saveTemplate, saveReferenceImage, savePerson, saveImage, saveVideo,
  uploadBlobToPublicUrl, uploadVideoBlobToPublicUrl, stableMediaReference,
} from './storageService';
import { getCurrentUserId } from './authService';
import type { GeneratedMedia, Folder, SavedPerson, SavedReferenceImage, Template } from '../types';
import { WORKSPACE_IMPORTED_EVENT } from '../lib/workspaceTransferEvents';
import { MODEL_ROUTES, type ProviderChoice } from '../lib/providers';
import { getProviderPreferences, saveProviderPreference } from './providerRouting';

const ARCHIVE_FILE = 'banana-studio-workspace.json';
const ASSETS_DIR = 'assets';
const MAX_ARCHIVE_BYTES = 1_500_000_000;
const MAX_ARCHIVE_ASSETS = 20_000;
const MARKER = '$bananaStudioAsset';

type AssetRef = { [MARKER]: string; mimeType: string };
type TransferBundle = {
  format: 'banana-studio-workspace'; version: 1; archiveId: string; createdAt: string;
  folders: Folder[]; generations: GeneratedMedia[]; templates: Template[];
  referenceGallery: SavedReferenceImage[]; savedPeople: SavedPerson[];
  providerPreferences?: Record<string, ProviderChoice>;
};

const isAssetRef = (value: unknown): value is AssetRef => !!value && typeof value === 'object'
  && typeof (value as AssetRef)[MARKER] === 'string';

const replaceAssets = async (value: any, nextAsset: (url: string) => Promise<AssetRef>, parentKey = ''): Promise<any> => {
  if (Array.isArray(value)) return Promise.all(value.map(item => replaceAssets(item, nextAsset, parentKey)));
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, any> = {};
  for (const [key, child] of Object.entries(value)) {
    if (['url', 'thumbnailUrl', 'data'].includes(key) && parentKey !== 'youtubeSource'
      && typeof child === 'string' && /^(?:https?:|data:|blob:)/i.test(child)) {
      result[key] = await nextAsset(child);
    } else result[key] = await replaceAssets(child, nextAsset, key);
  }
  return result;
};

const restoreAssets = async (value: any, zip: JSZip, objectUrls: string[]): Promise<any> => {
  if (Array.isArray(value)) return Promise.all(value.map(item => restoreAssets(item, zip, objectUrls)));
  if (!value || typeof value !== 'object') return value;
  if (isAssetRef(value)) {
    if (!/^assets\/\d{1,6}$/.test(value[MARKER])) throw new Error('The workspace archive contains an invalid asset path.');
    const entry = zip.file(value[MARKER]);
    if (!entry) throw new Error('A workspace media file is missing from the archive.');
    const blob = await entry.async('blob');
    if (!blob.size) throw new Error('The workspace archive contains an empty media file.');
    const typedBlob = blob.type ? blob : new Blob([blob], { type: value.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(typedBlob);
    objectUrls.push(url);
    return url;
  }
  const result: Record<string, any> = {};
  for (const [key, child] of Object.entries(value)) result[key] = await restoreAssets(child, zip, objectUrls);
  return result;
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
};

export type TransferProgress = { stage: string; current: number; total: number };
export type TransferSummary = { generations: number; folders: number; templates: number; references: number; people: number };

export async function exportLocalWorkspace(onProgress?: (progress: TransferProgress) => void): Promise<void> {
  if (!isLocalWorkspace()) throw new Error('Open the desktop workspace to create an export archive.');
  const [allMedia, folders, templates, referenceGallery, peopleSummary, savedProviderPreferences] = await Promise.all([
    getImages(), getFolders(), getTemplates(), getReferenceGallery(), getSavedPeople(), getProviderPreferences(),
  ]);
  const generations = allMedia.filter(item => item.status === 'completed' && !!item.url);
  const savedPeople: SavedPerson[] = [];
  for (let i = 0; i < peopleSummary.length; i++) {
    savedPeople.push(await getSavedPerson(peopleSummary[i].id));
    onProgress?.({ stage: 'Reading saved people', current: i + 1, total: peopleSummary.length });
  }
  const zip = new JSZip();
  const seenAssets = new Map<string, AssetRef>();
  let assetCount = 0;
  let assetBytes = 0;
  const nextAsset = async (url: string): Promise<AssetRef> => {
    const previous = seenAssets.get(url);
    if (previous) return previous;
    if (assetCount >= MAX_ARCHIVE_ASSETS) throw new Error(`This workspace has more than ${MAX_ARCHIVE_ASSETS.toLocaleString()} separate media files.`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`A saved media file could not be read (HTTP ${response.status}). Reopen the item and retry the export.`);
    const blob = await response.blob();
    if (!blob.size) throw new Error('A saved media file is empty. Reopen the item and retry the export.');
    assetBytes += blob.size;
    if (assetBytes > MAX_ARCHIVE_BYTES) throw new Error('Workspace media exceeds the 1.5 GB transfer limit. Reduce the archive size and retry.');
    const path = `${ASSETS_DIR}/${++assetCount}`;
    zip.file(path, blob, { binary: true });
    const marker = { [MARKER]: path, mimeType: blob.type || 'application/octet-stream' } as AssetRef;
    seenAssets.set(url, marker);
    onProgress?.({ stage: 'Collecting media', current: assetCount, total: assetCount });
    return marker;
  };
  const bundle: TransferBundle = {
    format: 'banana-studio-workspace', version: 1, archiveId: crypto.randomUUID(), createdAt: new Date().toISOString(),
    folders, generations, templates, referenceGallery, savedPeople,
    // Credential references never cross workspaces, and Codex CLI is desktop-only.
    providerPreferences: Object.fromEntries(Object.entries(savedProviderPreferences).filter(([model, provider]) =>
      !!MODEL_ROUTES[model] && (provider === 'auto' || MODEL_ROUTES[model].includes(provider as any)) && provider !== 'codex')),
  };
  const portable = await replaceAssets(bundle, nextAsset) as TransferBundle;
  zip.file(ARCHIVE_FILE, JSON.stringify(portable));
  onProgress?.({ stage: 'Packing archive', current: assetCount, total: assetCount });
  const archive = await zip.generateAsync({ type: 'blob', compression: 'STORE', streamFiles: true }, metadata => {
    onProgress?.({ stage: 'Packing archive', current: Math.round(metadata.percent), total: 100 });
  });
  if (archive.size > MAX_ARCHIVE_BYTES) throw new Error('The workspace archive exceeds the 1.5 GB transfer limit.');
  downloadBlob(archive, `banana-studio-${new Date().toISOString().slice(0, 10)}.banana.zip`);
}

const requireArchive = (value: any): value is TransferBundle => value?.format === 'banana-studio-workspace' && value?.version === 1
  && typeof value.archiveId === 'string' && Array.isArray(value.folders) && Array.isArray(value.generations)
  && Array.isArray(value.templates) && Array.isArray(value.referenceGallery) && Array.isArray(value.savedPeople);

const validateArchiveAssets = (value: any, zip: JSZip, referenced: Set<string>): void => {
  if (Array.isArray(value)) { value.forEach(item => validateArchiveAssets(item, zip, referenced)); return; }
  if (!value || typeof value !== 'object') return;
  if (isAssetRef(value)) {
    const path = value[MARKER];
    if (!/^assets\/\d{1,6}$/.test(path) || !zip.file(path) || typeof value.mimeType !== 'string' || value.mimeType.length > 128) {
      throw new Error('The workspace archive is incomplete or contains invalid media references.');
    }
    referenced.add(path);
    return;
  }
  Object.values(value).forEach(child => validateArchiveAssets(child, zip, referenced));
};

const restoreDataUrl = async (url: string): Promise<string> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('A saved reference could not be restored from the archive.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('A saved reference could not be read.'));
    reader.readAsDataURL(blob);
  });
};

const uploadArchivedRefs = async (refs: any[], prefix: string): Promise<any[]> => Promise.all((refs || []).map(async ref => {
  if (!ref?.url || typeof ref.url !== 'string' || !ref.url.startsWith('blob:')) return ref;
  const response = await fetch(ref.url);
  if (!response.ok) throw new Error('A saved video or audio reference could not be restored.');
  const blob = await response.blob();
  const url = blob.type.startsWith('video/')
    ? await uploadVideoBlobToPublicUrl(blob, ref.mimeType || blob.type, prefix, 'mp4')
    : await uploadBlobToPublicUrl(blob, ref.mimeType || blob.type, prefix, 'bin');
  if (!url) throw new Error('A saved video or audio reference could not be uploaded to the web workspace.');
  return { ...ref, url: stableMediaReference(url) };
}));

export async function importWorkspaceArchive(file: File, onProgress?: (progress: TransferProgress) => void): Promise<TransferSummary> {
  if (isLocalWorkspace()) throw new Error('Open the web workspace to import an export archive.');
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error('The workspace archive exceeds 1.5 GB.');
  if (!file.name.toLowerCase().endsWith('.banana.zip') && !file.name.toLowerCase().endsWith('.zip')) throw new Error('Choose an Atomic Studio .zip archive.');
  const zip = await JSZip.loadAsync(file);
  const archiveEntries = Object.values(zip.files).filter(entry => !entry.dir);
  if (archiveEntries.length > MAX_ARCHIVE_ASSETS + 1
    || archiveEntries.some(entry => entry.name !== ARCHIVE_FILE && !/^assets\/\d{1,6}$/.test(entry.name))) {
    throw new Error('This archive contains unsupported files or too many entries.');
  }
  const manifestFile = zip.file(ARCHIVE_FILE);
  if (!manifestFile) throw new Error('This file does not contain an Atomic Studio workspace archive.');
  const manifestSize = (manifestFile as any)._data?.uncompressedSize;
  if (!Number.isSafeInteger(manifestSize) || manifestSize > 100_000_000) throw new Error('The workspace archive manifest is too large or invalid.');
  const manifest = JSON.parse(await manifestFile.async('string'));
  if (!requireArchive(manifest)) throw new Error('This Atomic Studio archive version is not supported.');
  if ([manifest.folders, manifest.generations, manifest.templates, manifest.referenceGallery, manifest.savedPeople]
    .some((records: unknown[]) => records.length > MAX_ARCHIVE_ASSETS)) throw new Error('The archive contains too many workspace records.');
  const assets = Object.values(zip.files).filter(entry => !entry.dir && entry.name.startsWith(`${ASSETS_DIR}/`));
  if (assets.length > MAX_ARCHIVE_ASSETS) throw new Error('This archive contains too many media files.');
  let expandedSize = 0;
  for (const entry of assets) {
    const size = (entry as any)._data?.uncompressedSize;
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('The archive contains invalid media metadata.');
    expandedSize += size;
    if (expandedSize > MAX_ARCHIVE_BYTES) throw new Error('The uncompressed workspace exceeds 1.5 GB.');
  }
  const referencedAssets = new Set<string>();
  validateArchiveAssets(manifest, zip, referencedAssets);
  if (referencedAssets.size !== assets.length) throw new Error('The workspace archive contains missing or unused media files.');
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('Sign in to the web workspace before importing.');
  const providerPreferences = manifest.providerPreferences || {};
  for (const [model, provider] of Object.entries(providerPreferences)) {
    if (!MODEL_ROUTES[model] || (provider !== 'auto' && (provider === 'codex' || !MODEL_ROUTES[model].includes(provider as any)))) {
      throw new Error('The archive contains unsupported provider settings.');
    }
  }
  const objectUrls: string[] = [];
  const summary: TransferSummary = { generations: 0, folders: 0, templates: 0, references: 0, people: 0 };
  const releaseObjectsFrom = (start: number) => {
    objectUrls.slice(start).forEach(url => URL.revokeObjectURL(url));
    objectUrls.splice(start);
  };
  try {
    const bundle = manifest as TransferBundle;
    const total = bundle.folders.length + bundle.referenceGallery.length + bundle.savedPeople.length + bundle.templates.length + bundle.generations.length;
    let current = 0;
    const tick = (stage: string) => { current++; onProgress?.({ stage, current, total }); };
    const existingFolders = await getFolders();
    const orderedFolders = [...bundle.folders].sort((a, b) => {
      const depth = (folder: Folder) => { let result = 0, parent = folder.parentId; const visited = new Set<string>(); while (parent && !visited.has(parent)) { visited.add(parent); result++; parent = bundle.folders.find(item => item.id === parent)?.parentId; } return result; };
      return depth(a) - depth(b);
    });
    for (const folder of orderedFolders) {
      const existing = existingFolders.find(item => item.id === folder.id);
      if (existing && (existing.name !== folder.name || existing.parentId !== folder.parentId)) {
        throw new Error(`Folder “${folder.name}” has an ID that already belongs to another web folder. Rename or remove that folder before retrying.`);
      }
      if (!existing) await saveFolder(folder);
      summary.folders++; tick('Importing folders');
    }
    for (const source of bundle.referenceGallery) {
      const firstObjectUrl = objectUrls.length;
      const restored = await restoreAssets(source, zip, objectUrls) as SavedReferenceImage;
      const data = await restoreDataUrl(restored.data);
      await saveReferenceImage({ ...restored, data, isShared: false }); releaseObjectsFrom(firstObjectUrl); summary.references++; tick('Importing saved references');
    }
    for (const source of bundle.savedPeople) {
      const firstObjectUrl = objectUrls.length;
      const restored = await restoreAssets(source, zip, objectUrls) as SavedPerson;
      const person = { ...restored, isShared: false, canEdit: true, photos: await Promise.all(restored.photos.map(async photo => ({ ...photo, data: await restoreDataUrl(photo.data) }))) };
      let existing = false;
      try { await getSavedPerson(person.id); existing = true; } catch { /* New identity in the destination workspace. */ }
      await savePerson(person, !existing); releaseObjectsFrom(firstObjectUrl); summary.people++; tick('Importing saved people');
    }
    for (const original of bundle.templates) {
      const firstObjectUrl = objectUrls.length;
      const source = await restoreAssets(original, zip, objectUrls) as Template;
      const config: any = { ...source.config };
      config.referenceImages = await Promise.all((config.referenceImages || []).map(async (ref: any) => ({ ...ref, data: await restoreDataUrl(ref.data) })));
      config.referenceVideos = await uploadArchivedRefs(config.referenceVideos || [], 'workspace_video_ref');
      config.referenceAudios = await uploadArchivedRefs(config.referenceAudios || [], 'workspace_audio_ref');
      await saveTemplate({ ...source, config }); releaseObjectsFrom(firstObjectUrl); summary.templates++; tick('Importing templates');
    }
    for (const original of bundle.generations) {
      const firstObjectUrl = objectUrls.length;
      const media = await restoreAssets(original, zip, objectUrls) as GeneratedMedia;
      media.folderId = media.folderId || null;
      media.referenceImages = await Promise.all((media.referenceImages || []).map(async ref => ({ ...ref, data: await restoreDataUrl(ref.data) })));
      media.referenceVideos = await uploadArchivedRefs(media.referenceVideos || [], 'workspace_video_ref');
      media.referenceAudios = await uploadArchivedRefs(media.referenceAudios || [], 'workspace_audio_ref');
      const result = media.mediaType === 'video'
        ? await saveVideo(media, userId, { workspaceArchiveImport: true })
        : await saveImage(media, userId, { workspaceArchiveImport: true });
      if (!result) throw new Error(`Could not save the ${media.mediaType} “${media.prompt.slice(0, 50)}” to the web workspace.`);
      releaseObjectsFrom(firstObjectUrl); summary.generations++; tick('Importing gallery');
    }
    for (const [model, provider] of Object.entries(providerPreferences)) await saveProviderPreference(model, provider);
    window.dispatchEvent(new Event(WORKSPACE_IMPORTED_EVENT));
    return summary;
  } catch (error) {
    const done = Object.values(summary).reduce((sum, amount) => sum + amount, 0);
    if (done > 0) window.dispatchEvent(new Event(WORKSPACE_IMPORTED_EVENT));
    const cause = error instanceof Error ? error.message : 'The archive could not be imported.';
    throw new Error(done ? `${cause} ${done} items were imported before this error; you can retry the same archive to continue.` : cause);
  } finally {
    objectUrls.forEach(url => URL.revokeObjectURL(url));
  }
}
