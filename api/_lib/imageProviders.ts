import { GoogleGenAI } from '@google/genai';
import { OPENROUTER_MODELS, type AIProvider } from '../../src/lib/providers.js';
import { providerImageData } from './providerMedia.js';
import { requestCodexImage } from './codexImage.js';
import { readHermesProviderSettings } from './hermesSettings.js';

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
  const diagnostics = new Set<string>();
  const callNames = new Map<string, string>();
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
    if (diagnostics.size < 32) {
      const eventType = typeof event?.type === 'string' ? event.type.slice(0, 80) : 'untyped';
      const item = event?.item || event?.output_item;
      const itemType = item?.type;
      const itemName = typeof item?.name === 'string' ? item.name.slice(0, 60) : '';
      if (itemType === 'function_call' && typeof item?.call_id === 'string' && itemName) callNames.set(item.call_id, itemName);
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
      diagnostics.add(`${eventType}${itemType ? ` item=${String(itemType).slice(0, 60)}` : ''}${itemName ? ` name=${itemName}` : ''}${outputCall ? ` for=${outputCall}` : ''}${itemFields ? ` itemFields=${itemFields}` : ''}${outputShape ? ` ${outputShape}` : ''}${outputTypes.length ? ` responseOutput=${outputTypes.join(';')}` : ''} fields=${Object.keys(event).slice(0, 12).join(',')}`);
    }
    if (event?.type === 'error' || event?.type === 'response.failed') streamError = safeStreamError(event?.error || event?.response?.error || event);
    // Hermes follows the Responses API streaming contract: the completed image
    // result can arrive on its own terminal event instead of inside `item`.
    if (event?.type === 'response.image_generation_call.completed' && typeof event.result === 'string') {
      result = { type: 'image_generation_call', result: event.result };
    }
    const item = event?.item || event?.output_item || event?.response?.output?.find((value: any) => value?.type === 'image_generation_call');
    if (item?.type === 'image_generation_call' && typeof item.result === 'string') result = item;
    if (item?.type === 'function_call_output' && callNames.get(item.call_id) === 'image_generate') {
      const content = Array.isArray(item.output) ? item.output : [];
      for (const part of content) {
        if (typeof part?.text !== 'string') continue;
        try {
          const payload = JSON.parse(part.text);
          const image = typeof payload?.image === 'string' ? payload.image
            : typeof payload?.image?.url === 'string' ? payload.image.url
              : typeof payload?.image?.data === 'string' ? payload.image.data
                : typeof payload?.image?.b64_json === 'string' ? payload.image.b64_json
                  : typeof payload?.result === 'string' ? payload.result : null;
          if (typeof image === 'string' && image) result = { type: 'image_generation_call', result: image };
        } catch { /* tool may return a non-JSON text message */ }
      }
    }
    if (event?.type === 'response.completed' && event.response) {
      result = event.response.output?.find((value: any) => value?.type === 'image_generation_call' && typeof value.result === 'string') || result;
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
  return { output: result ? [result] : [], usage: undefined, diagnostics: [...diagnostics] };
};

