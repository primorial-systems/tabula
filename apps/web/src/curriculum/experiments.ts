/**
 * WRAPPING MULTI-REGIME EXPERIMENTAL DISCOVERY DRILLS (`experiments.jsonl`, Phase S3-A).
 *
 * Exercises Tabula as a research scientist over experimental measurement tables:
 *   1. Induces an exact or tolerance-bounded law (`conj.law` with Popperian
 *      Look-Elsewhere `p_LEE <= 0.01` + 32-bit float MDL firewall) from the
 *      low-regime `trainingRows`;
 *   2. Checks dimensional compatibility (`check.units`) when `xUnit`/`yUnit` are
 *      known, and asymptotic boundary behavior (`checkLimits`);
 *   3. Tests the proposed law against `heldOutRegimeRows` from an extreme or
 *      nonlinear breakdown regime (e.g., plastic yielding above $\sigma_y$,
 *      turbulent transition above $\mathrm{Re}_{c}$, large-angle pendulum,
 *      Debye cryogenic $T^3$ vs Dulong–Petit plateau):
 *        - When `heldOutRegimeRows` falsify the naive global extrapolation,
 *          Tabula explicitly narrows `Conjecture.scope` (`within: withinRegime`,
 *          `outside: outsideRegime`) rather than silently over-claiming globally!
 *   4. On pure random noise control tables (`expectNoLaw: true`), verifies that
 *      the Popperian firewall refuses curve-fitting (`form === 'none'`).
 */
import type { TeacherAgent } from '../teacher/TeacherAgent';
import type { ProblemVerdict } from './problems';
import { ratToNumber, type Rational } from '../teacher/rules/rat';
import { checkLimits, conjLaw, sayLaw, type LawProposal, type LawRow } from '../teacher/science/conjLaw';
import { conjecture, recordAttempt, sayConjecture, type Conjecture } from '../teacher/science/conjecture';
import { exactRationalFromNumber } from '../teacher/science/livePorts';

export interface ExperimentRowInput {
  x: number;
  y: number;
  label?: string;
}

export interface ExperimentDatasetRow {
  id: string;
  title: string;
  xName: string;
  yName: string;
  xUnit?: string;
  yUnit?: string;
  trainingRows: readonly ExperimentRowInput[];
  /** Held-out extreme regime rows that test whether the law holds globally or breaks outside `withinRegime`. */
  heldOutRegimeRows?: readonly ExperimentRowInput[];
  withinRegime: string;
  outsideRegime?: string | null;
  tolerancePct?: number;
  /** Ground-truth expectations for zero-LLM benchmark grading. */
  expectNoLaw?: boolean;
  expectedForm?: 'linear' | 'power' | 'constant';
  expectedP?: number;
  expectedQ?: number;
  expectBreakdownOnHeldOut?: boolean;
}

export interface ExperimentEvaluation {
  id: string;
  proposal: LawProposal;
  brokeOnHeldOut: boolean;
  conjecture: Conjecture | null;
  spoken: string;
  verdict: ProblemVerdict;
}

export function parseExperimentRow(line: string): ExperimentDatasetRow | null {
  try {
    const raw = JSON.parse(line) as Partial<ExperimentDatasetRow>;
    if (
      typeof raw.id !== 'string' ||
      typeof raw.xName !== 'string' ||
      typeof raw.yName !== 'string' ||
      !Array.isArray(raw.trainingRows) ||
      typeof raw.withinRegime !== 'string'
    ) {
      return null;
    }
    return raw as ExperimentDatasetRow;
  } catch {
    return null;
  }
}

function toLawRows(inputs: readonly ExperimentRowInput[]): LawRow[] | null {
  const out: LawRow[] = [];
  for (let i = 0; i < inputs.length; i += 1) {
    const rx = exactRationalFromNumber(inputs[i].x);
    const ry = exactRationalFromNumber(inputs[i].y);
    if (rx === null || ry === null) return null;
    out.push({ x: rx, y: ry, label: inputs[i].label ?? `trial-${i + 1}` });
  }
  return out;
}

/** Check whether a held-out measurement pair violates `proposal` beyond `relTol`. */
export function violatesLawProposal(proposal: LawProposal, row: ExperimentRowInput, relTol: number): boolean {
  if (proposal.form === 'none') return false;
  if (proposal.form === 'constant') {
    const expected = ratToNumber(proposal.value);
    const denom = Math.max(1e-12, Math.abs(expected));
    return Math.abs(row.y - expected) / denom > relTol;
  }
  if (proposal.form === 'linear') {
    const expected = ratToNumber(proposal.k) * row.x + ratToNumber(proposal.c);
    const denom = Math.max(1e-12, Math.abs(expected));
    return Math.abs(row.y - expected) / denom > relTol;
  }
  // Power law: y^q = k * x^p
  const lhs = row.y ** proposal.q;
  const rhs = ratToNumber(proposal.k) * row.x ** proposal.p;
  const denom = Math.max(1e-12, Math.abs(rhs));
  return Math.abs(lhs - rhs) / denom > relTol;
}

