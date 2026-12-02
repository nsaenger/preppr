import { Component, model } from '@angular/core';
import type { ServerMode, ServerSettings } from '../core/server';
import { TPipe } from '../core/i18n';
import { checked, val } from './dom';

/** Local / Prepper Server / Self-Hosted dropdown with the cloud-sync opt-in (§2.7). */
@Component({
  selector: 'pr-server-select',
  imports: [TPipe],
  template: `
    <label class="label block" for="server-mode">{{ 'server.label' | t }}</label>
    <select id="server-mode" class="field" [value]="value().mode" (change)="setMode($any(val($event)))">
      <option value="local">{{ 'server.local' | t }}</option>
      <option value="prepper">{{ 'server.prepper' | t }}</option>
      <option value="selfhosted">{{ 'server.selfhosted' | t }}</option>
    </select>

    @if (value().mode === 'selfhosted') {
      <label class="label mt-3 block" for="server-url">{{ 'server.url' | t }}</label>
      <input id="server-url" class="field" type="url" inputmode="url" autocomplete="url" placeholder="https://preppr.example.org"
             [value]="value().url ?? ''" (input)="patch({ url: val($event) })" />
    }

    @if (value().mode === 'local') {
      <p class="hint">{{ 'server.localHint' | t }}</p>
    } @else {
      <p class="hint">{{ 'server.remoteHint' | t }}</p>
      <label class="mt-2 flex items-start gap-2 text-sm normal-case tracking-normal">
        <input type="checkbox" class="mt-1 accent-[var(--pr-accent)]" [checked]="value().consented" (change)="patch({ consented: checked($event) })" />
        <span>{{ 'server.consent' | t }}</span>
      </label>
    }
  `,
})
export class ServerSelect {
  readonly value = model.required<ServerSettings>();
  protected readonly val = val;
  protected readonly checked = checked;

  setMode(mode: ServerMode) {
    // Switching modes asks for consent again, so the opt-in always matches the visible choice.
    this.patch({ mode, consented: mode === this.value().mode && this.value().consented });
  }

  patch(p: Partial<ServerSettings>) {
    this.value.update((v) => ({ ...v, ...p }));
  }
}
