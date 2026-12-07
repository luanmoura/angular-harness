import { applyDiscount, formatBrl, sumCents } from './money';

describe('sumCents', () => {
  it('soma os valores', () => {
    expect(sumCents([1050, 250, 1])).toBe(1301);
  });

  it('lista vazia soma zero', () => {
    expect(sumCents([])).toBe(0);
  });
});

describe('applyDiscount', () => {
  it.each([
    [1000, 0, 1000],
    [1000, 10, 900],
    [1000, 100, 0],
    [999, 50, 500],
    [101, 33, 68],
  ])('%i centavos com desconto de %i por cento viram %i', (cents, percent, expected) => {
    expect(applyDiscount(cents, percent)).toBe(expected);
  });

  it.each([-1, 101])('rejeita desconto de %i por cento', (percent) => {
    expect(() => applyDiscount(1000, percent)).toThrow('Desconto deve estar entre 0 e 100.');
  });
});

describe('formatBrl', () => {
  it('formata centavos em reais', () => {
    expect(formatBrl(123456)).toBe('R$ 1.234,56');
  });
});
