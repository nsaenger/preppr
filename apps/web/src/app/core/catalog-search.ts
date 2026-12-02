import { Injectable, inject } from '@angular/core';
import { hasTrait, nutritionPerUnit, type CatalogItem, type Item } from '@preppr/core';
import { CatalogClient } from './catalog-client';
import { OpenFoodFacts } from './openfoodfacts';
import { Prefs } from './prefs';
import { SensitiveGate } from './sensitive';
import { VaultStore } from './vault-store';

export type SuggestionSource = 'item' | 'catalog' | 'server' | 'openfoodfacts';

export interface Suggestion {
  key: string;
  source: SuggestionSource;
  name: string;
  detail: string; // unit/content/kcal summary
  item?: Item; // source 'item'
  template?: CatalogItem; // everything else
}

const LOCAL_LIMIT = 8;
export const MIN_QUERY = 3;

function describe(t: Pick<CatalogItem, 'unit' | 'content' | 'traitData'>) {
  const parts: string[] = [];
  if (t.content) parts.push(`${t.content.amount} ${t.content.unit}`);
  if (t.traitData.nutrition) parts.push(`${Math.round(t.traitData.nutrition.kcal)} kcal/100`);
  return parts.join(' · ');
}

/**
 * Suggestions for the item name field (§2.6): own items and the local catalog first, then the
 * Preppr server catalog (only with cloud services on), then Open Food Facts (only if opted in)
 * when nothing else matched.
 */
@Injectable({ providedIn: 'root' })
export class CatalogSearch {
  private readonly store = inject(VaultStore);
  private readonly gate = inject(SensitiveGate);
  private readonly client = inject(CatalogClient);
  private readonly off = inject(OpenFoodFacts);
  private readonly prefs = inject(Prefs);

  /** Synchronous, on-device matches. */
  local(query: string): Suggestion[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const s = this.store.state();
    const visible = (categoryId: string) => this.gate.revealed() || !hasTrait(s.categories[categoryId], 'sensitive');
    const items = Object.values(s.items)
      .filter((i) => visible(i.categoryId) && i.name.toLowerCase().includes(q))
      .map((i): Suggestion => {
        const n = nutritionPerUnit(i);
        return { key: 'item:' + i.id, source: 'item', name: i.name, detail: n ? `${Math.round(n.kcal)} kcal/${i.unit}` : '', item: i };
      });
    const known = new Set(Object.values(s.items).map((i) => i.barcode).filter(Boolean));
    const catalog = Object.values(s.catalog)
      .filter((e) => !known.has(e.barcode) && visible(e.categoryId) && e.name.toLowerCase().includes(q))
      .map((e): Suggestion => ({ key: 'cat:' + e.barcode, source: 'catalog', name: e.name, detail: describe(e), template: e }));
    return [...items, ...catalog].sort((a, b) => rank(a.name, q) - rank(b.name, q)).slice(0, LOCAL_LIMIT);
  }

  serverEnabled = () => this.client.automatic();
  offEnabled = () => this.prefs.value().openFoodFacts;

  /** Remote fallback chain; only called when local() found nothing. */
  async remote(query: string, signal?: AbortSignal): Promise<{ source: 'server' | 'openfoodfacts' | null; results: Suggestion[] }> {
    const q = query.trim();
    if (q.length < MIN_QUERY) return { source: null, results: [] };
    if (this.serverEnabled()) {
      const found = await this.client.search(q).catch(() => []);
      if (signal?.aborted) return { source: null, results: [] };
      if (found.length) return { source: 'server', results: found.map((t) => toSuggestion(t, 'server')) };
    }
    if (this.offEnabled()) {
      const found = await this.off.search(q, signal);
      return { source: 'openfoodfacts', results: found.map((t) => toSuggestion(t, 'openfoodfacts')) };
    }
    return { source: null, results: [] };
  }

  /** Barcode fallback to OFF, used after local catalog and Preppr server missed. */
  offProduct(barcode: string) {
    return this.offEnabled() ? this.off.product(barcode) : Promise.resolve(null);
  }
}

const toSuggestion = (t: CatalogItem, source: 'server' | 'openfoodfacts'): Suggestion => ({
  key: `${source}:${t.barcode}`,
  source,
  name: t.name,
  detail: describe(t),
  template: t,
});

/** Prefix matches first, then shorter names. */
const rank = (name: string, q: string) => (name.toLowerCase().startsWith(q) ? 0 : 1000) + name.length;
