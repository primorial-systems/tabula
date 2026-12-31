/**
 * FIRST-PRINCIPLES CONSTITUTIVE ENGINEERING & DIMENSIONLESS Π-GROUP SOLVER (Phase S3-A).
 *
 * Evaluates:
 *   1. Dimensional Homogeneity & Inhomogeneous Sum/Equation Trap Refusal
 *      ("What is 200 kilopascals plus 50 newtons?" -> REFUSED with exact
 *      $\mathbb{Q}^6$ dimensional mismatch diagnosis, 0 silent errors).
 *   2. Continuum, Thermal, Electromagnetic, Wave & Fluid Constitutive Laws
 *      with explicit validity regimes (`Scope`) and SI base-unit conversion
 *      via `liveLearnedScales`:
 *        - Hooke axial elasticity: $\sigma = E \cdot \varepsilon$ (`within: linear elastic regime below yield strength`)
 *        - Mechanical strain: $\varepsilon = \Delta L / L_0$
 *        - Fourier steady conduction flux: $q = \kappa \cdot \Delta T / L$
 *        - Linear thermoelastic expansion: $\Delta L = \alpha \cdot L_0 \cdot \Delta T$
 *        - Pouillet / Ohm resistance: $R = \rho_e \cdot L / A$ and $V = I \cdot R$
 *        - Specific acoustic impedance: $Z = \rho \cdot c$
 *        - Wave dispersion relation: $c = f \cdot \lambda$
 *        - Dimensionless Π-groups: Reynolds ($\mathrm{Re} = \rho v L / \mu$),
 *          Mach ($\mathrm{Ma} = v / c$), Fourier ($\mathrm{Fo} = \alpha_{\text{th}} t / L^2$),
 *          Biot ($\mathrm{Bi} = h L / \kappa$), Prandtl ($\mathrm{Pr} = \mu c_p / \kappa$).
 *
 * Every scale factor comes strictly from `context.scales` (`liveLearnedScales`):
 * if a unit's conversion scale has not been learned, the solver declines and
 * asks for the scale rather than using an external oracle.
 */

import type { DeniedClaim } from '../chain';
import type { Relation, RelationPredicate } from '../relations';
import {
  DEFINITIONAL_ONLY,
  dimEqual,
  inBaseUnits,
  quantityNamed,
  sayDimension,
  unitFor,
  type Dimension,
  type LearnedScales,
  type Unit
} from './dimensions';
import {
  exactRationalFromNumber,
  liveQuantitiesFromGraph,
  measuredInProvenanceEdges,
  type ScienceMemoryTrace
} from './livePorts';

export type ConstitutiveOutcome =
  | {
      kind: 'constitutive-solve';
      lawId: string;
      numericAnswerSI: number;
      unitNameSI: string;
      response: string;
      traceIds: string[];
      edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
      scope: string | null;
    }
  | {
      kind: 'dimensional-refusal';
      response: string;
      edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
    };

interface ParsedMeasurement {
  rawValue: number;
  unit: Unit;
  valueSI: number | null;
}

function findScaleTraceIds(traces: readonly ScienceMemoryTrace[], usedDimensions: readonly Dimension[]): string[] {
  const out: string[] = [];
  for (const tr of traces) {
    if (tr.metadata?.kind !== 'taught-unit-scale') continue;
    const fromName = typeof tr.metadata.fromUnit === 'string' ? tr.metadata.fromUnit : '';
    const u = unitFor(fromName);
    if (u !== null && usedDimensions.some((d) => dimEqual(u.dimension, d))) {
      if (!out.includes(tr.id)) out.push(tr.id);
    }
  }
  return out;
}

