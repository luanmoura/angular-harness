/** Intervalo de Wilson de 95% para c acertos em n: com poucas repetições, a taxa sozinha engana. */
export function wilson(c, n) {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = c / n;
  const center = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const scale = 1 + (z * z) / n;
  return [Math.max(0, (center - margin) / scale), Math.min(1, (center + margin) / scale)];
}

/** Diferença entre duas proporções [acertos, n] (b - a) com o intervalo de 95% de Newcombe: [diferença, mínimo, máximo]. */
export function difference([ca, na], [cb, nb]) {
  const [pa, pb] = [ca / na, cb / nb];
  const [la, ua] = wilson(ca, na);
  const [lb, ub] = wilson(cb, nb);
  return [pb - pa, pb - pa - Math.hypot(pb - lb, ua - pa), pb - pa + Math.hypot(ub - pb, pa - la)];
}

/** pass^k: chance de k execuções seguidas passarem todas (estimador sem reposição). Mede confiabilidade, não sorte. */
export function passAll(c, n, k) {
  if (k > n) return null;
  let p = 1;
  for (let i = 0; i < k; i++) p *= Math.max(0, c - i) / (n - i);
  return p;
}

export const round = (value, digits = 3) => (value === null ? null : Number(value.toFixed(digits)));
