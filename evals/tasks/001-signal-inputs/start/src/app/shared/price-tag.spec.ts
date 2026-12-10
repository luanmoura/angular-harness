import { render, screen } from '@testing-library/angular';
import { userEvent } from '@testing-library/user-event';
import { PriceTag } from './price-tag';

describe('PriceTag', () => {
  it('shows the price without a discount', async () => {
    await render(PriceTag, { inputs: { cents: 1990 } });

    expect(screen.getByRole('paragraph').textContent).toBe('R$ 19,90');
  });

  it('recalculates when the discount changes', async () => {
    const view = await render(PriceTag, { inputs: { cents: 1000 } });

    view.fixture.componentRef.setInput('discountPercent', 25);
    await view.fixture.whenStable();

    expect(screen.getByRole('paragraph').textContent).toBe('R$ 7,50');
  });

  it('emits the final amount on choose', async () => {
    const picked: number[] = [];
    await render(PriceTag, {
      inputs: { cents: 1000, discountPercent: 10 },
      on: { picked: (cents) => picked.push(cents) },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Escolher' }));

    expect(picked).toEqual([900]);
  });
});
