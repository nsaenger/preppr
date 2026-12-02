// Trait registry (README §2.3): category features are looked up here, never hard-coded per category.
import type { Category, Content, Item, Nutrition, TraitId, Unit } from './model.js';
import { NUTRIENTS, emptyNutrition } from './nutrition.js';

export interface TraitDef {
  id: TraitId;
  /** Where the trait's data lives: on the item (shared by all stock), the stock entry, or the category itself. */
  level: 'item' | 'stock' | 'category';
}

export const TRAITS: TraitDef[] = [
  { id: 'nutrition', level: 'item' },
  { id: 'water', level: 'item' },
  { id: 'consumption', level: 'item' },
  { id: 'caliber', level: 'item' },
  { id: 'expiry', level: 'stock' },
  { id: 'serial', level: 'stock' },
  { id: 'permit', level: 'stock' },
  { id: 'maintenance', level: 'stock' },
  { id: 'sensitive', level: 'category' },
];

export const hasTrait = (c: Pick<Category, 'traits'> | undefined, t: TraitId) => !!c?.traits.includes(t);

export type UnitKind = 'mass' | 'volume' | 'length' | 'rounds' | 'count';
const KIND: Partial<Record<Unit, UnitKind>> = { g: 'mass', kg: 'mass', ml: 'volume', l: 'volume', m: 'length', round: 'rounds' };
export const unitKind = (u: string): UnitKind => KIND[u as Unit] ?? 'count';

/** Base unit a measured unit converts to, with factor (kg → 1000 g). */
const BASE: Partial<Record<Unit, { unit: Content['unit']; factor: number }>> = {
  g: { unit: 'g', factor: 1 },
  kg: { unit: 'g', factor: 1000 },
  ml: { unit: 'ml', factor: 1 },
  l: { unit: 'ml', factor: 1000 },
  round: { unit: 'round', factor: 1 },
};

/**
 * Which content measure a counted unit needs for the category's traits, if any:
 * nutrition → g or ml, water → ml, caliber → rounds per box.
 */
export function contentUnitsFor(c: Category | undefined, unit: string): Content['unit'][] {
  if (unitKind(unit) !== 'count') return [];
  if (hasTrait(c, 'water')) return ['ml'];
  if (hasTrait(c, 'nutrition')) return ['g', 'ml'];
  if (hasTrait(c, 'caliber')) return ['round'];
  return [];
}

/** How much one unit of the item contains, in g / ml / rounds; null if unknown. */
export function contentPerUnit(item: Pick<Item, 'unit' | 'content'>): Content | null {
  const base = BASE[item.unit as Unit];
  if (base) return { amount: base.factor, unit: base.unit };
  return item.content && item.content.amount > 0 ? item.content : null;
}

/** Nutrition of one unit, from per-100 g/ml values and the item's content. */
export function nutritionPerUnit(item: Item): Nutrition | null {
  const n = item.traitData.nutrition;
  const c = contentPerUnit(item);
  if (!n || !c || c.unit === 'round') return null;
  const out = emptyNutrition();
  for (const k of NUTRIENTS) out[k] = (n[k] * c.amount) / 100;
  return out;
}

export function litresPerUnit(item: Item): number | null {
  const c = contentPerUnit(item);
  return c?.unit === 'ml' ? c.amount / 1000 : null;
}

export function roundsPerUnit(item: Item): number | null {
  const c = contentPerUnit(item);
  return c?.unit === 'round' ? c.amount : null;
}
