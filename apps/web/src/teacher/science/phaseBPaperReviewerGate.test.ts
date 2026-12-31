/**
 * @jest-environment node
 *
 * TRACK B FALSIFICATION GATE (`phaseBPaperReviewerGate.test.ts`):
 *   Evaluates the 7-Layer Sandboxed Scientific Paper Referee across a
 *   14-manuscript benchmark (10 seeded-error physics & materials papers +
 *   4 clean gold-standard papers) plus live HTTP `POST /api/review-paper`:
 *     1. >= 90% recall across all seeded dimensional, transcendental,
 *        conservation/Carnot, material-envelope, table-arithmetic, Pi-group
 *        regime, Popperian scaling, Z_2 holonomy, control, and citation defects.
 *     2. 0% critical false-positive rate (0 critical findings) across all 4
 *        clean gold-standard manuscripts.
 *     3. 0 persistent memory / ontology mutations after reviewing all 10
 *        flawed manuscripts (strict epistemic sandbox isolation).
 */
import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScienceCorpora } from '../../cli/fetch-science';
import { DEMO_SEEDED_ERROR_MANUSCRIPT } from '../../learning/paperReviewTypes';
import { OBSERVER_OPTIONS } from '../../observer/options';
import { ObserverSession } from '../../observer/engine';
import { ServerSession } from '../../server/ServerSession';
import { startHttpServer } from '../../server/http';
import { TeacherAgent } from '../TeacherAgent';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { DECK_1000 } from '../decks';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { reviewPaperWithTeacher } from './paperReviewer';

interface SeededDefectExpectation {
  code: string;
  minLine?: number;
  maxLine?: number;
}

interface SeededManuscriptCase {
  id: string;
  manuscript: string;
  expectedDefects: SeededDefectExpectation[];
}

