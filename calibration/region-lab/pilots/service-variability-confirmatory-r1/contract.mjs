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
