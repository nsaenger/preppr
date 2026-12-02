// "Food / Water left" and consumable runway (README §2.4, §2.5).
import type { Item, Nutrition } from './model.js';
import { NUTRIENTS, emptyNutrition, foodLeft, householdNeeds } from './nutrition.js';
import { hasTrait, litresPerUnit, nutritionPerUnit } from './traits.js';
import type { VaultState } from './vault.js';

export interface ConsumableRunway {
  item: Item;
  quantity: number;
  perDay: number;
  days: number;
}

export interface SupplySummary {
  persons: number;
  available: Nutrition;
  daily: Nutrition;
  food: ReturnType<typeof foodLeft>;
  limiting: (typeof NUTRIENTS)[number] | null;
  litres: number;
  dailyLitres: number;
  waterDays: number;
  consumables: ConsumableRunway[];
  /** Food items in stock that can't be counted: no nutrition values, or a counted unit without content. */
  missingNutrition: Item[];
}

/** Inventories default to all non-archived ones. */
export function supplySummary(s: VaultState, inventoryIds?: string[]): SupplySummary {
  const ids = new Set(inventoryIds ?? Object.values(s.inventories).filter((i) => !i.archived).map((i) => i.id));
  const { household, dailyNeeds, waterPerPerson } = s.settings;
  const persons = household.adults + household.children;

  const qty = new Map<string, number>(); // item id → quantity in scope
  for (const e of Object.values(s.stock))
    if (ids.has(e.inventoryId) && e.quantity > 0 && s.items[e.itemId]) qty.set(e.itemId, (qty.get(e.itemId) ?? 0) + e.quantity);

  const available = emptyNutrition();
  let litres = 0;
  const consumables: ConsumableRunway[] = [];
  const missingNutrition: Item[] = [];

  for (const [itemId, q] of qty) {
    const item = s.items[itemId]!;
    const cat = s.categories[item.categoryId];
    if (hasTrait(cat, 'nutrition')) {
      const n = nutritionPerUnit(item);
      if (n) for (const k of NUTRIENTS) available[k] += n[k] * q;
      else missingNutrition.push(item);
    }
    if (hasTrait(cat, 'water')) litres += (litresPerUnit(item) ?? 0) * q;
    const c = item.traitData.consumption;
    if (hasTrait(cat, 'consumption') && c && c.amount > 0) {
      const perDay = c.amount * (c.perPerson ? persons : 1);
      consumables.push({ item, quantity: q, perDay, days: perDay > 0 ? q / perDay : Infinity });
    }
  }

  const daily = householdNeeds(household, dailyNeeds);
  const food = foodLeft(available, daily);
  const main = ['kcal', 'carbs', 'fat', 'protein'] as const;
  const limiting = persons ? main.reduce((a, b) => (food.perNutrient[b] < food.perNutrient[a] ? b : a)) : null;
  const dailyLitres = persons * waterPerPerson;

  return {
    persons,
    available,
    daily,
    food,
    limiting,
    litres,
    dailyLitres,
    waterDays: dailyLitres > 0 ? litres / dailyLitres : Infinity,
    consumables: consumables.sort((a, b) => a.days - b.days),
    missingNutrition: missingNutrition.sort((a, b) => a.name.localeCompare(b.name)),
  };
}
