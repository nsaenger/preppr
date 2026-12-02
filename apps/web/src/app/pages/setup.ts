import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { cryptoSupported } from '../core/crypto';
import { TPipe, errorText } from '../core/i18n';
import { Server } from '../core/server';
import { MIN_PASSPHRASE, Session } from '../core/session';
import { AuthFrame } from '../ui/auth-frame';
import { val } from '../ui/dom';
import { ServerSelect } from '../ui/server-select';

@Component({
  selector: 'pr-setup',
  imports: [TPipe, AuthFrame, ServerSelect],
  template: `
    <pr-auth-frame [title]="'setup.title' | t">
      <form class="flex flex-col gap-3" (submit)="$event.preventDefault(); submit()">
        <p class="text-sm normal-case tracking-normal text-dim">{{ 'setup.intro' | t }}</p>

        <div>
          <label class="label block" for="name">{{ 'setup.name' | t }}</label>
          <input id="name" class="field" autocomplete="nickname" [value]="name()" (input)="name.set(val($event))" />
        </div>
        <div>
          <label class="label block" for="pass">{{ 'setup.passphrase' | t }}</label>
          <input id="pass" class="field" type="password" autocomplete="new-password" [value]="pass()" (input)="pass.set(val($event))" />
        </div>
        <div>
          <label class="label block" for="confirm">{{ 'setup.confirm' | t }}</label>
          <input id="confirm" class="field" type="password" autocomplete="new-password" [value]="confirm()" (input)="confirm.set(val($event))" />
        </div>

        <p class="border-l-4 border-accent bg-surface-2 p-2 text-sm normal-case tracking-normal">{{ 'setup.warning' | t }}</p>

        <pr-server-select [(value)]="server" />

        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <button class="btn" type="submit" [disabled]="busy()">{{ (busy() ? 'setup.working' : 'setup.submit') | t }}</button>
      </form>
    </pr-auth-frame>
  `,
})
export class Setup {
  private readonly session = inject(Session);
  private readonly srv = inject(Server);
  private readonly router = inject(Router);
  protected readonly val = val;

  readonly name = signal('');
  readonly pass = signal('');
  readonly confirm = signal('');
  readonly server = signal(this.srv.settings());
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async submit() {
    this.error.set(null);
    if (!this.name().trim()) return this.error.set(errorText('name_required'));
    if (this.pass().length < MIN_PASSPHRASE) return this.error.set(errorText('passphrase_short'));
    if (this.pass() !== this.confirm()) return this.error.set(errorText('passphrase_mismatch'));

    this.busy.set(true);
    try {
      if (!(await cryptoSupported())) throw new Error('unsupported_browser');
      await this.srv.save(this.server());
      await this.session.create(this.name().trim(), this.pass());
      this.pass.set('');
      this.confirm.set('');
      await this.router.navigateByUrl('/');
      void this.srv.connect();
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
