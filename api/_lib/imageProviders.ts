import { GoogleGenAI } from '@google/genai';
import { OPENROUTER_MODELS, type AIProvider } from '../../src/lib/providers.js';
import { providerImageData } from './providerMedia.js';
import { requestCodexImage } from './codexImage.js';
import { readHermesProviderSettings } from './hermesSettings.js';
import { issueHermesImageTransfer, hermesTransferPath, type HermesImageExtension } from './hermesImageTransfer.js';
import { findHermesImageCandidate, normalizeHermesRaster, parseHermesImageData, type HermesImageCandidate } from './hermesImage.js';
import { findHermesResponseImage } from './hermesResponse.js';
import { createServiceRoleClient } from './auth.js';

const MAX_HERMES_TOOL_OUTPUT_CHARS = 16 * 1024;

export const imageProviderModel = (provider: AIProvider, model: string, references: boolean, hermesModel?: string): string => provider === 'codex' ? 'codex/image_gen' : provider === 'hermes' ? hermesModel || 'gpt-5.6-luna' : provider === 'openrouter'
  ? OPENROUTER_MODELS[model] : provider === 'fal'
    ? model === 'gpt-image-2.5-sunburst' ? `openai/gpt-image-2.5/sunburst/${references ? 'edit' : 'text-to-image'}`
      : `${model === 'gemini-nano-banana-2.1' ? 'google/nano-banana-2.1' : 'fal-ai/nano-banana-pro'}${references ? '/edit' : ''}`
    : model;

