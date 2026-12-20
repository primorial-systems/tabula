/**
 * BENCHMARK STATISTICS — ONE implementation each.
 *
 * These were copy-pasted into four benches and two tests (`auc` ×4,
 * `pearson` ×2, `spearman` ×2, pairwise AUC in the grader check), so a
 * change to a tie rule or an empty-input convention could silently diverge
 * between the number a bench reports and the number a gate enforces.
 *
 * Conventions are deliberately explicit per function, because the callers
 * disagree on degenerate input and that disagreement is data, not noise:
 * AUC returns 0.5 (chance) on an empty side, the rank correlations return
 * 0, and `pairwiseAuc`/`spearmanOrNull` return null so a gate can tell
 * "no evidence" from "no correlation".
 */

/** Mann–Whitney AUC by pairwise comparison; ties count half. 0.5 = chance
 *  when either side is empty. */
export function auc(positive: readonly number[], negative: readonly number[]): number {
  if (positive.length === 0 || negative.length === 0) return 0.5;
  let rank = 0;
  for (const p of positive) {
    for (const n of negative) {
      if (p > n) rank += 1;
      else if (p === n) rank += 0.5;
    }
  }
  return rank / (positive.length * negative.length);
}

/** Mann–Whitney standard error under the null (Hanley–McNeil, equal cost).
 *  NaN when either side is empty. */
export function aucSe(n: number, m: number): number {
  if (n === 0 || m === 0) return Number.NaN;
  return Math.sqrt((n + m + 1) / (12 * n * m));
}

/** Pearson correlation over paired samples. NaN on a length mismatch or
 *  fewer than two pairs. */
export function pearson(xs: readonly number[], ys: readonly number[]): number {
  if (xs.length !== ys.length || xs.length < 2) return Number.NaN;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx === 0 || syy === 0) return Number.NaN;
  return sxy / Math.sqrt(sxx * syy);
}

function meanRanks(values: readonly number[]): number[] {
  const order = values.map((value, i) => ({ value, i })).sort((x, y) => x.value - y.value);
  const ranks = new Array<number>(values.length);
  let start = 0;
  while (start < order.length) {
    let end = start + 1;
    while (end < order.length && order[end].value === order[start].value) end += 1;
    const averageRank = (start + 1 + end) / 2;
    for (let i = start; i < end; i += 1) ranks[order[i].i] = averageRank;
    start = end;
  }
  return ranks;
}

function rankCorrelation(a: readonly number[], b: readonly number[]): number {
  const rankA = meanRanks(a);
  const rankB = meanRanks(b);
  const n = a.length;
  const meanA = rankA.reduce((sum, v) => sum + v, 0) / n;
  const meanB = rankB.reduce((sum, v) => sum + v, 0) / n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i += 1) {
    cov += (rankA[i] - meanA) * (rankB[i] - meanB);
    varA += (rankA[i] - meanA) ** 2;
    varB += (rankB[i] - meanB) ** 2;
  }
  if (varA === 0 || varB === 0) return 0;
  return cov / Math.sqrt(varA * varB);
}

/** Spearman rank correlation (ties → mean rank); 0 when a series is
 *  constant or the lengths differ. The gate convention. */
export function spearman(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length < 2) return 0;
  return rankCorrelation(a, b);
}

/** Spearman over the common prefix with an honest null below three pairs —
 *  a three-point trend is the shortest one worth reporting. */
export function spearmanOrNull(a: readonly number[], b: readonly number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  return rankCorrelation(a.slice(0, n), b.slice(0, n));
}

/** Pairwise AUC with an explicit no-evidence null (the grader check's
 *  convention). Ties count half. */
export function pairwiseAuc(good: readonly number[], bad: readonly number[]): number | null {
  if (good.length === 0 || bad.length === 0) return null;
  let wins = 0;
  for (const g of good) {
    for (const b of bad) {
      if (g > b) wins += 1;
      else if (g === b) wins += 0.5;
    }
  }
  return wins / (good.length * bad.length);
}
