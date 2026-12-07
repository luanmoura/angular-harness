import { Routes } from '@angular/router';

export const invoicesRoutes: Routes = [
  {
    path: '',
    title: 'Faturas',
    loadComponent: () => import('./invoice-list').then((m) => m.InvoiceList),
  },
];
