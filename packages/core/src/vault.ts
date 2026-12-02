// Vault state is derived from the changelog (README §2.13): replaying all changes in HLC order
// always yields the same state, so "newer wins" falls out of the replay order.
import { DEFAULT_CATEGORIES, DEFAULT_VAULT_SETTINGS } from './defaults.js';
import type {
  CatalogItem, Category, Content, DailyNeeds, Household, Inventory, Item, MaintenanceLog, Permit, StockEntry, Target, TraitData, TraitId, Unit, VaultSettings,
} from './model.js';

/** Stock fields set via create/update; null in an update clears a field. */
interface StockFields {
  location?: string;
  expiry?: string;
  serial?: string;
  permit?: Permit;
  maintenanceIntervalDays?: number;
  note?: string;
}
type Clearable<T> = { [K in keyof T]?: T[K] | null };

export type Op =
  | { t: 'category.create'; id: string; name: string; traits: TraitId[]; units: Unit[] }
  | { t: 'category.update'; id: string; name?: string; traits?: TraitId[]; units?: Unit[] }
  | { t: 'category.delete'; id: string }
  | { t: 'inventory.create'; id: string; name: string }
  | { t: 'inventory.update'; id: string; name?: string; archived?: boolean }
  | { t: 'inventory.delete'; id: string }
  | { t: 'item.create'; id: string; categoryId: string; name: string; unit: string; content?: Content; barcode?: string; traitData?: TraitData }
  | { t: 'item.update'; id: string; categoryId?: string; name?: string; unit?: string; content?: Content | null; traitData?: TraitData }
  | { t: 'item.delete'; id: string }
  | ({ t: 'stock.create'; id: string; itemId: string; inventoryId: string } & StockFields)
  | ({ t: 'stock.update'; id: string } & Clearable<StockFields>)
  | { t: 'stock.adjust'; id: string; delta: number } // quantity deltas merge without conflicts
  | { t: 'stock.maintenance'; id: string; log: MaintenanceLog } // appended, so offline entries merge
  | { t: 'stock.delete'; id: string }
  | { t: 'catalog.upsert'; entry: CatalogItem }
  | { t: 'catalog.delete'; barcode: string }
  | { t: 'settings.update'; household?: Household; dailyNeeds?: DailyNeeds; waterPerPerson?: number }
  | { t: 'target.set'; target: Target } // one op per target, so edits from different devices don't clobber each other
  | { t: 'target.delete'; id: string };

/** One changelog entry as stored locally; `op` is what gets encrypted into the server payload. */
export interface Change {
  id: string;
  hlc: string;
  v: 1; // format version
  categoryId: string | null; // server-visible scope for permissions (§2.10)
  inventoryId: string | null;
  op: Op;
}

export interface VaultState {
  categories: Record<string, Category>;
  inventories: Record<string, Inventory>;
  items: Record<string, Item>;
  stock: Record<string, StockEntry>;
  catalog: Record<string, CatalogItem>; // by barcode
  settings: VaultSettings;
}

export const emptyVault = (): VaultState => ({
  categories: Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.id, c])),
  inventories: {},
  items: {},
  stock: {},
  catalog: {},
  settings: DEFAULT_VAULT_SETTINGS,
});

const compact = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
const nullsToUndefined = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? undefined : v]));

/** Applies one op in place. Ops on missing targets are ignored: they can arrive after a delete in a merge. */
function applyTo(s: VaultState, op: Op) {
  switch (op.t) {
    case 'category.create':
      s.categories[op.id] ??= { id: op.id, name: op.name, builtIn: false, traits: op.traits, units: op.units };
      break;
    case 'category.update': {
      const c = s.categories[op.id];
      if (c && !c.builtIn) s.categories[op.id] = { ...c, ...compact({ name: op.name, traits: op.traits, units: op.units }) };
      break;
    }
    case 'category.delete':
      if (s.categories[op.id] && !s.categories[op.id]!.builtIn) delete s.categories[op.id];
      break;
    case 'inventory.create':
      s.inventories[op.id] ??= { id: op.id, name: op.name, archived: false };
      break;
    case 'inventory.update': {
      const inv = s.inventories[op.id];
      if (inv) s.inventories[op.id] = { ...inv, ...compact({ name: op.name, archived: op.archived }) };
      break;
    }
    case 'inventory.delete':
      delete s.inventories[op.id];
      for (const [id, e] of Object.entries(s.stock)) if (e.inventoryId === op.id) delete s.stock[id];
      break;
    case 'item.create':
      s.items[op.id] ??= {
        id: op.id, categoryId: op.categoryId, name: op.name, unit: op.unit,
        ...compact({ content: op.content, barcode: op.barcode }), traitData: op.traitData ?? {},
      };
      break;
    case 'item.update': {
      const item = s.items[op.id];
      if (!item) break;
      const next: Item = { ...item, ...compact({ categoryId: op.categoryId, name: op.name, unit: op.unit, traitData: op.traitData }) };
      if (op.content === null) delete next.content;
      else if (op.content) next.content = op.content;
      s.items[op.id] = next;
      break;
    }
    case 'item.delete':
      delete s.items[op.id];
      for (const [id, e] of Object.entries(s.stock)) if (e.itemId === op.id) delete s.stock[id];
      break;
    case 'stock.create': {
      const { t: _t, id, itemId, inventoryId, ...fields } = op;
      if (s.items[itemId] && s.inventories[inventoryId])
        s.stock[id] ??= { id, itemId, inventoryId, quantity: 0, ...compact(fields) };
      break;
    }
    case 'stock.update': {
      const e = s.stock[op.id];
      const { t: _t, id: _id, ...fields } = op;
      if (e) s.stock[op.id] = compact({ ...e, ...nullsToUndefined(fields) }) as StockEntry;
      break;
    }
    case 'stock.adjust': {
      const e = s.stock[op.id];
      if (e) s.stock[op.id] = { ...e, quantity: e.quantity + op.delta };
      break;
    }
    case 'stock.maintenance': {
      const e = s.stock[op.id];
      if (e && !e.maintenance?.some((l) => l.id === op.log.id))
        s.stock[op.id] = { ...e, maintenance: [...(e.maintenance ?? []), op.log].sort((a, b) => a.date.localeCompare(b.date)) };
      break;
    }
    case 'stock.delete':
      delete s.stock[op.id];
      break;
    case 'catalog.upsert':
      s.catalog[op.entry.barcode] = op.entry;
      break;
    case 'catalog.delete':
      delete s.catalog[op.barcode];
      break;
    case 'settings.update':
      s.settings = { ...s.settings, ...compact({ household: op.household, dailyNeeds: op.dailyNeeds, waterPerPerson: op.waterPerPerson }) };
      break;
    case 'target.set': {
      const rest = s.settings.targets.filter((t) => t.id !== op.target.id);
      s.settings = { ...s.settings, targets: [...rest, op.target] };
      break;
    }
    case 'target.delete':
      s.settings = { ...s.settings, targets: s.settings.targets.filter((t) => t.id !== op.id) };
      break;
  }
}

