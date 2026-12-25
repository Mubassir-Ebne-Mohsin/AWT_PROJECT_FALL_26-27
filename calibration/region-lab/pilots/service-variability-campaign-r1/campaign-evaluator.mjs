import {
  RULES, VERSION, check, freeze, hash, z, digestSchema,
  rootSchema, monitorSchema, validatePlan, validateFit, percentile,
} from '../service-variability-r2/contract.mjs';
import { CELL_ORDER, PREDICTION_SEEDS, makePlan } from '../service-variability-r2/plan.mjs';
import { compareMetrics } from '../service-variability-r2/analysis.mjs';
import { predict } from '../service-variability-r2/adapter.mjs';
import { createBinding } from '../service-variability-r2/binding.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../service-variability-r3-eng-v3/v6-host-adapter.mjs';

export const CAMPAIGN_VERSION = 'RL-SV-P1-CAMPAIGN-1';
export const R2_RULES_SHA256 = hash(RULES);
export const MAX_HANDSHAKE_RTT_MS = 50;
export const CLEANUP_BUDGET_MS = 30000;
export const CELL_WALL_BUDGET_MS = 360000;
export const MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
export const PHYSICAL_PROVENANCE = 'PHYSICAL_V6_CAMPAIGN';

// 4 bounded resumable batches covering all 20 CELL_ORDER cells in exact order.
export const BATCH_SCHEDULE = freeze({
  fit: ['fit/C', 'fit/V'],
  'heldout-1': [
    'heldout/C/0.20/1', 'heldout/C/0.20/2', 'heldout/C/0.20/3',
    'heldout/C/0.50/1', 'heldout/C/0.50/2', 'heldout/C/0.50/3',
  ],
  'heldout-2': [
    'heldout/C/0.80/1', 'heldout/C/0.80/2', 'heldout/C/0.80/3',
    'heldout/V/0.20/1', 'heldout/V/0.20/2', 'heldout/V/0.20/3',
  ],
  'heldout-3': [
    'heldout/V/0.50/1', 'heldout/V/0.50/2', 'heldout/V/0.50/3',
    'heldout/V/0.80/1', 'heldout/V/0.80/2', 'heldout/V/0.80/3',
  ],
});

const hostProvenanceSchema = z.strictObject({
  v6DllSha256: digestSchema,
  limitsFlags: z.string().regex(/^0x[0-9a-f]+$/),
  jobCommitBytes: z.number().int().positive(),
  processCommitBytes: z.number().int().positive(),
  activeProcessLimit: z.number().int().positive(),
  activeAfter: z.number().int().nonnegative(),
  pidsAfter: z.number().int().nonnegative(),
  acStatus: z.string().min(1),
  logicalCpus: z.number().int().positive(),
  handshakeRttMs: z.number().finite().nonnegative(),
  physicalEvidenceToken: digestSchema,
  exitCode: z.number().int(),
  timedOut: z.boolean(),
  tempRemoved: z.boolean(),
});

function validateHostProvenance(value, expectedToken) {
  const hp = hostProvenanceSchema.parse(value);
  const expectedFlags = '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16);
  check(hp.v6DllSha256 === QUALIFIED_V6_DLL_SHA256, 'V6_DLL_SHA_MISMATCH');
  check(hp.limitsFlags === expectedFlags, 'JOB_LIMITS_FLAGS_MISMATCH');
  check(hp.jobCommitBytes === EXPECTED_V6_JOB_LIMITS.jobCommitBytes, 'JOB_COMMIT_LIMIT_MISMATCH');
  check(hp.processCommitBytes === EXPECTED_V6_JOB_LIMITS.processCommitBytes, 'PROCESS_COMMIT_LIMIT_MISMATCH');
  check(hp.activeProcessLimit === EXPECTED_V6_JOB_LIMITS.activeProcessLimit, 'ACTIVE_PROCESS_LIMIT_MISMATCH');
  check(hp.activeAfter === 0 && hp.pidsAfter === 0, 'DESCENDANT_LEAK_AFTER_EXIT');
  check(hp.acStatus === 'Online', 'AC_POWER_NOT_ONLINE');
  check(hp.logicalCpus >= RULES.minCpus, 'LOW_LOGICAL_CPUS');
  check(hp.handshakeRttMs <= MAX_HANDSHAKE_RTT_MS, 'HANDSHAKE_RTT_EXCEEDED');
  check(hp.exitCode === 0 && hp.timedOut === false, 'WORKER_EXIT_OR_TIMEOUT');
  check(hp.tempRemoved === true, 'TEMP_CLEANUP_INCOMPLETE');
  check(hp.physicalEvidenceToken === expectedToken, 'PHYSICAL_TOKEN_MISMATCH');
  return freeze(hp);
}

