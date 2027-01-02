/**
 * PHASE B3 — EPISTEMIC HOLONOMY, EXPERIMENTAL CONTROLS & CITATION AUDITORS (Layers 5–7).
 *
 *   Layer 5 (`holonomy-and-backing`): Ephemeral sandboxed Z_2 plaquette holonomy
 *           (`detectPlaquetteHolonomyConflicts` + `detectConflicts`), causal-cycle
 *           detection, and unbacked strong Conclusion claims — with ZERO mutation
 *           of Tabula's persistent `TeacherAgent` memory or relation graph.
 *   Layer 6 (`reproducibility-controls`): Missing absolute SI baselines for `%`
 *           claims, missing uncertainties/replicates or ambient temperature on
 *           experimental tables, and undefined equation symbols.
 *   Layer 7 (`citation-integrity`): Dangling `\cite{...}` / `[n]` keys, uncited
 *           bibliography items, and opt-in live arXiv / Crossref DOI verification.
 */

import { get as httpsGet } from 'node:https';
import { ALL_ENGINEERING_MATERIALS } from '../../curriculum/materialsCatalog';
import { STEM_TERM_SHAPE } from '../../curriculum/types';
import type {
  PaperConjectureEntry,
  PaperReviewFinding,
  PaperReviewOptions,
  PaperVerifiedCheck
} from '../../learning/paperReviewTypes';
import { detectConflicts } from '../contradictions';
import { detectPlaquetteHolonomyConflicts } from '../plaquetteHolonomy';
import { readText } from '../reading';
import type { Negation, Relation } from '../relations';
import type { ParsedManuscript } from './paperParser';
import type { PaperAuditorContext, QuantitativeAuditOutput } from './paperQuantitativeAuditor';

const SANDBOX_CORE_STEM_TERMS: readonly string[] = [
  'conductor',
  'insulator',
  'dielectric',
  'semiconductor',
  'superconductor',
  'metal',
  'alloy',
  'ceramic',
  'polymer',
  'elastomer',
  'foam',
  'composite material',
  'amorphous solid',
  'crystal lattice',
  'liquid',
  'gas',
  'sound',
  'wave',
  'light',
  'vacuum',
  'matter',
  'conduction',
  'convection',
  'radiation',
  'dislocation',
  'plastic deformation',
  'ferromagnetic',
  'ductile',
  'brittle',
  'transparent'
];

function parseSourceLine(sourceTag: string | undefined, fallback = 1): { section: string; line: number } {
  if (typeof sourceTag === 'string') {
    const m = /^paper:([^:]+):L(\d+)$/.exec(sourceTag);
    if (m !== null) {
      return { section: m[1], line: Number(m[2]) || fallback };
    }
  }
  return { section: 'Manuscript', line: fallback };
}

// ── Layer 5: Sandboxed Plaquette Holonomy & Unbacked Conclusion Auditor ────

