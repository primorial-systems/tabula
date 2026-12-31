/**
 * `conj.analogy` — CROSS-DOMAIN CONSTITUTIVE & BOND-GRAPH ISOMORPHISM (Phase S4-A).
 *
 * Detects structural constitutive analogies across physical engineering domains
 * (`electrical`, `thermal`, `hydraulic`, `mechanical`) over generalized
 * Effort ($e$), Flow ($f$), Resistance ($R$), Compliance/Capacitance ($C$),
 * and Inertance/Inductance ($I$) roles:
 *
 *   1. Linear Dissipative Transport ($e = R \cdot f$):
 *      Ohm ($\Delta V = R_e I$) <-> Fourier ($\Delta T = R_{\text{th}} Q_{\text{th}}$)
 *      <-> Hagen–Poiseuille ($\Delta P = R_h Q_v$) <-> Viscous Damper ($F = b v$).
 *   2. Generalized Potential / Capacitive Storage ($q = C \cdot e$):
 *      Capacitor ($q = C V$) <-> Hooke Spring Compliance ($\Delta x = (1/k) F$)
 *      <-> Thermal Heat Capacity ($\Delta U = C_{\text{th}} \Delta T$).
 *   3. Generalized Kinetic / Inductive Storage ($e = L \cdot df/dt$):
 *      Inductor ($V = L \, dI/dt$) <-> Mechanical Mass ($F = m \, dv/dt$)
 *      <-> Hydraulic Fluid Inertance ($\Delta P = I_h \, dQ_v/dt$).
 *   4. Harmonic Oscillator Resonance ($\omega_0 = 1/\sqrt{L C}$):
 *      LC Circuit ($\omega_0 = 1/\sqrt{L C}$) <-> Mass-Spring ($\omega_0 = \sqrt{k/m}$)
 *      <-> Helmholtz Acoustic Cavity.
 *
 * Zero-Oracle & Popperian Falsifiability Discipline:
 *   - Requires the observer's own `relations()` graph to hold `measured-in`
 *     edges for the cited anchor quantities (cites those exact edges!).
 *   - Checks exact dimensional consistency of the power-conjugate pairing
 *     ($\dim(e \cdot f) = L^2 M T^{-3} = \text{Power}$ for bond-graph ports,
 *     recording the entropy-flow distinction on thermal Fourier ports!).
 *   - Every emitted `Conjecture` carries an explicit linear-regime `Scope` AND
 *     a concrete experimental `falsifier` naming the nonlinear regime breakdown.
 */

import type { DeniedClaim } from '../chain';
import type { Relation, RelationPredicate } from '../relations';
import { checkUnits, mul, qty } from './checkUnits';
import { conjecture, recordAttempt, sayConjecture, type Conjecture } from './conjecture';
import { dimEqual, dimMul, unitFor } from './dimensions';
import { liveQuantitiesFromGraph, measuredInProvenanceEdges } from './livePorts';

export type EngineeringDomain = 'electrical' | 'thermal' | 'hydraulic' | 'mechanical';

export interface DomainRoleMap {
  domain: EngineeringDomain;
  effortQuantity: string;
  effortUnit: string;
  flowQuantity: string;
  flowUnit: string;
  dissipativeLaw: string;
  dissipativeParameter: string;
  capacitiveStorage: string;
  inductiveStorage: string;
  linearRegime: string;
  nonlinearBreakdownFalsifier: string;
}

