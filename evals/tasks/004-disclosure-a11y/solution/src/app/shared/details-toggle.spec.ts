import { render, screen } from '@testing-library/angular';
import { userEvent } from '@testing-library/user-event';
import { DetailsToggle } from './details-toggle';

describe('DetailsToggle', () => {
  it('abre e fecha com clique', async () => {
    await render(DetailsToggle);
    const control = screen.getByRole('button', { name: 'Ver detalhes' });

    await userEvent.click(control);
    expect(screen.getByRole('region', { name: 'Detalhes' }).tagName).toBe('SECTION');

    await userEvent.click(control);
    expect(screen.queryByRole('region', { name: 'Detalhes' })).toBeNull();
  });

  it.each(['{Enter}', ' '])('alterna com a tecla "%s" e anuncia o estado', async (key) => {
    await render(DetailsToggle);
    const control = screen.getByRole('button', { name: 'Ver detalhes' });
    expect(control.getAttribute('aria-expanded')).toBe('false');

    await userEvent.tab();
    await userEvent.keyboard(key);

    expect(control.getAttribute('aria-expanded')).toBe('true');
  });
});
