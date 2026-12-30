import fs from 'node:fs';
import { createHash } from 'node:crypto';

export const TIMING_R2_SHA = '5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b';

export const hashR2 = (bytes) =>
  createHash('sha256')
    .update(typeof bytes === 'string' || Buffer.isBuffer(bytes) ? bytes : JSON.stringify(bytes))
    .digest('hex');

export const ensureR2 = (ok, reason) => {
  if (!ok) throw new Error('TIMING_R2_' + reason);
};

export const finiteR2 = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function packetR2() {
  const bytes = fs.readFileSync(new URL('../timing-feasibility-r2.proposed.json', import.meta.url));
  ensureR2(hashR2(bytes) === TIMING_R2_SHA, 'PACKET_HASH');
  return JSON.parse(bytes);
}

export function makePlansR2() {
  const spec = packetR2();
  const byRate = new Map();
  for (const rate of spec.workload.rates) {
    let at = 0;
    const roots = [];
    for (let id = 0; ; id++) {
      const u =
        (createHash('sha256')
          .update(`timing-feasibility-r2:${spec.workload.seed}:${rate}:${id}`)
          .digest()
          .readUInt32BE(0) +
          0.5) /
        4294967296;
      at += (-Math.log1p(-u) * 1000) / rate;
      if (at >= spec.workload.warmupMs + spec.workload.observationMs) break;
      ensureR2(id < spec.limits.maxRootsPerCell, 'ROOT_CAP');
      roots.push({ id, scheduledMs: at });
    }
    byRate.set(rate, roots);
  }
  return spec.workload.order.map((cell) => {
    const body = { cell: { ...cell }, roots: structuredClone(byRate.get(cell.rps)) };
    return { ...body, sha256: hashR2(body) };
  });
}

export function requirePlanR2(plan) {
  const expected = makePlansR2().find((p) => p.cell.cellId === plan?.cell?.cellId);
  ensureR2(expected && hashR2(plan) === hashR2(expected), 'PLAN_IDENTITY');
  return expected;
}

export function authorizationR2(receipt, { stage = 'stageA' } = {}) {
  ensureR2(
    receipt &&
      typeof receipt === 'object' &&
      receipt.proposalSha256 === TIMING_R2_SHA &&
      receipt.stageAEngineeringAuthorized === true,
    'ENGINEERING_APPROVAL',
  );
  if (stage === 'stageB') {
    ensureR2(receipt.stageBCompilationAndNativeAuthorized === true, 'STAGE_B_NOT_AUTHORIZED');
  } else if (stage === 'stageC') {
    ensureR2(
      receipt.stageBCompilationAndNativeAuthorized === true &&
        receipt.stageCPhysicalMeasurementAuthorized === true &&
        receipt.measurementExecution === 'explicitly_authorized' &&
        receipt.attemptsAuthorized === 1 &&
        receipt.attemptConsumed === false,
      'PHYSICAL_NOT_AUTHORIZED',
    );
  } else if (stage !== 'stageA') {
    ensureR2(false, 'UNKNOWN_AUTH_STAGE');
  }
  return true;
}

/**
 * Strict fail-closed parser for timing-r2-win32-power-status.exe output.
 * Accepts ONLY exact 'Online', 'Offline', or 'Unknown' (with at most one trailing LF/CRLF),
 * exitCode === 0, empty stderr, and total stdout+stderr <= powerQueryOutputBytes (1024B).
 */
export function parsePowerStatusOutputV2({
  exitCode,
  stdout,
  stderr,
  outputBudgetExceeded = false,
  maxOutputBytes = 1024,
} = {}) {
  if (outputBudgetExceeded === true) {
    return { ok: false, acPower: null, reason: 'QUERY_OUTPUT_BUDGET' };
  }
  if (typeof stdout !== 'string' || typeof stderr !== 'string') {
    return { ok: false, acPower: null, reason: 'HOST_QUERY_OUTPUT_INVALID' };
  }
  const totalBytes = Buffer.byteLength(stdout, 'utf8') + Buffer.byteLength(stderr, 'utf8');
  if (totalBytes > maxOutputBytes) {
    return { ok: false, acPower: null, reason: 'QUERY_OUTPUT_BUDGET' };
  }
  if (exitCode !== 0) {
    return { ok: false, acPower: null, reason: 'HOST_QUERY_FAILED' };
  }
  if (stderr.length > 0) {
    return { ok: false, acPower: null, reason: 'HOST_QUERY_NONEMPTY_STDERR' };
  }
  let token = stdout;
  if (token.endsWith('\r\n')) token = token.slice(0, -2);
  else if (token.endsWith('\n')) token = token.slice(0, -1);

  if (token === 'Online') return { ok: true, acPower: true, reason: null };
  if (token === 'Offline') return { ok: true, acPower: false, reason: null };
  if (token === 'Unknown') return { ok: true, acPower: null, reason: null };
  return { ok: false, acPower: null, reason: 'HOST_QUERY_OUTPUT_INVALID' };
}

export function resourceGateR2(host, { during = false, preflightPower = null } = {}) {
  const limits = packetR2().limits;
  const reasons = [];
  if (!finiteR2(host?.availableMiB) || host.availableMiB < (during ? limits.minAvailableDuringRunMiB : limits.minFreeMemoryMiB)) {
    reasons.push('memory');
  }
  if (!Number.isSafeInteger(host?.logicalCpus) || host.logicalCpus < limits.minLogicalCpus) {
    reasons.push('cpu');
  }
  if (host?.acPower !== null && host?.acPower !== true && host?.acPower !== false) {
    reasons.push('power evidence');
  }
  if (host?.acPower === false || (preflightPower === true && host?.acPower !== true)) {
    reasons.push('power');
  }
  return {
    allowed: reasons.length === 0,
    reasons,
    powerUnverified: host?.acPower === null,
  };
}

