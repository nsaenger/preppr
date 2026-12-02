export type Id = string;

export type TraitId = 'nutrition' | 'expiry' | 'serial' | 'caliber' | 'water' | 'consumption' | 'maintenance' | 'permit' | 'sensitive';

export const UNITS = ['piece', 'can', 'jar', 'bottle', 'canister', 'pack', 'box', 'bag', 'roll', 'g', 'kg', 'ml', 'l', 'm', 'round'] as const;
export type Unit = (typeof UNITS)[number];

export interface Inventory {
  id: Id;
  name: string;
  archived: boolean;
}

export interface Category {
  id: Id;
  name: string;
  builtIn: boolean;
  traits: TraitId[];
  units: Unit[]; // units offered when storing items of this category
}

/** Nutrient values; for items stored per 100 g or 100 ml. */
export interface Nutrition {
  kcal: number;
  carbs: number;
  sugars: number;
  fat: number;
  saturatedFat: number;
  protein: number;
  fiber: number;
  salt: number;
}

/** What one counted unit (can, bottle, box, …) contains; measured units (g, l, …) don't need it. */
export interface Content {
  amount: number;
  unit: 'g' | 'ml' | 'round';
}

export interface Consumption {
  amount: number; // units used per day
  perPerson: boolean; // true: multiplied by household size
}

export interface TraitData {
  nutrition?: Nutrition; // per 100 g / 100 ml (nutrition trait)
  caliber?: string; // caliber trait
  consumption?: Consumption; // consumption trait
}

export interface Item {
  id: Id;
  categoryId: Id;
  name: string;
  unit: string;
  content?: Content;
  barcode?: string;
  traitData: TraitData;
}

export interface Permit {
  reference?: string;
  expiry?: string; // ISO date
}

export interface MaintenanceLog {
  id: Id;
  date: string; // ISO date
  action: string;
  note?: string;
}

export interface StockEntry {
  id: Id;
  itemId: Id;
  inventoryId: Id;
  quantity: number;
  location?: string; // e.g. "Shelf 2 / Bin B"
  expiry?: string; // ISO date (expiry trait)
  serial?: string; // serial trait
  permit?: Permit; // permit trait
  maintenanceIntervalDays?: number; // maintenance trait
  maintenance?: MaintenanceLog[];
  note?: string;
}

/** Barcode → item template (§2.6). Lives in the vault, so it is encrypted and synced like everything else. */
export interface CatalogItem {
  barcode: string;
  name: string;
  categoryId: Id;
  unit: string;
  content?: Content;
  traitData: TraitData;
  source: 'local' | 'server' | 'openfoodfacts';
}

/** What a category target counts: raw units, or a converted measure. */
export type CategoryMeasure = 'count' | 'kg' | 'l' | 'rounds';

/** Stock targets (§2.15). */
export type Target =
  | { id: Id; kind: 'category'; categoryId: Id; measure: CategoryMeasure; amount: number }
  | { id: Id; kind: 'item'; itemId: Id; amount: number } // in the item's unit
  | { id: Id; kind: 'caliber'; caliber: string; amount: number } // rounds across all items of that caliber
  | { id: Id; kind: 'supply'; nutrient: 'kcal' | 'carbs' | 'fat' | 'protein' | 'water'; days: number }; // days for the household

/** Household-wide settings stored in the vault (§2.5). */
export interface VaultSettings {
  household: Household;
  dailyNeeds: DailyNeeds;
  waterPerPerson: number; // litres per person per day
  targets: Target[];
}

export interface Household {
  adults: number;
  children: number;
}

/** Daily reference needs per person. */
export interface DailyNeeds {
  adult: Nutrition;
  child: Nutrition;
}

export interface Settings {
  household: Household;
  dailyNeeds: DailyNeeds;
  cloudSync: boolean;
}
