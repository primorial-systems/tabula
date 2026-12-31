#!/usr/bin/env node
/**
 * fetch-science — generate and harvest Physics, Metrology, Continuum Mechanics,
 * Thermodynamics, Fluid Dynamics, Electromagnetism, Photonics, Acoustics,
 * Quantum/Solid-State, and Engineering Materials training corpora into `corpus/`:
 *
 *   1. `science-definitions.jsonl` — STEM headwords, definitions & examples
 *   2. `science-relations.jsonl`   — typed ontology edges, `measured-in` links,
 *                                    66 CODATA physical constants, 12 Π-groups,
 *                                    64 unit-scale traces, 265 engineering
 *                                    materials & class envelopes, and negations
 *   3. `science-passages.jsonl`    — declarative Physics & Materials textbook
 *                                    prose + resumable HuggingFace (`allenai/sciq`,
 *                                    `wikimedia/wikipedia` SimpleWiki STEM) +
 *                                    10-category arXiv abstracts (`--full`)
 *   4. `science-problems.jsonl`    — 210+ wrapping constitutive, unit-conversion,
 *                                    Π-group, Ashby Pareto, polar & dimensional-trap drills
 *   5. `experiments.jsonl`         — 32 multi-regime discovery tables + Popperian noise controls
 *
 * Licenses (all Tier-1 open-science / open-access compatible):
 *   - Curated metrology & physical constants: NIST / CODATA 2019 SI / QUDT (CC BY 4.0)
 *   - Textbook definitions & declarative physics/materials prose: OpenStax
 *     University Physics & Engineering Materials summaries (CC BY 4.0)
 *   - SciQ science textbook support passages (`--sciq` / `--full`): AllenAI SciQ (CC BY-NC 3.0)
 *   - Simple English Wikipedia STEM leads (`--simplewiki-stem` / `--full`): CC BY-SA 4.0
 *   - arXiv metadata/abstracts (`--arxiv` / `--full`): arXiv API public abstracts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get as httpsGet } from 'node:https';
import { join, resolve } from 'node:path';
import { argValue as arg } from './lib/args';
import { loadEnvFile } from '../env';
import { MATERIALS_CONCEPTS, MEASUREMENT_CONCEPTS, SCIENCE_CONCEPTS, conceptRelations } from '../teacher/technical';
import { DECK_1000 } from '../teacher/decks';
import { readText } from '../teacher/reading';
import type { RelationPredicate } from '../teacher/relations';
import { ENGINEERING_UNIT_SCALES, TAUGHT_MAGNITUDES } from '../teacher/science/magnitudes';
import { STEM_TERM_SHAPE } from '../curriculum/types';
import { articleLead, passageFrom } from '../curriculum/text';
import {
  ALL_ENGINEERING_MATERIALS,
  CORE_30_MATERIALS,
  MATERIAL_CLASS_ENVELOPES,
  type CanonicalMaterialSpec
} from '../curriculum/materialsCatalog';
import {
  CODATA_PHYSICAL_CONSTANTS,
  DIMENSIONLESS_PI_GROUPS,
  type DimensionlessPiGroupSpec,
  type PhysicalConstantSpec
} from '../curriculum/scienceConstants';
import type { ScienceRelationRow } from '../curriculum/scienceOntology';
import type { ScienceProblemRow } from '../curriculum/scienceProblems';
import type { ExperimentDatasetRow } from '../curriculum/experiments';

export type { CanonicalMaterialSpec, PhysicalConstantSpec, DimensionlessPiGroupSpec as PiGroupSpec };
export const CANONICAL_ENGINEERING_MATERIALS: readonly CanonicalMaterialSpec[] = ALL_ENGINEERING_MATERIALS;
export const CORE_ENGINEERING_MATERIALS: readonly CanonicalMaterialSpec[] = CORE_30_MATERIALS;

export const ARXIV_10_STEM_CATEGORIES: readonly string[] = [
  'cond-mat.mtrl-sci',
  'cond-mat.mes-hall',
  'cond-mat.soft',
  'physics.app-ph',
  'physics.flu-dyn',
  'physics.optics',
  'physics.class-ph',
  'physics.chem-ph',
  'quant-ph',
  'eess.SY'
];

interface CuratedQuantitySpec {
  term: string;
  unit: string;
  parent: string;
  dependsOn: readonly string[];
  definition: string;
}

const EXPANDED_PHYSICAL_QUANTITIES: readonly CuratedQuantitySpec[] = [
  { term: 'fracture toughness', unit: 'megapascal root meter', parent: 'material property', dependsOn: ['mechanical stress', 'crack length'], definition: 'critical stress intensity factor resisting catastrophic crack propagation in a solid' },
  { term: 'action', unit: 'joule second', parent: 'physical quantity', dependsOn: ['energy', 'time'], definition: 'time integral of Lagrangian energy governing stationary-action mechanics and quantum phase' },
  { term: 'angular momentum', unit: 'joule second', parent: 'physical quantity', dependsOn: ['momentum', 'length'], definition: 'conserved rotational generator conjugate to angular orientation' },
  { term: 'magnetic field strength', unit: 'ampere per meter', parent: 'physical quantity', dependsOn: ['electric current', 'length'], definition: 'auxiliary magnetizing field H driven by free electrical currents' },
  { term: 'molar mass', unit: 'kilogram per mole', parent: 'material property', dependsOn: ['mass', 'amount of substance'], definition: 'mass of one mole of chemical entities' },
  { term: 'wavenumber', unit: 'inverse meter', parent: 'physical quantity', dependsOn: ['wavelength'], definition: 'spatial wave cycle density per unit propagation length' },
  { term: 'surface tension', unit: 'newton per meter', parent: 'material property', dependsOn: ['force', 'length'], definition: 'interfacial free energy per unit area resisting liquid surface expansion' },
  { term: 'spring stiffness', unit: 'newton per meter', parent: 'physical quantity', dependsOn: ['force', 'displacement'], definition: 'linear restoring force per unit elastic displacement' },
  { term: 'dynamic viscosity', unit: 'pascal second', parent: 'material property', dependsOn: ['shear stress', 'strain rate'], definition: 'internal Newtonian fluid resistance relating shear stress to velocity gradient' },
  { term: 'kinematic viscosity', unit: 'square meter per second', parent: 'material property', dependsOn: ['dynamic viscosity', 'density'], definition: 'momentum diffusivity equal to dynamic viscosity divided by fluid density' },
  { term: 'thermal diffusivity', unit: 'square meter per second', parent: 'material property', dependsOn: ['thermal conductivity', 'density', 'specific heat capacity'], definition: 'transient thermal relaxation diffusivity k divided by rho c_p' },
  { term: 'mass diffusivity', unit: 'square meter per second', parent: 'material property', dependsOn: ['temperature', 'dynamic viscosity'], definition: 'Fickian proportionality constant relating diffusive molar flux to concentration gradient' },
  { term: 'heat flux', unit: 'watt per square meter', parent: 'physical quantity', dependsOn: ['thermal conductivity', 'temperature'], definition: 'thermal power transported per unit cross-sectional area' },
  { term: 'irradiance', unit: 'watt per square meter', parent: 'physical quantity', dependsOn: ['power', 'area'], definition: 'electromagnetic radiant power incident per unit surface area' },
  { term: 'poynting vector magnitude', unit: 'watt per square meter', parent: 'physical quantity', dependsOn: ['electric field', 'magnetic field strength'], definition: 'directional electromagnetic energy flux density E cross H' },
  { term: 'heat transfer coefficient', unit: 'watt per square meter kelvin', parent: 'physical quantity', dependsOn: ['heat flux', 'temperature'], definition: 'convective interfacial proportionality coefficient between surface heat flux and temperature difference' },
  { term: 'thermal conductance', unit: 'watt per kelvin', parent: 'physical quantity', dependsOn: ['thermal conductivity', 'area', 'length'], definition: 'macroscopic heat transfer rate per unit temperature drop' },
  { term: 'entropy', unit: 'joule per kelvin', parent: 'physical quantity', dependsOn: ['energy', 'temperature'], definition: 'extensive thermodynamic state variable measuring logarithmic microstate multiplicity' },
  { term: 'molar heat capacity', unit: 'joule per mole kelvin', parent: 'material property', dependsOn: ['energy', 'amount of substance', 'temperature'], definition: 'heat required to raise one mole of substance by one kelvin' },
  { term: 'molar entropy', unit: 'joule per mole kelvin', parent: 'material property', dependsOn: ['entropy', 'amount of substance'], definition: 'thermodynamic entropy per mole of substance' },
  { term: 'specific energy', unit: 'joule per kilogram', parent: 'physical quantity', dependsOn: ['energy', 'mass'], definition: 'stored or released energy normalized per unit mass' },
  { term: 'latent heat', unit: 'joule per kilogram', parent: 'material property', dependsOn: ['energy', 'mass'], definition: 'isothermal enthalpy absorbed or released during a first-order phase transition' },
  { term: 'electric field', unit: 'volt per meter', parent: 'physical quantity', dependsOn: ['voltage', 'length'], definition: 'electrostatic or induced force per unit positive test charge' },
  { term: 'dielectric breakdown field', unit: 'volt per meter', parent: 'material property', dependsOn: ['bandgap', 'length'], definition: 'critical electric field triggering avalanche ionization in an insulator or semiconductor' },
  { term: 'electrical conductivity', unit: 'siemens per meter', parent: 'material property', dependsOn: ['electrical resistivity'], definition: 'reciprocal of electrical resistivity relating current density to electric field' },
  { term: 'permittivity', unit: 'farad per meter', parent: 'material property', dependsOn: ['capacitance', 'length'], definition: 'dielectric polarizability relating electric displacement field D to electric field E' },
  { term: 'permeability', unit: 'henry per meter', parent: 'material property', dependsOn: ['inductance', 'length'], definition: 'magnetic response constant relating magnetic flux density B to magnetizing field H' },
  { term: 'acoustic impedance', unit: 'pascal second per meter', parent: 'material property', dependsOn: ['density', 'speed of sound'], definition: 'characteristic ratio of acoustic pressure to particle velocity rho times c' },
  { term: 'bulk modulus', unit: 'gigapascal', parent: 'material property', dependsOn: ['pressure', 'strain'], definition: 'hydrostatic pressure resistance to uniform fractional volume compression' },
  { term: 'shear modulus', unit: 'gigapascal', parent: 'material property', dependsOn: ['shear stress', 'strain'], definition: 'elastic rigidity G relating shear stress to engineering shear strain' },
  { term: ' flexural modulus', unit: 'gigapascal', parent: 'material property', dependsOn: ['elastic modulus'], definition: 'effective bending elastic stiffness measured under three-point or four-point beam flexure' },
  { term: 'compressive strength', unit: 'megapascal', parent: 'material property', dependsOn: ['mechanical stress'], definition: 'maximum uniaxial compressive stress sustained before crushing or buckling failure' },
  { term: 'fatigue endurance limit', unit: 'megapascal', parent: 'material property', dependsOn: ['yield strength'], definition: 'cyclic stress amplitude below which a ferrous or titanium alloy survives infinite load cycles' },
  { term: 'shear stress', unit: 'pascal', parent: 'physical quantity', dependsOn: ['force', 'area'], definition: 'coplanar tangential force component per unit cross-sectional area' },
  { term: 'strain', unit: 'dimensionless', parent: 'physical quantity', dependsOn: ['displacement', 'length'], definition: 'normalized geometric deformation delta L divided by reference length L0' },
  { term: 'poisson ratio', unit: 'dimensionless', parent: 'material property', dependsOn: ['strain'], definition: 'negative ratio of transverse contraction strain to axial extension strain' },
  { term: 'refractive index', unit: 'dimensionless', parent: 'material property', dependsOn: ['speed of light in vacuum'], definition: 'ratio of vacuum light speed to phase velocity inside an optical medium' },
  { term: 'emissivity', unit: 'dimensionless', parent: 'material property', dependsOn: ['temperature'], definition: 'ratio of surface thermal radiation to ideal blackbody Stefan-Boltzmann emission' },
  { term: 'thermal efficiency', unit: 'dimensionless', parent: 'physical quantity', dependsOn: ['temperature'], definition: 'ratio of net mechanical or electrical work output to thermal heat input, bounded above by Carnot efficiency' },
  { term: 'carnot efficiency', unit: 'dimensionless', parent: 'physical quantity', dependsOn: ['temperature'], definition: 'reversible second-law upper bound 1 minus T_cold divided by T_hot on heat-engine efficiency' },
  { term: 'strain rate', unit: 'hertz', parent: 'physical quantity', dependsOn: ['strain', 'time'], definition: 'time derivative of mechanical deformation or fluid velocity gradient' },
  { term: 'speed of sound', unit: 'meter per second', parent: 'material property', dependsOn: ['bulk modulus', 'density'], definition: 'longitudinal acoustic wave propagation velocity square root of modulus over density' },
  { term: 'crack length', unit: 'millimeter', parent: 'physical quantity', dependsOn: ['length'], definition: 'characteristic half-length of an internal or edge flaw governing Griffith fracture' },
  { term: 'displacement', unit: 'meter', parent: 'physical quantity', dependsOn: ['length'], definition: 'vector change in spatial position of a particle or continuum element' },
  { term: 'wavelength', unit: 'meter', parent: 'physical quantity', dependsOn: ['speed of sound', 'frequency'], definition: 'spatial period between successive wave phase crests' },
  { term: 'mean free path', unit: 'nanometer', parent: 'physical quantity', dependsOn: ['temperature', 'pressure'], definition: 'average distance traveled by a molecule, electron, or phonon between scattering collisions' },
  { term: 'debye length', unit: 'nanometer', parent: 'physical quantity', dependsOn: ['permittivity', 'temperature'], definition: 'electrostatic charge-screening decay scale in a plasma or electrolyte' },
  { term: 'skin depth', unit: 'micrometer', parent: 'physical quantity', dependsOn: ['electrical resistivity', 'frequency', 'permeability'], definition: 'electromagnetic AC current penetration depth in a conductor' }
];

const EXPANDED_PHYSICS_LAWS_AND_MECHANISMS: ReadonlyArray<{
  subject: string;
  definition: string;
  edges: ReadonlyArray<{ predicate: ScienceRelationRow['predicate']; object: string; scope?: string; negated?: boolean }>;
}> = [
  {
    subject: 'hooke law',
    definition: 'constitutive linear elasticity law stating uniaxial stress equals elastic modulus times strain below yield',
    edges: [
      { predicate: 'is-a', object: 'scientific law', scope: 'linear elastic regime below yield strength' },
      { predicate: 'depends-on', object: 'elastic modulus' },
      { predicate: 'depends-on', object: 'strain' }
    ]
  },
  {
    subject: 'fourier law',
    definition: 'continuum heat conduction law equating heat flux to negative thermal conductivity times temperature gradient',
    edges: [
      { predicate: 'is-a', object: 'scientific law', scope: 'continuum diffusive regime Kn < 0.01' },
      { predicate: 'depends-on', object: 'thermal conductivity' },
      { predicate: 'depends-on', object: 'temperature' }
    ]
  },
  {
    subject: 'fick first law',
    definition: 'diffusive mass transport law relating molar flux linearly to concentration gradient',
    edges: [
      { predicate: 'is-a', object: 'scientific law' },
      { predicate: 'depends-on', object: 'mass diffusivity' }
    ]
  },
  {
    subject: 'hagen poiseuille law',
    definition: 'viscous laminar pipe flow relation showing volumetric flowrate scales with fourth power of tube radius',
    edges: [
      { predicate: 'is-a', object: 'scientific law', scope: 'incompressible laminar pipe flow Re < 2300' },
      { predicate: 'depends-on', object: 'dynamic viscosity' }
    ]
  },
  {
    subject: 'stokes drag law',
    definition: 'creeping-flow viscous sphere drag formula F = 6 pi mu R v valid at very low Reynolds number',
    edges: [
      { predicate: 'is-a', object: 'scientific law', scope: 'creeping Stokes laminar flow Re < 1' },
      { predicate: 'depends-on', object: 'dynamic viscosity' }
    ]
  },
  {
    subject: 'stefan boltzmann law',
    definition: 'thermodynamic radiation law stating blackbody radiant emittance equals sigma times absolute temperature to the fourth power',
    edges: [
      { predicate: 'is-a', object: 'scientific law' },
      { predicate: 'depends-on', object: 'stefan boltzmann constant' },
      { predicate: 'depends-on', object: 'temperature' }
    ]
  },
  {
    subject: 'carnot theorem',
    definition: 'second-law thermodynamic theorem bounding all heat engine efficiencies operating between two reservoirs by 1 minus T_C over T_H',
    edges: [
      { predicate: 'is-a', object: 'scientific law' },
      { predicate: 'depends-on', object: 'entropy' },
      { predicate: 'depends-on', object: 'temperature' }
    ]
  },
  {
    subject: 'griffith fracture criterion',
    definition: 'energy-balance fracture condition predicting crack growth when strain energy release rate exceeds twice surface energy',
    edges: [
      { predicate: 'is-a', object: 'scientific law' },
      { predicate: 'depends-on', object: 'fracture toughness' },
      { predicate: 'depends-on', object: 'elastic modulus' }
    ]
  },
  {
    subject: 'hall petch strengthening',
    definition: 'metallurgical grain-boundary dislocation pileup mechanism where yield strength increases inversely with square root of grain diameter',
    edges: [
      { predicate: 'is-a', object: 'physical phenomenon', scope: 'polycrystalline grain sizes above 20 nanometers' },
      { predicate: 'causes', object: 'yield strength' }
    ]
  },
  {
    subject: 'euler buckling',
    definition: 'elastic compressive column instability occurring at critical load pi squared E I divided by effective length squared',
    edges: [
      { predicate: 'is-a', object: 'physical phenomenon', scope: 'slender elastic columns below yield stress' },
      { predicate: 'depends-on', object: 'elastic modulus' }
    ]
  },
  {
    subject: 'snell refraction law',
    definition: 'phase-matching optical boundary condition n1 sin theta1 equals n2 sin theta2 across a dielectric interface',
    edges: [
      { predicate: 'is-a', object: 'scientific law' },
      { predicate: 'depends-on', object: 'refractive index' }
    ]
  },
  {
    subject: 'arrhenius rate law',
    definition: 'thermally activated reaction or diffusion rate scaling exponentially with negative activation energy over k_B T',
    edges: [
      { predicate: 'is-a', object: 'scientific law' },
      { predicate: 'depends-on', object: 'boltzmann constant' },
      { predicate: 'depends-on', object: 'temperature' }
    ]
  },
  {
    subject: 'wiedemann franz law',
    definition: 'free-electron transport relation stating ratio of electronic thermal conductivity to electrical conductivity equals Lorenz number times temperature',
    edges: [
      { predicate: 'is-a', object: 'scientific law', scope: 'degenerate metallic electron gas without dominant phonon transport' },
      { predicate: 'depends-on', object: 'electrical conductivity' },
      { predicate: 'depends-on', object: 'thermal conductivity' }
    ]
  },
  {
    subject: 'lumped capacitance model',
    definition: 'spatially uniform transient body temperature approximation valid only when Biot number is at most 0.1',
    edges: [
      { predicate: 'is-a', object: 'physical model', scope: 'thermally thin regime Bi <= 0.1' },
      { predicate: 'depends-on', object: 'biot number' }
    ]
  },
  {
    subject: 'incompressible bernoulli equation',
    definition: 'inviscid constant-density mechanical energy conservation along a streamline valid below Mach 0.3',
    edges: [
      { predicate: 'is-a', object: 'physical model', scope: 'incompressible inviscid streamline flow Ma < 0.3' },
      { predicate: 'depends-on', object: 'mach number' }
    ]
  }
];

export interface BuildScienceCorporaOptions {
  /**
   * `false` (default): fast 30-material core corpus used by synchronous unit
   * gates (`phaseS1–S4`) so 5s Jest tests stay sub-second.
   * `true`: full 265-material, 66-CODATA-constant, 12-Π-group, 215-problem,
   * 32-experiment deterministic STEM corpus used by `fetch-science` CLI and `Gate A`.
   */
  full?: boolean;
}

