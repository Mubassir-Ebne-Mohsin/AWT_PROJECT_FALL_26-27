// Stage 5A confirmatory physical collector & bounded stdout row writer.
// Enforces V6 host provenance, monitor coverage, exact two-stage timing/causality/FIFO/closure
// invariants from service-variability-r2/collector.mjs, and Option C compact header bounds so
// collection.json is accepted by BOTH r1.4/storage-store.mjs writePhysicalCollection and
// r1.4/pooled-fit.mjs validateFitSegment.
import {
  EXPECTED_V6_JOB_LIMITS,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  RULES,
  check,
  freeze,
  hash,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  serializeCompactCanonical,
  validateCompactMonitorBound,
  validateCompactRowBound,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import {
  digestSchema,
  monitorSchema,
  percentile,
  rootSchema,
  z,
} from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import {
  CONFIRMATORY_VERSION,
  validateConfirmatoryCapturePlan,
} from './stage5a-physical-worker.mjs';

export const PHYSICAL_PROVENANCE = 'PHYSICAL_V6_CONFIRMATORY';
export const MAX_HANDSHAKE_RTT_MS = 50;
export const MAX_PEAK_JOB_COMMIT_BYTES = 201326592; // 192 MiB
export const CELL_WALL_BUDGET_MS = 300000;
export const CLEANUP_BUDGET_MS = 30000;

const HEX64_RE = /^[a-f0-9]{64}$/;

const hostProvenanceSchema = z.strictObject({
  v6DllSha256: digestSchema,
  limitsFlags: z.string().regex(/^0x[0-9a-f]+$/),
  jobCommitBytes: z.number().int().positive(),
  processCommitBytes: z.number().int().positive(),
  activeProcessLimit: z.number().int().positive(),
  peakJobCommitBytes: z.number().int().nonnegative(),
  exitCode: z.number().int(),
  timedOut: z.boolean(),
  terminationError: z.number().int(),
  rootExited: z.boolean(),
  jobEmptyVerified: z.boolean(),
  activeAfter: z.number().int().nonnegative(),
  pidsAfter: z.number().int().nonnegative(),
  tempRemoved: z.boolean(),
  acStatus: z.string().min(1),
  logicalCpus: z.number().int().positive(),
  handshakeRttMs: z.number().finite().nonnegative(),
  physicalEvidenceToken: digestSchema,
  workDurationMs: z.number().finite().nonnegative(),
  cleanupDurationMs: z.number().finite().nonnegative(),
  minDuringAvailableMiB: z.number().finite().nonnegative(),
  maxMonitorGapMs: z.number().finite().nonnegative(),
});

/**
 * Validates V6 Win32 Job host provenance and containment/cleanup evidence for one capture.
 */
export function validatePhysicalHostProvenance(value, expectedToken) {
  const hp = hostProvenanceSchema.parse(value);
  const expectedFlags = '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16);
  check(hp.v6DllSha256 === QUALIFIED_V6_DLL_SHA256, 'V6_DLL_SHA_MISMATCH');
  check(hp.limitsFlags === expectedFlags, `JOB_LIMITS_FLAGS_MISMATCH:${hp.limitsFlags}`);
  check(hp.jobCommitBytes === EXPECTED_V6_JOB_LIMITS.jobCommitBytes, 'JOB_COMMIT_LIMIT_MISMATCH');
  check(hp.processCommitBytes === EXPECTED_V6_JOB_LIMITS.processCommitBytes, 'PROCESS_COMMIT_LIMIT_MISMATCH');
  check(hp.activeProcessLimit === EXPECTED_V6_JOB_LIMITS.activeProcessLimit, 'ACTIVE_PROCESS_LIMIT_MISMATCH');
  check(hp.peakJobCommitBytes <= MAX_PEAK_JOB_COMMIT_BYTES, `PEAK_JOB_COMMIT_EXCEEDED:${hp.peakJobCommitBytes}`);
  check(hp.exitCode === 0, `WORKER_EXIT_FAILED:${hp.exitCode}`);
  check(hp.timedOut === false, 'WORKER_TIMED_OUT');
  check(hp.terminationError === 0, `WORKER_TERMINATION_ERROR:${hp.terminationError}`);
  check(hp.rootExited === true, 'ROOT_NOT_EXITED');
  check(hp.jobEmptyVerified === true, 'JOB_EMPTY_NOT_VERIFIED');
  check(hp.activeAfter === 0 && hp.pidsAfter === 0, 'DESCENDANT_LEAK_AFTER_EXIT');
  check(hp.tempRemoved === true, 'TEMP_CLEANUP_INCOMPLETE');
  check(hp.acStatus === 'Online', `AC_POWER_NOT_ONLINE:${hp.acStatus}`);
  check(hp.logicalCpus >= RULES.minCpus, `LOW_LOGICAL_CPUS:${hp.logicalCpus}`);
  check(hp.handshakeRttMs <= MAX_HANDSHAKE_RTT_MS, `HANDSHAKE_RTT_EXCEEDED:${hp.handshakeRttMs}`);
  check(hp.physicalEvidenceToken === expectedToken, 'PHYSICAL_TOKEN_MISMATCH');
  check(hp.workDurationMs <= CELL_WALL_BUDGET_MS, `WORK_WALL_EXCEEDED:${hp.workDurationMs}`);
  check(hp.cleanupDurationMs <= CLEANUP_BUDGET_MS, `CLEANUP_WALL_EXCEEDED:${hp.cleanupDurationMs}`);
  check(hp.minDuringAvailableMiB >= RULES.minAvailableDuringMiB, `DURING_RAM_BELOW_1536:${hp.minDuringAvailableMiB}`);
  check(hp.maxMonitorGapMs <= RULES.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:${hp.maxMonitorGapMs}`);
  return freeze(hp);
}

/**
 * Streams validated compact capture rows into a store-owned bounded stdout writer
 * and always closes the writer before returning (even if a row fails validation).
 */
export function writeRowsToBoundedStdoutWriter(writer, rows) {
  check(
    writer != null && typeof writer.writeRow === 'function' && typeof writer.close === 'function',
    'BOUNDED_STDOUT_WRITER_REQUIRED'
  );
  check(Array.isArray(rows), 'STDOUT_ROWS_ARRAY_REQUIRED');
  let writeErr = null;
  let closeRes = null;
  try {
    for (let i = 0; i < rows.length; i++) {
      writer.writeRow(rows[i]);
    }
  } catch (err) {
    writeErr = err;
  } finally {
    closeRes = writer.close();
  }
  if (writeErr !== null) throw writeErr;
  return closeRes;
}

/**
 * Collects and validates one confirmatory physical capture against plan shape,
 * two-stage timing/causality/FIFO/closure/generator-lag invariants, monitoring samples,
 * and V6 host provenance.
 *
 * Returns a compact canonical collection object (WITHOUT embedding the full monitoring
 * array so header size stays well under OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes = 4096 B).
 * Callers persist `monitoring` separately via outcome.monitorSamples -> store.writeMonitorLog.
 */
export function collectConfirmatoryPhysicalCell({
  plan: planValue,
  capture,
  monitoring,
  hostProvenance,
  packetSha256,
}) {
  check(typeof packetSha256 === 'string' && HEX64_RE.test(packetSha256), 'PACKET_SHA256_INVALID');
  const plan = validateConfirmatoryCapturePlan(planValue);
  check(
    capture && typeof capture === 'object' && capture.captureMode === 'PHYSICAL' && capture.physicalExecuted === true,
    'SYNTHETIC_REJECTED_AS_PHYSICAL'
  );
  check(
    typeof capture.physicalEvidenceToken === 'string' && HEX64_RE.test(capture.physicalEvidenceToken),
    'PHYSICAL_TOKEN_INVALID'
  );
  if (capture.cellId !== undefined) {
    check(capture.cellId === plan.cellId, `CAPTURE_CELL_ID_MISMATCH:${capture.cellId}`);
  }
  if (capture.planHash !== undefined) {
    check(capture.planHash === plan.planHash, 'CAPTURE_PLAN_HASH_MISMATCH');
  }
  const hp = validatePhysicalHostProvenance(hostProvenance, capture.physicalEvidenceToken);

  check(
    Array.isArray(capture.rows) && capture.rows.length === plan.arrivals.length && capture.rows.length <= RULES.maxRoots,
    'ROOT_COUNT'
  );
  check(
    Array.isArray(monitoring) &&
      monitoring.length > 0 &&
      monitoring.length <= RULES.maxMonitorSamples &&
      monitoring.length <= OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture,
    'MONITOR_BUDGET'
  );

  const rows = capture.rows.map(r => rootSchema.parse(r));
  const monitors = monitoring.map(m => {
    const parsed = monitorSchema.parse(m);
    validateCompactMonitorBound(parsed);
    return parsed;
  });

  let rawBytes = 0;
  let previousStart = -1;
  let previousEnd = -1;
  let previousStubEnd = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const p = plan.arrivals[i];
    const compactBytes = validateCompactRowBound(r);
    rawBytes += compactBytes;
    check(rawBytes <= RULES.maxRawBytes, 'RAW_BUDGET');
    check(
      r.id === p.id && r.scheduledMs === p.scheduledMs && r.targetMs === p.targetMs && r.stubTargetMs === p.stubTargetMs,
      'ROOT_IDENTITY'
    );
    check((r.dispatchMs === null) === (r.outcome === 'UNSENT'), 'DISPATCH_ACCOUNTING');
    check(r.dispatchMs === null || r.dispatchMs >= r.scheduledMs, 'EARLY_DISPATCH');
    check(
      r.terminalMs === null
        ? ['UNSENT', 'UNRESOLVED'].includes(r.outcome)
        : !['UNSENT', 'UNRESOLVED'].includes(r.outcome) && r.terminalMs >= r.dispatchMs,
      'TERMINAL_ACCOUNTING'
    );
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
      check(
        r.serviceEndMs !== null &&
          r.stubStartMs >= r.serviceEndMs &&
          r.stubStartMs >= previousStubEnd &&
          r.stubStartMs < r.scheduledMs + plan.deadlineMs,
        'STUB_START_OR_OVERLAP'
      );
      check(r.stubEndMs === null || r.stubEndMs >= r.stubStartMs + r.stubTargetMs, 'STUB_EARLY_RELEASE');
      previousStubEnd = r.stubEndMs ?? Infinity;
    }
    if (r.outcome === 'SUCCESS') {
      check(
        r.stubEndMs !== null &&
          r.terminalMs === r.stubEndMs &&
          r.appReleaseMs === r.terminalMs &&
          r.terminalMs < r.scheduledMs + plan.deadlineMs,
        'SUCCESS_DEADLINE'
      );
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
    rows.every(r =>
      [r.dispatchMs, r.serviceStartMs, r.serviceEndMs, r.stubStartMs, r.stubEndMs, r.appReleaseMs, r.terminalMs].every(
        t => t === null || t <= cutoff
      )
    ),
    'CAPTURE_AFTER_STOP'
  );
  check(
    monitors.every((m, i) => m.atMs <= cutoff + CLEANUP_BUDGET_MS && (i === 0 || m.atMs > monitors[i - 1].atMs)),
    'MONITOR_CLOCK'
  );

  const failures = [];
  let maxGapObserved = 0;
  let minMonitorMiB = Infinity;
  let maxDescendants = 0;
  for (let i = 0; i < monitors.length; i++) {
    const m = monitors[i];
    if (m.availableMiB < minMonitorMiB) minMonitorMiB = m.availableMiB;
    if (m.descendants > maxDescendants) maxDescendants = m.descendants;
    if (i > 0) {
      const gap = m.atMs - monitors[i - 1].atMs;
      if (gap > maxGapObserved) maxGapObserved = gap;
    }
  }

  if (monitors[0].atMs !== 0 || monitors.at(-1).atMs < cutoff || maxGapObserved > RULES.monitorMaxGapMs) {
    failures.push('MONITOR_COVERAGE');
  }
  if (monitors[0].availableMiB < RULES.minAvailableBeforeMiB || minMonitorMiB < RULES.minAvailableDuringMiB) {
    failures.push('RESOURCE_GATE');
  }
  if (maxDescendants > EXPECTED_V6_JOB_LIMITS.activeProcessLimit - 1 || monitors.at(-1).descendants !== 0) {
    failures.push('DESCENDANT_LEAK');
  }

  check(
    typeof capture.remainingBusy === 'boolean' &&
      Number.isInteger(capture.remainingQueued) &&
      capture.remainingQueued >= 0 &&
      capture.remainingQueued <= 200,
    'CLOSURE_SCHEMA'
  );
  if (
    rows.some(
      r =>
        r.outcome === 'UNSENT' ||
        r.outcome === 'UNRESOLVED' ||
        (r.serviceStartMs !== null && r.appReleaseMs === null) ||
        (r.stubStartMs !== null && r.stubEndMs === null)
    ) ||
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
  const windowSuccesses = rows.filter(
    r => r.outcome === 'SUCCESS' && r.terminalMs >= plan.warmupMs && r.terminalMs < plan.warmupMs + plan.measurementMs
  );

  const monitoringSummary = {
    sampleCount: monitors.length,
    firstAtMs: monitors[0].atMs,
    lastAtMs: monitors.at(-1).atMs,
    minAvailableMiB: minMonitorMiB,
    maxGapMs: maxGapObserved,
    maxDescendants,
    endDescendants: monitors.at(-1).descendants,
    samplesHash: hash(monitors),
  };

  const result = {
    version: CONFIRMATORY_VERSION,
    provenance: PHYSICAL_PROVENANCE,
    captureMode: 'PHYSICAL',
    physicalExecuted: true,
    physicalProvenanceVerified: true,
    acceptance: false,
    productionCalibrated: false,
    packetSha256,
    planHash: plan.planHash,
    family: plan.family,
    phase: plan.phase,
    cellId: plan.cellId,
    warmupMs: plan.warmupMs,
    measurementMs: plan.measurementMs,
    drainMs: plan.drainMs,
    engineeringValid: failures.length === 0,
    failures,
    closure: { remainingBusy: capture.remainingBusy, remainingQueued: capture.remainingQueued },
    monitoringSummary,
    hostProvenance: hp,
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
    rows,
  };

  const finalCollection = { ...result, captureHash: hash(result) };
  const headerBytes = serializeCompactCanonical({ ...finalCollection, rows: [] }).length;
  check(
    headerBytes <= OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes,
    `COLLECTION_HEADER_CAP_EXCEEDED:${plan.cellId}:${headerBytes}`
  );
  const totalBytes = serializeCompactCanonical(finalCollection).length;
  const maxTotalBytes = rows.length * OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact + OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes;
  check(
    totalBytes <= maxTotalBytes,
    `COLLECTION_TOTAL_CAP_EXCEEDED:${plan.cellId}:${totalBytes}:${maxTotalBytes}`
  );

  return freeze(finalCollection);
}