/**
 * Authoritatively collects and validates a single physical campaign cell.
 * Rejects synthetic captures, unverified V6 containment, surviving descendants,
 * generator lag, monitor gaps, resource violations, and row/slot inconsistencies.
 */
export function collectPhysicalCell(planValue, capture, monitoring, hostProvenance) {
  const plan = validatePlan(planValue);
  check(
    capture?.captureMode === 'PHYSICAL' && capture?.physicalExecuted === true,
    'SYNTHETIC_REJECTED_AS_PHYSICAL'
  );
  check(
    typeof capture.physicalEvidenceToken === 'string' && /^[a-f0-9]{64}$/.test(capture.physicalEvidenceToken),
    'PHYSICAL_TOKEN_INVALID'
  );
  const hp = validateHostProvenance(hostProvenance, capture.physicalEvidenceToken);

  check(
    Array.isArray(capture.rows) && capture.rows.length === plan.arrivals.length && capture.rows.length <= RULES.maxRoots,
    'ROOT_COUNT'
  );
  check(
    Array.isArray(monitoring) && monitoring.length > 0 && monitoring.length <= RULES.maxMonitorSamples,
    'MONITOR_BUDGET'
  );
  const rows = capture.rows.map(r => rootSchema.parse(r));
  const monitors = monitoring.map(m => monitorSchema.parse(m));

  let rawBytes = 0;
  let previousStart = -1;
  let previousEnd = -1;
  let previousStubEnd = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const p = plan.arrivals[i];
    const lineBytes = Buffer.byteLength(JSON.stringify(r));
    rawBytes += lineBytes + 1;
    check(rawBytes <= RULES.maxRawBytes && lineBytes <= RULES.maxRowBytes, 'RAW_BUDGET');
    check(r.id === p.id && r.scheduledMs === p.scheduledMs && r.targetMs === p.targetMs && r.stubTargetMs === p.stubTargetMs, 'ROOT_IDENTITY');
    check((r.dispatchMs === null) === (r.outcome === 'UNSENT'), 'DISPATCH_ACCOUNTING');
    check(r.dispatchMs === null || r.dispatchMs >= r.scheduledMs, 'EARLY_DISPATCH');
    check(r.terminalMs === null ? ['UNSENT', 'UNRESOLVED'].includes(r.outcome) : !['UNSENT', 'UNRESOLVED'].includes(r.outcome) && r.terminalMs >= r.dispatchMs, 'TERMINAL_ACCOUNTING');
    check(r.serviceStartMs !== null || r.serviceEndMs === null, 'SERVICE_WITHOUT_START');
    if (r.serviceStartMs !== null) {
      check(r.dispatchMs !== null && r.serviceStartMs >= r.dispatchMs && r.serviceStartMs < r.scheduledMs + plan.deadlineMs, 'SERVICE_START');
      check(r.serviceStartMs >= previousStart && r.serviceStartMs >= previousEnd, 'SLOT_OVERLAP_OR_FIFO');
      check(r.serviceEndMs === null || r.serviceEndMs >= r.serviceStartMs + r.targetMs, 'SERVICE_EARLY_RELEASE');
      check(r.appReleaseMs === null || (r.serviceEndMs !== null && r.appReleaseMs >= r.serviceEndMs), 'APP_RELEASE_BEFORE_SERVICE');
      previousStart = r.serviceStartMs;
      previousEnd = r.appReleaseMs ?? Infinity;
    }
    check(r.serviceStartMs !== null || r.appReleaseMs === null, 'RELEASE_WITHOUT_START');
    check(r.stubStartMs !== null || r.stubEndMs === null, 'STUB_WITHOUT_START');
    if (r.stubStartMs !== null) {
      check(r.serviceEndMs !== null && r.stubStartMs >= r.serviceEndMs && r.stubStartMs >= previousStubEnd && r.stubStartMs < r.scheduledMs + plan.deadlineMs, 'STUB_START_OR_OVERLAP');
      check(r.stubEndMs === null || r.stubEndMs >= r.stubStartMs + r.stubTargetMs, 'STUB_EARLY_RELEASE');
      previousStubEnd = r.stubEndMs ?? Infinity;
    }
    if (r.outcome === 'SUCCESS') {
      check(r.stubEndMs !== null && r.terminalMs === r.stubEndMs && r.appReleaseMs === r.terminalMs && r.terminalMs < r.scheduledMs + plan.deadlineMs, 'SUCCESS_DEADLINE');
    }
    if (r.outcome === 'QUEUE_FULL') {
      check(r.serviceStartMs === null && r.terminalMs === r.dispatchMs, 'QUEUE_REJECTION_SERVICE');
    }
    if (r.outcome === 'DEADLINE') {
      check(r.terminalMs >= r.scheduledMs + plan.deadlineMs, 'EARLY_DEADLINE');
    }
  }

  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  check(
    rows.every(r => [r.dispatchMs, r.serviceStartMs, r.serviceEndMs, r.stubStartMs, r.stubEndMs, r.appReleaseMs, r.terminalMs].every(t => t === null || t <= cutoff)),
    'CAPTURE_AFTER_STOP'
  );
  check(
    monitors.every((m, i) => m.atMs <= cutoff + CLEANUP_BUDGET_MS && (i === 0 || m.atMs > monitors[i - 1].atMs)),
    'MONITOR_CLOCK'
  );

  const failures = [];
  if (
    monitors[0].atMs !== 0 ||
    monitors.at(-1).atMs < cutoff ||
    monitors.some((m, i) => i && m.atMs - monitors[i - 1].atMs > RULES.monitorMaxGapMs)
  ) {
    failures.push('MONITOR_COVERAGE');
  }
  if (monitors[0].availableMiB < RULES.minAvailableBeforeMiB || monitors.some(m => m.availableMiB < RULES.minAvailableDuringMiB)) {
    failures.push('RESOURCE_GATE');
  }
  if (monitors.some(m => m.descendants > EXPECTED_V6_JOB_LIMITS.activeProcessLimit - 1) || monitors.at(-1).descendants !== 0) {
    failures.push('DESCENDANT_LEAK');
  }
  check(typeof capture.remainingBusy === 'boolean' && Number.isInteger(capture.remainingQueued) && capture.remainingQueued >= 0 && capture.remainingQueued <= 200, 'CLOSURE_SCHEMA');
  if (
    rows.some(r => r.outcome === 'UNSENT' || r.outcome === 'UNRESOLVED' || (r.serviceStartMs !== null && r.appReleaseMs === null) || (r.stubStartMs !== null && r.stubEndMs === null)) ||
    capture.remainingBusy ||
    capture.remainingQueued
  ) {
    failures.push('ROOT_OR_SERVICE_CLOSURE');
  }

  const lateness = rows.filter(r => r.dispatchMs !== null).map(r => r.dispatchMs - r.scheduledMs);
  if (!lateness.length || percentile(lateness, 0.99) > RULES.generatorP99Ms || Math.max(...lateness) > RULES.generatorMaxMs) {
    failures.push('GENERATOR_LAG');
  }

  const cohort = rows.filter(r => r.scheduledMs >= plan.warmupMs && r.scheduledMs < plan.warmupMs + plan.measurementMs);
  const successes = cohort.filter(r => r.outcome === 'SUCCESS');
  const failed = cohort.filter(r => ['DEADLINE', 'QUEUE_FULL'].includes(r.outcome));
  const latencies = successes.map(r => r.terminalMs - r.scheduledMs);
  const windowSuccesses = rows.filter(r => r.outcome === 'SUCCESS' && r.terminalMs >= plan.warmupMs && r.terminalMs < plan.warmupMs + plan.measurementMs);

  const result = {
    version: VERSION,
    campaignVersion: CAMPAIGN_VERSION,
    provenance: PHYSICAL_PROVENANCE,
    captureMode: 'PHYSICAL',
    physicalExecuted: true,
    physicalProvenanceVerified: true,
    acceptance: false,
    productionCalibrated: false,
    planHash: plan.planHash,
    family: plan.family,
    phase: plan.phase,
    cellId: plan.cellId,
    rows,
    monitoring: monitors,
    hostProvenance: hp,
    failures,
    closure: { remainingBusy: capture.remainingBusy, remainingQueued: capture.remainingQueued },
    metrics: {
      offered: cohort.length,
      successes: successes.length,
      failures: failed.length,
      unresolved: cohort.length - successes.length - failed.length,
      throughputRps: successes.length / (plan.measurementMs / 1000),
      windowCompletionRps: windowSuccesses.length / (plan.measurementMs / 1000),
      errorRate: cohort.length ? failed.length / cohort.length : null,
      p50Ms: latencies.length ? percentile(latencies, 0.5) : null,
      p95Ms: latencies.length ? percentile(latencies, 0.95) : null,
      timerP99Ms: lateness.length ? percentile(lateness, 0.99) : null,
      timerMaxMs: lateness.length ? Math.max(...lateness) : null,
    },
  };
  return freeze({ ...result, captureHash: hash(result) });
}