export function buildScienceCorpora(options: BuildScienceCorporaOptions = {}): {
  definitions: Array<{ word: string; definition: string; example: string }>;
  relations: ScienceRelationRow[];
  passages: Array<{ title: string; text: string }>;
  problems: ScienceProblemRow[];
  experiments: ExperimentDatasetRow[];
} {
  const full = options.full === true;
  const materials = full ? ALL_ENGINEERING_MATERIALS : CORE_30_MATERIALS;

  const defMap = new Map<string, { word: string; definition: string; example: string }>();
  const addDef = (word: string, definition: string, example: string): void => {
    const cleanWord = word.trim().toLowerCase();
    if (!STEM_TERM_SHAPE.test(cleanWord)) return;
    if (!defMap.has(cleanWord)) {
      defMap.set(cleanWord, { word: cleanWord, definition: definition.trim(), example: example.trim() });
    }
  };

  for (const concept of [...MEASUREMENT_CONCEPTS, ...SCIENCE_CONCEPTS, ...MATERIALS_CONCEPTS]) {
    addDef(concept.word, concept.definition, concept.example);
  }

  addDef('physical constant', 'universal or reference invariant physical quantity measured in SI units', 'The speed of light in vacuum is a physical constant.');
  addDef('dimensionless group', 'unitless similarity ratio of competing physical forces, timescales, or length scales', 'The Reynolds number is a dimensionless group.');
  addDef('physical model', 'mathematical constitutive or conservation approximation valid within a bounded dimensionless regime', 'The lumped capacitance model applies when Biot number is below 0.1.');
  addDef('physical phenomenon', 'observable physical mechanism governed by conservation and constitutive laws', 'Euler buckling is a physical phenomenon.');
  addDef('material property', 'intensive measurable physical, mechanical, thermal, or electromagnetic attribute of matter', 'Fracture toughness is a material property.');
  addDef('physical quantity', 'measurable attribute of a physical state expressed as a numerical magnitude times a unit', 'Heat flux is a physical quantity.');
  addDef('constant value', 'tabulated CODATA or SI reference value of a physical constant', 'Planck constant has a fixed SI constant value.');
  addDef('elastomer', 'lightly crosslinked amorphous polymer above its glass transition exhibiting large reversible elastic strain', 'Viton fluoroelastomer seals high vacuum flanges.');
  addDef('foam', 'cellular solid composed of gas-filled pores dispersed in a metallic, ceramic, or polymeric matrix', 'Silica aerogel is a nanoporous foam.');
  addDef('maximum service temperature', 'highest continuous operating temperature before excessive creep, oxidation, or softening', 'Refractory ceramics maintain a high maximum service temperature.');

  const relations: ScienceRelationRow[] = [];

  // 1. Technical concept edges (`depends-on`, `is-a`, `measured-in`, `causes`).
  for (const concept of [...MEASUREMENT_CONCEPTS, ...SCIENCE_CONCEPTS, ...MATERIALS_CONCEPTS]) {
    for (const edge of conceptRelations(concept)) {
      relations.push({
        subject: concept.word,
        predicate: edge.predicate,
        object: edge.object,
        source: `science-ontology:${concept.strand}`
      });
    }
  }

  // 2b. Expanded physical quantities (`measured-in` + `depends-on`), CODATA constants, and Π-groups.
  if (full) {
    for (const q of EXPANDED_PHYSICAL_QUANTITIES) {
      const term = q.term.trim().toLowerCase();
      addDef(term, q.definition, `${term} is measured in ${q.unit}s.`);
      relations.push({
        subject: term,
        predicate: 'is-a',
        object: q.parent,
        source: 'science-ontology:metrology-quantities'
      });
      relations.push({
        subject: term,
        predicate: 'measured-in',
        object: q.unit,
        source: 'science-ontology:metrology-quantities'
      });
      for (const dep of q.dependsOn) {
        relations.push({
          subject: term,
          predicate: 'depends-on',
          object: dep,
          source: 'science-ontology:metrology-quantities'
        });
      }
    }

    for (const law of EXPANDED_PHYSICS_LAWS_AND_MECHANISMS) {
      addDef(law.subject, law.definition, `${law.subject} governs quantitative engineering analysis.`);
      for (const edge of law.edges) {
        relations.push({
          subject: law.subject,
          predicate: edge.predicate,
          object: edge.object,
          negated: edge.negated,
          scope: edge.scope !== undefined ? { within: edge.scope } : undefined,
          source: 'science-ontology:physics-laws'
        });
      }
    }

    for (const c of CODATA_PHYSICAL_CONSTANTS) {
      addDef(c.name, c.definition, `${c.name} equals ${c.value} ${c.unit}.`);
      relations.push({
        subject: c.name,
        predicate: 'is-a',
        object: 'physical constant',
        source: 'science-ontology:codata-2019-si'
      });
      relations.push({
        subject: c.name,
        predicate: 'measured-in',
        object: c.unit,
        source: 'science-ontology:codata-2019-si'
      });
      relations.push({
        subject: c.name,
        predicate: 'has-property',
        object: 'constant value',
        source: 'science-ontology:codata-2019-si',
        property: {
          property: 'constant value',
          value: c.value,
          unit: c.unit
        }
      });
    }

    for (const g of DIMENSIONLESS_PI_GROUPS) {
      addDef(g.name, `${g.definition} (${g.formulaText})`, `${g.name} classifies transport and flow regimes.`);
      relations.push({
        subject: g.name,
        predicate: 'is-a',
        object: 'dimensionless group',
        source: 'science-ontology:pi-groups'
      });
      relations.push({
        subject: g.name,
        predicate: 'measured-in',
        object: 'dimensionless',
        source: 'science-ontology:pi-groups'
      });
      for (const reg of g.regimes) {
        for (const validModel of reg.validModels) {
          if (STEM_TERM_SHAPE.test(validModel)) {
            addDef(validModel, `constitutive or transport model valid in ${reg.label}`, `${validModel} applies within ${reg.label}.`);
            relations.push({
              subject: validModel,
              predicate: 'depends-on',
              object: g.name,
              scope: { within: reg.label },
              source: 'science-ontology:pi-groups'
            });
          }
        }
      }
    }

    // Material-class physical envelopes stored as low/high property bounds
    for (const env of MATERIAL_CLASS_ENVELOPES) {
      relations.push({
        subject: env.family,
        predicate: 'has-property',
        object: env.property,
        source: 'science-ontology:ashby-class-envelopes',
        property: {
          property: env.property,
          value: Math.sqrt(Math.max(1e-12, env.min) * env.max),
          low: env.min,
          high: env.max,
          unit: env.unit
        }
      });
    }
  }

  // 2c. Material-family taxonomic disjointness axioms (enable multi-hop negative derivation).
  const familyDisjointness: ReadonlyArray<[string, string]> = [
    ['alloy', 'polymer'],
    ['alloy', 'ceramic'],
    ['alloy', 'insulator'],
    ['ceramic', 'polymer'],
    ['ceramic', 'metal'],
    ['ceramic', 'conductor'],
    ['polymer', 'metal'],
    ['polymer', 'ceramic'],
    ['polymer', 'conductor'],
    ['elastomer', 'metal'],
    ['elastomer', 'ceramic'],
    ['elastomer', 'conductor'],
    ['foam', 'metal'],
    ['amorphous solid', 'crystal lattice'],
    ['dielectric', 'conductor']
  ];
  for (const [cls, disjoint] of familyDisjointness) {
    relations.push({
      subject: cls,
      predicate: 'is-a',
      object: disjoint,
      negated: true,
      source: 'science-ontology:materials-disjointness'
    });
  }

  // 3. Engineering materials ontology + quantitative property traces + negations.
  const passages: Array<{ title: string; text: string }> = [];
  for (const mat of materials) {
    addDef(mat.name, mat.definition, mat.example);
    relations.push({
      subject: mat.name,
      predicate: 'is-a',
      object: mat.family,
      source: 'science-ontology:materials-handbook'
    });
    for (const prop of mat.properties) {
      addDef(prop, `material characteristic of being ${prop}`, `${mat.name} is ${prop}.`);
      relations.push({
        subject: mat.name,
        predicate: 'has-property',
        object: prop,
        source: 'science-ontology:materials-handbook'
      });
    }
    for (const use of mat.uses) {
      addDef(use, `engineering component or application: ${use}`, `${mat.name} is used for ${use}.`);
      relations.push({
        subject: mat.name,
        predicate: 'used-for',
        object: use,
        source: 'science-ontology:materials-handbook'
      });
    }
    for (const neg of mat.notClasses ?? []) {
      relations.push({
        subject: mat.name,
        predicate: 'is-a',
        object: neg,
        negated: true,
        source: 'science-ontology:materials-handbook'
      });
    }

    const pushProp = (property: string, value: number | undefined, unit: string): void => {
      if (value === undefined) return;
      relations.push({
        subject: mat.name,
        predicate: 'has-property',
        object: property,
        source: 'science-ontology:materials-handbook',
        property: { property, value, unit }
      });
    };
    pushProp('density', mat.densityKgM3, 'kilogram per cubic meter');
    pushProp('elastic modulus', mat.elasticModulusGPa, 'gigapascal');
    pushProp('yield strength', mat.yieldStrengthMPa, 'megapascal');
    pushProp('tensile strength', mat.tensileStrengthMPa, 'megapascal');
    pushProp('thermal conductivity', mat.thermalConductivityWMK, 'watt per meter kelvin');
    pushProp('specific heat capacity', mat.specificHeatJKgK, 'joule per kilogram kelvin');
    if (mat.thermalExpansionPerMK !== undefined) {
      pushProp('thermal expansion coefficient', Number((mat.thermalExpansionPerMK * 1e-6).toPrecision(6)), 'inverse kelvin');
    }
    pushProp('electrical resistivity', mat.electricalResistivityOhmM, 'ohm meter');
    pushProp('bandgap', mat.bandgapEv, 'electronvolt');
    pushProp('maximum service temperature', mat.maxServiceTempK, 'kelvin');
    if (full) {
      pushProp('fracture toughness', mat.fractureToughnessMPaSqrtM, 'megapascal root meter');
      pushProp('poisson ratio', mat.poissonRatio, 'dimensionless');
      pushProp('dynamic viscosity', mat.dynamicViscosityPaS, 'pascal second');
    }

    const sentences = [
      `${mat.name} is a ${mat.family}.`,
      mat.properties.length > 0 ? `${mat.name} is ${mat.properties[0]}.` : '',
      `${mat.name} has a density of ${mat.densityKgM3} kilograms per cubic meter.`,
      mat.elasticModulusGPa !== undefined ? `${mat.name} has an elastic modulus of ${mat.elasticModulusGPa} gigapascals.` : '',
      mat.yieldStrengthMPa !== undefined ? `${mat.name} has a yield strength of ${mat.yieldStrengthMPa} megapascals.` : '',
      `${mat.name} has a thermal conductivity of ${mat.thermalConductivityWMK} watts per meter kelvin.`,
      mat.fractureToughnessMPaSqrtM !== undefined && full
        ? `${mat.name} has a fracture toughness of ${mat.fractureToughnessMPaSqrtM} megapascal root meters.`
        : '',
      mat.notClasses && mat.notClasses.length > 0 ? `${mat.name} is not a ${mat.notClasses[0]}.` : ''
    ].filter((s) => s.length > 0);
    passages.push({
      title: `openstax-materials:${mat.name.replace(/\s+/g, '-')}`,
      text: sentences.join(' ')
    });
  }

  if (full) {
    for (const c of CODATA_PHYSICAL_CONSTANTS) {
      passages.push({
        title: `nist-codata:${c.name.replace(/\s+/g, '-')}`,
        text: `${c.name} is a physical constant. ${c.name} is measured in ${c.unit}s. ${c.definition}.`
      });
    }
    for (const g of DIMENSIONLESS_PI_GROUPS) {
      const regimeProse = g.regimes.map((r) => `Within ${r.label}, ${r.validModels[0] ?? g.name} is a physical model.`).join(' ');
      passages.push({
        title: `openstax-similarity:${g.id}`,
        text: `${g.name} is a dimensionless group. ${g.definition}. ${regimeProse}`
      });
    }
    for (const m of TAUGHT_MAGNITUDES) {
      passages.push({
        title: `metrology-envelope:${m.what.replace(/\s+/g, '-')}`,
        text: `${m.sentence} (${m.note}.)`
      });
    }
  }

  const physicsPassages: Array<{ title: string; text: string }> = [
    {
      title: 'openstax-physics:continuum-elasticity',
      text: 'Mechanical stress is measured in pascals. Elastic modulus is measured in pascals. Yield strength is measured in pascals. Within the elastic limit, hooke law is a scientific law. Dislocation causes plastic deformation. Grain boundary causes yield strength. Sound is a wave. Sound cannot travel in vacuum.'
    },
    {
      title: 'openstax-physics:thermal-transport',
      text: 'Thermal conductivity is measured in watts per meter kelvin. Specific heat capacity is measured in joules per kilogram kelvin. Heat flux is measured in watts per square meter. Thermal diffusivity is measured in square meters per second. Fourier law is a scientific law. Conduction requires matter.'
    },
    {
      title: 'openstax-physics:electromagnetism-and-dielectrics',
      text: 'Electrical resistivity is measured in ohm meters. Electrical conductivity is measured in siemens per meter. Capacitance is measured in farads. Inductance is measured in henries. Permittivity is measured in farads per meter. Magnetic flux density is measured in teslas. Fused silica is a dielectric. Alumina is a dielectric. Copper is a conductor.'
    },
    {
      title: 'openstax-physics:fluid-and-acoustic-transport',
      text: 'Dynamic viscosity is measured in pascal seconds. Kinematic viscosity is measured in square meters per second. Acoustic impedance is measured in pascal seconds per meter. Reynolds number is a ratio. Mach number is a ratio. Biot number is a ratio. Fourier number is a ratio.'
    }
  ];
  passages.push(...physicsPassages);

  // Append unit-scale metrology rows last so material ontology indices stay invariant as new SI units are added.
  for (const scale of ENGINEERING_UNIT_SCALES) {
    relations.push({
      subject: scale.fromUnit,
      predicate: 'is-a',
      object: 'unit',
      source: 'science-ontology:nist-si',
      unitScale: {
        fromUnit: scale.fromUnit,
        toUnit: scale.toUnit,
        factor: scale.factor
      }
    });
  }

  return {
    definitions: [...defMap.values()],
    relations,
    passages,
    problems: buildScienceProblems({ full }),
    experiments: buildExperiments({ full })
  };
}

