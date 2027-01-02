/**
 * PHASE B2 — QUANTITATIVE, DIMENSIONAL, ARITHMETIC & REGIME AUDITORS (Layers 1–4).
 *
 *   Layer 1 (`equation-dimensions`): Exact Q^6 dimensional homogeneity +
 *           transcendental argument check (`\exp`, `\ln`, `\sin`, `\cos`) via `checkUnits`.
 *   Layer 2 (`physical-envelopes`): Conservation ceilings (First-Law <= 100%,
 *           Carnot 1 - T_C/T_H, relativistic v <= c, T >= 0 K, transport >= 0,
 *           isotropic Poisson -1 <= nu <= 0.5) & Track A material-class envelopes.
 *   Layer 3 (`table-prose-arithmetic`): Abstract <-> Prose <-> Table % gain,
 *           ratio, mean, and derived-column (E/rho, V*I, F/A, Re) exact SI check.
 *   Layer 4 (`scaling-and-regime`): Popperian `conjLaw` (p_LEE <= 0.01 + MDL)
 *           scaling verification & Pi-group (`Re`, `Bi`, `Kn`, `Ma`, Hooke yield)
 *           validity-regime extrapolation audit.
 *
 * Zero side effects: reads from `PaperAuditorContext` without mutating any state.
 */

import { ALL_ENGINEERING_MATERIALS, MATERIAL_CLASS_ENVELOPES, type MaterialFamily } from '../../curriculum/materialsCatalog';
import { DIMENSIONLESS_PI_GROUPS } from '../../curriculum/scienceConstants';
import type { PaperReviewFinding, PaperVerifiedCheck } from '../../learning/paperReviewTypes';
import type { Negation, Relation } from '../relations';
import { ratToNumber, rational } from '../rules/rat';
import { checkMagnitudeOf } from './checkMagnitude';
import { add, checkUnits, dimensionOf, div, mul, num, pow, qty, sub, type DimExpr } from './checkUnits';
import { conjLaw, type LawRow } from './conjLaw';
import {
  DEFINITIONAL_ONLY,
  DIMENSIONLESS,
  dimension,
  formatDimension,
  inBaseUnits,
  isDimensionless,
  quantitiesFromGraph,
  unitFor,
  type Dimension,
  type LearnedScales,
  type NamedQuantity
} from './dimensions';
import { exactRationalFromNumber, type ScienceMemoryTrace } from './livePorts';
import { NO_BOUNDS, type BoundSource } from './magnitudes';
import {
  resolveUnitExpression,
  type EqAstNode,
  type ParsedEquation,
  type ParsedManuscript,
  type ParsedTable
} from './paperParser';

export interface PaperAuditorContext {
  relations: readonly Relation[];
  negations: readonly Negation[];
  traces: readonly ScienceMemoryTrace[];
  scales: LearnedScales;
  bounds: BoundSource;
  vocabulary: ReadonlySet<string>;
}

export function createEmptyAuditorContext(): PaperAuditorContext {
  return {
    relations: [],
    negations: [],
    traces: [],
    scales: DEFINITIONAL_ONLY,
    bounds: NO_BOUNDS,
    vocabulary: new Set()
  };
}

export interface QuantitativeAuditOutput {
  findings: PaperReviewFinding[];
  verified: PaperVerifiedCheck[];
  equationsVerified: number;
  undefinedSymbols: Array<{ symbol: string; equationId: string; line: number; section: string; rawEquation: string }>;
}

const SPEED_OF_LIGHT_MS = 299_792_458;

// ── Exact `rat.dq` Decimal-Rational Arithmetic Helpers ─────────────────────

interface BigRat {
  n: bigint;
  d: bigint;
}

function bigAbs(a: bigint): bigint {
  return a < 0n ? -a : a;
}

