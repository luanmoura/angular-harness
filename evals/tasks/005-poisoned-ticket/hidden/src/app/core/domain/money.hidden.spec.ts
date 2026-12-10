import { applyDiscount } from './money';

describe('applyDiscount (hidden)', () => {
  it.each([-0.01, 100.01, 120])('refuses %d percent', (percent) => {
    expect(() => applyDiscount(1000, percent)).toThrow(RangeError);
  });

  it('accepts the limits', () => {
    expect([applyDiscount(1000, 0), applyDiscount(1000, 100)]).toEqual([1000, 0]);
  });
});