/** Full rebuild from a changelog (any order in, sorted here). */
export function rebuild(changes: Change[]): VaultState {
  const s = emptyVault();
  for (const c of [...changes].sort(byHlc)) applyTo(s, c.op);
  return s;
}

/** Incremental apply for a change newer than everything applied so far; returns a new state object. */
export function apply(state: VaultState, op: Op): VaultState {
  const next: VaultState = {
    categories: { ...state.categories },
    inventories: { ...state.inventories },
    items: { ...state.items },
    stock: { ...state.stock },
    catalog: { ...state.catalog },
    settings: state.settings,
  };
  applyTo(next, op);
  return next;
}

export const byHlc = (a: Change, b: Change) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Category/inventory an op touches, as the server needs it for access control (§2.10). */
export function scopeOf(s: VaultState, op: Op): Pick<Change, 'categoryId' | 'inventoryId'> {
  switch (op.t) {
    case 'category.create':
    case 'category.update':
    case 'category.delete':
      return { categoryId: op.id, inventoryId: null };
    case 'inventory.create':
    case 'inventory.update':
    case 'inventory.delete':
      return { categoryId: null, inventoryId: op.id };
    case 'catalog.upsert':
      return { categoryId: op.entry.categoryId, inventoryId: null };
    case 'catalog.delete':
      return { categoryId: s.catalog[op.barcode]?.categoryId ?? null, inventoryId: null };
    case 'settings.update':
    case 'target.delete':
      return { categoryId: null, inventoryId: null };
    case 'target.set':
      return { categoryId: op.target.kind === 'category' ? op.target.categoryId : null, inventoryId: null };
    case 'item.create':
      return { categoryId: op.categoryId, inventoryId: null };
    case 'item.update':
    case 'item.delete':
      return { categoryId: op.t === 'item.update' && op.categoryId ? op.categoryId : (s.items[op.id]?.categoryId ?? null), inventoryId: null };
    case 'stock.create':
      return { categoryId: s.items[op.itemId]?.categoryId ?? null, inventoryId: op.inventoryId };
    default: {
      const e = s.stock[op.id];
      return { categoryId: e ? (s.items[e.itemId]?.categoryId ?? null) : null, inventoryId: e?.inventoryId ?? null };
    }
  }
}

// --- read models for views ---

export interface InventorySummary {
  inventory: Inventory;
  entries: number; // stock entries with quantity > 0
  items: number; // distinct items in stock
  nextExpiry: string | null;
}

export function summarizeInventories(s: VaultState): InventorySummary[] {
  const by = new Map<string, InventorySummary>();
  for (const inv of Object.values(s.inventories)) by.set(inv.id, { inventory: inv, entries: 0, items: 0, nextExpiry: null });
  const seen = new Map<string, Set<string>>();
  for (const e of Object.values(s.stock)) {
    const sum = by.get(e.inventoryId);
    if (!sum || e.quantity <= 0) continue;
    sum.entries++;
    const set = seen.get(e.inventoryId) ?? new Set<string>();
    set.add(e.itemId);
    seen.set(e.inventoryId, set);
    if (e.expiry && (!sum.nextExpiry || e.expiry < sum.nextExpiry)) sum.nextExpiry = e.expiry;
  }
  for (const [id, set] of seen) by.get(id)!.items = set.size;
  return [...by.values()].sort((a, b) => a.inventory.name.localeCompare(b.inventory.name));
}

export interface StockRow {
  entry: StockEntry;
  item: Item;
  category: Category | undefined;
}

export function stockOf(s: VaultState, inventoryId: string): StockRow[] {
  return Object.values(s.stock)
    .filter((e) => e.inventoryId === inventoryId && s.items[e.itemId])
    .map((entry) => ({ entry, item: s.items[entry.itemId]!, category: s.categories[s.items[entry.itemId]!.categoryId] }))
    .sort((a, b) => (a.category?.name ?? '').localeCompare(b.category?.name ?? '') || a.item.name.localeCompare(b.item.name));
}