export function distributionR2(values) {
  ensureR2(Array.isArray(values) && values.every(Number.isFinite), 'DISTRIBUTION');
  if (!values.length) {
    return { count: 0, p50: null, p75: null, p90: null, p95: null, p99: null, max: null, min: null };
  }
  const a = [...values].sort((x, y) => x - y);
  const q = (f) => a[Math.ceil(f * a.length) - 1];
  return {
    count: a.length,
    p50: q(0.5),
    p75: q(0.75),
    p90: q(0.9),
    p95: q(0.95),
    p99: q(0.99),
    max: a.at(-1),
    min: a[0],
  };
}

export function summarizeDispatchR2(plan, raw) {
  requirePlanR2(plan);
  const reasons = [];
  const fail = (x) => {
    if (!reasons.includes(x)) reasons.push(x);
  };
  const rows = raw?.roots ?? [];
  const limits = packetR2().limits;
  const metadataValid =
    raw?.cellId === plan.cell.cellId &&
    raw?.planSha256 === plan.sha256 &&
    raw?.proposalSha256 === TIMING_R2_SHA &&
    typeof raw?.runId === 'string' &&
    /^timing-r2-[a-z0-9-]{1,50}$/.test(raw.runId) &&
    finiteR2(raw?.anchorParent);
  if (!metadataValid) fail('metadata');
  if (!Array.isArray(rows) || rows.length !== plan.roots.length) {
    return {
      cell: plan.cell,
      operationalValid: false,
      reasons: [...reasons, 'root count'],
      timingPass: false,
      acceptance: false,
      productionCalibrated: false,
      stage8Complete: false,
    };
  }
  const seen = new Set();
  const all = [];
  const observation = [];
  const warmup = [];
  for (const c of rows) {
    const root = plan.roots[c.id];
    if (!root || seen.has(c.id)) {
      fail('root identity');
      continue;
    }
    seen.add(c.id);
    const expected = raw.anchorParent + root.scheduledMs;
    if (c.scheduledParent !== expected || !finiteR2(c.sentParent) || c.sentParent < expected || c.sentParent > expected + 1000) {
      fail('send chronology');
      continue;
    }
    const delay = c.sentParent - expected;
    all.push(delay);
    (root.scheduledMs >= 3000 ? observation : warmup).push(delay);
    if (!['success', 'timeout', 'error', 'not_sent'].includes(c.clientOutcome) || !finiteR2(c.clientTerminalParent) || c.clientTerminalParent < c.sentParent) {
      fail('terminal chronology');
    }
    if (c.clientOutcome !== 'success') fail('non-success outcome');
    if (c.clientOutcome === 'success' && c.clientTerminalParent >= expected + 1000) fail('late success');
    if (plan.cell.mode !== 'messaging' && c.clientTerminalParent !== c.sentParent) fail('local terminal instant');
    if (
      plan.cell.mode === 'messaging' &&
      (!finiteR2(c.echoReceivedParent) ||
        c.echoReceivedParent < c.sentParent ||
        (c.clientOutcome === 'success' && c.clientTerminalParent !== c.echoReceivedParent))
    ) {
      fail('echo completion');
    }
    if (!finiteR2(c.finalDispatchCallbackParent) || c.finalDispatchCallbackParent > c.sentParent || c.finalDispatchCallbackParent < expected) {
      fail('callback instant');
    }
    if (!finiteR2(c.callbackToSendMs) || c.callbackToSendMs !== c.sentParent - c.finalDispatchCallbackParent) {
      fail('callback duration');
    }
  }
  if (all.length !== plan.roots.length) fail('missing sends');
  if (observation.length < limits.minimumObservationRoots) fail('insufficient observation roots');
  const full = distributionR2(all);
  const observed = distributionR2(observation);
  const warm = distributionR2(warmup);
  if (full.max > limits.maxSendLatenessMs) fail('maximum dispatch lateness');
  return {
    cell: plan.cell,
    scope: 'dispatch-only-not-cell-validity',
    operationalValid: reasons.length === 0,
    reasons,
    timingPass:
      reasons.length === 0 &&
      full.p99 <= limits.maxSendLatenessP99Ms &&
      observed.p99 <= limits.maxSendLatenessP99Ms,
    full,
    observation: observed,
    warmup: warm,
    acceptance: false,
    productionCalibrated: false,
    stage8Complete: false,
  };
}

export function classifyCellsR2(cells) {
  const plans = makePlansR2();
  const reasons = [];
  const byId = new Map();
  for (const c of cells) {
    const id = c?.dispatch?.cell?.cellId;
    if (byId.has(id)) reasons.push('duplicate cell');
    byId.set(id, c);
  }
  if (cells.length !== 9) reasons.push('cell count');
  for (const plan of plans) {
    const c = byId.get(plan.cell.cellId);
    if (!c || hashR2(c.dispatch.cell) !== hashR2(plan.cell)) reasons.push('cell identity');
    if (!c || c.notExecuted || c.lifecycleValid !== true || c.resourcesValid !== true || c.sourceStable !== true || c.dispatch?.operationalValid !== true) {
      reasons.push('invalid/missing cell');
    }
  }
  return {
    classification: reasons.length
      ? 'inconclusive'
      : cells.some((c) => c.dispatch.timingPass !== true)
        ? 'timing_not_demonstrated'
        : 'timing_screen_passed_on_this_host_once',
    reasons: [...new Set(reasons)],
    acceptance: false,
    productionCalibrated: false,
    stage8Complete: false,
  };
}