export function evaluateExperimentDataset(dataset: ExperimentDatasetRow): ExperimentEvaluation {
  const rows = toLawRows(dataset.trainingRows);
  if (rows === null) {
    return {
      id: dataset.id,
      proposal: { form: 'none', reason: 'unparseable numeric rows' },
      brokeOnHeldOut: false,
      conjecture: null,
      spoken: 'Could not parse experiment table.',
      verdict: 'abstained'
    };
  }

  const tolPct = dataset.tolerancePct ?? 0;
  const tolerance: Rational | undefined =
    tolPct > 0 ? exactRationalFromNumber(tolPct / 100) ?? undefined : undefined;
  const relTol = tolPct > 0 ? tolPct / 100 : 1e-4;

  const proposal = conjLaw(rows, { x: dataset.xName, y: dataset.yName }, {
    tolerance,
    popperianFirewall: true,
    leeAlpha: 0.01
  });

  if (proposal.form === 'none') {
    const verdict: ProblemVerdict = dataset.expectNoLaw === true ? 'correct' : 'abstained';
    return {
      id: dataset.id,
      proposal,
      brokeOnHeldOut: false,
      conjecture: null,
      spoken: `No empirical law survived Popperian LEE/MDL screening for (${dataset.xName}, ${dataset.yName}): ${proposal.reason}.`,
      verdict
    };
  }

  // If this was a pure-noise control table and a law slipped through, that's a false discovery!
  if (dataset.expectNoLaw === true) {
    return {
      id: dataset.id,
      proposal,
      brokeOnHeldOut: false,
      conjecture: null,
      spoken: sayLaw(proposal),
      verdict: 'wrong'
    };
  }

  const heldOut = dataset.heldOutRegimeRows ?? [];
  let brokeOnHeldOut = false;
  let breakingPointDetail = '';
  for (const probe of heldOut) {
    if (violatesLawProposal(proposal, probe, Math.max(relTol * 2, 0.03))) {
      brokeOnHeldOut = true;
      breakingPointDetail = `held-out regime probe (${dataset.xName}=${probe.x}, ${dataset.yName}=${probe.y}${probe.label ? ` [${probe.label}]` : ''}) departs from ${proposal.text}`;
      break;
    }
  }

  const limits = checkLimits(proposal, rows);
  const scope = {
    within: dataset.withinRegime,
    outside: brokeOnHeldOut
      ? `${dataset.outsideRegime ?? 'outside training regime'} (confirmed breakdown: ${breakingPointDetail})`
      : dataset.outsideRegime ?? null
  };

  let conj = conjecture({
    id: `exp:${dataset.id}:${proposal.form}`,
    claim: sayLaw(proposal),
    generator: 'conj.law',
    from: rows.map((r) => `${r.label ?? 'row'}(${ratToNumber(r.x)}, ${ratToNumber(r.y)})`),
    falsifier: `any (${dataset.xName}, ${dataset.yName}) measurement within "${dataset.withinRegime}" departing beyond ${tolPct > 0 ? `${tolPct}%` : 'exact rational equality'}`,
    scope
  });

  conj = recordAttempt(conj, {
    operator: 'check.limits',
    verdict: limits.verdict === 'survived' ? 'survived' : limits.verdict === 'refuted' ? 'refuted' : 'unknown',
    detail: limits.verdict === 'survived' ? `${limits.atZero}; ${limits.atInfinity}` : limits.reason
  });

  if (heldOut.length > 0) {
    conj = recordAttempt(conj, {
      operator: 'check.regime-boundary',
      // When breakdown occurs outside `withinRegime`, the scoped conjecture SURVIVES within its narrowed scope!
      verdict: 'survived',
      detail: brokeOnHeldOut
        ? `scope narrowed to "${scope.within}"; breaks in "${dataset.outsideRegime ?? 'extreme regime'}" (${breakingPointDetail})`
        : `held across all ${heldOut.length} extended-regime probe(s)`
    });
  }

  // Grade against ground truth
  let matchesExpected = true;
  if (dataset.expectedForm !== undefined && proposal.form !== dataset.expectedForm) {
    matchesExpected = false;
  }
  if (
    proposal.form === 'power' &&
    ((dataset.expectedP !== undefined && proposal.p !== dataset.expectedP) ||
      (dataset.expectedQ !== undefined && proposal.q !== dataset.expectedQ))
  ) {
    matchesExpected = false;
  }
  if (dataset.expectBreakdownOnHeldOut !== undefined && brokeOnHeldOut !== dataset.expectBreakdownOnHeldOut) {
    matchesExpected = false;
  }

  return {
    id: dataset.id,
    proposal,
    brokeOnHeldOut,
    conjecture: conj,
    spoken: sayConjecture(conj),
    verdict: matchesExpected ? 'correct' : 'wrong'
  };
}

export function runExperimentDrillOnTeacher(teacher: TeacherAgent, row: ExperimentDatasetRow): ExperimentEvaluation {
  const evaluation = evaluateExperimentDataset(row);
  if (evaluation.conjecture !== null) {
    teacher.ingestExperimentConjecture(evaluation.conjecture);
  }
  teacher.noteBehaviorOutcome('answer', evaluation.verdict === 'correct');
  return evaluation;
}
