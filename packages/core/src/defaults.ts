import type { Category, DailyNeeds, Settings, VaultSettings } from './model.js';

export { UNITS, type Unit } from './model.js';

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', builtIn: true, traits: ['nutrition', 'expiry'], units: ['piece', 'can', 'jar', 'bottle', 'pack', 'box', 'bag', 'g', 'kg', 'ml', 'l'] },
  { id: 'water', name: 'Water', builtIn: true, traits: ['water', 'expiry'], units: ['bottle', 'canister', 'pack', 'l', 'ml'] },
  { id: 'medical', name: 'Medical', builtIn: true, traits: ['expiry', 'consumption'], units: ['piece', 'pack', 'box', 'bottle', 'g', 'ml'] },
  { id: 'hygiene', name: 'Hygiene', builtIn: true, traits: ['consumption'], units: ['piece', 'roll', 'pack', 'bottle', 'box', 'g', 'kg', 'ml', 'l'] },
  { id: 'power', name: 'Communication / Power', builtIn: true, traits: ['consumption'], units: ['piece', 'pack', 'canister', 'l', 'ml', 'kg'] },
  { id: 'utilities', name: 'Utilities', builtIn: true, traits: ['expiry'], units: ['piece', 'pack', 'box', 'roll', 'bag', 'm', 'kg', 'l'] },
  { id: 'equipment', name: 'Equipment', builtIn: true, traits: [], units: ['piece', 'box', 'm'] },
  { id: 'tools', name: 'Tools', builtIn: true, traits: [], units: ['piece', 'box'] },
  { id: 'weapons', name: 'Weapons', builtIn: true, traits: ['serial', 'maintenance', 'permit', 'sensitive'], units: ['piece'] },
  { id: 'ammunition', name: 'Ammunition', builtIn: true, traits: ['caliber', 'sensitive'], units: ['round', 'box'] },
];

// Rough averaged reference values (g unless noted); user-editable in settings.
export const DEFAULT_DAILY_NEEDS: DailyNeeds = {
  adult: { kcal: 2250, carbs: 280, sugars: 50, fat: 75, saturatedFat: 20, protein: 60, fiber: 30, salt: 6 },
  child: { kcal: 1400, carbs: 175, sugars: 30, fat: 50, saturatedFat: 15, protein: 30, fiber: 18, salt: 4 },
};

export const DEFAULT_WATER_LITRES_PER_PERSON = 3;

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  household: { adults: 2, children: 0 },
  dailyNeeds: DEFAULT_DAILY_NEEDS,
  waterPerPerson: DEFAULT_WATER_LITRES_PER_PERSON,
  targets: [],
};

export const DEFAULT_SETTINGS: Settings = {
  household: { adults: 2, children: 0 },
  dailyNeeds: DEFAULT_DAILY_NEEDS,
  cloudSync: false,
};
