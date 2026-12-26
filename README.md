# `tabula` — Continual Epistemic Learning & Zero-Hallucination Reasoning Engine

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9_Strict-3178C6.svg)](./package.json)
[![Node 22+](https://img.shields.io/badge/Node.js-22%2B_(node%3Asqlite)-emerald.svg)](./.github/workflows/ci.yml)
[![Primorial Systems](https://img.shields.io/badge/Primorial_Systems-Open_Core-purple.svg)](https://primorialsystems.com)

**`tabula`** is the continual epistemic learning and symbolic-associative cognitive engine from [**Primorial Systems**](https://primorialsystems.com).

Unlike frozen-weight LLMs and RAG prompt wrappers that conflate fluent guesswork (*doxa*) with verified knowledge (*epistēmē*), **Tabula** maintains an inspectable, living slate (`SQLite` WAL) of vocabulary traces, corroborated relation graphs, Frequency-Domain Holographic Reduced Representations (FHRR), MDL-induced operators, call-by-value algebraic rewrite rules, and Popperian scientific conjectures:

- **Store-Entailed Soundness (`0` Unbacked Assertions, Lean 4 Verified):** Every spoken factual assertion carries recorded provenance (`traceIds`, `edges`, `ruleIds`) audited against `soundness.ts` (`S ⊢ c`) and formally verified in Lean 4 + Mathlib4 ([`PrimorialLean/TabulaSoundness.lean`](https://github.com/primorial-systems/primorial-lean/blob/main/PrimorialLean/TabulaSoundness.lean), `0 sorry`). When Tabula lacks a derivation, it hedges single-source inferences, proposes a labeled conjecture with an explicit experimental falsifier (`say.falsifier`), or asks to be taught—and answers `"No"` *strictly* from confirmed-false evidence (`no_unearned_no`) rather than closed-world silence.
- **Strict Inversion of the LLM (`Chaperone`):** An external or local LLM (such as Primorial Systems' sub-`8%` `FP32` [`15.81 GiB` language / `17.87 GB` w/ vision] [`lonestar108/Qwen4-35B-A3B-Primorial-Sub8pct-GGUF`](https://huggingface.co/lonestar108/Qwen4-35B-A3B-Primorial-Sub8pct-GGUF) or [`lonestar108/Qwen4-35B-A3B-Primorial-Gauge-Q4K-GGUF`](https://huggingface.co/lonestar108/Qwen4-35B-A3B-Primorial-Gauge-Q4K-GGUF)) never speaks as Tabula. It is strictly confined to proposing candidate curriculum/rules and grading creative practice—and is continuously audited by `graderCheck.ts` against ground truth.
- **Continual Real-Time Learning Under One Forgetting Law:** Traces, transition weights, behavioral drive weights, and induced rules evolve continuously under FSRS retrievability scheduling, while teacher-to-student handover ($\lambda$) emerges automatically from Wilson lower-bound agreement mass.
- **One-Shot Conversational Learning & World-Feedback Grading (`6/6` Person-Test Shapes):** Ingests declaratives directly in dialogue with automatic vocabulary growth, questions contradicting `is-a` or denied claims instead of silently overwriting, extrapolates shared-edge analogies strictly as labeled confirmation guesses (`meter: 'guessed'`), and grades prior provenance from natural-language confirmations/corrections.
- **Generator + Refuter Science & Positional Rational Arithmetic:** Speaks live Popperian conjectures (`mode: 'conjecture'`) wired strictly to its own induced conversion rules (`liveScienceScales`), `measured-in` graph edges (`liveScienceQuantities`), and ingested magnitude bounds (`liveScienceMagnitudeBounds`)—paired with positional digit long division (`dig.div` / `dig.mod`) and digit-backed exact rationals (`rat.dq`) so multi-dollar decimals and physical laws derive in hundreds of rewrite steps without floating-point drift.
- **`SurfaceOS` Spectral, Algebraic & Thermodynamic Primitives (Null-Model Gated):** Integrates `PrimorialRingSSM` (coprime CRT delay rings + Murmur3 `fmix32` avalanche hashing achieving `100.0%` exact `1,000`-turn episodic lag recall at `0.0%` unseen FP), `DivisorHasseLattice` (`BigInt` prime-LCM taxonomic codes with `O(1)` divisibility entailment, `0.000` sibling bleed, and exception-safe Hasse-LCA MDL subsumption compaction), Kirchhoff/Kron `R_eff` surgical multi-hop blame (`100%` fault isolation, `17.3×` lower collateral loss) + active `ΔH_Kirchhoff` curiosity + `+18.24 dB` `Chiral108GraphLayer` isolation, $\mathbb{Z}_2$ plaquette-holonomy contradiction detection + Lean-verified anti-mobbing second-order counterfactual belief revision, and `DarkTrap` quadratic-zero absorbing-state drive temperature ($T_{\mathrm{dark}}(0) = 0$).
- **Sub-2 ms 50k-Trace SoA Recall, Binary SQLite Compaction & MCP Epistemic Serving:** Unboxed `8×32`-bit register bitmask + SoA `CompactMemoryBank` (`1.61 ms` recall at `50,000` traces, `98.4×` speedup), vectorized `PrimeOscillatorField` (`0.018 ms`/tick, `34.1×` speedup), `TAB2 q8` binary SQLite persistence (`25.02 MB` at `50k` traces, `2.03 ms` p50 dirty-row upserts), two-tier Chaperone grading (`8.08×` throughput with automatic `checkGrader` fallback), and `@primorial/tabula-mcp` (`0.217 ms` p95 JSON-RPC 2.0 MCP serving across 6 soundness-audited tools).

Architecture, empirical benchmarks, and negative/null-model ablations:
- Academic LaTeX preprint: [`docs/papers/Tabula_Epistemic_Learning_Preprint.tex`](./docs/papers/Tabula_Epistemic_Learning_Preprint.tex) ([PDF on primorialsystems.com](https://primorialsystems.com/downloads/Tabula_Epistemic_Learning_Preprint.pdf))
- Extended architecture reference: [`docs/observer-paper.md`](./docs/observer-paper.md)
- Null-arm memory substrate ablations: [`docs/NULL_ARMS.md`](./docs/NULL_ARMS.md)
- Science & mathematics operator specification: [`docs/SCIENCE_OPERATORS.md`](./docs/SCIENCE_OPERATORS.md)
- Synthetic mind & network-closure entropy roadmap: [`docs/SYNTHETIC_MIND.md`](./docs/SYNTHETIC_MIND.md)

---

## Monorepo Layout

```text
packages/tabula-core     @primorial/tabula-core — the associative & holographic substrate
                         (prime oscillator field, sedenion memory field, FHRR relational
                         hologram, SoA register-bitmask compact & sharded semantic memory
                         banks, PrimorialRingSSM, fail-closed SafetyMonitor). Browser + Node.

packages/tabula-mcp      @primorial/tabula-mcp — JSON-RPC 2.0 Model Context Protocol (MCP)
                         epistemic memory, symbolic math derivation & provenance-audit server
                         (tabula_ask, tabula_teach_fact, tabula_audit_claim, tabula_derive_math,
                         tabula_propose_conjecture, tabula_explain_provenance) + Python MCP
                         client bridge (packages/tabula-mcp/python/tabula_client.py) & optional
                         `@primorial/tabula-enterprise` plugin auto-discovery.

apps/web                 @primorial/tabula-web — the continual learning server & thin UI:
                         TeacherAgent (teach → ask → grade → reinforce loop with FSRS),
                         conversational stack (memorized → operators → MDL shells →
                         rewrite rules → science operators → grounded critic → ask),
                         binary-compacted Node + node:sqlite observer server (port 8787), and
                         a thin 18-module Vite + React 18 introspection & chat client.
```

---

## Primorial Systems Open-Core Ecosystem

`tabula` integrates alongside the companion open-source repositories at [`github.com/primorial-systems`](https://github.com/primorial-systems):

| Repository | Role in Ecosystem |
| :--- | :--- |
| **[`tabula`](https://github.com/primorial-systems/tabula)** *(this repo)* | Continual epistemic cognitive engine, provenance-audited reasoning, MDL rule induction & Popperian conjecture/refutation (`Apache-2.0`) |
| **[`surfaceos`](https://github.com/primorial-systems/surfaceos)** | Write-once physical & representational AI SDK (`PrimorialRingSSM`, `DivisorHasseEmbedding`, `DtNSchurLayer2D`, `DarkTrapOptimizer`, `primorial-llm` optimizer, `Apache-2.0`) |
| **[`primorial-lean`](https://github.com/primorial-systems/primorial-lean)** | Zero-`sorry` Lean 4 + Mathlib4 formal proofs of Tabula store-entailed soundness (`PrimorialLean.TabulaSoundness`), prime-lattice, Kirchhoff/Schur, and Dark-Trap invariants (`Apache-2.0`) |
| **[`uma-hardware-starter`](https://github.com/primorial-systems/uma-hardware-starter)** | Open Day-1 `5×5` 3D-printable computational surface lattice, ESP32 firmware & WebSerial console (`Apache-2.0`) |

**Recommended Local Chaperone Checkpoint (Zero Cloud API Required — Now Fits `24 GB` / `32 GB` Macs & GPUs):**
Serve **[`lonestar108/Qwen4-35B-A3B-Primorial-Sub8pct-GGUF`](https://huggingface.co/lonestar108/Qwen4-35B-A3B-Primorial-Sub8pct-GGUF)** (`15.81 GiB` language / `17.87 GB` w/ `mmproj-BF16`, `7.53%` of `FP32`, `2.025×` smaller than `Q4_K`, native `1M` context), [`lonestar108/Qwen4-35B-A3B-Primorial-Gauge-Q4K-GGUF`](https://huggingface.co/lonestar108/Qwen4-35B-A3B-Primorial-Gauge-Q4K-GGUF) (`35.27 GB`), or [`lonestar108/TinyLlama-1.1B-Chat-Primorial-MX-W4A4`](https://huggingface.co/lonestar108/TinyLlama-1.1B-Chat-Primorial-MX-W4A4) locally via LM Studio or `llama.cpp` on `http://127.0.0.1:1234/v1` and copy `apps/web/.env.example` to `apps/web/.env`.

---

## Quickstart & Development

Requires **Node.js 22+** (uses built-in `node:sqlite` with zero native C++ addon compilation).

```bash
npm install                                          # install monorepo workspaces
npm run build --workspace @primorial/tabula-core     # build CJS + ESM core dist
npm run typecheck                                    # strict tsc --noEmit across workspaces
npm test                                             # fast deterministic unit & soundness gates
npm run build                                        # production build (core + thin Vite client)

# Start the persistent Tabula server (port 8787) + Vite UI (port 5173) together:
npm run dev:all

# Or run headlessly / via CLI:
npm run server       # persistent observer & autonomous classroom server (127.0.0.1:8787)
npm run train        # batch-train a vocabulary deck (--words N, --shards K)
npm run classroom    # headless autonomous self-training loop
npm run chat         # interactive CLI chat against a trained Tabula record
```

> **Security by default:** The Tabula server binds `127.0.0.1` and enforces strict `Host` (DNS-rebinding) and `Origin` (CORS) allowlists plus server-issued grade tokens. Exposing beyond loopback requires explicit opt-in via `OBSERVER_HOST`, `OBSERVER_ALLOWED_HOSTS`, and `OBSERVER_CORS_ORIGIN` in `apps/web/.env`.

---

## Programmatic & Falsification Benchmarks

```bash
npm run test:bench         # full 20k-trace recall, shard-routing, CI gates & server parity
npm run margin-bench       # recognition margin + top-1 recall
npm run falsifier-bench    # centered-sketch falsifier ablation
npm run grounded-bench     # grounded-composition zero-fabrication gate
npm run p1-relations-bench # multi-hop relational answerability & precision
npm run ask-audit          # evasion & epistemic honesty audit across the 20k deck
npm run council-bench      # multi-observer specialist resonance & niche formation
```

---

## License & Citation

Released under the [Apache License 2.0](./LICENSE) © 2026 Primorial Systems / Sebastian Schepis. Citation metadata is provided in [`CITATION.cff`](./CITATION.cff).
