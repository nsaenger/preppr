import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TPipe, errorText } from '../core/i18n';
import { Server } from '../core/server';
import { Session } from '../core/session';
import { AuthFrame } from '../ui/auth-frame';
import { val } from '../ui/dom';
import { ServerSelect } from '../ui/server-select';

@Component({
  selector: 'pr-login',
  imports: [TPipe, AuthFrame, ServerSelect],
  template: `
    <pr-auth-frame [title]="'login.title' | t">
      <form class="flex flex-col gap-3" (submit)="$event.preventDefault(); submit()">
        <div>
          <label class="label block" for="pass">{{ 'login.passphrase' | t }}</label>
          <input id="pass" class="field" type="password" autocomplete="current-password" autofocus [value]="pass()" (input)="pass.set(val($event))" />
        </div>

        <pr-server-select [(value)]="server" />

        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <button class="btn" type="submit" [disabled]="busy()">{{ (busy() ? 'login.working' : 'login.submit') | t }}</button>
      </form>
    </pr-auth-frame>
  `,
})
export class Login {
  private readonly session = inject(Session);
  private readonly srv = inject(Server);
  private readonly router = inject(Router);
  protected readonly val = val;

  readonly pass = signal('');
  readonly server = signal(this.srv.settings());
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async submit() {
    this.error.set(null);
    this.busy.set(true);
    try {
      await this.srv.save(this.server());
      await this.session.unlock(this.pass());
      this.pass.set('');
      await this.router.navigateByUrl('/');
      void this.srv.connect(); // local-first: the app is usable even if the server is down
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}