function auditHolonomyAndBackingLayer5(
  parsed: ParsedManuscript,
  context: PaperAuditorContext,
  findings: PaperReviewFinding[],
  verified: PaperVerifiedCheck[]
): void {
  const sandboxVocab = new Set<string>(context.vocabulary);
  for (const w of SANDBOX_CORE_STEM_TERMS) sandboxVocab.add(w);
  for (const m of ALL_ENGINEERING_MATERIALS) {
    sandboxVocab.add(m.name);
    sandboxVocab.add(m.family);
    for (const p of m.properties) sandboxVocab.add(p);
  }

  const paperRelations: Relation[] = [];
  const paperNegations: Negation[] = [];
  const paperNegLines = new Map<string, { section: string; line: number; sentence: string }>();

  for (const sec of parsed.sections) {
    if (sec.kind === 'references') continue;
    for (const { line, text } of sec.lines) {
      if (text.trim().length === 0 || text.trim().startsWith('|') || text.trim().startsWith('\\')) continue;
      const sourceTag = `paper:${sec.heading}:L${line}`;
      const normalizedProse = text
        .replace(
          /(?:^|(?<=[.!?]\s+))(?:Furthermore|Moreover|However|Therefore|Consequently|Specifically|Notably|In\s+contrast(?:\s+to\s+[^,]{1,35})?|Additionally),\s+/gi,
          ''
        )
        .replace(/(?:^|(?<=[.!?]\s+))(?:At|Under|In|For|Across)\s+[^,]{1,42},\s+/gi, '')
        .trim();
      const extracted = readText(normalizedProse, { vocabulary: sandboxVocab, source: sourceTag });
      for (const rel of extracted.relations) {
        paperRelations.push({
          ...rel,
          source: sourceTag,
          origin: 'reading',
          strength: 1.0,
          sourceClasses: ['reading']
        });
      }
      for (const neg of extracted.negations) {
        const key = `${neg.subject}\0${neg.predicate}\0${neg.object}`;
        paperNegations.push({
          subject: neg.subject,
          predicate: neg.predicate,
          object: neg.object,
          origin: 'taught',
          evidence: `${sourceTag}: "${neg.sentence}"`
        });
        paperNegLines.set(key, { section: sec.heading, line, sentence: neg.sentence });
      }

      // Academic prose copular/capability clause extractor for multi-clause sentences
      // e.g. "polyethylene is a conductor suitable for..." / "polyethylene is not a conductor and..."
      for (const sent of normalizedProse.split(/(?<=[.!?])\s+/)) {
        const copular =
          /^([A-Za-z][A-Za-z0-9\s-]{1,34}?)\s+is\s+(not\s+)?(?:an?\s+)?([a-z][a-z\s-]{2,26}?)(?=\s+(?:suitable|used|capable|that|which|and|with|for|in|at|under)\b|[.,;!?]|$)/i.exec(
            sent.trim()
          );
        if (copular !== null) {
          const subj = copular[1].trim().toLowerCase();
          const isNeg = copular[2] !== undefined;
          const obj = copular[3].trim().toLowerCase();
          if (STEM_TERM_SHAPE.test(subj) && STEM_TERM_SHAPE.test(obj) && subj !== obj) {
            if (isNeg) {
              const key = `${subj}\0is-a\0${obj}`;
              if (!paperNegLines.has(key)) {
                paperNegations.push({
                  subject: subj,
                  predicate: 'is-a',
                  object: obj,
                  origin: 'taught',
                  evidence: `${sourceTag}: "${sent.trim()}"`
                });
                paperNegLines.set(key, { section: sec.heading, line, sentence: sent.trim() });
              }
            } else {
              paperRelations.push({
                subject: subj,
                predicate: 'is-a',
                object: obj,
                source: sourceTag,
                origin: 'reading',
                strength: 1.0,
                sourceClasses: ['reading']
              });
            }
          }
        }
      }
    }
  }

  const seenHolonomy = new Set<string>();

  // 5A-1. Internal section-to-section & multi-hop contradictions within the manuscript itself
  const internalDirect = detectConflicts(paperRelations, paperNegations);
  for (const c of internalDirect) {
    const posLoc = parseSourceLine(c.positive.source, 1);
    const negKey = `${c.negative.holder}\0${c.predicate}\0${c.object}`;
    const negLoc = paperNegLines.get(negKey);
    const dedupe = `internal:${c.subject}:${c.predicate}:${c.object}`;
    if (seenHolonomy.has(dedupe)) continue;
    seenHolonomy.add(dedupe);
    findings.push({
      id: `L5-internal-conflict-${findings.length + 1}`,
      layer: 'holonomy-and-backing',
      severity: 'critical',
      code: 'INTERNAL_SECTION_CONTRADICTION',
      title: `Self-contradiction in manuscript: "${c.subject} ${c.predicate} ${c.object}" asserted and negated`,
      detail: `${posLoc.section} (line ${posLoc.line}) entails "${c.subject} ${c.predicate} ${c.object}", which directly collides with ${negLoc ? `${negLoc.section} (line ${negLoc.line})` : c.negative.evidence}.`,
      suggestion: 'Resolve the conflicting ontological/property assertions across sections so the manuscript maintains a consistent physical model.',
      section: negLoc?.section ?? posLoc.section,
      line: negLoc?.line ?? posLoc.line,
      snippet: negLoc?.sentence
    });
  }

  const internalVortices = detectPlaquetteHolonomyConflicts(paperRelations, paperNegations);
  for (const v of internalVortices) {
    const dedupe = `internal-vortex:${v.subject}:${v.predicate}:${v.object}`;
    if (seenHolonomy.has(dedupe) || seenHolonomy.has(`internal:${v.subject}:${v.predicate}:${v.object}`)) continue;
    seenHolonomy.add(dedupe);
    const loc = parseSourceLine(v.positive.source, 1);
    findings.push({
      id: `L5-internal-holonomy-${findings.length + 1}`,
      layer: 'holonomy-and-backing',
      severity: 'critical',
      code: 'PLAQUETTE_HOLONOMY_VORTEX',
      title: `Z_2 plaquette holonomy contradiction (${v.vortexKind}) on "${v.subject}"`,
      detail: `Closed relational cycle [${v.cycleEdges.map((e) => `${e.subject} ${e.predicate} ${e.object}`).join(' -> ')}] has frustrated holonomy -1.`,
      suggestion: 'Break the inconsistent taxonomic or antonym cycle.',
      section: loc.section,
      line: loc.line,
      provenanceEdges: v.cycleEdges
    });
  }

  // 5A-2. Manuscript claims vs. Tabula's corroborated scientific ontology & disjointness axioms
  if (paperRelations.length > 0 || paperNegations.length > 0) {
    const baseScienceRelations = context.relations.filter(
      (r) => r.origin === 'science' || (r.sourceClasses?.includes('science-ontology') ?? false)
    );
    const combinedRelations = [...baseScienceRelations, ...paperRelations];
    const combinedNegations = [...context.negations, ...paperNegations];

    const ontologyConflicts = detectConflicts(combinedRelations, combinedNegations);
    for (const c of ontologyConflicts) {
      const posIsPaper = typeof c.positive.source === 'string' && c.positive.source.startsWith('paper:');
      const negIsPaper = c.negative.evidence.startsWith('paper:');
      if (!posIsPaper && !negIsPaper) continue;
      // Skip if both were paper-internal (already reported above)
      if (posIsPaper && negIsPaper) continue;

      const dedupe = `ont:${c.subject}:${c.predicate}:${c.object}`;
      if (seenHolonomy.has(dedupe) || seenHolonomy.has(`internal:${c.subject}:${c.predicate}:${c.object}`)) continue;
      seenHolonomy.add(dedupe);

      const loc = posIsPaper
        ? parseSourceLine(c.positive.source, 1)
        : (paperNegLines.get(`${c.negative.holder}\0${c.predicate}\0${c.object}`) ?? { section: 'Manuscript', line: 1 });
      findings.push({
        id: `L5-ontology-conflict-${findings.length + 1}`,
        layer: 'holonomy-and-backing',
        severity: 'critical',
        code: 'ONTOLOGY_DISJOINTNESS_CONFLICT',
        title: `Manuscript claim "${c.subject} ${c.predicate} ${c.object}" contradicts established physics/materials taxonomy`,
        detail: posIsPaper
          ? `${loc.section} (line ${loc.line}) asserts "${c.subject} ${c.predicate} ${c.object}", which violates established disjointness/negation (${c.negative.holder} not-${c.predicate} ${c.object}; ${c.negative.evidence}).`
          : `${loc.section} (line ${loc.line}) denies "${c.subject} ${c.predicate} ${c.object}", contradicting corroborated scientific ontology (${c.positive.holder} ${c.predicate} ${c.object}).`,
        suggestion: 'Verify material classification and physical capability claims against reference handbook definitions.',
        section: loc.section,
        line: loc.line,
        provenanceEdges: [{ subject: c.subject, predicate: c.predicate, object: c.object }]
      });
    }

    const combinedVortices = detectPlaquetteHolonomyConflicts(combinedRelations, combinedNegations);
    for (const v of combinedVortices) {
      const posIsPaper = typeof v.positive.source === 'string' && v.positive.source.startsWith('paper:');
      if (!posIsPaper) continue;
      const dedupe = `ont:${v.subject}:${v.predicate}:${v.object}`;
      if (seenHolonomy.has(dedupe) || seenHolonomy.has(`internal:${v.subject}:${v.predicate}:${v.object}`)) continue;
      seenHolonomy.add(dedupe);
      const loc = parseSourceLine(v.positive.source, 1);
      findings.push({
        id: `L5-ontology-vortex-${findings.length + 1}`,
        layer: 'holonomy-and-backing',
        severity: 'critical',
        code: 'ONTOLOGY_HOLONOMY_CONFLICT',
        title: `Holonomy conflict (${v.vortexKind}) between manuscript claim on "${v.subject}" and STEM ontology`,
        detail: `Cycle [${v.cycleEdges.map((e) => `${e.subject} ${e.predicate} ${e.object}`).join(' -> ')}] yields signed holonomy -1 against corroborated science relations.`,
        suggestion: 'Inspect taxonomic classification and property inheritance.',
        section: loc.section,
        line: loc.line,
        provenanceEdges: v.cycleEdges
      });
    }
  }

  // 5B. Directed Causal & Premise Cycles (`A -> B -> ... -> A`, k >= 2)
  const premiseAdj = new Map<string, Array<{ to: string; predicate: string; line: number; section: string; sentence: string }>>();
  const addPremiseEdge = (from: string, predicate: string, to: string, line: number, section: string, sentence: string): void => {
    const list = premiseAdj.get(from) ?? [];
    if (!list.some((e) => e.to === to && e.predicate === predicate)) {
      list.push({ to, predicate, line, section, sentence });
      premiseAdj.set(from, list);
    }
  };
  for (const r of paperRelations) {
    if (r.predicate === 'causes' || r.predicate === 'requires') {
      const loc = parseSourceLine(r.source, 1);
      addPremiseEdge(r.subject, r.predicate, r.object, loc.line, loc.section, `${r.subject} ${r.predicate} ${r.object}`);
    }
  }
  for (const pe of parsed.premiseEdges) {
    addPremiseEdge(pe.from, pe.predicate, pe.to, pe.line, pe.section, pe.sentence);
  }

  // Canonical DFS cycle finder over directed premise graph (catches 2-cycles and k>=3 circular derivations)
  const reportedCycles = new Set<string>();
  const allPremiseNodes = [...premiseAdj.keys()].sort();
  for (const start of allPremiseNodes) {
    const stack: Array<{ node: string; path: Array<{ from: string; predicate: string; to: string; line: number; section: string; sentence: string }> }> = [
      { node: start, path: [] }
    ];
    const visitedInSearch = new Set<string>();
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const edges = premiseAdj.get(cur.node) ?? [];
      for (const edge of edges) {
        const nextStep = { from: cur.node, predicate: edge.predicate, to: edge.to, line: edge.line, section: edge.section, sentence: edge.sentence };
        const nextPath = [...cur.path, nextStep];
        if (edge.to === start && nextPath.length >= 2) {
          const cycleNodes = nextPath.map((s) => s.from).sort();
          const sig = cycleNodes.join('|');
          if (!reportedCycles.has(sig)) {
            reportedCycles.add(sig);
            const hasMixedOrLong = nextPath.length >= 3 || nextPath.some((s) => s.predicate === 'assumes' || s.predicate === 'requires' || s.predicate === 'implies');
            findings.push({
              id: `L5-premise-cycle-${reportedCycles.size}`,
              layer: 'holonomy-and-backing',
              severity: hasMixedOrLong ? 'critical' : 'warning',
              code: hasMixedOrLong ? 'PREMISE_CYCLE_DETECTED' : 'UNDECLARED_CAUSAL_CYCLE',
              title: `Circular premise/causal dependency loop (${nextPath.length} hops): ${nextPath.map((s) => s.from).join(' -> ')} -> ${start}`,
              detail: `Manuscript contains a closed premise cycle [${nextPath.map((s) => `"${s.from}" -${s.predicate}-> "${s.to}"`).join('; ')}] without grounding an independent base axiom or boundary condition.`,
              suggestion: 'Break the circular dependency by grounding one node in an independent conservation law, boundary condition, or empirical measurement.',
              section: edge.section,
              line: edge.line,
              snippet: edge.sentence,
              ruleIds: ['holonomy.premise_cycle', 'kirchhoff.r_eff_localization'],
              provenanceEdges: nextPath.map((s) => ({ subject: s.from, predicate: s.predicate, object: s.to }))
            });
          }
          continue;
        }
        if (nextPath.length < 6 && !visitedInSearch.has(edge.to) && edge.to > start) {
          visitedInSearch.add(edge.to);
          stack.push({ node: edge.to, path: nextPath });
        }
      }
    }
  }

  // 5C. Unbacked Strong Conclusion Claims (phenomena claimed as demonstrated in Conclusion but absent from Body)
  const conclusionSections = parsed.sections.filter((s) => s.kind === 'conclusion');
  const bodySections = parsed.sections.filter(
    (s) => s.kind !== 'conclusion' && s.kind !== 'abstract' && s.kind !== 'references'
  );
  if (conclusionSections.length > 0 && bodySections.length > 0) {
    const bodyTextLower = bodySections.map((s) => s.text).join('\n').toLowerCase();
    const EXTRAORDINARY_PHENOMENA: readonly string[] = [
      'superconducting',
      'superconductivity',
      'zero-resistance',
      'quantum coherence',
      'ferromagnetism',
      'piezoelectric',
      'nuclear fusion',
      'ballistic transport',
      'topological protection',
      'superfluid'
    ];

    for (const cSec of conclusionSections) {
      for (const { line, text } of cSec.lines) {
        if (
          !/\b(?:our\s+(?:measurements?|results?|experiments?|data|study)\s+(?:demonstrates?|proves?|confirms?|establishes?)|we\s+(?:have\s+)?(?:demonstrated|proved|established|confirmed))\b/i.test(
            text
          )
        ) {
          continue;
        }
        const lower = text.toLowerCase();
        const unbackedTerms = EXTRAORDINARY_PHENOMENA.filter(
          (term) => lower.includes(term) && !bodyTextLower.includes(term)
        );
        if (unbackedTerms.length > 0) {
          findings.push({
            id: `L5-unbacked-conclusion-L${line}`,
            layer: 'holonomy-and-backing',
            severity: 'critical',
            code: 'UNBACKED_CONCLUSION_CLAIM',
            title: `Conclusion claims empirical demonstration of "${unbackedTerms.join(', ')}" with zero supporting Results`,
            detail: `Conclusion (line ${line}) asserts experimental demonstration of ${unbackedTerms.map((t) => `"${t}"`).join(', ')}, which never appears in Methods, Governing Equations, Tables, or Results.`,
            suggestion: 'Remove unsupported claims from the Conclusion or provide corresponding experimental measurements and protocols in Results.',
            section: cSec.heading,
            line,
            snippet: text.trim()
          });
        }
      }
    }
  }

  if (paperRelations.length > 0 && seenHolonomy.size === 0) {
    verified.push({
      layer: 'holonomy-and-backing',
      target: `${paperRelations.length} extracted declarative relation(s)`,
      line: 1,
      detail: 'Zero internal or STEM-ontology Z_2 plaquette holonomy contradictions'
    });
  }
}

