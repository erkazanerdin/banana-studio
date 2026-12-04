import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, requireUser } from './_lib/auth.js';

export const config = { maxDuration: 30 };

const CATALOG_URL = 'https://www.novaglutensiz.com/wp-json/wc/store/v1/products';
const MAX_PRODUCTS = 500;
const CACHE_MS = 10 * 60_000;

export interface NovaCatalogProduct {
  id: number;
  name: string;
  url: string;
  description: string;
  shortDescription: string;
  categories: string[];
  price: number | null;
  currency: string;
  imageUrl: string;
  inStock: boolean;
}

let cache: { expiresAt: number; products: NovaCatalogProduct[]; refreshedAt: string } | undefined;

const cleanText = (value: unknown, maxLength: number): string => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, maxLength);
};

const allowedNovaUrl = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (url.hostname === 'novaglutensiz.com' || url.hostname.endsWith('.novaglutensiz.com')) ? url.href : '';
  } catch { return ''; }
};

const parsePrice = (product: any): number | null => {
  const raw = product?.prices?.price;
  const decimals = Number(product?.prices?.currency_minor_unit);
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0 || decimals > 4) return null;
  const price = Number(raw) / (10 ** decimals);
  return Number.isFinite(price) ? price : null;
};

const readCatalog = async (signal: AbortSignal) => {
  const products: NovaCatalogProduct[] = [];
  let pageCount = 1;
  for (let page = 1; page <= Math.min(5, pageCount); page++) {
    const url = new URL(CATALOG_URL);
    url.searchParams.set('per_page', '100');
    url.searchParams.set('page', String(page));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetch(url, { redirect: 'error', signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      if (!Array.isArray(payload)) throw new Error('Unexpected product feed response');
      const headerPages = Number(response.headers.get('x-wp-totalpages') || '1');
      if (page === 1 && Number.isFinite(headerPages) && headerPages > 0) pageCount = Math.min(5, Math.floor(headerPages));
      for (const product of payload as any[]) {
        const id = Number(product?.id);
        const productUrl = allowedNovaUrl(product?.permalink);
        const name = cleanText(product?.name, 180);
        if (!Number.isSafeInteger(id) || id <= 0 || !name || !productUrl) continue;
        const image = Array.isArray(product?.images) ? product.images.find((item: any) => allowedNovaUrl(item?.src)) : undefined;
        const categories = Array.isArray(product?.categories)
          ? product.categories.map((item: any) => cleanText(item?.name, 80)).filter(Boolean).slice(0, 8)
          : [];
        products.push({
          id,
          name,
          url: productUrl,
          description: cleanText(product?.description, 1_200),
          shortDescription: cleanText(product?.short_description, 360),
          categories,
          price: parsePrice(product),
          currency: cleanText(product?.prices?.currency_code, 3) || 'TRY',
          imageUrl: image ? allowedNovaUrl(image.src) : '',
          inStock: product?.is_in_stock === true,
        });
        if (products.length >= MAX_PRODUCTS) break;
      }
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    }
    if (products.length >= MAX_PRODUCTS) break;
  }
  if (!products.length) throw new Error('The public WooCommerce product catalog returned no readable products.');
  return products;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;

  if (cache && cache.expiresAt > Date.now()) {
    return res.status(200).json({ products: cache.products, refreshedAt: cache.refreshedAt, cached: true });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const products = await readCatalog(controller.signal);
    cache = { products, refreshedAt: new Date().toISOString(), expiresAt: Date.now() + CACHE_MS };
    return res.status(200).json({ products, refreshedAt: cache.refreshedAt, cached: false });
  } catch (error) {
    console.warn('Nova Glutensiz catalog fetch failed:', error instanceof Error ? error.message : 'unknown error');
    return res.status(502).json({ error: 'Nova Glutensiz ürün kataloğu okunamadı. Ürün kataloğunun herkese açık olduğundan emin olun ve yeniden deneyin.' });
  } finally {
    clearTimeout(timeout);
  }
}
