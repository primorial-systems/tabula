/**
 * Optional Extension Ports for `@primorial/tabula-core` (Phase 14A).
 *
 * Defines five clean, domain-neutral plugin contracts so external packages can
 * register specialized candidate disambiguation, sequence holonomy, multi-peer
 * council anomaly isolation, dynamic search-budget allocation, and subspace-scoped
 * fast-weight editing without introducing proprietary coupling into Open-Core.
 *
 * When no external suite is attached, `createDefaultOpenCoreExtensions()` provides
 * deterministic Apache-2.0 Tier-1 implementations out of the box.
 */

import { composeOctonionPhrase, octonionBornSimilarity } from '../semantic/OctonionComposition';

// ── 1. Candidate Disambiguation Port ────────────────────────────────────────

export interface DisambiguationCandidateInput {
  readonly id: string;
  readonly score: number;
  readonly contextSupport: number;
  readonly primes?: readonly number[];
}

export interface DisambiguationDecision {
  readonly winnerId: string | null;
  readonly splitMargin: number;
  readonly abstain: boolean;
}

export interface CandidateDisambiguatorPort {
  readonly portVersion: '1.0';
  disambiguate(
    candidates: readonly DisambiguationCandidateInput[],
    options?: { minMargin?: number }
  ): DisambiguationDecision;
}

// ── 2. Sequence Holonomy Port ───────────────────────────────────────────────

export interface SequenceStepToken {
  readonly symbol: string;
  readonly primes: readonly number[];
}

export interface SequenceHolonomyState {
  readonly stateVector: readonly number[];
  readonly invariantKey: string;
}

export interface SequenceHolonomyPort {
  readonly portVersion: '1.0';
  encodeSequence(steps: readonly SequenceStepToken[]): SequenceHolonomyState;
  sequenceDivergence(
    seqA: readonly SequenceStepToken[],
    seqB: readonly SequenceStepToken[]
  ): number;
}

// ── 3. Council Anomaly Isolation Port ───────────────────────────────────────

export interface CouncilPeerVerdictInput {
  readonly peerId: string;
  readonly claimKey: string;
  readonly confidence: number;
  readonly citedEdgeKeys: readonly string[];
}

export interface CouncilIsolationVerdict {
  readonly trustedPeerIds: readonly string[];
  readonly isolatedPeerIds: readonly string[];
  readonly anomalyScores: Readonly<Record<string, number>>;
}

export interface CouncilIsolationPort {
  readonly portVersion: '1.0';
  isolateAnomalousPeers(verdicts: readonly CouncilPeerVerdictInput[]): CouncilIsolationVerdict;
}

// ── 4. Dynamic Search & Fuel Resource Allocator Port ────────────────────────

export interface ProofBranchDescriptor {
  readonly branchId: string;
  readonly fluxMagnitude: number;
  readonly obstacleKeys?: readonly string[];
}

export interface ResourceAllocationPlan {
  readonly fuelByBranch: Readonly<Record<string, number>>;
  readonly distinctEquivalenceClasses: number;
  readonly prioritizedBranchIds: readonly string[];
}

export interface ResourceAllocatorPort {
  readonly portVersion: '1.0';
  allocateSearchBudget(
    branches: readonly ProofBranchDescriptor[],
    totalFuel: number
  ): ResourceAllocationPlan;
}

// ── 5. Subspace-Scoped Online Knowledge Editor Port ─────────────────────────

export interface ScopedEditResult {
  readonly updatedWeights: Float64Array;
  readonly coreSubspaceDrift: number;
  readonly appliedGain: number;
}

export interface KnowledgeEditorPort {
  readonly portVersion: '1.0';
  applyScopedEdit(
    baseWeights: Float64Array,
    channelPrimes: readonly number[],
    targetDelta: Float64Array,
    options?: { learningRate?: number; observedDrift?: number }
  ): ScopedEditResult;
}

// ── Unified Extension Suite & Open-Core Tier-1 Defaults ─────────────────────

export interface TabulaExtensionSuite {
  readonly suiteName: string;
  readonly disambiguator: CandidateDisambiguatorPort;
  readonly sequenceHolonomy: SequenceHolonomyPort;
  readonly councilIsolation: CouncilIsolationPort;
  readonly resourceAllocator: ResourceAllocatorPort;
  readonly knowledgeEditor: KnowledgeEditorPort;
}

class LinearMarginDisambiguator implements CandidateDisambiguatorPort {
  readonly portVersion = '1.0' as const;

