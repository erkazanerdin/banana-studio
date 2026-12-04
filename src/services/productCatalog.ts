import { getSession } from './authService';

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

export interface NovaCatalogSnapshot {
  products: NovaCatalogProduct[];
  refreshedAt: string;
  cached: boolean;
}

export async function loadNovaProductCatalog(): Promise<NovaCatalogSnapshot> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Yeniden giriş yapıp ürün kataloğunu yükleyin.');
  const response = await fetch('/api/product-catalog', {
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `Ürün kataloğu yüklenemedi (HTTP ${response.status}).`);
  if (!Array.isArray(data?.products) || !data.products.length || typeof data?.refreshedAt !== 'string') {
    throw new Error('Nova Glutensiz ürün kataloğundan geçerli ürün alınamadı.');
  }
  return data as NovaCatalogSnapshot;
}
