import { inject, provideAppInitializer, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { App } from './app/app';
import { routes } from './app/app.routes';
import { Server } from './app/core/server';
import { Session } from './app/core/session';
import { environment } from './environments/environment';

bootstrapApplication(App, {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes, withComponentInputBinding()),
    // Session state must be known before the first route guard runs.
    provideAppInitializer(async () => {
      const session = inject(Session);
      const server = inject(Server);
      await Promise.all([session.init(), server.init()]);
      // Dev convenience: unlock with the dev passphrase. A wrong one just falls back to the login screen.
      if (environment.devPassphrase && session.state() === 'locked') {
        await session.unlock(environment.devPassphrase).catch(() => undefined);
        if (session.state() === 'unlocked') void server.connect();
      }
    }),
  ],
}).catch((err) => console.error(err));
