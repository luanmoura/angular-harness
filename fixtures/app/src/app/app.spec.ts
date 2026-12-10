import { provideRouter } from '@angular/router';
import { render, screen } from '@testing-library/angular';
import { App } from './app';

describe('App', () => {
  it('offers the main navigation to the invoices', async () => {
    await render(App, { providers: [provideRouter([])] });

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const link = screen.getByRole('link', { name: 'Faturas' });

    expect(nav.contains(link)).toBe(true);
    expect(link.getAttribute('href')).toBe('/invoices');
  });
});
