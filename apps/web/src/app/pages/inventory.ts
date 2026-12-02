import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  hasTrait,
  litresPerUnit,
  nutritionPerUnit,
  roundsPerUnit,
  stockOf,
  type CatalogItem,
  type Category,
  type Op,
  type StockEntry,
  type StockRow,
} from '@preppr/core';
import { CatalogClient } from '../core/catalog-client';
import { CatalogSearch, type Suggestion } from '../core/catalog-search';
import { TPipe, categoryName, errorText, fmtDate, fmtNumber, unitName } from '../core/i18n';
import { SensitiveGate } from '../core/sensitive';
import { defined, itemDraft, itemTraits, stockDraft, stockTraits, type ItemDraft, type StockDraft } from '../core/trait-drafts';
import { VaultStore } from '../core/vault-store';
import { ItemCombobox } from '../ui/item-combobox';
import { ItemTraitFields, StockTraitFields } from '../ui/trait-fields';

const SOON_DAYS = 30;
const DAY = 86_400_000;
type DateState = 'expired' | 'soon' | 'ok';

function dateState(iso: string, soonDays = SOON_DAYS): DateState {
  const days = (Date.parse(iso) - Date.now()) / DAY;
  return days < 0 ? 'expired' : days <= soonDays ? 'soon' : 'ok';
}
const today = () => new Date().toISOString().slice(0, 10);
/** Traits that make every stock entry unique, so new stock never merges into an existing entry. */
const unique = (c: Category | undefined) => hasTrait(c, 'serial') || hasTrait(c, 'permit') || hasTrait(c, 'maintenance');

@Component({
  selector: 'pr-inventory',
  imports: [FormsModule, RouterLink, TPipe, ItemTraitFields, StockTraitFields, ItemCombobox],
  templateUrl: './inventory.html',
})
export class InventoryView {
  readonly id = input.required<string>(); // route param
  /** `?barcode=` from the scanner: prefill the store form and run the lookup once. */
  readonly scanned = input<string | undefined>(undefined, { alias: 'barcode' });
  private handledScan: string | null = null;
  readonly store = inject(VaultStore);
  readonly gate = inject(SensitiveGate);

  protected readonly num = fmtNumber;
  protected readonly date = fmtDate;
  protected readonly unitLabel = unitName;
  protected readonly catName = categoryName;
  protected readonly has = hasTrait;

  private readonly catalogClient = inject(CatalogClient);
  private readonly catalogSearch = inject(CatalogSearch);

  // --- store form ---
  readonly barcode = signal('');
  /** Barcode lookup progress (§2.6): known item → local catalog → (ask) server → (opt-in) Open Food Facts → manual. */
  readonly lookup = signal<'idle' | 'item' | 'catalog' | 'ask' | 'searching' | 'server' | 'off' | 'notfound' | 'error'>('idle');
  /** Template picked from a catalog or OFF; its source is kept when it lands in the local catalog. */
  private template: CatalogItem | null = null;
  readonly lookupTarget = computed(() => this.catalogClient.target());
  readonly itemName = signal('');
  readonly categoryId = signal('food');
  readonly unit = signal<string>('piece');
  readonly newItem = signal<ItemDraft>(itemDraft());
  readonly newStock = signal<StockDraft>(stockDraft());
  quantity = 1;
  expiry = '';
  location = '';

  // --- row editing ---
  readonly editing = signal<string | null>(null);
  readonly confirming = signal<string | null>(null);
  editAmount = 1;
  editLocation = '';
  editExpiry = '';
  editItemName = '';
  readonly editUnit = signal('');
  editItem: ItemDraft = itemDraft();
  editStock: StockDraft = stockDraft();
  logDate = today();
  logAction = '';

  revealPass = '';
  readonly revealError = signal(false);
  readonly showEmpty = signal(false);
  readonly error = signal<string | null>(null);

