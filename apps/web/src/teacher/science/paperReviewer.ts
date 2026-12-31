/**
 * 7-LAYER SANDBOXED SCIENTIFIC PAPER REFEREE ORCHESTRATOR (`paperReviewer.ts`).
 *
 * Composes Phase B1 (`paperParser.ts`), Phase B2 (`paperQuantitativeAuditor.ts`),
 * and Phase B3 (`paperEpistemicAuditor.ts`) over an immutable snapshot of
 * Tabula's learned metrology, material envelopes, and STEM ontology.
 *
 * Epistemic Sandbox Guarantee: reviewing a manuscript is strictly read-only —
 * flawed equations, impossible efficiencies, or contradictory claims inside a
 * draft NEVER enter or mutate `TeacherAgent`'s memory bank or relation graph.
 */

import { performance } from 'node:perf_hooks';
import {
  PAPER_REVIEW_LAYER_LABELS,
  type PaperReviewFinding,
  type PaperReviewOptions,
  type PaperReviewReport,
  type PaperReviewSeverity
} from '../../learning/paperReviewTypes';
import type { TeacherAgent } from '../TeacherAgent';
import { runEpistemicPaperAuditors } from './paperEpistemicAuditor';
import { parseScientificManuscript } from './paperParser';
import {
  createEmptyAuditorContext,
  runQuantitativePaperAuditors,
  type PaperAuditorContext
} from './paperQuantitativeAuditor';

const SEVERITY_ORDER: Readonly<Record<PaperReviewSeverity, number>> = {
  critical: 0,
  warning: 1,
  note: 2
};

export function buildAuditorContextFromTeacher(teacher: TeacherAgent): PaperAuditorContext {
  const traces = teacher.scienceMemoryTraces();
  const relations = teacher.relations();
  const negations = teacher.negationsList();
  const scales = teacher.liveScienceScales();
  const bounds = teacher.liveScienceMagnitudeBounds();
  const vocabulary = new Set<string>(teacher.listWords().map((w) => w.word.word.toLowerCase()));
  return {
    relations,
    negations,
    traces,
    scales,
    bounds,
    vocabulary
  };
}

export function formatPaperReviewMarkdown(report: PaperReviewReport): string {
  const { summary, findings, verified } = report;
  const verdictBadge =
    summary.verdict === 'major-errors-detected'
      ? 'MAJOR ERRORS DETECTED'
      : summary.verdict === 'minor-revisions-needed'
        ? 'MINOR REVISIONS NEEDED'
        : 'SOUND (NO DEFECTS DETECTED)';

  const lines: string[] = [
    `# Tabula Scientific Referee Report: ${summary.title}`,
    '',
    `**Overall Verdict:** ${verdictBadge}`,
    `- **Critical Errors:** ${summary.criticalCount} · **Warnings:** ${summary.warningCount} · **Notes:** ${summary.noteCount} · **Verified Checks:** ${summary.verifiedCount}`,
    `- **Parsed Structure:** ${summary.sectionsParsed} sections · ${summary.symbolsResolved} symbols · ${summary.equationsParsed} equations (${summary.equationsVerified} dimensionally sound) · ${summary.tablesParsed} tables · ${summary.claimsExtracted} quantitative claims · ${summary.citationsChecked} citations`,
    `- **Audit Latency:** ${summary.durationMs.toFixed(1)} ms (read-only epistemic sandbox — 0 memory mutations)`,
    ''
  ];

  if (findings.length === 0) {
    lines.push('## Findings', '', 'No dimensional, conservation, arithmetic, regime, holonomy, or citation defects were detected.', '');
  } else {
    lines.push('## Detailed Findings', '');
    for (const f of findings) {
      const sevTag = f.severity.toUpperCase();
      lines.push(`### [${sevTag}] ${f.title} (${f.section}, Line ${f.line})`);
      lines.push(`- **Layer:** ${PAPER_REVIEW_LAYER_LABELS[f.layer]} (\`${f.code}\`)`);
      lines.push(`- **Diagnosis:** ${f.detail}`);
      if (f.expected !== undefined || f.actual !== undefined) {
        lines.push(`- **Expected vs. Reported:** expected \`${f.expected ?? '—'}\` · reported \`${f.actual ?? '—'}\``);
      }
      if (f.snippet !== undefined && f.snippet.length > 0) {
        lines.push(`- **Source Excerpt:** \`${f.snippet}\``);
      }
      lines.push(`- **Recommended Fix:** ${f.suggestion}`);
      lines.push('');
    }
  }

  if (verified.length > 0) {
    lines.push('## Passed Verification Checks', '');
    for (const v of verified.slice(0, 25)) {
      lines.push(`- **[PASS · Line ${v.line}]** \`${v.target}\` — ${v.detail}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export async function reviewScientificPaper(
  manuscriptText: string,
  context: PaperAuditorContext = createEmptyAuditorContext(),
  options: PaperReviewOptions = {}
): Promise<PaperReviewReport> {
  const t0 = performance.now();
  const parsed = parseScientificManuscript(manuscriptText, { scales: context.scales });
  const quantOut = runQuantitativePaperAuditors(parsed, context);
  const epistOut = await runEpistemicPaperAuditors(parsed, context, quantOut, options);

  const findings: PaperReviewFinding[] = [...quantOut.findings, ...epistOut.findings].sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.line - b.line;
  });

  const verified = [...quantOut.verified, ...epistOut.verified];
  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const noteCount = findings.filter((f) => f.severity === 'note').length;

  const verdict =
    criticalCount > 0
      ? 'major-errors-detected'
      : warningCount > 0
        ? 'minor-revisions-needed'
        : 'sound';

  const durationMs = performance.now() - t0;

  const partialReport: PaperReviewReport = {
    summary: {
      title: parsed.title,
      verdict,
      sectionsParsed: parsed.sections.length,
      symbolsResolved: parsed.symbolList.filter((s) => s.dimension !== null).length,
      equationsParsed: parsed.equations.length,
      equationsVerified: quantOut.equationsVerified,
      tablesParsed: parsed.tables.length,
      claimsExtracted: parsed.claims.length,
      citationsChecked: parsed.citations.inText.length + parsed.citations.references.length,
      criticalCount,
      warningCount,
      noteCount,
      verifiedCount: verified.length,
      durationMs
    },
    findings,
    verified,
    markdown: ''
  };

  partialReport.markdown = formatPaperReviewMarkdown(partialReport);
  return partialReport;
}

export async function reviewPaperWithTeacher(
  teacher: TeacherAgent,
  manuscriptText: string,
  options: PaperReviewOptions = {}
): Promise<PaperReviewReport> {
  const ctx = buildAuditorContextFromTeacher(teacher);
  return reviewScientificPaper(manuscriptText, ctx, options);
}
