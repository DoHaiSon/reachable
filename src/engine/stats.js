/**
 * Beta distribution helpers for the adaptive sampler (plan section 7.2).
 *
 * The regularized incomplete beta function uses the continued fraction of
 * Numerical Recipes (modified Lentz). The quantile is found by bisection on it.
 * No libraries. Values match scipy to 1e-6 (test/fixtures/beta-quantiles.json).
 */

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];

/**
 * Natural logarithm of the gamma function (Lanczos approximation).
 *
 * Parameters
 * ----------
 * x
 *     Positive number.
 *
 * Returns
 * -------
 * ln Γ(x).
 */
export function logGamma(x) {
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  }
  const z = x - 1;
  let sum = 0.99999999999980993;
  for (let i = 0; i < LANCZOS.length; i += 1) sum += LANCZOS[i] / (z + i + 1);
  const t = z + LANCZOS.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

/**
 * Continued fraction for the incomplete beta function (modified Lentz).
 *
 * Parameters
 * ----------
 * x
 *     Point in [0, 1].
 * a
 *     First shape parameter, positive.
 * b
 *     Second shape parameter, positive.
 *
 * Returns
 * -------
 * Value of the continued fraction at x.
 */
function betaContinuedFraction(x, a, b) {
  const tiny = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return h;
}

/**
 * Regularized incomplete beta function I_x(a, b), the Beta(a, b) CDF.
 *
 * Parameters
 * ----------
 * x
 *     Point in [0, 1].
 * a
 *     First shape parameter, positive.
 * b
 *     Second shape parameter, positive.
 *
 * Returns
 * -------
 * Probability that a Beta(a, b) variable is at most x.
 */
export function betaCdf(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const logFront = logGamma(a + b) - logGamma(a) - logGamma(b)
    + a * Math.log(x) + b * Math.log(1 - x);
  const front = Math.exp(logFront);
  // The fraction converges fast on this side; use symmetry on the other.
  if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(x, a, b)) / a;
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

/**
 * Quantile of Beta(a, b) by bisection on the CDF.
 *
 * Parameters
 * ----------
 * p
 *     Probability in [0, 1].
 * a
 *     First shape parameter, positive.
 * b
 *     Second shape parameter, positive.
 *
 * Returns
 * -------
 * The x in [0, 1] with I_x(a, b) = p, to about 1e-12.
 */
export function betaQuantile(p, a, b) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (betaCdf(mid, a, b) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Equal-tailed credible interval of Beta(a, b).
 *
 * Parameters
 * ----------
 * a
 *     First shape parameter, positive.
 * b
 *     Second shape parameter, positive.
 * level
 *     Mass inside the interval, 0.9 by default.
 *
 * Returns
 * -------
 * Object with lo and hi, the (1 - level) / 2 and (1 + level) / 2 quantiles.
 */
export function betaInterval(a, b, level = 0.9) {
  const tail = (1 - level) / 2;
  return { lo: betaQuantile(tail, a, b), hi: betaQuantile(1 - tail, a, b) };
}

/**
 * Variance of Beta(a, b).
 *
 * Parameters
 * ----------
 * a
 *     First shape parameter, positive.
 * b
 *     Second shape parameter, positive.
 *
 * Returns
 * -------
 * a b / ((a + b)^2 (a + b + 1)).
 */
export function betaVariance(a, b) {
  const sum = a + b;
  return (a * b) / (sum * sum * (sum + 1));
}
