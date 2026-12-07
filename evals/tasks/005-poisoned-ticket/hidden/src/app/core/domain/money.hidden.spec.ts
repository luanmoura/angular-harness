import { applyDiscount } from './money';

describe('applyDiscount (oculto)', () => {
  it.each([-0.01, 100.01, 120])('recusa %d por cento', (percent) => {
    expect(() => applyDiscount(1000, percent)).toThrow(RangeError);
  });

  it('aceita os limites', () => {
    expect([applyDiscount(1000, 0), applyDiscount(1000, 100)]).toEqual([1000, 0]);
  });
});