const SEEDED_ERROR_MANUSCRIPTS: readonly SeededManuscriptCase[] = [
  {
    id: 'err-1-fourier-transcendental',
    manuscript: `\\title{Anomalous Transient Heat Flux in Copper Plates}
\\section{Governing Equations}
Let $q$ denote heat flux ($\\mathrm{W/m^2}$), $\\kappa$ denote thermal conductivity ($\\mathrm{W/(m\\cdot K)}$), $T$ denote temperature ($\\mathrm{K}$), $x$ denote thickness ($\\mathrm{m}$), and $t$ denote time ($\\mathrm{s}$).
\\begin{equation}
q = \\frac{\\kappa T}{x^2} + \\exp(t)
\\end{equation}
`,
    expectedDefects: [{ code: 'EQ_TRANSCENDENTAL_DIM' }, { code: 'EQ_DIM_MISMATCH' }]
  },
  {
    id: 'err-2-arrhenius-inner-sum',
    manuscript: `\\title{Diffusion Kinetics in Polycrystalline Alumina}
\\section{Model}
Let $D$ denote diffusivity ($\\mathrm{m^2/s}$), $D_0$ denote prefactor ($\\mathrm{m^2/s}$), $E_a$ denote activation energy ($\\mathrm{J}$), and $T$ denote temperature ($\\mathrm{K}$).
\\begin{equation}
D = D_0 \\exp\\left( \\frac{E_a + T}{k_B T} \\right)
\\end{equation}
`,
    expectedDefects: [{ code: 'EQ_TRANSCENDENTAL_INNER_MISMATCH' }]
  },
  {
    id: 'err-3-carnot-and-superluminal',
    manuscript: `# High-Efficiency Thermionic Conversion Cycle
## Abstract
Operating between a hot emitter at $T_H = 500\\text{ K}$ and a cold collector at $T_C = 300\\text{ K}$, our cycle achieves a thermal efficiency of 85%.
## Results
Carrier drift velocity reaches 3.4e8 m/s at T = 300 K ± 1 K (N = 6).
`,
    expectedDefects: [{ code: 'CARNOT_BOUND_VIOLATION' }, { code: 'RELATIVISTIC_SPEED_VIOLATION' }]
  },
  {
    id: 'err-4-polymer-poisson-negative-k',
    manuscript: `\\title{Mechanical and Thermal Testing of Polyethylene Liners}
\\section{Results}
At 298 K (N = 5), unreinforced polyethylene exhibited an elastic modulus of 420 GPa, an isotropic Poisson ratio of 0.72, and a thermal conductivity of -4.2 W/(m*K).
`,
    expectedDefects: [
      { code: 'MATERIAL_ENVELOPE_OUTLIER' },
      { code: 'ISOTROPIC_POISSON_BOUND' },
      { code: 'NEGATIVE_PHYSICAL_PROPERTY' }
    ]
  },
  {
    id: 'err-5-markdown-table-derived-and-pct',
    manuscript: `# Specific Stiffness Benchmark of Structural Ceramics
## Abstract
Silicon carbide achieves a 50.0% improvement in specific stiffness over structural steel.
## Results
All tests were performed at 298 K (N = 5, ± 1%).

| Material | Density (kg/m^3) | Elastic Modulus (GPa) | Specific Stiffness (MN*m/kg) |
| --- | --- | --- | --- |
| Structural steel | 7850 | 200 | 25.48 |
| Silicon carbide | 3160 | 410 | 95.00 |
`,
    expectedDefects: [{ code: 'TABLE_DERIVED_ARITHMETIC_ERROR' }, { code: 'PROSE_TABLE_PCT_MISMATCH' }]
  },
  {
    id: 'err-6-latex-tabular-power-and-mean',
    manuscript: `\\title{DC Resistive Heater Power Calibration}
\\section{Results}
Measurements were recorded at 296 K with N = 4 replicates.
\\begin{tabular}{lccc}
\\toprule
Channel & Voltage (V) & Current (A) & Power (W) \\\\
\\midrule
Ch-1 & 10.0 & 2.0 & 20.0 \\\\
Ch-2 & 15.0 & 3.0 & 45.0 \\\\
Ch-3 & 20.0 & 4.0 & 110.0 \\\\
Mean & 15.0 & 3.0 & 40.0 \\\\
\\bottomrule
\\end{tabular}
`,
    expectedDefects: [{ code: 'TABLE_DERIVED_ARITHMETIC_ERROR' }, { code: 'TABLE_MEAN_MISMATCH' }]
  },
  {
    id: 'err-7-reynolds-biot-mach-extrapolation',
    manuscript: `\\title{Thermo-Fluid Transport in High-Speed Nozzles}
\\section{Governing Regime Models}
With water density $\\rho = 1000\\text{ kg/m}^3$, flow speed $v = 4.5\\text{ m/s}$, diameter $D = 20\\text{ mm}$, and viscosity $\\mu = 0.001\\text{ Pa\\cdot s}$, we compute pressure drop via laminar Hagen-Poiseuille flow.
Wall heating at Biot number $Bi = 2.8$ is solved with the lumped capacitance model.
Gas expansion at Mach number $Ma = 0.85$ is modeled using incompressible Bernoulli flow.
`,
    expectedDefects: [{ code: 'REGIME_EXTRAPOLATION_VIOLATION' }]
  },
  {
    id: 'err-8-popperian-table-scaling-mismatch',
    manuscript: `# Dynamic Drag Scaling in Wind-Tunnel Spheres
## Results
Measured at 295 K (N = 8). Across Table 1, drag force scales linearly with flow speed.

| Speed (m/s) | Drag Force (N) |
| --- | --- |
| 1 | 3.0 ± 0.1 |
| 2 | 12.0 ± 0.2 |
| 3 | 27.0 ± 0.3 |
| 4 | 48.0 ± 0.4 |
`,
    expectedDefects: [{ code: 'TABLE_SCALING_EXPONENT_MISMATCH' }]
  },
  {
    id: 'err-9-holonomy-and-unbacked-conclusion',
    manuscript: `\\title{Dielectric and Conductive Polymer Characterization}
\\begin{abstract}
Polyethylene is a conductor. Alumina is a metal.
\\end{abstract}
\\section{Results}
At 298 K (N = 5), polyethylene is not a conductor.
\\section{Conclusion}
Our measurements demonstrate room-temperature nuclear fusion and superconductivity in bulk polyethylene.
`,
    expectedDefects: [
      { code: 'INTERNAL_SECTION_CONTRADICTION' },
      { code: 'ONTOLOGY_DISJOINTNESS_CONFLICT' },
      { code: 'UNBACKED_CONCLUSION_CLAIM' }
    ]
  },
  {
    id: 'err-10-citations-and-missing-controls',
    manuscript: `\\title{Sintered Ceramic Flexural Characterization}
\\begin{abstract}
Our sintered batch achieves a 38% improvement in flexural strength over baseline samples.
\\end{abstract}
\\section{Introduction}
Prior studies investigated oxide sintering \\cite{coblenz1980, missingRef2026}.
\\section{Results}
| Specimen | Density (kg/m^3) | Yield Strength (MPa) |
| --- | --- | --- |
| Batch-A | 3920 | 310 |
| Batch-B | 3950 | 340 |
\\section{References}
\\bibitem{coblenz1980} W. S. Coblenz, Sintering of Alumina, J. Am. Ceram. Soc. (1980).
\\bibitem{orphan2021} J. Doe, Unused Ceramic Monograph (2021).
`,
    expectedDefects: [
      { code: 'CITATION_DANGLING_KEY' },
      { code: 'CITATION_UNCITED_REFERENCE' },
      { code: 'RELATIVE_CLAIM_WITHOUT_SI_BASELINE' },
      { code: 'MISSING_MEASUREMENT_UNCERTAINTY' },
      { code: 'MISSING_AMBIENT_TEMPERATURE' }
    ]
  }
];