  disambiguate(
    candidates: readonly DisambiguationCandidateInput[],
    options?: { minMargin?: number }
  ): DisambiguationDecision {
    if (candidates.length === 0) return { winnerId: null, splitMargin: 0, abstain: true };
    if (candidates.length === 1) return { winnerId: candidates[0].id, splitMargin: 1, abstain: false };
    const sorted = [...candidates].sort(
      (a, b) => b.score + 0.25 * b.contextSupport - (a.score + 0.25 * a.contextSupport)
    );
    const s1 = sorted[0].score + 0.25 * sorted[0].contextSupport;
    const s2 = sorted[1].score + 0.25 * sorted[1].contextSupport;
    const margin = s1 > 1e-12 ? Math.max(0, (s1 - s2) / s1) : 0;
    const minMargin = options?.minMargin ?? 0.05;
    if (margin < minMargin) {
      return { winnerId: null, splitMargin: margin, abstain: true };
    }
    return { winnerId: sorted[0].id, splitMargin: margin, abstain: false };
  }
}

class OctonionSequenceHolonomy implements SequenceHolonomyPort {
  readonly portVersion = '1.0' as const;

  encodeSequence(steps: readonly SequenceStepToken[]): SequenceHolonomyState {
    const phrase = steps.map((s) => s.symbol).join(' ');
    const oct = composeOctonionPhrase(phrase);
    const vec = Array.from(oct);
    const key = vec.map((v) => v.toFixed(4)).join(',');
    return { stateVector: vec, invariantKey: key };
  }

  sequenceDivergence(
    seqA: readonly SequenceStepToken[],
    seqB: readonly SequenceStepToken[]
  ): number {
    const a = this.encodeSequence(seqA).stateVector;
    const b = this.encodeSequence(seqB).stateVector;
    return Math.max(0, Math.min(1, 1 - octonionBornSimilarity(a, b)));
  }
}

class MajorityOverlapCouncilIsolation implements CouncilIsolationPort {
  readonly portVersion = '1.0' as const;

  isolateAnomalousPeers(verdicts: readonly CouncilPeerVerdictInput[]): CouncilIsolationVerdict {
    if (verdicts.length === 0) {
      return { trustedPeerIds: [], isolatedPeerIds: [], anomalyScores: {} };
    }
    const claimCounts = new Map<string, number>();
    for (const v of verdicts) {
      claimCounts.set(v.claimKey, (claimCounts.get(v.claimKey) ?? 0) + 1);
    }
    let majorityClaim = verdicts[0].claimKey;
    let bestCount = 0;
    for (const [k, cnt] of claimCounts) {
      if (cnt > bestCount) {
        bestCount = cnt;
        majorityClaim = k;
      }
    }

    const trustedPeerIds: string[] = [];
    const isolatedPeerIds: string[] = [];
    const anomalyScores: Record<string, number> = {};
    for (const v of verdicts) {
      const disagrees = v.claimKey !== majorityClaim && bestCount >= 2;
      const score = disagrees ? Math.min(1, 0.5 + 0.5 * v.confidence) : 0;
      anomalyScores[v.peerId] = score;
      if (disagrees) isolatedPeerIds.push(v.peerId);
      else trustedPeerIds.push(v.peerId);
    }
    return { trustedPeerIds, isolatedPeerIds, anomalyScores };
  }
}

class ProportionalResourceAllocator implements ResourceAllocatorPort {
  readonly portVersion = '1.0' as const;

  allocateSearchBudget(
    branches: readonly ProofBranchDescriptor[],
    totalFuel: number
  ): ResourceAllocationPlan {
    if (branches.length === 0 || totalFuel <= 0) {
      return { fuelByBranch: {}, distinctEquivalenceClasses: 0, prioritizedBranchIds: [] };
    }
    const weights = branches.map((b) => Math.max(1e-3, Math.abs(b.fluxMagnitude)));
    const sumW = weights.reduce((a, b) => a + b, 0);
    const fuelByBranch: Record<string, number> = {};
    const classSet = new Set<string>();
    branches.forEach((b, idx) => {
      fuelByBranch[b.branchId] = Math.max(1, Math.floor((totalFuel * weights[idx]) / sumW));
      classSet.add((b.obstacleKeys ?? []).join('|'));
    });
    const prioritizedBranchIds = [...branches]
      .sort((a, b) => Math.abs(b.fluxMagnitude) - Math.abs(a.fluxMagnitude))
      .map((b) => b.branchId);
    return {
      fuelByBranch,
      distinctEquivalenceClasses: classSet.size,
      prioritizedBranchIds
    };
  }
}

class UniformGradientKnowledgeEditor implements KnowledgeEditorPort {
  readonly portVersion = '1.0' as const;