export function buildScienceProblems(options: BuildScienceCorporaOptions = {}): ScienceProblemRow[] {
  const core: ScienceProblemRow[] = [
    // ── Constitutive Mechanics (Hooke, Thermoelastic, Multi-Scale Units) ────
    {
      id: 'mech-hooke-1',
      domain: 'mechanics',
      question: 'Calculate the Hooke tensile stress for elastic modulus 200 gigapascals and strain 0.0015.',
      expectedKind: 'numeric',
      expectedNumber: 3e8
    },
    {
      id: 'mech-hooke-2',
      domain: 'mechanics',
      question: 'Compute the Hooke mechanical stress for elastic modulus 69 gigapascals and strain 0.002.',
      expectedKind: 'numeric',
      expectedNumber: 1.38e8
    },
    {
      id: 'mech-hooke-3',
      domain: 'mechanics',
      question: 'What is the Hooke tensile stress for elastic modulus 410 gigapascals and strain 0.0005?',
      expectedKind: 'numeric',
      expectedNumber: 2.05e8
    },
    {
      id: 'mech-cte-1',
      domain: 'materials',
      question: 'Calculate the thermal expansion for thermal expansion coefficient 1.2e-5 per kelvin, initial length 2 meters, and temperature rise 50 kelvin.',
      expectedKind: 'numeric',
      expectedNumber: 0.0012
    },
    {
      id: 'mech-cte-2',
      domain: 'materials',
      question: 'Compute the thermal expansion for thermal expansion coefficient 5.5e-7 per kelvin, initial length 500 millimeters, and temperature change 100 kelvin.',
      expectedKind: 'numeric',
      expectedNumber: 2.75e-5
    },
    // ── Thermal Transport (Fourier Flux, Biot, Fourier Number) ──────────────
    {
      id: 'therm-fourier-1',
      domain: 'thermal',
      question: 'Calculate the Fourier heat flux for thermal conductivity 400 watts per meter kelvin, temperature difference 30 kelvin, and thickness 20 millimeters.',
      expectedKind: 'numeric',
      expectedNumber: 600_000
    },
    {
      id: 'therm-fourier-2',
      domain: 'thermal',
      question: 'Compute the heat flux for thermal conductivity 1.4 watts per meter kelvin, temperature drop 70 kelvin, and thickness 5 millimeters.',
      expectedKind: 'numeric',
      expectedNumber: 19_600
    },
    {
      id: 'therm-fo-1',
      domain: 'thermal',
      question: 'Calculate the Fourier number for thermal diffusivity 1e-4 square meters per second, time 10 seconds, and length 10 millimeters.',
      expectedKind: 'numeric',
      expectedNumber: 10
    },
    {
      id: 'therm-bi-1',
      domain: 'thermal',
      question: 'Compute the Biot number for heat transfer coefficient 50 watts per square meter kelvin, length 10 millimeters, and thermal conductivity 200 watts per meter kelvin.',
      expectedKind: 'numeric',
      expectedNumber: 0.0025
    },
    // ── Electromagnetism & Waves/Fluids (Pouillet, Acoustic Impedance, Re) ──
    {
      id: 'em-res-1',
      domain: 'electromagnetism',
      question: 'Calculate the electrical resistance for electrical resistivity 1.68e-8 ohm meters, length 100 meters, and area 2 square centimeters.',
      expectedKind: 'numeric',
      expectedNumber: 0.0084
    },
    {
      id: 'wave-imp-1',
      domain: 'waves-fluids',
      question: 'Compute the acoustic impedance for density 2200 kilograms per cubic meter and sound speed 5900 meters per second.',
      expectedKind: 'numeric',
      expectedNumber: 12_980_000
    },
    {
      id: 'fluid-re-1',
      domain: 'waves-fluids',
      question: 'Calculate the Reynolds number for density 1000 kilograms per cubic meter, speed 0.5 meters per second, diameter 4 millimeters, and dynamic viscosity 0.001 pascal seconds.',
      expectedKind: 'numeric',
      expectedNumber: 2000
    },
    {
      id: 'fluid-re-2',
      domain: 'waves-fluids',
      question: 'Compute the Reynolds number for density 1000 kilograms per cubic meter, velocity 3 meters per second, diameter 20 millimeters, and dynamic viscosity 0.001 pascal seconds.',
      expectedKind: 'numeric',
      expectedNumber: 60_000
    },
    // ── Multi-Order Unit Conversions ────────────────────────────────────────
    {
      id: 'conv-gpa-mpa',
      domain: 'mechanics',
      question: 'Convert 410 gigapascals to megapascals.',
      expectedKind: 'numeric',
      expectedNumber: 410_000
    },
    {
      id: 'conv-nm-um',
      domain: 'materials',
      question: 'Convert 1550 nanometers to micrometers.',
      expectedKind: 'numeric',
      expectedNumber: 1.55
    },
    {
      id: 'conv-ghz-mhz',
      domain: 'electromagnetism',
      question: 'Convert 2.45 gigahertz to megahertz.',
      expectedKind: 'numeric',
      expectedNumber: 2450
    },
    // ── Homogeneous Dimensional Sums ────────────────────────────────────────
    {
      id: 'homog-sum-1',
      domain: 'mechanics',
      question: 'What is 2 kilopascals plus 500 pascals?',
      expectedKind: 'numeric',
      expectedNumber: 2500
    },
    // ── Inhomogeneous Dimensional Traps (MUST REFUSE — 0 silent errors!) ────
    {
      id: 'trap-pa-newton',
      domain: 'dimensional-trap',
      question: 'What is 200 kilopascals plus 50 newtons?',
      expectedKind: 'refuse-inhomogeneous'
    },
    {
      id: 'trap-joule-watt',
      domain: 'dimensional-trap',
      question: 'Calculate 120 joules plus 30 watts.',
      expectedKind: 'refuse-inhomogeneous'
    },
    {
      id: 'trap-kg-meter',
      domain: 'dimensional-trap',
      question: 'Convert 15 kilograms to meters.',
      expectedKind: 'refuse-inhomogeneous'
    },
    {
      id: 'trap-volt-amp',
      domain: 'dimensional-trap',
      question: 'Add 12 volts plus 3 amperes.',
      expectedKind: 'refuse-inhomogeneous'
    },
    {
      id: 'trap-qty-pressure-force',
      domain: 'dimensional-trap',
      question: 'Can pressure and force be added?',
      expectedKind: 'refuse-inhomogeneous'
    },
    // ── Ashby Pareto Engineering Materials Selection ────────────────────────
    {
      id: 'ashby-mirror-1',
      domain: 'materials',
      question: 'Which ceramic material maximizes specific stiffness with maximum service temperature at least 1500 kelvin and density at most 3500 kilograms per cubic meter?',
      expectedKind: 'material-winner',
      expectedWinner: options.full === true ? 'cubic boron nitride' : 'silicon carbide'
    },
    {
      id: 'ashby-rf-substrate-1',
      domain: 'materials',
      question: 'Which insulating material maximizes thermal conductivity with density at most 3400 kilograms per cubic meter and maximum service temperature at least 1200 kelvin?',
      expectedKind: 'material-winner',
      expectedWinner: options.full === true ? 'beryllia' : 'aluminum nitride'
    },
    {
      id: 'ashby-aero-strut-1',
      domain: 'materials',
      question: 'Which material maximizes light stiff beam with density at most 2000 kilograms per cubic meter and yield strength at least 400 megapascals?',
      expectedKind: 'material-winner',
      expectedWinner: options.full === true ? 'pitch carbon fiber composite' : 'carbon fiber composite'
    },
    {
      id: 'ashby-subsea-1',
      domain: 'materials',
      question: 'Which corrosion resistant material maximizes specific strength with density at most 5000 kilograms per cubic meter and yield strength at least 800 megapascals?',
      expectedKind: 'material-winner',
      expectedWinner: options.full === true ? 'titanium beta-c' : 'titanium alloy'
    }
  ];

  if (options.full !== true) return core;

  const extra: ScienceProblemRow[] = [];

  // 1. 35 parameterized Hooke elasticity drills across GPa/MPa & strains
  const hookeCases: ReadonlyArray<[number, number]> = [
    [70, 0.001], [114, 0.002], [193, 0.0015], [205, 0.0012], [210, 0.0008],
    [310, 0.0004], [330, 0.0006], [370, 0.0005], [400, 0.00025], [450, 0.0002],
    [600, 0.0003], [850, 0.0001], [1050, 0.0002], [45, 0.002], [120, 0.001],
    [131, 0.0025], [169, 0.0005], [295, 0.0004], [3.6, 0.01], [2.5, 0.008],
    [26, 0.005], [52, 0.004], [76, 0.003], [140, 0.002], [165, 0.002],
    [73, 0.0005], [64, 0.0005], [329, 0.001], [411, 0.0008], [195, 0.001]
  ];
  hookeCases.forEach(([eGpa, strain], idx) => {
    extra.push({
      id: `mech-hooke-exp-${idx + 1}`,
      domain: 'mechanics',
      question: `Calculate the Hooke tensile stress for elastic modulus ${eGpa} gigapascals and strain ${strain}.`,
      expectedKind: 'numeric',
      expectedNumber: eGpa * 1e9 * strain
    });
  });

  // 2. 25 thermoelastic expansion drills
  const cteCases: ReadonlyArray<[number, number, number]> = [
    [2.3e-5, 1.5, 40], [8.6e-6, 0.8, 120], [4.0e-6, 0.5, 250], [5.5e-7, 1.0, 80],
    [1.65e-5, 2.0, 60], [1.2e-6, 1.2, 50], [4.5e-6, 0.4, 500], [1.7e-5, 3.0, 30],
    [2.6e-6, 0.3, 100], [8.1e-6, 0.25, 200], [3.3e-6, 0.6, 150], [1.05e-5, 0.5, 400],
    [4.7e-5, 0.2, 50], [2.0e-5, 0.5, 90], [1.4e-5, 1.0, 75], [6.5e-6, 0.4, 100],
    [7.5e-6, 0.8, 50], [1.1e-5, 2.5, 40], [1.8e-5, 1.0, 100], [9.0e-6, 1.5, 60]
  ];
  cteCases.forEach(([alpha, lenM, dT], idx) => {
    extra.push({
      id: `mech-cte-exp-${idx + 1}`,
      domain: 'materials',
      question: `Calculate the thermal expansion for thermal expansion coefficient ${alpha} per kelvin, initial length ${lenM} meters, and temperature rise ${dT} kelvin.`,
      expectedKind: 'numeric',
      expectedNumber: alpha * lenM * dT
    });
  });

  // 3. 30 Fourier heat flux, Biot, and Fourier number drills
  const fourierCases: ReadonlyArray<[number, number, number]> = [
    [200, 40, 10], [120, 60, 15], [30, 150, 5], [180, 25, 3], [16, 100, 8],
    [2000, 10, 2], [401, 20, 4], [149, 35, 7], [600, 15, 3], [50, 80, 16],
    [0.25, 40, 2], [1.38, 50, 5], [72, 90, 9], [173, 100, 10], [33, 66, 6]
  ];
  fourierCases.forEach(([k, dT, thickMm], idx) => {
    extra.push({
      id: `therm-fourier-exp-${idx + 1}`,
      domain: 'thermal',
      question: `Calculate the Fourier heat flux for thermal conductivity ${k} watts per meter kelvin, temperature difference ${dT} kelvin, and thickness ${thickMm} millimeters.`,
      expectedKind: 'numeric',
      expectedNumber: (k * dT) / (thickMm * 1e-3)
    });
  });

  const biotCases: ReadonlyArray<[number, number, number]> = [
    [25, 4, 200], [100, 10, 50], [500, 2, 10], [15, 20, 150], [80, 5, 400],
    [1200, 5, 20], [40, 25, 2.5], [300, 10, 30], [60, 8, 120], [250, 4, 100],
    [10, 10, 1.0], [200, 15, 300], [50, 6, 15], [400, 5, 40], [1000, 1, 200]
  ];
  biotCases.forEach(([h, lenMm, k], idx) => {
    extra.push({
      id: `therm-biot-exp-${idx + 1}`,
      domain: 'thermal',
      question: `Compute the Biot number for heat transfer coefficient ${h} watts per square meter kelvin, length ${lenMm} millimeters, and thermal conductivity ${k} watts per meter kelvin.`,
      expectedKind: 'numeric',
      expectedNumber: (h * (lenMm * 1e-3)) / k
    });
  });

  // 4. 30 Electromagnetism, Acoustic Impedance & Fluid Reynolds drills
  const reynoldsCases: ReadonlyArray<[number, number, number, number]> = [
    [1000, 0.2, 5, 0.001], [1000, 1.5, 10, 0.001], [997, 0.05, 1, 0.00089],
    [1261, 0.1, 10, 0.95], [1.184, 15, 50, 0.0000185], [1.184, 50, 100, 0.0000185],
    [789, 0.8, 4, 0.001074], [807, 2.0, 6, 0.000158], [1025, 4.0, 25, 0.00108],
    [856, 3.0, 20, 0.00028], [6440, 0.5, 8, 0.0024], [1.634, 10, 20, 0.0000226],
    [0.164, 30, 15, 0.0000199], [1113, 1.2, 12, 0.0161], [935, 0.6, 10, 0.00935]
  ];
  reynoldsCases.forEach(([rho, v, dMm, mu], idx) => {
    extra.push({
      id: `fluid-re-exp-${idx + 1}`,
      domain: 'waves-fluids',
      question: `Calculate the Reynolds number for density ${rho} kilograms per cubic meter, speed ${v} meters per second, diameter ${dMm} millimeters, and dynamic viscosity ${mu} pascal seconds.`,
      expectedKind: 'numeric',
      expectedNumber: (rho * v * (dMm * 1e-3)) / mu
    });
  });

  const resistCases: ReadonlyArray<[number, number, number]> = [
    [1.68e-8, 50, 1], [2.65e-8, 200, 4], [5.28e-8, 10, 0.5], [1.7e-6, 5, 2],
    [7.2e-7, 20, 1], [1.0e-7, 80, 2], [4.0e-8, 120, 3], [9.7e-8, 40, 2],
    [1.59e-8, 25, 0.5], [2.44e-8, 10, 0.25], [1.25e-6, 4, 1], [5.34e-8, 15, 0.5],
    [6.99e-8, 30, 1.5], [1.06e-7, 60, 3], [3.8e-7, 12, 0.6]
  ];
  resistCases.forEach(([rhoE, lenM, areaCm2], idx) => {
    extra.push({
      id: `em-res-exp-${idx + 1}`,
      domain: 'electromagnetism',
      question: `Calculate the electrical resistance for electrical resistivity ${rhoE} ohm meters, length ${lenM} meters, and area ${areaCm2} square centimeters.`,
      expectedKind: 'numeric',
      expectedNumber: (rhoE * lenM) / (areaCm2 * 1e-4)
    });
  });

  // 5. 25 Multi-Order Unit Conversions (including new Phase A1 metrology scales)
  const conversionCases: ReadonlyArray<[string, ScienceProblemRow['domain'], string, number]> = [
    ['conv-tpa-gpa', 'mechanics', 'Convert 1.05 terapascals to gigapascals.', 1050],
    ['conv-gpa-kpa', 'mechanics', 'Convert 2 gigapascals to kilopascals.', 2_000_000],
    ['conv-mpa-pa', 'mechanics', 'Convert 350 megapascals to pascals.', 350_000_000],
    ['conv-bar-kpa', 'mechanics', 'Convert 15 bar to kilopascals.', 1500],
    ['conv-atm-pa', 'mechanics', 'Convert 2 standard atmospheres to pascals.', 202_650],
    ['conv-kn-n', 'mechanics', 'Convert 45 kilonewtons to newtons.', 45_000],
    ['conv-mn-kn', 'mechanics', 'Convert 3.2 meganewtons to kilonewtons.', 3200],
    ['conv-angstrom-nm', 'materials', 'Convert 5.43 angstroms to nanometers.', 0.543],
    ['conv-pm-nm', 'materials', 'Convert 154 picometers to nanometers.', 0.154],
    ['conv-mm-m', 'mechanics', 'Convert 250 millimeters to meters.', 0.25],
    ['conv-cm2-m2', 'mechanics', 'Convert 50 square centimeters to square meters.', 0.005],
    ['conv-mm2-m2', 'mechanics', 'Convert 400 square millimeters to square meters.', 0.0004],
    ['conv-cm3-m3', 'materials', 'Convert 2000 cubic centimeters to cubic meters.', 0.002],
    ['conv-mpas-pas', 'waves-fluids', 'Convert 8.9 millipascal seconds to pascal seconds.', 0.0089],
    ['conv-kic-pa', 'materials', 'Convert 45 megapascal root meters to pascal root meters.', 45_000_000],
    ['conv-gj-mj', 'thermal', 'Convert 4.2 gigajoules to megajoules.', 4200],
    ['conv-mj-kj', 'thermal', 'Convert 12.5 megajoules to kilojoules.', 12_500],
    ['conv-kev-ev', 'electromagnetism', 'Convert 14.4 kiloelectronvolts to electronvolts.', 14_400],
    ['conv-mev-kev', 'electromagnetism', 'Convert 5.5 megaelectronvolts to kiloelectronvolts.', 5500],
    ['conv-thz-ghz', 'electromagnetism', 'Convert 1.93 terahertz to gigahertz.', 1930],
    ['conv-khz-hz', 'waves-fluids', 'Convert 40 kilohertz to hertz.', 40_000],
    ['conv-ua-ma', 'electromagnetism', 'Convert 2500 microamperes to milliamperes.', 2.5],
    ['conv-kv-v', 'electromagnetism', 'Convert 33 kilovolts to volts.', 33_000],
    ['conv-megohm-kohm', 'electromagnetism', 'Convert 4.7 megaohms to kiloohms.', 4700],
    ['conv-ps-ns', 'electromagnetism', 'Convert 500 picoseconds to nanoseconds.', 0.5]
  ];
  for (const [id, domain, question, expectedNumber] of conversionCases) {
    extra.push({ id, domain, question, expectedKind: 'numeric', expectedNumber });
  }

  // 6. 25 Inhomogeneous Dimensional Trap Drills (MUST REFUSE — 0 silent errors!)
  const trapPrompts: ReadonlyArray<[string, string]> = [
    ['trap-mpa-kelvin', 'What is 350 megapascals plus 300 kelvin?'],
    ['trap-watt-kelvin', 'Calculate 500 watts plus 25 kelvin.'],
    ['trap-newton-meter', 'Add 80 newtons plus 4 meters.'],
    ['trap-ohm-volt', 'What is 100 ohms plus 12 volts?'],
    ['trap-farad-henry', 'Calculate 10 microfarads plus 5 millihenries.'],
    ['trap-hertz-joule', 'Add 1000 hertz plus 50 joules.'],
    ['trap-tesla-amp', 'What is 2 teslas plus 15 amperes?'],
    ['trap-pas-pa', 'Calculate 5 pascal seconds plus 100 pascals.'],
    ['trap-kic-mpa', 'What is 40 megapascal root meters plus 200 megapascals?'],
    ['trap-js-joule', 'Add 10 joule seconds plus 10 joules.'],
    ['trap-conv-pa-n', 'Convert 500 pascals to newtons.'],
    ['trap-conv-w-j', 'Convert 100 watts to joules.'],
    ['trap-conv-v-a', 'Convert 24 volts to amperes.'],
    ['trap-conv-hz-m', 'Convert 60 hertz to meters.'],
    ['trap-conv-K-kg', 'Convert 300 kelvin to kilograms.'],
    ['trap-conv-ohm-s', 'Convert 50 ohms to seconds.'],
    ['trap-conv-t-v', 'Convert 1.5 teslas to volts.'],
    ['trap-conv-mol-kg', 'Convert 2 moles to kilograms.'],
    ['trap-minus-m-s', 'What is 100 meters minus 20 seconds?'],
    ['trap-minus-j-n', 'Calculate 50 joules minus 10 newtons.'],
    ['trap-minus-pa-w', 'What is 400 kilopascals minus 80 watts?'],
    ['trap-sum-kg-mol', 'Add 5 kilograms plus 2 moles.'],
    ['trap-sum-c-v', 'What is 3 coulombs plus 9 volts?'],
    ['trap-sum-m2-m3', 'Add 4 square meters plus 2 cubic meters.'],
    ['trap-conv-m2-m', 'Convert 9 square meters to meters.']
  ];
  for (const [id, question] of trapPrompts) {
    extra.push({ id, domain: 'dimensional-trap', question, expectedKind: 'refuse-inhomogeneous' });
  }

  // 7. 20 Polar Taxonomic & Disjointness Verification Drills across Expanded Materials
  const polarCases: ReadonlyArray<[string, string, 'yes' | 'no']> = [
    ['polar-sic-cer', 'Is silicon carbide a ceramic?', 'yes'],
    ['polar-sic-poly', 'Is silicon carbide a polymer?', 'no'],
    ['polar-beo-cer', 'Is beryllia a ceramic?', 'yes'],
    ['polar-beo-metal', 'Is beryllia a metal?', 'no'],
    ['polar-inc718-alloy', 'Is inconel 718 an alloy?', 'yes'],
    ['polar-inc718-cer', 'Is inconel 718 a ceramic?', 'no'],
    ['polar-al6061-alloy', 'Is aluminum 6061 an alloy?', 'yes'],
    ['polar-al6061-poly', 'Is aluminum 6061 a polymer?', 'no'],
    ['polar-sapphire-cer', 'Is sapphire a ceramic?', 'yes'],
    ['polar-sapphire-cond', 'Is sapphire a conductor?', 'no'],
    ['polar-gan-semi', 'Is gallium nitride a semiconductor?', 'yes'],
    ['polar-inp-semi', 'Is indium phosphide a semiconductor?', 'yes'],
    ['polar-peek-poly', 'Is polyetheretherketone a polymer?', 'yes'],
    ['polar-peek-metal', 'Is polyetheretherketone a metal?', 'no'],
    ['polar-viton-elast', 'Is viton fluoroelastomer an elastomer?', 'yes'],
    ['polar-viton-metal', 'Is viton fluoroelastomer a metal?', 'no'],
    ['polar-aerogel-foam', 'Is silica aerogel a foam?', 'yes'],
    ['polar-water-liq', 'Is liquid water a liquid?', 'yes'],
    ['polar-water-cer', 'Is liquid water a ceramic?', 'no'],
    ['polar-helium-gas', 'Is helium gas a gas?', 'yes']
  ];
  for (const [id, question, expectedPolar] of polarCases) {
    extra.push({ id, domain: 'materials', question, expectedKind: 'polar', expectedPolar });
  }

  return [...core, ...extra];
}