/** All destinations and fields are server-owned. One paid request, no provider retry. */
export async function requestImage(provider: AIProvider, model: string, input: Record<string, any>, db: any, key: string, auditId: string): Promise<Response> {
  const signal = AbortSignal.timeout(250_000);
  const { resolution, aspect_ratio, ...openaiInput } = input;
  if (provider === 'hermes') {
    if (input.images?.length) return Response.json({ error: 'Hermes currently supports text-to-image generation only. Remove reference images to continue.' }, { status: 400 });
    const settings = await readHermesProviderSettings();
    if (!key || !settings.apiKey) return Response.json({ error: 'Hermes gateway API key is not configured.' }, { status: 503 });
    // Hermes exposes GPT-5.6 Luna through the Responses API image_generation
    // tool. Its gateway does not implement the standalone /images/generations
    // endpoint, even though the model supports image generation in Responses.
    const format = ['png', 'jpeg', 'webp'].includes(String(input.output_format)) ? input.output_format : 'png';
    const response = await fetch(`${settings.baseUrl.replace(/\/+$/, '')}/responses`, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Client-Request-Id': auditId },
      body: JSON.stringify({ model: settings.model, input: input.prompt, stream: true,
        tools: [{ type: 'image_generation', action: 'generate', format,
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
      ...(typeof data.error.code === 'string' && ['AbortError', 'TimeoutError', 'TypeError', 'StreamReadError', 'UpstreamError', 'gateway_auth_failed', 'rate_limit_exceeded', 'insufficient_quota', 'hermes_no_image_result', 'hermes_unsupported_image_format', 'gateway_http_400', 'gateway_http_401', 'gateway_http_403', 'gateway_http_404', 'gateway_http_408', 'gateway_http_413', 'gateway_http_422', 'gateway_http_429', 'gateway_http_500', 'gateway_http_502', 'gateway_http_503', 'gateway_http_504'].includes(data.error.code) ? { code: data.error.code } : {}),
    } }, { status: 502 });
    const image = Array.isArray(data?.output) ? data.output.find((item: any) => item?.type === 'image_generation_call') : null;
    if (typeof image?.result !== 'string' || !image.result) {
      console.warn('Hermes image stream contained no recognized image result', { auditId, events: data?.diagnostics || [] });
      return Response.json({ error: { message: 'Hermes completed without returning an image.', type: 'gateway_error', code: 'hermes_no_image_result' } }, { status: 502 });
    }
    let imageResult = image.result;
    if (imageResult.startsWith('/') || imageResult.startsWith('~/') || /^[a-zA-Z]:\\\\/.test(imageResult)) {
      const mediaUrl = new URL('/api/media', settings.baseUrl);
      mediaUrl.searchParams.set('path', imageResult);
      const mediaResponse = await fetch(mediaUrl, { redirect: 'error', signal, headers: { Authorization: `Bearer ${key}` } });
      if (!mediaResponse.ok) return Response.json({ error: { message: 'Hermes could not provide the generated image file.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      const media = await mediaResponse.json().catch(() => null);
      if (typeof media?.data_url !== 'string' || media.data_url.length > 70 * 1024 * 1024) {
        return Response.json({ error: { message: 'Hermes returned invalid image file data.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      }
      imageResult = media.data_url;
    }
    if (/^https:\/\//i.test(imageResult)) {
      const imageUrl = new URL(imageResult);
      if (imageUrl.origin !== new URL(settings.baseUrl).origin || imageUrl.username || imageUrl.password) {
        return Response.json({ error: { message: 'Hermes returned an image outside its trusted origin.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      }
      const file = await fetch(imageUrl, { redirect: 'error', signal });
      const mediaType = (file.headers.get('content-type') || '').split(';')[0].toLowerCase();
      if (!file.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(mediaType)) {
        return Response.json({ error: { message: 'Hermes image download failed.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!bytes.length || bytes.length > 50 * 1024 * 1024) return Response.json({ error: { message: 'Hermes image exceeds the output limit.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
      imageResult = `data:${mediaType};base64,${bytes.toString('base64')}`;
    }
    const match = imageResult.match(/^(?:data:(image\/(?:png|jpeg|webp));base64,)?([a-zA-Z0-9+/=]+)$/);
    if (!match) {
      let returnedHost = '';
      try { returnedHost = new URL(imageResult).hostname; } catch { /* not a URL */ }
      const kind = /^data:/i.test(imageResult) ? `data_uri:${imageResult.slice(5, 30).split(/[;,]/)[0]}`
        : returnedHost ? 'https_url'
          : /^[a-zA-Z0-9+/=]+$/.test(imageResult) ? 'base64'
            : /!\[[^\]]*\]\(https:\/\//i.test(imageResult) ? 'markdown_url' : 'other_text';
      console.warn('Hermes returned an unsupported image encoding', { auditId, kind, returnedHost, length: imageResult.length });
      return Response.json({ error: { message: 'Hermes returned an unsupported image format.', type: 'gateway_error', code: 'hermes_unsupported_image_format' } }, { status: 502 });
    }
    const mediaType = match[1] || `image/${format}`;
    return Response.json({ data: [{ b64_json: match[2], media_type: mediaType }], usage: data?.usage ?? null,
      output_format: mediaType.split('/')[1] }, { headers: { 'x-request-id': response.headers.get('x-request-id') || '' } });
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