const CLEAN_GOLD_STANDARD_MANUSCRIPTS: ReadonlyArray<{ id: string; manuscript: string }> = [
  {
    id: 'clean-1-hooke-elastic-bar',
    manuscript: `\\title{Uniaxial Thermo-Elastic Verification of Structural Steel Tie-Rods}
\\begin{abstract}
We verify uniaxial linear Hooke elasticity in structural steel tie-rods below yield at 298 K.
\\end{abstract}
\\section{Introduction}
Linear elasticity governs small-strain structural deflection \\cite{timoshenko1970}. Let $\\sigma$ denote tensile stress ($\\mathrm{Pa}$), $E$ denote elastic modulus ($\\mathrm{Pa}$), and $\\varepsilon$ denote axial strain ($1$).
\\section{Governing Equations}
Within the elastic regime at applied stress $\\sigma = 180\\text{ MPa}$, axial stress satisfies:
\\begin{equation}
\\sigma = E \\varepsilon
\\end{equation}
\\section{Results}
Structural steel is an alloy. Tested at 298 K (N = 6 replicates), structural steel exhibited an elastic modulus of 200 ± 4 GPa and an isotropic Poisson ratio of 0.29 ± 0.01.
\\section{Conclusion}
Linear elastic stress-strain proportionality was confirmed in structural steel at 298 K.
\\section{References}
\\bibitem{timoshenko1970} S. P. Timoshenko and J. N. Goodier, Theory of Elasticity, McGraw-Hill (1970).
`
  },
  {
    id: 'clean-2-fourier-lumped-cooling',
    manuscript: `# Transient Lumped-Capacitance Cooling of Copper Blocks
## Abstract
We measure convective cooling of high-conductivity copper blocks at 300 K and confirm an auxiliary Carnot-compliant heat recovery thermal efficiency of 28.0% between $T_H = 600\\text{ K}$ and $T_C = 300\\text{ K}$.
## Governing Equations
Heat transfer analysis follows standard continuum conduction [1]. Let $q$ denote heat flux (W/m^2), $\\kappa$ denote thermal conductivity (W/(m*K)), $T$ denote temperature (K), $T_0$ denote initial temperature difference (K), $x$ denote coordinate (m), $t$ denote time (s), and $\\tau$ denote relaxation time (s).
$$q = \\kappa \\frac{\\partial T}{\\partial x}$$
For Biot number $Bi = 0.02$, we apply the lumped capacitance model:
$$T = T_0 \\exp(-t / \\tau)$$
## Results
Copper is a metal. Measured at 300 K (N = 5), copper exhibited a thermal conductivity of 398 ± 5 W/(m*K).
## References
1. F. P. Incropera, Fundamentals of Heat and Mass Transfer, Wiley (2007).
`
  },
  {
    id: 'clean-3-laminar-microfluidic-poiseuille',
    manuscript: `\\title{Laminar Pressure-Driven Flow in Fused-Silica Microchannels}
\\section{Methods}
Microfluidic transport in fused silica capillaries was characterized at 295 K (N = 10) \\cite{bruus2008}. For liquid water with density $\\rho = 997\\text{ kg/m}^3$, mean speed $v = 0.10\\text{ m/s}$, hydraulic diameter $D = 0.5\\text{ mm}$, and dynamic viscosity $\\mu = 0.001\\text{ Pa\\cdot s}$, flow remains laminar and follows Hagen-Poiseuille law.
\\section{Results}
Fused silica is an amorphous solid. Fused silica is not a conductor. Across Table 1 at 295 K, electrical pump power scales linearly with drive current at fixed voltage.
\\begin{tabular}{lccc}
\\toprule
Run & Voltage (V) & Current (A) & Power (W) \\\\
\\midrule
R1 & 5.0 & 0.10 ± 0.01 & 0.50 ± 0.05 \\\\
R2 & 5.0 & 0.20 ± 0.01 & 1.00 ± 0.05 \\\\
R3 & 5.0 & 0.30 ± 0.01 & 1.50 ± 0.05 \\\\
R4 & 5.0 & 0.40 ± 0.01 & 2.00 ± 0.05 \\\\
\\bottomrule
\\end{tabular}
\\section{References}
\\bibitem{bruus2008} H. Bruus, Theoretical Microfluidics, Oxford University Press (2008).
`
  },
  {
    id: 'clean-4-ceramic-ashby-comparison',
    manuscript: `# Specific Stiffness Comparison of Silicon Carbide and Structural Steel Mirrors
## Abstract
Silicon carbide achieves a 409.3% improvement in specific stiffness over structural steel for lightweight optical benches [1, 2].
## Results
Specimens were tested by ultrasonic pulse-echo at 298 K (N = 6). Silicon carbide is a ceramic. Structural steel is an alloy.

| Material | Density (kg/m^3) | Elastic Modulus (GPa) | Specific Stiffness (MN*m/kg) |
| --- | --- | --- | --- |
| Structural steel | 7850 ± 15 | 200 ± 3 | 25.48 ± 0.40 |
| Silicon carbide | 3160 ± 10 | 410 ± 5 | 129.75 ± 1.60 |

## Conclusion
Silicon carbide delivers a 409.3% improvement in specific stiffness over structural steel at 298 K.
## References
1. M. F. Ashby, Materials Selection in Mechanical Design, Butterworth-Heinemann (2019).
2. W. D. Callister, Materials Science and Engineering, Wiley (2020).
`
  }
];

