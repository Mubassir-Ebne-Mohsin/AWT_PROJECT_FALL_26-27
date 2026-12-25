import {
  RULES, ENG_BOUNDS, VERSION, MONITOR_PHASES,
  check, freeze, hash, rootSchema, engMonitorSchema,
  validateEngPlan, validateHandshake, cleanupProofSchema, percentile,
} from './eng-contract.mjs';

export function decodeRows(lines) {
  check(lines && typeof lines[Symbol.iterator] === 'function', 'ROW_STREAM_REQUIRED');
  const rows = [];
  let bytes = 0;
  for (const line of lines) {
    check(typeof line === 'string' && Buffer.byteLength(line) <= RULES.maxRowBytes, 'ROW_BYTES');
    bytes += Buffer.byteLength(line) + 1;
    check(bytes <= RULES.maxRawBytes && rows.length < RULES.maxRoots, 'RAW_BUDGET');
    rows.push(rootSchema.parse(JSON.parse(line)));
  }
  return rows;
}

export function syntheticEngMonitoring(plan, { persistMs = 200, cleanupMs = 100 } = {}) {
  const end = plan.warmupMs + plan.measurementMs + plan.drainMs;
  const out = [{ atMs: 0, phase: 'prelaunch', availableMiB: 4096, descendants: 0 }];
  out.push({ atMs: 50, phase: 'handshake', availableMiB: 4096, descendants: 1 });
  for (let t = RULES.monitorIntervalMs; t < end; t += RULES.monitorIntervalMs) {
    out.push({ atMs: t, phase: 'running', availableMiB: 4096, descendants: 1 });
  }
  out.push({ atMs: end, phase: 'running', availableMiB: 4096, descendants: 1 });
  const persistEnd = end + persistMs;
  for (let t = end + RULES.monitorIntervalMs; t < persistEnd; t += RULES.monitorIntervalMs) {
    out.push({ atMs: t, phase: 'persisting', availableMiB: 4096, descendants: 1 });
  }
  out.push({ atMs: persistEnd, phase: 'persisting', availableMiB: 4096, descendants: 1 });
  const cleanupEnd = persistEnd + cleanupMs;
  out.push({ atMs: cleanupEnd, phase: 'cleanup', availableMiB: 4096, descendants: 0 });
  out.push({ atMs: cleanupEnd + 10, phase: 'complete', availableMiB: 4096, descendants: 0 });
  return out;
}

export function syntheticHandshake() {
  return {
    parentOriginNs: '1000000000',
    childOriginNs: '5000000000',
    handshakeStartParentNs: '1010000000',
    handshakeEndParentNs: '1012000000',
    childHandshakeNs: '5011000000',
    rttNs: 2000000,
    clockOffsetNs: '4000000000',
  };
}

export function syntheticCleanupProof() {
  return {
    rootExited: true,
    exitCode: 0,
    signal: null,
    activeProcesses: 0,
    jobEmptyVerified: true,
    tempRemoved: true,
    cleanupDurationMs: 100,
  };
}