const readHermesResponse = async (response: Response) => {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !response.body) return response.json();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: any = null;
  const callNames = new Map<string, string>();
  const diagnostics = new Set<string>();
  const toolOutputs: string[] = [];
  let completedResponse: unknown = null;
  let streamError: { type: string; code: string } | null = null;
  const safeCodes = new Set(['AbortError', 'TimeoutError', 'TypeError', 'StreamReadError', 'gateway_auth_failed', 'rate_limit_exceeded', 'insufficient_quota']);
  const safeStreamError = (value: any) => {
    const rawCode = value?.code;
    return { type: 'gateway_stream_error', code: typeof rawCode === 'string' && safeCodes.has(rawCode) ? rawCode : 'UpstreamError' };
  };
  const consume = (frame: string) => {
    const payload = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!payload || payload === '[DONE]') return;
    let event: any;
    try { event = JSON.parse(payload); } catch { return; }
    const item = event?.item || event?.output_item;
    if (item?.type === 'function_call' && typeof item?.call_id === 'string' && typeof item?.name === 'string') {
      callNames.set(item.call_id, item.name);
    }
    if (diagnostics.size < 32) {
      const eventType = typeof event?.type === 'string' ? event.type.slice(0, 80) : 'untyped';
      const itemType = item?.type;
      const itemName = typeof item?.name === 'string' ? item.name.slice(0, 60) : '';
      const itemFields = item && typeof item === 'object' ? Object.keys(item).slice(0, 12).join(',') : '';
      const outputTypes = Array.isArray(event?.response?.output) ? event.response.output.map((value: any) => `${value?.type || 'unknown'}${value?.name ? `:${String(value.name).slice(0, 40)}` : ''}[${value && typeof value === 'object' ? Object.keys(value).slice(0, 8).join(',') : ''}]`).slice(0, 8) : [];
      const outputValue = item?.output;
      const outputShape = (() => {
        if (typeof outputValue === 'string') {
          let parsed: any = null;
          try { parsed = JSON.parse(outputValue); } catch { /* ordinary text or encoded media */ }
          if (parsed && typeof parsed === 'object') return `output=string(${outputValue.length}) jsonKeys=${Object.keys(parsed).slice(0, 10).join(',')}`;
          return `output=string(${outputValue.length}) kind=${/^data:image\/[a-z0-9.+-]+;base64,/i.test(outputValue) ? 'image_data' : 'text_or_url'}`;
        }
        if (Array.isArray(outputValue)) {
          const first = outputValue[0];
          if (first && typeof first === 'object') {
            const text = typeof first.text === 'string' ? first.text : '';
            const flags = [text.includes('data:image/') ? 'image_data' : '', /https?:\/\//i.test(text) ? 'contains_url' : '', /base64/i.test(text) ? 'mentions_base64' : '', /image/i.test(text) ? 'mentions_image' : '', /error|failed/i.test(text) ? 'mentions_error' : ''].filter(Boolean).join(',') || 'plain_text';
            let jsonKeys = '';
            try { const parsed = JSON.parse(text); if (parsed && typeof parsed === 'object') jsonKeys = Object.keys(parsed).slice(0, 10).join(','); } catch { /* ordinary text */ }
            return `output=array(${outputValue.length}) first=${Object.keys(first).slice(0, 10).join(',')} textLength=${text.length} textKind=${flags}${jsonKeys ? ` textJsonKeys=${jsonKeys}` : ''}`;
          }
          return `output=array(${outputValue.length}) first=${typeof first}`;
        }
        if (outputValue && typeof outputValue === 'object') return `output=object keys=${Object.keys(outputValue).slice(0, 12).map(key => `${key}:${typeof outputValue[key]}`).join(',')}`;
        return outputValue === undefined ? '' : `output=${typeof outputValue}`;
      })();
      const outputCall = itemType === 'function_call_output' && typeof item?.call_id === 'string' ? callNames.get(item.call_id) : '';
    if (itemType === 'function_call_output' && outputCall === 'terminal') {
      if (typeof item.output === 'string') toolOutputs.push(item.output.slice(0, MAX_HERMES_TOOL_OUTPUT_CHARS));
      else if (Array.isArray(item.output)) for (const part of item.output) if (typeof part?.text === 'string') toolOutputs.push(part.text.slice(0, MAX_HERMES_TOOL_OUTPUT_CHARS));
    }
      diagnostics.add(`${eventType}${itemType ? ` item=${String(itemType).slice(0, 60)}` : ''}${itemName ? ` name=${itemName}` : ''}${outputCall ? ` for=${outputCall}` : ''}${itemFields ? ` itemFields=${itemFields}` : ''}${outputShape ? ` ${outputShape}` : ''}${outputTypes.length ? ` responseOutput=${outputTypes.join(';')}` : ''} fields=${Object.keys(event).slice(0, 12).join(',')}`);
    }
    if (event?.type === 'error' || event?.type === 'response.failed') streamError = safeStreamError(event?.error || event?.response?.error || event);
    // Hermes follows the Responses API streaming contract: the completed image
    // result can arrive on its own terminal event instead of inside `item`.
    if (event?.type === 'response.completed' && event.response) completedResponse = event.response;
    const eventImage = event?.type === 'response.image_generation_call.completed'
      ? findHermesImageCandidate(event.result)
      : findHermesResponseImage(event?.item || event?.output_item, callNames);
    if (eventImage) result = { type: 'image_generation_call', candidate: eventImage };
    if (!eventImage && event?.type === 'response.completed' && event.response) {
      const responseImage = findHermesResponseImage(event.response, callNames);
      if (responseImage) result = { type: 'image_generation_call', candidate: responseImage };
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || '';
      for (const frame of frames) consume(frame);
      if (done) break;
    }
    if (buffer.trim()) consume(buffer);
  } catch (error) {
    reader.releaseLock();
    const name = error instanceof Error ? error.name : 'Error';
    return { error: { type: 'gateway_stream_error', code: ['AbortError', 'TimeoutError', 'TypeError'].includes(name) ? name : 'StreamReadError' } };
  } finally { try { reader.releaseLock(); } catch { /* already released */ } }
  if (streamError) return { error: streamError };
  if (!result && completedResponse) {
    const candidate = findHermesResponseImage(completedResponse, callNames);
    if (candidate) result = { type: 'image_generation_call', candidate };
  }
  return { output: result ? [result] : [], usage: undefined, diagnostics: [...diagnostics], toolOutputs };
};

