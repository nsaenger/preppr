import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NUTRIENTS, supplySummary } from '@preppr/core';
import { TPipe, fmtNumber, unitName, type TKey } from '../core/i18n';
import { VaultStore } from '../core/vault-store';
import { RingGauge } from '../ui/ring-gauge';

const SCALE_DAYS = 90;

@Component({
  selector: 'pr-nutrition',
  imports: [RouterLink, TPipe, RingGauge],
  template: `
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="tag text-lg">NUT</span>
        <h1 class="font-display text-3xl font-bold text-accent">{{ 'nav.nutrition' | t }}</h1>
        <span class="hidden h-px flex-1 bg-line sm:block"></span>
        <a class="text-sm hover:text-accent" routerLink="/settings">{{ 'nut.household' | t }}: {{ s().persons }} · {{ 'nav.settings' | t }} ▸</a>
      </div>

      <!-- inventory scope -->
      <div class="panel flex flex-wrap items-center gap-2 p-3">
        <span class="label mr-2">{{ 'nut.scope' | t }}</span>
        <button class="chip" [class.chip-on]="selected() === null" (click)="selected.set(null)">{{ 'nut.all' | t }}</button>
        @for (i of inventories(); track i.id) {
          <button class="chip" [class.chip-on]="isOn(i.id)" (click)="toggle(i.id)">{{ i.name }}</button>
        }
      </div>

      @if (!s().persons) {
        <p class="error">{{ 'nut.noHousehold' | t }} <a class="underline" routerLink="/settings">{{ 'nav.settings' | t }}</a></p>
      }

      <!-- readouts -->
      <div class="grid gap-2 md:grid-cols-2">
        <div class="panel-accent flex flex-wrap items-center gap-4 p-4">
          <pr-ring-gauge [value]="persons() ? s().food.days : null" [scale]="scale" [label]="'nut.foodLeft' | t" />
          <div class="flex flex-col gap-1">
            <span class="text-accent">{{ 'nut.foodLeft' | t }}</span>
            <span class="label">{{ 'nut.limiting' | t }}</span>
            <span>{{ s().limiting ? (nutrientKey(s().limiting!) | t) : '—' }}</span>
            <span class="label mt-1">kcal</span>
            <span>{{ num(s().available.kcal) }} / {{ num(s().daily.kcal) }} {{ 'nut.perDay' | t }}</span>
          </div>
        </div>
        <div class="panel-accent flex flex-wrap items-center gap-4 p-4">
          <pr-ring-gauge [value]="persons() ? s().waterDays : null" [scale]="scale" [label]="'nut.waterLeft' | t" />
          <div class="flex flex-col gap-1">
            <span class="text-accent">{{ 'nut.waterLeft' | t }}</span>
            <span class="label">{{ 'nut.stored' | t }}</span>
            <span>{{ num(s().litres) }} l</span>
            <span class="label mt-1">{{ 'nut.need' | t }}</span>
            <span>{{ num(s().dailyLitres) }} l {{ 'nut.perDay' | t }}</span>
          </div>
        </div>
      </div>
      <p class="label normal-case tracking-normal">{{ 'nut.scaleHint' | t }} {{ scale }} · {{ 'nut.estimate' | t }}</p>

      <!-- per nutrient -->
      <div class="panel p-3">
        <h2 class="mb-3 font-display text-lg text-accent">{{ 'nut.perNutrient' | t }}</h2>
        <div class="flex flex-col gap-2">
          @for (k of nutrients; track k) {
            <div class="grid grid-cols-[8rem_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[10rem_1fr_14rem]">
              <span [class.text-accent]="k === s().limiting">{{ nutrientKey(k) | t }}</span>
              <div class="h-3 border border-line"><div class="h-full" [class]="k === s().limiting ? 'bg-accent' : 'bg-ink'" [style.width.%]="bar(k)"></div></div>
              <span class="text-right font-mono text-xs">
                {{ days(k) }} {{ 'nut.days' | t }}
                <span class="hidden text-dim sm:inline"> · {{ num(s().available[k]) }} / {{ num(s().daily[k]) }}</span>
              </span>
            </div>
          }
        </div>
      </div>

      <!-- consumables -->
      <div class="panel p-3">
        <h2 class="mb-3 font-display text-lg text-accent">{{ 'nut.consumables' | t }}</h2>
        @if (!s().consumables.length) {
          <p class="text-sm normal-case tracking-normal text-dim">{{ 'nut.noConsumables' | t }}</p>
        } @else {
          <table class="w-full text-left text-sm">
            <thead class="label border-b border-line"><tr><th class="py-1">{{ 'stock.item' | t }}</th><th>{{ 'stock.quantity' | t }}</th><th>{{ 'nut.use' | t }}</th><th class="text-right">{{ 'nut.days' | t }}</th></tr></thead>
            <tbody>
              @for (c of s().consumables; track c.item.id) {
                <tr class="border-b border-line/50 last:border-b-0">
                  <td class="py-1 normal-case tracking-normal">{{ c.item.name }}</td>
                  <td>{{ num(c.quantity) }} {{ unitLabel(c.item.unit) }}</td>
                  <td>{{ num(c.perDay) }} / {{ 'trait.day' | t }}</td>
                  <td class="text-right font-display text-lg" [class.text-accent]="c.days < 30">{{ fmtDays(c.days) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>

      @if (s().missingNutrition.length) {
        <div class="border-l-4 border-accent bg-surface-2 p-3 text-sm normal-case tracking-normal">
          <p class="mb-1">{{ 'nut.missing' | t }}</p>
          <p class="text-dim">{{ missingNames() }}</p>
        </div>
      }
    </section>
  `,
})
export class Nutrition {
  readonly store = inject(VaultStore);
  protected readonly nutrients = NUTRIENTS;
  protected readonly num = fmtNumber;
  protected readonly unitLabel = unitName;
  protected readonly scale = SCALE_DAYS;

  /** null = all active inventories. */
  readonly selected = signal<Set<string> | null>(null);
  readonly inventories = computed(() => Object.values(this.store.state().inventories).filter((i) => !i.archived).sort((a, b) => a.name.localeCompare(b.name)));
  readonly s = computed(() => supplySummary(this.store.state(), this.selected() ? [...this.selected()!] : undefined));
  readonly persons = computed(() => this.s().persons);
  readonly missingNames = computed(() => this.s().missingNutrition.map((i) => i.name).join(', '));

  nutrientKey = (k: string) => `nutrient.${k}` as TKey;
  isOn = (id: string) => this.selected()?.has(id) ?? false;

  toggle(id: string) {
    const next = new Set(this.selected() ?? []);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next.size ? next : null);
  }

  days(k: (typeof NUTRIENTS)[number]) {
    return this.fmtDays(this.s().food.perNutrient[k]);
  }

  bar(k: (typeof NUTRIENTS)[number]) {
    const d = this.s().food.perNutrient[k];
    return Number.isFinite(d) ? Math.min((d / SCALE_DAYS) * 100, 100) : 0;
  }

  fmtDays(d: number) {
    return Number.isFinite(d) ? fmtNumber(Math.floor(d * 10) / 10) : '—';
  }
}
