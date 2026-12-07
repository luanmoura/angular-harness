import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { formatBrl, sumCents } from '../../../core/domain/money';
import { Invoice, InvoiceStatus } from '../data-access/invoice.model';

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  open: 'Aberta',
  paid: 'Paga',
  overdue: 'Vencida',
};

@Component({
  selector: 'app-invoice-table',
  imports: [DatePipe],
  templateUrl: './invoice-table.html',
  styleUrl: './invoice-table.css',
})
export class InvoiceTable {
  readonly invoices = input.required<readonly Invoice[]>();
  readonly selectedId = input<string>();
  readonly invoiceSelected = output<string>();

  protected readonly rows = computed(() =>
    this.invoices().map((invoice) => ({
      ...invoice,
      amount: formatBrl(invoice.amountCents),
      statusLabel: STATUS_LABELS[invoice.status],
    })),
  );
  protected readonly total = computed(() =>
    formatBrl(sumCents(this.invoices().map((invoice) => invoice.amountCents))),
  );
}
