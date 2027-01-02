import fs from 'node:fs';
import path from 'node:path';
import {
  RULES,
  canonical,
  check,
  freeze,
  hash,
} from '../service-variability-r2/contract.mjs';
import { sha256File } from '../service-variability-followup-r1/contract.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../service-variability-r3-eng-v3/v6-host-adapter.mjs';

export const CONFIRMATORY_VERSION = 'RL-SV-CONFIRMATORY-R1';
export const CONFIRMATORY_DESIGN_SHA256 = 'a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac';
export const R2_RULES_SHA256 = hash(RULES);
export const OFFLINE_RECORD_FORMAT = 'RL_SV_CONFIRMATORY_OFFLINE_RECORD_R1';
export const TRANSCRIPT_FORMAT = 'RL_SV_CONFIRMATORY_TRANSCRIPT_R1';
export const FINALIZATION_RECORD_FORMAT = 'RL_SV_CONFIRMATORY_FINALIZATION_R1';
export const FINALIZATION_CONFLICT_FORMAT = 'RL_SV_CONFIRMATORY_FINALIZATION_CONFLICT_R1';
export const OBSERVER_ACK_FORMAT = 'RL_SV_CONFIRMATORY_OBSERVER_ACK_R1';
export const CONTINUATION_GRANT_FORMAT = 'RL_SV_CONFIRMATORY_CONTINUATION_GRANT_R1';
export const RAW_RESERVATION_FORMAT = 'RL_SV_CONFIRMATORY_RAW_RESERVATION_R1';
export const RAW_RESERVATION_MAX_BYTES = 512;
export const AUTHORITATIVE_COMMIT_POINT = 'CONTINUATION_GRANT_ATOMIC_RENAME';
export const COLLECTION_PIN_CONTRACT_VERSION = 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1';
export const PIN_INTACT_OK_TOKEN = 'PIN_INTACT_CONFIRMED';
export const ADMITTED_MARKER_MAX_BYTES = 512;
export const STUDY_LOCK_MAX_BYTES = 512;
export const FAILURE_EVIDENCE_RESERVE_BYTES = 65536;

export const CONFIRMATORY_METRICS_KEYS = freeze([
  'errorRate',
  'failures',
  'offered',
  'p50Ms',
  'p95Ms',
  'successes',
  'throughputRps',
  'unresolved',
]);

export const OFFLINE_RECORD_PREHASH_KEYS = freeze([
  'candidate',
  'diagnosticOnly',
  'errorCode',
  'family',
  'fitHash',
  'fitTier',
  'format',
  'inputHash',
  'invocationId',
  'isAblationExtra',
  'isIn15SeedPanel',
  'isPrimaryConfirmatory',
  'metrics',
  'packetSha256',
  'rho',
  'roleKey',
  'seed',
  'slotId',
  'status',
  'version',
]);

export const OFFLINE_RECORD_PERSISTED_KEYS = freeze([
  ...OFFLINE_RECORD_PREHASH_KEYS,
  'recordHash',
].sort());

const INTERNAL_ERROR_CODE_RE = /^[A-Z0-9_:-]{1,120}$/;
const INTERNAL_ALLOWED_ERROR_CODES_LIST = freeze([
  'ENGINE_ERROR',
  'ENGINE_EXCEPTION_THROWN',
  'ENGINE_TIMEOUT',
  'ENGINE_WALL_EXCEEDED',
  'ENGINE_RESULT_BYTES',
  'ENGINE_EVENT_LIMIT',
  'ENGINE_OOM',
  'PRODUCER_OUTCOME_INVALID',
  'PRODUCER_METRICS_INVALID',
  'PRODUCER_INPUT_HASH_INVALID',
  'SCENARIO_BUILD_ERROR',
  'ADAPTATION_ERROR',
  'FIT_VALIDATION_ERROR',
]);
const INTERNAL_ALLOWED_ERROR_CODES = new Set(INTERNAL_ALLOWED_ERROR_CODES_LIST);

// Export a separate frozen regex copy; internal validation uses INTERNAL_ERROR_CODE_RE.
export const CONFIRMATORY_ERROR_CODE_RE = Object.freeze(/^[A-Z0-9_:-]{1,120}$/);