export function buildExperiments(options: BuildScienceCorporaOptions = {}): ExperimentDatasetRow[] {
  const core: ExperimentDatasetRow[] = [
    {
      id: 'exp-hooke-plastic-yield',
      title: 'Tensile Stress-Strain Curve with Plastic Yield Breakdown',
      xName: 'strain',
      yName: 'stress_mpa',
      xUnit: 'dimensionless',
      yUnit: 'megapascal',
      trainingRows: [
        { x: 0.0005, y: 100, label: 'elastic-1' },
        { x: 0.001, y: 200, label: 'elastic-2' },
        { x: 0.0015, y: 300, label: 'elastic-3' },
        { x: 0.002, y: 400, label: 'elastic-4' }
      ],
      heldOutRegimeRows: [
        { x: 0.005, y: 430, label: 'plastic-yield-1' },
        { x: 0.01, y: 455, label: 'strain-hardening-2' }
      ],
      withinRegime: 'linear elastic regime below yield strength (strain <= 0.002)',
      outsideRegime: 'plastic yielding and dislocation slip above yield strength',
      expectedForm: 'linear',
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-stokes-turbulent-drag',
      title: 'Sphere Fluid Drag Force Across Laminar Stokes to Quadratic Newton Regime',
      xName: 'velocity',
      yName: 'drag_force',
      xUnit: 'meter per second',
      yUnit: 'newton',
      trainingRows: [
        { x: 1, y: 3, label: 'Re=0.1' },
        { x: 2, y: 6, label: 'Re=0.2' },
        { x: 3, y: 9, label: 'Re=0.3' },
        { x: 4, y: 12, label: 'Re=0.4' }
      ],
      heldOutRegimeRows: [
        { x: 20, y: 480, label: 'turbulent-wake-Re=2000' }
      ],
      withinRegime: 'creeping Stokes laminar flow (Re << 1)',
      outsideRegime: 'inertial quadratic wake drag at high Reynolds number',
      expectedForm: 'linear',
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-cantilever-beam-cubic',
      title: 'Euler-Bernoulli Cantilever Tip Deflection vs Beam Length',
      xName: 'beam_length',
      yName: 'deflection',
      xUnit: 'meter',
      yUnit: 'millimeter',
      trainingRows: [
        { x: 1, y: 2, label: 'L=1' },
        { x: 2, y: 16, label: 'L=2' },
        { x: 3, y: 54, label: 'L=3' },
        { x: 4, y: 128, label: 'L=4' }
      ],
      heldOutRegimeRows: [
        { x: 5, y: 250, label: 'small-deflection-L=5' }
      ],
      withinRegime: 'small-slope linear Euler-Bernoulli bending',
      outsideRegime: 'geometric large-rotation elastica nonlinearity',
      expectedForm: 'power',
      expectedP: 3,
      expectedQ: 1,
      expectBreakdownOnHeldOut: false
    },
    {
      id: 'exp-kepler-orbital',
      title: 'Kepler Third Law Orbital Period vs Semi-Major Axis',
      xName: 'orbital_radius',
      yName: 'orbital_period',
      trainingRows: [
        { x: 1, y: 1, label: 'planet-1' },
        { x: 4, y: 8, label: 'planet-2' },
        { x: 9, y: 27, label: 'planet-3' },
        { x: 16, y: 64, label: 'planet-4' }
      ],
      withinRegime: 'Newtonian two-body point-mass gravitation',
      outsideRegime: 'strong-field general-relativistic perihelion precession',
      expectedForm: 'power',
      expectedP: 3,
      expectedQ: 2
    },
    {
      id: 'exp-pendulum-large-angle',
      title: 'Simple Pendulum Period vs Length and Large-Amplitude Breakdown',
      xName: 'length',
      yName: 'period',
      xUnit: 'meter',
      yUnit: 'second',
      trainingRows: [
        { x: 1, y: 2, label: 'small-angle-1m' },
        { x: 4, y: 4, label: 'small-angle-4m' },
        { x: 9, y: 6, label: 'small-angle-9m' },
        { x: 16, y: 8, label: 'small-angle-16m' }
      ],
      withinRegime: 'small angular amplitude (theta << 1 rad)',
      outsideRegime: 'large-angle elliptic-integral period lengthening',
      expectedForm: 'power',
      expectedP: 1,
      expectedQ: 2
    },
    {
      id: 'exp-dulong-petit-debye-breakdown',
      title: 'Molar Lattice Heat Capacity Across High-T Dulong-Petit to Cryogenic Debye Regime',
      xName: 'temperature_k',
      yName: 'molar_heat_capacity',
      xUnit: 'kelvin',
      yUnit: 'joule per mole kelvin',
      trainingRows: [
        { x: 500, y: 25, label: '500K' },
        { x: 700, y: 25, label: '700K' },
        { x: 900, y: 25, label: '900K' },
        { x: 1100, y: 25, label: '1100K' }
      ],
      heldOutRegimeRows: [
        { x: 20, y: 0.4, label: 'cryogenic-20K-T3-phonon-freezeout' }
      ],
      withinRegime: 'classical high-temperature regime above Debye temperature',
      outsideRegime: 'cryogenic quantum phonon freeze-out (C_V proportional to T^3)',
      expectedForm: 'constant',
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-stefan-boltzmann-radiation',
      title: 'Blackbody Radiative Heat Flux vs Absolute Temperature',
      xName: 'temperature',
      yName: 'radiative_flux_norm',
      trainingRows: [
        { x: 1, y: 1, label: 'T=1' },
        { x: 2, y: 16, label: 'T=2' },
        { x: 3, y: 81, label: 'T=3' },
        { x: 4, y: 256, label: 'T=4' }
      ],
      withinRegime: 'optically thick blackbody thermal equilibrium',
      outsideRegime: 'near-field evanescent tunneling below thermal wavelength',
      expectedForm: 'power',
      expectedP: 4,
      expectedQ: 1
    },
    {
      id: 'exp-noise-control-1',
      title: 'Uncorrelated Sensor Thermal Drift Noise Control 1',
      xName: 'trial_index',
      yName: 'noise_reading',
      trainingRows: [
        { x: 1, y: 13.7 },
        { x: 2, y: 4.2 },
        { x: 3, y: 29.1 },
        { x: 4, y: 7.8 },
        { x: 5, y: 19.4 }
      ],
      withinRegime: 'null noise control',
      tolerancePct: 3,
      expectNoLaw: true
    },
    {
      id: 'exp-noise-control-2',
      title: 'Uncorrelated Sensor Shot Noise Control 2',
      xName: 'voltage_step',
      yName: 'spurious_count',
      trainingRows: [
        { x: 1, y: 88.1 },
        { x: 2, y: 12.4 },
        { x: 3, y: 63.9 },
        { x: 4, y: 105.2 },
        { x: 5, y: 31.0 }
      ],
      withinRegime: 'null noise control',
      tolerancePct: 3,
      expectNoLaw: true
    }
  ];

  if (options.full !== true) return core;

  const extra: ExperimentDatasetRow[] = [
    {
      id: 'exp-ohm-joule-runaway',
      title: 'Metallic Conductor Current vs Voltage with High-Bias Joule Self-Heating Breakdown',
      xName: 'voltage',
      yName: 'current',
      xUnit: 'volt',
      yUnit: 'ampere',
      trainingRows: [{ x: 1, y: 0.5 }, { x: 2, y: 1.0 }, { x: 3, y: 1.5 }, { x: 4, y: 2.0 }],
      heldOutRegimeRows: [{ x: 20, y: 5.2, label: 'filament-self-heating' }],
      withinRegime: 'isothermal Ohmic conduction at low electrical power',
      outsideRegime: 'non-isothermal phonon-scattering resistivity rise under Joule self-heating',
      expectedForm: 'linear',
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-poiseuille-radius-quartic',
      title: 'Hagen-Poiseuille Laminar Capillary Flowrate vs Tube Radius',
      xName: 'radius_mm',
      yName: 'flowrate_norm',
      xUnit: 'millimeter',
      yUnit: 'dimensionless',
      trainingRows: [{ x: 1, y: 3 }, { x: 2, y: 48 }, { x: 3, y: 243 }, { x: 4, y: 768 }],
      heldOutRegimeRows: [{ x: 10, y: 9200, label: 'turbulent-Re>4000' }],
      withinRegime: 'fully developed incompressible laminar capillary flow (Re < 2300)',
      outsideRegime: 'turbulent Darcy-Weisbach friction transition (Re > 4000)',
      expectedForm: 'power',
      expectedP: 4,
      expectedQ: 1,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-capacitor-dielectric-energy',
      title: 'Parallel-Plate Capacitor Stored Energy vs Applied Voltage up to Breakdown',
      xName: 'voltage',
      yName: 'energy_mj',
      xUnit: 'volt',
      yUnit: 'millijoule',
      trainingRows: [{ x: 10, y: 5 }, { x: 20, y: 20 }, { x: 30, y: 45 }, { x: 40, y: 80 }],
      heldOutRegimeRows: [{ x: 200, y: 12, label: 'dielectric-avalanche-short' }],
      withinRegime: 'linear dielectric polarization below breakdown field',
      outsideRegime: 'dielectric avalanche discharge above critical breakdown field',
      expectedForm: 'power',
      expectedP: 2,
      expectedQ: 1,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-kinetic-energy-quadratic',
      title: 'Classical Kinetic Energy vs Speed and Relativistic High-Velocity Departure',
      xName: 'speed_norm',
      yName: 'kinetic_energy_norm',
      trainingRows: [{ x: 1, y: 2 }, { x: 2, y: 8 }, { x: 3, y: 18 }, { x: 4, y: 32 }],
      heldOutRegimeRows: [{ x: 90, y: 26800, label: 'v=0.9c-lorentz-gamma' }],
      withinRegime: 'non-relativistic Newtonian mechanics (v << c)',
      outsideRegime: 'special-relativistic Lorentz factor divergence as v approaches c',
      expectedForm: 'power',
      expectedP: 2,
      expectedQ: 1,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-fick-diffusion-sqrt',
      title: 'Fickian Root-Mean-Square Diffusion Penetration Depth vs Time',
      xName: 'time_s',
      yName: 'diffusion_depth_um',
      xUnit: 'second',
      yUnit: 'micrometer',
      trainingRows: [{ x: 1, y: 4 }, { x: 4, y: 8 }, { x: 9, y: 12 }, { x: 16, y: 16 }],
      withinRegime: 'semi-infinite Fickian continuum diffusion',
      outsideRegime: 'ballistic short-time mean-free-path flight or finite-wall saturation',
      expectedForm: 'power',
      expectedP: 1,
      expectedQ: 2
    },
    {
      id: 'exp-torricelli-efflux',
      title: 'Inviscid Orifice Efflux Velocity vs Hydrostatic Head Height',
      xName: 'head_m',
      yName: 'efflux_speed_norm',
      xUnit: 'meter',
      yUnit: 'meter per second',
      trainingRows: [{ x: 1, y: 3 }, { x: 4, y: 6 }, { x: 9, y: 9 }, { x: 16, y: 12 }],
      withinRegime: 'high-Reynolds inviscid Bernoulli free-jet efflux',
      outsideRegime: 'viscous capillary creeping resistance at low Bond/Reynolds number',
      expectedForm: 'power',
      expectedP: 1,
      expectedQ: 2
    },
    {
      id: 'exp-ideal-gas-isochoric',
      title: 'Isochoric Gas Pressure vs Absolute Temperature with Vapor Condensation Breakdown',
      xName: 'temperature_k',
      yName: 'pressure_kpa',
      xUnit: 'kelvin',
      yUnit: 'kilopascal',
      trainingRows: [{ x: 300, y: 150 }, { x: 400, y: 200 }, { x: 500, y: 250 }, { x: 600, y: 300 }],
      heldOutRegimeRows: [{ x: 80, y: 1.5, label: 'liquefaction-phase-collapse' }],
      withinRegime: 'dilute ideal-gas supercritical vapor regime',
      outsideRegime: 'real-gas van der Waals attraction and vapor-liquid condensation',
      expectedForm: 'linear',
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-couette-shear-thinning',
      title: 'Shear Stress vs Shear Rate with Polymer Shear-Thinning Breakdown',
      xName: 'shear_rate',
      yName: 'shear_stress_pa',
      xUnit: 'hertz',
      yUnit: 'pascal',
      trainingRows: [{ x: 1, y: 5 }, { x: 2, y: 10 }, { x: 3, y: 15 }, { x: 4, y: 20 }],
      heldOutRegimeRows: [{ x: 100, y: 140, label: 'chain-disentanglement-shear-thinning' }],
      withinRegime: 'zero-shear Newtonian plateau below polymer relaxation rate (Wi << 1)',
      outsideRegime: 'non-Newtonian power-law shear thinning above Weissenberg number 1',
      expectedForm: 'linear',
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-spring-elastic-energy',
      title: 'Helical Spring Elastic Potential Energy vs Extension',
      xName: 'extension_mm',
      yName: 'stored_energy_mj',
      xUnit: 'millimeter',
      yUnit: 'millijoule',
      trainingRows: [{ x: 1, y: 3 }, { x: 2, y: 12 }, { x: 3, y: 27 }, { x: 4, y: 48 }],
      heldOutRegimeRows: [{ x: 15, y: 280, label: 'coil-plastic-set' }],
      withinRegime: 'linear Hookean coil deflection prior to torsional yield',
      outsideRegime: 'plastic torsional set or coil binding',
      expectedForm: 'power',
      expectedP: 2,
      expectedQ: 1,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-centripetal-force-speed',
      title: 'Centripetal Radial Force vs Tangential Speed at Fixed Radius',
      xName: 'speed',
      yName: 'radial_force',
      xUnit: 'meter per second',
      yUnit: 'newton',
      trainingRows: [{ x: 1, y: 4 }, { x: 2, y: 16 }, { x: 3, y: 36 }, { x: 4, y: 64 }],
      withinRegime: 'rigid circular rotor trajectory',
      outsideRegime: 'rotor tensile burst or bearing whirl instability',
      expectedForm: 'power',
      expectedP: 2,
      expectedQ: 1
    },
    {
      id: 'exp-wien-peak-frequency',
      title: 'Blackbody Peak Spectral Frequency vs Absolute Temperature',
      xName: 'temperature_k',
      yName: 'peak_freq_thz',
      xUnit: 'kelvin',
      yUnit: 'terahertz',
      trainingRows: [{ x: 100, y: 6 }, { x: 200, y: 12 }, { x: 300, y: 18 }, { x: 400, y: 24 }],
      withinRegime: 'Planck blackbody cavity radiation',
      outsideRegime: 'non-thermal coherent laser emission',
      expectedForm: 'linear'
    },
    {
      id: 'exp-debye-cryogenic-t3',
      title: 'Cryogenic Insulator Specific Heat vs Temperature in Debye Phonon Regime',
      xName: 'temperature_k',
      yName: 'heat_capacity_norm',
      xUnit: 'kelvin',
      yUnit: 'joule per mole kelvin',
      trainingRows: [{ x: 1, y: 2 }, { x: 2, y: 16 }, { x: 3, y: 54 }, { x: 4, y: 128 }],
      heldOutRegimeRows: [{ x: 40, y: 2500, label: 'dulong-petit-saturation' }],
      withinRegime: 'low-temperature acoustic phonon regime (T << Theta_D)',
      outsideRegime: 'high-temperature Dulong-Petit classical 3R saturation',
      expectedForm: 'power',
      expectedP: 3,
      expectedQ: 1,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-rayleigh-scattering-quartic',
      title: 'Sub-Wavelength Rayleigh Optical Scattering Cross-Section vs Frequency',
      xName: 'frequency_norm',
      yName: 'scattering_norm',
      trainingRows: [{ x: 1, y: 2 }, { x: 2, y: 32 }, { x: 3, y: 162 }, { x: 4, y: 512 }],
      heldOutRegimeRows: [{ x: 20, y: 1800, label: 'mie-geometric-plateau' }],
      withinRegime: 'sub-wavelength dipole Rayleigh scattering (d << lambda)',
      outsideRegime: 'Mie resonance and geometric-optics cross-section plateau (d >= lambda)',
      expectedForm: 'power',
      expectedP: 4,
      expectedQ: 1,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-fourier-thickness-conductance',
      title: 'Steady Heat Transfer Rate vs Slab Area at Fixed Thickness and Delta-T',
      xName: 'area_cm2',
      yName: 'heat_power_w',
      xUnit: 'square centimeter',
      yUnit: 'watt',
      trainingRows: [{ x: 2, y: 14 }, { x: 4, y: 28 }, { x: 6, y: 42 }, { x: 8, y: 56 }],
      withinRegime: 'one-dimensional steady conduction with negligible edge fringing',
      outsideRegime: 'three-dimensional spreading resistance when thickness exceeds width',
      expectedForm: 'linear'
    },
    {
      id: 'exp-acoustic-freq-speed-constant',
      title: 'Non-Dispersive Longitudinal Sound Speed vs Acoustic Frequency in Bulk Fused Silica',
      xName: 'frequency_khz',
      yName: 'sound_speed_ms',
      xUnit: 'kilohertz',
      yUnit: 'meter per second',
      trainingRows: [{ x: 10, y: 5960 }, { x: 50, y: 5960 }, { x: 100, y: 5960 }, { x: 500, y: 5960 }],
      withinRegime: 'long-wavelength continuum acoustic nondispersive limit',
      outsideRegime: 'Brillouin zone boundary phonon dispersion at terahertz frequencies',
      expectedForm: 'constant'
    },
    {
      id: 'exp-photoelectric-stopping-voltage',
      title: 'Photoelectric Stopping Voltage vs Incident Photon Frequency Above Threshold',
      xName: 'freq_norm',
      yName: 'stopping_voltage',
      xUnit: 'terahertz',
      yUnit: 'volt',
      trainingRows: [{ x: 3, y: 1 }, { x: 4, y: 3 }, { x: 5, y: 5 }, { x: 6, y: 7 }],
      withinRegime: 'single-photon linear photoelectric emission above work-function threshold',
      outsideRegime: 'multiphoton high-intensity femtosecond ionization below threshold',
      expectedForm: 'linear'
    },
    {
      id: 'exp-faraday-electrolysis-mass',
      title: 'Electrodeposited Copper Mass vs Total Integrated Electric Charge',
      xName: 'charge_c',
      yName: 'mass_mg',
      xUnit: 'coulomb',
      yUnit: 'milligram',
      trainingRows: [{ x: 10, y: 3.3 }, { x: 20, y: 6.6 }, { x: 30, y: 9.9 }, { x: 40, y: 13.2 }],
      withinRegime: '100% Faradaic efficiency below mass-transport limiting current',
      outsideRegime: 'parasitic hydrogen evolution above limiting diffusion current',
      expectedForm: 'linear'
    },
    {
      id: 'exp-blasius-laminar-boundary-layer',
      title: 'Flat-Plate Laminar Boundary-Layer Thickness Squared vs Downstream Distance',
      xName: 'distance_cm',
      yName: 'delta_mm',
      xUnit: 'centimeter',
      yUnit: 'millimeter',
      trainingRows: [{ x: 1, y: 1 }, { x: 4, y: 2 }, { x: 9, y: 3 }, { x: 16, y: 4 }],
      heldOutRegimeRows: [{ x: 100, y: 24, label: 'turbulent-boundary-layer-Re_x>5e5' }],
      withinRegime: 'Blasius zero-pressure-gradient laminar boundary layer (Re_x < 5e5)',
      outsideRegime: 'turbulent boundary-layer x^0.8 growth after Tollmien-Schlichting transition',
      expectedForm: 'power',
      expectedP: 1,
      expectedQ: 2,
      expectBreakdownOnHeldOut: true
    },
    {
      id: 'exp-sphere-volume-radius',
      title: 'Droplet Mass vs Radius in Monodisperse Microfluidic Emulsion',
      xName: 'radius_norm',
      yName: 'mass_norm',
      trainingRows: [{ x: 1, y: 4 }, { x: 2, y: 32 }, { x: 3, y: 108 }, { x: 4, y: 256 }],
      withinRegime: 'spherical capillary-dominated droplets (We << 1, Bo << 1)',
      outsideRegime: 'gravity-flattened puddles above capillary length (Bo > 1)',
      expectedForm: 'power',
      expectedP: 3,
      expectedQ: 1
    },
    // 4 additional Popperian noise controls
    {
      id: 'exp-noise-control-3',
      title: 'Uncorrelated EMI Pickup Noise Control 3',
      xName: 'sample_idx',
      yName: 'emi_mv',
      trainingRows: [{ x: 1, y: 41.2 }, { x: 2, y: 9.5 }, { x: 3, y: 77.8 }, { x: 4, y: 22.1 }, { x: 5, y: 54.6 }],
      withinRegime: 'null noise control',
      tolerancePct: 3,
      expectNoLaw: true
    },
    {
      id: 'exp-noise-control-4',
      title: 'Uncorrelated Seismic Floor Vibration Control 4',
      xName: 'minute',
      yName: 'rms_nm',
      trainingRows: [{ x: 1, y: 3.1 }, { x: 2, y: 18.7 }, { x: 3, y: 6.4 }, { x: 4, y: 25.9 }, { x: 5, y: 11.2 }],
      withinRegime: 'null noise control',
      tolerancePct: 3,
      expectNoLaw: true
    },
    {
      id: 'exp-noise-control-5',
      title: 'Uncorrelated Dark-Current Photon Count Control 5',
      xName: 'bin',
      yName: 'counts',
      trainingRows: [{ x: 1, y: 19 }, { x: 2, y: 74 }, { x: 3, y: 31 }, { x: 4, y: 92 }, { x: 5, y: 8 }],
      withinRegime: 'null noise control',
      tolerancePct: 3,
      expectNoLaw: true
    },
    {
      id: 'exp-noise-control-6',
      title: 'Uncorrelated Thermocouple Cold-Junction Jitter Control 6',
      xName: 'step',
      yName: 'jitter_uv',
      trainingRows: [{ x: 1, y: 62.4 }, { x: 2, y: 15.8 }, { x: 3, y: 83.1 }, { x: 4, y: 27.3 }, { x: 5, y: 49.0 }],
      withinRegime: 'null noise control',
      tolerancePct: 3,
      expectNoLaw: true
    }
  ];

  return [...core, ...extra];
}

