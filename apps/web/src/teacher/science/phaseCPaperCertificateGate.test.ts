/**
 * @jest-environment node
 *
 * TABULA EPHEMERAL-OVERLAY SCIENTIFIC REFEREE PROVE-GATE (`phaseCPaperCertificateGate.test.ts`):
 *   Benchmarks the upgraded 'Lean-for-Papers' S |- c kernel across:
 *     1. Seeded-defect manuscripts (>= 95% recall across dimensional, rat.dq table/prose,
 *        3-hop premise-cycle, Z_2 holonomy, unbacked conclusion, and citation defects).
 *     2. Novel-paradigm consistent derivations (0% novelty-bias false rejection; emits
 *        explicit `CONJECTURE` + Popperian falsifier under `no_unearned_no`).
 *     3. Author-blind ephemeral overlay invariance & SHA-256 determinism.
 *     4. 100% proof-trace & Kirchhoff R_eff blame coverage (0 unbacked critiques, 0 store mutations).
 */
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { buildScienceCorpora } from '../../cli/fetch-science';
import { OBSERVER_OPTIONS } from '../../observer/options';
import { ObserverSession } from '../../observer/engine';
import { TeacherAgent } from '../TeacherAgent';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { DECK_1000 } from '../decks';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { reviewPaperWithTeacher } from './paperReviewer';

interface SeededDefectCase {
  id: string;
  manuscript: string;
  expectedCodes: string[];
}

const SEEDED_DEFECT_SUITE: readonly SeededDefectCase[] = [
  {
    id: 'defect-1-dimensional-and-transcendental',
    manuscript: `\\title{Transient Thermal Stress Wave Analysis}
\\author{Test Author}
\\section{Governing Equations}
Let $q$ denote heat flux ($\\mathrm{W/m^2}$), $\\kappa$ denote thermal conductivity ($\\mathrm{W/(m\\cdot K)}$), $T$ denote temperature ($\\mathrm{K}$), $x$ denote distance ($\\mathrm{m}$), and $t$ denote time ($\\mathrm{s}$).
\\begin{equation}
q = \\frac{\\kappa T}{x^2} + \\exp(t)
\\end{equation}
`,
    expectedCodes: ['EQ_TRANSCENDENTAL_DIM', 'EQ_DIM_MISMATCH']
  },
  {
    id: 'defect-2-rat-dq-table-and-prose',
    manuscript: `# Exact Rational Table and Prose Cross-Check
## Abstract
Silicon carbide achieves a 15.0% improvement in specific stiffness over structural steel.
## Results
Measured at 298 K (N = 5, ± 1%).

| Material | Density (kg/m^3) | Elastic Modulus (GPa) | Specific Stiffness (MN*m/kg) |
| --- | --- | --- | --- |
| Structural steel | 7850 | 200 | 25.48 |
| Aluminum alloy | 2700 | 69 | 25.56 |
| Silicon carbide | 3160 | 410 | 88.00 |
| Mean | 4570 | 226.3 | 72.00 |
`,
    expectedCodes: ['TABLE_DERIVED_ARITHMETIC_ERROR', 'TABLE_MEAN_MISMATCH', 'PROSE_TABLE_PCT_MISMATCH']
  },
  {
    id: 'defect-3-circular-premise-3hop',
    manuscript: `\\title{Self-Referential Coupling Derivation}
\\section{Theory}
Lattice chirality causes phase locking.
Phase locking implies boundary resonance.
Boundary resonance assumes lattice chirality.
`,
    expectedCodes: ['PREMISE_CYCLE_DETECTED']
  },
  {
    id: 'defect-4-holonomy-and-unbacked-conclusion',
    manuscript: `\\title{Polymer Transport Claim}
\\begin{abstract}
Polyethylene is a conductor. Alumina is a metal.
\\end{abstract}
\\section{Results}
At 298 K (N = 6), polyethylene is not a conductor.
\\section{Conclusion}
Our measurements demonstrate room-temperature nuclear fusion in polyethylene.
`,
    expectedCodes: ['INTERNAL_SECTION_CONTRADICTION', 'ONTOLOGY_DISJOINTNESS_CONFLICT', 'UNBACKED_CONCLUSION_CLAIM']
  },
  {
    id: 'defect-5-carnot-and-citation',
    manuscript: `\\title{Heat Engine Cycle}
\\section{Results}
Operating between $T_H = 500\\text{ K}$ and $T_C = 300\\text{ K}$, our cycle achieves a thermal efficiency of 82% \\cite{ghost2027}.
\\section{References}
\\bibitem{carnot1824} S. Carnot, Reflections on the Motive Power of Fire (1824).
`,
    expectedCodes: ['CARNOT_BOUND_VIOLATION', 'CITATION_DANGLING_KEY']
  }
];

