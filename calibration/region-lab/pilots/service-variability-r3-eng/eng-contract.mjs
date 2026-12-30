import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// Only Zod is loaded; no application bootstrap, dotenv, provider or service imports.
const require = createRequire(new URL('../../../../nest-boilerplate/nest-boilerplate/package.json', import.meta.url));
export const { z } = require('zod');
export function check(ok, code) { if (!ok) throw new Error(code); }
export function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  }
  return value;
}
export const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

export const VERSION = 'RL-SV-P1-R3-ENG-1';
export const R2_VERSION = 'RL-SV-P1-R2-OFFLINE-1';
export const R2_RULES_SHA256 = '475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005';

// All 27 R1/R2 safety and accuracy rule values preserved verbatim.
export const RULES = freeze({
  maxRoots: 20000, maxEvents: 160000, maxRowBytes: 2048, maxRawBytes: 32 * 1024 * 1024,
  maxMonitorSamples: 2000, monitorIntervalMs: 500, monitorMaxGapMs: 1000,
  minAvailableBeforeMiB: 2048, minAvailableDuringMiB: 1536, minCpus: 4,
  generatorP99Ms: 5, generatorMaxMs: 50, minSuccesses: 1000,
  maxInputBytes: 90 * 1024, maxEngineEvents: 2000000, maxEngineWallMs: 45000,
  maxEngineBytes: 256 * 1024 * 1024, maxResultBytes: 2 * 1024 * 1024,
  throughputRelative: .10, p50Relative: .15, p50AbsoluteMs: 1,
  p95Relative: .20, p95AbsoluteMs: 2, errorRelative: .20, errorAbsolute: .01,
  improvementRelative: .20, materialGapFloor: .05,
});
check(Object.keys(RULES).length === 27 && hash(RULES) === R2_RULES_SHA256, 'RULES_DRIFT_FROM_R2');

export const ENG_BOUNDS = freeze({
  parentHeapLimitMiB: 256,
  workerHeapLimitMiB: 192,
  maxDescendants: 1,
  handshakeTimeoutMs: 5000,
  maxClockRttNs: 50_000_000,
  caseWallTimeoutMs: 90_000,
  totalWorkTimeoutMs: 300_000,
  cleanupTimeoutMs: 30_000,
  maxTotalArtifactBytes: 64 * 1024 * 1024,
  maxEarlyWakeups: 1000,
  acRequired: true,
});

export const MONITOR_PHASES = freeze(['prelaunch', 'handshake', 'running', 'persisting', 'cleanup', 'complete']);
export const FAILURE_CODES = freeze([
  'WORKER_CRASH', 'HANDSHAKE_TIMEOUT', 'CASE_STALL_TIMEOUT', 'MISSING_OBSERVATIONS',
  'INCOMPLETE_CLEANUP', 'DESCENDANT_LEAK', 'RESOURCE_GATE', 'MONITOR_COVERAGE',
  'GENERATOR_LAG', 'CLOCK_REGRESSION', 'PERSISTENCE_FAILURE', 'UNMODELED_HOLD_OVERHEAD',
]);

const ms = z.number().finite().min(0).max(1_000_000);
const nsString = z.string().regex(/^-?\d{1,24}$/);
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const captureModeSchema = z.enum(['SYNTHETIC', 'PHYSICAL']);

export const rootSchema = z.strictObject({
  id: z.number().int().min(0).max(RULES.maxRoots - 1),
  scheduledMs: ms,
  targetMs: z.number().finite().min(1).max(200),
  stubTargetMs: z.number().finite().min(1).max(200),
  dispatchMs: ms.nullable(),
  serviceStartMs: ms.nullable(),
  serviceEndMs: ms.nullable(),
  stubStartMs: ms.nullable(),
  stubEndMs: ms.nullable(),
  appReleaseMs: ms.nullable(),
  terminalMs: ms.nullable(),
  outcome: z.enum(['SUCCESS', 'DEADLINE', 'QUEUE_FULL', 'UNSENT', 'UNRESOLVED']),
});

export const engMonitorSchema = z.strictObject({
  atMs: ms,
  phase: z.enum(MONITOR_PHASES),
  availableMiB: z.number().finite().nonnegative(),
  descendants: z.number().int().nonnegative().max(32),
});

export const handshakeSchema = z.strictObject({
  parentOriginNs: nsString,
  childOriginNs: nsString,
  handshakeStartParentNs: nsString,
  handshakeEndParentNs: nsString,
  childHandshakeNs: nsString,
  rttNs: z.number().int().min(0).max(ENG_BOUNDS.maxClockRttNs),
  clockOffsetNs: nsString,
});