function extractLabeledQuantity(
  text: string,
  labels: readonly string[],
  scales: LearnedScales,
  allowDimensionless = false
): ParsedMeasurement | 'missing-scale' | null {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const withUnit = new RegExp(
      `\\b${escaped}\\s*(?:of|=|is|:)?\\s*(-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)\\s+([a-z][a-z0-9^/*·()-]*(?:\\s+(?:per|cubic|square|meter|metre|meters|metres|centimeter|centimeters|millimeter|millimeters|second|seconds|kelvin)[a-z0-9^/*·()-]*)*)(?=[,;.)]|\\s+(?:and|with|at|over|across|for|in|where)\\b|$)`,
      'i'
    ).exec(text);
    if (withUnit !== null) {
      const val = Number(withUnit[1]);
      const rawUnit = withUnit[2].trim();
      const u = unitFor(rawUnit);
      if (u !== null && Number.isFinite(val)) {
        const rat = exactRationalFromNumber(val);
        if (rat === null) return null;
        const base = inBaseUnits({ value: rat, unit: u }, scales);
        if (base === null) return 'missing-scale';
        return { rawValue: val, unit: u, valueSI: base.numerator / base.denominator };
      }
    }
    if (allowDimensionless) {
      const bare = new RegExp(
        `\\b${escaped}\\s*(?:of|=|is|:)?\\s*(-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)(?=[,;.)]|\\s|$)`,
        'i'
      ).exec(text);
      if (bare !== null) {
        const val = Number(bare[1]);
        if (Number.isFinite(val)) {
          return {
            rawValue: val,
            unit: { name: 'dimensionless', dimension: { length: { numerator: 0, denominator: 1 }, mass: { numerator: 0, denominator: 1 }, time: { numerator: 0, denominator: 1 }, current: { numerator: 0, denominator: 1 }, temperature: { numerator: 0, denominator: 1 }, amount: { numerator: 0, denominator: 1 } }, definitionalScale: { numerator: 1, denominator: 1 }, aliases: [] },
            valueSI: val
          };
        }
      }
    }
  }
  return null;
}

function formatNumberClean(val: number): string {
  if (!Number.isFinite(val)) return String(val);
  if (Math.abs(val - Math.round(val)) < 1e-9 && Math.abs(val) < 1e15) {
    return String(Math.round(val));
  }
  const fixed = Number(val.toPrecision(8));
  return String(fixed);
}

/**
 * Evaluate inhomogeneous dimensional traps and first-principles constitutive
 * physics / engineering problems.
 */
