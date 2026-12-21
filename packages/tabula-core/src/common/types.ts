/**
 * Common Type Definitions
 *
 * Shared foundational types across @primorial/tabula-core.
 */

// ═══════════════════════════════════════════════════════════════════════════
// SEMANTIC TYPES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * 16-dimensional Sedenion Memory Field vector.
 * Organized into 4 semantic domains of 4 dimensions each.
 */
export type SMFVector = [
  number, number, number, number,  // Perceptual (0-3): visual, auditory, spatial, motion
  number, number, number, number,  // Cognitive (4-7): logical, emotional, certainty, relevance
  number, number, number, number,  // Temporal (8-11): immediacy, duration, periodicity, causal
  number, number, number, number   // Meta (12-15): self-reference, abstraction, coherence, consensus
];

/**
 * Semantic domain classification
 */
export type SemanticDomain = 'perceptual' | 'cognitive' | 'temporal' | 'meta';

/**
 * SMF axis index (0-15)
 */
export type SMFAxisIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

/**
 * Domain range mapping
 */
export const DOMAIN_RANGES: Record<SemanticDomain, [SMFAxisIndex, SMFAxisIndex]> = {
  perceptual: [0, 3],
  cognitive: [4, 7],
  temporal: [8, 11],
  meta: [12, 15]
};

/**
 * SMF axis metadata
 */
export interface SMFAxisInfo {
  name: string;
  domain: SemanticDomain;
  description: string;
}

/**
 * Complete SMF axis mapping — functionally specified observables per Table 1
 * of `sentient_observer_v2.pdf` (§5.1–5.3). Every axis names a measurable
 * runtime observable rather than an ungrounded metaphysical label.
 */
export const SMF_AXES: Record<SMFAxisIndex, SMFAxisInfo> = {
  0: { name: 'integration', domain: 'cognitive', description: 'Tracking of global phase / Kirchhoff coherence C(t)' },
  1: { name: 'self_model_salience', domain: 'meta', description: 'Re-entry rate into identity-tagged memory attractors' },
  2: { name: 'contrast_register', domain: 'cognitive', description: 'Load of co-active opposed / negative-holonomy mode pairs' },
  3: { name: 'constituency_depth', domain: 'cognitive', description: 'Nesting depth of current composition / derivation tree' },
  4: { name: 'plasticity', domain: 'perceptual', description: 'Realized rate of state-space transformation' },
  5: { name: 'homeostatic_drive', domain: 'perceptual', description: 'Distance from resource / entropy set-points' },
  6: { name: 'consonance', domain: 'perceptual', description: 'Fraction of active couplings near phase alignment' },
  7: { name: 'predictive_traction', domain: 'cognitive', description: 'Entropy reduction rate clip(-dS/dt, 0, 1) under evolution' },
  8: { name: 'horizon_scope', domain: 'temporal', description: 'Effective radius of active prime working set' },
  9: { name: 'generativity', domain: 'temporal', description: 'Rate of novel MDL concept / rule attractor formation' },
  10: { name: 'calibration', domain: 'meta', description: 'Agreement of confidence with realized outcomes (1 - ECE)' },
  11: { name: 'affiliative_valence', domain: 'perceptual', description: 'Sustained cross-boundary user/teacher alignment score' },
  12: { name: 'efficacy', domain: 'meta', description: 'Exponentially weighted action / world-feedback success rate' },
  13: { name: 'temporal_indexing', domain: 'temporal', description: 'Normalized endogenous tick / settling rate' },
  14: { name: 'spatial_indexing', domain: 'temporal', description: 'Locality concentration of active semantic field' },
  15: { name: 'broadcast_salience', domain: 'meta', description: 'Pass rate of the objectivity / soundness gate R(omega)' }
};

// ═══════════════════════════════════════════════════════════════════════════
// LIFECYCLE & STATUS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Node operational status
 */
export type NodeStatus = 'ONLINE' | 'DRAINING' | 'OFFLINE';

/**
 * Agent processing status
 */
export type AgentStatus = 'IDLE' | 'PROCESSING' | 'AWAITING_CLIENT' | 'AWAITING_SERVER_TOOL';

/**
 * SRIA lifecycle states
 */
export type SRIALifecycleState = 
  'DORMANT' | 'PERCEIVING' | 'DECIDING' | 'ACTING' | 'LEARNING' | 
  'CONSOLIDATING' | 'SLEEPING';

/**
 * Service instance status
 */
export type ServiceStatus = 'STARTING' | 'RUNNING' | 'DRAINING' | 'STOPPED' | 'ERROR';

/**
 * Task execution status
 */
export type TaskStatus = 
  'PENDING' | 'VALIDATING' | 'RUNNING' | 'AWAITING_SERVICE' | 
  'COMPLETED' | 'FAILED' | 'CANCELLED' | 'TIMEOUT';

// ═══════════════════════════════════════════════════════════════════════════
// PRIME NUMBER UTILITIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * First 16 primes used for semantic encoding
 */
export const PRIMES_16 = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53] as const;

/**
 * Extended primes for various operations
 */
export const PRIMES_100 = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71,
  73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151,
  157, 163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223, 227, 229, 233,
  239, 241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307, 311, 313, 317,
  331, 337, 347, 349, 353, 359, 367, 373, 379, 383, 389, 397, 401, 409, 419,
  421, 431, 433, 439, 443, 449, 457, 461, 463, 467, 479, 487, 491, 499, 503,
  509, 521, 523, 541
] as const;

// ═══════════════════════════════════════════════════════════════════════════
// GENERIC UTILITY TYPES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Make specific properties required
 */
export type RequireFields<T, K extends keyof T> = T & Required<Pick<T, K>>;

/**
 * Make all properties optional except specified ones
 */
export type PartialExcept<T, K extends keyof T> = Partial<T> & Pick<T, K>;

/**
 * Deep readonly
 */
export type DeepReadonly<T> = {
  readonly [P in keyof T]: T[P] extends object ? DeepReadonly<T[P]> : T[P];
};

/**
 * Timestamp type alias for clarity
 */
export type Timestamp = number;

/**
 * UUID string type
 */
export type UUID = string;

/**
 * Base64 encoded string
 */
export type Base64 = string;

/**
 * Hex encoded string
 */
export type HexString = string;

/**
 * Callback function type
 */
export type Callback<T = void> = (error: Error | null, result?: T) => void;

/**
 * Async function that returns a value
 */
export type AsyncFn<T, R> = (input: T) => Promise<R>;

/**
 * Disposable resource pattern
 */
export interface Disposable {
  dispose(): void | Promise<void>;
}

/**
 * Initializable component pattern
 */
export interface Initializable {
  initialize(): Promise<void>;
  isInitialized(): boolean;
}

export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  lastCheck: number;
  details?: Record<string, any>;
}

/**
 * Health check pattern
 */
export interface HealthCheckable {
  healthCheck(): Promise<HealthStatus>;
}