export function verifyPhysicalCollection(planValue, value) {
  check(value && typeof value === 'object', 'COLLECTION_REQUIRED');
  check(value.provenance === PHYSICAL_PROVENANCE && value.captureMode === 'PHYSICAL' && value.physicalExecuted === true, 'SYNTHETIC_REJECTED_AS_PHYSICAL');
  const { captureHash, ...body } = value;
  check(captureHash === hash(body), 'CAPTURE_HASH');
  const fresh = collectPhysicalCell(
    planValue,
    {
      captureMode: value.captureMode,
      physicalExecuted: value.physicalExecuted,
      physicalEvidenceToken: value.hostProvenance?.physicalEvidenceToken,
      rows: value.rows,
      remainingBusy: value.closure?.remainingBusy,
      remainingQueued: value.closure?.remainingQueued,
    },
    value.monitoring,
    value.hostProvenance
  );
  check(hash(fresh) === hash(value), 'CAPTURE_REPLAY_MISMATCH');
  return fresh;
}

/**
 * Fits app and stub service distributions from a verified physical fit-phase capture.
 * Rejects held-out cells, synthetic captures, or captures with any engineering failure.
 */
export function fitPhysicalService(planValue, collection) {
  const plan = validatePlan(planValue);
  check(plan.phase === 'fit', 'FIT_PHASE_REQUIRED');
  const capture = verifyPhysicalCollection(plan, collection);
  check(capture.phase === 'fit', 'FIT_PHASE_REQUIRED');
  check(capture.failures.length === 0, 'INVALID_FIT_CAPTURE');
  const eligible = capture.rows.filter(
    r => r.serviceStartMs !== null && r.serviceStartMs >= plan.warmupMs && r.serviceStartMs < plan.warmupMs + plan.measurementMs
  );
  check(
    eligible.every(r => r.serviceEndMs !== null && r.stubStartMs !== null && r.stubEndMs !== null && r.appReleaseMs !== null && r.outcome === 'SUCCESS'),
    'INCOMPLETE_FIT_SERVICE'
  );
  check(eligible.length >= RULES.minSuccesses, 'FIT_SAMPLE_FLOOR');
  const samples = eligible.map(r => r.serviceEndMs - r.serviceStartMs);
  const stubSamples = eligible.map(r => r.stubEndMs - r.stubStartMs);
  const holdSamples = eligible.map(r => r.appReleaseMs - r.serviceStartMs);
  const meanMs = samples.reduce((s, x) => s + x, 0) / samples.length;
  const sdMs = Math.sqrt(samples.reduce((s, x) => s + (x - meanMs) ** 2, 0) / (samples.length - 1));
  const stubMeanMs = stubSamples.reduce((s, x) => s + x, 0) / stubSamples.length;
  const stubSdMs = Math.sqrt(stubSamples.reduce((s, x) => s + (x - stubMeanMs) ** 2, 0) / (stubSamples.length - 1));
  const observedHoldMeanMs = holdSamples.reduce((s, x) => s + x, 0) / holdSamples.length;
  const body = {
    version: VERSION,
    phase: 'fit',
    family: plan.family,
    sourcePlanHash: plan.planHash,
    sourceCaptureHash: capture.captureHash,
    samplesHash: hash(samples),
    stubSamplesHash: hash(stubSamples),
    sampleCount: samples.length,
    meanMs,
    sdMs,
    cv: sdMs / meanMs,
    stubMeanMs,
    stubSdMs,
    stubCv: stubSdMs / stubMeanMs,
    totalMeanMs: meanMs + stubMeanMs,
    observedHoldMeanMs,
  };
  return validateFit({ ...body, fitHash: hash(body) });
}

