import { RULES, VERSION, check, freeze, hash, rootSchema, monitorSchema, validatePlan, percentile } from './contract.mjs';

// Bounded NDJSON decoding for imported synthetic vectors. No file or network APIs.
export function decodeRows(lines) {
  check(lines && typeof lines[Symbol.iterator] === 'function', 'ROW_STREAM_REQUIRED');
  const rows = []; let bytes = 0;
  for (const line of lines) {
    check(typeof line === 'string' && Buffer.byteLength(line) <= RULES.maxRowBytes, 'ROW_BYTES');
    bytes += Buffer.byteLength(line) + 1;
    check(bytes <= RULES.maxRawBytes && rows.length < RULES.maxRoots, 'RAW_BUDGET');
    rows.push(rootSchema.parse(JSON.parse(line)));
  }
  return rows;
}
export function syntheticMonitoring(plan) {
  const end = plan.warmupMs + plan.measurementMs + plan.drainMs, values = [];
  for (let t = 0; t < end; t += RULES.monitorIntervalMs) values.push({ atMs: t, availableMiB: 4096, descendants: 0 });
  values.push({ atMs: end, availableMiB: 4096, descendants: 0 });
  return values;
}
export function collectSynthetic(planValue, capture, monitoring) {
  const plan = validatePlan(planValue);
  check(capture?.captureMode === 'SYNTHETIC' && capture.physicalExecuted === false, 'NO_PHYSICAL_COLLECTOR_BINDING');
  check(Array.isArray(capture.rows) && capture.rows.length === plan.arrivals.length && capture.rows.length <= RULES.maxRoots, 'ROOT_COUNT');
  check(Array.isArray(monitoring) && monitoring.length > 0 && monitoring.length <= RULES.maxMonitorSamples, 'MONITOR_BUDGET');
  const rows = capture.rows.map(r => rootSchema.parse(r)), monitors = monitoring.map(m => monitorSchema.parse(m));
  let rawBytes = 0, previousStart = -1, previousEnd = -1, previousStubEnd = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], p = plan.arrivals[i];
    rawBytes += Buffer.byteLength(JSON.stringify(r)) + 1;
    check(rawBytes <= RULES.maxRawBytes && Buffer.byteLength(JSON.stringify(r)) <= RULES.maxRowBytes, 'RAW_BUDGET');
    check(r.id === p.id && r.scheduledMs === p.scheduledMs && r.targetMs === p.targetMs && r.stubTargetMs === p.stubTargetMs, 'ROOT_IDENTITY');
    check((r.dispatchMs === null) === (r.outcome === 'UNSENT'), 'DISPATCH_ACCOUNTING');
    check(r.dispatchMs === null || r.dispatchMs >= r.scheduledMs, 'EARLY_DISPATCH');
    check(r.terminalMs === null ? ['UNSENT', 'UNRESOLVED'].includes(r.outcome) : !['UNSENT', 'UNRESOLVED'].includes(r.outcome) && r.terminalMs >= r.dispatchMs, 'TERMINAL_ACCOUNTING');
    check(r.serviceStartMs !== null || r.serviceEndMs === null, 'SERVICE_WITHOUT_START');
    if (r.serviceStartMs !== null) {
      check(r.dispatchMs !== null && r.serviceStartMs >= r.dispatchMs && r.serviceStartMs < r.scheduledMs + plan.deadlineMs, 'SERVICE_START');
      check(r.serviceStartMs >= previousStart && r.serviceStartMs >= previousEnd, 'SLOT_OVERLAP_OR_FIFO');
      check(r.serviceEndMs === null || r.serviceEndMs >= r.serviceStartMs + r.targetMs, 'SERVICE_EARLY_RELEASE');
      check(r.appReleaseMs === null || r.serviceEndMs !== null && r.appReleaseMs >= r.serviceEndMs, 'APP_RELEASE_BEFORE_SERVICE');
      previousStart = r.serviceStartMs; previousEnd = r.appReleaseMs ?? Infinity;
    }
    check(r.serviceStartMs !== null || r.appReleaseMs === null, 'RELEASE_WITHOUT_START');
    check(r.stubStartMs !== null || r.stubEndMs === null, 'STUB_WITHOUT_START');
    if (r.stubStartMs !== null) {
      check(r.serviceEndMs !== null && r.stubStartMs >= r.serviceEndMs && r.stubStartMs >= previousStubEnd && r.stubStartMs < r.scheduledMs + plan.deadlineMs, 'STUB_START_OR_OVERLAP');
      check(r.stubEndMs === null || r.stubEndMs >= r.stubStartMs + r.stubTargetMs, 'STUB_EARLY_RELEASE');
      previousStubEnd = r.stubEndMs ?? Infinity;
    }
    if (r.outcome === 'SUCCESS') check(r.stubEndMs !== null && r.terminalMs === r.stubEndMs && r.appReleaseMs === r.terminalMs && r.terminalMs < r.scheduledMs + plan.deadlineMs, 'SUCCESS_DEADLINE');
    if (r.outcome === 'QUEUE_FULL') check(r.serviceStartMs === null && r.terminalMs === r.dispatchMs, 'QUEUE_REJECTION_SERVICE');
    if (r.outcome === 'DEADLINE') check(r.terminalMs >= r.scheduledMs + plan.deadlineMs, 'EARLY_DEADLINE');
  }
  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  check(rows.every(r => [r.dispatchMs, r.serviceStartMs, r.serviceEndMs, r.stubStartMs, r.stubEndMs, r.appReleaseMs, r.terminalMs].every(t => t === null || t <= cutoff)), 'CAPTURE_AFTER_STOP');
  check(monitors.every((m, i) => m.atMs <= cutoff && (i === 0 || m.atMs > monitors[i - 1].atMs)), 'MONITOR_CLOCK');
  const failures = [];
  if (monitors[0].atMs !== 0 || monitors.at(-1).atMs !== cutoff || monitors.some((m, i) => i && m.atMs - monitors[i - 1].atMs > RULES.monitorMaxGapMs)) failures.push('MONITOR_COVERAGE');
  if (monitors[0].availableMiB < RULES.minAvailableBeforeMiB || monitors.some(m => m.availableMiB < RULES.minAvailableDuringMiB)) failures.push('RESOURCE_GATE');
  check(typeof capture.remainingBusy === 'boolean' && Number.isInteger(capture.remainingQueued) && capture.remainingQueued >= 0 && capture.remainingQueued <= 200, 'CLOSURE_SCHEMA');
  if (rows.some(r => r.outcome === 'UNSENT' || r.outcome === 'UNRESOLVED' || r.serviceStartMs !== null && r.appReleaseMs === null || r.stubStartMs !== null && r.stubEndMs === null) || capture.remainingBusy || capture.remainingQueued) failures.push('ROOT_OR_SERVICE_CLOSURE');
  const lateness = rows.filter(r => r.dispatchMs !== null).map(r => r.dispatchMs - r.scheduledMs);
  if (!lateness.length || percentile(lateness, .99) > RULES.generatorP99Ms || Math.max(...lateness) > RULES.generatorMaxMs) failures.push('GENERATOR_LAG');
  const cohort = rows.filter(r => r.scheduledMs >= plan.warmupMs && r.scheduledMs < plan.warmupMs + plan.measurementMs);
  const successes = cohort.filter(r => r.outcome === 'SUCCESS'), failed = cohort.filter(r => ['DEADLINE', 'QUEUE_FULL'].includes(r.outcome));
  const latencies = successes.map(r => r.terminalMs - r.scheduledMs);
  const windowSuccesses = rows.filter(r => r.outcome === 'SUCCESS' && r.terminalMs >= plan.warmupMs && r.terminalMs < plan.warmupMs + plan.measurementMs);
  const result = { version: VERSION, captureMode: 'SYNTHETIC', physicalExecuted: false, physicalProvenanceVerified: false, acceptance: false, productionCalibrated: false,
    planHash: plan.planHash, family: plan.family, phase: plan.phase, cellId: plan.cellId, rows, monitoring: monitors, failures, closure: { remainingBusy: capture.remainingBusy, remainingQueued: capture.remainingQueued },
    metrics: { offered: cohort.length, successes: successes.length, failures: failed.length, unresolved: cohort.length - successes.length - failed.length,
      throughputRps: successes.length / (plan.measurementMs / 1000), windowCompletionRps: windowSuccesses.length / (plan.measurementMs / 1000),
      errorRate: cohort.length ? failed.length / cohort.length : null, p50Ms: latencies.length ? percentile(latencies, .5) : null, p95Ms: latencies.length ? percentile(latencies, .95) : null,
      timerP99Ms: lateness.length ? percentile(lateness, .99) : null, timerMaxMs: lateness.length ? Math.max(...lateness) : null } };
  return freeze({ ...result, captureHash: hash(result) });
}
export function verifyCollection(plan, value) {
  check(value?.captureHash === hash(Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'captureHash'))), 'CAPTURE_HASH');
  const fresh = collectSynthetic(plan, { captureMode: value.captureMode, physicalExecuted: value.physicalExecuted, rows: value.rows,
    remainingBusy: value.closure.remainingBusy, remainingQueued: value.closure.remainingQueued }, value.monitoring);
  check(hash(fresh) === hash(value), 'CAPTURE_REPLAY_MISMATCH');
  return fresh;
}