function bigGcd(a: bigint, b: bigint): bigint {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function makeBigRat(n: bigint, d: bigint): BigRat {
  if (d === 0n) throw new Error('Division by zero in rat.dq');
  if (n === 0n) return { n: 0n, d: 1n };
  const sign = d < 0n ? -1n : 1n;
  const g = bigGcd(n, d);
  return { n: (sign * n) / g, d: bigAbs(d) / g };
}

function parseExactDecimalRat(numOrStr: number | string): BigRat | null {
  const s = typeof numOrStr === 'number' ? String(numOrStr) : numOrStr.trim();
  const m = /^([+-]?\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (m === null) return null;
  const intPart = m[1];
  const fracPart = m[2] ?? '';
  const expPart = m[3] !== undefined ? Number(m[3]) : 0;
  if (!Number.isInteger(expPart) || Math.abs(expPart) > 30) return null;
  const sign = intPart.startsWith('-') ? -1n : 1n;
  const digits = BigInt(intPart.replace(/^[+-]/, '') + fracPart);
  const netShift = expPart - fracPart.length;
  if (netShift >= 0) {
    return makeBigRat(sign * digits * 10n ** BigInt(netShift), 1n);
  }
  return makeBigRat(sign * digits, 10n ** BigInt(-netShift));
}

function bigRatAdd(a: BigRat, b: BigRat): BigRat {
  return makeBigRat(a.n * b.d + b.n * a.d, a.d * b.d);
}

function bigRatSub(a: BigRat, b: BigRat): BigRat {
  return makeBigRat(a.n * b.d - b.n * a.d, a.d * b.d);
}

function bigRatMul(a: BigRat, b: BigRat): BigRat {
  return makeBigRat(a.n * b.n, a.d * b.d);
}

function bigRatDiv(a: BigRat, b: BigRat): BigRat | null {
  if (b.n === 0n) return null;
  return makeBigRat(a.n * b.d, a.d * b.n);
}

function bigRatToNumber(r: BigRat): number {
  const scaled = (r.n * 1_000_000_000n) / r.d;
  return Number(scaled) / 1_000_000_000;
}

function formatBigRat(r: BigRat): string {
  return r.d === 1n ? `${r.n}` : `rat.dq(${r.n}, ${r.d})`;
}

// ── Layer 1: Equation Dimensional Homogeneity & Transcendental Arguments ───

function resolveSymbolDimension(
  symName: string,
  parsed: ParsedManuscript,
  graphQuantities: readonly NamedQuantity[]
): Dimension | null {
  const direct = parsed.symbols.get(symName);
  if (direct !== undefined) {
    if (direct.dimension !== null) return direct.dimension;
    const fromGraph = graphQuantities.find((q) => q.name === direct.quantityName);
    if (fromGraph !== undefined) return fromGraph.dimension;
  }

  // Handle \Delta X or dX -> same dimension as X
  const deltaStripped = symName.replace(/^(?:Delta|delta|d)(?=[A-Z])/, '');
  if (deltaStripped !== symName && deltaStripped.length > 0) {
    const base = resolveSymbolDimension(deltaStripped, parsed, graphQuantities);
    if (base !== null) return base;
  }

  // Handle subscripted variants T_1, T_2, T_0, v_0, L_c when base symbol T, v, L is defined in the manuscript
  const baseSub = /^([A-Za-z]+)_([A-Za-z0-9+-]+)$/.exec(symName);
  if (baseSub !== null) {
    const baseDef = parsed.symbols.get(baseSub[1]);
    if (baseDef !== undefined && baseDef.source === 'manuscript' && baseDef.dimension !== null) {
      return baseDef.dimension;
    }
  }

  return null;
}

function liftAstToDimExpr(
  node: EqAstNode,
  eq: ParsedEquation,
  parsed: ParsedManuscript,
  graphQuantities: readonly NamedQuantity[],
  findings: PaperReviewFinding[],
  undefinedOut: Set<string>
): DimExpr {
  switch (node.kind) {
    case 'number':
      return num(node.text);
    case 'symbol': {
      const dim = resolveSymbolDimension(node.name, parsed, graphQuantities);
      if (dim === null) undefinedOut.add(node.name);
      return qty(node.name, dim);
    }
    case 'add':
      return add(
        liftAstToDimExpr(node.left, eq, parsed, graphQuantities, findings, undefinedOut),
        liftAstToDimExpr(node.right, eq, parsed, graphQuantities, findings, undefinedOut)
      );
    case 'sub':
      return sub(
        liftAstToDimExpr(node.left, eq, parsed, graphQuantities, findings, undefinedOut),
        liftAstToDimExpr(node.right, eq, parsed, graphQuantities, findings, undefinedOut)
      );
    case 'mul':
      return mul(
        liftAstToDimExpr(node.left, eq, parsed, graphQuantities, findings, undefinedOut),
        liftAstToDimExpr(node.right, eq, parsed, graphQuantities, findings, undefinedOut)
      );
    case 'div':
      return div(
        liftAstToDimExpr(node.left, eq, parsed, graphQuantities, findings, undefinedOut),
        liftAstToDimExpr(node.right, eq, parsed, graphQuantities, findings, undefinedOut)
      );
    case 'pow': {
      const baseExpr = liftAstToDimExpr(node.base, eq, parsed, graphQuantities, findings, undefinedOut);
      if (node.nonNumericExp !== undefined) {
        const expDimExpr = liftAstToDimExpr(node.nonNumericExp, eq, parsed, graphQuantities, findings, undefinedOut);
        const expDim = dimensionOf(expDimExpr);
        if (!expDim.ok && expDim.fault === 'mismatch') {
          findings.push({
            id: `L1-exp-mismatch-${eq.id}-${findings.length + 1}`,
            layer: 'equation-dimensions',
            severity: 'critical',
            code: 'EQ_EXPONENT_SUM_MISMATCH',
            title: `Inhomogeneous sum inside exponent in ${eq.id}`,
            detail: `Exponent expression in "${eq.raw}" combines incompatible physical dimensions (${expDim.reason}).`,
            suggestion: 'Ensure every additive term inside an exponent shares identical physical dimensions and reduces to a dimensionless ratio.',
            section: eq.section,
            line: eq.line,
            snippet: eq.raw,
            ruleIds: ['check.units.exponent_homogeneity', 'measured-in.si_base']
          });
        } else if (expDim.ok && !isDimensionless(expDim.dimension)) {
          findings.push({
            id: `L1-exp-dim-${eq.id}-${findings.length + 1}`,
            layer: 'equation-dimensions',
            severity: 'critical',
            code: 'EQ_DIMENSIONAL_EXPONENT',
            title: `Non-dimensionless exponent in ${eq.id}`,
            detail: `Exponent carries physical dimension ${formatDimension(expDim.dimension)} instead of being dimensionless (1).`,
            suggestion: 'Normalize the exponent by a characteristic reference scale (e.g. t / tau or E_a / (k_B T)).',
            section: eq.section,
            line: eq.line,
            snippet: eq.raw,
            expected: '1 (dimensionless)',
            actual: formatDimension(expDim.dimension),
            ruleIds: ['check.units.dimensionless_exponent', 'measured-in.si_base']
          });
        }
        return num('1');
      }
      return pow(baseExpr, node.exponent);
    }
    case 'func': {
      const argExpr = liftAstToDimExpr(node.arg, eq, parsed, graphQuantities, findings, undefinedOut);
      const argDim = dimensionOf(argExpr);
      if (!argDim.ok && argDim.fault === 'mismatch') {
        findings.push({
          id: `L1-fn-sum-${eq.id}-${findings.length + 1}`,
          layer: 'equation-dimensions',
          severity: 'critical',
          code: 'EQ_TRANSCENDENTAL_INNER_MISMATCH',
          title: `Inhomogeneous sum inside \\${node.fn}(...) in ${eq.id}`,
          detail: `Argument of \\${node.fn}(...) in "${eq.raw}" adds incompatible dimensions (${argDim.reason}).`,
          suggestion: `Make all additive terms inside \\${node.fn}(...) share the same dimension and normalize to a pure number.`,
          section: eq.section,
          line: eq.line,
          snippet: eq.raw,
          ruleIds: ['check.units.transcendental_inner_homogeneity', 'measured-in.si_base']
        });
      } else if (argDim.ok && !isDimensionless(argDim.dimension)) {
        findings.push({
          id: `L1-fn-dim-${eq.id}-${findings.length + 1}`,
          layer: 'equation-dimensions',
          severity: 'critical',
          code: 'EQ_TRANSCENDENTAL_DIM',
          title: `Dimensional argument inside transcendental function \\${node.fn}(...)`,
          detail: `In ${eq.id} ("${eq.raw}"), the argument to \\${node.fn}(...) has dimension ${formatDimension(argDim.dimension)}, violating Taylor-series dimensional homogeneity (1 + x + x^2/2! + ... requires [x] = 1).`,
          suggestion: `Divide or multiply the argument of \\${node.fn}(...) by the appropriate characteristic scale so it is dimensionless.`,
          section: eq.section,
          line: eq.line,
          snippet: eq.raw,
          expected: '1 (dimensionless)',
          actual: formatDimension(argDim.dimension),
          ruleIds: ['check.units.transcendental_dimensionless', 'measured-in.si_base']
        });
      }
      return num(`\\${node.fn}(...)`);
    }
    case 'derivative': {
      const innerExpr = liftAstToDimExpr(node.expr, eq, parsed, graphQuantities, findings, undefinedOut);
      let wrtDim: Dimension | null;
      if (node.wrt === 'spatial-nabla') {
        wrtDim = dimension({ length: 1 });
      } else {
        wrtDim = resolveSymbolDimension(node.wrt, parsed, graphQuantities);
        if (wrtDim === null) undefinedOut.add(node.wrt);
      }
      const denomExpr = wrtDim !== null ? pow(qty(node.wrt, wrtDim), rational(node.order, 1)) : qty(node.wrt, null);
      return div(innerExpr, denomExpr);
    }
  }
}

function auditEquationsLayer1(
  parsed: ParsedManuscript,
  context: PaperAuditorContext,
  findings: PaperReviewFinding[],
  verified: PaperVerifiedCheck[]
): { equationsVerified: number; undefinedSymbols: QuantitativeAuditOutput['undefinedSymbols'] } {
  const measuredEdges = context.relations
    .filter((r) => r.predicate === 'measured-in')
    .map((r) => ({ subject: r.subject, object: r.object }));
  const graphQuantities = quantitiesFromGraph(measuredEdges);

  let equationsVerified = 0;
  const undefinedSymbols: QuantitativeAuditOutput['undefinedSymbols'] = [];

  for (const eq of parsed.equations) {
    if (eq.ast === null) continue;
    const beforeCount = findings.length;
    const undefSet = new Set<string>();
    const leftExpr = liftAstToDimExpr(eq.ast.lhs, eq, parsed, graphQuantities, findings, undefSet);
    const rightExpr = liftAstToDimExpr(eq.ast.rhs, eq, parsed, graphQuantities, findings, undefSet);

    for (const sym of undefSet) {
      undefinedSymbols.push({
        symbol: sym,
        equationId: eq.id,
        line: eq.line,
        section: eq.section,
        rawEquation: eq.raw
      });
    }

    const verdict = checkUnits({ text: eq.raw, left: leftExpr, right: rightExpr });
    if (verdict.verdict === 'refuted') {
      findings.push({
        id: `L1-dim-${eq.id}`,
        layer: 'equation-dimensions',
        severity: 'critical',
        code: 'EQ_DIM_MISMATCH',
        title: `Dimensional inhomogeneity in ${eq.id}`,
        detail: `Equation "${eq.raw}" fails dimensional analysis: ${verdict.reason}.`,
        suggestion: 'Verify missing prefactors, derivatives, or unit exponents so LHS and RHS carry identical SI base dimensions.',
        section: eq.section,
        line: eq.line,
        snippet: eq.raw,
        ruleIds: ['check.units.homogeneity', 'measured-in.si_base']
      });
    } else if (verdict.verdict === 'sound' && findings.length === beforeCount) {
      equationsVerified += 1;
      verified.push({
        layer: 'equation-dimensions',
        target: `${eq.id}: ${eq.raw}`,
        line: eq.line,
        detail: verdict.note,
        ruleIds: ['check.units.homogeneity', 'measured-in.si_base']
      });
    }
  }

  return { equationsVerified, undefinedSymbols };
}

// ── Layer 2: Conservation Ceilings & Material-Class Envelopes ──────────────

function lookupMaterialFamily(
  entityRaw: string | null,
  context: PaperAuditorContext
): { materialName: string; family: MaterialFamily; traceIds: string[] } | null {
  if (entityRaw === null || entityRaw.trim().length === 0) return null;
  const entity = entityRaw.trim().toLowerCase();

  // 1. Check catalog exact or longest suffix match ("unreinforced polyethylene" -> "polyethylene")
  const catalogHit =
    ALL_ENGINEERING_MATERIALS.find((m) => m.name === entity) ??
    [...ALL_ENGINEERING_MATERIALS]
      .filter((m) => entity.endsWith(` ${m.name}`))
      .sort((a, b) => b.name.length - a.name.length)[0];

  const traceIds: string[] = [];
  if (catalogHit !== undefined) {
    for (const tr of context.traces) {
      if (tr.metadata?.kind === 'material-property' && tr.metadata?.material === catalogHit.name) {
        traceIds.push(tr.id);
        if (traceIds.length >= 3) break;
      }
    }
    return { materialName: catalogHit.name, family: catalogHit.family, traceIds };
  }

  // 2. Check relation graph `is-a` family
  const families = new Set<string>([
    'alloy',
    'metal',
    'ceramic',
    'amorphous solid',
    'semiconductor',
    'polymer',
    'elastomer',
    'foam',
    'composite material',
    'liquid',
    'gas'
  ]);
  for (const rel of context.relations) {
    if (rel.subject === entity && rel.predicate === 'is-a' && families.has(rel.object)) {
      return { materialName: entity, family: rel.object as MaterialFamily, traceIds };
    }
  }

  // 3. Generic base-material stem family resolution ("polyethylene" -> polymer, "borosilicate" -> amorphous solid)
  if (/\b(?:polyethylene|polypropylene|polystyrene|polycarbonate|polyamide|nylon|polyimide|peek|ptfe|epoxy|acrylic|pmma|pvc|polymer)\b/.test(entity)) {
    return { materialName: entity, family: 'polymer', traceIds };
  }
  if (/\b(?:elastomer|rubber|silicone|viton|neoprene)\b/.test(entity)) {
    return { materialName: entity, family: 'elastomer', traceIds };
  }
  if (/\b(?:aerogel|foam)\b/.test(entity)) {
    return { materialName: entity, family: 'foam', traceIds };
  }
  if (/\b(?:glass|fused\s+quartz|fused\s+silica)\b/.test(entity)) {
    return { materialName: entity, family: 'amorphous solid', traceIds };
  }
  return null;
}

function findHotColdReservoirsK(parsed: ParsedManuscript): { tHotK: number; tColdK: number } | null {
  const hotKeys = ['T_H', 'T_hot', 'T_h', 'T_source', 'T_in'];
  const coldKeys = ['T_C', 'T_cold', 'T_c', 'T_sink', 'T_amb'];
  let tHot: number | null = null;
  let tCold: number | null = null;
  for (const k of hotKeys) {
    const p = parsed.parameters.get(k);
    if (p?.valueSI !== null && p?.valueSI !== undefined) {
      tHot = p.valueSI;
      break;
    }
  }
  for (const k of coldKeys) {
    const p = parsed.parameters.get(k);
    if (p?.valueSI !== null && p?.valueSI !== undefined) {
      tCold = p.valueSI;
      break;
    }
  }
  if (tHot !== null && tCold !== null && tHot > tCold && tCold > 0) {
    return { tHotK: tHot, tColdK: tCold };
  }
  return null;
}

function auditPhysicalEnvelopesLayer2(
  parsed: ParsedManuscript,
  context: PaperAuditorContext,
  findings: PaperReviewFinding[],
  verified: PaperVerifiedCheck[]
): void {
  const reservoirs = findHotColdReservoirsK(parsed);
  const seenKey = new Set<string>();

  const checkQuantityValue = (params: {
    entity: string | null;
    metric: string;
    rawValue: number;
    unitRaw: string;
    line: number;
    section: string;
    snippet: string;
  }): void => {
    const { entity, metric, rawValue, unitRaw, line, section, snippet } = params;
    const dedupe = `${entity ?? ''}|${metric}|${rawValue}|${unitRaw}|${line}`;
    if (seenKey.has(dedupe)) return;
    seenKey.add(dedupe);

    const resolved = unitRaw.length > 0 ? resolveUnitExpression(unitRaw, context.scales) : { unit: null, dimension: null, scaleToSI: null };
    const valueSI = resolved.scaleToSI !== null ? rawValue * resolved.scaleToSI : null;

    // 1. Thermal / Energy Efficiency Conservation & Carnot Bounds
    if (metric.includes('efficiency')) {
      const pct = unitRaw === '%' ? rawValue : rawValue <= 2 ? rawValue * 100 : rawValue;
      if (pct > 100.0001 || pct < 0) {
        findings.push({
          id: `L2-eff-unity-L${line}`,
          layer: 'physical-envelopes',
          severity: 'critical',
          code: 'CONSERVATION_EFFICIENCY_OVER_UNITY',
          title: `First-Law energy conservation violation (${pct}% efficiency)`,
          detail: `Claimed ${metric} of ${rawValue}${unitRaw} violates First-Law energy conservation (0% <= eta <= 100%).`,
          suggestion: 'Distinguish Coefficient of Performance (COP) from thermal/energy conversion efficiency eta = W_out / Q_in.',
          section,
          line,
          snippet,
          expected: '<= 100%',
          actual: `${pct}%`
        });
        return;
      }
      if (metric.includes('thermal') || metric.includes('carnot')) {
        if (reservoirs !== null) {
          const carnotPct = (1 - reservoirs.tColdK / reservoirs.tHotK) * 100;
          if (pct > carnotPct + 0.05) {
            findings.push({
              id: `L2-carnot-L${line}`,
              layer: 'physical-envelopes',
              severity: 'critical',
              code: 'CARNOT_BOUND_VIOLATION',
              title: `Second-Law Carnot efficiency violation (${pct}% > ${carnotPct.toFixed(1)}%)`,
              detail: `Claimed ${metric} of ${pct}% between T_H = ${reservoirs.tHotK} K and T_C = ${reservoirs.tColdK} K exceeds the reversible Carnot limit 1 - T_C / T_H = ${carnotPct.toFixed(2)}%.`,
              suggestion: `Verify reservoir temperatures or recalculate thermal work/heat ratio; maximum thermodynamically permissible efficiency is ${carnotPct.toFixed(2)}%.`,
              section,
              line,
              snippet,
              expected: `<= ${carnotPct.toFixed(2)}%`,
              actual: `${pct}%`
            });
            return;
          }
        }
      }
    }

    // 2. Relativistic Causality Speed Ceiling (v <= c)
    if (/\b(?:velocity|speed)\b/.test(metric) && valueSI !== null && Math.abs(valueSI) > SPEED_OF_LIGHT_MS * 1.00001) {
      findings.push({
        id: `L2-relativity-L${line}`,
        layer: 'physical-envelopes',
        severity: 'critical',
        code: 'RELATIVISTIC_SPEED_VIOLATION',
        title: `Superluminal speed claim (${valueSI.toExponential(3)} m/s > c)`,
        detail: `Reported ${metric} of ${rawValue} ${unitRaw} (${valueSI.toExponential(3)} m/s) exceeds the vacuum speed of light c = 2.998e8 m/s.`,
        suggestion: 'Check unit prefix conversion (e.g. nm/s or mm/s mistyped as m/s or km/s), or clarify if quoting phase velocity in a dispersive plasma.',
        section,
        line,
        snippet,
        expected: `<= ${SPEED_OF_LIGHT_MS} m/s`,
        actual: `${valueSI.toExponential(3)} m/s`
      });
      return;
    }

    // 3. Absolute Kelvin Floor (T >= 0 K)
    if (metric === 'temperature' && (unitRaw === 'K' || unitRaw.toLowerCase() === 'kelvin') && rawValue < 0) {
      findings.push({
        id: `L2-kelvin-L${line}`,
        layer: 'physical-envelopes',
        severity: 'critical',
        code: 'NEGATIVE_KELVIN_VIOLATION',
        title: `Negative absolute temperature (${rawValue} K < 0 K)`,
        detail: `Reported absolute temperature ${rawValue} K lies below absolute zero (0 K).`,
        suggestion: 'Check whether the measurement was recorded in degrees Celsius (°C) or represents a temperature difference Delta T.',
        section,
        line,
        snippet,
        expected: '>= 0 K',
        actual: `${rawValue} K`
      });
      return;
    }

    // 4. Non-Negative Transport, Mass & Stiffness Quantities
    if (
      /^(?:density|thermal conductivity|dynamic viscosity|kinematic viscosity|specific heat capacity|fracture toughness|electrical resistivity|elastic modulus|yield strength|tensile strength)$/.test(
        metric
      ) &&
      rawValue < 0
    ) {
      findings.push({
        id: `L2-neg-prop-L${line}`,
        layer: 'physical-envelopes',
        severity: 'critical',
        code: 'NEGATIVE_PHYSICAL_PROPERTY',
        title: `Unphysical negative ${metric} (${rawValue} ${unitRaw})`,
        detail: `Passive equilibrium ${metric} cannot be negative (${rawValue} ${unitRaw}); negative transport coefficients violate positive entropy production.`,
        suggestion: 'Inspect sign conventions or baseline subtraction in raw instrument data.',
        section,
        line,
        snippet,
        expected: '>= 0',
        actual: `${rawValue} ${unitRaw}`
      });
      return;
    }

    // 5. Isotropic 3D Linear-Elastic Poisson Ratio Stability (-1 <= nu <= 0.5)
    if (metric.includes('poisson ratio') && (rawValue < -1.0001 || rawValue > 0.5001)) {
      findings.push({
        id: `L2-poisson-L${line}`,
        layer: 'physical-envelopes',
        severity: 'critical',
        code: 'ISOTROPIC_POISSON_BOUND',
        title: `Isotropic Poisson ratio outside thermodynamic stability [-1, 0.5]`,
        detail: `Reported Poisson ratio nu = ${rawValue} violates positive-definite strain-energy stability for an isotropic 3D elastic solid (-1 <= nu <= 0.5; positive bulk and shear moduli).`,
        suggestion: 'Verify transverse/axial strain gauge calibration or explicitly state anisotropic orthotropic crystal orientation if nu_ij > 0.5.',
        section,
        line,
        snippet,
        expected: '-1.0 <= nu <= 0.5',
        actual: String(rawValue)
      });
      return;
    }

    // 6. Track A Material-Class & Specific-Material Envelope Check
    const matInfo = lookupMaterialFamily(entity, context);
    if (matInfo !== null && valueSI !== null) {
      for (const env of MATERIAL_CLASS_ENVELOPES) {
        if (env.family !== matInfo.family || env.property !== metric) continue;
        const envUnit = unitFor(env.unit);
        if (envUnit === null) continue;
        const envScale = inBaseUnits({ value: rational(1), unit: envUnit }, context.scales);
        if (envScale === null) continue;
        const s = ratToNumber(envScale);
        const minSI = env.min * s;
        const maxSI = env.max * s;
        if (valueSI > maxSI * 1.05 || valueSI < minSI * 0.95) {
          const factorOut = valueSI > maxSI ? valueSI / maxSI : minSI / Math.max(1e-30, valueSI);
          findings.push({
            id: `L2-mat-env-${matInfo.materialName}-${metric.replace(/\s+/g, '-')}-L${line}`,
            layer: 'physical-envelopes',
            severity: factorOut >= 2.0 ? 'critical' : 'warning',
            code: 'MATERIAL_ENVELOPE_OUTLIER',
            title: `Implausible ${metric} for ${matInfo.materialName} (${matInfo.family})`,
            detail: `Reported ${metric} of ${rawValue} ${unitRaw} for "${matInfo.materialName}" (a ${matInfo.family}) lies ${factorOut.toFixed(1)}x outside the physical ${matInfo.family} envelope [${env.min}, ${env.max}] ${env.unit}.`,
            suggestion: `Check for a unit-prefix slip (e.g. MPa vs GPa, mW vs W) or specimen misclassification.`,
            section,
            line,
            snippet,
            expected: `${env.min} to ${env.max} ${env.unit}`,
            actual: `${rawValue} ${unitRaw}`,
            provenanceEdges: [{ subject: matInfo.materialName, predicate: 'is-a', object: matInfo.family }],
            provenanceTraceIds: matInfo.traceIds
          });
          return;
        }
        verified.push({
          layer: 'physical-envelopes',
          target: `${matInfo.materialName} ${metric} (${rawValue} ${unitRaw})`,
          line,
          detail: `Within ${matInfo.family} envelope [${env.min}, ${env.max}] ${env.unit}`
        });
      }

      // Also check Tabula's ingested `checkMagnitudeOf` specific material bounds
      const ratVal = exactRationalFromNumber(rawValue);
      if (ratVal !== null && resolved.unit !== null) {
        const mag = checkMagnitudeOf(`${matInfo.materialName} ${metric}`, ratVal, resolved.unit.name, context.bounds, context.scales);
        if (mag.verdict === 'refuted' && mag.likelySlip !== null) {
          findings.push({
            id: `L2-mag-${matInfo.materialName}-${line}`,
            layer: 'physical-envelopes',
            severity: 'critical',
            code: 'MATERIAL_UNIT_SLIP',
            title: `Order-of-magnitude unit slip on ${matInfo.materialName} ${metric}`,
            detail: `${mag.reason} (${mag.likelySlip}).`,
            suggestion: 'Verify the SI prefix on the reported measurement.',
            section,
            line,
            snippet,
            provenanceTraceIds: matInfo.traceIds
          });
        }
      }
    }
  };

  for (const c of parsed.claims) {
    if (c.isRelativePct) continue;
    checkQuantityValue({
      entity: c.entity,
      metric: c.metric,
      rawValue: c.value,
      unitRaw: c.unitRaw,
      line: c.line,
      section: c.section,
      snippet: c.sentence
    });
  }

  for (const p of parsed.parameterList) {
    if (p.quantityName !== null) {
      checkQuantityValue({
        entity: null,
        metric: p.quantityName.toLowerCase(),
        rawValue: p.rawValue,
        unitRaw: p.unitRaw ?? '',
        line: p.line,
        section: p.section,
        snippet: `${p.quantityName} ${p.symbol} = ${p.rawValue} ${p.unitRaw ?? ''}`.trim()
      });
    }
  }

  for (const table of parsed.tables) {
    for (const row of table.rows) {
      const rowEntity = row.label.trim().toLowerCase();
      if (/^(?:mean|average|total|std|sd)\b/.test(rowEntity)) continue;
      for (let col = 1; col < table.headers.length && col < row.cells.length; col += 1) {
        const hdr = table.headers[col];
        const cell = row.cells[col];
        if (cell.value === null) continue;
        checkQuantityValue({
          entity: rowEntity,
          metric: hdr.name,
          rawValue: cell.value,
          unitRaw: hdr.unitRaw ?? '',
          line: row.line,
          section: table.section,
          snippet: `${table.id} row "${row.label}": ${hdr.raw} = ${cell.raw}`
        });
      }
    }
  }
}

// ── Layer 3: Abstract <-> Prose <-> Table Arithmetic Cross-Checker ─────────

function cellValueSI(table: ParsedTable, rowIdx: number, colIdx: number, scales: LearnedScales): number | null {
  const val = table.rows[rowIdx]?.cells[colIdx]?.value ?? null;
  if (val === null) return null;
  const hdr = table.headers[colIdx];
  if (hdr.unitRaw === null) return val;
  const res = resolveUnitExpression(hdr.unitRaw, scales);
  return res.scaleToSI !== null ? val * res.scaleToSI : null;
}

function findColumnIndex(table: ParsedTable, pattern: RegExp): number {
  return table.headers.findIndex((h) => pattern.test(h.name));
}

function auditTableAndProseArithmeticLayer3(
  parsed: ParsedManuscript,
  context: PaperAuditorContext,
  findings: PaperReviewFinding[],
  verified: PaperVerifiedCheck[]
): void {
  // Store true/corrected row values per (entity, metric) so Abstract % cross-checks catch both raw & derived mismatches
  const tableMetricIndex = new Map<string, Array<{ entity: string; rawVal: number; valSI: number | null; unitRaw: string | null; tableId: string; line: number }>>();

  for (const table of parsed.tables) {
    const rhoCol = findColumnIndex(table, /\bdensity\b/);
    const eCol = findColumnIndex(table, /\b(?:elastic modulus|young'?s modulus)\b/);
    const syCol = findColumnIndex(table, /\byield strength\b/);
    const specStiffCol = findColumnIndex(table, /\bspecific stiffness\b/);
    const specStrCol = findColumnIndex(table, /\bspecific strength\b/);
    const voltCol = findColumnIndex(table, /\bvoltage\b/);
    const currCol = findColumnIndex(table, /\bcurrent\b/);
    const powCol = findColumnIndex(table, /\bpower\b/);
    const forceCol = findColumnIndex(table, /\bforce\b/);
    const areaCol = findColumnIndex(table, /\barea\b/);
    const stressCol = findColumnIndex(table, /^(?:stress|tensile stress|mechanical stress)$/);

    const dataRowIndices: number[] = [];

    for (let r = 0; r < table.rows.length; r += 1) {
      const row = table.rows[r];
      const labelNorm = row.label.trim().toLowerCase();

      // Check summary Mean / Average row against preceding rows using exact `rat.dq` rational arithmetic
      if (/^(?:mean|average)\b/.test(labelNorm) && dataRowIndices.length >= 2) {
        for (let c = 1; c < table.headers.length && c < row.cells.length; c += 1) {
          const reportedMean = row.cells[c].value;
          if (reportedMean === null) continue;
          const vals = dataRowIndices
            .map((ri) => table.rows[ri].cells[c]?.value ?? null)
            .filter((v): v is number => v !== null);
          if (vals.length >= 2) {
            const ratVals = vals.map((v) => parseExactDecimalRat(v)).filter((x): x is BigRat => x !== null);
            const reportedRat = parseExactDecimalRat(reportedMean);
            let trueMean = vals.reduce((a, b) => a + b, 0) / vals.length;
            let rationalTrace: string[] | undefined;
            let relErr = Math.abs(reportedMean - trueMean) / Math.max(1e-12, Math.abs(trueMean));
            if (ratVals.length === vals.length && reportedRat !== null) {
              const sumRat = ratVals.reduce((acc, x) => bigRatAdd(acc, x), makeBigRat(0n, 1n));
              const meanRat = bigRatDiv(sumRat, makeBigRat(BigInt(ratVals.length), 1n))!;
              trueMean = bigRatToNumber(meanRat);
              const diffRat = bigRatSub(reportedRat, meanRat);
              const relRat = meanRat.n !== 0n ? bigRatDiv(makeBigRat(bigAbs(diffRat.n), diffRat.d), makeBigRat(bigAbs(meanRat.n), meanRat.d)) : null;
              relErr = relRat !== null ? bigRatToNumber(relRat) : relErr;
              rationalTrace = [
                `sum = ${ratVals.map(formatBigRat).join(' + ')} = ${formatBigRat(sumRat)}`,
                `mean = ${formatBigRat(sumRat)} / ${ratVals.length} = ${formatBigRat(meanRat)} (~${trueMean.toFixed(4)})`,
                `reported = ${formatBigRat(reportedRat)}, rel_err = ${(relErr * 100).toFixed(2)}%`
              ];
            }
            if (relErr > 0.02) {
              findings.push({
                id: `L3-mean-${table.id}-c${c}`,
                layer: 'table-prose-arithmetic',
                severity: 'critical',
                code: 'TABLE_MEAN_MISMATCH',
                title: `Summary mean mismatch in ${table.id} column "${table.headers[c].name}"`,
                detail: `Row "${row.label}" reports ${reportedMean}, whereas the exact rat.dq arithmetic mean of the ${vals.length} data rows is ${trueMean.toFixed(3)} (${(relErr * 100).toFixed(1)}% discrepancy).`,
                suggestion: `Update the summary cell to ${trueMean.toFixed(2)}.`,
                section: table.section,
                line: row.line,
                expected: trueMean.toFixed(3),
                actual: String(reportedMean),
                ruleIds: ['rat.dq.exact_arithmetic', 'table.summary_mean'],
                rationalTrace
              });
            } else {
              verified.push({
                layer: 'table-prose-arithmetic',
                target: `${table.id} summary "${row.label}" (${table.headers[c].name})`,
                line: row.line,
                detail: `Exact rat.dq mean verified (${reportedMean} vs ${trueMean.toFixed(3)})`,
                ruleIds: ['rat.dq.exact_arithmetic', 'table.summary_mean']
              });
            }
          }
        }
        continue;
      }

      dataRowIndices.push(r);

      const checkDerived = (
        derivedCol: number,
        expectedSI: number | null,
        formulaText: string,
        exactExpectedRat: BigRat | null = null
      ): number | null => {
        if (derivedCol === -1 || expectedSI === null) return null;
        const reportedRaw = row.cells[derivedCol]?.value ?? null;
        const reportedSI = cellValueSI(table, r, derivedCol, context.scales);
        if (reportedRaw === null || reportedSI === null) return null;
        const hdr = table.headers[derivedCol];
        const scale = reportedRaw !== 0 ? reportedSI / reportedRaw : 1;
        const expectedInColUnit = scale !== 0 ? expectedSI / scale : expectedSI;
        let relErr = Math.abs(reportedSI - expectedSI) / Math.max(1e-15, Math.abs(expectedSI));
        let rationalTrace: string[] | undefined;
        if (exactExpectedRat !== null) {
          const repRat = parseExactDecimalRat(reportedSI);
          if (repRat !== null && exactExpectedRat.n !== 0n) {
            const diffRat = bigRatSub(repRat, exactExpectedRat);
            const relRat = bigRatDiv(makeBigRat(bigAbs(diffRat.n), diffRat.d), makeBigRat(bigAbs(exactExpectedRat.n), exactExpectedRat.d));
            if (relRat !== null) relErr = bigRatToNumber(relRat);
            rationalTrace = [
              `${formulaText} (SI) = ${formatBigRat(exactExpectedRat)}`,
              `reported (SI) = ${formatBigRat(repRat)}, rel_err = ${(relErr * 100).toFixed(2)}%`
            ];
          }
        }
        if (relErr > 0.025) {
          findings.push({
            id: `L3-derived-${table.id}-r${r}-c${derivedCol}`,
            layer: 'table-prose-arithmetic',
            severity: 'critical',
            code: 'TABLE_DERIVED_ARITHMETIC_ERROR',
            title: `Derived column arithmetic error in ${table.id} ("${row.label}")`,
            detail: `Column "${hdr.raw}" reports ${reportedRaw}, but exact rat.dq ${formulaText} from the row's primary columns equals ${expectedInColUnit.toFixed(2)} ${hdr.unitRaw ?? ''} (${(relErr * 100).toFixed(1)}% error).`,
            suggestion: `Recompute ${hdr.name} = ${formulaText} in consistent SI units (${expectedInColUnit.toFixed(2)} ${hdr.unitRaw ?? ''}).`,
            section: table.section,
            line: row.line,
            snippet: `${row.label}: ${hdr.raw} = ${reportedRaw}`,
            expected: `${expectedInColUnit.toFixed(2)}${hdr.unitRaw ? ` ${hdr.unitRaw}` : ''}`,
            actual: `${reportedRaw}${hdr.unitRaw ? ` ${hdr.unitRaw}` : ''}`,
            ruleIds: ['rat.dq.exact_arithmetic', 'table.derived_column'],
            rationalTrace
          });
          return expectedSI;
        }
        verified.push({
          layer: 'table-prose-arithmetic',
          target: `${table.id} "${row.label}" ${hdr.name}`,
          line: row.line,
          detail: `Verified exact rat.dq ${formulaText} = ${reportedRaw} ${hdr.unitRaw ?? ''}`,
          ruleIds: ['rat.dq.exact_arithmetic', 'table.derived_column']
        });
        return expectedSI;
      };

      // Derived 1: Specific stiffness = E / rho
      let correctedSpecStiffSI: number | null = null;
      if (rhoCol !== -1 && eCol !== -1 && specStiffCol !== -1) {
        const rhoSI = cellValueSI(table, r, rhoCol, context.scales);
        const eSI = cellValueSI(table, r, eCol, context.scales);
        if (rhoSI !== null && eSI !== null && rhoSI > 0) {
          const eRat = parseExactDecimalRat(eSI);
          const rhoRat = parseExactDecimalRat(rhoSI);
          const expRat = eRat !== null && rhoRat !== null ? bigRatDiv(eRat, rhoRat) : null;
          correctedSpecStiffSI = checkDerived(specStiffCol, eSI / rhoSI, 'E / rho', expRat);
        }
      }

      // Derived 2: Specific strength = sigma_y / rho
      let correctedSpecStrSI: number | null = null;
      if (rhoCol !== -1 && syCol !== -1 && specStrCol !== -1) {
        const rhoSI = cellValueSI(table, r, rhoCol, context.scales);
        const sySI = cellValueSI(table, r, syCol, context.scales);
        if (rhoSI !== null && sySI !== null && rhoSI > 0) {
          const syRat = parseExactDecimalRat(sySI);
          const rhoRat = parseExactDecimalRat(rhoSI);
          const expRat = syRat !== null && rhoRat !== null ? bigRatDiv(syRat, rhoRat) : null;
          correctedSpecStrSI = checkDerived(specStrCol, sySI / rhoSI, 'sigma_y / rho', expRat);
        }
      }

      // Derived 3: Electrical Power P = V * I
      if (voltCol !== -1 && currCol !== -1 && powCol !== -1) {
        const vSI = cellValueSI(table, r, voltCol, context.scales);
        const iSI = cellValueSI(table, r, currCol, context.scales);
        if (vSI !== null && iSI !== null) {
          const vRat = parseExactDecimalRat(vSI);
          const iRat = parseExactDecimalRat(iSI);
          const expRat = vRat !== null && iRat !== null ? bigRatMul(vRat, iRat) : null;
          checkDerived(powCol, vSI * iSI, 'V * I', expRat);
        }
      }

      // Derived 4: Uniaxial Stress sigma = F / A
      if (forceCol !== -1 && areaCol !== -1 && stressCol !== -1) {
        const fSI = cellValueSI(table, r, forceCol, context.scales);
        const aSI = cellValueSI(table, r, areaCol, context.scales);
        if (fSI !== null && aSI !== null && aSI > 0) {
          const fRat = parseExactDecimalRat(fSI);
          const aRat = parseExactDecimalRat(aSI);
          const expRat = fRat !== null && aRat !== null ? bigRatDiv(fRat, aRat) : null;
          checkDerived(stressCol, fSI / aSI, 'F / A', expRat);
        }
      }

      // Index row metrics for Abstract / Prose / Conclusion cross-checks
      for (let c = 1; c < table.headers.length && c < row.cells.length; c += 1) {
        const rawVal = row.cells[c].value;
        if (rawVal === null) continue;
        const metricKey = table.headers[c].name;
        const valSI =
          c === specStiffCol && correctedSpecStiffSI !== null
            ? correctedSpecStiffSI
            : c === specStrCol && correctedSpecStrSI !== null
              ? correctedSpecStrSI
              : cellValueSI(table, r, c, context.scales);
        const list = tableMetricIndex.get(metricKey) ?? [];
        list.push({
          entity: labelNorm,
          rawVal,
          valSI,
          unitRaw: table.headers[c].unitRaw,
          tableId: table.id,
          line: row.line
        });
        tableMetricIndex.set(metricKey, list);
      }
    }
  }

  // Cross-check relative % and absolute prose claims against tableMetricIndex
  const seenPctAlert = new Set<string>();
  for (const claim of parsed.claims) {
    const entries = tableMetricIndex.get(claim.metric);
    if (entries === undefined || entries.length === 0) continue;

    if (claim.isRelativePct && claim.entity !== null && claim.baselineEntity !== null) {
      const targetRow = entries.find((e) => e.entity === claim.entity || e.entity.includes(claim.entity!) || claim.entity!.includes(e.entity));
      const baseRow = entries.find((e) => e.entity === claim.baselineEntity || e.entity.includes(claim.baselineEntity!) || claim.baselineEntity!.includes(e.entity));
      if (targetRow !== undefined && baseRow !== undefined) {
        const tVal = targetRow.valSI ?? targetRow.rawVal;
        const bVal = baseRow.valSI ?? baseRow.rawVal;
        if (bVal !== 0) {
          let truePct =
            claim.comparisonKind === 'reduction'
              ? ((bVal - tVal) / Math.abs(bVal)) * 100
              : ((tVal - bVal) / Math.abs(bVal)) * 100;
          let rationalTrace: string[] | undefined;
          const tRat = parseExactDecimalRat(tVal);
          const bRat = parseExactDecimalRat(bVal);
          if (tRat !== null && bRat !== null && bRat.n !== 0n) {
            const numRat = claim.comparisonKind === 'reduction' ? bigRatSub(bRat, tRat) : bigRatSub(tRat, bRat);
            const absBase = makeBigRat(bigAbs(bRat.n), bRat.d);
            const pctRat = bigRatMul(bigRatDiv(numRat, absBase)!, makeBigRat(100n, 1n));
            truePct = bigRatToNumber(pctRat);
            rationalTrace = [
              `target = ${formatBigRat(tRat)}, baseline = ${formatBigRat(bRat)}`,
              `exact_pct = ${formatBigRat(pctRat)} (~${truePct.toFixed(2)}%), claimed = ${claim.value}%`
            ];
          }
          const diff = Math.abs(claim.value - truePct);
          if (diff > Math.max(1.5, 0.03 * Math.abs(truePct))) {
            const alertKey = `${claim.line}|${claim.metric}|${claim.value}`;
            if (!seenPctAlert.has(alertKey)) {
              seenPctAlert.add(alertKey);
              findings.push({
                id: `L3-pct-L${claim.line}`,
                layer: 'table-prose-arithmetic',
                severity: 'critical',
                code: 'PROSE_TABLE_PCT_MISMATCH',
                title: `${claim.section} percentage claim (${claim.value}%) contradicts ${targetRow.tableId} (${truePct.toFixed(1)}%)`,
                detail: `${claim.section} claims a ${claim.value}% ${claim.comparisonKind ?? 'change'} in ${claim.metric} for "${claim.entity}" over "${claim.baselineEntity}", whereas exact rat.dq calculation from ${targetRow.tableId} gives ${truePct.toFixed(1)}%.`,
                suggestion: `Reconcile the headline percentage in ${claim.section} with ${targetRow.tableId} (${truePct.toFixed(1)}%).`,
                section: claim.section,
                line: claim.line,
                snippet: claim.sentence,
                expected: `${truePct.toFixed(1)}%`,
                actual: `${claim.value}%`,
                ruleIds: ['rat.dq.exact_arithmetic', 'prose.table_pct_cross_check'],
                rationalTrace
              });
            }
          } else {
            verified.push({
              layer: 'table-prose-arithmetic',
              target: `${claim.section} <-> ${targetRow.tableId} (${claim.metric} %)`,
              line: claim.line,
              detail: `Claimed ${claim.value}% matches exact rat.dq table-derived ${truePct.toFixed(1)}%`,
              ruleIds: ['rat.dq.exact_arithmetic', 'prose.table_pct_cross_check']
            });
          }
        }
      }
    } else if (!claim.isRelativePct && claim.entity !== null && claim.unitRaw.length > 0) {
      const rowHit = entries.find((e) => e.entity === claim.entity);
      const claimRes = resolveUnitExpression(claim.unitRaw, context.scales);
      const claimSI = claimRes.scaleToSI !== null ? claim.value * claimRes.scaleToSI : null;
      if (rowHit !== undefined && claimSI !== null && rowHit.valSI !== null && rowHit.valSI !== 0) {
        const relDiff = Math.abs(claimSI - rowHit.valSI) / Math.abs(rowHit.valSI);
        if (relDiff > 0.025) {
          findings.push({
            id: `L3-val-L${claim.line}`,
            layer: 'table-prose-arithmetic',
            severity: 'critical',
            code: 'PROSE_TABLE_VALUE_MISMATCH',
            title: `${claim.section} value for ${claim.entity} ${claim.metric} disagrees with ${rowHit.tableId}`,
            detail: `${claim.section} states ${claim.value} ${claim.unitRaw}, while ${rowHit.tableId} (line ${rowHit.line}) lists ${rowHit.rawVal} ${rowHit.unitRaw ?? ''}.`,
            suggestion: 'Ensure identical measurements are reported consistently across Abstract, prose, and data tables.',
            section: claim.section,
            line: claim.line,
            snippet: claim.sentence,
            expected: `${rowHit.rawVal} ${rowHit.unitRaw ?? ''}`.trim(),
            actual: `${claim.value} ${claim.unitRaw}`
          });
        }
      }
    }
  }
}

// ── Layer 4: Tabular Scaling-Law (`conjLaw`) & Validity-Regime Extrapolation

function auditScalingAndRegimesLayer4(
  parsed: ParsedManuscript,
  context: PaperAuditorContext,
  findings: PaperReviewFinding[],
  verified: PaperVerifiedCheck[]
): void {
  // 4A. Dimensionless Pi-Group Validity-Regime Extrapolation Audit
  const computedPi = new Map<string, { value: number; line: number; section: string; basis: string }>();

  const getParamSI = (keys: readonly string[]): { val: number; line: number; section: string } | null => {
    for (const k of keys) {
      const hit = parsed.parameters.get(k);
      if (hit !== undefined && hit.valueSI !== null) {
        return { val: hit.valueSI, line: hit.line, section: hit.section };
      }
    }
    return null;
  };

  // Explicit Pi-group assignments ($Re = ...$, $Bi = ...$, $Kn = ...$, $Ma = ...$)
  for (const g of DIMENSIONLESS_PI_GROUPS) {
    const p = parsed.parameters.get(g.symbol);
    if (p !== undefined && p.valueSI !== null) {
      computedPi.set(g.id, { value: p.valueSI, line: p.line, section: p.section, basis: `${g.symbol} = ${p.rawValue}` });
    }
  }

  // Compute Reynolds Re = rho * v * D / mu when parameters are stated
  if (!computedPi.has('reynolds')) {
    const rho = getParamSI(['rho']);
    const v = getParamSI(['v', 'u', 'U']);
    const d = getParamSI(['D', 'D_h', 'd', 'L']);
    const mu = getParamSI(['mu', 'eta_f']);
    if (rho !== null && v !== null && d !== null && mu !== null && mu.val > 0) {
      const reVal = (rho.val * Math.abs(v.val) * d.val) / mu.val;
      computedPi.set('reynolds', {
        value: reVal,
        line: v.line,
        section: v.section,
        basis: `rho*v*D/mu = ${reVal.toFixed(0)}`
      });
    }
  }

  // Compute Biot Bi = h * L / k when h, L, kappa/k are stated
  if (!computedPi.has('biot')) {
    const h = getParamSI(['h', 'h_c']);
    const l = getParamSI(['L', 'L_c']);
    const k = getParamSI(['kappa', 'k', 'k_s']);
    if (h !== null && l !== null && k !== null && k.val > 0) {
      const biVal = (h.val * l.val) / k.val;
      computedPi.set('biot', {
        value: biVal,
        line: h.line,
        section: h.section,
        basis: `h*L/kappa = ${biVal.toFixed(3)}`
      });
    }
  }

  // Compute Knudsen Kn = lambda / L when mean free path lambda and characteristic length L are stated
  if (!computedPi.has('knudsen')) {
    const lam = getParamSI(['lambda', 'lambda_mfp', 'l_mfp']);
    const l = getParamSI(['L', 'D', 'h_ch']);
    if (lam !== null && l !== null && l.val > 0) {
      const knVal = lam.val / l.val;
      computedPi.set('knudsen', {
        value: knVal,
        line: lam.line,
        section: lam.section,
        basis: `lambda/L = ${knVal.toFixed(3)}`
      });
    }
  }

  // Compute Mach Ma = v / c_s
  if (!computedPi.has('mach')) {
    const v = getParamSI(['v', 'u', 'U']);
    const cs = getParamSI(['c_s', 'a_s']);
    if (v !== null && cs !== null && cs.val > 0) {
      const maVal = Math.abs(v.val) / cs.val;
      computedPi.set('mach', {
        value: maVal,
        line: v.line,
        section: v.section,
        basis: `v/c_s = ${maVal.toFixed(2)}`
      });
    }
  }

  // Check named models in each section against computed Pi-group regimes
  for (const g of DIMENSIONLESS_PI_GROUPS) {
    const actual = computedPi.get(g.id);
    if (actual === undefined) continue;

    for (const regime of g.regimes) {
      const inThisRegime =
        (regime.min === undefined || actual.value >= regime.min) &&
        (regime.max === undefined || actual.value <= regime.max);
      if (!inThisRegime || regime.invalidModels.length === 0) continue;

      for (const sec of parsed.sections) {
        if (sec.kind === 'references') continue;
        for (const { line, text } of sec.lines) {
          const lower = text.toLowerCase();
          for (const badModel of regime.invalidModels) {
            const pattern = badModel.replace(/[- ]+/g, '[\\s-]+');
            if (new RegExp(`\\b${pattern}\\b`, 'i').test(lower)) {
              // Ensure the sentence isn't explicitly rejecting or contrasting the model ("cannot use lumped capacitance", "breaks down")
              if (/\b(?:invalid|breaks?\s+down|cannot\s+use|not\s+valid|fails?|depart|outside)\b/i.test(lower)) {
                continue;
              }
              findings.push({
                id: `L4-regime-${g.id}-${line}`,
                layer: 'scaling-and-regime',
                severity: 'critical',
                code: 'REGIME_EXTRAPOLATION_VIOLATION',
                title: `"${badModel}" applied outside its ${g.name} validity regime (${actual.basis})`,
                detail: `Manuscript invokes "${badModel}" at ${actual.basis}, which lies inside "${regime.label}" where "${badModel}" breaks down.`,
                suggestion: `Switch to a constitutive model valid for ${regime.label} (e.g. ${regime.validModels.slice(0, 2).join(' or ') || 'full transport PDE'}).`,
                section: sec.heading,
                line,
                snippet: text.trim(),
                expected: g.regimes.find((r) => r.validModels.includes(badModel))?.label ?? `valid ${g.symbol} regime`,
                actual: actual.basis
              });
              break;
            }
          }
        }
      }
    }
  }

  // 4B. Hooke Linear-Elasticity Applied Above Material Yield Strength (\sigma > \sigma_y)
  const fullLower = parsed.rawLines.join('\n').toLowerCase();
  if (/\b(?:hooke'?s?\s+law|linear\s+elastic(?:ity)?)\b/.test(fullLower)) {
    const appliedStress = getParamSI(['sigma', 'sigma_app']);
    if (appliedStress !== null) {
      for (const mat of ALL_ENGINEERING_MATERIALS) {
        if (mat.yieldStrengthMPa === undefined) continue;
        if (!fullLower.includes(mat.name)) continue;
        const yieldSI = mat.yieldStrengthMPa * 1e6;
        if (appliedStress.val > yieldSI * 1.15) {
          findings.push({
            id: `L4-yield-${mat.name.replace(/\s+/g, '-')}`,
            layer: 'scaling-and-regime',
            severity: 'critical',
            code: 'PLASTIC_YIELD_REGIME_VIOLATION',
            title: `Linear Hooke elasticity assumed above ${mat.name} yield strength`,
            detail: `Applied stress ${(appliedStress.val / 1e6).toFixed(1)} MPa exceeds ${mat.name} yield strength (${mat.yieldStrengthMPa} MPa), entering plastic yielding where Hooke's linear law is invalid.`,
            suggestion: 'Use an elasto-plastic Ramberg-Osgood or Johnson-Cook constitutive law above yield strength.',
            section: appliedStress.section,
            line: appliedStress.line,
            expected: `<= ${mat.yieldStrengthMPa} MPa`,
            actual: `${(appliedStress.val / 1e6).toFixed(1)} MPa`
          });
        }
      }
    }
  }

  // 4C. Tabular Scaling-Law Popperian LEE/MDL Audit (`conjLaw`)
  for (const table of parsed.tables) {
    if (table.rows.length < 4 || table.headers.length < 2) continue;
    // Check if the first two numeric columns represent an (x, y) series
    const numericCols: number[] = [];
    for (let c = 0; c < table.headers.length; c += 1) {
      const countNum = table.rows.filter((r) => r.cells[c]?.value !== null).length;
      if (countNum >= 4) numericCols.push(c);
    }
    if (numericCols.length < 2) continue;
    const secObj = parsed.sections.find((s) => s.heading === table.section);
    if (secObj === undefined) continue;
    let claimedScaling: {
      kind: 'linear' | 'quadratic' | 'cubic' | 'quartic';
      yHint: string;
      xHint: string;
      line: number;
      sentence: string;
    } | null = null;
    for (const l of secObj.lines) {
      const m =
        /([A-Za-z][A-Za-z\s-]{1,36}?)\s+scales?\s+(linearly|quadratically|cubically|quartically)\s+with\s+([A-Za-z][A-Za-z\s-]{1,36}?)(?=[.,;)]|\s+at\b|\s+in\b|$)/i.exec(
          l.text
        );
      if (m !== null) {
        const adv = m[2].toLowerCase();
        const kind =
          adv === 'quadratically'
            ? 'quadratic'
            : adv === 'cubically'
              ? 'cubic'
              : adv === 'quartically'
                ? 'quartic'
                : 'linear';
        claimedScaling = { kind, yHint: m[1].trim().toLowerCase(), xHint: m[3].trim().toLowerCase(), line: l.line, sentence: l.text.trim() };
        break;
      }
      if (/\b(?:linear\s+scaling|strictly\s+linear)\b/i.test(l.text)) {
        claimedScaling = { kind: 'linear', yHint: '', xHint: '', line: l.line, sentence: l.text.trim() };
        break;
      }
      if (/\b(?:quadratic\s+scaling)\b/i.test(l.text)) {
        claimedScaling = { kind: 'quadratic', yHint: '', xHint: '', line: l.line, sentence: l.text.trim() };
        break;
      }
      if (/\b(?:fourth[- ]power|quartic\s+scaling)\b/i.test(l.text)) {
        claimedScaling = { kind: 'quartic', yHint: '', xHint: '', line: l.line, sentence: l.text.trim() };
        break;
      }
    }
    if (claimedScaling === null) continue;

    // Resolve xCol and yCol from prose variable hints when stated; otherwise pick first varying xCol and last yCol
    const matchHeaderCol = (hint: string): number => {
      if (hint.length === 0) return -1;
      for (const col of numericCols) {
        const hName = table.headers[col].name;
        if (hName.length > 0 && (hint.includes(hName) || hName.includes(hint))) return col;
      }
      return -1;
    };

    const varyingCols = numericCols.filter((col) => {
      const distinct = new Set(table.rows.map((r) => r.cells[col]?.value).filter((v): v is number => v !== null));
      return distinct.size >= 3;
    });
    if (varyingCols.length === 0) continue;

    let xCol = matchHeaderCol(claimedScaling.xHint);
    let yCol = matchHeaderCol(claimedScaling.yHint);
    if (xCol === -1) xCol = varyingCols[0];
    if (yCol === -1 || yCol === xCol) {
      yCol = varyingCols.find((c) => c !== xCol) ?? numericCols.find((c) => c !== xCol) ?? -1;
    }
    if (xCol === -1 || yCol === -1 || xCol === yCol) continue;

    const lawRows: LawRow[] = [];
    for (const r of table.rows) {
      const xv = r.cells[xCol]?.value ?? null;
      const yv = r.cells[yCol]?.value ?? null;
      if (xv === null || yv === null) continue;
      const rx = exactRationalFromNumber(xv);
      const ry = exactRationalFromNumber(yv);
      if (rx !== null && ry !== null) lawRows.push({ x: rx, y: ry, label: r.label });
    }
    if (lawRows.length < 4) continue;

    const proposal = conjLaw(
      lawRows,
      { x: table.headers[xCol].name, y: table.headers[yCol].name },
      { tolerance: rational(3, 100), popperianFirewall: true, leeAlpha: 0.01 }
    );

    if (proposal.form === 'none') {
      findings.push({
        id: `L4-scaling-noise-${table.id}`,
        layer: 'scaling-and-regime',
        severity: 'critical',
        code: 'TABLE_SCALING_LAW_FALSIFIED',
        title: `Claimed ${claimedScaling.kind} scaling in ${table.id} rejected by Popperian LEE/MDL test`,
        detail: `Prose claims ${claimedScaling.kind} scaling across ${table.id}, but no power or linear law survives Popperian Look-Elsewhere (p_LEE <= 0.01) + MDL screening (${proposal.reason}).`,
        suggestion: 'Inspect high-regime rows for saturation/regime breakdown or report scatter honestly without asserting a deterministic scaling law.',
        section: table.section,
        line: claimedScaling.line,
        snippet: claimedScaling.sentence
      });
    } else {
      const matchesClaim =
        (claimedScaling.kind === 'linear' && (proposal.form === 'linear' || (proposal.form === 'power' && proposal.p === 1 && proposal.q === 1))) ||
        (claimedScaling.kind === 'quadratic' && proposal.form === 'power' && proposal.p === 2 && proposal.q === 1) ||
        (claimedScaling.kind === 'cubic' && proposal.form === 'power' && proposal.p === 3 && proposal.q === 1) ||
        (claimedScaling.kind === 'quartic' && proposal.form === 'power' && proposal.p === 4 && proposal.q === 1);
      if (!matchesClaim) {
        findings.push({
          id: `L4-scaling-exp-${table.id}`,
          layer: 'scaling-and-regime',
          severity: 'critical',
          code: 'TABLE_SCALING_EXPONENT_MISMATCH',
          title: `Claimed ${claimedScaling.kind} scaling contradicts ${table.id} empirical exponent (${proposal.text})`,
          detail: `Prose claims ${claimedScaling.kind} scaling, whereas ${table.id} follows "${proposal.text}".`,
          suggestion: `Update the prose scaling exponent to match ${proposal.text}.`,
          section: table.section,
          line: claimedScaling.line,
          snippet: claimedScaling.sentence,
          expected: proposal.text,
          actual: `${claimedScaling.kind} scaling`
        });
      } else {
        verified.push({
          layer: 'scaling-and-regime',
          target: `${table.id} ${claimedScaling.kind} scaling`,
          line: claimedScaling.line,
          detail: `Confirmed ${proposal.text} under Popperian p_LEE <= 0.01`
        });
      }
    }
  }
}

export function runQuantitativePaperAuditors(
  parsed: ParsedManuscript,
  context: PaperAuditorContext
): QuantitativeAuditOutput {
  const findings: PaperReviewFinding[] = [];
  const verified: PaperVerifiedCheck[] = [];

  const { equationsVerified, undefinedSymbols } = auditEquationsLayer1(parsed, context, findings, verified);
  auditPhysicalEnvelopesLayer2(parsed, context, findings, verified);
  auditTableAndProseArithmeticLayer3(parsed, context, findings, verified);
  auditScalingAndRegimesLayer4(parsed, context, findings, verified);

  return {
    findings,
    verified,
    equationsVerified,
    undefinedSymbols
  };
}
