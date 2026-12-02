import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { supplySummary, targetProgress, type CategoryMeasure, type Target } from '@preppr/core';
import { TPipe, categoryName, errorText, unitName } from '../core/i18n';
import { progressText, targetLabel } from '../core/target-text';
import { VaultStore } from '../core/vault-store';

type Kind = Target['kind'];
type SupplyNutrient = Extract<Target, { kind: 'supply' }>['nutrient'];

/** Settings section for stock targets (§2.15): per category, item, caliber or days of supply. */
@Component({
  selector: 'pr-target-editor',
  imports: [FormsModule, TPipe],
  template: `
    <div class="panel flex flex-col gap-3 p-4">
      <h2 class="font-display text-lg text-accent">{{ 'target.title' | t }}</h2>
      <p class="hint mt-0">{{ 'target.intro' | t }}</p>

      @if (rows().length) {
        <ul class="flex flex-col">
          @for (r of rows(); track r.p.target.id) {
            <li class="flex flex-wrap items-center gap-3 border-b border-line/50 py-2 last:border-b-0">
              <span class="badge ml-0">{{ kindKey(r.p.target.kind) | t }}</span>
              <span class="min-w-0 flex-1 normal-case tracking-normal">{{ r.label }}</span>
              <span class="font-mono text-xs" [class.text-accent]="r.p.met">{{ r.progress }}</span>
              <button class="text-xs hover:text-accent" (click)="edit(r.p.target)">{{ 'common.edit' | t }}</button>
              <button class="text-xs text-dim hover:text-red-400" (click)="remove(r.p.target.id)">{{ 'common.delete' | t }}</button>
            </li>
          }
        </ul>
      }

      <form class="grid gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-4" (ngSubmit)="save()">
        <label class="block"><span class="label">{{ 'target.kind' | t }}</span>
          <select class="field" name="kind" [ngModel]="kind()" (ngModelChange)="kind.set($event)">
            <option value="category">{{ 'target.kind.category' | t }}</option>
            <option value="item">{{ 'target.kind.item' | t }}</option>
            <option value="caliber">{{ 'target.kind.caliber' | t }}</option>
            <option value="supply">{{ 'target.kind.supply' | t }}</option>
          </select></label>

        @switch (kind()) {
          @case ('category') {
            <label class="block"><span class="label">{{ 'stock.category' | t }}</span>
              <select class="field" name="cat" [(ngModel)]="categoryId">
                @for (c of categories(); track c.id) { <option [value]="c.id">{{ catName(c) }}</option> }
              </select></label>
            <label class="block"><span class="label">{{ 'target.measure' | t }}</span>
              <select class="field" name="measure" [(ngModel)]="measure">
                <option value="count">{{ 'target.measure.count' | t }}</option>
                <option value="kg">kg</option>
                <option value="l">l</option>
                <option value="rounds">{{ unitLabel('round') }}</option>
              </select></label>
          }
          @case ('item') {
            <label class="block sm:col-span-2"><span class="label">{{ 'stock.item' | t }}</span>
              <select class="field" name="item" [(ngModel)]="itemId">
                @for (i of items(); track i.id) { <option [value]="i.id">{{ i.name }} ({{ unitLabel(i.unit) }})</option> }
              </select></label>
          }
          @case ('caliber') {
            <label class="block sm:col-span-2"><span class="label">{{ 'trait.caliber' | t }}</span>
              <input class="field" name="caliber" list="known-calibers" maxlength="40" placeholder="9×19 mm" [(ngModel)]="caliber" />
              <datalist id="known-calibers">@for (c of calibers(); track c) { <option [value]="c"></option> }</datalist></label>
          }
          @case ('supply') {
            <label class="block sm:col-span-2"><span class="label">{{ 'target.supplyOf' | t }}</span>
              <select class="field" name="nutrient" [(ngModel)]="nutrient">
                <option value="kcal">{{ 'nutrient.kcal' | t }}</option>
                <option value="carbs">{{ 'nutrient.carbs' | t }}</option>
                <option value="fat">{{ 'nutrient.fat' | t }}</option>
                <option value="protein">{{ 'nutrient.protein' | t }}</option>
                <option value="water">{{ 'category.water' | t }}</option>
              </select></label>
          }
        }

        <label class="block"><span class="label">{{ (kind() === 'supply' ? 'target.days' : 'target.amount') | t }}</span>
          <input class="field" name="amount" type="number" min="0" step="any" [(ngModel)]="amount" /></label>

        @if (error()) { <p class="error sm:col-span-2 lg:col-span-4">{{ error() }}</p> }
        <div class="flex items-end justify-end gap-3 sm:col-span-2 lg:col-span-4">
          @if (editingId()) { <button type="button" class="text-sm text-dim hover:text-ink" (click)="reset()">{{ 'common.cancel' | t }}</button> }
          <button class="btn" type="submit">{{ (editingId() ? 'common.save' : 'target.add') | t }}</button>
        </div>
      </form>
    </div>
  `,
})
export class TargetEditor {
  private readonly store = inject(VaultStore);
  protected readonly catName = categoryName;
  protected readonly unitLabel = unitName;

