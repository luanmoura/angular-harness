import { Invoice, toInvoiceStatus } from './invoice.model';

export interface InvoiceDto {
  readonly id: number;
  readonly customer_name: string;
  readonly amount_cents: number;
  readonly issued_at: string;
  readonly status: string;
}

export function toInvoice(dto: InvoiceDto): Invoice {
  const status = toInvoiceStatus(dto.status.toLowerCase());
  if (!status) {
    throw new Error(`Status de fatura desconhecido: ${dto.status}`);
  }
  return {
    id: String(dto.id),
    customer: dto.customer_name.trim(),
    amountCents: dto.amount_cents,
    issuedAt: new Date(dto.issued_at).toISOString(),
    status,
  };
}
