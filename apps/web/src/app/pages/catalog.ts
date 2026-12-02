import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { hasTrait, type CatalogItem, type Category } from '@preppr/core';
import { CatalogClient } from '../core/catalog-client';
import { CatalogSearch, type Suggestion } from '../core/catalog-search';
import { TPipe, categoryName, errorText, fmtNumber, unitName, type TKey } from '../core/i18n';
import { defined, itemDraft, itemTraits, type ItemDraft } from '../core/trait-drafts';
import { VaultStore } from '../core/vault-store';
import { SensitiveGate } from '../core/sensitive';
import { ItemTraitFields } from '../ui/trait-fields';

interface Draft {
  barcode: string;
  existing: boolean;
  name: string;
  categoryId: string;
  unit: string;
  traits: ItemDraft;
}

@Component({
  selector: 'pr-catalog',
  imports: [FormsModule, TPipe, ItemTraitFields],
  template: `
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="tag text-lg">CTL</span>
        <h1 class="font-display text-3xl font-bold text-accent">{{ 'nav.catalog' | t }}</h1>
        <span class="hidden h-px flex-1 bg-line sm:block"></span>
        @if (!draft()) { <button class="btn" (click)="startNew()">+ {{ 'catalog.add' | t }}</button> }
      </div>
      <p class="bg-bg p-2 text-sm normal-case tracking-normal text-dim">{{ 'catalog.intro' | t }}</p>

      @if (draft(); as d) {
        <form class="panel-accent flex flex-col gap-3 p-4" (ngSubmit)="save()">
          <h2 class="font-display text-xl text-accent">{{ (d.existing ? 'catalog.edit' : 'catalog.add') | t }}</h2>
          <div class="grid gap-3 md:grid-cols-4">
            <label class="block"><span class="label">{{ 'catalog.barcode' | t }}</span>
              <input class="field font-mono" name="barcode" inputmode="numeric" maxlength="64" [readonly]="d.existing" [(ngModel)]="d.barcode" /></label>
            <label class="block md:col-span-3"><span class="label">{{ 'stock.item' | t }}</span>
              <input class="field" name="name" maxlength="120" [(ngModel)]="d.name" /></label>
            <label class="block md:col-span-2"><span class="label">{{ 'stock.category' | t }}</span>
              <select class="field" name="cat" [ngModel]="d.categoryId" (ngModelChange)="setCategory($event)">
                @for (c of categories(); track c.id) { <option [value]="c.id">{{ catName(c) }}</option> }
              </select></label>
            <label class="block md:col-span-2"><span class="label">{{ 'stock.unit' | t }}</span>
              <select class="field" name="unit" [ngModel]="d.unit" (ngModelChange)="setUnit($event)">
                @for (u of unitsFor(d); track u) { <option [value]="u">{{ unitLabel(u) }}</option> }
              </select></label>
          </div>
          <div class="grid gap-3 lg:grid-cols-2">
            <pr-item-trait-fields class="contents" [category]="category(d.categoryId)" [unit]="d.unit" [draft]="d.traits" [openNutrition]="true" />
          </div>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <div class="flex justify-end gap-3">
            <button type="button" class="text-sm text-dim hover:text-ink" (click)="draft.set(null)">{{ 'common.cancel' | t }}</button>
            <button class="btn" type="submit">{{ 'common.save' | t }}</button>
          </div>
        </form>
      }

      <form class="flex flex-col gap-2 sm:flex-row" (ngSubmit)="browse()">
        <input class="field mt-0 flex-1" type="search" name="q" [placeholder]="'catalog.search' | t" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        <button class="shrink-0 border-2 border-ink px-4 py-2 text-sm hover:border-accent hover:text-accent disabled:opacity-40" type="submit"
                [disabled]="!canBrowse() || query().trim().length < 3">{{ 'catalog.browse' | t }}</button>
      </form>
      @if (!canBrowse()) { <p class="hint mt-0">{{ 'catalog.browseDisabled' | t }}</p> }

      @if (browseState() !== 'idle') {
        <div class="panel p-3">
          <h2 class="mb-2 font-display text-lg text-accent">{{ 'catalog.online' | t }}</h2>
          @switch (browseState()) {
            @case ('searching') { <p class="text-sm text-dim">{{ 'suggest.searching' | t }}</p> }
            @case ('error') { <p class="text-sm text-red-400">{{ 'suggest.error' | t }}</p> }
            @default {
              @if (!online().length) { <p class="text-sm normal-case tracking-normal text-dim">{{ 'suggest.none' | t }}</p> }
              <ul>
                @for (r of online(); track r.key) {
                  <li class="flex flex-wrap items-center gap-3 border-b border-line/50 py-2 last:border-b-0">
                    <span class="badge ml-0">{{ sourceKey(r.source) | t }}</span>
                    <span class="min-w-0 flex-1 normal-case tracking-normal">{{ r.name }} <span class="font-mono text-xs text-dim">{{ r.template!.barcode }}</span></span>
                    @if (r.detail) { <span class="font-mono text-xs text-dim">{{ r.detail }}</span> }
                    @if (store.state().catalog[r.template!.barcode]) {
                      <span class="text-xs text-dim">{{ 'catalog.inCatalog' | t }}</span>
                    } @else {
                      <button class="text-xs text-accent underline" (click)="adopt(r.template!)">+ {{ 'catalog.addToCatalog' | t }}</button>
                    }
                  </li>
                }
              </ul>
              @if (onlineSource() === 'openfoodfacts') { <p class="mt-2 text-[10px] normal-case tracking-normal text-dim">{{ 'off.attribution' | t }}</p> }
            }
          }
        </div>
      }

      @if (!entries().length) {
        <p class="panel p-6 text-center normal-case tracking-normal text-dim">{{ 'catalog.empty' | t }}</p>
      } @else {
        <div class="panel overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="label border-b border-line">
              <tr>
                <th class="p-2">{{ 'catalog.barcode' | t }}</th><th class="p-2">{{ 'stock.item' | t }}</th>
                <th class="p-2">{{ 'stock.category' | t }}</th><th class="p-2">{{ 'stock.unit' | t }}</th>
                <th class="p-2">kcal / 100</th><th class="p-2">{{ 'catalog.source' | t }}</th><th class="p-2"></th>
              </tr>
            </thead>
            <tbody>
              @for (e of entries(); track e.barcode) {
                <tr class="border-b border-line/60 align-top last:border-b-0">
                  <td class="p-2 font-mono normal-case">{{ e.barcode }}</td>
                  <td class="p-2 normal-case tracking-normal">{{ e.name }}</td>
                  <td class="p-2">{{ catName(category(e.categoryId)) }}</td>
                  <td class="p-2">{{ unitLabel(e.unit) }}@if (e.content) { <span class="text-dim"> · {{ num(e.content.amount) }} {{ unitLabel(e.content.unit) }}</span> }</td>
                  <td class="p-2">{{ e.traitData.nutrition ? num(e.traitData.nutrition.kcal) : '—' }}</td>
                  <td class="p-2"><span class="badge ml-0">{{ sourceLabel(e.source) | t }}</span></td>
                  <td class="p-2">
                    <div class="flex flex-wrap justify-end gap-3 text-xs">
                      @if (submitting() === e.barcode) {
                        <span class="w-full normal-case tracking-normal text-dim sm:w-72">{{ 'catalog.submitConfirm' | t }} <span class="font-mono">{{ target() }}</span></span>
                        <button class="text-accent underline" (click)="submit(e)">{{ 'catalog.submitYes' | t }}</button>
                        <button class="text-dim underline" (click)="submitting.set(null)">{{ 'common.no' | t }}</button>
                      } @else if (confirming() === e.barcode) {
                        <button class="text-red-400 underline" (click)="remove(e.barcode)">{{ 'common.yes' | t }}</button>
                        <button class="text-dim underline" (click)="confirming.set(null)">{{ 'common.no' | t }}</button>
                      } @else {
                        <button class="hover:text-accent" (click)="startEdit(e)">{{ 'common.edit' | t }}</button>
                        @if (e.source === 'local') {
                          @if (submitted().has(e.barcode)) { <span class="text-dim">{{ 'catalog.submitted' | t }}</span> }
                          @else { <button class="hover:text-accent" (click)="submitting.set(e.barcode)">{{ 'catalog.submit' | t }}</button> }
                        }
                        <button class="text-dim hover:text-red-400" (click)="confirming.set(e.barcode)">{{ 'common.delete' | t }}</button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      <p class="label normal-case tracking-normal">{{ 'catalog.attribution' | t }}</p>
    </section>
  `,
})
export class Catalog {
  readonly store = inject(VaultStore);
  private readonly client = inject(CatalogClient);
  private readonly gate = inject(SensitiveGate);
  protected readonly unitLabel = unitName;
  protected readonly catName = categoryName;
  protected readonly num = fmtNumber;

