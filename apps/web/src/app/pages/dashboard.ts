import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  entriesByCategory,
  entriesByInventory,
  expiryTimeline,
  supplySummary,
  targetProgress,
  upcoming,
  type Target,
  type VaultState,
} from '@preppr/core';
import { TPipe, categoryName, fmtDate, fmtNumber, locale, t, type TKey } from '../core/i18n';
import { progressText, targetLabel } from '../core/target-text';
import { VaultStore } from '../core/vault-store';
import { BarList, ColumnChart, type BarRow, type Column } from '../ui/charts';
import { RingGauge } from '../ui/ring-gauge';

const SCALE_DAYS = 90;

/** Category a target belongs to: its own, its item's, the caliber's items', or food/water for supply days. */
function targetCategory(s: VaultState, t: Target): string {
  switch (t.kind) {
    case 'category':
      return t.categoryId;
    case 'item':
      return s.items[t.itemId]?.categoryId ?? '?';
    case 'caliber': {
      const norm = (c: string) => c.toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, '');
      const item = Object.values(s.items).find((i) => i.traitData.caliber && norm(i.traitData.caliber) === norm(t.caliber));
      return item?.categoryId ?? 'ammunition';
    }
    case 'supply':
      return t.nutrient === 'water' ? 'water' : 'food';
  }
}
const UPCOMING_DAYS = 60;

