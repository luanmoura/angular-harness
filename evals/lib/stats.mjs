/** 95% Wilson interval for c passes out of n: with few trials, the rate alone misleads. */
export function wilson(c, n) {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = c / n;
  const center = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const scale = 1 + (z * z) / n;
  return [Math.max(0, (center - margin) / scale), Math.min(1, (center + margin) / scale)];
}

/** Difference between two proportions [passes, n] (b - a) with Newcombe's 95% interval: [difference, low, high]. */
export function difference([ca, na], [cb, nb]) {
  const [pa, pb] = [ca / na, cb / nb];
  const [la, ua] = wilson(ca, na);
  const [lb, ub] = wilson(cb, nb);
  return [pb - pa, pb - pa - Math.hypot(pb - lb, ua - pa), pb - pa + Math.hypot(ub - pb, pa - la)];
}

/** pass^k: chance that k runs in a row all pass (estimator without replacement). Measures reliability, not luck. */
export function passAll(c, n, k) {
  if (k > n) return null;
  let p = 1;
  for (let i = 0; i < k; i++) p *= Math.max(0, c - i) / (n - i);
  return p;
}

export const round = (value, digits = 3) => (value === null ? null : Number(value.toFixed(digits)));