// Frozen read-only null-prototype view: no [[SetData]] slot, no mutator methods,
// and never exposes INTERNAL_ALLOWED_ERROR_CODES through any method, callback, or iterator.
const READONLY_ERROR_CODES_VIEW = Object.create(null);
Object.defineProperties(READONLY_ERROR_CODES_VIEW, {
  size: {
    get: () => INTERNAL_ALLOWED_ERROR_CODES_LIST.length,
    enumerable: false,
    configurable: false,
  },
  has: {
    value: code => typeof code === 'string' && INTERNAL_ALLOWED_ERROR_CODES.has(code),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  values: {
    value: () => INTERNAL_ALLOWED_ERROR_CODES_LIST.values(),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  keys: {
    value: () => INTERNAL_ALLOWED_ERROR_CODES_LIST.values(),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  entries: {
    value: function* entries() {
      for (const code of INTERNAL_ALLOWED_ERROR_CODES_LIST) {
        yield [code, code];
      }
    },
    writable: false,
    enumerable: false,
    configurable: false,
  },
  forEach: {
    value: function forEach(callbackFn, thisArg) {
      if (typeof callbackFn !== 'function') {
        throw new TypeError('CALLBACK_MUST_BE_FUNCTION');
      }
      for (const code of INTERNAL_ALLOWED_ERROR_CODES_LIST) {
        callbackFn.call(thisArg, code, code, READONLY_ERROR_CODES_VIEW);
      }
    },
    writable: false,
    enumerable: false,
    configurable: false,
  },
  [Symbol.iterator]: {
    value: () => INTERNAL_ALLOWED_ERROR_CODES_LIST[Symbol.iterator](),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  [Symbol.toStringTag]: {
    value: 'ReadonlyErrorCodeSet',
    writable: false,
    enumerable: false,
    configurable: false,
  },
});
export const CONFIRMATORY_ALLOWED_ERROR_CODES = Object.freeze(READONLY_ERROR_CODES_VIEW);

const CONFIRMATORY_FIT_TIERS = freeze(['fit-4x-pooled', 'fit-1x-seg1', 'fit-2x-seg1-2']);
const CONFIRMATORY_FAMILIES = freeze(['C', 'V']);
const CONFIRMATORY_RHOS = freeze(['0.20', '0.50', '0.80']);
const CONFIRMATORY_CANDIDATES = freeze(['M', 'D']);
const CONFIRMATORY_OFFLINE_SLOTS = freeze(['offline-1', 'offline-2']);
const HEX64_RE = /^[a-f0-9]{64}$/;
const INVOCATION_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function isPlainObject(v) {
  if (v == null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Strict P13 validator for the exact 8-key metrics object matching
 * service-variability-diagnostics-r1/retention.mjs:5 and service-variability-r2/analysis.mjs:23-24.
 */
export function validateConfirmatoryOfflineMetrics(metrics, label = 'METRICS') {
  check(isPlainObject(metrics), `OFFLINE_METRICS_NOT_PLAIN_OBJECT:${label}`);
  const ownKeys = Reflect.ownKeys(metrics);
  check(
    ownKeys.length === CONFIRMATORY_METRICS_KEYS.length &&
      ownKeys.every(k => typeof k === 'string') &&
      [...ownKeys].sort().every((k, i) => k === CONFIRMATORY_METRICS_KEYS[i]),
    `OFFLINE_METRICS_KEYS_INVALID:${label}`
  );
  for (const k of CONFIRMATORY_METRICS_KEYS) {
    const val = metrics[k];
    check(typeof val === 'number' && Number.isFinite(val), `OFFLINE_METRICS_VALUE_INVALID:${label}:${k}`);
  }
  for (const k of ['offered', 'successes', 'failures', 'unresolved']) {
    check(Number.isSafeInteger(metrics[k]) && metrics[k] >= 0, `OFFLINE_METRICS_COUNT_INVALID:${label}:${k}`);
  }
  check(
    metrics.successes + metrics.failures + metrics.unresolved === metrics.offered,
    `OFFLINE_METRICS_CONSERVATION_INVALID:${label}`
  );
  check(metrics.throughputRps >= 0, `OFFLINE_METRICS_THROUGHPUT_INVALID:${label}`);
  check(metrics.errorRate >= 0 && metrics.errorRate <= 1, `OFFLINE_METRICS_ERROR_RATE_INVALID:${label}`);
  const expectedErrorRate = metrics.offered ? metrics.failures / metrics.offered : 0;
  check(Math.abs(metrics.errorRate - expectedErrorRate) <= 1e-12, `OFFLINE_METRICS_ERROR_RATE_MISMATCH:${label}`);
  check(metrics.p50Ms >= 0 && metrics.p95Ms >= 0 && metrics.p95Ms >= metrics.p50Ms, `OFFLINE_METRICS_LATENCY_INVALID:${label}`);
  return freeze({
    errorRate: metrics.errorRate,
    failures: metrics.failures,
    offered: metrics.offered,
    p50Ms: metrics.p50Ms,
    p95Ms: metrics.p95Ms,
    successes: metrics.successes,
    throughputRps: metrics.throughputRps,
    unresolved: metrics.unresolved,
  });
}

/**
 * Defensive P13 error-code normalizer. Never persists arbitrary exception text,
 * stack traces, credentials, paths, or user content. Handles null, primitives,
 * Symbols, Unicode, overlong strings, and throwing getters/toString().
 */
export function normalizeConfirmatoryErrorCode(raw, { fromException = false, fallback = 'ENGINE_ERROR' } = {}) {
  const safeFallback = INTERNAL_ALLOWED_ERROR_CODES.has(fallback) ? fallback : 'ENGINE_ERROR';
  try {
    if (fromException) {
      if (raw != null && typeof raw === 'object') {
        let code;
        try {
          code = raw.code;
        } catch {
          return 'ENGINE_EXCEPTION_THROWN';
        }
        if (
          typeof code === 'string' &&
          INTERNAL_ERROR_CODE_RE.test(code) &&
          INTERNAL_ALLOWED_ERROR_CODES.has(code)
        ) {
          return code;
        }
      }
      return 'ENGINE_EXCEPTION_THROWN';
    }
    if (
      typeof raw === 'string' &&
      INTERNAL_ERROR_CODE_RE.test(raw) &&
      INTERNAL_ALLOWED_ERROR_CODES.has(raw)
    ) {
      return raw;
    }
    return safeFallback;
  } catch {
    return fromException ? 'ENGINE_EXCEPTION_THROWN' : safeFallback;
  }
}

/**
 * Strict P13 validator for the exact 20-key pre-hash or 21-key persisted
 * confirmatory offline record envelope. Rejects ANY extra/missing/symbol key,
 * even when total size <= 16,384 B and recordHash matches.
 */
export function validateConfirmatoryOfflineRecordEnvelope(
  record,
  { requireRecordHash = false, expectedRoleKey = null, label = 'RECORD' } = {}
) {
  check(isPlainObject(record), `OFFLINE_RECORD_NOT_PLAIN_OBJECT:${label}`);
  const expectedKeys = requireRecordHash ? OFFLINE_RECORD_PERSISTED_KEYS : OFFLINE_RECORD_PREHASH_KEYS;
  const ownKeys = Reflect.ownKeys(record);
  check(
    ownKeys.length === expectedKeys.length &&
      ownKeys.every(k => typeof k === 'string') &&
      [...ownKeys].sort().every((k, i) => k === expectedKeys[i]),
    `OFFLINE_RECORD_KEYS_INVALID:${label}`
  );
  check(record.format === OFFLINE_RECORD_FORMAT, `RECORD_FORMAT_INVALID:${label}`);
  check(record.version === CONFIRMATORY_VERSION, `RECORD_VERSION_INVALID:${label}`);
  check(typeof record.packetSha256 === 'string' && HEX64_RE.test(record.packetSha256), `RECORD_PACKET_SHA_INVALID:${label}`);
  check(CONFIRMATORY_OFFLINE_SLOTS.includes(record.slotId), `RECORD_SLOT_ID_INVALID:${label}`);
  check(typeof record.invocationId === 'string' && INVOCATION_ID_RE.test(record.invocationId), `RECORD_INVOCATION_ID_INVALID:${label}`);
  check(CONFIRMATORY_FIT_TIERS.includes(record.fitTier), `RECORD_FIT_TIER_INVALID:${label}`);
  check(CONFIRMATORY_FAMILIES.includes(record.family), `RECORD_FAMILY_INVALID:${label}`);
  check(CONFIRMATORY_RHOS.includes(record.rho), `RECORD_RHO_INVALID:${label}`);
  check(CONFIRMATORY_CANDIDATES.includes(record.candidate), `RECORD_CANDIDATE_INVALID:${label}`);
  check(Number.isInteger(record.seed) && record.seed > 0 && record.seed <= 4294967295, `RECORD_SEED_INVALID:${label}`);
  const derivedRoleKey = `${record.fitTier}|${record.family}|${record.rho}|${record.candidate}|${record.seed}`;
  check(record.roleKey === derivedRoleKey, `RECORD_ROLE_KEY_INVALID:${label}`);
  if (expectedRoleKey != null) {
    check(record.roleKey === expectedRoleKey, `RECORD_ROLE_KEY_MISMATCH:${label}`);
  }
  for (const bk of ['isPrimaryConfirmatory', 'isIn15SeedPanel', 'isAblationExtra', 'diagnosticOnly']) {
    check(typeof record[bk] === 'boolean', `RECORD_BOOL_FIELD_INVALID:${label}:${bk}`);
  }
  check(
    record.fitHash === null || (typeof record.fitHash === 'string' && HEX64_RE.test(record.fitHash)),
    `RECORD_FIT_HASH_INVALID:${label}`
  );
  check(record.status === 'SUCCESS' || record.status === 'ERROR', `RECORD_STATUS_INVALID:${label}`);
  if (record.status === 'SUCCESS') {
    check(typeof record.inputHash === 'string' && HEX64_RE.test(record.inputHash), `RECORD_SUCCESS_INPUT_HASH_INVALID:${label}`);
    validateConfirmatoryOfflineMetrics(record.metrics, label);
    check(record.errorCode === null, `RECORD_SUCCESS_HAS_ERROR_CODE:${label}`);
  } else {
    check(record.inputHash === null, `RECORD_ERROR_HAS_INPUT_HASH:${label}`);
    check(record.metrics === null, `RECORD_ERROR_HAS_METRICS:${label}`);
    check(
      typeof record.errorCode === 'string' &&
        INTERNAL_ERROR_CODE_RE.test(record.errorCode) &&
        INTERNAL_ALLOWED_ERROR_CODES.has(record.errorCode),
      `RECORD_ERROR_CODE_INVALID:${label}`
    );
  }
  if (requireRecordHash) {
    const { recordHash, ...body } = record;
    check(typeof recordHash === 'string' && HEX64_RE.test(recordHash), `RECORD_HASH_MISSING:${label}`);
    check(hash(body) === recordHash, `RECORD_HASH_MISMATCH:${label}`);
  }
  return true;
}

/**
 * Pure P13 producer-outcome adapter/validator (zero engine imports, zero test-only bypasses).
 * Converts any supplied outcome or thrown error into a strictly validated 20-key pre-hash record.
 * Never fabricates successful metrics.
 */
export function adaptConfirmatoryProducerOutcome({
  entry,
  rawOutcome = null,
  thrownError = null,
  packetSha256,
  slotId,
  invocationId,
  fitHash = null,
}) {
  const base = {
    format: OFFLINE_RECORD_FORMAT,
    version: CONFIRMATORY_VERSION,
    packetSha256,
    slotId,
    invocationId,
    roleKey: entry.roleKey,
    fitTier: entry.fitTier,
    family: entry.family,
    rho: entry.rho,
    candidate: entry.candidate,
    seed: entry.seed,
    isPrimaryConfirmatory: entry.isPrimaryConfirmatory,
    isIn15SeedPanel: entry.isIn15SeedPanel,
    isAblationExtra: entry.isAblationExtra,
    diagnosticOnly: entry.diagnosticOnly,
    fitHash,
  };

  let body;
  if (thrownError != null) {
    body = {
      ...base,
      status: 'ERROR',
      inputHash: null,
      metrics: null,
      errorCode: normalizeConfirmatoryErrorCode(thrownError, { fromException: true, fallback: 'ENGINE_EXCEPTION_THROWN' }),
    };
  } else if (!isPlainObject(rawOutcome)) {
    body = {
      ...base,
      status: 'ERROR',
      inputHash: null,
      metrics: null,
      errorCode: 'PRODUCER_OUTCOME_INVALID',
    };
  } else {
    let outcomeStatus;
    try {
      outcomeStatus = rawOutcome.status;
    } catch {
      outcomeStatus = null;
    }
    if (outcomeStatus === 'ERROR') {
      let rawErrCode = null;
      try { rawErrCode = rawOutcome.errorCode; } catch { rawErrCode = null; }
      body = {
        ...base,
        status: 'ERROR',
        inputHash: null,
        metrics: null,
        errorCode: normalizeConfirmatoryErrorCode(rawErrCode, { fromException: false, fallback: 'ENGINE_ERROR' }),
      };
    } else if (outcomeStatus === 'SUCCESS') {
      let rawInputHash = null;
      let rawMetrics = null;
      let readOk = true;
      try {
        rawInputHash = rawOutcome.inputHash;
        rawMetrics = rawOutcome.metrics;
      } catch {
        readOk = false;
      }
      if (!readOk || typeof rawInputHash !== 'string' || !HEX64_RE.test(rawInputHash)) {
        body = {
          ...base,
          status: 'ERROR',
          inputHash: null,
          metrics: null,
          errorCode: readOk ? 'PRODUCER_INPUT_HASH_INVALID' : 'PRODUCER_OUTCOME_INVALID',
        };
      } else {
        try {
          const validMetrics = validateConfirmatoryOfflineMetrics(rawMetrics, entry.roleKey);
          body = {
            ...base,
            status: 'SUCCESS',
            inputHash: rawInputHash,
            metrics: validMetrics,
            errorCode: null,
          };
        } catch {
          body = {
            ...base,
            status: 'ERROR',
            inputHash: null,
            metrics: null,
            errorCode: 'PRODUCER_METRICS_INVALID',
          };
        }
      }
    } else {
      body = {
        ...base,
        status: 'ERROR',
        inputHash: null,
        metrics: null,
        errorCode: 'PRODUCER_OUTCOME_INVALID',
      };
    }
  }
  validateConfirmatoryOfflineRecordEnvelope(body, { requireRecordHash: false, expectedRoleKey: entry.roleKey, label: entry.roleKey });
  return freeze(body);
}

export const REGISTERED_PRIMARY_SEEDS = freeze([2382576471, 511051075, 2371402243]);
export const REGISTERED_DIAGNOSTIC_SEEDS = freeze([
  1760362066,
  1185420923,
  3706083664,
  390854353,
  1329600483,
  2295177586,
  3143045349,
  3168464306,
  1436604606,
  2952023639,
  1837386418,
  3249890613,
]);

/**
 * Schema-derived worst-case compact JSON byte bounds for Option C.
 * Keeps the unchanged 64-MiB cumulative study cap and all 27 RULES untouched.
 * Requires explicit owner policy sign-off for:
 *   (1) single persistent row copy in canonical collection.json (discarding transient stdout.ndjson after verified commit), and
 *   (2) schema-derived reservation bounds for the fixed 2-node confirmatory schema (while keeping RULES.maxRowBytes=2048
 *       and RULES.maxResultBytes=2 MiB as hard runtime rejection ceilings).
 */
export const OPTION_C_SCHEMA_BOUNDS = freeze({
  policyId: 'OPTION_C_SINGLE_COPY_SCHEMA_BOUND',
  singlePersistentRowCopy: true,
  maxRowBytesCompact: 405,
  maxArrivalBytesCompact: 115,
  maxMonitorBytesCompact: 83,
  maxMonitorSamplesPerCapture: 700,
  maxCaptureHeaderBytes: 4096,
  maxPlanHeaderBytes: 2048,
  maxConfirmatoryOfflineRecordBytes: 16384,
  maxMetadataBytesPerInvocation: 65536,
  maxStandaloneInvocations: 7,
  // Planning scenario ONLY — NOT an admission cutoff. Actual admission derives C and V rates separately from locked 4x fits.
  planningScenarioMeanMs: 22.0,
  minAssumedPooledFitTotalMeanMs: 22.0,
  transientSingleCaptureOverheadMultiplier: 2,
  tempOverheadBufferBytes: 65536,
});

export { RULES, canonical, check, freeze, hash, sha256File, QUALIFIED_V6_DLL_SHA256, EXPECTED_V6_JOB_LIMITS };

export const CONFIRMATORY_PHASE_DURATIONS = freeze({
  fit: { warmupMs: 20000, measurementMs: 240000, drainMs: 5000, totalMs: 265000, rateRps: 5 },
  heldoutC: { warmupMs: 20000, measurementMs: 189000, drainMs: 5000, totalMs: 214000 },
  heldoutV: { warmupMs: 20000, measurementMs: 190000, drainMs: 5000, totalMs: 215000 },
});

export const CONFIRMATORY_LIMITS = freeze({
  minAvailableBeforeMiB: 2048,
  minAvailableDuringMiB: 1536,
  minLogicalCpus: 4,
  acRequired: true,
  monitorIntervalMs: 500,
  monitorMaxGapMs: 1000,
  v6JobLimitsFlags: '0x2308',
  v6JobCommitMiB: 256,
  v6ActiveProcessLimit: 2,
  maxSingleWorkMs: 300000,
  cleanupMaxMs: 30000,
  maxCumulativeStudyBytes: 67108864, // 64 MiB
  nodeOldSpaceMiB: 256,
  maxOfflineInvocationWallMs: 300000,
  reserveOfflineWallMs: 75000,
  supervisorAckAllowanceMs: 5000,
  maxFullRecordBytes: 3145728,
  reserveOfflineBytes: 3211264,
  concurrency: 1,
  automaticRetry: false,
  minFitSamplesPerSegment: 1000,
  requiredFitSegmentsPerFamily: 4,
  requiredPrimaryPasses: 54,
  totalPrimaryChecks: 54,
  totalPhysicalCaptures: 26,
  totalPlannedWorkMs: 5981000,
  totalOfflineRecords: 252,
  offlineLogicalBatches: 6,
  offlineRecordsPerBatch: 42,
});

export function loadAndVerifyConfirmatoryDesign(root = process.cwd()) {
  const designPath = path.join(root, 'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json');
  check(fs.existsSync(designPath), 'CONFIRMATORY_DESIGN_MISSING');
  const actualSha = sha256File(designPath);
  check(actualSha === CONFIRMATORY_DESIGN_SHA256, `CONFIRMATORY_DESIGN_SHA_MISMATCH:${actualSha}`);
  const design = JSON.parse(fs.readFileSync(designPath, 'utf8'));
  check(design.format === 'RL_SV_CONFIRMATORY_DESIGN_R1', 'CONFIRMATORY_DESIGN_FORMAT_INVALID');
  check(hash(design.rules) === R2_RULES_SHA256 && design.rulesSha256 === R2_RULES_SHA256, 'CONFIRMATORY_RULES_PIN_MISMATCH');
  check(design.physicalPlan?.totalFreshCaptures === 26 && design.physicalPlan?.totalPlannedWorkMs === 5981000, 'CONFIRMATORY_DESIGN_TOTALS_INVALID');
  const designPrimarySeeds = design.seedPolicy?.confirmPredictionSeeds?.map(e => e.seed);
  const designDiagSeeds = design.seedPolicy?.diagnosticSeedPanel?.map(e => e.seed);
  check(
    Array.isArray(designPrimarySeeds) &&
      designPrimarySeeds.length === REGISTERED_PRIMARY_SEEDS.length &&
      REGISTERED_PRIMARY_SEEDS.every((s, i) => designPrimarySeeds[i] === s),
    'CONFIRMATORY_PRIMARY_SEEDS_PIN_MISMATCH'
  );
  check(
    Array.isArray(designDiagSeeds) &&
      designDiagSeeds.length === REGISTERED_DIAGNOSTIC_SEEDS.length &&
      REGISTERED_DIAGNOSTIC_SEEDS.every((s, i) => designDiagSeeds[i] === s),
    'CONFIRMATORY_DIAGNOSTIC_SEEDS_PIN_MISMATCH'
  );
  return freeze({ design, designPath, designSha256: actualSha });
}
