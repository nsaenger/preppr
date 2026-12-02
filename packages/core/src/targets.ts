// Stock targets and dashboard read models (README §2.14, §2.15).
import type { Item, StockEntry, Target } from './model.js';
import { supplySummary, type SupplySummary } from './supply.js';
import { contentPerUnit } from './traits.js';
import type { VaultState } from './vault.js';

export interface TargetProgress {
  target: Target;
  current: number;
  goal: number;
  ratio: number; // 0..1, capped
  met: boolean;
  /** 'count' | 'kg' | 'l' | 'rounds' | 'days' | an item unit */
  unit: string;
}

const normCaliber = (c: string) => c.toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, '');

/** Stock entries with quantity > 0 in non-archived storages, with their item. */
function activeStock(s: VaultState): { e: StockEntry; item: Item }[] {
  return Object.values(s.stock)
    .filter((e) => e.quantity > 0 && s.inventories[e.inventoryId] && !s.inventories[e.inventoryId]!.archived && s.items[e.itemId])
    .map((e) => ({ e, item: s.items[e.itemId]! }));
}

function measure(item: Item, qty: number, m: 'count' | 'kg' | 'l' | 'rounds'): number {
  if (m === 'count') return qty;
  const c = contentPerUnit(item);
  if (!c) return 0;
  if (m === 'kg') return c.unit === 'g' ? (c.amount * qty) / 1000 : 0;
  if (m === 'l') return c.unit === 'ml' ? (c.amount * qty) / 1000 : 0;
  return c.unit === 'round' ? c.amount * qty : 0;
}

export function targetProgress(s: VaultState, t: Target, supply: SupplySummary = supplySummary(s)): TargetProgress {
  const stock = activeStock(s);
  let current = 0;
  let goal = 0;
  let unit = 'count';
  switch (t.kind) {
    case 'category':
      for (const { e, item } of stock) if (item.categoryId === t.categoryId) current += measure(item, e.quantity, t.measure);
      goal = t.amount;
      unit = t.measure;
      break;
    case 'item':
      for (const { e } of stock) if (e.itemId === t.itemId) current += e.quantity;
      goal = t.amount;
      unit = s.items[t.itemId]?.unit ?? 'count';
      break;
    case 'caliber': {
      const want = normCaliber(t.caliber);
      for (const { e, item } of stock)
        if (item.traitData.caliber && normCaliber(item.traitData.caliber) === want) current += measure(item, e.quantity, 'rounds');
      goal = t.amount;
      unit = 'rounds';
      break;
    }
    case 'supply':
      current = t.nutrient === 'water' ? supply.waterDays : supply.food.perNutrient[t.nutrient];
      if (!Number.isFinite(current)) current = 0; // no household set: nothing to measure against
      goal = t.days;
      unit = 'days';
      break;
  }
  const ratio = goal > 0 ? Math.min(current / goal, 1) : 0;
  return { target: t, current, goal, ratio, met: goal > 0 && current >= goal, unit };
}

// --- dashboard read models ---

export interface MonthBucket {
  month: string; // YYYY-MM
  count: number;
}

/** Entries expiring per month for the next `months` months, plus already expired ones. */
export function expiryTimeline(s: VaultState, months = 12, now = new Date()): { expired: number; buckets: MonthBucket[] } {
  const buckets: MonthBucket[] = [];
  for (let i = 0; i < months; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    buckets.push({ month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, count: 0 });
  }
  const today = now.toISOString().slice(0, 10);
  let expired = 0;
  for (const { e } of activeStock(s)) {
    if (!e.expiry) continue;
    if (e.expiry < today) expired++;
    else {
      const bucket = buckets.find((b) => b.month === e.expiry!.slice(0, 7));
      if (bucket) bucket.count++;
    }
  }
  return { expired, buckets };
}

export interface CountBy {
  id: string;
  label: string;
  count: number;
}

export function entriesByCategory(s: VaultState): CountBy[] {
  const m = new Map<string, number>();
  for (const { item } of activeStock(s)) m.set(item.categoryId, (m.get(item.categoryId) ?? 0) + 1);
  return [...m].map(([id, count]) => ({ id, label: s.categories[id]?.name ?? id, count })).sort((a, b) => b.count - a.count);
}

export function entriesByInventory(s: VaultState): CountBy[] {
  const m = new Map<string, number>();
  for (const { e } of activeStock(s)) m.set(e.inventoryId, (m.get(e.inventoryId) ?? 0) + 1);
  return Object.values(s.inventories)
    .filter((i) => !i.archived)
    .map((i) => ({ id: i.id, label: i.name, count: m.get(i.id) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}

export interface Upcoming {
  kind: 'expiry' | 'permit' | 'maintenance';
  date: string; // ISO date
  entry: StockEntry;
  item: Item;
}

/** Dated events within `days` (and anything overdue), soonest first. */
export function upcoming(s: VaultState, days = 60, now = new Date()): Upcoming[] {
  const until = new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  const out: Upcoming[] = [];
  for (const { e, item } of activeStock(s)) {
    if (e.expiry && e.expiry <= until) out.push({ kind: 'expiry', date: e.expiry, entry: e, item });
    if (e.permit?.expiry && e.permit.expiry <= until) out.push({ kind: 'permit', date: e.permit.expiry, entry: e, item });
    if (e.maintenanceIntervalDays) {
      const last = e.maintenance?.at(-1)?.date;
      const due = last ? new Date(Date.parse(last) + e.maintenanceIntervalDays * 86_400_000).toISOString().slice(0, 10) : now.toISOString().slice(0, 10);
      if (due <= until) out.push({ kind: 'maintenance', date: due, entry: e, item });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
