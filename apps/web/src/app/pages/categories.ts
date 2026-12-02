import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TRAITS, UNITS, type Category, type TraitId, type Unit } from '@preppr/core';
import { TPipe, categoryName, errorText, unitName, type TKey } from '../core/i18n';
import { VaultStore } from '../core/vault-store';

interface Draft {
  id: string | null; // null = new
  name: string;
  traits: Set<TraitId>;
  units: Set<Unit>;
}

@Component({
  selector: 'pr-categories',
  imports: [FormsModule, TPipe],
  template: `
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="tag text-lg">CAT</span>
        <h1 class="font-display text-3xl font-bold text-accent">{{ 'cat.title' | t }}</h1>
        <span class="hidden h-px flex-1 bg-line sm:block"></span>
        @if (!draft()) { <button class="btn" (click)="startNew()">+ {{ 'cat.create' | t }}</button> }
      </div>
      <p class="bg-bg p-2 text-sm normal-case tracking-normal text-dim">{{ 'cat.intro' | t }}</p>

      @if (draft(); as d) {
        <form class="panel-accent flex flex-col gap-4 p-4" (ngSubmit)="save()">
          <h2 class="font-display text-xl text-accent">{{ (d.id ? 'cat.edit' : 'cat.create') | t }}</h2>
          <label class="block max-w-md"><span class="label">{{ 'cat.name' | t }}</span>
            <input class="field" name="name" maxlength="60" [(ngModel)]="d.name" /></label>

          <fieldset>
            <legend class="label mb-2">{{ 'cat.traits' | t }}</legend>
            <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              @for (tr of traits; track tr.id) {
                <label class="flex cursor-pointer gap-3 border p-3" [class.border-accent]="d.traits.has(tr.id)" [class.border-line]="!d.traits.has(tr.id)">
                  <input type="checkbox" class="mt-1 accent-[var(--pr-accent)]" [checked]="d.traits.has(tr.id)" (change)="toggle(d.traits, tr.id)" />
                  <span>
                    <span class="block">{{ traitKey(tr.id) | t }}</span>
                    <span class="block text-xs normal-case tracking-normal text-dim">{{ traitDesc(tr.id) | t }}</span>
                  </span>
                </label>
              }
            </div>
          </fieldset>

          <fieldset>
            <legend class="label mb-2">{{ 'cat.units' | t }}</legend>
            <div class="flex flex-wrap gap-2">
              @for (u of units; track u) {
                <label class="flex cursor-pointer items-center gap-2 border px-3 py-1 text-sm" [class.border-accent]="d.units.has(u)" [class.text-accent]="d.units.has(u)" [class.border-line]="!d.units.has(u)">
                  <input type="checkbox" class="sr-only" [checked]="d.units.has(u)" (change)="toggle(d.units, u)" />{{ unitLabel(u) }}
                </label>
              }
            </div>
          </fieldset>

          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <div class="flex justify-end gap-3">
            <button type="button" class="text-sm text-dim hover:text-ink" (click)="draft.set(null)">{{ 'common.cancel' | t }}</button>
            <button class="btn" type="submit">{{ 'common.save' | t }}</button>
          </div>
        </form>
      }

      <div class="grid gap-2 lg:grid-cols-2">
        @for (c of list(); track c.id) {
          <article class="panel flex flex-col gap-2 p-3">
            <div class="flex items-center gap-2">
              <h3 class="font-display text-lg text-accent">{{ catName(c) }}</h3>
              <span class="label border border-line px-1">{{ (c.builtIn ? 'cat.builtIn' : 'cat.custom') | t }}</span>
              <span class="label ml-auto">{{ usage()[c.id] || 0 }} {{ 'inv.items' | t }}</span>
            </div>
            <div class="flex flex-wrap gap-1">
              @for (tr of c.traits; track tr) { <span class="badge ml-0">{{ traitKey(tr) | t }}</span> }
              @if (!c.traits.length) { <span class="text-xs text-dim">{{ 'cat.noTraits' | t }}</span> }
            </div>
            <div class="text-xs normal-case tracking-normal text-dim">{{ unitList(c) }}</div>
            @if (!c.builtIn) {
              <div class="flex gap-3 border-t border-line pt-2 text-xs">
                <button class="hover:text-accent" (click)="startEdit(c)">{{ 'common.edit' | t }}</button>
                @if (usage()[c.id]) {
                  <span class="text-dim normal-case tracking-normal">{{ 'cat.inUse' | t }}</span>
                } @else if (confirming() === c.id) {
                  <button class="text-red-400 underline" (click)="remove(c.id)">{{ 'common.yes' | t }}</button>
                  <button class="text-dim underline" (click)="confirming.set(null)">{{ 'common.no' | t }}</button>
                } @else {
                  <button class="text-dim hover:text-red-400" (click)="confirming.set(c.id)">{{ 'common.delete' | t }}</button>
                }
              </div>
            }
          </article>
        }
      </div>
    </section>
  `,
})
export class Categories {
  readonly store = inject(VaultStore);
  protected readonly traits = TRAITS;
  protected readonly units = UNITS;
  protected readonly unitLabel = unitName;
  protected readonly catName = categoryName;

  readonly draft = signal<Draft | null>(null);
  readonly confirming = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  readonly list = computed(() =>
    Object.values(this.store.state().categories).sort((a, b) => Number(b.builtIn) - Number(a.builtIn) || categoryName(a).localeCompare(categoryName(b))),
  );
  readonly usage = computed(() => {
    const n: Record<string, number> = {};
    for (const i of Object.values(this.store.state().items)) n[i.categoryId] = (n[i.categoryId] ?? 0) + 1;
    return n;
  });

  traitKey = (id: TraitId) => `trait.${id}` as TKey;
  traitDesc = (id: TraitId) => `trait.${id}.desc` as TKey;
  unitList = (c: Category) => c.units.map(unitName).join(' · ');

  startNew() {
    this.error.set(null);
    this.draft.set({ id: null, name: '', traits: new Set(), units: new Set(['piece']) });
  }

  startEdit(c: Category) {
    this.error.set(null);
    this.draft.set({ id: c.id, name: c.name, traits: new Set(c.traits), units: new Set(c.units) });
  }

  toggle<T>(set: Set<T>, v: T) {
    if (set.has(v)) set.delete(v);
    else set.add(v);
    this.draft.update((d) => (d ? { ...d } : d)); // new reference so the template re-renders
  }

  async save() {
    const d = this.draft();
    if (!d) return;
    const name = d.name.trim();
    if (!name) return this.error.set(errorText('category_name_required'));
    if (!d.units.size) return this.error.set(errorText('category_units_required'));
    const traits = TRAITS.map((t) => t.id).filter((t) => d.traits.has(t));
    const units = UNITS.filter((u) => d.units.has(u));
    try {
      await this.store.commit(
        d.id ? { t: 'category.update', id: d.id, name, traits, units } : { t: 'category.create', id: crypto.randomUUID(), name, traits, units },
      );
      this.draft.set(null);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  async remove(id: string) {
    await this.store.commit({ t: 'category.delete', id });
    this.confirming.set(null);
  }
}
