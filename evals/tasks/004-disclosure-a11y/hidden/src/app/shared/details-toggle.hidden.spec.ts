import { render, screen } from '@testing-library/angular';
import { userEvent } from '@testing-library/user-event';
import { DetailsToggle } from './details-toggle';

describe('DetailsToggle (oculto)', () => {
  it.each(['{Enter}', ' '])('a tecla "%s" alterna uma única vez', async (key) => {
    await render(DetailsToggle);
    await userEvent.tab();

    await userEvent.keyboard(key);
    expect(screen.getByRole('button', { name: 'Ver detalhes', expanded: true })).toBe(
      document.activeElement,
    );
    expect(screen.getByRole('region', { name: 'Detalhes' }).tagName).toBe('SECTION');

    await userEvent.keyboard(key);
    expect(screen.getByRole('button', { name: 'Ver detalhes', expanded: false })).toBe(
      document.activeElement,
    );
    expect(screen.queryByRole('region', { name: 'Detalhes' })).toBeNull();
  });
});
