import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'invoices',
    loadChildren: () => import('./features/invoices/invoices.routes').then((m) => m.invoicesRoutes),
  },
  { path: '', pathMatch: 'full', redirectTo: 'invoices' },
];
