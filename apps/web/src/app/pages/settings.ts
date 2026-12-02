import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DEFAULT_VAULT_SETTINGS, NUTRIENTS, type DailyNeeds, type Nutrition } from '@preppr/core';
import { TPipe, errorText, type TKey } from '../core/i18n';
import { Prefs } from '../core/prefs';
import { VaultStore } from '../core/vault-store';
import { TargetEditor } from '../ui/target-editor';

type Needs = Record<'adult' | 'child', Record<(typeof NUTRIENTS)[number], number | null>>;

const clone = (n: DailyNeeds): Needs => ({ adult: { ...n.adult }, child: { ...n.child } });

@Component({
  selector: 'pr-settings',
  imports: [FormsModule, TPipe, TargetEditor],
  template: `
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="tag text-lg">SET</span>
        <h1 class="font-display text-3xl font-bold text-accent">{{ 'nav.settings' | t }}</h1>
      </div>

      <div class="panel flex flex-col gap-2 p-4">
        <h2 class="font-display text-lg text-accent">{{ 'set.device' | t }}</h2>
        <label class="flex cursor-pointer items-start gap-3">
          <input type="checkbox" class="mt-1 accent-[var(--pr-accent)]" [checked]="prefs.value().openFoodFacts" (change)="setOff($any($event.target).checked)" />
          <span>
            <span class="block">{{ 'set.off' | t }}</span>
            <span class="block text-sm normal-case tracking-normal text-dim">{{ 'set.offHint' | t }}</span>
          </span>
        </label>
      </div>

      <form class="flex flex-col gap-4" (ngSubmit)="save()">
        <div class="panel grid gap-3 p-4 sm:grid-cols-3">
          <h2 class="font-display text-lg text-accent sm:col-span-3">{{ 'set.household' | t }}</h2>
          <label class="block"><span class="label">{{ 'set.adults' | t }}</span>
            <input class="field" name="adults" type="number" min="0" step="1" [(ngModel)]="adults" /></label>
          <label class="block"><span class="label">{{ 'set.children' | t }}</span>
            <input class="field" name="children" type="number" min="0" step="1" [(ngModel)]="children" /></label>
          <label class="block"><span class="label">{{ 'set.water' | t }}</span>
            <input class="field" name="water" type="number" min="0" step="0.1" [(ngModel)]="water" /></label>
          <p class="hint sm:col-span-3">{{ 'set.householdHint' | t }}</p>
        </div>

        <div class="panel p-4">
          <div class="mb-3 flex flex-wrap items-center gap-3">
            <h2 class="font-display text-lg text-accent">{{ 'set.dailyNeeds' | t }}</h2>
            <button type="button" class="ml-auto text-sm text-dim underline hover:text-ink" (click)="resetNeeds()">{{ 'set.reset' | t }}</button>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full min-w-[22rem] text-left text-sm">
              <thead class="label border-b border-line"><tr><th class="py-1"></th><th>{{ 'set.adult' | t }}</th><th>{{ 'set.child' | t }}</th></tr></thead>
              <tbody>
                @for (k of nutrients; track k) {
                  <tr class="border-b border-line/50 last:border-b-0">
                    <td class="py-1 pr-3">{{ nutrientKey(k) | t }}</td>
                    <td class="pr-2"><input class="field mt-0 py-1" type="number" min="0" step="any" [name]="'a-' + k" [(ngModel)]="needs.adult[k]" /></td>
                    <td><input class="field mt-0 py-1" type="number" min="0" step="any" [name]="'c-' + k" [(ngModel)]="needs.child[k]" /></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="hint">{{ 'set.needsHint' | t }}</p>
        </div>

        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <div class="flex items-center justify-end gap-3">
          @if (saved()) { <span class="text-sm text-accent">{{ 'set.saved' | t }}</span> }
          <button class="btn" type="submit">{{ 'common.save' | t }}</button>
        </div>
      </form>

      <pr-target-editor />
    </section>
  `,
})
export class Settings {
  private readonly store = inject(VaultStore);
  readonly prefs = inject(Prefs);

  setOff(on: boolean) {
    void this.prefs.set({ openFoodFacts: on });
  }
  protected readonly nutrients = NUTRIENTS;
  nutrientKey = (k: string) => `nutrient.${k}` as TKey;

  adults = 0;
  children = 0;
  water = 0;
  needs: Needs = clone(DEFAULT_VAULT_SETTINGS.dailyNeeds);
  readonly saved = signal(false);
  readonly error = signal<string | null>(null);
  private readonly current = computed(() => this.store.state().settings);

  constructor() {
    // Load once the vault is decrypted; later saves keep the form as typed.
    effect(() => {
      if (!this.store.ready()) return;
      const s = this.current();
      untracked(() => {
        this.adults = s.household.adults;
        this.children = s.household.children;
        this.water = s.waterPerPerson;
        this.needs = clone(s.dailyNeeds);
      });
    });
  }

  resetNeeds() {
    this.needs = clone(DEFAULT_VAULT_SETTINGS.dailyNeeds);
    this.water = DEFAULT_VAULT_SETTINGS.waterPerPerson;
  }

  async save() {
    this.saved.set(false);
    const whole = (v: unknown) => Number.isInteger(Number(v)) && Number(v) >= 0;
    if (!whole(this.adults) || !whole(this.children)) return this.error.set(errorText('household_invalid'));
    const toNutrition = (r: Needs['adult']) => Object.fromEntries(NUTRIENTS.map((k) => [k, Math.max(Number(r[k]) || 0, 0)])) as unknown as Nutrition;
    try {
      await this.store.commit({
        t: 'settings.update',
        household: { adults: Number(this.adults), children: Number(this.children) },
        waterPerPerson: Math.max(Number(this.water) || 0, 0),
        dailyNeeds: { adult: toNutrition(this.needs.adult), child: toNutrition(this.needs.child) },
      });
      this.error.set(null);
      this.saved.set(true);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
