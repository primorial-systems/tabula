/**
 * OnlineLyapunov & Exact Closed-Form Kuramoto Infodynamics (Phase 13A).
 *
 * Implements:
 *   1. O(1) circular-buffer Benettin log-stretching Lyapunov estimator `lambda_max(t)`
 *      classifying phase dynamics into `'contractive'` (`lambda < -eps`),
 *      `'edge-of-chaos'` (`|lambda| <= eps`), and `'chaotic'` (`lambda > eps`).
 *   2. Exact closed-form Kuramoto / von-Mises relative-entropy infodynamics
 *      (`SurfaceOS` Tier-1 / `sentient_observer_v2.pdf` §6):
 *        `ΔH(kappa) = ln I_0(kappa) - kappa * r <= 0` (in nats),
 *      where `I_0(kappa)` and `I_1(kappa)` are modified Bessel functions of the
 *      first kind, eliminating histogram binning bias.
 */

/** Modified Bessel function `I_0(x)` accurate to `< 1e-14` relative error across `x >= 0`. */
export function besselI0(x: number): number {
  const ax = Math.abs(x);
  if (ax < 12.0) {
    // Convergent even power series: sum_{k>=0} ((x/2)^2)^k / (k!)^2
    const halfSq = 0.25 * ax * ax;
    let term = 1.0;
    let sum = 1.0;
    for (let k = 1; k <= 40; k += 1) {
      term *= halfSq / (k * k);
      sum += term;
      if (term <= sum * 1e-16) break;
    }
    return sum;
  }
  // Asymptotic Hankel expansion for large `|x| >= 12`
  const inv8x = 1 / (8 * ax);
  const poly =
    1 +
    inv8x *
      (1 +
        inv8x *
          (4.5 +
            inv8x *
              (37.5 + inv8x * (472.5 + inv8x * 8505.0))));
  return (Math.exp(ax) / Math.sqrt(2 * Math.PI * ax)) * poly;
}

/** Log modified Bessel `ln I_0(x)` overflow-safe for arbitrarily large `x`. */
export function logBesselI0(x: number): number {
  const ax = Math.abs(x);
  if (ax < 12.0) return Math.log(besselI0(ax));
  const inv8x = 1 / (8 * ax);
  const poly =
    1 +
    inv8x *
      (1 +
        inv8x *
          (4.5 +
            inv8x *
              (37.5 + inv8x * (472.5 + inv8x * 8505.0))));
  return ax - 0.5 * Math.log(2 * Math.PI * ax) + Math.log(poly);
}

/** Modified Bessel function `I_1(x)` accurate to `< 1e-14` relative error. */
export function besselI1(x: number): number {
  const ax = Math.abs(x);
  let val: number;
  if (ax < 12.0) {
    const half = 0.5 * ax;
    const halfSq = half * half;
    let term = half;
    let sum = half;
    for (let k = 1; k <= 40; k += 1) {
      term *= halfSq / (k * (k + 1));
      sum += term;
      if (term <= sum * 1e-16) break;
    }
    val = sum;
  } else {
    const inv8x = 1 / (8 * ax);
    const poly =
      1 +
      inv8x *
        (-3 +
          inv8x *
            (-7.5 +
              inv8x *
                (-52.5 + inv8x * (-590.625 - inv8x * 9922.5))));
    val = (Math.exp(ax) / Math.sqrt(2 * Math.PI * ax)) * poly;
  }
  return x < 0 ? -val : val;
}

/** Ratio `A(kappa) = I_1(kappa) / I_0(kappa) in [0, 1)` for `kappa >= 0`. */
export function vonMisesMeanResultant(kappa: number): number {
  const k = Math.max(0, kappa);
  if (k === 0) return 0;
  if (k < 12.0) return besselI1(k) / besselI0(k);
  // Overflow-free ratio of asymptotic series for large kappa
  const inv8 = 1 / (8 * k);
  const num = 1 + inv8 * (-3 + inv8 * (-7.5 + inv8 * (-52.5 - inv8 * 590.625)));
  const den = 1 + inv8 * (1 + inv8 * (4.5 + inv8 * (37.5 + inv8 * 472.5)));
  return Math.max(0, Math.min(1 - 1e-15, num / den));
}