  readonly inventory = computed(() => this.store.state().inventories[this.id()]);
  readonly categories = computed(() => Object.values(this.store.state().categories));
  readonly visibleItems = computed(() =>
    Object.values(this.store.state().items)
      .filter((i) => this.gate.revealed() || !hasTrait(this.store.state().categories[i.categoryId], 'sensitive'))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly match = computed(() => {
    const b = this.barcode().trim();
    const byCode = b ? this.visibleItems().find((i) => i.barcode === b) : undefined;
    if (byCode) return byCode;
    const n = this.itemName().trim().toLowerCase();
    return n ? this.visibleItems().find((i) => i.name.toLowerCase() === n) : undefined;
  });
  readonly formCategory = computed((): Category | undefined => this.store.state().categories[this.match()?.categoryId ?? this.categoryId()]);
  readonly formUnit = computed(() => this.match()?.unit ?? this.unit());
  readonly allowedUnits = computed(() => this.formCategory()?.units ?? []);
  readonly formItemDraft = computed(() => (this.match() ? itemDraft(this.match()) : this.newItem()));
  readonly activeCount = computed(() => stockOf(this.store.state(), this.id()).filter((r) => r.entry.quantity > 0).length);

  readonly groups = computed(() => {
    const rows = stockOf(this.store.state(), this.id()).filter((r) => this.showEmpty() || r.entry.quantity > 0);
    const by = new Map<string, { key: string; category: Category | undefined; rows: StockRow[]; hidden: boolean }>();
    for (const r of rows) {
      const key = r.category?.id ?? '?';
      if (!by.has(key)) by.set(key, { key, category: r.category, rows: [], hidden: hasTrait(r.category, 'sensitive') && !this.gate.revealed() });
      by.get(key)!.rows.push(r);
    }
    return [...by.values()];
  });

  constructor() {
    effect(() => {
      const code = this.scanned();
      if (!code || !this.store.ready() || this.handledScan === code) return;
      this.handledScan = code;
      untracked(() => {
        this.barcode.set(code);
        void this.onBarcode();
      });
    });
  }

  setCategory(id: string) {
    this.categoryId.set(id);
    const units = this.store.state().categories[id]?.units ?? [];
    if (!units.includes(this.unit() as never)) this.unit.set(units[0] ?? 'piece');
  }

  /** Units for an existing item: the category's list, plus its current unit if that is no longer listed. */
  unitsFor(c: Category | undefined, current: string): string[] {
    const units: string[] = [...(c?.units ?? [])];
    return units.includes(current) ? units : [current, ...units];
  }

  dateClass(iso: string, soonDays = SOON_DAYS) {
    return { expired: 'text-red-400', soon: 'text-accent', ok: '' }[dateState(iso, soonDays)];
  }
  dateState = dateState;

  /** Derived totals shown on a row: energy, water volume, rounds. */
  totals(r: StockRow) {
    const q = Math.max(r.entry.quantity, 0);
    const n = hasTrait(r.category, 'nutrition') ? nutritionPerUnit(r.item) : null;
    const l = hasTrait(r.category, 'water') ? litresPerUnit(r.item) : null;
    const rounds = hasTrait(r.category, 'caliber') && r.item.unit !== 'round' ? roundsPerUnit(r.item) : null;
    return { kcal: n ? n.kcal * q : null, litres: l ? l * q : null, rounds: rounds ? rounds * q : null };
  }

  maintenanceDue(e: StockEntry): string | null {
    if (!e.maintenanceIntervalDays) return null;
    const last = e.maintenance?.at(-1)?.date;
    if (!last) return today();
    return new Date(Date.parse(last) + e.maintenanceIntervalDays * DAY).toISOString().slice(0, 10);
  }

  // --- barcode / catalog (§2.6) ---

  async onBarcode() {
    const code = this.barcode().trim();
    if (!code) return this.lookup.set('idle');
    const s = this.store.state();
    const item = Object.values(s.items).find((i) => i.barcode === code);
    if (item) {
      this.itemName.set(item.name);
      return this.lookup.set('item');
    }
    const entry = s.catalog[code];
    if (entry) {
      this.applyTemplate(entry);
      return this.lookup.set('catalog');
    }
    if (this.catalogClient.automatic()) return this.searchServer();
    this.lookup.set('ask');
  }

  /** Only runs on explicit approval in Local mode; sends nothing but the barcode. */
  async searchServer() {
    const code = this.barcode().trim();
    this.lookup.set('searching');
    try {
      const found = await this.catalogClient.lookup(code);
      if (!found) return this.tryOff();
      const entry: CatalogItem = { ...found, barcode: code, source: 'server' };
      await this.store.commit({ t: 'catalog.upsert', entry });
      this.applyTemplate(entry);
      this.lookup.set('server');
    } catch {
      if (this.catalogSearch.offEnabled()) return this.tryOff();
      this.lookup.set('error');
    }
  }

  /** Last resort for barcodes, only when Open Food Facts is enabled in settings. */
  async tryOff() {
    if (!this.catalogSearch.offEnabled()) return this.lookup.set('notfound');
    this.lookup.set('searching');
    try {
      const found = await this.catalogSearch.offProduct(this.barcode().trim());
      if (!found) return this.lookup.set('notfound');
      this.applyTemplate(found);
      this.template = found;
      this.lookup.set('off');
    } catch {
      this.lookup.set('error');
    }
  }

  /** A suggestion from the name field: an existing item, or a template to prefill a new one. */
  onPick(s: Suggestion) {
    this.template = null;
    if (s.item) {
      this.barcode.set(s.item.barcode ?? '');
      this.itemName.set(s.item.name);
      return this.lookup.set('item');
    }
    const t = s.template!;
    this.barcode.set(t.barcode);
    this.applyTemplate(t);
    this.template = t;
    this.lookup.set(s.source === 'openfoodfacts' ? 'off' : s.source === 'server' ? 'server' : 'catalog');
  }

  private applyTemplate(entry: CatalogItem) {
    const cat = this.store.state().categories[entry.categoryId] ? entry.categoryId : 'food';
    this.itemName.set(entry.name);
    this.setCategory(cat);
    this.unit.set(entry.unit);
    this.newItem.set(itemDraft({ id: '', categoryId: cat, name: entry.name, unit: entry.unit, content: entry.content, traitData: entry.traitData }));
  }

  // --- actions ---

  /** Stores a quantity, creating the item and/or a stock entry (same item, expiry and location) as needed. */
  async storeNew() {
    const name = this.itemName().trim();
    const qty = Number(this.quantity);
    if (!name) return this.error.set(errorText('item_name_required'));
    if (!(qty > 0)) return this.error.set(errorText('quantity_invalid'));

    const s = this.store.state();
    const ops: Op[] = [];
    let item = this.match();
    if (!item) {
      const cat = s.categories[this.categoryId()];
      const code = this.barcode().trim() || undefined;
      const traits = itemTraits(this.newItem(), cat, this.unit());
      const op: Op = { t: 'item.create', id: crypto.randomUUID(), categoryId: this.categoryId(), name, unit: this.unit(), barcode: code, ...traits };
      ops.push(op);
      item = { id: op.id, categoryId: op.categoryId, name, unit: op.unit, traitData: op.traitData ?? {} };
      // New barcodes go into the local catalog so the next scan is one tap.
      if (code && !s.catalog[code]) {
        const source = this.template?.barcode === code ? this.template.source : 'local';
        ops.push({ t: 'catalog.upsert', entry: { barcode: code, name, categoryId: op.categoryId, unit: op.unit, ...defined({ content: traits.content }), traitData: traits.traitData, source } });
      }
    }
    const cat = s.categories[item.categoryId];
    const expiry = hasTrait(cat, 'expiry') && this.expiry ? this.expiry : undefined;
    const location = this.location.trim() || undefined;
    const existing = unique(cat)
      ? undefined
      : Object.values(s.stock).find((e) => e.inventoryId === this.id() && e.itemId === item.id && e.expiry === expiry && e.location === location);
    const stockId = existing?.id ?? crypto.randomUUID();
    if (!existing)
      ops.push({ t: 'stock.create', id: stockId, itemId: item.id, inventoryId: this.id(), expiry, location, ...defined(stockTraits(this.newStock(), cat)) });
    ops.push({ t: 'stock.adjust', id: stockId, delta: qty });

    if (await this.run(() => this.store.commit(...ops))) {
      this.itemName.set('');
      this.barcode.set('');
      this.lookup.set('idle');
      this.template = null;
      this.quantity = 1;
      this.expiry = '';
      this.newItem.set(itemDraft());
      this.newStock.set(stockDraft());
    }
  }

  adjust(r: StockRow, delta: number) {
    const d = delta < 0 ? -Math.min(-delta, r.entry.quantity) : delta; // never below zero from this device
    if (d) void this.run(() => this.store.commit({ t: 'stock.adjust', id: r.entry.id, delta: d }));
  }

  toggleEdit(r: StockRow) {
    this.confirming.set(null);
    if (this.editing() === r.entry.id) return this.editing.set(null);
    this.editAmount = 1;
    this.editLocation = r.entry.location ?? '';
    this.editExpiry = r.entry.expiry ?? '';
    this.editItemName = r.item.name;
    this.editUnit.set(r.item.unit);
    this.editItem = itemDraft(r.item);
    this.editStock = stockDraft(r.entry);
    this.logDate = today();
    this.logAction = '';
    this.editing.set(r.entry.id);
  }

  move(r: StockRow, sign: 1 | -1) {
    const amount = Number(this.editAmount);
    if (!(amount > 0)) return this.error.set(errorText('quantity_invalid'));
    this.adjust(r, sign * amount);
  }

  async saveEdit(r: StockRow) {
    const name = this.editItemName.trim();
    if (!name) return this.error.set(errorText('item_name_required'));
    const ops: Op[] = [];

    const unit = this.editUnit();
    const { content, traitData } = itemTraits(this.editItem, r.category, unit);
    const itemChanged =
      name !== r.item.name || unit !== r.item.unit ||
      JSON.stringify(content ?? null) !== JSON.stringify(r.item.content ?? null) ||
      JSON.stringify(traitData) !== JSON.stringify(r.item.traitData);
    if (itemChanged) ops.push({ t: 'item.update', id: r.item.id, name, unit, content: content ?? null, traitData });

    const fields = {
      location: this.editLocation.trim() || null,
      expiry: hasTrait(r.category, 'expiry') && this.editExpiry ? this.editExpiry : null,
      ...stockTraits(this.editStock, r.category),
    };
    const current = { location: r.entry.location ?? null, expiry: r.entry.expiry ?? null, serial: r.entry.serial ?? null, permit: r.entry.permit ?? null, maintenanceIntervalDays: r.entry.maintenanceIntervalDays ?? null };
    if (JSON.stringify(fields) !== JSON.stringify(current)) ops.push({ t: 'stock.update', id: r.entry.id, ...fields });

    if (!ops.length || (await this.run(() => this.store.commit(...ops)))) this.editing.set(null);
  }

  async addLog(r: StockRow) {
    const action = this.logAction.trim();
    if (!action || !this.logDate) return;
    const log = { id: crypto.randomUUID(), date: this.logDate, action };
    if (await this.run(() => this.store.commit({ t: 'stock.maintenance', id: r.entry.id, log }))) this.logAction = '';
  }

  async remove(r: StockRow) {
    if (await this.run(() => this.store.commit({ t: 'stock.delete', id: r.entry.id }))) {
      this.editing.set(null);
      this.confirming.set(null);
    }
  }

  async reveal() {
    const ok = await this.gate.reveal(this.revealPass);
    this.revealError.set(!ok);
    if (ok) this.revealPass = '';
  }

  private async run(fn: () => Promise<void>): Promise<boolean> {
    this.error.set(null);
    try {
      await fn();
      return true;
    } catch (e) {
      this.error.set(errorText(e));
      return false;
    }
  }
}
