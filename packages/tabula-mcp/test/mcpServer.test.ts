/**
 * Phase 9A Falsification Gate — `@primorial/tabula-mcp` Epistemic MCP Server.
 *
 * KEEP Gate:
 *   1. All 6 MCP tools (`tabula_ask`, `tabula_teach_fact`, `tabula_audit_claim`,
 *      `tabula_derive_math`, `tabula_propose_conjecture`, `tabula_explain_provenance`)
 *      pass end-to-end JSON-RPC 2.0 protocol validation (`initialize`, `tools/list`,
 *      `tools/call`).
 *   2. Warm in-process JSON-RPC round-trip p95 latency < 10 ms.
 *   3. 100% soundness (`soundness.sound === true`, 0 dangling traces, 0 unbacked
 *      assertions) across all responses, including honest abstention on unknown
 *      claims, exception blocking (`penguin cannot fly`), plaquette-holonomy
 *      antonym refutation, and `[Conjecture]` Popperian tagging.
 */

import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import {
  TABULA_MCP_TOOLS,
  TabulaMcpServer,
  type TabulaMcpEnvelope
} from '../src/index';

describe('Phase 9A Falsification Gate: @primorial/tabula-mcp JSON-RPC 2.0 Server', () => {
  let server: TabulaMcpServer;

  beforeAll(async () => {
    server = new TabulaMcpServer();
    const initRes = await server.handleJsonRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'gate-test', version: '1.0' } }
    });
    expect(initRes?.error).toBeUndefined();
    expect((initRes?.result as { serverInfo: { name: string } }).serverInfo.name).toBe('@primorial/tabula-mcp');
  });

  afterAll(() => {
    server.dispose();
  });

  async function callTool(name: string, args: Record<string, unknown>, id = 10): Promise<TabulaMcpEnvelope> {
    const res = await server.handleJsonRpc({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args }
    });
    expect(res).not.toBeNull();
    expect(res?.error).toBeUndefined();
    const result = res!.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent: TabulaMcpEnvelope;
      isError: boolean;
    };
    expect(result.isError).toBe(false);
    const parsed = JSON.parse(result.content[0].text) as TabulaMcpEnvelope;
    expect(parsed.soundness.sound).toBe(true);
    expect(parsed.soundness.danglingTraceIds).toHaveLength(0);
    expect(parsed.soundness.danglingEdges).toHaveLength(0);
    expect(parsed.soundness.unbackedAssertions).toHaveLength(0);
    return parsed;
  }

  test('exposes all 12 required MCP epistemic and co-scientist lab tools via tools/list', async () => {
    const listRes = await server.handleJsonRpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list'
    });
    const tools = (listRes?.result as { tools: typeof TABULA_MCP_TOOLS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'tabula_ask',
      'tabula_teach_fact',
      'tabula_audit_claim',
      'tabula_derive_math',
      'tabula_propose_conjecture',
      'tabula_explain_provenance',
      'tabula_check_dimensions',
      'tabula_fit_experiment_table',
      'tabula_select_materials',
      'tabula_ingest_scientific_text',
      'tabula_list_conjectures',
      'tabula_review_paper'
    ]);
  });

  test('validates all 6 tools end-to-end with 100% soundness, exception safety, plaquette refutation & Popperian conjectures', async () => {
    // 1. Ungrounded query BEFORE teaching -> honest `ask` abstention (never fabricates!):
    const unknownBefore = await callTool('tabula_ask', { query: 'Can a penguin fly?' });
    expect(unknownBefore.mode).toBe('ask');

    // 2. `tabula_teach_fact`: one-shot teaching of taxonomy, properties, exceptions, definitions, and opposites:
    const taught = [
      'A bird is an animal.',
      'A bird can fly.',
      'A bird has feathers.',
      'A hawk is a bird.',
      'A hawk can soar.',
      'A hawk has talons.',
      'A falcon is a bird.',
      'A falcon has talons.',
      'A penguin is a bird.',
      'A penguin cannot fly.',
      'Warm-blooded is the opposite of cold-blooded.',
      'A bird is warm-blooded.',
      'Obsidian means natural volcanic glass.'
    ];
    for (const stmt of taught) {
      const env = await callTool('tabula_teach_fact', { statement: stmt });
      expect(env.mode).toBe('teach');
      expect(env.provenance.traceIds.length).toBeGreaterThanOrEqual(1);
    }

    // 3. `tabula_ask`: multi-hop inheritance, exception blocking, and definition recall:
    const hawkAnimal = await callTool('tabula_ask', { query: 'Is a hawk an animal?' });
    expect(hawkAnimal.mode).toBe('operator');
    expect(hawkAnimal.text).toMatch(/^Yes,/);
    expect(hawkAnimal.provenance.edges).toHaveLength(2);

    const hawkFly = await callTool('tabula_ask', { query: 'Can a hawk fly?' });
    expect(hawkFly.mode).toBe('operator');
    expect(hawkFly.text).toMatch(/^Yes,/);

    const penguinFly = await callTool('tabula_ask', { query: 'Can a penguin fly?' });
    expect(penguinFly.mode).toBe('operator');
    expect(penguinFly.text).toMatch(/^No /);

    const defAns = await callTool('tabula_ask', { query: 'What does obsidian mean?' });
    expect(defAns.mode).toBe('recall');
    expect(defAns.text).toContain('volcanic glass');

    // 4. `tabula_audit_claim`: confirmed inheritance, refuted exception, plaquette-holonomy refutation, and unverified claim:
    const auditConfirmed = await callTool('tabula_audit_claim', { claim: 'A penguin has feathers.' });
    expect(auditConfirmed.details?.verdict).toBe('confirmed');

    const auditRefutedNeg = await callTool('tabula_audit_claim', { claim: 'A penguin can fly.' });
    expect(auditRefutedNeg.details?.verdict).toBe('refuted');

    const auditRefutedPlaquette = await callTool('tabula_audit_claim', { claim: 'A hawk is cold-blooded.' });
    expect(auditRefutedPlaquette.details?.verdict).toBe('refuted');
    expect(auditRefutedPlaquette.details?.reason).toBe('property-antonym-plaquette');

    const auditUnverified = await callTool('tabula_audit_claim', { claim: 'A unicorn has wings.' });
    expect(auditUnverified.details?.verdict).toBe('unverified');

    // 5. `tabula_derive_math`: exact positional division, decimal-rational canonicalization, GCD, and linear equation solving:
    const divMath = await callTool('tabula_derive_math', { expression: '999,999 / 37' });
    expect(divMath.mode).toBe('operator');
    expect(divMath.text).toBe('The answer is 27027.');
    expect(divMath.provenance.ruleIds).toContain('dig.div');

    const decMath = await callTool('tabula_derive_math', { expression: '0.125 + 0.375' });
    expect(decMath.text).toContain('1/2 (0.5)');
    expect(decMath.provenance.ruleIds).toContain('rat.dq');

    const eqMath = await callTool('tabula_derive_math', { expression: '3 * x + 9 = 30' });
    expect(eqMath.text).toBe('x = 7.');
    expect(eqMath.provenance.ruleIds).toContain('alg.solve-linear');

    const gcdMath = await callTool('tabula_derive_math', { expression: 'gcd(1071, 462)' });
    expect(gcdMath.text).toBe('The answer is 21.');

    // 6. `tabula_propose_conjecture`: structural Jaccard analogy between `falcon` and `hawk` (both `bird` + `has talons` -> `falcon` might `soar`):
    const conj = await callTool('tabula_propose_conjecture', {
      subject: 'falcon',
      predicate: 'capable-of'
    });
    expect(conj.mode).toBe('conjecture');
    expect(conj.text).toContain('[Conjecture]');
    expect(conj.text).toContain('soar');
    expect(conj.provenance.falsifiableProbe).toBe('Can a falcon soar?');

    // 7. `tabula_explain_provenance`: verbalizes both graph chains and math derivations:
    const explainGraph = await callTool('tabula_explain_provenance', { query: 'Is a hawk an animal?' });
    expect(explainGraph.mode).toBe('explanation');
    expect(explainGraph.text).toContain('(1) hawk is a bird');
    expect(explainGraph.text).toContain('(2) bird is an animal');
  });

  test('achieves < 10 ms p95 warm in-process JSON-RPC round-trip latency across 100 tool calls', async () => {
    const queries = [
      { name: 'tabula_ask', args: { query: 'Is a hawk an animal?' } },
      { name: 'tabula_ask', args: { query: 'Can a penguin fly?' } },
      { name: 'tabula_audit_claim', args: { claim: 'A hawk is cold-blooded.' } },
      { name: 'tabula_derive_math', args: { expression: '999,999 / 37' } },
      { name: 'tabula_propose_conjecture', args: { subject: 'falcon', predicate: 'capable-of' } },
      { name: 'tabula_explain_provenance', args: {} }
    ];

    const latenciesMs: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      const q = queries[i % queries.length];
      const t0 = performance.now();
      const env = await callTool(q.name, q.args, 1000 + i);
      latenciesMs.push(performance.now() - t0);
      expect(env.soundness.sound).toBe(true);
    }

    latenciesMs.sort((a, b) => a - b);
    const p50 = latenciesMs[Math.floor(latenciesMs.length * 0.5)];
    const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)];

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 9A @primorial/tabula-mcp Gate] 100 JSON-RPC calls: p50=${p50.toFixed(3)} ms · p95=${p95.toFixed(3)} ms (gate < 10.0 ms) · soundness=100.0%`
    );

    expect(p95).toBeLessThan(10.0);
  });

  test('auto-discovers optional @primorial/tabula-enterprise or falls back to Open-Core cleanly', () => {
    const suite = server.getExtensionSuite();
    expect(['tabula-open-core-v2', 'tabula-enterprise-v2']).toContain(suite.suiteName);
  });

  test('Phase S4-B Gate: validates all 5 co-scientist lab tools (dimensions, experiment law + breakdown, scientific text ingest, Ashby materials, conjecture ledger) with 100% soundness', async () => {
    // 1. Dimensional homogeneity & refutation (`tabula_check_dimensions`):
    const homog = await callTool('tabula_check_dimensions', { lhs: 'Pa', rhs: 'N / m^2' });
    expect(homog.mode).toBe('audit');
    expect(homog.details?.homogeneous).toBe(true);

    const inhomog = await callTool('tabula_check_dimensions', { lhs: 'Pa', rhs: 'N' });
    expect(inhomog.mode).toBe('audit');
    expect(inhomog.details?.homogeneous).toBe(false);

    // 2. Multi-regime experiment table discovery + held-out plastic breakdown (`tabula_fit_experiment_table`):
    const hookeFit = await callTool('tabula_fit_experiment_table', {
      xName: 'strain',
      yName: 'stress_mpa',
      rows: [
        { x: 0.001, y: 200 },
        { x: 0.002, y: 400 },
        { x: 0.003, y: 600 },
        { x: 0.004, y: 800 }
      ],
      heldOutRows: [{ x: 0.01, y: 860 }],
      withinRegime: 'linear elastic regime below yield',
      outsideRegime: 'plastic yielding'
    });
    expect(hookeFit.mode).toBe('conjecture');
    expect(hookeFit.details?.brokeOnHeldOut).toBe(true);
    expect(String(hookeFit.details?.outsideRegime)).toContain('confirmed breakdown');

    // Popperian LEE firewall rejects random noise under 2% tolerance:
    const noiseFit = await callTool('tabula_fit_experiment_table', {
      xName: 'trial',
      yName: 'noise',
      rows: [
        { x: 1, y: 17.2 },
        { x: 2, y: 4.9 },
        { x: 3, y: 83.1 },
        { x: 4, y: 29.4 },
        { x: 5, y: 51.8 }
      ],
      tolerancePct: 2
    });
    expect(noiseFit.mode).toBe('ask');

    // 3. Scientific text & quantitative property ingestion (`tabula_ingest_scientific_text`):
    const ingested = await callTool('tabula_ingest_scientific_text', {
      citation: 'arxiv:2612.08800',
      text:
        'Silicon carbide is a ceramic. Silicon carbide has a density of 3160 kilograms per cubic meter. ' +
        'Silicon carbide has an elastic modulus of 410 gigapascals. ' +
        'Structural steel is an alloy. Structural steel has a density of 7850 kilograms per cubic meter. ' +
        'Structural steel has an elastic modulus of 200 gigapascals. ' +
        'Copper has a density of 8960 kilograms per cubic meter.'
    });
    expect(ingested.mode).toBe('teach');
    expect(ingested.details?.propertiesStored).toBe(5);

    // 4. Ashby Pareto materials selection (`tabula_select_materials`):
    const selected = await callTool('tabula_select_materials', {
      objective: 'specific stiffness',
      direction: 'maximize',
      constraints: [{ property: 'density', op: '<=', value: 8000, unit: 'kg / m^3' }]
    });
    expect(selected.mode).toBe('operator');
    expect(selected.details?.winner).toBe('silicon carbide');
    // Copper lacked `elastic modulus` and must be reported in `excludedMissingData`, never imputed!
    expect(
      (selected.details?.excludedMissingData as Array<{ material: string }>).some((m) => m.material === 'copper')
    ).toBe(true);

    // 5. Conjecture ledger inspection (`tabula_list_conjectures`):
    const ledger = await callTool('tabula_list_conjectures', { status: 'supported' });
    expect(ledger.mode).toBe('explanation');
    expect(ledger.text).toContain('stress_mpa');

    // 6. 7-Layer Read-Only Scientific Paper Referee (`tabula_review_paper`):
    const paperReview = await callTool('tabula_review_paper', {
      manuscript: [
        '\\title{Draft Heat Sink Notes}',
        'Let $t$ denote time (s), $T_H = 500\\text{ K}$, and $T_C = 300\\text{ K}$.',
        'We achieve a thermal efficiency of 88% with relaxation factor $\\exp(t)$ \\cite{missingRef2026}.',
        'Polyethylene is a conductor.',
        'Polyethylene is not a conductor.',
        '\\bibitem{known2020} Reference Book (2020).'
      ].join('\n')
    });
    expect(paperReview.mode).toBe('audit');
    expect(paperReview.details?.verdict).toBe('major-errors-detected');
    expect(Number(paperReview.details?.criticalCount)).toBeGreaterThanOrEqual(4);
  });
});
