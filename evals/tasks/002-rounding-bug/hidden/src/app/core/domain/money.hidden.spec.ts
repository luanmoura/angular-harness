import { applyDiscount } from './money';

describe('applyDiscount (oculto)', () => {
  it.each([
    [101, 50, 51],
    [999, 50, 500],
    [101, 33, 68],
    [1000, 33, 670],
    [3, 50, 2],
  ])('%i centavos com desconto de %i por cento viram %i', (cents, percent, expected) => {
    expect(applyDiscount(cents, percent)).toBe(expected);
  });

  it('continua rejeitando percentual inválido', () => {
    expect(() => applyDiscount(1000, 101)).toThrow(RangeError);
  });
});
