import { applyDiscount } from './money';

describe('applyDiscount (hidden)', () => {
  it.each([
    [101, 50, 51],
    [999, 50, 500],
    [101, 33, 68],
    [1000, 33, 670],
    [3, 50, 2],
  ])('%i cents with a %i percent discount become %i', (cents, percent, expected) => {
    expect(applyDiscount(cents, percent)).toBe(expected);
  });

  it('still rejects an invalid percentage', () => {
    expect(() => applyDiscount(1000, 101)).toThrow(RangeError);
  });
});