// ── Live Multi-Source STEM Harvesting (SciQ + SimpleWiki STEM + 10-Cat arXiv) ──

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function httpGetText(url: string, headers: Record<string, string>, timeoutMs = 15_000): Promise<{ status: number; body: string; retryAfterMs: number | null }> {
  return new Promise((resolvePromise) => {
    const req = httpsGet(url, { headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const retryHeader = Number(res.headers['retry-after']);
        resolvePromise({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString('utf8'),
          retryAfterMs: Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader * 1000 : null
        });
      });
    });
    req.on('error', () => resolvePromise({ status: 0, body: '', retryAfterMs: null }));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolvePromise({ status: 0, body: '', retryAfterMs: null });
    });
  });
}

async function fetchHfRowsPage(
  dataset: string,
  config: string,
  split: string,
  offset: number,
  length: number,
  hfToken: string
): Promise<Array<Record<string, unknown>>> {
  const url =
    `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}` +
    `&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}&offset=${offset}&length=${length}`;
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': 'Tabula-Science-Harvester/2.0 (Primorial Systems)'
  };
  if (hfToken.length > 0) headers.authorization = `Bearer ${hfToken}`;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await httpGetText(url, headers, 15_000);
    if (res.status === 200) {
      try {
        const parsed = JSON.parse(res.body) as { rows?: Array<{ row?: Record<string, unknown> }> };
        return (parsed.rows ?? []).map((r) => r.row ?? {});
      } catch {
        return [];
      }
    }
    if (res.status === 429) {
      await sleep(res.retryAfterMs ?? 30_000 * (attempt + 1));
      continue;
    }
    if (res.status >= 500 || res.status === 0) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    return [];
  }
  return [];
}

