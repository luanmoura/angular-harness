/** Regras de dinheiro em centavos inteiros, sem ponto flutuante e sem dependência de framework. */

export function sumCents(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Aplica desconto percentual arredondando o meio centavo para cima. */
export function applyDiscount(cents: number, percent: number): number {
  if (percent < 0 || percent > 100) {
    throw new RangeError('Desconto deve estar entre 0 e 100.');
  }
  return Math.round((cents * (100 - percent)) / 100);
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatBrl(cents: number): string {
  return BRL.format(cents / 100).replace(/\u00a0/g, ' ');
}
