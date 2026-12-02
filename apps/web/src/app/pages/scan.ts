import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { hasTrait, type Category, type Op } from '@preppr/core';
import { TPipe, categoryName, errorText, fmtNumber, t, unitName } from '../core/i18n';
import { BrowserScanner, scannerSupported } from '../core/scanner';
import { VaultStore } from '../core/vault-store';

let lastInventory: string | null = null; // per-session convenience
const unique = (c: Category | undefined) => hasTrait(c, 'serial') || hasTrait(c, 'permit') || hasTrait(c, 'maintenance');

@Component({
  selector: 'pr-scan',
  imports: [FormsModule, TPipe],
  template: `
    <section class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <span class="tag text-lg">SCN</span>
        <h1 class="font-display text-3xl font-bold text-accent">{{ 'nav.scan' | t }}</h1>
        <span class="hidden h-px flex-1 bg-line sm:block"></span>
        @if (camera() === 'live') {
          <button class="border border-ink px-3 py-1 text-sm hover:border-accent hover:text-accent" (click)="stopCamera()">{{ 'scan.stop' | t }}</button>
        } @else if (supported) {
          <button class="btn py-1" (click)="startCamera()" [disabled]="camera() === 'starting'">{{ 'scan.start' | t }}</button>
        }
      </div>

      <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <!-- camera -->
        <div class="panel-accent relative aspect-[4/3] overflow-hidden bg-black">
          <video #video class="h-full w-full object-cover" [class.invisible]="camera() !== 'live'" muted playsinline></video>
          @if (camera() === 'live') {
            <div class="pointer-events-none absolute inset-[15%_10%]">
              <span class="absolute left-0 top-0 h-6 w-6 border-l-4 border-t-4 border-accent"></span>
              <span class="absolute right-0 top-0 h-6 w-6 border-r-4 border-t-4 border-accent"></span>
              <span class="absolute bottom-0 left-0 h-6 w-6 border-b-4 border-l-4 border-accent"></span>
              <span class="absolute bottom-0 right-0 h-6 w-6 border-b-4 border-r-4 border-accent"></span>
              @if (!code()) { <span class="absolute left-0 right-0 top-1/2 h-[2px] animate-pulse bg-accent/80"></span> }
            </div>
            <span class="label absolute bottom-2 left-2 bg-black/70 px-1">{{ (code() ? 'scan.paused' : 'scan.aim') | t }}</span>
          } @else {
            <div class="hatch absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              @switch (camera()) {
                @case ('starting') { <p class="bg-bg p-2 text-sm">{{ 'scan.asking' | t }}</p> }
                @case ('error') { <p class="error bg-bg">{{ cameraError() }}</p> }
                @default {
                  <p class="bg-bg p-2 text-sm normal-case tracking-normal">{{ (supported ? 'scan.idle' : 'scan.unsupported') | t }}</p>
                }
              }
              @if (supported && camera() !== 'starting') { <button class="btn" (click)="startCamera()">{{ 'scan.start' | t }}</button> }
            </div>
          }
        </div>

        <!-- manual entry + result -->
        <div class="flex flex-col gap-3">
          <form class="panel flex flex-wrap items-end gap-2 p-3" (ngSubmit)="resolve(manual)">
            <label class="block flex-1"><span class="label">{{ 'scan.manual' | t }}</span>
              <input class="field font-mono" name="manual" inputmode="numeric" autocomplete="off" maxlength="64" [(ngModel)]="manual" /></label>
            <button class="border border-ink px-3 py-2 text-sm hover:border-accent hover:text-accent" type="submit">{{ 'catalog.lookup' | t }}</button>
          </form>

          @if (code(); as c) {
            <div class="panel flex flex-col gap-3 p-3">
              <div class="flex flex-wrap items-center gap-2">
                <span class="badge ml-0">{{ 'catalog.barcode' | t }}</span>
                <span class="font-mono">{{ c }}</span>
                <button class="ml-auto text-sm text-accent underline" (click)="next()">{{ 'scan.next' | t }}</button>
              </div>

              @if (item(); as it) {
                <div>
                  <div class="font-display text-2xl text-accent normal-case tracking-normal">{{ it.name }}</div>
                  <div class="label">{{ catName(category()) }} · {{ 'scan.inStock' | t }}: {{ num(total()) }} {{ unitLabel(it.unit) }}</div>
                </div>
                @if (perInventory().length) {
                  <ul class="text-sm">
                    @for (p of perInventory(); track p.id) {
                      <li class="flex justify-between border-b border-line/50 py-1 last:border-b-0">
                        <span class="normal-case tracking-normal">{{ p.name }}</span><span class="font-mono">{{ num(p.qty) }}</span>
                      </li>
                    }
                  </ul>
                }

                @if (!inventories().length) {
                  <p class="hint mt-0">{{ 'scan.noStorage' | t }}</p>
                } @else if (isUnique()) {
                  <p class="hint mt-0">{{ 'scan.uniqueHint' | t }}</p>
                  <button class="btn" (click)="openForm()">{{ 'scan.openForm' | t }}</button>
                } @else {
                  <form class="grid gap-2 sm:grid-cols-3" (ngSubmit)="move(1)">
                    <label class="block sm:col-span-2"><span class="label">{{ 'scan.storage' | t }}</span>
                      <select class="field" name="inv" [(ngModel)]="inventoryId">
                        @for (i of inventories(); track i.id) { <option [value]="i.id">{{ i.name }}</option> }
                      </select></label>
                    <label class="block"><span class="label">{{ 'stock.quantity' | t }}</span>
                      <input class="field" name="qty" type="number" min="0" step="any" inputmode="decimal" [(ngModel)]="quantity" /></label>
                    @if (has(category(), 'expiry')) {
                      <label class="block sm:col-span-3"><span class="label">{{ 'stock.expiry' | t }} ({{ 'scan.forStore' | t }})</span>
                        <input class="field" name="exp" type="date" [(ngModel)]="expiry" /></label>
                    }
                    <button class="btn py-3 text-lg sm:col-span-2" type="submit">+ {{ 'stock.store' | t }}</button>
                    <button class="border-2 border-ink py-3 text-lg hover:border-accent hover:text-accent" type="button" (click)="move(-1)">− {{ 'stock.takeOut' | t }}</button>
                  </form>
                }
              } @else {
                @if (catalogEntry(); as e) {
                  <div>
                    <div class="font-display text-2xl text-accent normal-case tracking-normal">{{ e.name }}</div>
                    <div class="label">{{ 'scan.inCatalog' | t }}</div>
                  </div>
                } @else {
                  <p class="text-sm normal-case tracking-normal">{{ 'scan.unknown' | t }}</p>
                }
                @if (inventories().length) {
                  <div class="flex flex-wrap items-end gap-2">
                    <label class="block flex-1"><span class="label">{{ 'scan.storage' | t }}</span>
                      <select class="field" name="inv2" [(ngModel)]="inventoryId">
                        @for (i of inventories(); track i.id) { <option [value]="i.id">{{ i.name }}</option> }
                      </select></label>
                    <button class="btn" (click)="openForm()">{{ 'scan.addNew' | t }}</button>
                  </div>
                } @else {
                  <p class="hint mt-0">{{ 'scan.noStorage' | t }}</p>
                }
              }

              @if (message(); as m) { <p class="border-l-4 border-accent bg-surface-2 p-2 text-sm normal-case tracking-normal" role="status">{{ m }}</p> }
              @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
            </div>
          }
        </div>
      </div>
      <p class="label normal-case tracking-normal">{{ 'scan.privacy' | t }}</p>
    </section>
  `,
})
export class Scan {
  readonly store = inject(VaultStore);
  private readonly router = inject(Router);
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly scanner = new BrowserScanner();