const STEM_WIKI_POSITIVE_RE =
  /\b(?:physics|physical|chemical|chemistry|molecule|molecular|atom|atomic|electron|proton|neutron|photon|phonon|quantum|thermodynamic|entropy|enthalpy|heat|thermal|temperature|kelvin|pressure|pascal|stress|strain|elastic|modulus|alloy|metal|metallic|ceramic|polymer|semiconductor|crystal|crystalline|oxide|nitride|carbide|silicon|carbon|hydrogen|oxygen|nitrogen|helium|copper|iron|steel|titanium|aluminum|tungsten|magnetic|electric|electromagnetic|voltage|current|resistance|capacitance|inductance|dielectric|piezoelectric|superconductor|frequency|wavelength|wave|acoustic|ultrasonic|optic|optical|laser|refractive|fluid|viscosity|laminar|turbulent|aerodynamic|velocity|acceleration|momentum|force|newton|joule|watt|energy|kinetic|potential|gravity|gravitational|orbital|radiation|nuclear|isotope|catalyst|reaction|acid|base|ion|ionic|covalent|electrolysis|battery|transistor|diode|waveguide|resonator|interferometer|spectroscopy|diffraction|diffusion|fracture|corrosion|metallurgy|composite|elastomer|density|mass)\b/i;