  applyScopedEdit(
    baseWeights: Float64Array,
    channelPrimes: readonly number[],
    targetDelta: Float64Array,
    options?: { learningRate?: number; observedDrift?: number }
  ): ScopedEditResult {
    const lr = Math.max(0, options?.learningRate ?? 0.1);
    const n = Math.min(baseWeights.length, targetDelta.length);
    const out = new Float64Array(baseWeights);
    let coreDriftSq = 0;
    for (let i = 0; i < n; i += 1) {
      const step = lr * targetDelta[i];
      out[i] += step;
      const p = channelPrimes[i] ?? 0;
      if (p === 2 || p === 3) coreDriftSq += step * step;
    }
    return {
      updatedWeights: out,
      coreSubspaceDrift: Math.sqrt(coreDriftSq),
      appliedGain: lr
    };
  }
}

export function createDefaultOpenCoreExtensions(): TabulaExtensionSuite {
  return {
    suiteName: 'tabula-open-core-v2',
    disambiguator: new LinearMarginDisambiguator(),
    sequenceHolonomy: new OctonionSequenceHolonomy(),
    councilIsolation: new MajorityOverlapCouncilIsolation(),
    resourceAllocator: new ProportionalResourceAllocator(),
    knowledgeEditor: new UniformGradientKnowledgeEditor()
  };
}

export function isTabulaExtensionSuite(candidate: unknown): candidate is TabulaExtensionSuite {
  if (typeof candidate !== 'object' || candidate === null) return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.suiteName === 'string' &&
    typeof obj.disambiguator === 'object' &&
    obj.disambiguator !== null &&
    typeof obj.sequenceHolonomy === 'object' &&
    obj.sequenceHolonomy !== null &&
    typeof obj.councilIsolation === 'object' &&
    obj.councilIsolation !== null &&
    typeof obj.resourceAllocator === 'object' &&
    obj.resourceAllocator !== null &&
    typeof obj.knowledgeEditor === 'object' &&
    obj.knowledgeEditor !== null
  );
}

/**
 * Dynamically discover and load an optional `@primorial/tabula-enterprise`
 * plugin package at runtime (Node/browser-safe; falls back cleanly to
 * `createDefaultOpenCoreExtensions()` when not installed).
 */
export async function loadOptionalExtensionSuite(options: {
  packageName?: string;
  fallbackModulePath?: string;
} = {}): Promise<TabulaExtensionSuite> {
  const pkgName = options.packageName ?? '@primorial/tabula-enterprise';
  // Preserve native ESM `import()` even when compiled to CommonJS (`tsc`), so ESM plugins
  // and `file://` URLs load identically across CJS (`tabula-mcp`) and ESM (`tabula-web`).
  const dynamicImport = new Function('specifier', 'return import(specifier);') as (
    specifier: string
  ) => Promise<Record<string, unknown>>;

  const tryLoadModule = async (specifier: string): Promise<TabulaExtensionSuite | null> => {
    try {
      const mod = await dynamicImport(specifier);
      const factory =
        typeof mod.createEnterpriseExtensionSuite === 'function'
          ? mod.createEnterpriseExtensionSuite
          : typeof mod.default === 'function'
            ? mod.default
            : null;
      if (factory !== null) {
        const suite = (factory as () => unknown)();
        if (isTabulaExtensionSuite(suite)) return suite;
      }
      if (isTabulaExtensionSuite(mod.enterpriseSuite)) return mod.enterpriseSuite;
    } catch {
      // Plugin not installed or inaccessible in this runtime — fall through.
    }
    return null;
  };

  const direct = await tryLoadModule(pkgName);
  if (direct !== null) return direct;

  // In Node environments, also check TABULA_ENTERPRISE_PATH / fallbackModulePath / sibling checkout
  const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (isNode) {
    try {
      const fsModId = 'node:fs';
      const pathModId = 'node:path';
      const urlModId = 'node:url';
      const fs = (await import(fsModId)) as typeof import('node:fs');
      const path = (await import(pathModId)) as typeof import('node:path');
      const { pathToFileURL } = (await import(urlModId)) as typeof import('node:url');

      const candidates: string[] = [];
      if (typeof process.env.TABULA_ENTERPRISE_PATH === 'string' && process.env.TABULA_ENTERPRISE_PATH.trim()) {
        candidates.push(process.env.TABULA_ENTERPRISE_PATH.trim());
      }
      if (typeof options.fallbackModulePath === 'string' && options.fallbackModulePath.trim()) {
        candidates.push(options.fallbackModulePath.trim());
      }
      const cwd = process.cwd();
      candidates.push(
        path.resolve(cwd, '../tabula-enterprise/dist/index.js'),
        path.resolve(cwd, '../../tabula-enterprise/dist/index.js'),
        path.resolve(cwd, '../../../tabula-enterprise/dist/index.js')
      );

      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          const loaded = await tryLoadModule(pathToFileURL(candidate).href);
          if (loaded !== null) return loaded;
        }
      }
    } catch {
      // Ignore path probing errors and fall back to Open-Core defaults.
    }
  }

  return createDefaultOpenCoreExtensions();
}
