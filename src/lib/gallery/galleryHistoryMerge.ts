import type { GeneratedMedia } from '../../types';

/** Pagination is a snapshot taken before the composer becomes interactive.
 * Jobs submitted since then must survive late pages, even if they have already
 * completed or the snapshot still contains their older processing row.
 * `delivered` holds IDs from earlier pages: rows still shown keep the user's
 * edits, and rows removed since then are not brought back by a later page. */
export const mergeLoadedGalleryHistory = (current: GeneratedMedia[], loaded: GeneratedMedia[], startedAt: number,
  delivered: ReadonlySet<string> = new Set(), preserve: ReadonlySet<string> = new Set()): GeneratedMedia[] => {
  const recent = current.filter(item => item.createdAt >= startedAt || preserve.has(item.id));
  const ids = new Set(recent.map(item => item.id));
  const shown = new Map(current.map(item => [item.id, item]));
  return [...recent, ...loaded.filter(item => !ids.has(item.id) && (shown.has(item.id) || !delivered.has(item.id)))
    .map(item => {
      const visible = shown.get(item.id);
      if (!visible) return item;
      // Later pages re-sign the same stored file (15-minute URLs), or fill in
      // a URL/preview that was missing. Keep the user's edits and any row whose
      // original file changed.
      const sameFile = !visible.url || (!!visible.storagePath && visible.storagePath === item.storagePath);
      return sameFile ? {
        ...visible,
        ...(item.url && item.url !== visible.url ? { url: item.url } : {}),
        ...(item.thumbnailUrl && item.thumbnailUrl !== visible.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
        ...(item.thumbnailPath && item.thumbnailPath !== visible.thumbnailPath ? { thumbnailPath: item.thumbnailPath } : {}),
      } : visible;
    })];
};
