import { InvoiceDto, toInvoice } from './invoices.adapter';

const dto: InvoiceDto = {
  id: 7,
  customer_name: ' Padaria Sol ',
  amount_cents: 12990,
  issued_at: '2026-03-01T21:00:00-03:00',
  status: 'OPEN',
};

describe('toInvoice', () => {
  it('traduz o DTO para o domínio, com data em UTC', () => {
    expect(toInvoice(dto)).toEqual({
      id: '7',
      customer: 'Padaria Sol',
      amountCents: 12990,
      issuedAt: '2026-03-02T00:00:00.000Z',
      status: 'open',
    });
  });

  it('rejeita status que o domínio não conhece', () => {
    expect(() => toInvoice({ ...dto, status: 'LOST' })).toThrow(
      'Status de fatura desconhecido: LOST',
    );
  });
});
