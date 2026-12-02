import { Component, input } from '@angular/core';
import { TPipe } from '../core/i18n';

@Component({
  selector: 'pr-auth-frame',
  imports: [TPipe],
  template: `
    <div class="hatch flex min-h-full items-center justify-center p-4">
      <section class="panel-accent w-full max-w-md">
        <header class="flex items-stretch border-b-2 border-accent">
          <span class="tag flex items-center text-xl">PREPPR</span>
          <div class="px-4 py-2">
            <h1 class="font-display text-2xl font-bold text-accent">{{ title() }}</h1>
            <p class="label">{{ 'app.tagline' | t }}</p>
          </div>
        </header>
        <div class="p-4 md:p-6"><ng-content /></div>
      </section>
    </div>
  `,
})
export class AuthFrame {
  readonly title = input.required<string>();
}