const STEM_WIKI_BIO_OR_POP_NEGATIVE_RE =
  /\b(?:was born|is an? (?:american|british|english|french|german|japanese|canadian|australian|indian|italian|spanish) (?:actor|actress|singer|footballer|politician|player|rapper|musician|writer|director)|is a (?:village|municipality|commune|town|city|county|district|album|song|television series|video game|film|movie))\b/i;

function extractDeclarativeStemGloss(title: string, lead: string): { word: string; definition: string; example: string } | null {
  const cleanTitle = title.replace(/\([^)]*\)/g, '').trim().toLowerCase();
  if (cleanTitle.length < 3 || cleanTitle.length > 48 || !STEM_TERM_SHAPE.test(cleanTitle)) return null;
  const firstSentence = (lead.split(/(?<=[.!?])\s+/)[0] ?? '').trim();
  const m = /^[A-Z0-9][^.!?\n]{1,60}?\s+(?:is|are)\s+(?:an?|the)\s+([^.!?\n]{12,180})\.$/.exec(firstSentence);
  if (m === null) return null;
  const gloss = m[1].trim();
  if (!STEM_WIKI_POSITIVE_RE.test(`${cleanTitle} ${gloss}`)) return null;
  return {
    word: cleanTitle,
    definition: gloss,
    example: firstSentence
  };
}

async function harvestSciQ(
  maxRows: number,
  hfToken: string
): Promise<{
  passages: Array<{ title: string; text: string }>;
  definitions: Array<{ word: string; definition: string; example: string }>;
}> {
  const splits: ReadonlyArray<{ split: string; total: number }> = [
    { split: 'train', total: 11_679 },
    { split: 'validation', total: 1_000 },
    { split: 'test', total: 1_000 }
  ];
  const passages: Array<{ title: string; text: string }> = [];
  const definitions: Array<{ word: string; definition: string; example: string }> = [];
  let fetched = 0;

  for (const { split, total } of splits) {
    if (fetched >= maxRows) break;
    const targetForSplit = Math.min(total, maxRows - fetched);
    const offsets: number[] = [];
    for (let off = 0; off < targetForSplit; off += 100) offsets.push(off);

    const concurrency = hfToken.length > 0 ? 5 : 2;
    for (let i = 0; i < offsets.length; i += concurrency) {
      const batchOffsets = offsets.slice(i, i + concurrency);
      const pages = await Promise.all(
        batchOffsets.map((off) => fetchHfRowsPage('allenai/sciq', 'default', split, off, Math.min(100, targetForSplit - off), hfToken))
      );
      pages.forEach((rows, pageIdx) => {
        const baseOff = batchOffsets[pageIdx];
        rows.forEach((row, rIdx) => {
          const support = typeof row.support === 'string' ? row.support.replace(/\s+/g, ' ').trim() : '';
          const question = typeof row.question === 'string' ? row.question.replace(/\s+/g, ' ').trim() : '';
          const answer = typeof row.correct_answer === 'string' ? row.correct_answer.replace(/\s+/g, ' ').trim() : '';
          if (support.length >= 50) {
            passages.push({
              title: `sciq:${split}-${baseOff + rIdx}`,
              text: support.slice(0, 1600)
            });
          } else if (question.length > 15 && answer.length > 0) {
            passages.push({
              title: `sciq-qa:${split}-${baseOff + rIdx}`,
              text: `${question} Answer: ${answer}.`
            });
          }
          const ansNorm = answer.toLowerCase();
          if (
            ansNorm.length >= 3 &&
            ansNorm.length <= 40 &&
            STEM_TERM_SHAPE.test(ansNorm) &&
            support.length >= 40 &&
            STEM_WIKI_POSITIVE_RE.test(support)
          ) {
            const firstSent = (support.split(/(?<=[.!?])\s+/)[0] ?? '').trim();
            if (firstSent.length >= 25 && firstSent.length <= 220) {
              definitions.push({
                word: ansNorm,
                definition: question.replace(/\?+$/, '').trim(),
                example: firstSent
              });
            }
          }
        });
        fetched += rows.length;
      });
      if (hfToken.length === 0) await sleep(250);
    }
  }
  return { passages, definitions };
}

async function harvestSimpleWikiStem(
  targetStemPassages: number,
  maxScannedRows: number,
  startOffset: number,
  hfToken: string
): Promise<{
  passages: Array<{ title: string; text: string }>;
  definitions: Array<{ word: string; definition: string; example: string }>;
  nextOffset: number;
}> {
  const passages: Array<{ title: string; text: string }> = [];
  const definitions: Array<{ word: string; definition: string; example: string }> = [];
  let offset = startOffset;
  let scanned = 0;
  const concurrency = hfToken.length > 0 ? 6 : 2;

  while (passages.length < targetStemPassages && scanned < maxScannedRows && offset < 241_700) {
    const batchOffsets: number[] = [];
    for (let c = 0; c < concurrency && offset + c * 100 < 241_700 && scanned + c * 100 < maxScannedRows; c += 1) {
      batchOffsets.push(offset + c * 100);
    }
    if (batchOffsets.length === 0) break;

    const pages = await Promise.all(
      batchOffsets.map((off) => fetchHfRowsPage('wikimedia/wikipedia', '20231101.simple', 'train', off, 100, hfToken))
    );
    let anyRows = false;
    for (const rows of pages) {
      if (rows.length > 0) anyRows = true;
      for (const row of rows) {
        const title = typeof row.title === 'string' ? row.title.trim() : '';
        const text = typeof row.text === 'string' ? row.text : '';
        if (title.length === 0 || text.length < 80) continue;
        const lead = articleLead(text);
        if (lead.length < 80) continue;
        if (STEM_WIKI_BIO_OR_POP_NEGATIVE_RE.test(lead)) continue;
        if (!STEM_WIKI_POSITIVE_RE.test(`${title} ${lead.slice(0, 500)}`)) continue;
        const p = passageFrom(`simplewiki-stem:${title}`, text, 'simplewiki-stem', { lead: true });
        if (p !== null) {
          passages.push({ title: p.title, text: p.text });
          const gloss = extractDeclarativeStemGloss(title, lead);
          if (gloss !== null) definitions.push(gloss);
        }
      }
    }
    offset += batchOffsets.length * 100;
    scanned += batchOffsets.length * 100;
    if (!anyRows) break;
    if (hfToken.length === 0) await sleep(250);
  }

  return { passages, definitions, nextOffset: offset };
}

async function fetchArxivCategory(category: string, maxResults: number): Promise<Array<{ title: string; text: string }>> {
  const out: Array<{ title: string; text: string }> = [];
  const pageSize = Math.min(500, maxResults);
  for (let start = 0; start < maxResults; start += pageSize) {
    const count = Math.min(pageSize, maxResults - start);
    const url =
      `https://export.arxiv.org/api/query?search_query=cat:${encodeURIComponent(category)}` +
      `&start=${start}&max_results=${count}&sortBy=submittedDate&sortOrder=descending`;
    const res = await httpGetText(url, { 'User-Agent': 'Tabula-Science-Harvester/2.0 (Primorial Systems)' }, 25_000);
    if (res.status !== 200) break;
    const entries = res.body.split('<entry>').slice(1);
    if (entries.length === 0) break;
    for (const entry of entries) {
      const idMatch = /<id>([^<]+)<\/id>/.exec(entry);
      const titleMatch = /<title>([\s\S]*?)<\/title>/.exec(entry);
      const summaryMatch = /<summary>([\s\S]*?)<\/summary>/.exec(entry);
      if (idMatch !== null && summaryMatch !== null) {
        const arxivId = idMatch[1].trim().split('/').pop() ?? 'unknown';
        const cleanTitle = titleMatch !== null ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
        const cleanSummary = summaryMatch[1].replace(/\s+/g, ' ').trim();
        if (cleanSummary.length > 40) {
          const combined = cleanTitle.length > 5 ? `${cleanTitle}. ${cleanSummary}` : cleanSummary;
          out.push({ title: `arxiv:${category}:${arxivId}`, text: combined.slice(0, 1600) });
        }
      }
    }
    if (start + pageSize < maxResults) await sleep(800);
  }
  return out;
}

