import { useMemo, useRef, useState } from 'react';
import {
  DEMO_SEEDED_ERROR_MANUSCRIPT,
  PAPER_REVIEW_LAYER_LABELS,
  type PaperReviewLayer,
  type PaperReviewReport,
  type PaperReviewSeverity
} from '../learning/paperReviewTypes';
import type { RemoteClient } from '../server/client';

interface PaperReviewPanelProps {
  client: RemoteClient;
  ready: boolean;
}

const SEVERITY_STYLES: Readonly<Record<PaperReviewSeverity, { badge: string; border: string; label: string }>> = {
  critical: {
    badge: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    border: 'border-rose-500/35 bg-rose-950/20',
    label: 'Critical'
  },
  warning: {
    badge: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    border: 'border-amber-500/30 bg-amber-950/15',
    label: 'Warning'
  },
  note: {
    badge: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
    border: 'border-slate-800 bg-slate-900/50',
    label: 'Note'
  }
};

export function PaperReviewPanel({ client, ready }: PaperReviewPanelProps) {
  const [manuscript, setManuscript] = useState<string>(DEMO_SEEDED_ERROR_MANUSCRIPT);
  const [fileName, setFileName] = useState<string>('demo-microchannel-paper.tex');
  const [verifyCitationsOnline, setVerifyCitationsOnline] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PaperReviewReport | null>(null);
  const [severityFilter, setSeverityFilter] = useState<'all' | PaperReviewSeverity | 'verified'>('all');
  const [layerFilter, setLayerFilter] = useState<'all' | PaperReviewLayer>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileUpload = (file: File): void => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setManuscript(reader.result);
        setFileName(file.name);
        setReport(null);
        setError(null);
      }
    };
    reader.onerror = () => setError(`Could not read file "${file.name}".`);
    reader.readAsText(file);
  };

  const runReview = async (): Promise<void> => {
    if (!ready || manuscript.trim().length === 0) return;
    setRunning(true);
    setError(null);
    try {
      const next = await client.reviewPaper(manuscript, { verifyCitationsOnline });
      setReport(next);
      setSeverityFilter('all');
      setLayerFilter('all');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const downloadMarkdown = (): void => {
    if (report === null) return;
    const blob = new Blob([report.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const base = fileName.replace(/\.[^.]+$/, '') || 'manuscript';
    link.download = `${base}-tabula-referee-report.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const filteredFindings = useMemo(() => {
    if (report === null || severityFilter === 'verified') return [];
    return report.findings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (layerFilter !== 'all' && f.layer !== layerFilter) return false;
      return true;
    });
  }, [report, severityFilter, layerFilter]);

  const filteredVerified = useMemo(() => {
    if (report === null) return [];
    if (severityFilter !== 'all' && severityFilter !== 'verified') return [];
    return report.verified.filter((v) => layerFilter === 'all' || v.layer === layerFilter);
  }, [report, severityFilter, layerFilter]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  7-Layer Sandboxed Scientific Paper Referee
                </h2>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  Read-Only Epistemic Sandbox · 0 Memory Pollution
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Audits LaTeX (.tex), Markdown (.md), and plain-text manuscripts across equation SI dimensions,
                transcendental arguments, Carnot &amp; material-class envelopes, table-to-prose arithmetic,
                dimensionless Π-group validity regimes, Z₂ plaquette holonomy contradictions, and bibliography integrity.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".tex,.md,.txt,.rst"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f !== undefined) handleFileUpload(f);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
              >
                Upload .tex / .md / .txt
              </button>
              <button
                type="button"
                onClick={() => {
                  setManuscript(DEMO_SEEDED_ERROR_MANUSCRIPT);
                  setFileName('demo-microchannel-paper.tex');
                  setReport(null);
                  setError(null);
                }}
                className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:border-sky-400 hover:bg-sky-500/15"
              >
                Load Seeded-Error Demo Paper
              </button>
              <button
                type="button"
                onClick={() => {
                  setManuscript('');
                  setFileName('untitled-draft.tex');
                  setReport(null);
                  setError(null);
                }}
                className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500">
              <span>
                Source: <code className="text-slate-300">{fileName}</code> ({manuscript.split('\n').length} lines)
              </span>
              <label className="flex cursor-pointer items-center gap-1.5 text-slate-400">
                <input
                  type="checkbox"
                  checked={verifyCitationsOnline}
                  onChange={(e) => setVerifyCitationsOnline(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                />
                Verify DOIs &amp; arXiv IDs online (Crossref / arXiv API)
              </label>
            </div>

            <textarea
              value={manuscript}
              onChange={(e) => setManuscript(e.target.value)}
              rows={11}
              spellCheck={false}
              placeholder="Paste LaTeX (\section, \begin{equation}, \begin{tabular}) or Markdown manuscript here..."
              className="w-full rounded-lg border border-slate-800 bg-slate-950/90 p-3 font-mono text-xs leading-relaxed text-slate-200 placeholder-slate-600 focus:border-emerald-500/50 focus:outline-none"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-rose-400">{error !== null ? error : ''}</div>
            <div className="flex items-center gap-2">
              {report !== null && (
                <button
                  type="button"
                  onClick={downloadMarkdown}
                  className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500"
                >
                  Download Markdown Referee Report
                </button>
              )}
              <button
                type="button"
                disabled={!ready || running || manuscript.trim().length === 0}
                onClick={() => void runReview()}
                className="rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-4 py-1.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {running ? 'Auditing Manuscript…' : 'Audit Manuscript'}
              </button>
            </div>
          </div>
        </div>

        {report !== null && (
          <div className="flex flex-col gap-4">
            {/* Executive Referee Summary Banner */}
            <div
              className={`rounded-xl border p-4 ${
                report.summary.verdict === 'major-errors-detected'
                  ? 'border-rose-500/40 bg-rose-950/20'
                  : report.summary.verdict === 'minor-revisions-needed'
                    ? 'border-amber-500/35 bg-amber-950/20'
                    : 'border-emerald-500/40 bg-emerald-950/20'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Manuscript Audited</div>
                  <h3 className="text-base font-semibold text-slate-100">{report.summary.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {report.summary.sectionsParsed} sections · {report.summary.symbolsResolved} resolved symbols ·{' '}
                    {report.summary.equationsParsed} equations ({report.summary.equationsVerified} dimensionally sound) ·{' '}
                    {report.summary.tablesParsed} tables · {report.summary.claimsExtracted} quantitative claims ·{' '}
                    {report.summary.citationsChecked} citation nodes · audited in {report.summary.durationMs.toFixed(1)} ms
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-lg border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
                      report.summary.verdict === 'major-errors-detected'
                        ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                        : report.summary.verdict === 'minor-revisions-needed'
                          ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                          : 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                    }`}
                  >
                    {report.summary.verdict === 'major-errors-detected'
                      ? 'Major Errors Detected'
                      : report.summary.verdict === 'minor-revisions-needed'
                        ? 'Minor Revisions Needed'
                        : 'Sound · No Defects'}
                  </span>
                </div>
              </div>

              {/* Severity & Layer Filters */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSeverityFilter('all')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      severityFilter === 'all'
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                    }`}
                  >
                    All ({report.findings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeverityFilter('critical')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      severityFilter === 'critical'
                        ? 'bg-rose-500/25 text-rose-200'
                        : 'text-rose-300/80 hover:bg-rose-500/10'
                    }`}
                  >
                    Critical ({report.summary.criticalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeverityFilter('warning')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      severityFilter === 'warning'
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'text-amber-300/80 hover:bg-amber-500/10'
                    }`}
                  >
                    Warnings ({report.summary.warningCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeverityFilter('note')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      severityFilter === 'note'
                        ? 'bg-sky-500/25 text-sky-200'
                        : 'text-sky-300/80 hover:bg-sky-500/10'
                    }`}
                  >
                    Notes ({report.summary.noteCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeverityFilter('verified')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      severityFilter === 'verified'
                        ? 'bg-emerald-500/25 text-emerald-200'
                        : 'text-emerald-300/80 hover:bg-emerald-500/10'
                    }`}
                  >
                    Verified Checks ({report.summary.verifiedCount})
                  </button>
                </div>

                <select
                  value={layerFilter}
                  onChange={(e) => setLayerFilter(e.target.value as 'all' | PaperReviewLayer)}
                  className="rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300"
                >
                  <option value="all">All 7 Referee Layers</option>
                  {(Object.keys(PAPER_REVIEW_LAYER_LABELS) as PaperReviewLayer[]).map((layer) => (
                    <option key={layer} value={layer}>
                      {PAPER_REVIEW_LAYER_LABELS[layer]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Findings Cards */}
            {filteredFindings.length > 0 && (
              <div className="flex flex-col gap-2.5">
                {filteredFindings.map((f) => {
                  const st = SEVERITY_STYLES[f.severity];
                  return (
                    <div key={f.id} className={`rounded-xl border p-3.5 ${st.border}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${st.badge}`}>
                            {st.label}
                          </span>
                          <span className="text-xs font-semibold text-slate-100">{f.title}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="rounded bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                            {f.section} · Line {f.line}
                          </span>
                          <span className="text-[10px] text-slate-500">{PAPER_REVIEW_LAYER_LABELS[f.layer]}</span>
                        </div>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-300">{f.detail}</p>

                      {(f.expected !== undefined || f.actual !== undefined) && (
                        <div className="mt-2 flex flex-wrap gap-3 rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-1.5 font-mono text-[11px]">
                          {f.expected !== undefined && (
                            <span className="text-emerald-300">
                              Expected: <strong>{f.expected}</strong>
                            </span>
                          )}
                          {f.actual !== undefined && (
                            <span className="text-rose-300">
                              Reported: <strong>{f.actual}</strong>
                            </span>
                          )}
                        </div>
                      )}

                      {f.snippet !== undefined && f.snippet.length > 0 && (
                        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950/90 px-3 py-1.5 font-mono text-[11px] text-slate-400">
                          {f.snippet}
                        </pre>
                      )}

                      <p className="mt-2 text-xs text-emerald-300/90">
                        <strong className="font-semibold text-emerald-200">Recommended Fix:</strong> {f.suggestion}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Verified Checks List */}
            {filteredVerified.length > 0 && (
              <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-3.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  Passed Quantitative &amp; Epistemic Verification Checks ({filteredVerified.length})
                </h4>
                <div className="mt-2 divide-y divide-slate-800/60">
                  {filteredVerified.map((v, idx) => (
                    <div key={`${v.target}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-emerald-400">✓</span>
                        <code className="font-mono text-[11px] text-slate-200">{v.target}</code>
                        <span className="text-slate-400">— {v.detail}</span>
                      </div>
                      <span className="font-mono text-[10px] text-slate-500">Line {v.line}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
