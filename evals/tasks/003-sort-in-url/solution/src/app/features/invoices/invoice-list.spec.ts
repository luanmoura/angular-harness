import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { screen, waitFor } from '@testing-library/dom';
import { userEvent } from '@testing-library/user-event';
import { InvoiceDto } from './data-access/invoices.adapter';
import { invoicesRoutes } from './invoices.routes';

const dtos: InvoiceDto[] = [
  {
    id: 1,
    customer_name: 'Padaria Sol',
    amount_cents: 10000,
    issued_at: '2026-03-02T00:00:00Z',
    status: 'OPEN',
  },
  {
    id: 2,
    customer_name: 'Livraria Lua',
    amount_cents: 2550,
    issued_at: '2026-03-05T12:00:00Z',
    status: 'PAID',
  },
];

async function open(url: string) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: 'invoices', children: invoicesRoutes }], withComponentInputBinding()),
    ],
  });
  await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  return {
    respond: (body = dtos) => http.expectOne('api/invoices.json').flush(body),
    fail: () =>
      http.expectOne('api/invoices.json').flush(null, { status: 500, statusText: 'Erro' }),
  };
}

const customers = () => screen.getAllByRole('rowheader').map((header) => header.textContent.trim());

describe('InvoiceList', () => {
  it('anuncia o carregamento e depois lista todas as faturas', async () => {
    const api = await open('/invoices');
    expect(screen.getByRole('status').textContent).toBe('Carregando faturas…');

    api.respond();

    await waitFor(() => expect(customers()).toEqual(['Padaria Sol', 'Livraria Lua']));
  });

  it('lê o filtro da URL', async () => {
    const api = await open('/invoices?status=paid');
    api.respond();

    await waitFor(() => expect(customers()).toEqual(['Livraria Lua']));
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Status' }).value).toBe('paid');
  });

  it('ignora filtro inválido na URL', async () => {
    const api = await open('/invoices?status=hacked');
    api.respond();

    await waitFor(() => expect(customers()).toHaveLength(2));
  });

  it('grava o filtro na URL preservando os outros parâmetros', async () => {
    const api = await open('/invoices?selected=1');
    api.respond();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Status' }),
      screen.getByRole('option', { name: 'Abertas' }),
    );

    await waitFor(() =>
      expect(TestBed.inject(Router).url).toBe('/invoices?selected=1&status=open'),
    );
    expect(customers()).toEqual(['Padaria Sol']);
  });

  it('ordena por valor a partir da URL e grava a escolha nela', async () => {
    const api = await open('/invoices?sort=amount');
    api.respond([...dtos].reverse());
    await waitFor(() => expect(customers()).toEqual(['Padaria Sol', 'Livraria Lua']));

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Ordenar por' }),
      screen.getByRole('option', { name: 'Emissão' }),
    );

    await waitFor(() => expect(TestBed.inject(Router).url).toBe('/invoices'));
    expect(customers()).toEqual(['Livraria Lua', 'Padaria Sol']);
  });

  it('mostra o erro e permite tentar de novo', async () => {
    const api = await open('/invoices');
    api.fail();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'Não foi possível carregar as faturas.',
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => api.respond());

    await waitFor(() => expect(customers()).toHaveLength(2));
  });
});
