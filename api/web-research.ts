import type { VercelRequest, VercelResponse } from '@vercel/node';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { applyCors, requireUser } from './_lib/auth.js';
import { createTaskDeadline } from '../src/lib/shared/asyncTask.js';

export const config = { maxDuration: 30 };
const MAX_SOURCE_CHARS = 4_500;
const MAX_HTML_BYTES = 1_000_000;

const isPublicIp = (address: string) => {
  const version = isIP(address);
  if (version === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254
      || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 0 || b === 168)
      || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19));
  }
  if (version === 6) {
    const value = address.toLowerCase();
    if (value.startsWith('::ffff:')) return isPublicIp(value.slice(7));
    return value !== '::' && value !== '::1' && !value.startsWith('fc') && !value.startsWith('fd')
      && !value.startsWith('fe8') && !value.startsWith('fe9') && !value.startsWith('fea') && !value.startsWith('feb')
      && !value.startsWith('2001:db8:');
  }
  return false;
};

const validatePublicUrl = async (value: string): Promise<URL> => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') throw new Error('Only public HTTPS source links are supported.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || isIP(host) && !isPublicIp(host)) {
    throw new Error('The source link must use a public internet domain.');
  }
  if (!isIP(host)) {
    const addresses = await lookup(host, { all: true, verbatim: true });
    if (!addresses.length || addresses.some(item => !isPublicIp(item.address))) throw new Error('The source domain did not resolve to a public address.');
  }
  return url;
};

const decodeHtml = (value: string) => value
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&').replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Math.min(0x10ffff, Number(number))))
  .replace(/&#x([\da-f]+);/gi, (_, number) => String.fromCodePoint(Math.min(0x10ffff, parseInt(number, 16))));

const plainText = (html: string) => decodeHtml(html
  .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6]|article|section|tr)>/gi, '\n')
  .replace(/<[^>]*>/g, ' '))
  .replace(/[\t\u00a0 ]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const fetchHtml = async (initialUrl: URL): Promise<{ url: string; html: string } | null> => {
  let url = initialUrl;
  for (let attempt = 0; attempt < 3; attempt++) {
    await validatePublicUrl(url.href);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7_000);
    try {
      const response = await fetch(url, { redirect: 'manual', signal: controller.signal, headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AtomicStudioResearch/1.0; +https://atomic-studio-kappa.vercel.app)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
      } });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) return null;
        url = new URL(location, url);
        continue;
      }
      const type = response.headers.get('content-type') || '';
      const size = Number(response.headers.get('content-length') || 0);
      if (!response.ok || !/text\/html|application\/xhtml\+xml|text\/plain/i.test(type) || size > MAX_HTML_BYTES) return null;
      if (!response.body) return null;
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (total < MAX_HTML_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value.subarray(0, MAX_HTML_BYTES - total);
        chunks.push(chunk);
        total += chunk.byteLength;
        if (chunk.byteLength !== value.byteLength) { await reader.cancel(); break; }
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return { url: response.url || url.href, html: new TextDecoder().decode(bytes) };
    } catch { return null; }
    finally { clearTimeout(timer); }
  }
  return null;
};

const searchWeb = async (query: string): Promise<Array<{ title: string; url: string; excerpt: string }>> => {
  if (!query.trim()) return [];
  const response = await fetchHtml(new URL(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query.slice(0, 240))}`));
  if (!response) throw new Error('Web search is temporarily unavailable. Try again or turn off web research.');
  const anchors = [...response.html.matchAll(/<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const snippets = [...response.html.matchAll(/<a\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>|<div\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)];
  const results: Array<{ title: string; url: string; excerpt: string }> = [];
  for (let index = 0; index < anchors.length && results.length < 6; index++) {
    try {
      const href = decodeHtml(anchors[index][1]);
      const candidate = new URL(href, response.url);
      const destination = candidate.hostname.endsWith('duckduckgo.com')
        ? candidate.searchParams.get('uddg') || candidate.searchParams.get('u') || '' : candidate.href;
      const checked = await validatePublicUrl(destination);
      const title = plainText(anchors[index][2]).slice(0, 180);
      if (title && !results.some(item => new URL(item.url).hostname === checked.hostname)) {
        results.push({ title, url: checked.href, excerpt: plainText(snippets[index]?.[1] || snippets[index]?.[2] || '').slice(0, 500) });
      }
    } catch { /* Ignore malformed and non-public search results. */ }
  }
  return results;
};

const pageSource = async (candidate: { title: string; url: string; excerpt: string }) => {
  try {
    const page = await fetchHtml(await validatePublicUrl(candidate.url));
    if (!page) {
      if (!candidate.excerpt) return null;
      const url = new URL(candidate.url);
      return { title: candidate.title, url: url.href, domain: url.hostname, content: candidate.excerpt.slice(0, MAX_SOURCE_CHARS) };
    }
    const title = plainText(page.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || candidate.title).slice(0, 180);
    const description = plainText(page.html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']*)["'][^>]*>/i)?.[1] || '');
    const article = page.html.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i)?.[1] || page.html;
    const content = plainText(article).slice(0, MAX_SOURCE_CHARS);
    if (!content && !candidate.excerpt && !description) return null;
    const url = new URL(page.url);
    return { title: title || candidate.title, url: url.href, domain: url.hostname, content: [description, content, candidate.excerpt].filter(Boolean).join('\n').slice(0, MAX_SOURCE_CHARS) };
  } catch { return null; }
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const task = createTaskDeadline(15_000);
  const user = await requireUser(req, res, task.signal).finally(() => task.dispose());
  if (!user) return;
  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
  if (typeof body?.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 3_000) return res.status(400).json({ error: 'Enter caption instructions up to 3,000 characters.' });
  const prompt = body.prompt.trim();
  const explicitUrls: string[] = [...new Set<string>(prompt.match(/(?:https?:\/\/)?(?:www\.)?[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+(?:\/[^\s<>"')\]]*)?/gi) || [])]
    .filter(value => value.includes('.') && !/^(https?:\/\/)?(instagram|facebook|twitter|x)\.com\b/i.test(value)).slice(0, 4);
  const direct: Array<{ title: string; url: string; excerpt: string }> = [];
  for (const value of explicitUrls) {
    try {
      const clean = value.replace(/[.,!?;:]+$/, '');
      const url = await validatePublicUrl(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
      direct.push({ title: url.hostname, url: url.href, excerpt: '' });
    } catch { /* Invalid URLs are ignored; web search can still use the request text. */ }
  }
  const query = prompt.replace(/https?:\/\/[^\s<>"')\]]+/gi, ' ').replace(/\s+/g, ' ').trim();
  try {
    let search: Array<{ title: string; url: string; excerpt: string }> = [];
    try { search = await searchWeb(query); }
    catch (error) { if (!direct.length) throw error; }
    const candidates = [...direct, ...search].filter((item, index, all) => all.findIndex(other => other.url === item.url) === index).slice(0, 6);
    const fetched = await Promise.all(candidates.map(pageSource));
    const sources = fetched.filter((source): source is NonNullable<typeof source> => Boolean(source)).slice(0, 6);
    if (!sources.length) return res.status(502).json({ error: 'No readable public web sources were found. Check the URLs or turn off web research.' });
    return res.status(200).json({ sources });
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'Web research failed. Try again shortly.' });
  }
}
