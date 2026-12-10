import { render, screen } from '@testing-library/angular';
import { userEvent } from '@testing-library/user-event';
import { Invoice } from '../data-access/invoice.model';
import { InvoiceTable } from './invoice-table';

const invoices: Invoice[] = [
  {
    id: '1',
    customer: 'Padaria Sol',
    amountCents: 10000,
    issuedAt: '2026-03-02T00:00:00.000Z',
    status: 'open',
  },
  {
    id: '2',
    customer: 'Livraria Lua',
    amountCents: 2550,
    issuedAt: '2026-03-05T12:00:00.000Z',
    status: 'paid',
  },
];

describe('InvoiceTable', () => {
  it('shows each invoice with a UTC date, status, amount and the total', async () => {
    await render(InvoiceTable, { inputs: { invoices } });

    const row = screen.getByRole('row', { name: /Padaria Sol/ });
    const cells = [...row.querySelectorAll('td')].map((cell) => cell.textContent.trim());

    expect(cells.slice(0, 3)).toEqual(['02/03/2026', 'Aberta', 'R$ 100,00']);
    expect(screen.getByRole('table', { name: /Total:\s*R\$ 125,50/ }).tagName).toBe('TABLE');
  });

  it('shows the empty state', async () => {
    await render(InvoiceTable, { inputs: { invoices: [] } });

    expect(screen.getByRole('cell').textContent).toBe('Nenhuma fatura encontrada.');
  });

  it('selects an invoice using only the keyboard', async () => {
    const selected: string[] = [];
    await render(InvoiceTable, {
      inputs: { invoices, selectedId: '1' },
      on: { invoiceSelected: (id) => selected.push(id) },
    });

    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');

    expect(selected).toEqual(['2']);
    expect(
      screen.getByRole('button', { name: 'Selecionar Padaria Sol', pressed: true }).textContent,
    ).toContain('Selecionar');
  });
});
