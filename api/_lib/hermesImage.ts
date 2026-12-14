import sharp from 'sharp';

const IMAGE_PATH = /(?:~[\\/]|[a-zA-Z]:[\\/]|\/)[^\r\n"'`<>]*?\.(?:png|jpe?g|webp|avif|gif|tiff?|bmp)(?=$|[\s),.;\]])/i;
const IMAGE_URL = /https?:\/\/[^\s"'`<>\\)]+/i;
const DATA_IMAGE = /data:(image\/[a-z0-9.+-]+)(?:;[^,]*)?,\s*([a-z0-9+/=_\s-]+)/i;
const SUPPORTED_FORMATS = new Set(['png', 'jpeg', 'webp', 'avif', 'gif', 'tiff', 'bmp', 'heif']);
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

export type HermesImageCandidate = { kind: 'data' | 'path' | 'url' | 'base64'; value: string; mediaType?: string };

/** Request only the raster format the gallery can decode and normalize. */
export const hermesImageGenerationTool = (isEdit: boolean, options: { size?: unknown; quality?: unknown; background?: unknown } = {}) => ({
  type: 'image_generation',
  action: isEdit ? 'edit' : 'generate',
  output_format: 'png',
  ...(typeof options.size === 'string' && options.size !== 'auto' ? { size: options.size } : {}),
  ...(typeof options.quality === 'string' ? { quality: options.quality } : {}),
  ...(typeof options.background === 'string' ? { background: options.background } : {}),
});

/** Normalize common Responses API and tool-output envelopes into a safe image candidate. */
export const findHermesImageCandidate = (value: unknown, inheritedMediaType?: string, depth = 0): HermesImageCandidate | null => {
  if (depth > 8 || value == null) return null;
  if (Array.isArray(value)) {
    for (const item of value) { const found = findHermesImageCandidate(item, inheritedMediaType, depth + 1); if (found) return found; }
    return null;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const mediaType = [record.mime_type, record.mimeType, record.media_type, record.content_type, record.format]
      .find(item => typeof item === 'string') as string | undefined;
    for (const key of ['result', 'image', 'image_url', 'url', 'src', 'path', 'b64_json', 'image_base64', 'image_data', 'imageData', 'base64', 'data', 'images', 'content', 'output', 'text']) {
      if (record[key] !== undefined) {
        const found = findHermesImageCandidate(record[key], mediaType || inheritedMediaType, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/^```(?:json|text)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (!text) return null;
  try { const parsed = JSON.parse(text); if (parsed && typeof parsed === 'object') return findHermesImageCandidate(parsed, inheritedMediaType, depth + 1); } catch { /* not JSON */ }

  const data = text.match(DATA_IMAGE);
  if (data) return { kind: 'data', mediaType: data[1].toLowerCase(), value: data[2].replace(/\s+/g, '').replace(/[),.;\]]+$/, '') };
  // Check remote URLs before filesystem paths. The path pattern also sees the
  // slash after an HTTPS host; doing it first misclassifies image URLs as local
  // paths and routes them through Hermes terminal transfer instead of fetching.
  const directUrl = text.match(IMAGE_URL)?.[0]?.replace(/[),.;\]]+$/, '');
  if (directUrl) return { kind: 'url', value: directUrl };
  const directPath = text.match(IMAGE_PATH)?.[0]?.replace(/[),.;\]]+$/, '');
  if (directPath) return { kind: 'path', value: directPath };
  const labeledBase64 = text.match(/(?:base64|image\s+data)\s*[:=]\s*["'`]?([a-z0-9+/=_\s-]{256,})/i)?.[1];
  if (labeledBase64) return { kind: 'base64', mediaType: inheritedMediaType, value: labeledBase64.replace(/\s+/g, '').replace(/["'`),.;\]]+$/, '') };
  const base64 = text.replace(/\s+/g, '');
  if (base64.length >= 256 && /^[a-z0-9+/=_-]+$/i.test(base64)) return { kind: 'base64', mediaType: inheritedMediaType, value: base64 };
  return null;
};

/** Decode provider raster output and return one canonical PNG payload. */
export const normalizeHermesRaster = async (bytes: Buffer): Promise<Buffer> => {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error('Image exceeds the allowed size.');
  const options = { limitInputPixels: 40_000_000, failOn: 'error' as const, animated: false };
  const metadata = await sharp(bytes, options).metadata();
  if (!metadata.format || !SUPPORTED_FORMATS.has(metadata.format)) throw new Error('Unsupported Hermes raster format.');
  const png = await sharp(bytes, options).rotate().png({ compressionLevel: 6 }).toBuffer();
  if (!png.length || png.length > MAX_IMAGE_BYTES) throw new Error('Normalized image exceeds the allowed size.');
  return png;
};

export const parseHermesImageData = (candidate: HermesImageCandidate): Buffer => {
  const value = candidate.kind === 'base64' ? candidate.value : candidate.kind === 'data' ? candidate.value : '';
  if (value.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 16) throw new Error('Image exceeds the allowed size.');
  if (candidate.kind === 'data') return Buffer.from(candidate.value, 'base64');
  if (candidate.kind === 'base64') return Buffer.from(candidate.value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  throw new Error('Hermes image candidate is not inline data.');
};