@Component({
  selector: 'pr-dashboard',
  imports: [RouterLink, TPipe, RingGauge, BarList, ColumnChart],
  template: `
    @if (!store.ready()) {
      <p class="label">{{ 'common.loading' | t }}</p>
    } @else {
      <section class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <span class="tag text-lg">HUD</span>
          <h1 class="font-display text-3xl font-bold text-accent">{{ 'dash.title' | t }}</h1>
          <span class="hidden h-px flex-1 bg-line sm:block"></span>
          <span class="label">{{ 'nut.household' | t }}: {{ supply().persons }}</span>
        </div>

        <!-- KPI tiles -->
        <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
          @for (k of kpis(); track k.key) {
            <a class="panel-accent flex items-stretch hover:brightness-110" [routerLink]="k.link">
              <span class="tag flex w-14 items-center justify-center text-xs">{{ k.code }}</span>
              <span class="flex flex-col px-3 py-2">
                <span class="label">{{ k.key | t }}</span>
                <span class="font-display text-3xl font-bold">{{ k.value }}</span>
              </span>
            </a>
          }
        </div>

        <!-- supply gauges + targets summary -->
        <div class="grid gap-2 lg:grid-cols-3">
          <a class="panel flex items-center gap-3 p-3 hover:border-accent" routerLink="/nutrition">
            <pr-ring-gauge [value]="supply().persons ? supply().food.days : null" [scale]="scale" [label]="'nut.foodLeft' | t" />
            <div class="flex flex-col gap-1 text-sm">
              <span class="text-accent">{{ 'nut.foodLeft' | t }}</span>
              <span class="label">{{ 'nut.limiting' | t }}</span>
              <span>{{ supply().limiting ? (nutrientKey(supply().limiting!) | t) : '—' }}</span>
              @if (supply().missingNutrition.length) {
                <span class="text-xs normal-case tracking-normal text-dim">▲ {{ supply().missingNutrition.length }} {{ 'dash.uncounted' | t }}</span>
              }
            </div>
          </a>
          <a class="panel flex items-center gap-3 p-3 hover:border-accent" routerLink="/nutrition">
            <pr-ring-gauge [value]="supply().persons ? supply().waterDays : null" [scale]="scale" [label]="'nut.waterLeft' | t" />
            <div class="flex flex-col gap-1 text-sm">
              <span class="text-accent">{{ 'nut.waterLeft' | t }}</span>
              <span class="label">{{ 'nut.stored' | t }}</span>
              <span>{{ num(supply().litres) }} l</span>
            </div>
          </a>
          <a class="panel flex items-center gap-3 p-3 hover:border-accent" routerLink="/settings">
            <pr-ring-gauge [value]="targets().length ? metCount() : null" [scale]="targets().length || 1" [unit]="'dash.metUnit' | t" [label]="'target.title' | t" />
            <div class="flex flex-col gap-1 text-sm">
              <span class="text-accent">{{ 'target.title' | t }}</span>
              @if (targets().length) {
                <span>{{ metCount() }} / {{ targets().length }} {{ 'dash.met' | t }}</span>
              } @else {
                <span class="text-xs normal-case tracking-normal text-dim">{{ 'dash.noTargets' | t }}</span>
              }
            </div>
          </a>
        </div>
        <p class="label normal-case tracking-normal">{{ 'nut.scaleHint' | t }} {{ scale }} · {{ 'nut.estimate' | t }}</p>

        <!-- target progress -->
        @if (targets().length) {
          <div class="panel p-3">
            <h2 class="mb-3 font-display text-lg text-accent">{{ 'dash.targets' | t }}</h2>
            <div class="grid gap-x-6 gap-y-4 xl:grid-cols-2">
              @for (g of targetGroups(); track g.key) {
                <div>
                  <div class="mb-2 flex items-center gap-2 border-b border-line pb-1">
                    <span class="h-2 w-2 bg-accent"></span>
                    <h3 class="text-sm text-accent">{{ g.label }}</h3>
                    <span class="label ml-auto">{{ g.met }} / {{ g.rows.length }} {{ 'dash.met' | t }}</span>
                  </div>
                  <pr-bar-list [rows]="g.rows" [label]="g.label" />
                </div>
              }
            </div>
          </div>
        }

        <!-- expiry -->
        <div class="grid gap-2 xl:grid-cols-[2fr_1fr]">
          <div class="panel p-3">
            <div class="mb-3 flex flex-wrap items-center gap-3">
              <h2 class="font-display text-lg text-accent">{{ 'dash.expiry' | t }}</h2>
              <span class="label">{{ 'dash.next12' | t }}</span>
              @if (timeline().expired) {
                <span class="ml-auto border border-red-500 px-2 text-xs text-red-400">▲ {{ timeline().expired }} {{ 'stock.expired' | t }}</span>
              }
            </div>
            <pr-column-chart [columns]="expiryColumns()" [label]="'dash.expiry' | t" />
          </div>
          <div class="panel p-3">
            <h2 class="mb-2 font-display text-lg text-accent">{{ 'dash.upcoming' | t }}</h2>
            <p class="label mb-2">{{ 'dash.within' | t }} {{ upcomingDays }} {{ 'nut.days' | t }}</p>
            <ul class="flex max-h-56 flex-col overflow-y-auto text-sm">
              @for (u of next(); track u.entry.id + u.kind) {
                <li class="flex items-center gap-2 border-b border-line/50 py-1 last:border-b-0">
                  <span class="w-24 shrink-0 font-mono text-xs" [class.text-red-400]="u.date < today" [class.text-accent]="u.date >= today">{{ date(u.date) }}</span>
                  <span class="badge ml-0 shrink-0">{{ upKey(u.kind) | t }}</span>
                  <a class="truncate normal-case tracking-normal hover:text-accent" [routerLink]="['/inventories', u.entry.inventoryId]">{{ u.item.name }}</a>
                </li>
              } @empty {
                <li class="text-xs normal-case tracking-normal text-dim">{{ 'dash.nothingDue' | t }}</li>
              }
            </ul>
          </div>
        </div>

        <!-- distribution -->
        <div class="grid gap-2 lg:grid-cols-2">
          <div class="panel p-3">
            <h2 class="mb-3 font-display text-lg text-accent">{{ 'dash.byCategory' | t }}</h2>
            @if (categoryRows().length) { <pr-bar-list [rows]="categoryRows()" [label]="'dash.byCategory' | t" /> }
            @else { <p class="text-xs normal-case tracking-normal text-dim">{{ 'stock.empty' | t }}</p> }
          </div>
          <div class="panel p-3">
            <h2 class="mb-3 font-display text-lg text-accent">{{ 'dash.byStorage' | t }}</h2>
            @if (storageRows().length) { <pr-bar-list [rows]="storageRows()" [label]="'dash.byStorage' | t" /> }
            @else { <p class="text-xs normal-case tracking-normal text-dim">{{ 'inv.empty' | t }}</p> }
          </div>
        </div>

        <!-- consumables -->
        @if (consumableRows().length) {
          <div class="panel p-3">
            <h2 class="mb-3 font-display text-lg text-accent">{{ 'dash.runway' | t }}</h2>
            <pr-bar-list [rows]="consumableRows()" [label]="'dash.runway' | t" />
            <p class="label mt-2 normal-case tracking-normal">{{ 'nut.scaleHint' | t }} {{ scale }}</p>
          </div>
        }
      </section>
    }
  `,
})
export class Dashboard {
  readonly store = inject(VaultStore);
  protected readonly scale = SCALE_DAYS;
  protected readonly upcomingDays = UPCOMING_DAYS;
  protected readonly num = fmtNumber;
  protected readonly date = fmtDate;
  protected readonly today = new Date().toISOString().slice(0, 10);

