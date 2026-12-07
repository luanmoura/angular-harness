export const INVOICE_STATUSES = ['open', 'paid', 'overdue'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export interface Invoice {
  readonly id: string;
  readonly customer: string;
  readonly amountCents: number;
  /** UTC ISO-8601. */
  readonly issuedAt: string;
  readonly status: InvoiceStatus;
}

/** Ordenação explícita; ausente significa a ordem da API. */
export type InvoiceSort = 'amount';

export function toInvoiceSort(value: string | undefined): InvoiceSort | undefined {
  return value === 'amount' ? value : undefined;
}

export function toInvoiceStatus(value: string | undefined): InvoiceStatus | undefined {
  return INVOICE_STATUSES.find((status) => status === value);
}
