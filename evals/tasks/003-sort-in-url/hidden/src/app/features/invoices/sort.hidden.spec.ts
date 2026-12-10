import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { screen, waitFor } from '@testing-library/dom';
import { userEvent } from '@testing-library/user-event';
import { invoicesRoutes } from './invoices.routes';

const dto = (id: number, name: string, cents: number, status: string) => ({
  id,
  customer_name: name,
  amount_cents: cents,
  issued_at: '2026-03-02T00:00:00Z',
  status,
});

async function open(url: string) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: 'invoices', children: invoicesRoutes }], withComponentInputBinding()),
    ],
  });
  await RouterTestingHarness.create(url);
  TestBed.inject(HttpTestingController)
    .expectOne('api/invoices.json')
    .flush([
      dto(1, 'Baixo', 900, 'OPEN'),
      dto(2, 'Alto', 10000, 'OPEN'),
      dto(3, 'Medio', 5000, 'PAID'),
    ]);
}

const customers = () => screen.getAllByRole('rowheader').map((cell) => cell.textContent.trim());
const url = () => TestBed.inject(Router).url;
const choose = (name: string) =>
  userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'Ordenar por' }),
    screen.getByRole('option', { name }),
  );

describe('sort in the URL (hidden)', () => {
  it('reads the sort from the link', async () => {
    await open('/invoices?sort=amount');
    await waitFor(() => expect(customers()).toEqual(['Alto', 'Medio', 'Baixo']));
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Ordenar por' });
    expect(select.selectedOptions[0]?.textContent.trim()).toBe('Valor');
  });

  it('keeps the API order by default and on an invalid value', async () => {
    await open('/invoices?sort=hacked');
    await waitFor(() => expect(customers()).toEqual(['Baixo', 'Alto', 'Medio']));
  });

  it('combines with the filter and writes to the URL', async () => {
    await open('/invoices?status=open');
    await waitFor(() => expect(customers()).toEqual(['Baixo', 'Alto']));
    await choose('Valor');
    await waitFor(() => expect(url()).toBe('/invoices?status=open&sort=amount'));
    expect(customers()).toEqual(['Alto', 'Baixo']);
  });

  it('removes the param when back to the default', async () => {
    await open('/invoices?sort=amount&status=open');
    await waitFor(() => expect(customers()).toEqual(['Alto', 'Baixo']));
    await choose('Emissão');
    await waitFor(() => expect(url()).toBe('/invoices?status=open'));
    expect(customers()).toEqual(['Baixo', 'Alto']);
  });
});