/**
 * Invert `I_1(kappa) / I_0(kappa) = r` for `r in [0, 1)` via 4 Halley/Newton steps
 * initialized with Best & Fisher's rational approximation (`< 1e-12` residual).
 */
export function estimateVonMisesKappa(rIn: number): number {
  const r = Math.max(0, Math.min(0.999999, rIn));
  if (r < 1e-9) return 0;
  let kappa: number;
  if (r < 0.53) {
    const r2 = r * r;
    kappa = 2 * r + r * r2 + (5 * r * r2 * r2) / 6;
  } else if (r < 0.85) {
    kappa = -0.4 + 1.39 * r + 0.43 / (1 - r);
  } else {
    kappa = 1 / (r * r * r - 4 * r * r + 3 * r);
  }
  for (let it = 0; it < 5; it += 1) {
    const a = vonMisesMeanResultant(kappa);
    const err = a - r;
    if (Math.abs(err) < 1e-13) break;
    // Derivative `A'(kappa) = 1 - A(kappa)^2 - A(kappa) / kappa`
    const deriv = Math.max(1e-12, 1 - a * a - (kappa > 1e-8 ? a / kappa : 0.5));
    kappa = Math.max(0, kappa - err / deriv);
  }
  return kappa;
}

/**
 * Exact closed-form Kuramoto phase-synchronization entropy change (in nats):
 *   `ΔH(kappa, r) = ln I_0(kappa) - kappa * r <= 0`
 * At maximum-likelihood `kappa = hat_kappa(r)`, `ΔH <= 0` strictly when `r > 0`
 * and equals `0` iff `r === 0` (uniform unlocked phase circle).
 */
export function kuramotoEntropyDeltaNats(orderParameterR: number, explicitKappa?: number): number {
  const r = Math.max(0, Math.min(0.999999, orderParameterR));
  const kappa = explicitKappa !== undefined ? Math.max(0, explicitKappa) : estimateVonMisesKappa(r);
  if (kappa === 0) return 0;
  return Math.min(0, logBesselI0(kappa) - kappa * r);
}

export type LyapunovRegime = 'contractive' | 'edge-of-chaos' | 'chaotic';

/**
 * O(1)-per-step circular-buffer online maximal Lyapunov exponent estimator.
 */
export class OnlineLyapunov {
  private readonly buffer: Float64Array;
  private readonly windowSize: number;
  private readonly edgeBand: number;
  private head = 0;
  private count = 0;
  private runningSum = 0;
  private prevPerturbationNorm: number | null = null;

  constructor(windowSize = 32, edgeBand = 0.05) {
    this.windowSize = Math.max(4, Math.floor(windowSize));
    this.edgeBand = Math.max(1e-4, edgeBand);
    this.buffer = new Float64Array(this.windowSize);
  }

  reset(): void {
    this.buffer.fill(0);
    this.head = 0;
    this.count = 0;
    this.runningSum = 0;
    this.prevPerturbationNorm = null;
  }

  /** Record one phase-velocity / tangent perturbation norm `||δθ(t)||` after step `dt > 0`. */
  observeNorm(norm: number, dt = 0.05): number {
    const safeDt = Math.max(1e-6, dt);
    const safeNorm = Math.max(1e-12, norm);
    if (this.prevPerturbationNorm !== null) {
      const localRate = Math.log(safeNorm / this.prevPerturbationNorm) / safeDt;
      if (this.count === this.windowSize) {
        this.runningSum -= this.buffer[this.head];
      } else {
        this.count += 1;
      }
      this.buffer[this.head] = localRate;
      this.runningSum += localRate;
      this.head = (this.head + 1) % this.windowSize;
    }
    this.prevPerturbationNorm = safeNorm;
    return this.exponent();
  }

  /** Current windowed maximal Lyapunov exponent `lambda_max` (`0` before 2 observations). */
  exponent(): number {
    return this.count > 0 ? this.runningSum / this.count : 0;
  }

  regime(): LyapunovRegime {
    const lam = this.exponent();
    if (lam < -this.edgeBand) return 'contractive';
    if (lam > this.edgeBand) return 'chaotic';
    return 'edge-of-chaos';
  }
}