  readonly kind = signal<Kind>('supply');
  readonly editingId = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  categoryId = 'food';
  measure: CategoryMeasure = 'count';
  itemId = '';
  caliber = '';
  nutrient: SupplyNutrient = 'kcal';
  amount: number | null = 30;

  readonly categories = computed(() => Object.values(this.store.state().categories));
  readonly items = computed(() => Object.values(this.store.state().items).sort((a, b) => a.name.localeCompare(b.name)));
  readonly calibers = computed(() => [...new Set(Object.values(this.store.state().items).map((i) => i.traitData.caliber).filter((c): c is string => !!c))]);
  readonly rows = computed(() => {
    const s = this.store.state();
    const supply = supplySummary(s);
    return s.settings.targets.map((tg) => {
      const p = targetProgress(s, tg, supply);
      return { p, label: targetLabel(s, tg), progress: progressText(p) };
    });
  });

  kindKey = (k: Kind) => `target.kind.${k}` as const;

  edit(tg: Target) {
    this.error.set(null);
    this.editingId.set(tg.id);
    this.kind.set(tg.kind);
    if (tg.kind === 'category') [this.categoryId, this.measure, this.amount] = [tg.categoryId, tg.measure, tg.amount];
    if (tg.kind === 'item') [this.itemId, this.amount] = [tg.itemId, tg.amount];
    if (tg.kind === 'caliber') [this.caliber, this.amount] = [tg.caliber, tg.amount];
    if (tg.kind === 'supply') [this.nutrient, this.amount] = [tg.nutrient, tg.days];
  }

  reset() {
    this.editingId.set(null);
    this.error.set(null);
  }

  async save() {
    const amount = Number(this.amount);
    if (!(amount > 0)) return this.error.set(errorText('quantity_invalid'));
    const id = this.editingId() ?? crypto.randomUUID();
    let target: Target;
    switch (this.kind()) {
      case 'category':
        target = { id, kind: 'category', categoryId: this.categoryId, measure: this.measure, amount };
        break;
      case 'item':
        if (!this.itemId) return this.error.set(errorText('item_name_required'));
        target = { id, kind: 'item', itemId: this.itemId, amount };
        break;
      case 'caliber':
        if (!this.caliber.trim()) return this.error.set(errorText('caliber_required'));
        target = { id, kind: 'caliber', caliber: this.caliber.trim(), amount };
        break;
      case 'supply':
        target = { id, kind: 'supply', nutrient: this.nutrient, days: amount };
        break;
    }
    try {
      await this.store.commit({ t: 'target.set', target });
      this.reset();
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  remove(id: string) {
    void this.store.commit({ t: 'target.delete', id });
  }
}