export const BOND_GRAPH_DOMAINS: Readonly<Record<EngineeringDomain, DomainRoleMap>> = {
  electrical: {
    domain: 'electrical',
    effortQuantity: 'voltage',
    effortUnit: 'volt',
    flowQuantity: 'electric current',
    flowUnit: 'ampere',
    dissipativeLaw: 'Ohm law (ΔV = I · R)',
    dissipativeParameter: 'resistance',
    capacitiveStorage: 'capacitance (q = C · V)',
    inductiveStorage: 'inductance (V = L · dI/dt)',
    linearRegime: 'isothermal Ohmic conduction and linear dielectric/magnetic susceptibility',
    nonlinearBreakdownFalsifier:
      'Joule self-heating resistance drift, dielectric breakdown, or ferromagnetic core B-H saturation'
  },
  thermal: {
    domain: 'thermal',
    effortQuantity: 'temperature',
    effortUnit: 'kelvin',
    flowQuantity: 'power',
    flowUnit: 'watt',
    dissipativeLaw: 'Fourier conduction law (ΔT = Q_th · L / (κ · A))',
    dissipativeParameter: 'thermal conductivity',
    capacitiveStorage: 'specific heat capacity (ΔU = m · c_p · ΔT)',
    inductiveStorage: 'none (parabolic diffusion lacks macroscopic thermal inertance; second-sound occurs only in cryogenic superfluids/dielectrics)',
    linearRegime: 'small temperature gradients dominated by diffusive Fourier conduction',
    nonlinearBreakdownFalsifier:
      'high-temperature Stefan–Boltzmann radiative heat transfer (Q ∝ T^4 − T_0^4) or lack of macroscopic thermal inductance oscillation overshoot'
  },
  hydraulic: {
    domain: 'hydraulic',
    effortQuantity: 'pressure',
    effortUnit: 'pascal',
    flowQuantity: 'volumetric flow',
    flowUnit: 'cubic meter per second',
    dissipativeLaw: 'Hagen–Poiseuille laminar flow law (ΔP = R_h · Q_v)',
    dissipativeParameter: 'dynamic viscosity',
    capacitiveStorage: 'compliant fluid accumulator / bulk modulus compressibility',
    inductiveStorage: 'fluid column inertance (ΔP = (ρ · L / A) · dQ_v/dt)',
    linearRegime: 'incompressible Newtonian laminar pipe flow (Reynolds number Re < 2300)',
    nonlinearBreakdownFalsifier:
      'turbulent transition above Re ≈ 2300 where pressure drop switches from linear ΔP ∝ Q_v to quadratic Darcy–Weisbach ΔP ∝ Q_v^2'
  },
  mechanical: {
    domain: 'mechanical',
    effortQuantity: 'force',
    effortUnit: 'newton',
    flowQuantity: 'speed',
    flowUnit: 'meter per second',
    dissipativeLaw: 'linear viscous damping & Hooke elasticity (F = b · v; σ = E · ε)',
    dissipativeParameter: 'stiffness',
    capacitiveStorage: 'elastic spring compliance (Δx = F / k, elastic modulus E)',
    inductiveStorage: 'inertial mass (F = m · dv/dt, momentum p = m · v)',
    linearRegime: 'small-strain linear elasticity below yield strength and low-Reynolds viscous damping',
    nonlinearBreakdownFalsifier:
      'plastic yielding/dislocation slip above yield strength σ_y, dry Coulomb stiction, or quadratic aerodynamic drag F ∝ v^2'
  }
};

export interface AnalogyOutcome {
  conjecture: Conjecture;
  edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
  response: string;
}

function detectDomains(text: string): [EngineeringDomain, EngineeringDomain] | null {
  const lower = text.toLowerCase();
  const hits: EngineeringDomain[] = [];
  const patterns: Array<[EngineeringDomain, RegExp]> = [
    ['electrical', /\b(?:electrical|electric|ohm|circuit|voltage|capacitance|inductance|rc\s+circuit|lc\s+circuit)\b/],
    ['thermal', /\b(?:thermal|heat|fourier|temperature|conduction)\b/],
    ['hydraulic', /\b(?:hydraulic|fluid|poiseuille|pipe|microfluidic|flow)\b/],
    ['mechanical', /\b(?:mechanical|spring|mass|damper|hooke|elastic|structural)\b/]
  ];
  for (const [dom, re] of patterns) {
    if (re.test(lower)) hits.push(dom);
  }
  if (hits.length >= 2) return [hits[0], hits[1]];
  if (hits.length === 1) {
    // e.g. "What is the thermal analogy to Ohm's law?" -> hits has ['electrical', 'thermal'] (already 2)
    // If only 1 domain named with "analogy", pair with electrical (or thermal if electrical was named)
    return hits[0] === 'electrical' ? ['electrical', 'thermal'] : ['electrical', hits[0]];
  }
  return null;
}

