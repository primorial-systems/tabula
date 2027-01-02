/**
 * SHARED PURE-CLIENT & SERVER TYPES FOR THE 7-LAYER SCIENTIFIC PAPER REFEREE (Track B).
 *
 * Lives under `src/learning/` (outside `src/teacher/` and `@primorial/tabula-core`)
 * so both the browser UI (`PaperReviewPanel.tsx`, `client.ts`) and server-side
 * referee operators share one exact contract while preserving `architecture.test.ts`.
 */

export type PaperReviewSeverity = 'critical' | 'warning' | 'note';

export type PaperReviewLayer =
  | 'equation-dimensions'
  | 'physical-envelopes'
  | 'table-prose-arithmetic'
  | 'scaling-and-regime'
  | 'holonomy-and-backing'
  | 'reproducibility-controls'
  | 'citation-integrity';

export const PAPER_REVIEW_LAYER_LABELS: Readonly<Record<PaperReviewLayer, string>> = {
  'equation-dimensions': 'Layer 1 · Dimensional Homogeneity & Transcendentals',
  'physical-envelopes': 'Layer 2 · Conservation Ceilings & Material Envelopes',
  'table-prose-arithmetic': 'Layer 3 · Abstract ↔ Prose ↔ Table Arithmetic',
  'scaling-and-regime': 'Layer 4 · Scaling Laws & Π-Group Validity Regimes',
  'holonomy-and-backing': 'Layer 5 · Plaquette Holonomy & Evidence Backing',
  'reproducibility-controls': 'Layer 6 · Experimental Controls & Completeness',
  'citation-integrity': 'Layer 7 · Citation & Bibliography Integrity'
};

export interface KirchhoffBlamePath {
  source: string;
  target: string;
  rEffBefore: number;
  rEffAfter: number;
  deltaREff: number;
  bottleneckEdge: string;
  blamePath: string[];
}

export interface PaperConjectureEntry {
  id: string;
  claim: string;
  section: string;
  line: number;
  status: 'CONJECTURE';
  noUnearnedNo: true;
  falsifier: string;
  regimeScope: string;
  ruleIds: string[];
  traceIds: string[];
  kirchhoffBlame: KirchhoffBlamePath;
}

export interface PaperProofCertificate {
  schemaVersion: 'tabula-paper-certificate.v1';
  deterministic: true;
  certificateSha256: string;
  manuscriptSha256: string;
  blindedManuscriptSha256: string;
  overlaySnapshotSha256: string;
  authorBlind: {
    applied: boolean;
    redactedLines: number;
    strippedFields: string[];
  };
  soundnessAudit: {
    kernel: 'S |- c (no_unearned_no + rat.dq + measured-in + Z2-holonomy + Kirchhoff-R_eff)';
    totalVerdicts: number;
    backedVerdicts: number;
    unbackedCritiques: number;
    conjectureCount: number;
    noveltyFalseRejections: number;
    zeroStoreMutations: boolean;
  };
}

export interface PaperReviewFinding {
  id: string;
  layer: PaperReviewLayer;
  severity: PaperReviewSeverity;
  code: string;
  title: string;
  detail: string;
  suggestion: string;
  section: string;
  line: number;
  snippet?: string;
  expected?: string;
  actual?: string;
  provenanceEdges?: Array<{ subject: string; predicate: string; object: string }>;
  provenanceTraceIds?: string[];
  ruleIds?: string[];
  traceIds?: string[];
  kirchhoffBlame?: KirchhoffBlamePath;
  rationalTrace?: string[];
  entailmentKind?: 'REFUTED' | 'WARN_UNRESOLVED' | 'NOTE';
}

export interface PaperVerifiedCheck {
  layer: PaperReviewLayer;
  target: string;
  line: number;
  detail: string;
  ruleIds?: string[];
  traceIds?: string[];
  kirchhoffBlame?: KirchhoffBlamePath;
}

export interface PaperReviewOptions {
  /** Format hint ('auto' detects LaTeX vs Markdown/plain text). */
  format?: 'auto' | 'latex' | 'markdown' | 'text';
  /** Perform live public arXiv / Crossref metadata lookups on cited DOIs & arXiv IDs. */
  verifyCitationsOnline?: boolean;
  /** Per-request timeout in ms when `verifyCitationsOnline` is enabled. */
  citationTimeoutMs?: number;
  /** Strip author, affiliation, email, and acknowledgment metadata prior to auditing (default true). */
  authorBlind?: boolean;
}