  protected readonly supported = scannerSupported();
  protected readonly num = fmtNumber;
  protected readonly unitLabel = unitName;
  protected readonly catName = categoryName;
  protected readonly has = hasTrait;

  readonly camera = signal<'idle' | 'starting' | 'live' | 'error'>('idle');
  readonly cameraError = signal('');
  readonly code = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  manual = '';
  quantity = 1;
  expiry = '';
  inventoryId = '';

  readonly inventories = computed(() => Object.values(this.store.state().inventories).filter((i) => !i.archived).sort((a, b) => a.name.localeCompare(b.name)));
  readonly item = computed(() => {
    const c = this.code();
    return c ? Object.values(this.store.state().items).find((i) => i.barcode === c) : undefined;
  });
  readonly catalogEntry = computed(() => (this.code() ? this.store.state().catalog[this.code()!] : undefined));
  readonly category = computed((): Category | undefined => (this.item() ? this.store.state().categories[this.item()!.categoryId] : undefined));
  readonly isUnique = computed(() => unique(this.category()));
  readonly perInventory = computed(() => {
    const it = this.item();
    if (!it) return [];
    const s = this.store.state();
    const m = new Map<string, number>();
    for (const e of Object.values(s.stock)) if (e.itemId === it.id && e.quantity > 0) m.set(e.inventoryId, (m.get(e.inventoryId) ?? 0) + e.quantity);
    return [...m].map(([id, qty]) => ({ id, qty, name: s.inventories[id]?.name ?? '?' }));
  });
  readonly total = computed(() => this.perInventory().reduce((a, p) => a + p.qty, 0));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.scanner.stop());
    // Start once the <video> exists; the browser asks for camera permission on first use.
    afterNextRender(() => {
      if (this.supported) void this.startCamera();
    });
  }

  async startCamera() {
    this.camera.set('starting');
    try {
      await this.scanner.start(this.video().nativeElement, (code) => {
        navigator.vibrate?.(60);
        this.resolve(code);
      });
      this.camera.set('live');
    } catch (e) {
      this.scanner.stop();
      this.cameraError.set(errorText(new Error('scan_' + (e as Error).message)));
      this.camera.set('error');
    }
  }

  stopCamera() {
    this.scanner.stop();
    this.camera.set('idle');
  }

  resolve(raw: string) {
    const code = raw.trim();
    if (!/^[0-9A-Za-z-]{1,64}$/.test(code)) return this.error.set(errorText('barcode_invalid'));
    this.error.set(null);
    this.message.set(null);
    this.code.set(code);
    this.quantity = 1;
    this.expiry = '';
    const inv = this.inventories();
    this.inventoryId = inv.find((i) => i.id === lastInventory)?.id ?? this.perInventory()[0]?.id ?? inv[0]?.id ?? '';
  }

  next() {
    this.code.set(null);
    this.message.set(null);
    this.error.set(null);
    this.manual = '';
    this.scanner.resume();
  }

  /** Store (+1) or take out (−1); take-outs use the soonest-expiring stock first (FIFO, §2.14). */
  async move(sign: 1 | -1) {
    const it = this.item();
    const qty = Number(this.quantity);
    if (!it || !this.inventoryId) return;
    if (!(qty > 0)) return this.error.set(errorText('quantity_invalid'));
    const s = this.store.state();
    const ops: Op[] = [];

    if (sign > 0) {
      const expiry = hasTrait(this.category(), 'expiry') && this.expiry ? this.expiry : undefined;
      const existing = Object.values(s.stock).find((e) => e.itemId === it.id && e.inventoryId === this.inventoryId && e.expiry === expiry && !e.location);
      const id = existing?.id ?? crypto.randomUUID();
      if (!existing) ops.push({ t: 'stock.create', id, itemId: it.id, inventoryId: this.inventoryId, expiry });
      ops.push({ t: 'stock.adjust', id, delta: qty });
    } else {
      const entries = Object.values(s.stock)
        .filter((e) => e.itemId === it.id && e.inventoryId === this.inventoryId && e.quantity > 0)
        .sort((a, b) => (a.expiry ?? '9999').localeCompare(b.expiry ?? '9999'));
      let remaining = qty;
      for (const e of entries) {
        if (remaining <= 0) break;
        const d = Math.min(remaining, e.quantity);
        ops.push({ t: 'stock.adjust', id: e.id, delta: -d });
        remaining -= d;
      }
      if (remaining > 0) return this.error.set(errorText('not_enough_stock'));
    }

    try {
      await this.store.commit(...ops);
      lastInventory = this.inventoryId;
      this.error.set(null);
      const inv = s.inventories[this.inventoryId]?.name ?? '';
      const what = `${fmtNumber(qty)} ${unitName(it.unit)} ${it.name}`;
      this.message.set(`${t(sign > 0 ? 'scan.stored' : 'scan.takenOut')}: ${what} ${sign > 0 ? '→' : '←'} ${inv}`);
    } catch (e) {
      this.error.set(errorText(e));
    }
  }

  /** Unknown, catalog-only or unique items go through the full store form, prefilled via the barcode. */
  openForm() {
    if (!this.inventoryId) return;
    lastInventory = this.inventoryId;
    void this.router.navigate(['/inventories', this.inventoryId], { queryParams: { barcode: this.code() } });
  }
}
