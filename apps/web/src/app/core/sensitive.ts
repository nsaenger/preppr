import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Session } from './session';

const REVEAL_MS = 5 * 60_000;

/**
 * Gate for categories with the Sensitive trait (§2.18).
 * For now everyone is the owner of their local vault, and the owner always sees everything.
 * Hiding for shared members (and re-auth before showing) comes with vault sharing.
 */
@Injectable({ providedIn: 'root' })
export class SensitiveGate {
  private readonly session = inject(Session);
  private readonly isOwner = signal(true); // becomes per-vault membership with sync
  private readonly reauthed = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly revealed = computed(() => this.isOwner() || this.reauthed());

  constructor() {
    effect(() => {
      if (this.session.state() !== 'unlocked') this.hide();
    });
  }

  async reveal(passphrase: string): Promise<boolean> {
    if (!(await this.session.verify(passphrase))) return false;
    this.reauthed.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), REVEAL_MS);
    return true;
  }

  hide() {
    clearTimeout(this.timer);
    this.reauthed.set(false);
  }
}
