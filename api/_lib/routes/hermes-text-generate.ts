import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createUserScopedClient, requireUser } from '../auth.js';
import { providerKeyForUser } from '../providerSecrets.js';
import { readHermesProviderSettings } from '../hermesSettings.js';
import { startPaidRequest } from '../openaiGuard.js';
import { createTaskDeadline, waitForTask } from '../../../src/lib/shared/asyncTask.js';
import { buildBrainstormOutputFormat, brainstormOutputInstruction, isBrainstormCount, normalizeBrainstormOutput, YOUTUBE_ANALYSIS_FORMAT } from '../textOutputFormats.js';

export const config = { maxDuration: 300 };
const ACTIONS = ['enhance', 'video_enhance', 'brainstorm', 'variation'];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = createTaskDeadline(15_000);
  const user = await requireUser(req, res, auth.signal).finally(() => auth.dispose());
  if (!user) return;
  const key = await providerKeyForUser(user.id, 'hermes');
  if (!key) return res.status(403).json({ error: 'Hermes is not configured or enabled for your account. Ask an administrator to enable access.' });
  let settings;
  try { settings = await readHermesProviderSettings(); }
  catch { return res.status(503).json({ error: 'Hermes settings are unavailable. Contact the administrator.' }); }

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body' }); }
  if (body?.model !== 'hermes') return res.status(400).json({ error: 'Unsupported text model' });
  const parts = body?.contents?.parts;
  const context = body?.usageContext;
  if (!ACTIONS.includes(context?.action) || typeof context?.prompt !== 'string') return res.status(400).json({ error: 'Invalid text feature.' });
  if (!Array.isArray(parts) || !parts.length || parts.length > 256 || !parts.some(part => typeof part?.text === 'string' && part.text.trim())) {
    return res.status(400).json({ error: 'Provide text and optional image references.' });
  }
  if (parts.some((part: any) => part?.fileData)) return res.status(400).json({ error: 'Use Gemini for YouTube video analysis. Hermes supports text and image references.' });
  const wardrobe = body.brainstormFormat === 'wardrobe';
  if (body.brainstormFormat != null && (!wardrobe || context.action !== 'brainstorm')) return res.status(400).json({ error: 'Invalid Brainstorm output format.' });
  if (body.brainstormCount != null && (context.action !== 'brainstorm' || !isBrainstormCount(body.brainstormCount))) return res.status(400).json({ error: 'Invalid Brainstorm idea count.' });
  if (body.outputFormat != null && (body.outputFormat !== 'youtube_analysis' || context.action !== 'enhance' || body.brainstormFormat != null)) return res.status(400).json({ error: 'Invalid analysis output format.' });
  if (Buffer.byteLength(JSON.stringify(parts), 'utf8') > 4_100_000) return res.status(413).json({ error: 'Reference images are too large. Use fewer or smaller images.' });
  const content: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (typeof part?.text === 'string' && !part.inlineData) content.push({ type: 'text', text: part.text });
    else if (part?.text == null && IMAGE_TYPES.includes(part?.inlineData?.mimeType)
      && typeof part.inlineData.data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(part.inlineData.data)) {
      content.push({ type: 'image_url', image_url: { url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` } });
    } else return res.status(400).json({ error: 'Unsupported reference content. Use text or JPEG, PNG, WebP images.' });
  }

  const guard = await startPaidRequest(req, res, user, 'text', 'Hermes');
  if (!guard) return;
  const deadline = createTaskDeadline(250_000);
  let providerStatus: number | undefined;
  let providerRequestId: string | null = null;
  let outcome: 'completed' | 'failed' = 'failed';
  try {
    const analysis = body.outputFormat === 'youtube_analysis';
    const format = analysis ? YOUTUBE_ANALYSIS_FORMAT : context.action === 'brainstorm' ? buildBrainstormOutputFormat(wardrobe, body.brainstormCount) : undefined;
    const system = analysis
      ? 'Prepare the requested factual episode analysis using only supplied observations. Report unknowns honestly; never invent events, identities, prices, outcomes or timestamps. Return exactly the requested JSON object.'
      : 'Complete the requested prompt-writing task using the supplied brief and references. Make reasonable creative decisions without follow-up questions. Return only the finished deliverable.'
        + (context.action === 'brainstorm' ? brainstormOutputInstruction(wardrobe, body.brainstormCount) : '');
    const response = await waitForTask(fetch(`${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST', redirect: 'error',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ model: settings.model,
        messages: [{ role: 'system', content: system }, { role: 'user', content }],
        max_tokens: 32768, stream: false,
        ...(format ? { response_format: { type: 'json_schema', json_schema: { name: format.name, strict: format.strict, schema: format.schema } } } : {}),
      }), signal: deadline.signal,
    }), deadline.signal);
    providerStatus = response.status;
    const data = await waitForTask(response.json().catch(() => null), deadline.signal);
    providerRequestId = typeof data?.id === 'string' ? data.id : null;
    if (!response.ok) {
      const error = response.status === 522 || response.status === 524 || response.status === 504
        ? `Hermes gateway could not reach or receive a timely response from its upstream service (HTTP ${response.status}). This is a Hermes server availability issue, not a model ID error. Check the Hermes server and try again later.`
        : response.status >= 500
          ? `Hermes gateway failed while processing the text request (HTTP ${response.status}). Check Hermes server logs and upstream availability.`
          : `Hermes rejected the text request (HTTP ${response.status}). Check the model ID and gateway support.`;
      return res.status(response.status >= 500 ? 502 : response.status).json({ error });
    }
    const choice = data?.choices?.[0];
    if (choice?.finish_reason !== 'stop' && choice?.finish_reason !== 'length') return res.status(502).json({ error: 'Hermes returned an incomplete response. Shorten the request and try again.' });
    let text = typeof choice?.message?.content === 'string' ? choice.message.content : '';
    if (!text.trim()) return res.status(502).json({ error: 'Hermes returned an empty response. Try again.' });
    if (context.action === 'brainstorm') {
      const normalized = normalizeBrainstormOutput(text, wardrobe, body.brainstormCount);
      if (!normalized) return res.status(502).json({ error: 'Hermes did not return Brainstorm ideas in the expected format. Try again.' });
      text = normalized;
    }
    if (analysis) {
      let value: any;
      try { value = JSON.parse(text); } catch { /* validate below */ }
      if (typeof value?.videoAvailable !== 'boolean' || typeof value.brief !== 'string' || typeof value.premise !== 'string'
        || typeof value.limitation !== 'string' || !Array.isArray(value.evidence)) return res.status(502).json({ error: 'Hermes did not return the analysis in the expected format.' });
    }
    let usageLogged = false;
    let usageLoggingPending = false;
    const accounting = createTaskDeadline(5_000);
    try {
      const { error } = await waitForTask(createUserScopedClient(req).from('usage_logs').insert({
        user_id: user.id, action: context.action, model: 'hermes', prompt: context.prompt.slice(0, 500), image_count: 0, estimated_cost: 0,
      }).abortSignal(accounting.signal), accounting.signal);
      usageLogged = !error;
    } catch { usageLoggingPending = true; }
    finally { accounting.dispose(); }
    const result = { text, candidates: null, provider: 'hermes', providerModel: settings.model,
      usageMetadata: { provider: 'hermes', hermesUsage: data?.usage ?? null, usageLogged, usageLoggingPending }, requestId: guard.id };
    outcome = 'completed';
    await guard.finish('completed', providerRequestId, providerStatus);
    return res.status(200).json(result);
  } catch (error: any) {
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return res.status(timeout ? 504 : 502).json({ error: timeout ? 'Hermes response timed out. Shorten the request and try again.' : 'Hermes could not complete the text request.' });
  } finally {
    deadline.dispose();
    await guard.finish(outcome, providerRequestId, providerStatus);
  }
}
