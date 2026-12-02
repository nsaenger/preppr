import { Injectable, inject } from '@angular/core';
import type { CatalogItem, CatalogSubmission } from '@preppr/core';
import { ApiError, Server } from './server';

/** Talks to the shared server catalog. Sends nothing but the barcode or the item template (§2.6). */
@Injectable({ providedIn: 'root' })
export class CatalogClient {
  private readonly srv = inject(Server);

  /** Which server a lookup would go to, for the consent prompt in Local mode. */
  target(): string {
    const base = this.srv.apiBase();
    return base.startsWith('/') ? location.origin : new URL(base).origin;
  }

  /** True when lookups need no prompt: the user opted in to cloud services. */
  automatic(): boolean {
    return this.srv.settings().mode !== 'local';
  }

  async lookup(barcode: string): Promise<CatalogItem | null> {
    try {
      return await this.srv.call<CatalogItem>('POST', '/catalog/lookup', { barcode });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }

  async search(query: string): Promise<CatalogItem[]> {
    return this.srv.call<CatalogItem[]>('POST', '/catalog/search', { query });
  }

  async submit(entry: CatalogItem) {
    const body: CatalogSubmission = {
      barcode: entry.barcode,
      name: entry.name,
      categoryId: entry.categoryId,
      unit: entry.unit,
      ...(entry.content ? { content: entry.content } : {}),
      traitData: entry.traitData.nutrition ? { nutrition: { ...entry.traitData.nutrition } } : {},
    };
    await this.srv.call('POST', '/catalog/submissions', body);
  }
}
