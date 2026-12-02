import { Component, computed, input } from '@angular/core';

/** HUD ring gauge: value against a fixed scale, label underneath. */
@Component({
  selector: 'pr-ring-gauge',
  template: `
    <svg viewBox="0 0 120 120" class="h-36 w-36" role="img" [attr.aria-label]="label() + ': ' + display()">
      <circle cx="60" cy="60" r="50" fill="none" stroke="var(--pr-line)" stroke-width="12" />
      <circle cx="60" cy="60" r="50" fill="none" stroke="var(--pr-accent)" stroke-width="12"
              [attr.stroke-dasharray]="dash()" transform="rotate(-90 60 60)" />
      <text x="60" y="58" text-anchor="middle" fill="var(--pr-ink)" class="font-display" font-size="28" font-weight="700">{{ display() }}</text>
      <text x="60" y="78" text-anchor="middle" fill="var(--pr-dim)" class="font-mono" font-size="10">{{ unit() }}</text>
    </svg>
  `,
})
export class RingGauge {
  readonly value = input.required<number | null>(); // null = not computable
  readonly scale = input(90);
  readonly unit = input('DAYS');
  readonly label = input('');

  private static readonly C = 2 * Math.PI * 50;
  readonly display = computed(() => {
    const v = this.value();
    return v === null || !Number.isFinite(v) ? '—' : v >= 1000 ? '999+' : Math.floor(v).toString();
  });
  readonly dash = computed(() => {
    const v = this.value();
    const f = v === null || !Number.isFinite(v) ? 0 : Math.min(v / this.scale(), 1);
    return `${f * RingGauge.C} ${RingGauge.C}`;
  });
}
