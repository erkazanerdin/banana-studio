import { findHermesImageCandidate, type HermesImageCandidate } from './hermesImage.js';

const IMAGE_OUTPUT_TYPES = new Set(['image_generation_call', 'output_image', 'image', 'image_url']);
const IMAGE_TOOL_NAMES = new Set(['image_generate', 'image_gen', 'generate_image']);

const explicitImageReference = (value: unknown): HermesImageCandidate | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const data = text.match(/data:image\/[a-z0-9.+-]+(?:;[^,]*)?,\s*[a-z0-9+/=_\s-]+/i)?.[0];
  if (data) return findHermesImageCandidate(data);
  const marked = text.match(/(?:MEDIA\s*:\s*|!\[[^\]]*\]\()([^\s)<>]+)(?:\))?/i)?.[1];
  if (!marked) return null;
  return findHermesImageCandidate(marked);
};

/** Find only image-shaped Responses outputs; never mistake a prompt's product URL for an image. */
export const findHermesResponseImage = (
  value: unknown,
  callNames: ReadonlyMap<string, string> = new Map(),
  depth = 0,
): HermesImageCandidate | null => {
  if (depth > 8 || value == null) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const candidate = findHermesResponseImage(item, callNames, depth + 1);
      if (candidate) return candidate;
    }
    return null;
  }
  if (typeof value === 'string') return explicitImageReference(value);
  if (typeof value !== 'object') return null;

  const record = value as Record<string, any>;
  const type = typeof record.type === 'string' ? record.type : '';
  if (IMAGE_OUTPUT_TYPES.has(type)) {
    const candidate = findHermesImageCandidate(record.result ?? record.image ?? record);
    if (candidate) return candidate;
  }
  if (type === 'function_call_output') {
    const name = typeof record.name === 'string' ? record.name : callNames.get(String(record.call_id || ''));
    if (name && IMAGE_TOOL_NAMES.has(name)) {
      const candidate = findHermesImageCandidate(record.output);
      if (candidate) return candidate;
    }
  }
  if (type === 'message' && Array.isArray(record.content)) {
    for (const part of record.content) {
      if (part && typeof part === 'object' && IMAGE_OUTPUT_TYPES.has(part.type)) {
        const candidate = findHermesImageCandidate(part.result ?? part.image ?? part);
        if (candidate) return candidate;
      }
      if (part?.type === 'output_text' || part?.type === 'text') {
        const candidate = explicitImageReference(part.text);
        if (candidate) return candidate;
      }
    }
  }
  if (Array.isArray(record.output)) return findHermesResponseImage(record.output, callNames, depth + 1);
  if (Array.isArray(record.data)) {
    for (const item of record.data) {
      if (typeof item?.b64_json === 'string' && item.b64_json.length >= 256) {
        return { kind: 'base64', value: item.b64_json, mediaType: item.media_type || item.mime_type };
      }
      const candidate = findHermesResponseImage(item, callNames, depth + 1);
      if (candidate) return candidate;
    }
  }
  if (typeof record.output_text === 'string') return explicitImageReference(record.output_text);
  return null;
};
