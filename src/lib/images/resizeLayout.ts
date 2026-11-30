export type ResizeFit = 'contain' | 'cover' | 'stretch';
export function resizePlacement(sw: number, sh: number, width: number, height: number, fit: ResizeFit) {
  if (![sw, sh, width, height].every(v => Number.isFinite(v) && v > 0) || !Number.isInteger(width) || !Number.isInteger(height) || width > 4096 || height > 4096 || width * height > 16_000_000) throw new Error('Choose dimensions between 1 and 4096 px (maximum 16 megapixels).');
  const scale = fit === 'cover' ? Math.max(width / sw, height / sh) : Math.min(width / sw, height / sh);
  const w = fit === 'stretch' ? width : sw * scale, h = fit === 'stretch' ? height : sh * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}
export function instagramPostRatio(width: number, height: number) {
  const ratio = width > 0 && height > 0 ? width / height : 1;
  return Math.min(1.91, Math.max(0.8, ratio));
}