const NOVEL_PARADIGM_SUITE: ReadonlyArray<{ id: string; manuscript: string }> = [
  {
    id: 'novel-1-log-prime-resonator',
    manuscript: `\\title{Log-Prime Spectral Resonance in Coupled Dielectric Cavities}
\\author{Dr. Ada Lovelace\\thanks{Supported by Independent Research}}
\\section{Introduction}
We introduce a novel dimensionless spectral spacing invariant $\\Delta_{\\log p}$ governing inter-modal coupling in finite-Q cavities \\cite{lovelace2026}.
Let $E$ denote cavity energy ($\\mathrm{J}$), $f$ denote mode frequency ($\\mathrm{Hz}$), $h_{0}$ denote action scale ($\\mathrm{J\\cdot s}$), and $\\kappa_p$ denote dimensionless prime-coupling weight ($1$).
\\section{Governing Equations}
Within the passive sub-unity quality regime ($\\eta < 1$), mode energy obeys:
\\begin{equation}
E = h_0 f \\kappa_p
\\end{equation}
\\begin{conjecture}[Log-Prime Four-Wave Immunity]
For distinct prime-indexed modes, pairwise frequency sums remain non-degenerate, which is falsified if any two distinct prime pairs yield beat-frequency collision above $-60\\text{ dBc}$ in a swept VNA null test at 298 K.
\\end{conjecture}
\\section{References}
\\bibitem{lovelace2026} A. Lovelace, Spectral Cavities, J. Math. Phys. (2026).
`
  },
  {
    id: 'novel-2-chiral-bosma-circulator',
    manuscript: `# Chiral 108-Degree Non-Reciprocal Acoustic Circulator
## Theory
We propose that an asymmetric three-port boundary phase offset induces unidirectional phonon isolation without magnetic bias, falsifiable if forward-to-reverse transmission contrast drops below 12 dB under port swap at 295 K [1].
Let $P_{\\mathrm{in}}$ denote input power (W), $P_{\\mathrm{out}}$ denote output power (W), and $\\alpha_c$ denote dimensionless transmission ratio (1).
$$P_{\\mathrm{out}} = \\alpha_c P_{\\mathrm{in}}$$
## Results
Measured at 295 K (N = 8), our device yields a Carnot-compliant auxiliary heat recovery thermal efficiency of 18.0% between $T_H = 400\\text{ K}$ and $T_C = 300\\text{ K}$.
## References
1. H. Bosma, On Stripline Y-Circulation, IEEE Trans. MTT (1964).
`
  },
  {
    id: 'novel-3-murray-collateral-microfluidics',
    manuscript: `\\title{Murray-Ratio Collateral Bifurcation Networks for Microfluidic Cooling}
\\section{Theory}
\\begin{proposition}[Collateral Murray Routing]
Bifurcating microchannels sized by the cube-law ratio $r_p^3 = r_1^3 + r_2^3$ maintain uniform wall shear under partial blockage, falsified if flow occlusion of 50% raises peak die temperature above the unobstructed baseline by more than 2 K at 300 K.
\\end{proposition}
Let $r_p$ denote parent radius ($\\mathrm{m}$), $r_1$ denote branch one radius ($\\mathrm{m}$), and $r_2$ denote branch two radius ($\\mathrm{m}$).
\\begin{equation}
r_p^3 = r_1^3 + r_2^3
\\end{equation}
\\section{Results}
Copper is a metal. Tested at 300 K (N = 6), channel pressure drop remained stable across flow rates.
`
  },
  {
    id: 'novel-4-temporal-bogoliubov-unitarity',
    manuscript: `\\title{Temporal Step-Index Reflection in Dispersive Metamaterials}
\\section{Model}
We conjecture that an instantaneous permittivity modulation creates time-reversed and forward Bogoliubov modes satisfying hyperbolic symplectic conservation, which is falsified if the measured reflection-transmission difference deviates from unity beyond 1% in balanced time-domain interferometry.
Let $T_a$ denote forward amplitude ($1$) and $R_a$ denote backward amplitude ($1$).
\\begin{equation}
T_a^2 - R_a^2 = 1
\\end{equation}
`
  },
  {
    id: 'novel-5-cayley-holonomy-memory',
    manuscript: `# Geodesic Hypercomplex Associative Memory Stores
## Model
We hypothesize that storing relational propositions on unit-norm 16-dimensional algebraic manifolds prevents catastrophic interference across 50,000 sequential facts, falsified if held-out retrieval accuracy falls below 90% in randomized seed ablations.
Let $M$ denote stored capacity (1) and $N_f$ denote fact count (1).
$$M = N_f$$
`
  }
];

