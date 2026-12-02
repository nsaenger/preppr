import { Component, computed, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NUTRIENTS, contentUnitsFor, hasTrait, type Category } from '@preppr/core';
import { TPipe, unitName, type TKey } from '../core/i18n';
import type { ItemDraft, StockDraft } from '../core/trait-drafts';

const standalone = { standalone: true };

/** Item-level trait fields (content, nutrition, caliber, consumption) for the given category and unit. */
@Component({
  selector: 'pr-item-trait-fields',
  imports: [FormsModule, TPipe],
  template: `
    @if (contentUnits().length) {
      <fieldset class="trait-box" [disabled]="disabled()">
        <legend class="trait-legend">{{ 'trait.content' | t }}</legend>
        <div class="flex gap-2">
          <input class="field mt-0" type="number" min="0" step="any" inputmode="decimal" [attr.aria-label]="'trait.content' | t"
                 [ngModelOptions]="o" [(ngModel)]="draft().contentAmount" />
          <select class="field mt-0 w-28" [ngModelOptions]="o" [(ngModel)]="draft().contentUnit" [attr.aria-label]="'stock.unit' | t">
            @for (u of contentUnits(); track u) { <option [value]="u">{{ unitLabel(u) }}</option> }
          </select>
        </div>
        <p class="hint">{{ 'trait.contentHint' | t }}</p>
      </fieldset>
    }

    @if (has('nutrition')) {
      <details class="trait-box" [open]="openNutrition()">
        <summary class="trait-legend cursor-pointer">{{ 'trait.nutrition' | t }} · {{ 'trait.per100' | t }}</summary>
        <fieldset class="grid grid-cols-2 gap-2 sm:grid-cols-4" [disabled]="disabled()">
          @for (k of nutrients; track k) {
            <label class="block">
              <span class="label">{{ nutrientKey(k) | t }}</span>
              <input class="field" type="number" min="0" step="any" inputmode="decimal" [ngModelOptions]="o" [(ngModel)]="draft().nutrition[k]" />
            </label>
          }
        </fieldset>
      </details>
    }

    @if (has('caliber')) {
      <label class="trait-box block">
        <span class="trait-legend">{{ 'trait.caliber' | t }}</span>
        <input class="field" maxlength="40" placeholder="9×19 mm" [disabled]="disabled()" [ngModelOptions]="o" [(ngModel)]="draft().caliber" />
      </label>
    }

    @if (has('consumption')) {
      <fieldset class="trait-box" [disabled]="disabled()">
        <legend class="trait-legend">{{ 'trait.consumption' | t }}</legend>
        <div class="flex flex-wrap items-center gap-2">
          <input class="field mt-0 w-32" type="number" min="0" step="any" inputmode="decimal" [attr.aria-label]="'trait.dailyUse' | t"
                 [ngModelOptions]="o" [(ngModel)]="draft().consumptionAmount" />
          <span class="text-sm">{{ unitLabel(unit()) }} / {{ 'trait.day' | t }}</span>
          <label class="flex items-center gap-2 text-sm normal-case tracking-normal">
            <input type="checkbox" class="accent-[var(--pr-accent)]" [ngModelOptions]="o" [(ngModel)]="draft().consumptionPerPerson" />
            {{ 'trait.perPerson' | t }}
          </label>
        </div>
      </fieldset>
    }
  `,
})
export class ItemTraitFields {
  readonly category = input.required<Category | undefined>();
  readonly unit = input.required<string>();
  readonly draft = input.required<ItemDraft>();
  readonly disabled = input(false);
  readonly openNutrition = input(false);

  protected readonly o = standalone;
  protected readonly nutrients = NUTRIENTS;
  protected readonly unitLabel = unitName;
  readonly contentUnits = computed(() => contentUnitsFor(this.category(), this.unit()));

  has = (t: Parameters<typeof hasTrait>[1]) => hasTrait(this.category(), t);
  nutrientKey = (k: string) => `nutrient.${k}` as TKey;
}

/** Stock-level trait fields (serial, permit, maintenance interval). Expiry stays with the main form. */
@Component({
  selector: 'pr-stock-trait-fields',
  imports: [FormsModule, TPipe],
  template: `
    @if (has('serial')) {
      <label class="trait-box block">
        <span class="trait-legend">{{ 'trait.serial' | t }}</span>
        <input class="field" maxlength="80" autocomplete="off" [ngModelOptions]="o" [(ngModel)]="draft().serial" />
      </label>
    }
    @if (has('permit')) {
      <fieldset class="trait-box grid gap-2 sm:grid-cols-2">
        <legend class="trait-legend">{{ 'trait.permit' | t }}</legend>
        <label class="block"><span class="label">{{ 'trait.permitReference' | t }}</span>
          <input class="field" maxlength="80" autocomplete="off" [ngModelOptions]="o" [(ngModel)]="draft().permitReference" /></label>
        <label class="block"><span class="label">{{ 'trait.permitExpiry' | t }}</span>
          <input class="field" type="date" [ngModelOptions]="o" [(ngModel)]="draft().permitExpiry" /></label>
      </fieldset>
    }
    @if (has('maintenance')) {
      <label class="trait-box block">
        <span class="trait-legend">{{ 'trait.maintenanceInterval' | t }}</span>
        <input class="field" type="number" min="0" step="1" [ngModelOptions]="o" [(ngModel)]="draft().maintenanceIntervalDays" />
      </label>
    }
  `,
})
export class StockTraitFields {
  readonly category = input.required<Category | undefined>();
  readonly draft = input.required<StockDraft>();
  protected readonly o = standalone;
  has = (t: Parameters<typeof hasTrait>[1]) => hasTrait(this.category(), t);
}
