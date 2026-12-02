import { inject } from '@angular/core';
import { Router, type CanMatchFn, type Routes } from '@angular/router';
import { Session, type SessionState } from './core/session';
import { Catalog } from './pages/catalog';
import { Dashboard } from './pages/dashboard';
import { Categories } from './pages/categories';
import { Nutrition } from './pages/nutrition';
import { Scan } from './pages/scan';
import { Settings } from './pages/settings';
import { Inventories } from './pages/inventories';
import { InventoryView } from './pages/inventory';
import { Login } from './pages/login';
import { Setup } from './pages/setup';
import { Shell } from './shell';

const home: Record<SessionState, string> = { loading: '/login', none: '/setup', locked: '/login', unlocked: '/' };

/** Each area is only reachable in its session state; otherwise redirect to where the user belongs. */
const when =
  (state: SessionState): CanMatchFn =>
  () => {
    const current = inject(Session).state();
    return current === state || inject(Router).parseUrl(home[current]);
  };

export const routes: Routes = [
  { path: 'setup', component: Setup, canMatch: [when('none')] },
  { path: 'login', component: Login, canMatch: [when('locked')] },
  {
    path: '',
    component: Shell,
    canMatch: [when('unlocked')],
    children: [
      { path: '', pathMatch: 'full', component: Dashboard },
      { path: 'inventories', component: Inventories },
      { path: 'inventories/:id', component: InventoryView },
      { path: 'categories', component: Categories },
      { path: 'catalog', component: Catalog },
      { path: 'scan', component: Scan },
      { path: 'nutrition', component: Nutrition },
      { path: 'settings', component: Settings },
    ],
  },
  { path: '**', redirectTo: '' },
];
