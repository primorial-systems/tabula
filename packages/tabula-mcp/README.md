# `@primorial/tabula-mcp`

Model Context Protocol (MCP) epistemic memory, symbolic-derivation, and provenance-audit server for **Tabula** (`Apache-2.0`, Primorial Systems).

Every tool response is audited against Tabula's fail-closed soundness invariant (`soundness.sound === true`, `0` dangling traces, `0` unbacked factual assertions):

- `tabula_ask` — Provenance-backed relational, multi-hop taxonomic, and definition queries with honest `'ask'` abstention on ungrounded claims.
- `tabula_teach_fact` — One-shot conversational teaching of positive relational facts, definitions, and explicit exceptions (`negations`), immediately backed in `CompactMemoryBank`.
- `tabula_audit_claim` — Epistemic verification of a candidate claim (`confirmed`, `refuted`, or `unverified`) including multi-hop `is-a` inheritance and signed 3/4-cycle plaquette-holonomy contradiction checks.
- `tabula_derive_math` — Exact arbitrary-precision integer, decimal-rational (`p/q`), modulo/GCD, and linear-equation symbolic derivation with cited rewrite step trace.
- `tabula_propose_conjecture` — Popperian `'conjecture'` analogy generation over structural Jaccard sibling overlap, explicitly tagged `[Conjecture]` with a concrete `falsifiableProbe`.
- `tabula_explain_provenance` — Deterministic plain-English proof & provenance verbalization for the prior answer or a target query.

## Usage (Stdio MCP Server)

```bash
npx @primorial/tabula-mcp
# Optional: bridge live queries to a running Tabula server (`127.0.0.1:8787`):
TABULA_SERVER_URL=http://127.0.0.1:8787 npx @primorial/tabula-mcp
```
