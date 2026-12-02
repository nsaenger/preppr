import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Session } from './session';

/** Per-device privacy choices. Encrypted, but deliberately not part of the shared vault. */
export interface DevicePrefs {
  openFoodFacts: boolean; // opt-in: name and barcode searches go straight to openfoodfacts.org
}

const DEFAULTS: DevicePrefs = { openFoodFacts: false };

@Injectable({ providedIn: 'root' })
export class Prefs {
  private readonly session = inject(Session);
  readonly value = signal<DevicePrefs>(DEFAULTS);

  constructor() {
    effect(() => {
      const unlocked = this.session.state() === 'unlocked';
      untracked(async () => this.value.set(unlocked ? { ...DEFAULTS, ...(await this.session.get<DevicePrefs>('prefs')) } : DEFAULTS));
    });
  }

  async set(patch: Partial<DevicePrefs>) {
    const next = { ...this.value(), ...patch };
    await this.session.put('prefs', next);
    this.value.set(next);
  }
}
