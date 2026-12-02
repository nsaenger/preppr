import type { DailyNeeds, Household, Item, Nutrition, StockEntry } from './model.js';
import { nutritionPerUnit } from './traits.js';

export const NUTRIENTS = ['kcal', 'carbs', 'sugars', 'fat', 'saturatedFat', 'protein', 'fiber', 'salt'] as const;

export const emptyNutrition = (): Nutrition =>
  Object.fromEntries(NUTRIENTS.map((k) => [k, 0])) as unknown as Nutrition;

/** Sums nutrition over stock, optionally limited to the given inventories. */
export function sumNutrition(items: Item[], stock: StockEntry[], inventoryIds?: string[]): Nutrition {
  const byId = new Map(items.map((i) => [i.id, i]));
  const total = emptyNutrition();
  for (const s of stock) {
    if (inventoryIds && !inventoryIds.includes(s.inventoryId)) continue;
    const item = byId.get(s.itemId);
    const n = item && nutritionPerUnit(item);
    if (!n || s.quantity <= 0) continue;
    for (const k of NUTRIENTS) total[k] += n[k] * s.quantity;
  }
  return total;
}

export function householdNeeds(h: Household, needs: DailyNeeds): Nutrition {
  const total = emptyNutrition();
  for (const k of NUTRIENTS) total[k] = h.adults * needs.adult[k] + h.children * needs.child[k];
  return total;
}

/** Days of food left per nutrient; `days` is the limiting value among kcal, carbs, fat and protein. */
export function foodLeft(available: Nutrition, daily: Nutrition) {
  const perNutrient = emptyNutrition();
  for (const k of NUTRIENTS) perNutrient[k] = daily[k] > 0 ? available[k] / daily[k] : Infinity;
  const days = Math.min(perNutrient.kcal, perNutrient.carbs, perNutrient.fat, perNutrient.protein);
  return { days, kcalDays: perNutrient.kcal, perNutrient };
}