const shellQuote = (value: string) => `'${value.replace(/'/g, `'"'"'`)}'`;
const powershellQuote = (value: string) => `'${value.replace(/'/g, `''`)}'`;
const hermesUploadUrl = () => {
  const configured = process.env.APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || 'https://atomic-studio-kappa.vercel.app';
  const normalized = /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
  const origin = new URL(normalized);
  if (origin.protocol !== 'https:' && origin.hostname !== 'localhost' && origin.hostname !== '127.0.0.1') {
    throw new Error('Hermes image transfer requires a secure application URL.');
  }
  return new URL('/api/hermes-image-upload', origin).toString();
};
const readBoundedResponse = async (response: Response, limit: number) => {
  if (!response.body) throw new Error('Image response is empty.');
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      size += chunk.length;
      if (size > limit) { await reader.cancel(); throw new Error('Image exceeds the allowed size.'); }
      chunks.push(chunk);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
};

const transferHermesImage = async (settings: { baseUrl: string; apiKey: string; model: string }, path: string, extension: HermesImageExtension, input: Record<string, any>, auditId: string) => {
  const transferPath = hermesTransferPath({ userId: input.user, generationId: input.id, extension, expiresAt: 0 });
  // Storage signed-upload URLs are rejected by some self-hosted Supabase JWT
  // configurations. Use a short-lived, single-object HMAC capability instead;
  // the app endpoint validates it and stores the bytes with its service role.
  const expiresAt = Date.now() + 5 * 60_000;
  const transferToken = issueHermesImageTransfer({ userId: input.user, generationId: input.id, extension, expiresAt });
  const url = hermesUploadUrl();
  const mediaType = ({ jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', tif: 'image/tiff', bmp: 'image/bmp' } as const)[extension];
  const windowsPath = /^[a-zA-Z]:\\/.test(path);
  // Keep the command below short and declarative. Hermes' terminal command
  // parser rejects compound/encoded scripts before execution. The upload
  // endpoint returns a JSON receipt and storage is verified server-side.
  const command = windowsPath
    ? `curl.exe --retry 3 --retry-all-errors --retry-delay 1 --max-time 120 -sSf -X POST --data-binary ${powershellQuote(`@${path}`)} -H ${powershellQuote(`Content-Type: ${mediaType}`)} -H ${powershellQuote(`Authorization: Bearer ${transferToken}`)} ${powershellQuote(url)}`
    : (() => {
      return `curl --retry 3 --retry-all-errors --retry-delay 1 --max-time 120 -sSf -X POST --data-binary ${shellQuote(`@${path}`)} -H ${shellQuote(`Content-Type: ${mediaType}`)} -H ${shellQuote(`Authorization: Bearer ${transferToken}`)} ${shellQuote(url)}`;
    })();
  const response = await fetch(`${settings.baseUrl.replace(/\/+$/, '')}/responses`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(150_000),
    headers: { Authorization: `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json', 'X-Client-Request-Id': auditId },
    body: JSON.stringify({ model: settings.model, stream: true,
      instructions: 'Use the terminal tool to run this single curl upload command only.',
      input: command, tool_choice: 'required' }) });
  if (!response.ok) throw new Error(`Hermes transfer request failed (${response.status}).`);
  const data: any = await readHermesResponse(response);
  if (data?.error) throw new Error('Hermes transfer tool failed.');
  const confirmsReceipt = (value: unknown, depth = 0): boolean => {
    if (depth > 6 || value == null) return false;
    if (Array.isArray(value)) return value.some(item => confirmsReceipt(item, depth + 1));
    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if (record.ok === true && Number.isSafeInteger(Number(record.size)) && Number(record.size) > 0) return true;
      return Object.values(record).some(item => confirmsReceipt(item, depth + 1));
    }
    if (typeof value !== 'string') return false;
    const text = value.trim();
    try { if (confirmsReceipt(JSON.parse(text), depth + 1)) return true; } catch { /* terminal output may include status text */ }
    // Hermes can wrap terminal stdout as escaped text or prefix it with the
    // HTTP status line. Parse flat JSON objects embedded in that output too.
    const normalized = text.replace(/\\"/g, '"');
    for (const match of normalized.matchAll(/\{[^{}]*\}/g)) {
      try { if (confirmsReceipt(JSON.parse(match[0]), depth + 1)) return true; } catch { /* ignore non-JSON braces */ }
    }
    return false;
  };
  const confirmed = confirmsReceipt(data?.toolOutputs);
  if (!confirmed) {
    const outputs: unknown[] = Array.isArray(data?.toolOutputs) ? data.toolOutputs : [];
    const summarizeToolOutput = (value: unknown, depth = 0): { exitCode?: number; hasError: boolean; errorKind?: string; safeError?: string } => {
      if (depth > 5 || value == null) return { hasError: false };
      if (Array.isArray(value)) {
        const summaries = value.map(item => summarizeToolOutput(item, depth + 1));
        return summaries.find(item => item.hasError) || summaries.find(item => item.exitCode !== undefined) || { hasError: false };
      }
      if (typeof value === 'object') {
        const record = value as Record<string, unknown>;
        const child = summarizeToolOutput(record.output, depth + 1);
        const errorText = typeof record.error === 'string' ? record.error : '';
        const safeError = errorText
          .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
          .replace(/https?:\/\/[^\s"']+/gi, '[url redacted]')
          .replace(/((?:sk|key|token)[-_a-z0-9]*\s*[:=])\s*[^\s,"'}]+/gi, '$1 [redacted]')
          .replace(/[A-Z]:\\[^\s"']+/gi, '[path redacted]')
          .replace(/\s+/g, ' ')
          .slice(0, 240);
        return {
          ...(typeof record.exit_code === 'number' ? { exitCode: record.exit_code } : child.exitCode !== undefined ? { exitCode: child.exitCode } : {}),
          hasError: Boolean(errorText) || child.hasError,
          ...(safeError ? { safeError } : child.safeError ? { safeError: child.safeError } : {}),
          ...((/timed?\s*out|timeout/i.test(errorText) ? 'timeout' : /not found|no such file/i.test(errorText) ? 'file_missing' : /HTTP Error|HTTPError|status code/i.test(errorText) ? 'http_error' : errorText ? 'other' : child.errorKind) ? { errorKind: /timed?\s*out|timeout/i.test(errorText) ? 'timeout' : /not found|no such file/i.test(errorText) ? 'file_missing' : /HTTP Error|HTTPError|status code/i.test(errorText) ? 'http_error' : errorText ? 'other' : child.errorKind } : {}),
        };
      }
      if (typeof value === 'string') {
        try { return summarizeToolOutput(JSON.parse(value), depth + 1); } catch { return { hasError: /error|exception|failed/i.test(value), ...( /error|exception|failed/i.test(value) ? { safeError: value.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]').replace(/https?:\/\/[^\s"']+/gi, '[url redacted]').replace(/\s+/g, ' ').slice(0, 240) } : {}) }; }
      }
      return { hasError: false };
    };
    console.warn('Hermes image transfer was not confirmed', {
      auditId, outputs: outputs.length,
      outputShapes: outputs.map(output => typeof output === 'string'
        ? { type: 'text', length: output.length, hasReceiptMarkers: /\bok\b/i.test(output) && /\bsize\b/i.test(output) }
        : { type: Array.isArray(output) ? 'array' : typeof output }),
      terminalResults: outputs.map(output => summarizeToolOutput(output)),
      streamEvents: Array.isArray(data?.diagnostics) ? data.diagnostics.slice(-8) : [],
    });
  }
  // The durable storage object is authoritative. Hermes terminal adapters can
  // wrap or omit stdout even when the upload endpoint returned HTTP 200.
  // requestImage verifies the exact object exists before accepting the image.
  return { path: transferPath, mediaType };
};

/** All destinations and fields are server-owned. One paid request, no provider retry. */
export async function requestImage(provider: AIProvider, model: string, input: Record<string, any>, db: any, key: string, auditId: string): Promise<Response> {
  const signal = AbortSignal.timeout(250_000);
  const { resolution, aspect_ratio, ...openaiInput } = input;
  if (provider === 'hermes') {
    const settings = await readHermesProviderSettings();
    if (!key || !settings.apiKey) return Response.json({ error: 'Hermes gateway API key is not configured.' }, { status: 503 });
    // Hermes exposes GPT-5.6 Luna through the Responses API image_generation
    // tool. Its gateway does not implement the standalone /images/generations
    // endpoint, even though the model supports image generation in Responses.
    // Hermes outputs are always normalized to PNG before entering the gallery.
    // Ask for the same canonical format so the gateway never picks an output
    // encoding the gallery pipeline does not expect.
    const format = 'png';
    const referenceImages: Array<{ image_url: string }> = Array.isArray(input.images) ? input.images : [];
    const referenceNote = referenceImages.length
      ? `\n\nReference handling: use the first attached image as the image_url argument to image_generate${referenceImages.length > 1 ? ' and all remaining attached images as reference_image_urls' : ''}. Preserve the referenced product package, logo, label, colors and proportions. Do not invent health or medical claims.`
        + referenceImages.map((image, index) => `\nReference ${index + 1} URL: ${image.image_url}`).join('')
      : '';
    const requestInput = referenceImages.length
      ? [{ role: 'user', content: [
        { type: 'input_text', text: `${input.prompt}${referenceNote}` },
        ...referenceImages.map(image => ({ type: 'input_image', image_url: image.image_url })),
      ] }]
      : input.prompt;
    const response = await fetch(`${settings.baseUrl.replace(/\/+$/, '')}/responses`, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Client-Request-Id': auditId },
      body: JSON.stringify({ model: settings.model, input: requestInput, stream: true,
        instructions: referenceImages.length
          ? 'Generate one image with the image_generate tool. The user message contains attached product reference image(s) and their source URL(s). Pass the first source URL as image_url and the rest as reference_image_urls. Preserve the exact identity and packaging of the product. Use only factual claims supplied by the user; do not add health or medical claims.'
          : 'Generate one image with the image_generation tool in the requested raster format. Return the image tool result without prose or Markdown.',
        tools: [{ type: 'image_generation', action: referenceImages.length ? 'edit' : 'generate', format,
          ...(typeof input.size === 'string' && input.size !== 'auto' ? { size: input.size } : {}),
          ...(input.quality ? { quality: input.quality } : {}),
          ...(input.background ? { background: input.background } : {}) }],
        tool_choice: { type: 'image_generation' }, user: input.user }),
    });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json') ? await response.json().catch(() => null) : null;
      const upstreamCode = payload?.error?.code;
      const safeCodes = new Set(['gateway_auth_failed', 'rate_limit_exceeded', 'insufficient_quota', 'invalid_model', 'model_not_found', 'unsupported_parameter', 'invalid_parameter', 'server_error', 'api_error']);
      const code = typeof upstreamCode === 'string' && safeCodes.has(upstreamCode) ? upstreamCode : `gateway_http_${response.status}`;
      return Response.json({ error: { message: 'Hermes gateway rejected image generation.', type: 'gateway_http_error', code } }, {
        status: response.status,
        headers: { 'x-request-id': response.headers.get('x-request-id') || '' },
      });
    }
    const data = await readHermesResponse(response);
    if (data?.error) return Response.json({ error: {
      message: 'Hermes image generation failed.',
      type: data.error.type === 'gateway_stream_error' ? 'gateway_stream_error' : 'gateway_error',
      ...(typeof data.error.code === 'string' && ['AbortError', 'TimeoutError', 'TypeError', 'StreamReadError', 'UpstreamError', 'gateway_auth_failed', 'rate_limit_exceeded', 'insufficient_quota', 'hermes_no_image_result', 'hermes_unsupported_image_format', 'hermes_transfer_failed', 'hermes_transfer_missing', 'hermes_transfer_storage_unavailable', 'gateway_http_400', 'gateway_http_401', 'gateway_http_403', 'gateway_http_404', 'gateway_http_408', 'gateway_http_413', 'gateway_http_422', 'gateway_http_429', 'gateway_http_500', 'gateway_http_502', 'gateway_http_503', 'gateway_http_504'].includes(data.error.code) ? { code: data.error.code } : {}),
    } }, { status: 502 });
    const image = Array.isArray(data?.output) ? data.output.find((item: any) => item?.type === 'image_generation_call') : null;
    const candidate: HermesImageCandidate | null = image?.candidate
      || findHermesImageCandidate(image?.result)
      || findHermesResponseImage(data);
    if (!candidate) {
      console.warn('Hermes image stream contained no recognized image result', { auditId, events: data?.diagnostics || [] });
      return Response.json({ error: { message: 'Hermes completed without returning an image.', type: 'gateway_error', code: 'hermes_no_image_result' } }, { status: 502 });
    }
    let imageBytes: Buffer;
    let hermesTempPath: string | undefined;
    if (candidate.kind === 'path') {
      const extension = candidate.value.toLowerCase().match(/\.(png|jpe?g|webp|avif|gif|tiff?|bmp)$/)?.[1];
      if (!extension) return Response.json({ error: { message: 'Hermes returned an unsupported image file.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      const normalizedExtension = (extension === 'jpeg' || extension === 'jpg' ? 'jpg' : extension === 'tiff' || extension === 'tif' ? 'tif' : extension) as HermesImageExtension;
      let transfer;
      try { transfer = await transferHermesImage({ ...settings, apiKey: key }, candidate.value, normalizedExtension, input, auditId); }
      catch (error) {
        return Response.json({ error: { message: 'Hermes could not confirm the image transfer to Banana Studio.', type: 'gateway_error', code: 'hermes_transfer_failed' } }, { status: 502 });
      }
      let file: Blob | null = null;
      let error: any = null;
      // Signed upload objects can have no end-user owner_id. Verify the
      // server-owned, user-scoped transfer path with service role so Storage
      // RLS does not mistake a successful Hermes upload for a missing object.
      const transferDb = createServiceRoleClient();
      if (!transferDb) return Response.json({ error: { message: 'Hermes uploaded an image, but secure storage verification is unavailable.', code: 'hermes_transfer_storage_unavailable' } }, { status: 503 });
      const transferStorage = transferDb.storage.from('media');
      // Storage metadata can lag behind a successful write. Keep checking with
      // bounded backoff so a delayed object is not mistaken for a failed transfer.
      const verifyDelays = [250, 500, 1_000, 1_500, 2_000, 3_000, 4_000, 5_000, 5_000, 5_000];
      for (let attempt = 0; attempt <= verifyDelays.length; attempt++) {
        const result = await transferStorage.download(transfer.path);
        file = result.data;
        error = result.error;
        if (file && !error) break;
        if (attempt < verifyDelays.length) await new Promise(resolve => setTimeout(resolve, verifyDelays[attempt]));
      }
      if (error || !file) {
        const status = Number(error?.statusCode || error?.status);
        const missing = status === 404 || /not.?found|object does not exist/i.test(String(error?.message || ''));
        console.warn('Hermes image transfer file was not found in storage', {
          auditId,
          storageCode: error?.statusCode || error?.name || 'missing_file',
          storageErrorKind: missing ? 'object_missing' : error ? 'storage_read_failed' : 'object_missing',
        });
        return Response.json({ error: {
          message: missing
            ? 'Hermes uploaded the image request, but the file did not appear in storage after repeated checks.'
            : 'Hermes uploaded the image request, but storage could not be checked after repeated attempts.',
          type: 'gateway_error', code: missing ? 'hermes_transfer_missing' : 'hermes_transfer_storage_unavailable',
        } }, { status: 502 });
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      imageBytes = bytes;
      // Leave the temporary object in place until the normal gallery object is
      // confirmed. If normalization or the final save fails, the Recover action
      // can still restore this already-generated file without another charge.
      hermesTempPath = transfer.path;
    } else if (candidate.kind === 'url') {
      let imageUrl: URL;
      try { imageUrl = new URL(candidate.value); } catch { return Response.json({ error: { message: 'Hermes returned an invalid image URL.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 }); }
      if (imageUrl.origin !== new URL(settings.baseUrl).origin || imageUrl.username || imageUrl.password) {
        return Response.json({ error: { message: 'Hermes returned an image outside its trusted origin.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      }
      // Gateways often return an authenticated media URL or a JSON envelope
      // (for example { b64_json }) from that URL. Fetch it with the same
      // credential and unwrap JSON instead of handing its bytes to sharp.
      let resolved = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        const file = await fetch(imageUrl, { redirect: 'error', signal, headers: { Authorization: `Bearer ${key}`, Accept: 'image/*, application/json' } });
        const contentLength = Number(file.headers.get('content-length'));
        if (!file.ok || (Number.isFinite(contentLength) && contentLength > 50 * 1024 * 1024)) {
          return Response.json({ error: { message: 'Hermes image download failed.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
        }
        let downloaded: Buffer;
        try { downloaded = await readBoundedResponse(file, 50 * 1024 * 1024); }
        catch { return Response.json({ error: { message: 'Hermes image exceeds the output limit.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 }); }
        const mediaType = (file.headers.get('content-type') || '').split(';')[0].toLowerCase();
        if (mediaType.startsWith('image/')) { imageBytes = downloaded; resolved = true; break; }
        if (mediaType.includes('json')) {
          let envelope: unknown;
          try { envelope = JSON.parse(downloaded.toString('utf8')); } catch { /* invalid JSON response */ }
          const nested = findHermesImageCandidate(envelope);
          if (nested && (nested.kind === 'data' || nested.kind === 'base64')) {
            imageBytes = parseHermesImageData(nested); resolved = true; break;
          }
          if (nested?.kind === 'url') {
            try { imageUrl = new URL(nested.value, imageUrl); } catch { break; }
            if (imageUrl.origin !== new URL(settings.baseUrl).origin || imageUrl.username || imageUrl.password) break;
            continue;
          }
        }
        // Some gateways omit content-type for raw PNG/JPEG responses.
        imageBytes = downloaded; resolved = true; break;
      }
      if (!resolved) return Response.json({ error: { message: 'Hermes image URL did not return supported image data.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
    } else {
      try { imageBytes = parseHermesImageData(candidate); }
      catch { return Response.json({ error: { message: 'Hermes returned an unsupported image encoding.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 }); }
    }
    try { imageBytes = await normalizeHermesRaster(imageBytes); }
    catch (error) {
      console.warn('Hermes image could not be decoded', {
        auditId, reason: error instanceof Error ? error.message.slice(0, 100) : 'unknown', candidate: candidate.kind,
        mediaType: candidate.mediaType || 'unspecified', byteLength: imageBytes.length,
        signature: imageBytes.subarray(0, 16).toString('hex'),
      });
      return Response.json({ error: { message: 'Hermes returned an image that could not be decoded. The gateway response was normalized as PNG; verify that the model returned a complete raster image.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
    }
    return Response.json({ data: [{ b64_json: imageBytes.toString('base64'), media_type: 'image/png' }], usage: data?.usage ?? null,
      output_format: 'png' }, { headers: { 'x-request-id': response.headers.get('x-request-id') || '', ...(hermesTempPath ? { 'x-hermes-transfer-path': hermesTempPath } : {}) } });
  }
  if (provider === 'codex' && model === 'gpt-image-2.5-sunburst') return requestCodexImage(input, url => providerImageData(db, url), signal);
  if (provider === 'openai') return fetch(`https://api.openai.com/v1/images/${input.images?.length ? 'edits' : 'generations'}`, {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Client-Request-Id': auditId }, body: JSON.stringify(openaiInput),
  });
  if (provider === 'openrouter') {
    const sunburst = model === 'gpt-image-2.5-sunburst';
    const endpoint = sunburst ? 'openai' : model === 'gemini-3-pro-image-preview' ? 'google-ai-studio/global' : 'google-ai-studio';
    const body = { model: OPENROUTER_MODELS[model], prompt: input.prompt, n: 1,
      ...(sunburst ? { size: input.size, quality: input.quality, background: input.background, output_format: input.output_format }
        : { resolution: input.resolution, aspect_ratio: input.aspect_ratio, output_format: 'png' }),
      ...(input.images?.length ? { input_references: input.images.map((image: any) => ({ type: 'image_url', image_url: { url: image.image_url } })) } : {}),
      provider: { only: [endpoint], allow_fallbacks: false, ...(sunburst ? { options: { openai: { moderation: input.moderation } } } : {}) },
    };
    return fetch('https://openrouter.ai/api/v1/images', { method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-OpenRouter-Title': 'Banana Studio' }, body: JSON.stringify(body) });
  }
  if (provider === 'fal') {
    const sunburst = model === 'gpt-image-2.5-sunburst';
    const body = sunburst ? { prompt: input.prompt, image_size: input.size === 'auto' ? 'auto' : Object.fromEntries(input.size.split('x').map(Number).map((n: number, i: number) => [i ? 'height' : 'width', n])),
      quality: input.quality, num_images: 1, output_format: input.output_format, background: input.background, sync_mode: true,
      ...(input.images?.length ? { image_urls: input.images.map((image: any) => image.image_url) } : {}),
    } : { prompt: input.prompt, aspect_ratio: input.aspect_ratio, resolution: input.resolution, num_images: 1, output_format: 'png', sync_mode: true, ...(model === 'gemini-nano-banana-2.1' ? { thinking_level: 'high' } : {}), ...(input.images?.length ? { image_urls: input.images.map((image: any) => image.image_url) } : {}) };
    const endpoint = imageProviderModel(provider, model, !!input.images?.length);
    const response = await fetch(`https://fal.run/${endpoint}`, {
      method: 'POST', redirect: 'error', signal, headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) return response;
    const value = await response.json();
    const image = value?.images?.[0];
    let bytes: Buffer;
    const data = typeof image?.url === 'string' && image.url.match(/^data:image\/(?:png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/);
    if (data) bytes = Buffer.from(data[1], 'base64');
    else {
      const url = new URL(image?.url);
      if (url.protocol !== 'https:' || !(url.hostname === 'fal.media' || url.hostname.endsWith('.fal.media'))) throw new Error('fal.ai returned an unsupported image location.');
      const file = await fetch(url, { redirect: 'error', signal });
      if (!file.ok || Number(file.headers.get('content-length')) > 50 * 1024 * 1024) throw new Error('Generated image download failed.');
      bytes = Buffer.from(await file.arrayBuffer());
    }
    if (bytes.length > 50 * 1024 * 1024) throw new Error('Generated image exceeds the output limit.');
    return Response.json({ data: [{ b64_json: bytes.toString('base64') }], output_format: input.output_format }, { headers: { 'x-request-id': response.headers.get('x-fal-request-id') || '' } });
  }
  if (provider === 'gemini' && model.startsWith('gemini-')) {
    const parts: any[] = [];
    for (const image of input.images || []) {
      const data = await providerImageData(db, image.image_url);
      const match = data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s);
      if (!match) throw new Error('This reference could not be prepared for Gemini.');
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
    parts.push({ text: input.prompt });
    const result = await new GoogleGenAI({ apiKey: key }).models.generateContent({ model, contents: { parts },
      config: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: input.aspect_ratio, imageSize: input.resolution },
        abortSignal: signal, httpOptions: { timeout: 250_000 } } });
    const output = result.candidates?.[0]?.content?.parts?.find(part => part.inlineData?.data)?.inlineData;
    return Response.json({ data: output?.data ? [{ b64_json: output.data, media_type: output.mimeType }] : [], usage: result.usageMetadata, output_format: output?.mimeType?.split('/')[1] || 'png' });
  }
  throw new Error('Unsupported image provider route.');
}
