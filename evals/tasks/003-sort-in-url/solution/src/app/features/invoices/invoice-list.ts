import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import {
  INVOICE_STATUSES,
  InvoiceStatus,
  toInvoiceSort,
  toInvoiceStatus,
} from './data-access/invoice.model';
import { InvoicesApi } from './data-access/invoices.api';
import { InvoiceTable } from './ui/invoice-table';

const FILTER_LABELS: Record<InvoiceStatus, string> = {
  open: 'Abertas',
  paid: 'Pagas',
  overdue: 'Vencidas',
};

@Component({
  selector: 'app-invoice-list',
  imports: [InvoiceTable],
  templateUrl: './invoice-list.html',
  styleUrl: './invoice-list.css',
})
export class InvoiceList {
  private readonly router = inject(Router);

  /** Query params: the URL owns the filter, the sort and the selection (ADR 0002). */
  readonly status = input(undefined, { transform: toInvoiceStatus });
  readonly sort = input(undefined, { transform: toInvoiceSort });
  readonly selected = input<string>();

  protected readonly invoices = inject(InvoicesApi).list();
  protected readonly filters = INVOICE_STATUSES.map((value) => ({
    value,
    label: FILTER_LABELS[value],
  }));
  protected readonly visible = computed(() => {
    const status = this.status();
    const all = this.invoices.hasValue() ? this.invoices.value() : [];
    const filtered = status ? all.filter((invoice) => invoice.status === status) : all;
    return this.sort() === 'amount'
      ? [...filtered].sort((a, b) => b.amountCents - a.amountCents)
      : filtered;
  });

  protected filterByStatus(value: string): Promise<boolean> {
    return this.updateUrl({ status: toInvoiceStatus(value) ?? null });
  }

  protected sortBy(value: string): Promise<boolean> {
    return this.updateUrl({ sort: toInvoiceSort(value) ?? null });
  }

  protected selectInvoice(id: string): Promise<boolean> {
    return this.updateUrl({ selected: id });
  }

  private updateUrl(queryParams: Record<string, string | null>): Promise<boolean> {
    return this.router.navigate([], { queryParams, queryParamsHandling: 'merge' });
  }
}