  nutrientKey = (k: string) => `nutrient.${k}` as TKey;
  upKey = (k: string) => `dash.up.${k}` as TKey;

  readonly supply = computed(() => supplySummary(this.store.state()));
  readonly targets = computed(() => {
    const s = this.store.state();
    return s.settings.targets.map((t) => targetProgress(s, t, this.supply()));
  });
  readonly metCount = computed(() => this.targets().filter((p) => p.met).length);
  readonly timeline = computed(() => expiryTimeline(this.store.state()));
  readonly next = computed(() => upcoming(this.store.state(), UPCOMING_DAYS).slice(0, 30));

  readonly kpis = computed(() => {
    const s = this.store.state();
    const active = Object.values(s.stock).filter((e) => e.quantity > 0).length;
    return [
      { key: 'nav.inventories' as TKey, code: 'INV', value: Object.values(s.inventories).filter((i) => !i.archived).length, link: '/inventories' },
      { key: 'inv.items' as TKey, code: 'ITM', value: Object.keys(s.items).length, link: '/inventories' },
      { key: 'inv.entries' as TKey, code: 'STK', value: active, link: '/inventories' },
      { key: 'nav.catalog' as TKey, code: 'CTL', value: Object.keys(s.catalog).length, link: '/catalog' },
    ];
  });

  /** Targets grouped by the category they concern, least-complete first within each group. */
  readonly targetGroups = computed(() => {
    const s = this.store.state();
    const groups = new Map<string, { key: string; label: string; met: number; rows: BarRow[]; worst: number }>();
    for (const p of [...this.targets()].sort((a, b) => a.ratio - b.ratio)) {
      const catId = targetCategory(s, p.target);
      const g = groups.get(catId) ?? { key: catId, label: categoryName(s.categories[catId]), met: 0, rows: [], worst: p.ratio };
      g.met += p.met ? 1 : 0;
      g.rows.push({
        key: p.target.id,
        label: (p.met ? '✓ ' : '') + targetLabel(s, p.target),
        value: p.current,
        max: p.goal,
        display: progressText(p),
        emphasis: !p.met,
      });
      groups.set(catId, g);
    }
    return [...groups.values()].sort((a, b) => a.worst - b.worst || a.label.localeCompare(b.label));
  });

  readonly expiryColumns = computed((): Column[] => {
    const fmt = new Intl.DateTimeFormat(locale(), { month: 'short' });
    const fmtLong = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' });
    return this.timeline().buckets.map((b) => {
      const d = new Date(`${b.month}-01T00:00:00`);
      return { key: b.month, label: fmt.format(d), value: b.count, title: `${fmtLong.format(d)}: ${b.count}` };
    });
  });

  readonly categoryRows = computed((): BarRow[] => {
    const s = this.store.state();
    return entriesByCategory(s).map((c) => ({ key: c.id, label: categoryName(s.categories[c.id]), value: c.count, display: String(c.count) }));
  });

  readonly storageRows = computed((): BarRow[] =>
    entriesByInventory(this.store.state()).map((c) => ({ key: c.id, label: c.label, value: c.count, display: String(c.count), link: ['/inventories', c.id] })),
  );

  readonly consumableRows = computed((): BarRow[] =>
    this.supply()
      .consumables.slice(0, 8)
      .map((c) => ({
        key: c.item.id,
        label: c.item.name,
        value: Number.isFinite(c.days) ? c.days : SCALE_DAYS,
        max: SCALE_DAYS,
        display: `${Number.isFinite(c.days) ? fmtNumber(Math.floor(c.days)) : '∞'} ${t('nut.days')}`,
        emphasis: c.days < 30,
      })),
  );
}
