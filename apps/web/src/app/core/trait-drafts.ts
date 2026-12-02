// Form drafts for trait data: plain mutable objects bound with ngModel, converted to ops on save.
import {
  NUTRIENTS,
  contentUnitsFor,
  hasTrait,
  type Category,
  type Content,
  type Item,
  type Nutrition,
  type StockEntry,
  type TraitData,
} from '@preppr/core';

export type Nutrient = (typeof NUTRIENTS)[number];
const num = (v: unknown): number | null => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

export interface ItemDraft {
  contentAmount: number | null;
  contentUnit: Content['unit'];
  nutrition: Record<Nutrient, number | null>;
  caliber: string;
  consumptionAmount: number | null;
  consumptionPerPerson: boolean;
}

export function itemDraft(item?: Item): ItemDraft {
  const n = item?.traitData.nutrition;
  return {
    contentAmount: item?.content?.amount ?? null,
    contentUnit: item?.content?.unit ?? 'g',
    nutrition: Object.fromEntries(NUTRIENTS.map((k) => [k, n ? n[k] : null])) as Record<Nutrient, number | null>,
    caliber: item?.traitData.caliber ?? '',
    consumptionAmount: item?.traitData.consumption?.amount ?? null,
    consumptionPerPerson: item?.traitData.consumption?.perPerson ?? true,
  };
}

/** Only data for traits the category actually has is kept. */
export function itemTraits(d: ItemDraft, c: Category | undefined, unit: string): { content?: Content; traitData: TraitData } {
  const traitData: TraitData = {};
  const contentUnits = contentUnitsFor(c, unit);
  const amount = num(d.contentAmount);
  const content = contentUnits.length && amount && amount > 0 ? { amount, unit: contentUnits.includes(d.contentUnit) ? d.contentUnit : contentUnits[0]! } : undefined;

  if (hasTrait(c, 'nutrition')) {
    const values = NUTRIENTS.map((k) => num(d.nutrition[k]));
    if (values.some((v) => v !== null)) traitData.nutrition = Object.fromEntries(NUTRIENTS.map((k, i) => [k, values[i] ?? 0])) as unknown as Nutrition;
  }
  if (hasTrait(c, 'caliber') && d.caliber.trim()) traitData.caliber = d.caliber.trim();
  const daily = num(d.consumptionAmount);
  if (hasTrait(c, 'consumption') && daily && daily > 0) traitData.consumption = { amount: daily, perPerson: d.consumptionPerPerson };
  return { content, traitData };
}

export interface StockDraft {
  serial: string;
  permitReference: string;
  permitExpiry: string;
  maintenanceIntervalDays: number | null;
}

export function stockDraft(e?: StockEntry): StockDraft {
  return {
    serial: e?.serial ?? '',
    permitReference: e?.permit?.reference ?? '',
    permitExpiry: e?.permit?.expiry ?? '',
    maintenanceIntervalDays: e?.maintenanceIntervalDays ?? null,
  };
}

/** Stock trait fields; `null` means "clear" so the same result works for create (dropped) and update. */
export function stockTraits(d: StockDraft, c: Category | undefined) {
  const permit = { ...(d.permitReference.trim() ? { reference: d.permitReference.trim() } : {}), ...(d.permitExpiry ? { expiry: d.permitExpiry } : {}) };
  const interval = num(d.maintenanceIntervalDays);
  return {
    serial: hasTrait(c, 'serial') && d.serial.trim() ? d.serial.trim() : null,
    permit: hasTrait(c, 'permit') && Object.keys(permit).length ? permit : null,
    maintenanceIntervalDays: hasTrait(c, 'maintenance') && interval && interval > 0 ? Math.round(interval) : null,
  };
}

/** Drops nulls, for create ops. */
export const defined = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as { [K in keyof T]?: NonNullable<T[K]> };
