import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { summarizeInventories } from '@preppr/core';
import { TPipe, errorText, fmtDate } from '../core/i18n';
import { VaultStore } from '../core/vault-store';

@Component({
  selector: 'pr-inventories',
  imports: [FormsModule, RouterLink, TPipe],
  template: `
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-3">
        <span class="tag text-lg">INV</span>
        <h1 class="font-display text-3xl font-bold text-accent">{{ 'inv.title' | t }}</h1>
        <span class="hidden h-px flex-1 bg-line sm:block"></span>
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" class="accent-[var(--pr-accent)]" [ngModel]="showArchived()" (ngModelChange)="showArchived.set($event)" />
          {{ 'inv.showArchived' | t }}
        </label>
      </div>
      <p class="bg-bg p-2 text-sm normal-case tracking-normal text-dim">{{ 'inv.intro' | t }}</p>

      <form class="panel flex flex-col gap-2 p-3 sm:flex-row" (ngSubmit)="create()">
        <input class="field mt-0 flex-1" name="newName" maxlength="80" [placeholder]="'inv.newPlaceholder' | t" [(ngModel)]="newName" />
        <button class="btn shrink-0" type="submit">+ {{ 'inv.create' | t }}</button>
      </form>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (!store.ready()) {
        <p class="label">{{ 'common.loading' | t }}</p>
      } @else if (!visible().length) {
        <p class="panel p-6 text-center normal-case tracking-normal text-dim">{{ 'inv.empty' | t }}</p>
      } @else {
        <div class="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
          @for (s of visible(); track s.inventory.id; let i = $index) {
            <article class="panel-accent flex" [class.opacity-60]="s.inventory.archived">
              <a class="tag flex w-20 shrink-0 flex-col items-center justify-center hover:brightness-110" [routerLink]="['/inventories', s.inventory.id]">
                <span class="text-xs">INV</span>
                <span class="text-2xl">{{ code(i) }}</span>
              </a>
              <div class="flex min-w-0 flex-1 flex-col gap-3 p-3">
                @if (renaming() === s.inventory.id) {
                  <form class="flex gap-2" (ngSubmit)="rename(s.inventory.id)">
                    <input class="field mt-0" name="rename" maxlength="80" [(ngModel)]="renameValue" />
                    <button class="btn px-3 py-1 text-sm" type="submit">{{ 'common.save' | t }}</button>
                    <button class="px-2 text-sm text-dim hover:text-ink" type="button" (click)="renaming.set(null)">{{ 'common.cancel' | t }}</button>
                  </form>
                } @else {
                  <a class="truncate font-display text-xl text-accent hover:underline" [routerLink]="['/inventories', s.inventory.id]">
                    {{ s.inventory.name }}
                    @if (s.inventory.archived) { <span class="label ml-2 border border-line px-1">{{ 'inv.archived' | t }}</span> }
                  </a>
                }

                <dl class="grid grid-cols-3 gap-2 text-sm">
                  <div><dt class="label">{{ 'inv.entries' | t }}</dt><dd class="font-display text-2xl">{{ s.entries }}</dd></div>
                  <div><dt class="label">{{ 'inv.items' | t }}</dt><dd class="font-display text-2xl">{{ s.items }}</dd></div>
                  <div><dt class="label">{{ 'inv.nextExpiry' | t }}</dt><dd class="mt-1">{{ s.nextExpiry ? date(s.nextExpiry) : ('inv.none' | t) }}</dd></div>
                </dl>

                <div class="flex flex-wrap items-center gap-3 border-t border-line pt-2 text-xs">
                  @if (confirming() === s.inventory.id) {
                    <span class="normal-case tracking-normal text-dim">{{ 'inv.deleteHint' | t }}</span>
                    <button class="text-red-400 underline" (click)="remove(s.inventory.id)">{{ 'common.yes' | t }}</button>
                    <button class="text-dim underline" (click)="confirming.set(null)">{{ 'common.no' | t }}</button>
                  } @else {
                    <button class="hover:text-accent" (click)="startRename(s.inventory.id, s.inventory.name)">{{ 'inv.rename' | t }}</button>
                    <button class="hover:text-accent" (click)="setArchived(s.inventory.id, !s.inventory.archived)">
                      {{ (s.inventory.archived ? 'inv.unarchive' : 'inv.archive') | t }}
                    </button>
                    <button class="text-dim hover:text-red-400" (click)="confirming.set(s.inventory.id)">{{ 'common.delete' | t }}</button>
                  }
                </div>
              </div>
            </article>
          }
        </div>
      }
    </section>
  `,
})
export class Inventories {
  readonly store = inject(VaultStore);
  readonly showArchived = signal(false);
  readonly renaming = signal<string | null>(null);
  readonly confirming = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  newName = '';
  renameValue = '';

  readonly visible = computed(() => summarizeInventories(this.store.state()).filter((s) => this.showArchived() || !s.inventory.archived));
  protected readonly date = fmtDate;
  protected code = (i: number) => String(i + 1).padStart(2, '0');

  async create() {
    const name = this.newName.trim();
    if (!name) return this.error.set(errorText('inventory_name_required'));
    await this.run(() => this.store.commit({ t: 'inventory.create', id: crypto.randomUUID(), name }));
    this.newName = '';
  }

  startRename(id: string, name: string) {
    this.renameValue = name;
    this.renaming.set(id);
  }

  async rename(id: string) {
    const name = this.renameValue.trim();
    if (!name) return this.error.set(errorText('inventory_name_required'));
    await this.run(() => this.store.commit({ t: 'inventory.update', id, name }));
    this.renaming.set(null);
  }

  setArchived(id: string, archived: boolean) {
    return this.run(() => this.store.commit({ t: 'inventory.update', id, archived }));
  }

  async remove(id: string) {
    await this.run(() => this.store.commit({ t: 'inventory.delete', id }));
    this.confirming.set(null);
  }

  private async run(fn: () => Promise<void>) {
    this.error.set(null);
    try {
      await fn();
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