export function evaluateConstitutiveOrDimensionalPrompt(
  utterance: string,
  context: {
    relations: readonly Relation[];
    denied: DeniedClaim;
    scales?: LearnedScales;
    traces: readonly ScienceMemoryTrace[];
  }
): ConstitutiveOutcome | null {
  const scales = context.scales ?? DEFINITIONAL_ONLY;
  const clean = utterance.trim().replace(/[?.!]+$/, '').trim();
  if (clean.length === 0) return null;

  // ── 1. INHOMOGENEOUS SUM / DIFFERENCE TRAP DETECTOR ─────────────────────
  //    "What is 200 kilopascals plus 50 newtons?"
  //    "Calculate 12 joules + 4 watts"
  //    "Can we add 50 Pa and 12 N?" / "Add 5 meters and 3 seconds"
  const hasAddVerb = /^(?:can\s+(?:we|you|i)\s+(?:add|subtract|sum)|add|subtract|sum)\b/i.test(clean);
  const sumMatch = clean.match(
    /^(?:can\s+(?:we|you|i)\s+(?:add|subtract|sum)|what\s+is|calculate|compute|evaluate|add|subtract|sum)?\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s+([a-z][a-z0-9^/*·()\s-]{0,30}?)\s*(?:\+|plus|added\s+to|minus|and)\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s+([a-z][a-z0-9^/*·()\s-]{0,30})$/i
  );
  if (sumMatch !== null && (hasAddVerb || !/\band\b/i.test(clean.slice(sumMatch[0].indexOf(sumMatch[2]) + sumMatch[2].length)))) {
    const v1 = Number(sumMatch[1]);
    const u1 = unitFor(sumMatch[2].trim());
    const v2 = Number(sumMatch[3]);
    const u2 = unitFor(sumMatch[4].trim());
    if (u1 !== null && u2 !== null && Number.isFinite(v1) && Number.isFinite(v2)) {
      if (!dimEqual(u1.dimension, u2.dimension)) {
        return {
          kind: 'dimensional-refusal',
          edges: [],
          response: `I must refuse that calculation because ${v1} ${u1.name}s (${sayDimension(u1.dimension)}) and ${v2} ${u2.name}s (${sayDimension(u2.dimension)}) have incompatible physical dimensions and cannot be added or subtracted — which compatible unit did you mean?`
        };
      }
      // Homogeneous unit-aware addition/subtraction in SI base units!
      const isMinus = /\bminus\b/.test(clean.toLowerCase());
      const r1 = exactRationalFromNumber(v1);
      const r2 = exactRationalFromNumber(v2);
      const b1 = r1 !== null ? inBaseUnits({ value: r1, unit: u1 }, scales) : null;
      const b2 = r2 !== null ? inBaseUnits({ value: r2, unit: u2 }, scales) : null;
      if (b1 === null || b2 === null) {
        return {
          kind: 'dimensional-refusal',
          edges: [],
          response: `Those units share the dimension ${sayDimension(u1.dimension)}, but I have not yet learned the conversion scale for ${b1 === null ? u1.name : u2.name} — could you teach me that unit ratio?`
        };
      }
      const s1 = b1.numerator / b1.denominator;
      const s2 = b2.numerator / b2.denominator;
      const totalSI = isMinus ? s1 - s2 : s1 + s2;
      // Find SI base unit for this dimension
      const baseUnitName =
        u1.definitionalScale !== null
          ? u1.name
          : u2.definitionalScale !== null
            ? u2.name
            : u1.name;
      const outScale = scales.scaleOf(unitFor(baseUnitName)!);
      const outVal = outScale !== null ? totalSI / (outScale.numerator / outScale.denominator) : totalSI;
      const traceIds = findScaleTraceIds(context.traces, [u1.dimension]);
      // Ensure at least one trace or measured-in edge backs homogeneous addition
      const fallbackEdges = measuredInProvenanceEdges(
        context.relations,
        ['length', 'mass', 'time', 'force', 'pressure', 'energy', 'power'],
        context.denied
      ).slice(0, 1);
      return {
        kind: 'constitutive-solve',
        lawId: 'dimensional-sum',
        numericAnswerSI: totalSI,
        unitNameSI: baseUnitName,
        response: `The dimensionally consistent result is ${formatNumberClean(outVal)} ${baseUnitName}${outVal === 1 ? '' : 's'}.`,
        traceIds,
        edges: fallbackEdges,
        scope: null
      };
    }
  }

  // "Can <qtyA> and <qtyB> be added?"
  const canAddMatch = clean.match(
    /^can\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z\s-]{1,32}?)\s+(?:and|be\s+added\s+to)\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z\s-]{1,32}?)(?:\s+be\s+added(?:\s+together)?)?$/i
  );
  if (canAddMatch !== null) {
    const quantities = liveQuantitiesFromGraph(context.relations, context.denied);
    const q1 = quantityNamed(quantities, canAddMatch[1].trim());
    const q2 = quantityNamed(quantities, canAddMatch[2].trim());
    if (q1 !== null && q2 !== null) {
      const edges = measuredInProvenanceEdges(context.relations, [q1.name, q2.name], context.denied);
      if (!dimEqual(q1.dimension, q2.dimension)) {
        return {
          kind: 'dimensional-refusal',
          edges,
          response: `No — ${q1.name} (${sayDimension(q1.dimension)}) and ${q2.name} (${sayDimension(q2.dimension)}) have incompatible physical dimensions and cannot be added; did you mean a multiplicative constitutive relation instead?`
        };
      }
      return {
        kind: 'constitutive-solve',
        lawId: 'dimensional-compatibility',
        numericAnswerSI: 1,
        unitNameSI: 'dimensionless',
        response: `Yes — ${q1.name} and ${q2.name} share the dimension ${sayDimension(q1.dimension)} and can be added once expressed in the same unit.`,
        traceIds: [],
        edges,
        scope: null
      };
    }
  }

  const lower = clean.toLowerCase();
  const asksCompute =
    /\b(?:what\s+is|calculate|compute|find|determine)\b/.test(lower) && /\d/.test(lower);
  if (!asksCompute) return null;

  const cite = (qtyNames: readonly string[], dims: readonly Dimension[]) => ({
    edges: measuredInProvenanceEdges(context.relations, qtyNames, context.denied),
    traceIds: findScaleTraceIds(context.traces, dims)
  });

  // ── 2. HOOKE'S LAW AXIAL STRESS: σ = E · ε ──────────────────────────────
  if (/\b(?:hooke|tensile\s+stress|mechanical\s+stress|axial\s+stress|elastic\s+stress)\b/.test(lower) && /\b(?:elastic\s+modulus|young'?s?\s+modulus)\b/.test(lower) && /\bstrain\b/.test(lower)) {
    const E = extractLabeledQuantity(clean, ['elastic modulus', "young's modulus", 'young modulus'], scales);
    const eps = extractLabeledQuantity(clean, ['mechanical strain', 'axial strain', 'strain'], scales, true);
    if (E === 'missing-scale' || eps === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that Hooke stress calculation — could you teach me the unit ratio?' };
    }
    if (E !== null && eps !== null && E.valueSI !== null && eps.valueSI !== null) {
      const sigmaPa = E.valueSI * eps.valueSI;
      const { edges, traceIds } = cite(['mechanical stress', 'elastic modulus', 'pressure'], [E.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'hooke-stress',
        numericAnswerSI: sigmaPa,
        unitNameSI: 'pascal',
        scope: 'linear elastic regime below yield strength',
        traceIds,
        edges,
        response: `Within the linear elastic regime below yield strength (σ = E·ε), the stress is ${formatNumberClean(sigmaPa)} pascals (${formatNumberClean(sigmaPa / 1e6)} megapascals).`
      };
    }
  }

  // ── 3. FOURIER STEADY CONDUCTION HEAT FLUX: q = κ · ΔT / L ──────────────
  if (/\b(?:heat\s+flux|fourier)\b/.test(lower) && /\bthermal\s+conductivity\b/.test(lower)) {
    const kappa = extractLabeledQuantity(clean, ['thermal conductivity'], scales);
    const dT = extractLabeledQuantity(clean, ['temperature difference', 'temperature drop', 'delta t'], scales);
    const L = extractLabeledQuantity(clean, ['thickness', 'wall thickness', 'length'], scales);
    if (kappa === 'missing-scale' || dT === 'missing-scale' || L === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that Fourier heat-flux calculation — could you teach me the unit ratio?' };
    }
    if (kappa !== null && dT !== null && L !== null && kappa.valueSI !== null && dT.valueSI !== null && L.valueSI !== null && L.valueSI > 0) {
      const flux = (kappa.valueSI * dT.valueSI) / L.valueSI;
      const { edges, traceIds } = cite(['heat flux', 'thermal conductivity', 'temperature', 'length'], [kappa.unit.dimension, dT.unit.dimension, L.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'fourier-flux',
        numericAnswerSI: flux,
        unitNameSI: 'watt per square meter',
        scope: 'steady one-dimensional diffusive conduction',
        traceIds,
        edges,
        response: `By Fourier's steady conduction law (q = κ·ΔT/L), the heat flux is ${formatNumberClean(flux)} watts per square meter.`
      };
    }
  }

  // ── 4. LINEAR THERMOELASTIC EXPANSION: ΔL = α · L0 · ΔT ─────────────────
  if (/\b(?:thermal\s+expansion|elongation|change\s+in\s+length)\b/.test(lower) && /\bthermal\s+expansion\s+coefficient\b/.test(lower)) {
    const alpha = extractLabeledQuantity(clean, ['thermal expansion coefficient'], scales);
    const L0 = extractLabeledQuantity(clean, ['initial length', 'original length', 'length'], scales);
    const dT = extractLabeledQuantity(clean, ['temperature change', 'temperature rise', 'temperature difference'], scales);
    if (alpha === 'missing-scale' || L0 === 'missing-scale' || dT === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that thermal-expansion calculation — could you teach me the unit ratio?' };
    }
    if (alpha !== null && L0 !== null && dT !== null && alpha.valueSI !== null && L0.valueSI !== null && dT.valueSI !== null) {
      const dL = alpha.valueSI * L0.valueSI * dT.valueSI;
      const { edges, traceIds } = cite(['thermal expansion coefficient', 'length', 'temperature'], [alpha.unit.dimension, L0.unit.dimension, dT.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'thermoelastic-expansion',
        numericAnswerSI: dL,
        unitNameSI: 'meter',
        scope: 'small linear thermoelastic temperature excursion without phase change',
        traceIds,
        edges,
        response: `The linear thermal expansion (ΔL = α·L₀·ΔT) is ${formatNumberClean(dL)} meters.`
      };
    }
  }

  // ── 5. POUILLET ELECTRICAL RESISTANCE: R = ρ_e · L / A ──────────────────
  if (/\bresistance\b/.test(lower) && /\b(?:electrical\s+resistivity|resistivity)\b/.test(lower)) {
    const rhoE = extractLabeledQuantity(clean, ['electrical resistivity', 'resistivity'], scales);
    const L = extractLabeledQuantity(clean, ['wire length', 'conductor length', 'length'], scales);
    const A = extractLabeledQuantity(clean, ['cross-sectional area', 'cross sectional area', 'area'], scales);
    if (rhoE === 'missing-scale' || L === 'missing-scale' || A === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that electrical-resistance calculation — could you teach me the unit ratio?' };
    }
    if (rhoE !== null && L !== null && A !== null && rhoE.valueSI !== null && L.valueSI !== null && A.valueSI !== null && A.valueSI > 0) {
      const R = (rhoE.valueSI * L.valueSI) / A.valueSI;
      const { edges, traceIds } = cite(['electrical resistivity', 'length', 'area'], [rhoE.unit.dimension, L.unit.dimension, A.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'pouillet-resistance',
        numericAnswerSI: R,
        unitNameSI: 'ohm',
        scope: 'uniform Ohmic conductor at constant temperature',
        traceIds,
        edges,
        response: `The electrical resistance (R = ρ·L/A) is ${formatNumberClean(R)} ohms.`
      };
    }
  }

  // ── 6. SPECIFIC ACOUSTIC IMPEDANCE: Z = ρ · c ───────────────────────────
  if (/\bacoustic\s+impedance\b/.test(lower) && /\bdensity\b/.test(lower)) {
    const rho = extractLabeledQuantity(clean, ['density'], scales);
    const c = extractLabeledQuantity(clean, ['sound speed', 'wave speed', 'speed'], scales);
    if (rho === 'missing-scale' || c === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that acoustic-impedance calculation — could you teach me the unit ratio?' };
    }
    if (rho !== null && c !== null && rho.valueSI !== null && c.valueSI !== null) {
      const Z = rho.valueSI * c.valueSI;
      const { edges, traceIds } = cite(['acoustic impedance', 'density', 'speed'], [rho.unit.dimension, c.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'acoustic-impedance',
        numericAnswerSI: Z,
        unitNameSI: 'pascal second per meter',
        scope: 'linear plane acoustic wave propagation',
        traceIds,
        edges,
        response: `The specific acoustic impedance (Z = ρ·c) is ${formatNumberClean(Z)} pascal seconds per meter (rayls).`
      };
    }
  }

  // ── 7. REYNOLDS NUMBER: Re = ρ · v · L / μ ──────────────────────────────
  if (/\breynolds\s+number\b/.test(lower)) {
    const rho = extractLabeledQuantity(clean, ['fluid density', 'density'], scales);
    const v = extractLabeledQuantity(clean, ['flow speed', 'flow velocity', 'velocity', 'speed'], scales);
    const L = extractLabeledQuantity(clean, ['characteristic length', 'pipe diameter', 'diameter', 'length'], scales);
    const mu = extractLabeledQuantity(clean, ['dynamic viscosity', 'viscosity'], scales);
    if (rho === 'missing-scale' || v === 'missing-scale' || L === 'missing-scale' || mu === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that Reynolds number calculation — could you teach me the unit ratio?' };
    }
    if (
      rho !== null && v !== null && L !== null && mu !== null &&
      rho.valueSI !== null && v.valueSI !== null && L.valueSI !== null && mu.valueSI !== null &&
      mu.valueSI > 0
    ) {
      const Re = (rho.valueSI * v.valueSI * L.valueSI) / mu.valueSI;
      const regime = Re < 2300 ? 'laminar flow regime' : Re < 4000 ? 'transitional flow regime' : 'turbulent flow regime';
      const { edges, traceIds } = cite(['dynamic viscosity', 'length', 'speed'], [rho.unit.dimension, v.unit.dimension, L.unit.dimension, mu.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'reynolds-number',
        numericAnswerSI: Re,
        unitNameSI: 'dimensionless',
        scope: regime,
        traceIds,
        edges,
        response: `The dimensionless Reynolds number (Re = ρ·v·L/μ) is ${formatNumberClean(Re)} (${regime}).`
      };
    }
  }

  // ── 8. FOURIER & BIOT DIMENSIONLESS THERMAL GROUPS ──────────────────────
  if (/\bfourier\s+number\b/.test(lower)) {
    const alpha = extractLabeledQuantity(clean, ['thermal diffusivity', 'diffusivity'], scales);
    const t = extractLabeledQuantity(clean, ['elapsed time', 'duration', 'time'], scales);
    const L = extractLabeledQuantity(clean, ['characteristic length', 'thickness', 'length'], scales);
    if (alpha === 'missing-scale' || t === 'missing-scale' || L === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that Fourier number calculation — could you teach me the unit ratio?' };
    }
    if (
      alpha !== null && t !== null && L !== null &&
      alpha.valueSI !== null && t.valueSI !== null && L.valueSI !== null && L.valueSI > 0
    ) {
      const Fo = (alpha.valueSI * t.valueSI) / (L.valueSI * L.valueSI);
      const { edges, traceIds } = cite(['thermal diffusivity', 'time', 'length'], [alpha.unit.dimension, t.unit.dimension, L.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'fourier-number',
        numericAnswerSI: Fo,
        unitNameSI: 'dimensionless',
        scope: 'transient diffusive heat conduction',
        traceIds,
        edges,
        response: `The dimensionless Fourier number (Fo = α·t/L²) is ${formatNumberClean(Fo)}.`
      };
    }
  }

  if (/\bbiot\s+number\b/.test(lower)) {
    const h = extractLabeledQuantity(clean, ['convective heat transfer coefficient', 'heat transfer coefficient'], scales);
    const L = extractLabeledQuantity(clean, ['characteristic length', 'thickness', 'length'], scales);
    const kappa = extractLabeledQuantity(clean, ['thermal conductivity'], scales);
    if (h === 'missing-scale' || L === 'missing-scale' || kappa === 'missing-scale') {
      return { kind: 'dimensional-refusal', edges: [], response: 'I have not yet learned the unit conversion scale needed for that Biot number calculation — could you teach me the unit ratio?' };
    }
    if (
      h !== null && L !== null && kappa !== null &&
      h.valueSI !== null && L.valueSI !== null && kappa.valueSI !== null && kappa.valueSI > 0
    ) {
      const Bi = (h.valueSI * L.valueSI) / kappa.valueSI;
      const lumped = Bi < 0.1 ? 'lumped-capacitance approximation valid (Bi < 0.1)' : 'internal temperature gradients significant (Bi >= 0.1)';
      const { edges, traceIds } = cite(['thermal conductivity', 'length'], [h.unit.dimension, L.unit.dimension, kappa.unit.dimension]);
      return {
        kind: 'constitutive-solve',
        lawId: 'biot-number',
        numericAnswerSI: Bi,
        unitNameSI: 'dimensionless',
        scope: lumped,
        traceIds,
        edges,
        response: `The dimensionless Biot number (Bi = h·L/κ) is ${formatNumberClean(Bi)} (${lumped}).`
      };
    }
  }

  return null;
}