export interface PaperReviewSummary {
  title: string;
  verdict: 'major-errors-detected' | 'minor-revisions-needed' | 'sound';
  sectionsParsed: number;
  symbolsResolved: number;
  equationsParsed: number;
  equationsVerified: number;
  tablesParsed: number;
  claimsExtracted: number;
  citationsChecked: number;
  criticalCount: number;
  warningCount: number;
  noteCount: number;
  verifiedCount: number;
  conjectureCount?: number;
  unbackedCritiques?: number;
  durationMs: number;
}

export interface PaperReviewReport {
  summary: PaperReviewSummary;
  findings: PaperReviewFinding[];
  verified: PaperVerifiedCheck[];
  conjectures?: PaperConjectureEntry[];
  certificate?: PaperProofCertificate;
  markdown: string;
}

/**
 * Built-in open-science demo manuscript containing seeded errors across all 7
 * referee layers so researchers can test the Paper Review UI in one click.
 */
export const DEMO_SEEDED_ERROR_MANUSCRIPT = `\\title{Thermal-Fluid and Mechanical Characterization of Polymer-Coated Microchannel Heat Sinks}

\\begin{abstract}
We report a high-flux microchannel heat sink achieving a thermal efficiency of 92% between a hot reservoir at $T_H = 500\\text{ K}$ and a cold sink at $T_C = 300\\text{ K}$. Across our test matrix, silicon carbide exhibits a 50.0% improvement in specific stiffness over structural steel. Furthermore, polyethylene is a conductor suitable for high-current busbars.
\\end{abstract}

\\section{Introduction}
Microfluidic cooling modules rely on conjugate conduction and internal pipe convection \\cite{incropera2007, ghost2026missing}. Let $q$ denote heat flux ($\\mathrm{W/m^2}$), $\\kappa$ denote thermal conductivity ($\\mathrm{W/(m\\cdot K)}$), $T$ denote temperature ($\\mathrm{K}$), $x$ denote thickness ($\\mathrm{m}$), $E_a$ denote activation energy ($\\mathrm{J}$), and $t$ denote time ($\\mathrm{s}$).

\\section{Governing Equations and Regime Assumptions}
We model transient heat flux by adding a linear conduction gradient to an unnormalized exponential relaxation factor:
\\begin{equation}
q = \\kappa \\frac{\\partial T}{\\partial x} + \\exp(t)
\\end{equation}
For coolant delivery with density $\\rho = 1000\\text{ kg/m}^3$, flow speed $v = 4.5\\text{ m/s}$, hydraulic diameter $D = 20\\text{ mm}$, and dynamic viscosity $\\mu = 0.001\\text{ Pa\\cdot s}$, we assume steady laminar Hagen-Poiseuille flow throughout the channel. Transient die heating with Biot number $Bi = 2.8$ is evaluated using the lumped capacitance model.

\\section{Experimental Materials and Results}
We measured structural and polymeric specimens without recording ambient temperature or replicate sample counts. Unreinforced polyethylene exhibited an elastic modulus of 420 GPa and an isotropic Poisson ratio of 0.72. In contrast to the Abstract, polyethylene is not a conductor and behaves as a dielectric insulator.

| Material | Density (kg/m^3) | Elastic Modulus (GPa) | Specific Stiffness (MN*m/kg) |
| --- | --- | --- | --- |
| Structural steel | 7850 | 200 | 25.48 |
| Aluminum alloy | 2700 | 69 | 25.56 |
| Silicon carbide | 3160 | 410 | 95.00 |

\\section{Conclusion}
Our measurements demonstrate superconducting zero-resistance quantum coherence at room temperature and confirm a 50.0% improvement in specific stiffness of silicon carbide over structural steel.

\\section{References}
\\bibitem{incropera2007} F. P. Incropera et al., Fundamentals of Heat and Mass Transfer, Wiley (2007).
\\bibitem{unused2019} M. F. Ashby, Materials Selection in Mechanical Design, Butterworth-Heinemann (2019).
`;
