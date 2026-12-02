import type { Target, TargetProgress, VaultState } from '@preppr/core';
import { categoryName, fmtNumber, t, unitName, type TKey } from './i18n';

/** Human label for a target, e.g. "Ammunition · rounds" or "Food: kcal". */
export function targetLabel(s: VaultState, tg: Target): string {
  switch (tg.kind) {
    case 'category':
      return `${categoryName(s.categories[tg.categoryId])} · ${measureLabel(tg.measure)}`;
    case 'item':
      return s.items[tg.itemId]?.name ?? t('target.unknownItem');
    case 'caliber':
      return `${t('trait.caliber')} ${tg.caliber}`;
    case 'supply':
      return tg.nutrient === 'water' ? t('nut.waterLeft') : `${t('nut.foodLeft')} · ${t(`nutrient.${tg.nutrient}` as TKey)}`;
  }
}

export function measureLabel(m: string): string {
  return m === 'count' ? t('target.measure.count') : m === 'rounds' ? unitName('round') : m === 'days' ? t('nut.days') : unitName(m);
}

/** "123 / 500 rounds" */
export function progressText(p: TargetProgress): string {
  const round = (v: number) => (p.unit === 'days' ? Math.floor(v * 10) / 10 : v);
  return `${fmtNumber(round(p.current))} / ${fmtNumber(p.goal)} ${measureLabel(p.unit)}`;
}