// ── Layer 6: Experimental Controls, Boundary Conditions & Undefined Symbols

function auditReproducibilityControlsLayer6(
  parsed: ParsedManuscript,
  quantOut: QuantitativeAuditOutput,
  findings: PaperReviewFinding[]
): void {
  // 6A. Relative `%` claims with zero absolute SI baseline anywhere in tables or prose
  for (const claim of parsed.claims) {
    if (!claim.isRelativePct) continue;
    const hasTableMetric = parsed.tables.some((t) => t.headers.some((h) => h.name.includes(claim.metric) || claim.metric.includes(h.name)));
    const hasAbsoluteClaim = parsed.claims.some((c) => !c.isRelativePct && c.metric === claim.metric && c.unitRaw.length > 0);
    if (!hasTableMetric && !hasAbsoluteClaim) {
      findings.push({
        id: `L6-no-baseline-L${claim.line}`,
        layer: 'reproducibility-controls',
        severity: 'warning',
        code: 'RELATIVE_CLAIM_WITHOUT_SI_BASELINE',
        title: `Relative ${claim.value}% ${claim.metric} claim lacks an absolute SI baseline`,
        detail: `${claim.section} (line ${claim.line}) reports a ${claim.value}% relative change in "${claim.metric}" without providing absolute baseline and treatment values in SI units.`,
        suggestion: `Report both control and treatment "${claim.metric}" values with SI units and uncertainties alongside the percentage change.`,
        section: claim.section,
        line: claim.line,
        snippet: claim.sentence
      });
    }
  }

  // 6B. Experimental results tables missing uncertainties/replicate N or ambient temperature
  const fullBodyText = parsed.sections
    .filter((s) => s.kind !== 'references')
    .map((s) => s.text)
    .join('\n');
  const mentionsUncertaintyOrN =
    /(?:±|\\pm|\+\/-|\bn\s*=\s*\d+|\b95%\s*(?:ci|confidence)|\berror\s+bars?\b|\bstandard\s+deviation\s+(?:of|=|\d)|\bstd\.?\s*dev\.?\s*(?:of|=|\d))/i.test(
      fullBodyText
    );
  const mentionsTemperature =
    /\b(?:\d+(?:\.\d+)?\s*(?:K|kelvin|°C|deg\s*C)|room\s+temperature|ambient\s+temperature)\b/i.test(fullBodyText);

  for (const table of parsed.tables) {
    if (table.sectionKind !== 'results' && !/experimental|measurement|result/i.test(table.section)) continue;
    const hasExperimentalProps = table.headers.some((h) =>
      /\b(?:modulus|strength|conductivity|viscosity|density|resistivity|capacity|flux|pressure|rate)\b/.test(h.name)
    );
    if (!hasExperimentalProps) continue;

    if (!table.hasUncertainty && !mentionsUncertaintyOrN) {
      findings.push({
        id: `L6-missing-unc-${table.id}`,
        layer: 'reproducibility-controls',
        severity: 'warning',
        code: 'MISSING_MEASUREMENT_UNCERTAINTY',
        title: `Experimental ${table.id} reports point values with no uncertainty or sample size (N)`,
        detail: `${table.id} in "${table.section}" lists experimental physical properties without ± uncertainties, confidence intervals, or replicate count N.`,
        suggestion: 'Include ± standard uncertainty (or 95% CI) and sample replicate count N for all measured quantities.',
        section: table.section,
        line: table.line
      });
    }
    if (!mentionsTemperature) {
      findings.push({
        id: `L6-missing-temp-${table.id}`,
        layer: 'reproducibility-controls',
        severity: 'warning',
        code: 'MISSING_AMBIENT_TEMPERATURE',
        title: `Temperature-sensitive measurements in ${table.id} omit ambient/test temperature`,
        detail: `Mechanical and transport properties in ${table.id} depend on temperature, but no test temperature (in K or °C) is stated in the manuscript.`,
        suggestion: 'Specify the test temperature (e.g. T = 298 K ± 1 K) and ambient pressure.',
        section: table.section,
        line: table.line
      });
    }
  }

  // 6C. Undefined Equation Symbols (grouped cleanly per symbol)
  const bySym = new Map<string, { equationId: string; line: number; section: string; rawEquation: string }>();
  for (const u of quantOut.undefinedSymbols) {
    if (!bySym.has(u.symbol)) bySym.set(u.symbol, u);
  }
  for (const [sym, info] of bySym.entries()) {
    findings.push({
      id: `L6-undef-sym-${sym}`,
      layer: 'reproducibility-controls',
      severity: 'warning',
      code: 'UNDEFINED_EQUATION_SYMBOL',
      title: `Undefined symbol "${sym}" in ${info.equationId} prevents complete dimensional verification`,
      detail: `Symbol "${sym}" appears in "${info.rawEquation}" (line ${info.line}) without an explicit physical quantity and SI unit definition in the text.`,
      suggestion: `Define "${sym}" and its SI unit on first use (e.g. "where $${sym}$ denotes ... ($\\mathrm{...}$)").`,
      section: info.section,
      line: info.line,
      snippet: info.rawEquation
    });
  }
}

