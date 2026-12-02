import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { HlcClock, apply, emptyVault, rebuild, scopeOf, type Change, type Op, type VaultState } from '@preppr/core';
import { idb } from './idb';
import { Session } from './session';

/** Random per-device id for the HLC node part; carries no user data, so it may live in `meta`. */
async function deviceId(): Promise<string> {
  let id = await idb.get<string>('meta', 'device');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('');
    await idb.put('meta', 'device', id);
  }
  return id;
}

/**
 * The local vault: an encrypted changelog in IndexedDB (`log:<hlc>:<id>`) and the state derived from it.
 * Every mutation is a changelog entry, so sync later only has to exchange entries (README §2.13).
 */
@Injectable({ providedIn: 'root' })
export class VaultStore {
  private readonly session = inject(Session);
  readonly state = signal<VaultState>(emptyVault());
  readonly ready = signal(false);
  private clock: HlcClock | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    effect(() => {
      const unlocked = this.session.state() === 'unlocked';
      untracked(() => (unlocked ? void this.load() : this.reset()));
    });
  }

  /** Records ops as changelog entries, in order, and applies them. */
  commit(...ops: Op[]): Promise<void> {
    const run = this.queue.then(async () => {
      if (!this.clock) throw new Error('locked');
      let s = this.state();
      for (const op of ops) {
        const change: Change = { id: crypto.randomUUID(), hlc: this.clock.next(), v: 1, ...scopeOf(s, op), op };
        await this.session.put(`log:${change.hlc}:${change.id}`, change);
        s = apply(s, op);
      }
      this.state.set(s);
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async load() {
    const clock = new HlcClock(await deviceId());
    const changes = await this.session.list<Change>('log:');
    for (const c of changes) clock.observe(c.hlc);
    this.clock = clock;
    this.state.set(rebuild(changes));
    this.ready.set(true);
  }

  private reset() {
    this.clock = null;
    this.state.set(emptyVault());
    this.ready.set(false);
  }
}