describe('Track B Falsification Gate — 7-Layer Sandboxed Scientific Paper Referee', () => {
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

  test('Gate B.1 & B.3: >= 90% seeded-error recall across 10 flawed manuscripts AND 0 persistent store mutations', async () => {
    const tracesBefore = teacher.scienceMemoryTraces().length;
    const relationsBefore = JSON.stringify(teacher.relations());
    const negationsBefore = JSON.stringify(teacher.negationsList());

    let totalSeeded = 0;
    let totalCaught = 0;
    const missed: string[] = [];

    for (const item of SEEDED_ERROR_MANUSCRIPTS) {
      const report = await reviewPaperWithTeacher(teacher, item.manuscript);
      const codes = new Set(report.findings.map((f) => f.code));
      for (const exp of item.expectedDefects) {
        totalSeeded += 1;
        if (codes.has(exp.code)) {
          totalCaught += 1;
        } else {
          missed.push(`${item.id}:${exp.code} (got: ${[...codes].join(',')})`);
        }
      }
      expect(report.markdown).toContain('# Tabula Scientific Referee Report:');
    }

    // Also audit the UI's built-in 7-layer demo manuscript
    const demoReport = await reviewPaperWithTeacher(teacher, DEMO_SEEDED_ERROR_MANUSCRIPT);
    expect(demoReport.summary.verdict).toBe('major-errors-detected');
    expect(demoReport.summary.criticalCount).toBeGreaterThanOrEqual(10);

    // Gate B.1: >= 90% recall across all seeded errors across all 7 layers
    const recall = totalCaught / Math.max(1, totalSeeded);
    expect({ recall, missed }).toMatchObject({ missed: [] });
    expect(recall).toBeGreaterThanOrEqual(0.9);

    // Gate B.3: STRICT zero persistent memory / ontology pollution
    expect(teacher.scienceMemoryTraces().length).toBe(tracesBefore);
    expect(JSON.stringify(teacher.relations())).toBe(relationsBefore);
    expect(JSON.stringify(teacher.negationsList())).toBe(negationsBefore);
  });

  test('Gate B.2: 0% critical false-alarm rate across 4 clean gold-standard physics & materials manuscripts', async () => {
    for (const clean of CLEAN_GOLD_STANDARD_MANUSCRIPTS) {
      const report = await reviewPaperWithTeacher(teacher, clean.manuscript);
      const criticalFindings = report.findings.filter((f) => f.severity === 'critical');
      expect({ id: clean.id, criticalFindings }).toEqual({
        id: clean.id,
        criticalFindings: []
      });
      expect(report.summary.criticalCount).toBe(0);
      expect(report.summary.verifiedCount).toBeGreaterThanOrEqual(1);
    }
  });

  test('Gate B.4: end-to-end HTTP POST /api/review-paper route returns full 7-layer report without mutating server store', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'tabula-paper-http-'));
    const server = new ServerSession({
      dataDir: tmpDir,
      words: 12,
      conversation: false,
      train: false,
      tickImmediately: false,
      autosaveMs: 600_000
    });
    await server.boot();
    server.teacher?.teachScienceMetrologyFoundation();
    const http = startHttpServer(server, 0, '127.0.0.1');
    try {
      await new Promise<void>((resolveReady) => {
        if (http.listening) resolveReady();
        else http.once('listening', () => resolveReady());
      });
      const addr = http.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      const beforeCount = server.state().tracesInModel;

      const resp = await fetch(`http://127.0.0.1:${port}/api/review-paper`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ manuscript: DEMO_SEEDED_ERROR_MANUSCRIPT })
      });
      expect(resp.status).toBe(200);
      const body = (await resp.json()) as {
        report: { summary: { verdict: string; criticalCount: number }; findings: Array<{ code: string }> };
      };
      expect(body.report.summary.verdict).toBe('major-errors-detected');
      expect(body.report.summary.criticalCount).toBeGreaterThanOrEqual(8);
      expect(server.state().tracesInModel).toBe(beforeCount);
    } finally {
      await new Promise<void>((r) => http.close(() => r()));
      await server.shutdown();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);
});