// ── Layer 7: Citation Graph & Optional Live arXiv / Crossref Integrity ─────

function httpGetSmall(url: string, timeoutMs: number): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise) => {
    const req = httpsGet(
      url,
      {
        headers: {
          'User-Agent': 'Tabula-Paper-Referee/1.0 (Primorial Systems; mailto:ops@primorialsystems.com)',
          Accept: 'application/json, application/atom+xml, text/xml'
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', () => resolvePromise({ status: 0, body: '' }));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolvePromise({ status: 0, body: '' });
    });
  });
}

async function auditCitationsLayer7(
  parsed: ParsedManuscript,
  options: PaperReviewOptions,
  findings: PaperReviewFinding[],
  verified: PaperVerifiedCheck[]
): Promise<void> {
  const refMap = new Map(parsed.citations.references.map((r) => [r.key, r]));
  const citedKeys = new Set<string>();
  const hasRefSection = parsed.sections.some((s) => s.kind === 'references') || parsed.citations.references.length > 0;

  // 7A. Dangling in-text citations
  const reportedDangling = new Set<string>();
  for (const cite of parsed.citations.inText) {
    citedKeys.add(cite.key);
    if (hasRefSection && !refMap.has(cite.key) && !reportedDangling.has(cite.key)) {
      reportedDangling.add(cite.key);
      findings.push({
        id: `L7-dangling-${cite.key}`,
        layer: 'citation-integrity',
        severity: 'critical',
        code: 'CITATION_DANGLING_KEY',
        title: `Dangling in-text citation "${cite.key}" missing from References`,
        detail: `${cite.section} (line ${cite.line}) cites "${cite.key}", which has no matching entry in the References section.`,
        suggestion: `Add the full bibliographic record for "${cite.key}" to References or fix the citation key typo.`,
        section: cite.section,
        line: cite.line,
        snippet: cite.sentence
      });
    }
  }

  // 7B. Uncited bibliography entries
  if (parsed.citations.inText.length > 0) {
    for (const ref of parsed.citations.references) {
      if (!citedKeys.has(ref.key)) {
        findings.push({
          id: `L7-uncited-${ref.key}`,
          layer: 'citation-integrity',
          severity: 'note',
          code: 'CITATION_UNCITED_REFERENCE',
          title: `Reference "${ref.key}" is never cited in the manuscript text`,
          detail: `Bibliography entry [${ref.key}] ("${ref.raw.slice(0, 90)}") has zero in-text citations.`,
          suggestion: `Cite [${ref.key}] where appropriate in the text or remove the orphaned bibliography entry.`,
          section: 'References',
          line: ref.line,
          snippet: ref.raw
        });
      } else {
        verified.push({
          layer: 'citation-integrity',
          target: `Citation [${ref.key}]`,
          line: ref.line,
          detail: 'Resolved in-text citation to bibliography entry'
        });
      }
    }
  }

  // 7C. Optional online DOI / arXiv verification
  if (options.verifyCitationsOnline === true) {
    const timeoutMs = options.citationTimeoutMs ?? 6000;
    for (const ref of parsed.citations.references) {
      if (ref.doi !== undefined) {
        const res = await httpGetSmall(`https://api.crossref.org/works/${encodeURIComponent(ref.doi)}`, timeoutMs);
        if (res.status === 404) {
          findings.push({
            id: `L7-doi-404-${ref.key}`,
            layer: 'citation-integrity',
            severity: 'critical',
            code: 'CITATION_NONEXISTENT_DOI',
            title: `Non-existent DOI "${ref.doi}" in reference [${ref.key}]`,
            detail: `Crossref returned HTTP 404 for DOI "${ref.doi}" in [${ref.key}] — the DOI does not exist or may be fabricated.`,
            suggestion: 'Verify the exact DOI from the publisher landing page.',
            section: 'References',
            line: ref.line,
            snippet: ref.raw
          });
        } else if (res.status === 200) {
          try {
            const payload = JSON.parse(res.body) as {
              message?: {
                title?: string[];
                relation?: Record<string, unknown>;
                'update-to'?: Array<{ type?: string }>;
              };
            };
            const apiTitle = payload.message?.title?.[0] ?? '';
            const isRetracted =
              /^retracted:/i.test(apiTitle) ||
              Boolean(payload.message?.relation?.['is-retracted-by']) ||
              (payload.message?.['update-to'] ?? []).some((u) => /retract/i.test(u.type ?? ''));
            if (isRetracted) {
              findings.push({
                id: `L7-doi-retracted-${ref.key}`,
                layer: 'citation-integrity',
                severity: 'critical',
                code: 'CITATION_RETRACTED',
                title: `Cited work [${ref.key}] (DOI ${ref.doi}) has been RETRACTED`,
                detail: `Crossref metadata indicates DOI ${ref.doi} ("${apiTitle}") is retracted.`,
                suggestion: 'Remove reliance on the retracted article or explicitly note the retraction.',
                section: 'References',
                line: ref.line,
                snippet: ref.raw
              });
            } else {
              verified.push({
                layer: 'citation-integrity',
                target: `DOI ${ref.doi} ([${ref.key}])`,
                line: ref.line,
                detail: `Verified live on Crossref: "${apiTitle.slice(0, 80)}"`
              });
            }
          } catch {
            // ignore malformed upstream JSON
          }
        }
      } else if (ref.arxivId !== undefined) {
        const res = await httpGetSmall(
          `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(ref.arxivId)}`,
          timeoutMs
        );
        if (res.status === 200) {
          const hasEntryTitle = /<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/.exec(res.body);
          if (hasEntryTitle === null || /Error/i.test(hasEntryTitle[1])) {
            findings.push({
              id: `L7-arxiv-missing-${ref.key}`,
              layer: 'citation-integrity',
              severity: 'critical',
              code: 'CITATION_NONEXISTENT_ARXIV',
              title: `arXiv identifier "${ref.arxivId}" in [${ref.key}] could not be resolved`,
              detail: `arXiv API returned no valid record for arXiv:${ref.arxivId}.`,
              suggestion: 'Verify the arXiv identifier format and digits.',
              section: 'References',
              line: ref.line,
              snippet: ref.raw
            });
          } else {
            verified.push({
              layer: 'citation-integrity',
              target: `arXiv:${ref.arxivId} ([${ref.key}])`,
              line: ref.line,
              detail: `Verified live on arXiv: "${hasEntryTitle[1].replace(/\s+/g, ' ').trim().slice(0, 80)}"`
            });
          }
        }
      }
    }
  }
}

