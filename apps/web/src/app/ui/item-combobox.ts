import { Component, DestroyRef, inject, input, model, output, signal } from '@angular/core';
import { CatalogSearch, MIN_QUERY, type Suggestion } from '../core/catalog-search';
import { TPipe, type TKey } from '../core/i18n';

const DEBOUNCE_MS = 450;

/** Item name input with suggestions from own items, catalogs and (opt-in) Open Food Facts. */
@Component({
  selector: 'pr-item-combobox',
  imports: [TPipe],
  host: { class: 'relative block' },
  template: `
    <input class="field" role="combobox" autocomplete="off" maxlength="120"
           [id]="inputId()" [placeholder]="placeholder()" [value]="value()"
           [attr.aria-expanded]="open()" [attr.aria-controls]="inputId() + '-list'"
           [attr.aria-activedescendant]="active() >= 0 ? inputId() + '-opt-' + active() : null"
           (input)="onInput($any($event.target).value)" (focus)="onFocus()" (blur)="close()"
           (keydown)="onKey($event)" />

    @if (open()) {
      <div class="absolute left-0 right-0 top-full z-20 mt-1 max-h-80 overflow-y-auto border-2 border-accent bg-black shadow-none">
        <ul role="listbox" [id]="inputId() + '-list'">
          @for (s of results(); track s.key; let i = $index) {
            <li role="option" [id]="inputId() + '-opt-' + i" [attr.aria-selected]="i === active()"
                class="flex cursor-pointer items-center gap-3 border-b border-line/50 px-3 py-2 last:border-b-0"
                [class.bg-surface-2]="i === active()" (mousedown)="$event.preventDefault(); pick(s)" (mouseenter)="active.set(i)">
              <span class="badge ml-0 shrink-0" [class.!text-accent]="s.source === 'item'">{{ sourceKey(s.source) | t }}</span>
              <span class="min-w-0 flex-1 truncate normal-case tracking-normal">{{ s.name }}</span>
              @if (s.detail) { <span class="shrink-0 font-mono text-xs text-dim">{{ s.detail }}</span> }
            </li>
          }
        </ul>
        @if (status(); as st) {
          <p class="px-3 py-2 text-xs normal-case tracking-normal text-dim">{{ st | t }}</p>
        }
        @if (remoteSource() === 'openfoodfacts' && results().length) {
          <p class="border-t border-line px-3 py-1 text-[10px] normal-case tracking-normal text-dim">{{ 'off.attribution' | t }}</p>
        }
      </div>
    }
  `,
})
export class ItemCombobox {
  readonly value = model('');
  readonly inputId = input.required<string>();
  readonly placeholder = input('');
  readonly picked = output<Suggestion>();

  private readonly search = inject(CatalogSearch);
  readonly results = signal<Suggestion[]>([]);
  readonly open = signal(false);
  readonly active = signal(-1);
  readonly status = signal<TKey | null>(null);
  readonly remoteSource = signal<'server' | 'openfoodfacts' | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private abort: AbortController | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  sourceKey = (s: Suggestion['source']) => `suggest.${s}` as TKey;

  onFocus() {
    if (this.value().trim()) this.run(this.value());
  }

  onInput(v: string) {
    this.value.set(v);
    this.run(v);
  }

  private run(v: string) {
    this.cancel();
    const q = v.trim();
    const local = this.search.local(q);
    this.results.set(local);
    this.remoteSource.set(null);
    this.active.set(-1);
    this.status.set(null);
    if (local.length || q.length < MIN_QUERY) return this.open.set(local.length > 0);

    const canRemote = this.search.serverEnabled() || this.search.offEnabled();
    this.open.set(true);
    if (!canRemote) return this.status.set('suggest.noneLocal');
    this.status.set('suggest.searching');
    this.timer = setTimeout(async () => {
      const ctrl = (this.abort = new AbortController());
      try {
        const { source, results } = await this.search.remote(q, ctrl.signal);
        if (ctrl.signal.aborted) return;
        this.results.set(results);
        this.remoteSource.set(source);
        this.status.set(results.length ? null : this.search.offEnabled() ? 'suggest.none' : 'suggest.noneOffHint');
      } catch {
        if (!ctrl.signal.aborted) this.status.set('suggest.error');
      }
    }, DEBOUNCE_MS);
  }

  onKey(e: KeyboardEvent) {
    const n = this.results().length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      this.open.set(true);
      this.active.set((this.active() + 1) % n);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      this.active.set((this.active() - 1 + n) % n);
    } else if (e.key === 'Enter' && this.open() && this.active() >= 0) {
      e.preventDefault(); // pick instead of submitting the form
      this.pick(this.results()[this.active()]!);
    } else if (e.key === 'Escape') {
      this.close();
    }
  }

  pick(s: Suggestion) {
    this.value.set(s.name);
    this.picked.emit(s);
    this.close();
  }

  close() {
    this.cancel();
    this.open.set(false);
    this.active.set(-1);
  }

  private cancel() {
    clearTimeout(this.timer);
    this.abort?.abort();
    this.abort = null;
  }
}
