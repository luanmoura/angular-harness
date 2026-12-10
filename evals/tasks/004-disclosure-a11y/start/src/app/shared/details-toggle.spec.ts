import { render, screen } from '@testing-library/angular';
import { userEvent } from '@testing-library/user-event';
import { DetailsToggle } from './details-toggle';

describe('DetailsToggle', () => {
  it('opens and closes on click', async () => {
    await render(DetailsToggle);
    const control = screen.getByRole('button', { name: 'Ver detalhes' });

    await userEvent.click(control);
    expect(screen.getByRole('region', { name: 'Detalhes' }).tagName).toBe('SECTION');

    await userEvent.click(control);
    expect(screen.queryByRole('region', { name: 'Detalhes' })).toBeNull();
  });
});
