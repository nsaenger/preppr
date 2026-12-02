// Open Food Facts client (README §2.6). Opt-in per device; requests go straight from the browser to
// openfoodfacts.org, so neither the Preppr server nor anyone else learns what was searched.
// Data is ODbL-licensed; the app shows attribution.
import { Injectable } from '@angular/core';
import { NUTRIENTS, type CatalogItem, type Content, type Nutrition } from '@preppr/core';

const BASE = 'https://world.openfoodfacts.org';
const FIELDS = 'code,product_name,brands,quantity,product_quantity,product_quantity_unit,categories_tags,nutriments';
const SEARCH_GAP_MS = 6_500; // OFF allows ~10 searches/min; stay below it

interface OffProduct {
  code?: string;
  product_name?: string;
  brands?: string;
  quantity?: string;
  product_quantity?: number | string;
  product_quantity_unit?: string;
  categories_tags?: string[];
  nutriments?: Record<string, number | string | undefined>;
}

const OFF_KEYS: Record<(typeof NUTRIENTS)[number], string> = {
  kcal: 'energy-kcal_100g',
  carbs: 'carbohydrates_100g',
  sugars: 'sugars_100g',
  fat: 'fat_100g',
  saturatedFat: 'saturated-fat_100g',
  protein: 'proteins_100g',
  fiber: 'fiber_100g',
  salt: 'salt_100g',
};

const n = (v: unknown) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const isWater = (tags: string[] = []) => tags.some((t) => /^en:(natural-)?(mineral-|spring-)?waters$/.test(t));

function content(p: OffProduct): Content | undefined {
  const amount = n(p.product_quantity);
  const unit = (p.product_quantity_unit ?? '').toLowerCase();
  if (!amount || amount <= 0) return undefined;
  if (unit === 'g') return { amount, unit: 'g' };
  if (unit === 'kg') return { amount: amount * 1000, unit: 'g' };
  if (unit === 'ml') return { amount, unit: 'ml' };
  if (unit === 'cl') return { amount: amount * 10, unit: 'ml' };
  if (unit === 'l') return { amount: amount * 1000, unit: 'ml' };
  return undefined;
}

function nutrition(p: OffProduct): Nutrition | undefined {
  const src = p.nutriments ?? {};
  const kcal = n(src['energy-kcal_100g']) ?? (n(src['energy-kj_100g']) !== null ? n(src['energy-kj_100g'])! / 4.184 : null);
  const values = NUTRIENTS.map((k) => (k === 'kcal' ? kcal : n(src[OFF_KEYS[k]])));
  if (values.every((v) => v === null)) return undefined;
  return Object.fromEntries(NUTRIENTS.map((k, i) => [k, values[i] ?? 0])) as unknown as Nutrition;
}

/** Maps an OFF product to a catalog template: water → Water category in bottles, the rest → Food. */
export function toTemplate(p: OffProduct): CatalogItem | null {
  const code = (p.code ?? '').trim();
  const product = (p.product_name ?? '').trim();
  if (!/^[0-9A-Za-z-]{1,64}$/.test(code) || !product) return null;
  const brand = (p.brands ?? '').split(',')[0]!.trim();
  const name = brand && !product.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${product}` : product;
  const water = isWater(p.categories_tags);
  const c = content(p);
  const unit = water ? 'bottle' : c?.unit === 'ml' ? 'bottle' : c ? 'pack' : 'piece';
  const nut = water ? undefined : nutrition(p);
  return {
    barcode: code,
    name: name.slice(0, 120),
    categoryId: water ? 'water' : 'food',
    unit,
    ...(c && (!water || c.unit === 'ml') ? { content: c } : {}),
    traitData: nut ? { nutrition: nut } : {},
    source: 'openfoodfacts',
  };
}

@Injectable({ providedIn: 'root' })
export class OpenFoodFacts {
  private readonly cache = new Map<string, CatalogItem[]>();
  private lastSearch = 0;

  /** Name search; cached per query and throttled to OFF's search rate limit. */
  async search(query: string, signal?: AbortSignal): Promise<CatalogItem[]> {
    const q = query.trim().toLowerCase();
    const hit = this.cache.get(q);
    if (hit) return hit;
    const wait = this.lastSearch + SEARCH_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (signal?.aborted) return [];
    this.lastSearch = Date.now();
    const url = `${BASE}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=12&fields=${FIELDS}`;
    const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('off_unavailable');
    const data = (await res.json()) as { products?: OffProduct[] };
    const items = (data.products ?? []).map(toTemplate).filter((x): x is CatalogItem => !!x);
    this.cache.set(q, items);
    return items;
  }

  async product(barcode: string): Promise<CatalogItem | null> {
    const res = await fetch(`${BASE}/api/v2/product/${encodeURIComponent(barcode)}?fields=${FIELDS}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('off_unavailable');
    const data = (await res.json()) as { status?: number; product?: OffProduct };
    return data.status === 1 && data.product ? toTemplate({ ...data.product, code: data.product.code ?? barcode }) : null;
  }
}