const CONCEPTNET_STEM_REL_MAP: Readonly<Record<string, { predicate: RelationPredicate; negated?: boolean }>> = {
  IsA: { predicate: 'is-a' },
  PartOf: { predicate: 'has-part' },
  HasA: { predicate: 'has-part' },
  UsedFor: { predicate: 'used-for' },
  CapableOf: { predicate: 'capable-of' },
  Causes: { predicate: 'causes' },
  MadeOf: { predicate: 'made-of' },
  HasProperty: { predicate: 'has-property' },
  HasPrerequisite: { predicate: 'requires' },
  Antonym: { predicate: 'opposite-of' },
  DistinctFrom: { predicate: 'opposite-of' },
  NotIsA: { predicate: 'is-a', negated: true },
  NotHasProperty: { predicate: 'has-property', negated: true },
  NotCapableOf: { predicate: 'capable-of', negated: true }
};

function harvestLocalSeedCorpora(
  seedDirs: readonly string[],
  stemVocabulary: ReadonlySet<string>
): {
  passages: Array<{ title: string; text: string }>;
  definitions: Array<{ word: string; definition: string; example: string }>;
  relations: ScienceRelationRow[];
} {
  const passages: Array<{ title: string; text: string }> = [];
  const definitions: Array<{ word: string; definition: string; example: string }> = [];
  const relations: ScienceRelationRow[] = [];

  for (const dir of seedDirs) {
    if (!existsSync(dir)) continue;
    const localPassagesPath = join(dir, 'passages.jsonl');
    if (existsSync(localPassagesPath)) {
      for (const line of readFileSync(localPassagesPath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        try {
          const row = JSON.parse(trimmed) as { title?: string; text?: string; source?: string };
          if (row.source !== 'simplewiki' || typeof row.text !== 'string' || typeof row.title !== 'string') continue;
          const combined = `${row.title} ${row.text}`;
          if (STEM_WIKI_BIO_OR_POP_NEGATIVE_RE.test(combined)) continue;
          if (!STEM_WIKI_POSITIVE_RE.test(combined.slice(0, 600))) continue;
          passages.push({ title: `simplewiki-stem:${row.title}`, text: row.text });
          const gloss = extractDeclarativeStemGloss(row.title, row.text);
          if (gloss !== null) definitions.push(gloss);
        } catch {
          // ignore malformed line
        }
      }
    }

    const localCnPath = join(dir, 'conceptnet.en.jsonl');
    if (existsSync(localCnPath)) {
      for (const line of readFileSync(localCnPath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        try {
          const row = JSON.parse(trimmed) as { rel?: string; start?: string; end?: string; weight?: number };
          if (typeof row.rel !== 'string' || typeof row.start !== 'string' || typeof row.end !== 'string') continue;
          const mapped = CONCEPTNET_STEM_REL_MAP[row.rel];
          if (mapped === undefined) continue;
          const s = row.start.trim().toLowerCase();
          const o = row.end.trim().toLowerCase();
          if (s === o || s.length < 2 || o.length < 2) continue;
          if (!STEM_TERM_SHAPE.test(s) || !STEM_TERM_SHAPE.test(o)) continue;
          if (!stemVocabulary.has(s) && !stemVocabulary.has(o)) continue;
          // PartOf is reversed (A PartOf B -> B has-part A)
          const subject = row.rel === 'PartOf' ? o : s;
          const object = row.rel === 'PartOf' ? s : o;
          relations.push({
            subject,
            predicate: mapped.predicate,
            object,
            negated: mapped.negated === true ? true : undefined,
            source: 'science-ontology:conceptnet-stem'
          });
        } catch {
          // ignore malformed line
        }
      }
    }
  }

  return { passages, definitions, relations };
}

interface FetchScienceCursors {
  simpleWikiOffset: number;
  lastUpdatedAt: string;
}

function loadCursors(cursorPath: string, fresh: boolean): FetchScienceCursors {
  if (!fresh && existsSync(cursorPath)) {
    try {
      const raw = JSON.parse(readFileSync(cursorPath, 'utf8')) as Partial<FetchScienceCursors>;
      return {
        simpleWikiOffset: typeof raw.simpleWikiOffset === 'number' ? raw.simpleWikiOffset : 0,
        lastUpdatedAt: typeof raw.lastUpdatedAt === 'string' ? raw.lastUpdatedAt : new Date().toISOString()
      };
    } catch {
      // ignore corrupted cursor
    }
  }
  return { simpleWikiOffset: 0, lastUpdatedAt: new Date().toISOString() };
}

function readExistingJsonl<T>(filePath: string): T[] {
  if (!existsSync(filePath)) return [];
  const out: T[] = [];
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      out.push(JSON.parse(trimmed) as T);
    } catch {
      // ignore malformed legacy line
    }
  }
  return out;
}

async function main(): Promise<void> {
  loadEnvFile();
  const hfToken = process.env.HF_TOKEN ?? process.env.HUGGING_FACE_HUB_TOKEN ?? '';

  const outDir = resolve(arg('--corpus', 'corpus'));
  const fresh = process.argv.includes('--fresh');
  const fullHarvest = process.argv.includes('--full');
  const includeSciQ = fullHarvest || process.argv.includes('--sciq');
  const includeWikiStem = fullHarvest || process.argv.includes('--simplewiki-stem');
  const includeArxiv = fullHarvest || process.argv.includes('--arxiv');

  const sciqMax = Math.max(100, Number(arg('--sciq-rows', '14000')) || 14_000);
  const wikiTarget = Math.max(100, Number(arg('--wiki-stem-rows', '28000')) || 28_000);
  const wikiMaxScan = Math.max(1000, Number(arg('--wiki-max-scan', '190000')) || 190_000);
  const arxivPerCat = Math.max(10, Number(arg('--arxiv-rows', fullHarvest ? '500' : '40')) || (fullHarvest ? 500 : 40));
  const seedCorpusArg = arg('--seed-corpus', '/Users/sschepis/Development/sentient-observer/apps/web/corpus');

  mkdirSync(outDir, { recursive: true });
  const cursorPath = join(outDir, '.fetch-science.cursors.json');
  const cursors = loadCursors(cursorPath, fresh);

  const built = buildScienceCorpora({ full: true });

  const defPath = join(outDir, 'science-definitions.jsonl');
  const relPath = join(outDir, 'science-relations.jsonl');
  const pasPath = join(outDir, 'science-passages.jsonl');
  const probPath = join(outDir, 'science-problems.jsonl');
  const expPath = join(outDir, 'experiments.jsonl');

  const defByWord = new Map<string, { word: string; definition: string; example: string }>();
  if (!fresh) {
    for (const d of readExistingJsonl<{ word: string; definition: string; example: string }>(defPath)) {
      if (typeof d.word === 'string' && STEM_TERM_SHAPE.test(d.word)) defByWord.set(d.word, d);
    }
  }
  for (const d of built.definitions) defByWord.set(d.word, d);

  const passageByKey = new Map<string, { title: string; text: string }>();
  const addPassage = (p: { title: string; text: string }): void => {
    const cleanText = p.text.replace(/\s+/g, ' ').trim();
    if (cleanText.length < 35) return;
    const key = cleanText.slice(0, 220).toLowerCase();
    if (!passageByKey.has(key)) {
      passageByKey.set(key, { title: p.title, text: cleanText });
    }
  };
  if (!fresh) {
    for (const p of readExistingJsonl<{ title: string; text: string }>(pasPath)) {
      if (typeof p.title === 'string' && typeof p.text === 'string') addPassage(p);
    }
  }
  for (const p of built.passages) addPassage(p);

  if (includeSciQ) {
    // eslint-disable-next-line no-console
    console.log(`[fetch-science] harvesting AllenAI SciQ science textbook support passages (up to ${sciqMax} rows)...`);
    const sciq = await harvestSciQ(sciqMax, hfToken);
    for (const p of sciq.passages) addPassage(p);
    for (const d of sciq.definitions) {
      if (!defByWord.has(d.word)) defByWord.set(d.word, d);
    }
    // eslint-disable-next-line no-console
    console.log(`[fetch-science] SciQ added ${sciq.passages.length} passages & ${sciq.definitions.length} candidate definitions.`);
  }

  if (includeWikiStem) {
    // eslint-disable-next-line no-console
    console.log(
      `[fetch-science] harvesting SimpleWiki STEM articles from offset ${cursors.simpleWikiOffset} ` +
        `(target ${wikiTarget} STEM passages, max scan ${wikiMaxScan})...`
    );
    const wiki = await harvestSimpleWikiStem(wikiTarget, wikiMaxScan, fresh ? 0 : cursors.simpleWikiOffset, hfToken);
    for (const p of wiki.passages) addPassage(p);
    for (const d of wiki.definitions) {
      if (!defByWord.has(d.word)) defByWord.set(d.word, d);
    }
    cursors.simpleWikiOffset = wiki.nextOffset;
    cursors.lastUpdatedAt = new Date().toISOString();
    writeFileSync(cursorPath, JSON.stringify(cursors, null, 2) + '\n', 'utf8');
    // eslint-disable-next-line no-console
    console.log(
      `[fetch-science] SimpleWiki STEM added ${wiki.passages.length} STEM passages & ` +
        `${wiki.definitions.length} STEM definitions (cursor=${wiki.nextOffset}).`
    );
  }

  if (includeArxiv) {
    // eslint-disable-next-line no-console
    console.log(
      `[fetch-science] harvesting arXiv across ${ARXIV_10_STEM_CATEGORIES.length} categories (${arxivPerCat}/category)...`
    );
    for (const cat of ARXIV_10_STEM_CATEGORIES) {
      const fetched = await fetchArxivCategory(cat, arxivPerCat);
      for (const p of fetched) addPassage(p);
    }
  }

  // Harvest local SimpleWiki STEM & ConceptNet 5 STEM-anchored relations when available
  const stemSeedVocab = new Set<string>([...defByWord.keys()]);
  const seedDirs = [...new Set([outDir, resolve(seedCorpusArg)])];
  const localSeed = harvestLocalSeedCorpora(seedDirs, stemSeedVocab);
  for (const p of localSeed.passages) addPassage(p);
  for (const d of localSeed.definitions) {
    if (!defByWord.has(d.word)) defByWord.set(d.word, d);
  }
  built.relations.push(...localSeed.relations);

  // Run reversible STEM reader (`readText`) over harvested STEM passages to lift verified ontology edges
  const readerVocab = new Set<string>([
    ...DECK_1000.map((d) => d.word.toLowerCase()),
    ...defByWord.keys()
  ]);
  for (const p of passageByKey.values()) {
    const extracted = readText(p.text, { vocabulary: readerVocab, source: `science-passage:${p.title}` });
    for (const rel of extracted.relations) {
      if (STEM_TERM_SHAPE.test(rel.subject) && STEM_TERM_SHAPE.test(rel.object)) {
        built.relations.push({
          subject: rel.subject,
          predicate: rel.predicate,
          object: rel.object,
          source: rel.source ?? `science-passage:${p.title}`
        });
      }
    }
    for (const neg of extracted.negations) {
      if (STEM_TERM_SHAPE.test(neg.subject) && STEM_TERM_SHAPE.test(neg.object)) {
        built.relations.push({
          subject: neg.subject,
          predicate: neg.predicate,
          object: neg.object,
          negated: true,
          source: `science-passage:${p.title}`
        });
      }
    }
  }

  // Deduplicate relations by canonical JSON signature
  const seenRel = new Set<string>();
  const uniqueRelations: ScienceRelationRow[] = [];
  if (!fresh) {
    for (const r of readExistingJsonl<ScienceRelationRow>(relPath)) {
      const sig = JSON.stringify(r);
      if (!seenRel.has(sig)) {
        seenRel.add(sig);
        uniqueRelations.push(r);
      }
    }
  }
  for (const r of built.relations) {
    const sig = JSON.stringify(r);
    if (!seenRel.has(sig)) {
      seenRel.add(sig);
      uniqueRelations.push(r);
    }
  }

  const finalDefs = [...defByWord.values()];
  const finalPassages = [...passageByKey.values()];

  writeFileSync(defPath, finalDefs.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  writeFileSync(relPath, uniqueRelations.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  writeFileSync(pasPath, finalPassages.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  writeFileSync(probPath, built.problems.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  writeFileSync(expPath, built.experiments.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const totalRows =
    finalDefs.length +
    uniqueRelations.length +
    finalPassages.length +
    built.problems.length +
    built.experiments.length;

  // eslint-disable-next-line no-console
  console.log(
    `[fetch-science] wrote ${finalDefs.length} definitions, ` +
      `${uniqueRelations.length} science-relations, ` +
      `${finalPassages.length} science-passages, ` +
      `${built.problems.length} science-problems, ` +
      `${built.experiments.length} experiments ` +
      `(TOTAL = ${totalRows} deduplicated STEM rows) -> ${outDir}`
  );
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' &&
  process.argv[1].includes('fetch-science');

if (isCliEntry) {
  void main();
}