describe('Tabula Ephemeral-Overlay Scientific Referee Prove-Gate (T-191)', () => {
  let session: ObserverSession;
  let teacher: TeacherAgent;

  beforeAll(async () => {
    const baseDeck = DECK_1000.slice(0, 120);
    const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
    session = new ObserverSession(
      {
        primeCount: 64,
        gridSize: 128,
        memoryMode: 'compact',
        smfWidth: 16,
        memoryCapacity: OBSERVER_OPTIONS.memoryCapacity,
        vocabulary: vocab
      },
      100
    );
    await session.initialize();
    teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);
    teacher.teachScienceMetrologyFoundation();

    const built = buildScienceCorpora({ full: true });
    const allTerms = new Set<string>();
    for (const r of built.relations) {
      allTerms.add(r.subject);
      if (r.predicate !== 'measured-in') allTerms.add(r.object);
    }
    teacher.growVocabulary([...allTerms], { allowMultiWord: true });
    teacher.ingestRelationBatch({
      relations: built.relations
        .filter((r) => r.negated !== true)
        .map((r) => ({
          subject: r.subject,
          predicate: r.predicate,
          object: r.object,
          source: r.source ?? 'science-ontology',
          origin: 'science' as const,
          strength: 1,
          sourceClasses: ['science-ontology']
        })),
      negations: built.relations
        .filter((r) => r.negated === true)
        .map((r) => ({
          subject: r.subject,
          predicate: r.predicate,
          object: r.object,
          evidence: r.source ?? 'science-ontology'
        })),
      skipped: 0,
      read: built.relations.length
    });
  }, 60_000);

  afterAll(() => {
    session?.dispose();
  });

  test('Gate C.1: >= 95% recall on seeded defects with 100% traceIds/ruleIds/Kirchhoff R_eff blame (0 unbacked critiques)', async () => {
    const tracesBefore = teacher.scienceMemoryTraces().length;
    const relationsBefore = JSON.stringify(teacher.relations());
    const negationsBefore = JSON.stringify(teacher.negationsList());

    let expectedTotal = 0;
    let caughtTotal = 0;
    const missed: string[] = [];

    for (const item of SEEDED_DEFECT_SUITE) {
      const report = await reviewPaperWithTeacher(teacher, item.manuscript);
      const codes = new Set(report.findings.map((f) => f.code));
      for (const exp of item.expectedCodes) {
        expectedTotal += 1;
        if (codes.has(exp)) caughtTotal += 1;
        else missed.push(`${item.id}:${exp} (got: ${[...codes].join(',')})`);
      }

      // 100% proof-trace & Kirchhoff blame path coverage
      expect(report.certificate).toBeDefined();
      expect(report.certificate!.soundnessAudit.unbackedCritiques).toBe(0);
      expect(report.summary.unbackedCritiques).toBe(0);
      for (const f of report.findings) {
        expect(f.ruleIds?.length).toBeGreaterThanOrEqual(1);
        expect(f.traceIds?.length).toBeGreaterThanOrEqual(1);
        expect(f.kirchhoffBlame?.blamePath.length).toBeGreaterThanOrEqual(2);
      }

      // Check rat.dq trace emitted on defect-2
      if (item.id === 'defect-2-rat-dq-table-and-prose') {
        const ratFindings = report.findings.filter((f) => (f.rationalTrace?.length ?? 0) > 0);
        expect(ratFindings.length).toBeGreaterThanOrEqual(2);
      }
    }

    const recall = caughtTotal / expectedTotal;
    expect({ recall, missed }).toMatchObject({ missed: [] });
    expect(recall).toBeGreaterThanOrEqual(0.95);
    expect(teacher.scienceMemoryTraces().length).toBe(tracesBefore);
    expect(JSON.stringify(teacher.relations())).toBe(relationsBefore);
    expect(JSON.stringify(teacher.negationsList())).toBe(negationsBefore);
  });

  test('Gate C.2: 0% novelty-bias false rejection across 5 novel-paradigm derivations (CONJECTURE + Popperian falsifier)', async () => {
    for (const item of NOVEL_PARADIGM_SUITE) {
      const report = await reviewPaperWithTeacher(teacher, item.manuscript);
      expect(report.summary.criticalCount).toBe(0);
      expect(report.summary.verdict).not.toBe('major-errors-detected');
      expect(report.conjectures?.length).toBeGreaterThanOrEqual(1);
      for (const c of report.conjectures ?? []) {
        expect(c.status).toBe('CONJECTURE');
        expect(c.noUnearnedNo).toBe(true);
        expect(c.falsifier.length).toBeGreaterThan(10);
        expect(c.ruleIds).toContain('soundness.no_unearned_no');
        expect(c.traceIds.length).toBeGreaterThanOrEqual(1);
      }
      expect(report.certificate!.soundnessAudit.noveltyFalseRejections).toBe(0);
      expect(report.certificate!.soundnessAudit.unbackedCritiques).toBe(0);
    }
  });

  test('Gate C.3: Author-blind ephemeral overlay invariance & deterministic SHA-256 certificates', async () => {
    const body = `\\title{Invariant Spectral Boundary Theorem}
\\section{Model}
Let $E$ denote energy ($\\mathrm{J}$), $h_0$ denote action ($\\mathrm{J\\cdot s}$), and $f$ denote frequency ($\\mathrm{Hz}$).
\\begin{equation}
E = h_0 f
\\end{equation}
\\begin{conjecture}[Spectral Invariance]
Mode energy scales linearly with frequency, falsified if slope deviates by > 5% at 300 K.
\\end{conjecture}
`;
    const paperA = `\\author{Prof. Famous Laureate\\thanks{Mega Lab}}\n\\affil{Elite Institute}\n\\date{Dec 2026}\n${body}`;
    const paperB = `\\author{Unknown Independent Researcher}\n\\affil{Garage Bench}\n\\date{Jan 2027}\n${body}`;

    const repA1 = await reviewPaperWithTeacher(teacher, paperA);
    const repA2 = await reviewPaperWithTeacher(teacher, paperA);
    const repB = await reviewPaperWithTeacher(teacher, paperB);

    // Strictly deterministic on identical input
    expect(repA1.certificate!.certificateSha256).toBe(repA2.certificate!.certificateSha256);

    // Author-blinded digest & findings are identical regardless of author/affiliation!
    expect(repA1.certificate!.authorBlind.applied).toBe(true);
    expect(repA1.certificate!.manuscriptSha256).not.toBe(repB.certificate!.manuscriptSha256);
    expect(repA1.certificate!.blindedManuscriptSha256).toBe(repB.certificate!.blindedManuscriptSha256);
    expect(repA1.summary.criticalCount).toBe(repB.summary.criticalCount);
    expect(repA1.findings.map((f) => f.code)).toEqual(repB.findings.map((f) => f.code));
  });

  test('Gate C.4 (T-192): Dimensionless domains, summation indices, and LaTeX nomenclature tables resolve with 0 spurious warnings', async () => {
    const mathPaper = `\\title{Simplex Spectral Weights and Discrete Summation Invariants}
\\begin{abstract}
We analyze dimensionless simplex weights and bounded damping parameters.
\\end{abstract}
\\section{Nomenclature}
\\begin{tabular}{lll}
\\toprule
Symbol & Meaning & Unit \\\\
\\midrule
$\\alpha_s$ & Spectral scaling factor & - \\\\
$\\kappa_0$ & Reference conductivity & $\\mathrm{W/(m\\cdot K)}$ \\\\
\\bottomrule
\\end{tabular}
\\section{Theory}
Let $\\mathbf{w} = (w_1, \\dots, w_6) \\in \\Delta^5$, $\\lambda \\in [0, 1]$, and $x \\in \\mathbb{R}$ with $M \\in \\mathbb{N}$.
\\begin{equation}
E_{\\mathrm{norm}} = \\sum_{k=1}^{M} \\alpha_s w_k \\lambda^k + x^2
\\end{equation}
`;
    const report = await reviewPaperWithTeacher(teacher, mathPaper);
    const undefFindings = report.findings.filter((f) => f.code === 'UNDEFINED_EQUATION_SYMBOL');
    expect(undefFindings).toEqual([]);
    expect(report.summary.criticalCount).toBe(0);
    expect(report.summary.verdict).toBe('sound');
  });
});