/**
 * Authoritatively evaluates the full 20-cell physical campaign (2 fitting + 18 held-out),
 * enforcing fitting-derived offered load (app + stub mean once), 108 M/D predictions across
 * 3 seeds, constant parity for heldout/C/*, and unchanged R1/R2 acceptance rules.
 * Always keeps releaseAccepted: false and productionCalibrated: false.
 */
export function evaluatePhysicalCampaign(input, { binding = null, predictFn = null } = {}) {
  check(input && Array.isArray(input.cells), 'CAMPAIGN_CELLS_REQUIRED');
  check(input.cells.length === CELL_ORDER.length, 'CAMPAIGN_CELL_COUNT');
  for (let i = 0; i < CELL_ORDER.length; i++) {
    check(input.cells[i]?.cellId === CELL_ORDER[i], 'CAMPAIGN_CELL_ORDER_MISMATCH');
  }

  const byId = new Map(input.cells.map(c => [c.cellId, c]));
  const engineeringFailures = [];
  const numericalReasons = [];

  // Verify Phase 1: fit/C and fit/V plans and collections, then derive frozen fits.
  const fitCEntry = byId.get('fit/C');
  const fitVEntry = byId.get('fit/V');
  const expectedFitCPlan = makePlan('fit/C');
  const expectedFitVPlan = makePlan('fit/V');
  check(fitCEntry.plan?.planHash === expectedFitCPlan.planHash, 'FIT_C_PLAN_MISMATCH');
  check(fitVEntry.plan?.planHash === expectedFitVPlan.planHash, 'FIT_V_PLAN_MISMATCH');

  const fitCCol = verifyPhysicalCollection(expectedFitCPlan, fitCEntry.collection);
  const fitVCol = verifyPhysicalCollection(expectedFitVPlan, fitVEntry.collection);
  if (fitCCol.failures.length) engineeringFailures.push(...fitCCol.failures.map(f => `fit/C:${f}`));
  if (fitVCol.failures.length) engineeringFailures.push(...fitVCol.failures.map(f => `fit/V:${f}`));

  const fitC = fitPhysicalService(expectedFitCPlan, fitCCol);
  const fitV = fitPhysicalService(expectedFitVPlan, fitVCol);
  if (input.fitC) check(hash(validateFit(input.fitC)) === hash(fitC), 'FIT_C_ARTIFACT_MISMATCH');
  if (input.fitV) check(hash(validateFit(input.fitV)) === hash(fitV), 'FIT_V_ARTIFACT_MISMATCH');

  const activePredict = predictFn ?? (() => {
    const activeBinding = binding ?? createBinding();
    return (plan, fit, candidate, seed) => predict(activeBinding, plan, fit, candidate, seed);
  })();

  const cellResults = [];
  const scores = [];
  let totalPredictions = 0;

  // Verify Phase 2: 18 held-out cells in exact order.
  for (const cellId of CELL_ORDER.slice(2)) {
    const entry = byId.get(cellId);
    const family = cellId.split('/')[1];
    const fit = family === 'C' ? fitC : fitV;
    const expectedPlan = makePlan(cellId, fit);
    check(entry.plan?.planHash === expectedPlan.planHash, 'PLAN_FIT_MISMATCH');

    const col = verifyPhysicalCollection(expectedPlan, entry.collection);
    if (col.failures.length) {
      engineeringFailures.push(...col.failures.map(f => `${cellId}:${f}`));
    }

    const predsM = PREDICTION_SEEDS.map(seed => activePredict(expectedPlan, fit, 'M', seed));
    const predsD = PREDICTION_SEEDS.map(seed => activePredict(expectedPlan, fit, 'D', seed));
    totalPredictions += predsM.length + predsD.length;

    if (cellId.startsWith('heldout/C/')) {
      check(hash(predsM.map(p => p.metrics)) === hash(predsD.map(p => p.metrics)), 'CONSTANT_PARITY');
    }

    const cmpM = predsM.map(p => compareMetrics(col.metrics, p.metrics));
    const cmpD = predsD.map(p => compareMetrics(col.metrics, p.metrics));
    const eligible = cmpD.every(x => x.status === 'PASS');
    if (!eligible) numericalReasons.push(`CELL:${cellId}`);

    if (/^heldout\/V\/0\.(50|80)\//.test(cellId) && [...cmpM, ...cmpD].every(x => x.p95RelativeError !== null)) {
      scores.push({
        M: percentile(cmpM.map(x => x.p95RelativeError), 0.5),
        D: percentile(cmpD.map(x => x.p95RelativeError), 0.5),
      });
    }

    cellResults.push({
      cellId,
      planHash: expectedPlan.planHash,
      captureHash: col.captureHash,
      engineeringFailures: col.failures,
      measured: col.metrics,
      comparisonsM: cmpM,
      comparisonsD: cmpD,
    });
  }

  let improvement = null;
  let valueDecision = 'INCONCLUSIVE';
  if (scores.length === 6) {
    const meanM = scores.reduce((s, x) => s + x.M, 0) / 6;
    const meanD = scores.reduce((s, x) => s + x.D, 0) / 6;
    const relReduction = meanM ? (meanM - meanD) / meanM : null;
    improvement = { meanMedianP95ErrorM: meanM, meanMedianP95ErrorD: meanD, relativeReduction: relReduction };
    valueDecision = meanM < RULES.materialGapFloor
      ? 'NO_MATERIAL_GAP_DEMONSTRATED'
      : relReduction >= RULES.improvementRelative
        ? 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED'
        : 'MODEL_OR_PROFILE_GAP_OBSERVED';
    if (meanM >= RULES.materialGapFloor && relReduction < RULES.improvementRelative) {
      numericalReasons.push('IMPROVEMENT_GATE');
    }
  } else {
    numericalReasons.push('MISSING_IMPROVEMENT_CELLS');
  }

  const engineeringValid = engineeringFailures.length === 0;
  const numericalAccepted = engineeringValid && numericalReasons.length === 0;
  const candidateDImprovedOverM = valueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED';

  const body = {
    version: VERSION,
    campaignVersion: CAMPAIGN_VERSION,
    provenance: PHYSICAL_PROVENANCE,
    rulesSha256: R2_RULES_SHA256,
    totalCells: input.cells.length,
    totalPredictions,
    fitCHash: fitC.fitHash,
    fitVHash: fitV.fitHash,
    engineeringValid,
    engineeringFailures,
    numericalAccepted,
    numericalReasons,
    valueDecision,
    candidateDImprovedOverM,
    improvement,
    cells: cellResults,
    releaseAccepted: false,
    productionCalibrated: false,
  };
  return freeze({ ...body, reportHash: hash(body) });
}