export const cleanupProofSchema = z.strictObject({
  rootExited: z.boolean(),
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable(),
  activeProcesses: z.number().int().nonnegative().max(64),
  jobEmptyVerified: z.boolean(),
  tempRemoved: z.boolean(),
  cleanupDurationMs: z.number().finite().min(0).max(ENG_BOUNDS.caseWallTimeoutMs),
});

export const engPlanSchema = z.strictObject({
  version: z.literal(VERSION),
  caseId: z.enum(['eng/C/low', 'eng/V/low', 'eng/V/stress', 'eng/V/deadline']),
  phase: z.literal('engineering'),
  family: z.enum(['C', 'V']),
  streamSeed: z.number().int().min(0).max(4294967295),
  rateRps: z.number().finite().positive().max(80),
  warmupMs: z.number().int().min(2000).max(20000),
  measurementMs: z.number().int().min(10000).max(60000),
  drainMs: z.literal(5000),
  deadlineMs: z.literal(2000),
  waitingCapacity: z.literal(100),
  arrivals: z.array(z.strictObject({
    id: z.number().int().nonnegative(),
    scheduledMs: ms,
    targetMs: z.number().finite().min(1).max(200),
    stubTargetMs: z.number().finite().min(1).max(200),
  })).min(1).max(RULES.maxRoots),
  planHash: digestSchema,
});

export function validateEngPlan(value) {
  const p = engPlanSchema.parse(value);
  const { planHash, ...body } = p;
  check(hash(body) === planHash, 'PLAN_HASH');
  check(p.caseId.startsWith(`eng/${p.family}/`), 'PLAN_ID');
  check(p.arrivals.every((r, i) => r.id === i && r.scheduledMs < p.warmupMs + p.measurementMs && (i === 0 || r.scheduledMs > p.arrivals[i - 1].scheduledMs)), 'PLAN_ROOTS');
  check(p.family !== 'C' || p.arrivals.every(r => r.targetMs === 20), 'CONSTANT_TARGET');
  return freeze(p);
}

export const receiptSchema = z.strictObject({
  format: z.literal('RL_SV_ENG_RECEIPT_R3'),
  version: z.literal(VERSION),
  packetId: z.string().min(1).max(128),
  packetSha256: digestSchema,
  baselineHash: digestSchema,
  rulesSha256: z.literal(R2_RULES_SHA256),
  authorized: z.boolean(),
  physicalExecutionAuthorized: z.boolean(),
  attemptsAuthorized: z.number().int().min(0).max(1),
  automaticRetry: z.literal(false),
  authorizedAt: z.string().nullable(),
  authorizedBy: z.string().nullable(),
});

export const attemptLedgerSchema = z.strictObject({
  format: z.literal('RL_SV_ENG_ATTEMPT_R3'),
  runId: z.string().min(1).max(128),
  packetSha256: digestSchema,
  startedAt: z.string().min(1),
  attemptConsumed: z.literal(true),
  automaticRetry: z.literal(false),
});

export const statusSeparationSchema = z.strictObject({
  engineeringValid: z.boolean(),
  numericalAccepted: z.boolean(),
  releaseAccepted: z.boolean(),
  productionCalibrated: z.literal(false),
});

export function validateHandshake(value) {
  const h = handshakeSchema.parse(value);
  const start = BigInt(h.handshakeStartParentNs);
  const end = BigInt(h.handshakeEndParentNs);
  const child = BigInt(h.childHandshakeNs);
  const pOrigin = BigInt(h.parentOriginNs);
  const cOrigin = BigInt(h.childOriginNs);
  check(start >= pOrigin && end >= start, 'HANDSHAKE_CLOCK_REGRESSION');
  check(child >= cOrigin, 'HANDSHAKE_CHILD_CLOCK_REGRESSION');
  const rtt = end - start;
  check(rtt === BigInt(h.rttNs) && rtt <= BigInt(ENG_BOUNDS.maxClockRttNs), 'HANDSHAKE_RTT_BOUNDS');
  const expectedOffset = child - (start + rtt / 2n);
  check(BigInt(h.clockOffsetNs) === expectedOffset, 'HANDSHAKE_OFFSET_MISMATCH');
  return freeze(h);
}

export function percentile(values, fraction) {
  check(values.length > 0 && fraction > 0 && fraction <= 1 && values.every(v => Number.isFinite(v) && v >= 0), 'QUANTILE_INPUT');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}
