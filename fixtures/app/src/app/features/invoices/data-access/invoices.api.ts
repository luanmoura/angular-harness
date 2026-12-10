import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';
import { Invoice } from './invoice.model';
import { InvoiceDto, toInvoice } from './invoices.adapter';

@Service()
export class InvoicesApi {
  /** Call in an injection context (field initializer). */
  list() {
    return httpResource<Invoice[]>(() => 'api/invoices.json', {
      defaultValue: [],
      parse: (body) => (body as InvoiceDto[]).map(toInvoice),
    });
  }
}