  readonly query = signal('');
  readonly draft = signal<Draft | null>(null);
  readonly confirming = signal<string | null>(null);
  readonly submitting = signal<string | null>(null);
  readonly submitted = signal(new Set<string>());
  readonly error = signal<string | null>(null);
  readonly target = computed(() => this.client.target());

  readonly categories = computed(() => Object.values(this.store.state().categories));
  readonly entries = computed(() => {
    const q = this.query().trim().toLowerCase();
    const s = this.store.state();
    return Object.values(s.catalog)
      .filter((e) => this.gate.revealed() || !hasTrait(s.categories[e.categoryId], 'sensitive'))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.barcode.includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  category = (id: string): Category | undefined => this.store.state().categories[id];
  sourceKey = (s: Suggestion['source']) => `suggest.${s}` as TKey;
  sourceLabel = (s: CatalogItem['source']): TKey => (s === 'server' ? 'catalog.fromServer' : s === 'openfoodfacts' ? 'suggest.openfoodfacts' : 'catalog.fromLocal');

  // --- online browsing: Preppr server (with cloud services) or Open Food Facts (opt-in) ---
  private readonly search = inject(CatalogSearch);
  readonly online = signal<Suggestion[]>([]);
  readonly onlineSource = signal<'server' | 'openfoodfacts' | null>(null);
  readonly browseState = signal<'idle' | 'searching' | 'done' | 'error'>('idle');
  canBrowse = () => this.search.serverEnabled() || this.search.offEnabled();

  async browse() {
    if (!this.canBrowse() || this.query().trim().length < 3) return;
    this.browseState.set('searching');
    try {
      const { source, results } = await this.search.remote(this.query());
      this.online.set(results);
      this.onlineSource.set(source);
      this.browseState.set('done');
    } catch {
      this.browseState.set('error');
    }
  }

  async adopt(t: CatalogItem) {
    const categoryId = this.category(t.categoryId) ? t.categoryId : 'food';
    await this.store.commit({ t: 'catalog.upsert', entry: { ...t, categoryId } });
  }

  unitsFor(d: Draft): string[] {
    const units: string[] = [...(this.category(d.categoryId)?.units ?? [])];
    return units.includes(d.unit) ? units : [d.unit, ...units];
  }

  startNew() {
    this.error.set(null);
    this.draft.set({ barcode: '', existing: false, name: '', categoryId: 'food', unit: 'can', traits: itemDraft() });
  }

  startEdit(e: CatalogItem) {
    this.error.set(null);
    this.draft.set({
      barcode: e.barcode, existing: true, name: e.name, categoryId: e.categoryId, unit: e.unit,
      traits: itemDraft({ id: '', categoryId: e.categoryId, name: e.name, unit: e.unit, content: e.content, traitData: e.traitData }),
    });
  }

  setCategory(id: string) {
    this.draft.update((d) => {
      if (!d) return d;
      const units = this.category(id)?.units ?? [];
      return { ...d, categoryId: id, unit: units.includes(d.unit as never) ? d.unit : (units[0] ?? 'piece') };
    });
  }

  setUnit(unit: string) {
    this.draft.update((d) => (d ? { ...d, unit } : d));
  }

  async save() {
    const d = this.draft();
    if (!d) return;
    const barcode = d.barcode.trim();
    const name = d.name.trim();
    if (!/^[0-9A-Za-z-]{1,64}$/.test(barcode)) return this.error.set(errorText('barcode_invalid'));
    if (!name) return this.error.set(errorText('item_name_required'));
    if (!d.existing && this.store.state().catalog[barcode]) return this.error.set(errorText('barcode_exists'));
    const { content, traitData } = itemTraits(d.traits, this.category(d.categoryId), d.unit);
    const prev = this.store.state().catalog[barcode];
    const entry: CatalogItem = { barcode, name, categoryId: d.categoryId, unit: d.unit, ...defined({ content }), traitData, source: prev?.source ?? 'local' };
    try {
      await this.store.commit({ t: 'catalog.upsert', entry });
      this.draft.set(null);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  async remove(barcode: string) {
    await this.store.commit({ t: 'catalog.delete', barcode });
    this.confirming.set(null);
  }

  /** Opt-in, per entry: sends the template only (§2.6). */
  async submit(e: CatalogItem) {
    try {
      await this.client.submit(e);
      this.submitted.update((s) => new Set(s).add(e.barcode));
    } catch (err) {
      this.error.set(errorText(err));
    } finally {
      this.submitting.set(null);
    }
  }
}