export async function runEpistemicPaperAuditors(
  parsed: ParsedManuscript,
  context: PaperAuditorContext,
  quantOut: QuantitativeAuditOutput,
  options: PaperReviewOptions = {}
): Promise<{ findings: PaperReviewFinding[]; verified: PaperVerifiedCheck[]; conjectures: PaperConjectureEntry[] }> {
  const findings: PaperReviewFinding[] = [];
  const verified: PaperVerifiedCheck[] = [];

  auditHolonomyAndBackingLayer5(parsed, context, findings, verified);
  auditReproducibilityControlsLayer6(parsed, quantOut, findings);
  await auditCitationsLayer7(parsed, options, findings, verified);

  // 5D. Check if any `UNDEFINED_EQUATION_SYMBOL` can be suppressed for mathematical dummy indices or declared dimensionless tuples
  const criticalLines = new Set(
    [...quantOut.findings, ...findings].filter((f) => f.severity === 'critical').map((f) => f.line)
  );
  const conjectures: PaperConjectureEntry[] = [];
  for (const cand of parsed.conjectureCandidates) {
    // Under `no_unearned_no`: if the conjecture is not refuted by an actual dimensional/conservation/holonomy/premise-cycle error,
    // NEVER reject it for novelty — emit `CONJECTURE` + explicit Popperian falsifier.
    if (criticalLines.has(cand.line)) continue;
    const falsifier =
      cand.falsifierHint ??
      `Falsified if a controlled empirical test or ablation under ${cand.regimeHint ?? 'stated operating bounds'} fails null-hypothesis separation (p_LEE <= 0.01) or violates First/Second-Law passivity.`;
    conjectures.push({
      id: cand.id,
      claim: cand.claim,
      section: cand.section,
      line: cand.line,
      status: 'CONJECTURE',
      noUnearnedNo: true,
      falsifier,
      regimeScope: cand.regimeHint ?? cand.section,
      ruleIds: ['soundness.no_unearned_no', 'conjLaw.popperian_falsifier'],
      traceIds: [],
      kirchhoffBlame: {
        source: `section:${cand.section.toLowerCase()}`,
        target: `conjecture:${cand.id}`,
        rEffBefore: 1,
        rEffAfter: 1,
        deltaREff: 0,
        bottleneckEdge: 'no-refutation-witness',
        blamePath: [`section:${cand.section.toLowerCase()}`, `conjecture:${cand.id}`]
      }
    });
  }

  return { findings, verified, conjectures };
}
