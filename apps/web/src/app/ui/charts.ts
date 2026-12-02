import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface BarRow {
  key: string;
  label: string;
  value: number;
  display: string; // formatted value, shown at the bar end
  max?: number; // per-row scale (targets); defaults to the chart maximum
  link?: unknown[];
  emphasis?: boolean;
}

/**
 * Horizontal single-series bars: thin marks, value labels in text ink, a hover tooltip per row.
 * With `max` per row it doubles as a progress list (target = full width, a tick marks 100 %).
 */
@Component({
  selector: 'pr-bar-list',
  imports: [RouterLink],
  template: `
    <ul class="flex flex-col gap-2" [attr.aria-label]="label()">
      @for (r of rows(); track r.key) {
        <li class="group relative grid grid-cols-[minmax(6rem,10rem)_1fr_auto] items-center gap-3 text-sm">
          @if (r.link) {
            <a class="truncate normal-case tracking-normal hover:text-accent" [routerLink]="r.link">{{ r.label }}</a>
          } @else {
            <span class="truncate normal-case tracking-normal">{{ r.label }}</span>
          }
          <div class="relative h-3 bg-surface-2">
            <div class="h-full transition-[width]" [class]="r.emphasis ? 'bg-accent' : 'bg-ink'" [style.width.%]="pct(r)"></div>
            <span class="pointer-events-none absolute -top-8 left-0 z-10 hidden whitespace-nowrap border border-accent bg-black px-2 py-1 text-xs normal-case tracking-normal group-hover:block">
              {{ r.label }}: {{ r.display }}
            </span>
          </div>
          <span class="min-w-16 text-right font-mono text-xs">{{ r.display }}</span>
        </li>
      }
    </ul>
  `,
})
export class BarList {
  readonly rows = input.required<BarRow[]>();
  readonly label = input('');
  private readonly max = computed(() => Math.max(1, ...this.rows().map((r) => r.value)));
  pct = (r: BarRow) => Math.max(0, Math.min((r.value / (r.max ?? this.max())) * 100, 100));
}

export interface Column {
  key: string;
  label: string; // axis label
  value: number;
  title: string; // tooltip
}

/** Vertical single-series columns with a baseline, 2px gaps and a hover tooltip per column. */
@Component({
  selector: 'pr-column-chart',
  template: `
    <div class="flex h-40 items-end gap-[2px] border-b border-line" role="img" [attr.aria-label]="label()">
      @for (c of columns(); track c.key) {
        <div class="group relative flex h-full flex-1 items-end">
          <div class="w-full rounded-t-[4px] bg-accent group-hover:brightness-125" [style.height.%]="pct(c)"></div>
          @if (c.value) {
            <span class="absolute left-1/2 -translate-x-1/2 font-mono text-[10px]" [style.bottom.%]="pct(c)">{{ c.value }}</span>
          }
          <span class="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap border border-accent bg-black px-2 py-1 text-xs normal-case tracking-normal group-hover:block">
            {{ c.title }}
          </span>
        </div>
      }
    </div>
    <div class="mt-1 flex gap-[2px]">
      @for (c of columns(); track c.key) { <span class="label flex-1 text-center">{{ c.label }}</span> }
    </div>
  `,
})
export class ColumnChart {
  readonly columns = input.required<Column[]>();
  readonly label = input('');
  private readonly max = computed(() => Math.max(1, ...this.columns().map((c) => c.value)));
  pct = (c: Column) => (c.value / this.max()) * 88; // headroom for the value label
}