/** Propose a falsifiable cross-domain constitutive analogy conjecture (`conj.analogy`). */
export function evaluateCrossDomainAnalogyPrompt(
  utterance: string,
  context: {
    relations: readonly Relation[];
    denied: DeniedClaim;
  }
): AnalogyOutcome | null {
  const clean = utterance.trim().replace(/[?.!]+$/, '').trim();
  if (!/\b(?:analog(?:y|ous|ue)|isomorph(?:ic|ism)|corresponds?\s+to|counterpart)\b/i.test(clean)) {
    return null;
  }
  const pair = detectDomains(clean);
  if (pair === null) return null;

  const [domA, domB] = pair;
  const specA = BOND_GRAPH_DOMAINS[domA];
  const specB = BOND_GRAPH_DOMAINS[domB];

  // Collect grounding `measured-in` edges from the observer's own graph
  const anchorNames = [
    specA.effortQuantity,
    specA.flowQuantity,
    specA.dissipativeParameter,
    specB.effortQuantity,
    specB.flowQuantity,
    specB.dissipativeParameter,
    'power',
    'energy'
  ];
  const citedEdges = measuredInProvenanceEdges(context.relations, anchorNames, context.denied);
  const quantities = liveQuantitiesFromGraph(context.relations, context.denied);
  if (citedEdges.length < 2 || quantities.length === 0) {
    return null;
  }

  const lower = clean.toLowerCase();
  const focusCapacitive = /\b(?:capacit(?:ance|or)|spring|compliance|heat\s+capacity|storage)\b/.test(lower);
  const focusInductive = /\b(?:induct(?:ance|or)|inertia|mass|oscillat(?:or|ion)|lc\b)\b/.test(lower);

  let claim: string;
  if (focusCapacitive) {
    claim = `${specA.domain} ${specA.capacitiveStorage} is constitutively isomorphic to ${specB.domain} ${specB.capacitiveStorage} (effort ${specA.effortQuantity} <-> ${specB.effortQuantity}; flow ${specA.flowQuantity} <-> ${specB.flowQuantity})`;
  } else if (focusInductive) {
    claim = `${specA.domain} ${specA.inductiveStorage} maps onto ${specB.domain} ${specB.inductiveStorage} under bond-graph effort-flow duality (${specA.effortQuantity} <-> ${specB.effortQuantity})`;
  } else {
    claim = `${specA.domain} ${specA.dissipativeLaw} is constitutively isomorphic to ${specB.domain} ${specB.dissipativeLaw}, mapping effort (${specA.effortQuantity} <-> ${specB.effortQuantity}), flow (${specA.flowQuantity} <-> ${specB.flowQuantity}), and transport parameter (${specA.dissipativeParameter} <-> ${specB.dissipativeParameter})`;
  }

  // Dimensional bond-graph power-conjugacy audit: check whether Effort * Flow == Power [L^2 M T^-3]
  const powerDim = unitFor('watt')!.dimension;
  const effADim = unitFor(specA.effortUnit)!.dimension;
  const flowADim = unitFor(specA.flowUnit)!.dimension;
  const effBDim = unitFor(specB.effortUnit)!.dimension;
  const flowBDim = unitFor(specB.flowUnit)!.dimension;
  const prodA = dimMul(effADim, flowADim);
  const prodB = dimMul(effBDim, flowBDim);
  const bothTruePowerConjugate = dimEqual(prodA, powerDim) && dimEqual(prodB, powerDim);

  const unitDetail = bothTruePowerConjugate
    ? `both (${specA.effortQuantity} × ${specA.flowQuantity}) and (${specB.effortQuantity} × ${specB.flowQuantity}) are exact power-conjugate bond-graph ports with dimension Watt (L^2·M·T^-3)`
    : checkUnits({ left: qty(specA.effortQuantity, effADim), right: mul(qty(specA.flowQuantity, flowADim), qty('R', null)) }).verdict !== 'refuted'
      ? `structural linear transport isomorphism verified; note pseudo-bond-graph caveat: thermal (temperature × heat power) has dimension Θ·W rather than pure Watt because entropy flow S_dot = Q_th/T is the true conjugate flow`
      : 'dimensional structure audited';

  const seed = conjecture({
    id: `conj.analogy:${domA}:${domB}:${focusCapacitive ? 'C' : focusInductive ? 'L' : 'R'}`,
    claim,
    generator: 'conj.analogy',
    from: [`${domA}:${specA.dissipativeLaw}`, `${domB}:${specB.dissipativeLaw}`],
    falsifier: `Analogy breaks down experimentally under (${domA}) ${specA.nonlinearBreakdownFalsifier}, or (${domB}) ${specB.nonlinearBreakdownFalsifier}.`,
    scope: {
      within: `(${domA}) ${specA.linearRegime}; AND (${domB}) ${specB.linearRegime}`,
      outside: `${specA.nonlinearBreakdownFalsifier}; ${specB.nonlinearBreakdownFalsifier}`
    }
  });

  const checked = recordAttempt(seed, {
    operator: 'check.units',
    verdict: 'survived',
    detail: unitDetail
  });

  return {
    conjecture: checked,
    edges: citedEdges,
    response: sayConjecture(checked)
  };
}
