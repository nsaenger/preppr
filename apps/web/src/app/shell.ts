import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TPipe, t, type TKey } from './core/i18n';
import { Server } from './core/server';
import { Session } from './core/session';

@Component({
  selector: 'pr-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TPipe],
  template: `
    <div class="flex min-h-full flex-col gap-2 p-2 md:flex-row">
      <nav class="panel flex flex-col gap-1 p-2 md:w-56">
        <div class="tag mb-2 text-lg">PREPPR</div>
        @for (n of nav; track n.key) {
          @if (n.path) {
            <a class="rail-btn" [routerLink]="n.path" routerLinkActive="!border-accent !text-accent" [routerLinkActiveOptions]="{ exact: n.path === '/' }">{{ n.key | t }}</a>
          } @else {
            <span class="rail-btn cursor-not-allowed opacity-40" [title]="'nav.soon' | t">{{ n.key | t }}</span>
          }
        }
      </nav>
      <div class="flex flex-1 flex-col gap-2">
        <header class="panel flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
          <span><span class="label">{{ 'shell.account' | t }} </span>{{ session.displayName() }}</span>
          <span class="label border border-line px-1">{{ modeLabel() }}</span>
          <span class="flex items-center gap-2" [class.text-accent]="status().kind === 'online'">
            <span class="inline-block h-2 w-2" [class]="dot()"></span>
            {{ statusText() }}
            @if (status().kind === 'online') { <span class="font-mono text-xs text-dim">{{ accountShort() }}</span> }
          </span>
          @if (status().kind === 'error') {
            <button class="text-accent underline" (click)="srv.connect()">{{ 'status.retry' | t }}</button>
          }
          <button class="ml-auto border border-ink px-3 py-1 hover:border-accent hover:text-accent" (click)="lock()">{{ 'shell.lock' | t }}</button>
        </header>
        <main class="panel hatch flex-1 p-4"><router-outlet /></main>
      </div>
    </div>
  `,
})
export class Shell {
  readonly session = inject(Session);
  readonly srv = inject(Server);
  private readonly router = inject(Router);

  readonly nav: { key: TKey; path: string | null }[] = [
    { key: 'nav.dashboard', path: '/' },
    { key: 'nav.inventories', path: '/inventories' },
    { key: 'nav.categories', path: '/categories' },
    { key: 'nav.nutrition', path: '/nutrition' },
    { key: 'nav.catalog', path: '/catalog' },
    { key: 'nav.scan', path: '/scan' },
    { key: 'nav.settings', path: '/settings' },
  ];
  readonly status = this.srv.status;
  readonly modeLabel = computed(() => {
    const s = this.srv.settings();
    return s.mode === 'selfhosted' ? `${t('server.selfhosted')} · ${s.url}` : t(`server.${s.mode}`);
  });
  readonly statusText = computed(() => {
    const s = this.status();
    return t(`status.${s.kind}` as TKey) + (s.kind === 'error' ? ` (${s.code})` : '');
  });
  readonly dot = computed(() => ({ off: 'bg-dim', connecting: 'bg-ink animate-pulse', online: 'bg-accent', error: 'bg-red-500' })[this.status().kind]);
  readonly accountShort = computed(() => {
    const s = this.status();
    return s.kind === 'online' ? s.accountId.slice(0, 8) : '';
  });

  async lock() {
    await this.srv.logout();
    this.session.lock();
    await this.router.navigateByUrl('/login');
  }
}