export function collectEngCase(planValue, capture, monitoring, { handshake, cleanupProof, allowedMode = 'SYNTHETIC' } = {}) {
  const plan = validateEngPlan(planValue);
  check(capture && ['SYNTHETIC', 'PHYSICAL'].includes(capture.captureMode), 'INVALID_CAPTURE_MODE');
  check(capture.captureMode === allowedMode, 'SYNTHETIC_PHYSICAL_RELABEL_REJECTED');
  if (capture.captureMode === 'SYNTHETIC') {
    check(capture.physicalExecuted === false, 'SYNTHETIC_CANNOT_CLAIM_PHYSICAL');
  } else {
    check(capture.physicalExecuted === true && Boolean(capture.physicalEvidenceToken), 'PHYSICAL_PROVENANCE_REQUIRED');
  }

  check(Array.isArray(capture.rows) && capture.rows.length === plan.arrivals.length && capture.rows.length <= RULES.maxRoots, 'ROOT_COUNT');
  check(Array.isArray(monitoring) && monitoring.length > 0 && monitoring.length <= RULES.maxMonitorSamples, 'MONITOR_BUDGET');

  const hs = validateHandshake(handshake);
  const cleanup = cleanupProofSchema.parse(cleanupProof);
  const rows = capture.rows.map(r => rootSchema.parse(r));
  const monitors = monitoring.map(m => engMonitorSchema.parse(m));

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
    check(
      r.terminalMs === null
        ? ['UNSENT', 'UNRESOLVED'].includes(r.outcome)
        : !['UNSENT', 'UNRESOLVED'].includes(r.outcome) && r.terminalMs >= r.dispatchMs,
      'TERMINAL_ACCOUNTING',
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
  check(rows.every(r => [r.dispatchMs, r.serviceStartMs, r.serviceEndMs, r.stubStartMs, r.stubEndMs, r.appReleaseMs, r.terminalMs].every(t => t === null || t <= cutoff)), 'CAPTURE_AFTER_STOP');
  check(monitors.every((m, i) => i === 0 || m.atMs > monitors[i - 1].atMs), 'MONITOR_CLOCK_REGRESSION');

  const failures = [];
  const seenPhases = new Set(monitors.map(m => m.phase));
  const missingPhases = MONITOR_PHASES.filter(ph => !seenPhases.has(ph));
  if (
    missingPhases.length > 0 ||
    monitors[0].atMs !== 0 ||
    monitors.at(-1).atMs < cutoff ||
    monitors.some((m, i) => i && m.atMs - monitors[i - 1].atMs > RULES.monitorMaxGapMs)
  ) {
    failures.push('MONITOR_COVERAGE');
  }
  if (monitors[0].availableMiB < RULES.minAvailableBeforeMiB || monitors.some(m => m.availableMiB < RULES.minAvailableDuringMiB)) {
    failures.push('RESOURCE_GATE');
  }
  if (monitors.some(m => m.descendants > ENG_BOUNDS.maxDescendants)) {
    failures.push('DESCENDANT_LEAK');
  }
  if (!cleanup.rootExited || cleanup.activeProcesses !== 0 || !cleanup.jobEmptyVerified || !cleanup.tempRemoved || cleanup.cleanupDurationMs > ENG_BOUNDS.cleanupTimeoutMs) {
    failures.push(cleanup.activeProcesses > 0 ? 'DESCENDANT_LEAK' : 'INCOMPLETE_CLEANUP');
  }
  if (monitors.at(-1).atMs - cutoff > ENG_BOUNDS.caseWallTimeoutMs - cutoff) {
    failures.push('CASE_STALL_TIMEOUT');
  }
  check(typeof capture.remainingBusy === 'boolean' && Number.isInteger(capture.remainingQueued) && capture.remainingQueued >= 0 && capture.remainingQueued <= 200, 'CLOSURE_SCHEMA');
  if (
    rows.some(r => r.outcome === 'UNSENT' || r.outcome === 'UNRESOLVED' || (r.serviceStartMs !== null && r.appReleaseMs === null) || (r.stubStartMs !== null && r.stubEndMs === null)) ||
    capture.remainingBusy ||
    capture.remainingQueued
  ) {
    failures.push('MISSING_OBSERVATIONS');
  }
  const lateness = rows.filter(r => r.dispatchMs !== null).map(r => r.dispatchMs - r.scheduledMs);
  if (!lateness.length || percentile(lateness, .99) > RULES.generatorP99Ms || Math.max(...lateness) > RULES.generatorMaxMs) {
    failures.push('GENERATOR_LAG');
  }

  const cohort = rows.filter(r => r.scheduledMs >= plan.warmupMs && r.scheduledMs < plan.warmupMs + plan.measurementMs);
  const successes = cohort.filter(r => r.outcome === 'SUCCESS');
  const queueFull = cohort.filter(r => r.outcome === 'QUEUE_FULL');
  const deadlines = cohort.filter(r => r.outcome === 'DEADLINE');
  const latencies = successes.map(r => r.terminalMs - r.scheduledMs);

  const isPhysical = capture.captureMode === 'PHYSICAL';
  const result = {
    version: VERSION,
    captureMode: capture.captureMode,
    physicalExecuted: isPhysical,
    physicalProvenanceVerified: false,
    engineeringValid: failures.length === 0,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
    planHash: plan.planHash,
    family: plan.family,
    phase: 'engineering',
    caseId: plan.caseId,
    handshake: hs,
    cleanup,
    rows,
    monitoring: monitors,
    failures,
    closure: { remainingBusy: capture.remainingBusy, remainingQueued: capture.remainingQueued },
    metrics: {
      offered: cohort.length,
      successes: successes.length,
      queueFull: queueFull.length,
      deadlines: deadlines.length,
      failures: queueFull.length + deadlines.length,
      unresolved: cohort.length - successes.length - queueFull.length - deadlines.length,
      p50Ms: latencies.length ? percentile(latencies, .5) : null,
      p95Ms: latencies.length ? percentile(latencies, .95) : null,
      timerP99Ms: lateness.length ? percentile(lateness, .99) : null,
      timerMaxMs: lateness.length ? Math.max(...lateness) : null,
    },
  };
  return freeze({ ...result, captureHash: hash(result) });
}
