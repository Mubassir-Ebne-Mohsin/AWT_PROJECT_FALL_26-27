// Stage 5A R1.2 comprehensive offline test suite (S5A-01..S5A-20).
// Runs strictly in disposable os.tmpdir() directories using fake monotonic clocks,
// synthetic receipts, synthetic pin fixtures, and injected execHelper doubles.
// ZERO real native binary launches, ZERO Invoke-V6PhysicalUnit.ps1 executions,
// ZERO edits outside disposable temp directories.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  EXPECTED_V6_JOB_LIMITS,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  RULES,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  buildConfirmatoryPhysicalPlan,
  generateConfirmatoryCapturePlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import { buildLockedPooledFit } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';
import { createSyntheticTestObserver } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  serializeCompactCanonical,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { VERSION as R2_VERSION } from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  STAGE5_EXPECTED_P14,
  STAGE5_POWER_HELPER,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import { NATIVE_ARTIFACT_SPECS } from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs';
import {
  DEFAULT_PHYSICAL_SPIN_WINDOW_MS,
  parseWorkerInputText,
  runConfirmatoryPhysicalWorkerInProcess,
  validateConfirmatoryCapturePlan,
} from './stage5a-physical-worker.mjs';
import {
  MAX_HANDSHAKE_RTT_MS,
  MAX_PEAK_JOB_COMMIT_BYTES,
  collectConfirmatoryPhysicalCell,
  validatePhysicalHostProvenance,
  writeRowsToBoundedStdoutWriter,
} from './stage5a-physical-collector.mjs';
import {
  DEFAULT_STAGED_MANIFEST_PATH,
  FORBIDDEN_LIVE_KEYS,
  MAX_DIAGNOSTIC_RESULT_BYTES,
  MAX_DIAGNOSTIC_STDERR_BYTES,
  STAGE5A_MONITOR_INTERVAL_MS,
  STAGE5A_R1_2_STATUS,
  buildInactiveContinuationProposal,
  redactAndBoundText,
  runStage5aPhysicalBatch,
  runStage5aPhysicalBatchForTestOnly,
  runStage5aVerifyOnly,
  safeErrorMessage,
  validateHelperResultObject,
} from './stage5a-physical-runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNNER_CLI = path.join(HERE, 'stage5a-physical-runner.mjs');
const PS1_PATH = path.join(HERE, 'Invoke-V6PhysicalUnit.ps1');
const EXPECTED_FLAGS_HEX = '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16);
const TOKEN_A = 'a'.repeat(64);
const PACKET_SHA = STAGE5_EXPECTED_P14.packetSha256;
const WORKER_FAKE_SHA = '1'.repeat(64);

const { design: REAL_DESIGN } = loadAndVerifyConfirmatoryDesign(DEFAULT_REPO_ROOT);
const REAL_PHYS_PLAN = buildConfirmatoryPhysicalPlan(REAL_DESIGN);

function makeTmpDir(t, prefix = 'sf-s5a-r11-test-') {
  const dir = path.win32.resolve(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function copyP14ToTemp(destDir, { restoreInactiveArchive = false } = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const name of fs.readdirSync(DEFAULT_P14_DIR)) {
    if (name === 'runs') continue;
    const src = path.win32.join(DEFAULT_P14_DIR, name);
    const dst = path.win32.join(destDir, name);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
  if (restoreInactiveArchive) {
    fs.copyFileSync(
      path.win32.join(DEFAULT_P14_DIR, 'approval.confirmatory.inactive.archive.json'),
      path.win32.join(destDir, 'approval.confirmatory.json')
    );
    const map = [
      ['continuation.fit-1-to-fit-2.template.archive.json', 'continuation.fit-1-to-fit-2.json'],
      ['continuation.fit-2-to-heldout-1.template.archive.json', 'continuation.fit-2-to-heldout-1.json'],
      ['continuation.heldout-1-to-heldout-2.template.archive.json', 'continuation.heldout-1-to-heldout-2.json'],
    ];
    for (const [arch, live] of map) {
      fs.copyFileSync(path.win32.join(DEFAULT_P14_DIR, arch), path.win32.join(destDir, live));
    }
  }
}

function parsePsArgs(psArgs) {
  const map = {};
  for (let i = 0; i < psArgs.length; i++) {
    const k = psArgs[i];
    if (typeof k === 'string' && k.startsWith('-') && i + 1 < psArgs.length && !String(psArgs[i + 1]).startsWith('-')) {
      map[k.slice(1)] = psArgs[i + 1];
      i += 1;
    }
  }
  return map;
}

function makeFakeBatchClock(start = 1000) {
  let now = start;
  return {
    nowMs: () => now,
    isoNow: () => new Date(1767016000000 + now).toISOString(),
    advance: ms => { now += ms; },
  };
}

function makeActiveReceipt({
  packetSha256 = PACKET_SHA,
  authorizedBatches = ['fit-1'],
  overrides = {},
} = {}) {
  return {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetId: STAGE5_EXPECTED_P14.packetId,
    packetStatus: STAGE5_EXPECTED_P14.packetStatus,
    packetSha256,
    authorized: true,
    attemptsAuthorized: 1,
    authorizedBatches,
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
    ...overrides,
  };
}

function makeValidHostProvenance(token = TOKEN_A, overrides = {}) {
  return {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: EXPECTED_FLAGS_HEX,
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    processCommitBytes: EXPECTED_V6_JOB_LIMITS.processCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    peakJobCommitBytes: 64 * 1024 * 1024,
    exitCode: 0,
    timedOut: false,
    terminationError: 0,
    rootExited: true,
    jobEmptyVerified: true,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    acStatus: 'Online',
    logicalCpus: 8,
    handshakeRttMs: 5,
    physicalEvidenceToken: token,
    workDurationMs: 265000,
    cleanupDurationMs: 500,
    minDuringAvailableMiB: 2048,
    maxMonitorGapMs: 500,
    ...overrides,
  };
}

function makeValidMonitoring(plan, { intervalMs = 500, availableMiB = 3072, descendants = 0 } = {}) {
  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  const samples = [];
  for (let t = 0; t < cutoff; t += intervalMs) {
    samples.push({ atMs: t, availableMiB, descendants });
  }
  samples.push({ atMs: cutoff, availableMiB, descendants: 0 });
  return samples;
}

async function runFastSyntheticWorker(plan, token = TOKEN_A) {
  let simNs = 1_000_000_000n;
  const emitted = [];
  const res = await runConfirmatoryPhysicalWorkerInProcess(
    {
      plan,
      handshake: { parentOriginNs: '1000000000', handshakeStartParentNs: '1000000000' },
      physicalEvidenceToken: token,
    },
    {
      spinWindowMs: 0,
      captureMode: 'PHYSICAL',
      physicalExecuted: true,
      nowNs: () => simNs,
      setTimeoutImpl: (fn, ms) => {
        simNs += BigInt(Math.max(0, Math.round(ms)) * 1_000_000);
        fn();
        return 1;
      },
      clearTimeoutImpl: () => {},
      onLine: line => emitted.push(JSON.parse(line)),
    }
  );
  return { emitted, ...res };
}

function makeValidFastCaptureSync(plan, token = TOKEN_A) {
  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  const rows = plan.arrivals.map(r => ({
    ...r,
    dispatchMs: null,
    serviceStartMs: null,
    serviceEndMs: null,
    stubStartMs: null,
    stubEndMs: null,
    appReleaseMs: null,
    terminalMs: null,
    outcome: 'UNSENT',
  }));
  const appState = rows.map(() => 'new');
  const stubState = rows.map(() => 'new');
  let appBusy = null;
  let stubBusy = null;
  let appWaiting = [];
  let stubWaiting = [];
  let clock = 0;
  let seq = 0;
  const heap = [];
  const less = (a, b) =>
    a.at < b.at || (a.at === b.at && (a.priority < b.priority || (a.priority === b.priority && a.order < b.order)));
  const push = e => {
    heap.push(e);
    for (let i = heap.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (!less(heap[i], heap[p])) break;
      [heap[i], heap[p]] = [heap[p], heap[i]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0;;) {
        let j = i;
        const l = 2 * i + 1;
        const r = l + 1;
        if (l < heap.length && less(heap[l], heap[j])) j = l;
        if (r < heap.length && less(heap[r], heap[j])) j = r;
        if (j === i) break;
        [heap[i], heap[j]] = [heap[j], heap[i]];
        i = j;
      }
    }
    return top;
  };
  const at = (due, priority, fn) => push({ at: due, priority, order: seq++, fn });
  const terminal = (r, outcome, t) => { if (r.terminalMs === null) { r.terminalMs = t; r.outcome = outcome; } };
  const pumpApp = t => {
    while (!appBusy && appWaiting.length) {
      const r = appWaiting.shift();
      if (r.terminalMs !== null || appState[r.id] !== 'queued') continue;
      if (t >= r.scheduledMs + plan.deadlineMs) { terminal(r, 'DEADLINE', t); appState[r.id] = 'done'; }
      else startApp(r, t);
    }
  };
  const releaseApp = (r, t) => {
    if (appState[r.id] === 'done') return;
    appState[r.id] = 'done';
    r.appReleaseMs = t;
    appBusy = null;
    pumpApp(t);
  };
  const pumpStub = t => {
    while (!stubBusy && stubWaiting.length) {
      const r = stubWaiting.shift();
      if (r.terminalMs !== null || stubState[r.id] !== 'queued') continue;
      if (t >= r.scheduledMs + plan.deadlineMs) { terminal(r, 'DEADLINE', t); stubState[r.id] = 'done'; releaseApp(r, t); }
      else startStub(r, t);
    }
  };
  const startStub = (r, t) => {
    stubBusy = r;
    stubState[r.id] = 'processing';
    r.stubStartMs = t;
    at(t + r.stubTargetMs, 1, fin => {
      r.stubEndMs = fin;
      stubState[r.id] = 'done';
      stubBusy = null;
      if (r.terminalMs === null) terminal(r, 'SUCCESS', fin);
      releaseApp(r, fin);
      pumpStub(fin);
    });
  };
  const startApp = (r, t) => {
    appBusy = r;
    appState[r.id] = 'processing';
    r.serviceStartMs = t;
    at(t + r.targetMs, 1, fin => {
      r.serviceEndMs = fin;
      if (r.terminalMs !== null) { releaseApp(r, fin); return; }
      appState[r.id] = 'children';
      if (!stubBusy) startStub(r, fin);
      else { stubState[r.id] = 'queued'; stubWaiting.push(r); }
    });
  };
  const offer = (r, t) => {
    r.dispatchMs = t;
    r.outcome = 'UNRESOLVED';
    if (t >= r.scheduledMs + plan.deadlineMs) { terminal(r, 'DEADLINE', t); appState[r.id] = 'done'; return; }
    if (!appBusy) startApp(r, t);
    else {
      appWaiting = appWaiting.filter(x => x.terminalMs === null);
      if (appWaiting.length >= plan.waitingCapacity) { terminal(r, 'QUEUE_FULL', t); appState[r.id] = 'done'; return; }
      appState[r.id] = 'queued';
      appWaiting.push(r);
    }
    at(r.scheduledMs + plan.deadlineMs, 0, dl => {
      terminal(r, 'DEADLINE', dl);
      if (appState[r.id] === 'queued') { appState[r.id] = 'done'; appWaiting = appWaiting.filter(x => x !== r); }
      else if (appState[r.id] === 'children') {
        if (stubState[r.id] === 'queued') { stubState[r.id] = 'done'; stubWaiting = stubWaiting.filter(x => x !== r); }
        releaseApp(r, dl);
      }
    });
  };
  for (const r of rows) at(r.scheduledMs, 3, t => offer(r, t));
  while (heap.length && heap[0].at <= cutoff) {
    const e = pop();
    clock = e.at;
    e.fn(clock);
  }
  return {
    type: 'capture',
    version: plan.version,
    cellId: plan.cellId,
    phase: plan.phase,
    family: plan.family,
    planHash: plan.planHash,
    captureMode: 'PHYSICAL',
    physicalExecuted: true,
    physicalEvidenceToken: token,
    rows,
    remainingBusy: appBusy !== null || stubBusy !== null,
    remainingQueued: appWaiting.length + stubWaiting.length,
    earlyWakeups: 0,
    eventsScheduled: seq,
  };
}

function makeFakeValidArtifacts() {
  return {
    ok: true,
    failures: [],
    artifacts: {
      v6BrokerExe: { ok: true, path: NATIVE_ARTIFACT_SPECS.v6BrokerExe.defaultPath, expectedSha256: NATIVE_ARTIFACT_SPECS.v6BrokerExe.expectedSha256 },
      v6Dll: { ok: true, path: NATIVE_ARTIFACT_SPECS.v6Dll.defaultPath, expectedSha256: NATIVE_ARTIFACT_SPECS.v6Dll.expectedSha256 },
      nodeExe: { ok: true, path: NATIVE_ARTIFACT_SPECS.nodeExe.defaultPath, expectedSha256: NATIVE_ARTIFACT_SPECS.nodeExe.expectedSha256 },
      powerHelperExe: { ok: true, path: path.win32.join(DEFAULT_REPO_ROOT, STAGE5_POWER_HELPER.relPath), expectedSha256: STAGE5_POWER_HELPER.sha256 },
      pinHelperExe: { ok: true, path: NATIVE_ARTIFACT_SPECS.pinHelperExe.defaultPath, expectedSha256: NATIVE_ARTIFACT_SPECS.pinHelperExe.expectedSha256 },
    },
  };
}

function makeSyntheticPinBridgeDouble() {
  return { syntheticTestOnly: true, liveWin32Qualified: false };
}

function makeBaseTestOnlyDeps(clock, overrides = {}) {
  return {
    verifyP14: () => ({ ok: true, failures: [], packetSha256: PACKET_SHA, receipt: makeActiveReceipt({ authorizedBatches: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3'] }) }),
    hostPreflight: () => ({ ok: true, failures: [], freeMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
    verifyArtifacts: () => makeFakeValidArtifacts(),
    verifyStage5aFiles: () => ({ ok: true, failures: [], hashes: { 'stage5a-physical-worker.mjs': WORKER_FAKE_SHA } }),
    pinBridge: makeSyntheticPinBridgeDouble(),
    clock,
    design: REAL_DESIGN,
    ...overrides,
  };
}

function makeSyntheticPhysicalLauncher({ store, planByUnitId, packetSha256 }) {
  return unit => {
    const generated = planByUnitId[unit.unitId];
    assert.ok(generated && generated.plan, `plan missing for ${unit.unitId}`);
    const token = crypto.randomBytes(32).toString('hex');
    const capture = makeValidFastCaptureSync(generated.plan, token);
    const monitoring = makeValidMonitoring(generated.plan);
    const hostProvenance = makeValidHostProvenance(token);
    const collection = collectConfirmatoryPhysicalCell({
      plan: generated.plan,
      capture,
      monitoring,
      hostProvenance,
      packetSha256,
    });
    const stdoutWriter = store.createBoundedStdoutWriter(unit.unitId, {
      expectedRootCount: generated.arrivalCount,
    });
    writeRowsToBoundedStdoutWriter(stdoutWriter, collection.rows);
    return {
      v6DllSha256: hostProvenance.v6DllSha256,
      limitsFlags: hostProvenance.limitsFlags,
      jobCommitBytes: hostProvenance.jobCommitBytes,
      activeProcessLimit: hostProvenance.activeProcessLimit,
      timedOut: hostProvenance.timedOut,
      terminationError: hostProvenance.terminationError,
      rootExited: hostProvenance.rootExited,
      jobEmptyVerified: hostProvenance.jobEmptyVerified,
      minDuringAvailableMiB: hostProvenance.minDuringAvailableMiB,
      maxMonitorGapMs: hostProvenance.maxMonitorGapMs,
      exitCode: hostProvenance.exitCode,
      signal: null,
      workDurationMs: hostProvenance.workDurationMs,
      cleanupDurationMs: hostProvenance.cleanupDurationMs,
      activeAfter: hostProvenance.activeAfter,
      pidsAfter: hostProvenance.pidsAfter,
      tempRemoved: hostProvenance.tempRemoved,
      collection,
      stdoutWriter,
      monitorSamples: monitoring,
    };
  };
}

function makeHelperResultFromArgs(psArgs, overrides = {}) {
  const args = parsePsArgs(psArgs);
  return {
    ok: false,
    unitId: args.UnitId,
    runNonce: args.RunNonce,
    packetSha256: args.ExpectedPacketSha,
    v6DllSha256: args.ExpectedDllSha,
    nodeExeSha256: args.ExpectedNodeSha,
    powerHelperSha256: args.ExpectedPowerSha,
    workerScriptSha256: args.ExpectedWorkerSha,
    failureReason: 'DURING_RUN_RAM_BELOW_MIN:516.3',
    minDuringAvailableMiB: 516.3,
    maxMonitorGapMs: 842.5,
    peakJobCommitBytes: 109981696,
    exitCode: 1,
    timedOut: false,
    terminationError: 0,
    rootExited: true,
    jobEmptyVerified: false,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    ...overrides,
  };
}

function makeHelperExecError(message, { status = 1, signal = null, code = null, killed = false, stderr = '' } = {}) {
  const err = new Error(message);
  err.status = status;
  err.signal = signal;
  err.code = code;
  err.killed = killed;
  err.stderr = stderr;
  return err;
}

function writeHelperSuccessArtifacts(psArgs, payload, monitoring) {
  const args = parsePsArgs(psArgs);
  const capture = makeValidFastCaptureSync(payload.plan, payload.physicalEvidenceToken);
  const stdoutCopyPath = `${args.ResultPath}.stdout.ndjson`;
  const lines = [
    JSON.stringify({ type: 'handshake_ack', parentOriginNs: payload.handshake.parentOriginNs }),
    JSON.stringify(capture),
  ];
  fs.writeFileSync(stdoutCopyPath, lines.join('\n') + '\n', 'utf8');
  const startNs = '1000000000';
  const endNs = '1005000000';
  const res = {
    ok: true,
    unitId: args.UnitId,
    runNonce: args.RunNonce,
    packetSha256: args.ExpectedPacketSha,
    failureReason: null,
    v6DllSha256: args.ExpectedDllSha,
    nodeExeSha256: args.ExpectedNodeSha,
    powerHelperSha256: args.ExpectedPowerSha,
    workerScriptSha256: args.ExpectedWorkerSha,
    limitsFlags: EXPECTED_FLAGS_HEX,
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    processCommitBytes: EXPECTED_V6_JOB_LIMITS.processCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    peakJobCommitBytes: 64 * 1024 * 1024,
    exitCode: 0,
    timedOut: false,
    terminationError: 0,
    rootExited: true,
    jobEmptyVerified: true,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    acStatus: 'Online',
    logicalCpus: 8,
    minDuringAvailableMiB: 2048,
    maxMonitorGapMs: 500,
    workDurationMs: 265000,
    cleanupDurationMs: 500,
    handshakeStartParentNs: startNs,
    handshakeEndParentNs: endNs,
    stdoutCopyPath,
    stderrCopyPath: null,
    monitoring,
  };
  fs.writeFileSync(args.ResultPath, JSON.stringify(res, null, 2) + '\n', 'utf8');
}

function listFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

function makeActiveContinuationFromProposal(proposal) {
  return {
    ...proposal,
    templateOnly: false,
    authorized: true,
    ownerApproved: true,
    approvalStatement: 'Synthetic test-only continuation approval',
    approvedAt: '2026-12-29T15:00:00.000Z',
    approvedBy: 'synthetic-test-harness',
    syntheticTestOnly: true,
  };
}

// ---------------------------------------------------------------------------
// S5A-01..S5A-12: Preserved Stage 5A baseline regressions
// ---------------------------------------------------------------------------

test('S5A-01: stage5a-physical-worker validates fit/C/1 & heldout/V/0.80/1 plans and rejects legacy/bad plans', async () => {
  assert.equal(DEFAULT_PHYSICAL_SPIN_WINDOW_MS, 18);

  const fitC1Unit = REAL_PHYS_PLAN.fitUnits.find(u => u.unitId === 'fit/C/1');
  const fitC1Plan = generateConfirmatoryCapturePlan(fitC1Unit, null).plan;
  const validatedFit = validateConfirmatoryCapturePlan(fitC1Plan);
  assert.equal(validatedFit.cellId, 'fit/C/1');
  assert.equal(validatedFit.version, 'RL-SV-CONFIRMATORY-R1');

  const fakeFitV = {
    family: 'V',
    isPrimaryFit: true,
    lockedBeforeHeldout: true,
    totalMeanMs: 25,
    fitHash: hash({ fake: 'V', totalMeanMs: 25 }),
  };
  const hoVUnit = REAL_PHYS_PLAN.heldoutUnits.find(u => u.unitId === 'heldout/V/0.80/1');
  const hoVPlan = generateConfirmatoryCapturePlan(hoVUnit, fakeFitV).plan;
  const validatedHo = validateConfirmatoryCapturePlan(hoVPlan);
  assert.equal(validatedHo.cellId, 'heldout/V/0.80/1');
  assert.equal(validatedHo.measurementMs, 190000);
  assert.equal(validatedHo.fitHash, fakeFitV.fitHash);

  assert.deepEqual(parseWorkerInputText('\uFEFF{"ok":1}'), { ok: 1 });
  assert.throws(() => parseWorkerInputText(''), /WORKER_INPUT_EMPTY/);

  const legacyPlan = { ...fitC1Plan, version: R2_VERSION };
  delete legacyPlan.planHash;
  legacyPlan.planHash = hash(legacyPlan);
  assert.throws(() => validateConfirmatoryCapturePlan(legacyPlan));

  assert.throws(() => validateConfirmatoryCapturePlan({ ...fitC1Plan, planHash: '0'.repeat(64) }), /PLAN_HASH/);

  const badIdBody = { ...fitC1Plan, cellId: 'fit/V/1' };
  delete badIdBody.planHash;
  assert.throws(() => validateConfirmatoryCapturePlan({ ...badIdBody, planHash: hash(badIdBody) }), /PLAN_ID/);

  const badRateBody = { ...fitC1Plan, rateRps: 6 };
  delete badRateBody.planHash;
  assert.throws(() => validateConfirmatoryCapturePlan({ ...badRateBody, planHash: hash(badRateBody) }), /PLAN_PHASE/);

  const badConstArrivals = fitC1Plan.arrivals.map((a, i) => (i === 0 ? { ...a, targetMs: 21 } : a));
  const badConstBody = { ...fitC1Plan, arrivals: badConstArrivals };
  delete badConstBody.planHash;
  assert.throws(() => validateConfirmatoryCapturePlan({ ...badConstBody, planHash: hash(badConstBody) }), /CONSTANT_TARGET/);

  const validHs = { parentOriginNs: '1000', handshakeStartParentNs: '1000' };
  const failFastOpts = { onLine: () => { throw new Error('UNEXPECTED_EXECUTION_PASSED_VALIDATION'); } };
  await assert.rejects(() => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: 'bad' }, failFastOpts), /PHYSICAL_TOKEN_INVALID/);
  await assert.rejects(() => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, physicalEvidenceToken: TOKEN_A }, failFastOpts), /WORKER_HANDSHAKE_REQUIRED/);
  await assert.rejects(() => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: TOKEN_A }, { ...failFastOpts, spinWindowMs: -1 }), /SPIN_WINDOW_INVALID/);
  await assert.rejects(() => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: TOKEN_A }, { ...failFastOpts, spinWindowMs: 51 }), /SPIN_WINDOW_INVALID/);
  await assert.rejects(() => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: TOKEN_A }, { ...failFastOpts, spinWindowMs: Number.NaN }), /SPIN_WINDOW_INVALID/);
});

test('S5A-02: runConfirmatoryPhysicalWorkerInProcess emits handshake_ack + capture NDJSON matching exact arrivals', async () => {
  const fitC1Unit = REAL_PHYS_PLAN.fitUnits.find(u => u.unitId === 'fit/C/1');
  const fitC1Plan = generateConfirmatoryCapturePlan(fitC1Unit, null).plan;

  const { emitted, handshakeAck, capture } = await runFastSyntheticWorker(fitC1Plan, TOKEN_A);
  assert.equal(emitted.length, 2);
  assert.equal(emitted[0].type, 'handshake_ack');
  assert.equal(emitted[1].type, 'capture');
  assert.equal(handshakeAck.type, 'handshake_ack');
  assert.equal(capture.version, 'RL-SV-CONFIRMATORY-R1');
  assert.equal(capture.cellId, 'fit/C/1');
  assert.equal(capture.planHash, fitC1Plan.planHash);
  assert.equal(capture.captureMode, 'PHYSICAL');
  assert.equal(capture.physicalExecuted, true);
  assert.equal(capture.physicalEvidenceToken, TOKEN_A);
  assert.equal(capture.rows.length, fitC1Plan.arrivals.length);
  assert.equal(capture.remainingBusy, false);
  assert.equal(capture.remainingQueued, 0);
  for (let i = 0; i < fitC1Plan.arrivals.length; i++) {
    assert.equal(capture.rows[i].id, fitC1Plan.arrivals[i].id);
    assert.equal(capture.rows[i].scheduledMs, fitC1Plan.arrivals[i].scheduledMs);
    assert.equal(capture.rows[i].targetMs, fitC1Plan.arrivals[i].targetMs);
    assert.equal(capture.rows[i].stubTargetMs, fitC1Plan.arrivals[i].stubTargetMs);
    assert.ok(capture.rows[i].dispatchMs >= capture.rows[i].scheduledMs);
  }
});

test('S5A-03: collector outputs compact collection accepted by writePhysicalCollection and buildLockedPooledFit (4x C)', t => {
  const studyDir = makeTmpDir(t, 'sf-s5a-col-store-');
  const store = createConfirmatoryStore({ studyDir, allowCreate: true });
  const cUnits = REAL_PHYS_PLAN.fitUnits.filter(u => u.family === 'C').sort((a, b) => a.segment - b.segment);
  assert.equal(cUnits.length, 4);
  const collections = [];

  for (const unit of cUnits) {
    const plan = generateConfirmatoryCapturePlan(unit, null).plan;
    const capture = makeValidFastCaptureSync(plan, TOKEN_A);
    const monitoring = makeValidMonitoring(plan);
    const col = collectConfirmatoryPhysicalCell({
      plan,
      capture,
      monitoring,
      hostProvenance: makeValidHostProvenance(TOKEN_A),
      packetSha256: PACKET_SHA,
    });
    assert.equal(col.engineeringValid, true);
    assert.deepEqual(col.failures, []);
    assert.equal(col.monitoring, undefined);
    assert.equal(col.monitoringSummary.sampleCount, monitoring.length);
    const headerBytes = serializeCompactCanonical({ ...col, rows: [] }).length;
    assert.ok(headerBytes <= OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes, `headerBytes=${headerBytes}`);
    const written = store.writePhysicalCollection(unit.unitId, col);
    assert.ok(fs.existsSync(written.absPath));
    collections.push(col);
  }

  const pooledFitC = buildLockedPooledFit(collections, 'C');
  assert.equal(pooledFitC.family, 'C');
  assert.equal(pooledFitC.fitTier, 'fit-4x-pooled');
  assert.equal(pooledFitC.lockedBeforeHeldout, true);
  assert.equal(pooledFitC.isPrimaryFit, true);
  assert.equal(pooledFitC.segmentIds.length, 4);
  assert.ok(pooledFitC.sampleCount >= 4000, `sampleCount=${pooledFitC.sampleCount}`);
});

test('S5A-04: collector rejects every invalid V6 host provenance field', () => {
  const fitC1Unit = REAL_PHYS_PLAN.fitUnits.find(u => u.unitId === 'fit/C/1');
  const plan = generateConfirmatoryCapturePlan(fitC1Unit, null).plan;
  const capture = makeValidFastCaptureSync(plan, TOKEN_A);
  const monitoring = makeValidMonitoring(plan);

  const badProvenanceCases = [
    ['v6DllSha256', { v6DllSha256: '0'.repeat(64) }, /V6_DLL_SHA_MISMATCH/],
    ['limitsFlags', { limitsFlags: '0x2300' }, /JOB_LIMITS_FLAGS_MISMATCH/],
    ['jobCommitBytes', { jobCommitBytes: 128 * 1024 * 1024 }, /JOB_COMMIT_LIMIT_MISMATCH/],
    ['processCommitBytes', { processCommitBytes: 128 * 1024 * 1024 }, /PROCESS_COMMIT_LIMIT_MISMATCH/],
    ['activeProcessLimit', { activeProcessLimit: 3 }, /ACTIVE_PROCESS_LIMIT_MISMATCH/],
    ['peakJobCommitBytes', { peakJobCommitBytes: MAX_PEAK_JOB_COMMIT_BYTES + 1 }, /PEAK_JOB_COMMIT_EXCEEDED/],
    ['minDuringAvailableMiB', { minDuringAvailableMiB: 1535.9 }, /DURING_RAM_BELOW_1536/],
    ['maxMonitorGapMs', { maxMonitorGapMs: 1001 }, /MONITOR_GAP_EXCEEDED/],
    ['handshakeRttMs', { handshakeRttMs: MAX_HANDSHAKE_RTT_MS + 0.1 }, /HANDSHAKE_RTT_EXCEEDED/],
    ['acStatus', { acStatus: 'Offline' }, /AC_POWER_NOT_ONLINE/],
    ['logicalCpus', { logicalCpus: 3 }, /LOW_LOGICAL_CPUS/],
    ['tempRemoved', { tempRemoved: false }, /TEMP_CLEANUP_INCOMPLETE/],
    ['timedOut', { timedOut: true }, /WORKER_TIMED_OUT/],
    ['terminationError', { terminationError: 5 }, /WORKER_TERMINATION_ERROR/],
    ['exitCode', { exitCode: 1 }, /WORKER_EXIT_FAILED/],
    ['rootExited', { rootExited: false }, /ROOT_NOT_EXITED/],
    ['jobEmptyVerified', { jobEmptyVerified: false }, /JOB_EMPTY_NOT_VERIFIED/],
    ['activeAfter', { activeAfter: 1 }, /DESCENDANT_LEAK_AFTER_EXIT/],
    ['pidsAfter', { pidsAfter: 1 }, /DESCENDANT_LEAK_AFTER_EXIT/],
    ['tokenMismatch', { physicalEvidenceToken: 'b'.repeat(64) }, /PHYSICAL_TOKEN_MISMATCH/],
    ['workDurationMs', { workDurationMs: 300001 }, /WORK_WALL_EXCEEDED/],
    ['cleanupDurationMs', { cleanupDurationMs: 30001 }, /CLEANUP_WALL_EXCEEDED/],
  ];

  for (const [label, override, re] of badProvenanceCases) {
    assert.throws(() => validatePhysicalHostProvenance(makeValidHostProvenance(TOKEN_A, override), TOKEN_A), re, `expected provenance failure for ${label}`);
  }

  assert.throws(
    () => collectConfirmatoryPhysicalCell({
      plan,
      capture: { ...capture, captureMode: 'SYNTHETIC', physicalExecuted: false },
      monitoring,
      hostProvenance: makeValidHostProvenance(TOKEN_A),
      packetSha256: PACKET_SHA,
    }),
    /SYNTHETIC_REJECTED_AS_PHYSICAL/
  );
});

test('S5A-05: collector rejects causality/closure/monitor/lag faults and writeRowsToBoundedStdoutWriter enforces compact bound & closes', () => {
  const fitC1Unit = REAL_PHYS_PLAN.fitUnits.find(u => u.unitId === 'fit/C/1');
  const plan = generateConfirmatoryCapturePlan(fitC1Unit, null).plan;
  const baseCapture = makeValidFastCaptureSync(plan, TOKEN_A);
  const baseMon = makeValidMonitoring(plan);
  const hp = makeValidHostProvenance(TOKEN_A);

  const earlyRows = baseCapture.rows.map((r, i) => (i === 0 ? { ...r, dispatchMs: Math.max(0, r.scheduledMs - 1) } : r));
  assert.throws(() => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: earlyRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }), /EARLY_DISPATCH/);

  const earlySvcRows = baseCapture.rows.map((r, i) => (i === 0 ? { ...r, serviceEndMs: r.serviceStartMs + r.targetMs - 1 } : r));
  assert.throws(() => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: earlySvcRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }), /SERVICE_EARLY_RELEASE/);

  const earlyStubRows = baseCapture.rows.map((r, i) => (i === 0 ? { ...r, stubEndMs: r.stubStartMs + r.stubTargetMs - 1 } : r));
  assert.throws(() => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: earlyStubRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }), /STUB_EARLY_RELEASE/);

  let overlapIdx = baseCapture.rows.findIndex((r, i) => i > 0 && r.dispatchMs !== null && baseCapture.rows[i - 1].appReleaseMs !== null && r.dispatchMs < baseCapture.rows[i - 1].appReleaseMs);
  if (overlapIdx === -1) overlapIdx = 1;
  const overlapRows = baseCapture.rows.map((r, i) => {
    if (i === overlapIdx && baseCapture.rows[overlapIdx - 1].appReleaseMs !== null && r.dispatchMs < baseCapture.rows[overlapIdx - 1].appReleaseMs) {
      return { ...r, serviceStartMs: r.dispatchMs };
    }
    if (i === overlapIdx - 1 && baseCapture.rows[overlapIdx].serviceStartMs !== null) {
      const bumped = baseCapture.rows[overlapIdx].serviceStartMs + 5;
      return { ...r, stubEndMs: bumped, appReleaseMs: bumped, terminalMs: bumped };
    }
    return r;
  });
  assert.throws(() => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: overlapRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }), /SLOT_OVERLAP_OR_FIFO/);

  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  const lateRows = baseCapture.rows.map((r, i) => (i === baseCapture.rows.length - 1 ? { ...r, outcome: 'DEADLINE', terminalMs: cutoff + 1 } : r));
  assert.throws(() => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: lateRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }), /CAPTURE_AFTER_STOP/);

  const badMonClock = [baseMon[0], { ...baseMon[2] }, { ...baseMon[1] }, ...baseMon.slice(3)];
  assert.throws(() => collectConfirmatoryPhysicalCell({ plan, capture: baseCapture, monitoring: badMonClock, hostProvenance: hp, packetSha256: PACKET_SHA }), /MONITOR_CLOCK/);

  assert.ok(collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, remainingBusy: true }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }).failures.includes('ROOT_OR_SERVICE_CLOSURE'));
  const gapMon = [baseMon[0], ...baseMon.filter(m => m.atMs >= 1500)];
  assert.ok(collectConfirmatoryPhysicalCell({ plan, capture: baseCapture, monitoring: gapMon, hostProvenance: hp, packetSha256: PACKET_SHA }).failures.includes('MONITOR_COVERAGE'));
  const lowRamMon = baseMon.map((m, i) => (i === 5 ? { ...m, availableMiB: 1500 } : m));
  assert.ok(collectConfirmatoryPhysicalCell({ plan, capture: baseCapture, monitoring: lowRamMon, hostProvenance: hp, packetSha256: PACKET_SHA }).failures.includes('RESOURCE_GATE'));
  const descMon = baseMon.map((m, i) => (i === baseMon.length - 1 ? { ...m, descendants: 1 } : m));
  assert.ok(collectConfirmatoryPhysicalCell({ plan, capture: baseCapture, monitoring: descMon, hostProvenance: hp, packetSha256: PACKET_SHA }).failures.includes('DESCENDANT_LEAK'));

  const lagIdx = plan.arrivals.findIndex((a, i) => i > 0 && a.scheduledMs - plan.arrivals[i - 1].scheduledMs > 60);
  assert.ok(lagIdx > 0, 'expected arrival gap > 60 ms in fit/C/1');
  const lagPlan = { ...plan, arrivals: plan.arrivals.map((a, i) => (i === lagIdx ? { ...a, scheduledMs: a.scheduledMs - 55 } : a)) };
  delete lagPlan.planHash;
  lagPlan.planHash = hash(lagPlan);
  const lagAdjustedRows = baseCapture.rows.map((r, i) => (i === lagIdx ? { ...r, scheduledMs: lagPlan.arrivals[lagIdx].scheduledMs } : r));
  assert.ok(collectConfirmatoryPhysicalCell({ plan: lagPlan, capture: { ...baseCapture, planHash: lagPlan.planHash, rows: lagAdjustedRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }).failures.includes('GENERATOR_LAG'));

  const written = [];
  let closedCount = 0;
  const goodWriter = { writeRow: r => written.push(r), close: () => { closedCount += 1; return { closed: true, count: written.length }; } };
  const closeOut = writeRowsToBoundedStdoutWriter(goodWriter, baseCapture.rows);
  assert.equal(written.length, baseCapture.rows.length);
  assert.equal(closedCount, 1);
  assert.equal(closeOut.closed, true);

  let errClosed = 0;
  const failWriter = { writeRow: () => { throw new Error('ROW_EXCEEDS_OPTION_C_COMPACT_CAP'); }, close: () => { errClosed += 1; return { closed: true }; } };
  assert.throws(() => writeRowsToBoundedStdoutWriter(failWriter, baseCapture.rows), /ROW_EXCEEDS_OPTION_C_COMPACT_CAP/);
  assert.equal(errClosed, 1);
});

test('S5A-06: Invoke-V6PhysicalUnit.ps1 (R1.2) passes PowerShell AST parse with 0 errors and enforces safety + binding + no-WMI invariants', () => {
  const escaped = PS1_PATH.replace(/'/g, "''");
  const parseCmd = `$tokens=$null; $errs=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${escaped}', [ref]$tokens, [ref]$errs); Write-Output ($errs.Count)`;
  const errCountRaw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', parseCmd], { encoding: 'utf8', timeout: 30000, windowsHide: true }).trim();
  assert.equal(errCountRaw, '0', `PowerShell AST parse errors: ${errCountRaw}`);

  const ps1Text = fs.readFileSync(PS1_PATH, 'utf8');
  const requiredInvariants = [
    '[IntPtr]::Size -ne 8', 'ReparsePoint',
    'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
    '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f',
    '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
    'ExpectedWorkerSha', '$UnitId', '$RunNonce', '$ExpectedPacketSha',
    'unitId = $UnitId', 'runNonce = $RunNonce', 'packetSha256 = $ExpectedPacketSha',
    'UNIT_ID_REQUIRED', '0x2308', '268435456', 'ActiveProcessLimit', '201326592',
    '1536', '300000', '30000', '500', '1000', 'Online',
    'Microsoft.VisualBasic.Devices.ComputerInfo', 'AvailablePhysicalMemory',
    '[int]$MonitorIntervalMs = 450', '$MaxAllowedMonitorGapMs = 1000.0',
    '--max-old-space-size=128', 'CreateSuspended', 'GetLimits', 'Resume',
    'WaitForExit', 'CloseVerified', 'Dispose', 'tempRemoved',
    'SystemRoot=', 'WINDIR=', 'TEMP=', 'TMP=', 'UTF8Encoding($false)',
  ];
  for (const needle of requiredInvariants) {
    assert.ok(ps1Text.includes(needle), `Invoke-V6PhysicalUnit.ps1 missing invariant: ${needle}`);
  }
  const codeOnly = ps1Text.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n');
  assert.ok(!/Get-CimInstance/i.test(codeOnly), 'Invoke-V6PhysicalUnit.ps1 must not call Get-CimInstance');
  assert.ok(!/Get-WmiObject/i.test(codeOnly), 'Invoke-V6PhysicalUnit.ps1 must not call Get-WmiObject');
});

test('S5A-07: stage5a-physical-runner R1.2 --verify-only passes read-only and reports INACTIVE status', t => {
  const apiRes = runStage5aVerifyOnly();
  assert.equal(apiRes.ok, true);
  assert.equal(apiRes.mode, 'VERIFY_ONLY');
  assert.equal(apiRes.runnerRevision, 'R1.2');
  assert.equal(apiRes.runnerActive, false);
  assert.equal(apiRes.liveExecutionAuthorized, false);
  assert.equal(apiRes.packetSha256, PACKET_SHA);
  assert.equal(apiRes.pinnedFilesVerified, 43);
  assert.equal(apiRes.qualificationPinsExact, true);
  assert.equal(apiRes.runsDirExists, false);
  assert.equal(apiRes.livePathExecutes, false);
  assert.deepEqual(apiRes.batchAllowlist, ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3']);

  const tmpInactive = makeTmpDir(t, 'sf-s5a-r12-inactive-p14-');
  copyP14ToTemp(tmpInactive, { restoreInactiveArchive: true });
  const inactRes = runStage5aVerifyOnly({ p14Dir: tmpInactive });
  assert.equal(inactRes.ok, true);
  assert.equal(inactRes.receiptAuthorized, false);
  assert.equal(inactRes.attemptsAuthorized, 0);
  assert.equal(inactRes.templatesInactive, true);
  assert.equal(inactRes.runsDirExists, false);

  const cliOut = JSON.parse(execFileSync(process.execPath, [RUNNER_CLI, '--verify-only'], { encoding: 'utf8', timeout: 30000, windowsHide: true }));
  assert.equal(cliOut.ok, true);
  assert.equal(cliOut.runnerRevision, 'R1.2');
  assert.equal(cliOut.runnerActive, false);
  assert.equal(cliOut.liveExecutionAuthorized, false);
  assert.equal(cliOut.livePathExecutes, false);

  let manifestAccessible = false;
  try { manifestAccessible = fs.existsSync(DEFAULT_STAGED_MANIFEST_PATH); } catch { manifestAccessible = false; }
  if (manifestAccessible) {
    const manOut = JSON.parse(execFileSync(process.execPath, [RUNNER_CLI, '--verify-only', '--manifest', DEFAULT_STAGED_MANIFEST_PATH], { encoding: 'utf8', timeout: 30000, windowsHide: true }));
    assert.equal(manOut.ok, true);
    assert.equal(manOut.manifestVerified, true);
    assert.equal(manOut.liveExecutionAuthorized, false);
  }
});

test('S5A-08: stage5a-physical-runner R1.2 CLI fails closed on fit-1 (inactive gate) and heldout-3 (unauthorized)', () => {
  const procFit1 = spawnSync(process.execPath, [RUNNER_CLI, '--batch', 'fit-1'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(procFit1.status, 1);
  const errFit1 = JSON.parse(String(procFit1.stderr ?? '').trim());
  assert.equal(errFit1.ok, false);
  assert.match(errFit1.error, /STAGE5A_R1_2_RUNNER_INACTIVE_EXECUTION_DISABLED/);

  const procHo3 = spawnSync(process.execPath, [RUNNER_CLI, '--batch', 'heldout-3'], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(procHo3.status, 1);
  const errHo3 = JSON.parse(String(procHo3.stderr ?? '').trim());
  assert.equal(errHo3.ok, false);
  assert.match(errHo3.error, /BATCH_NOT_AUTHORIZED:heldout-3/);

  assert.equal(fs.existsSync(path.join(DEFAULT_P14_DIR, 'runs')), false);
});

test('S5A-09: runStage5aPhysicalBatch rejects all FORBIDDEN_LIVE_KEYS, offline/unknown batches, and bad continuation before host/pin init', async t => {
  for (const key of FORBIDDEN_LIVE_KEYS) {
    await assert.rejects(() => runStage5aPhysicalBatch({ batchId: 'fit-1', [key]: true }), new RegExp(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`));
  }

  const tmpP14 = makeTmpDir(t, 'sf-s5a-p14-');
  copyP14ToTemp(tmpP14, { restoreInactiveArchive: true });
  const approvalPath = path.win32.join(tmpP14, 'approval.confirmatory.json');
  fs.writeFileSync(
    approvalPath,
    JSON.stringify(makeActiveReceipt({ authorizedBatches: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2'], overrides: { syntheticTestOnly: false } }), null, 2) + '\n',
    'utf8'
  );

  for (const badBatch of ['offline-1', 'offline-2', 'unknown-batch', '']) {
    await assert.rejects(() => runStage5aPhysicalBatch({ batchId: badBatch, p14Dir: tmpP14 }), /STAGE5A_PHYSICAL_BATCH_ID_INVALID/);
  }

  await assert.rejects(
    () => runStage5aPhysicalBatch({ batchId: 'fit-2', studyDir: '', p14Dir: tmpP14 }),
    /CONTINUATION_IS_TEMPLATE|CONTINUATION_NOT_APPROVED|PRIOR_EVIDENCE_PATH_REQUIRED/
  );

  const priorPath = path.win32.join(tmpP14, 'prior-fit-1.json');
  fs.writeFileSync(priorPath, JSON.stringify({
    batchId: 'fit-1', attemptSha256: '1'.repeat(64), transcriptSha256: '2'.repeat(64),
    finalizationSha256: '3'.repeat(64), observerAckSha256: '4'.repeat(64),
    continuationGrantSha256: '5'.repeat(64), observedPostAckMs: 50,
  }), 'utf8');

  for (const batch of ['fit-2', 'heldout-1', 'heldout-2', 'heldout-3']) {
    await assert.rejects(() => runStage5aPhysicalBatch({ batchId: batch, studyDir: '', p14Dir: tmpP14, priorEvidencePath: priorPath }), /PRIOR_BATCH_ID_MISMATCH|CONTINUATION_IS_TEMPLATE/);
  }

  const tamperedP14 = makeTmpDir(t, 'sf-s5a-badp14-');
  copyP14ToTemp(tamperedP14, { restoreInactiveArchive: true });
  fs.writeFileSync(path.win32.join(tamperedP14, 'packet.json'), '{"tampered":true}\n', 'utf8');
  await assert.rejects(() => runStage5aPhysicalBatch({ batchId: 'fit-1', studyDir: '', p14Dir: tamperedP14 }), /P14_INTEGRITY_FAILED/);

  const sampleProposal = buildInactiveContinuationProposal({
    fromBatch: 'fit-1',
    packetSha256: PACKET_SHA,
    batchResult: {
      attemptSha256: '1'.repeat(64), transcriptSha256: '2'.repeat(64),
      finalizationSha256: '3'.repeat(64), observerAckSha256: '4'.repeat(64),
      continuationGrantSha256: '5'.repeat(64), observedPostAckElapsedMs: 25,
    },
  });
  assert.equal(sampleProposal.format, 'RL_SV_CONFIRMATORY_CONTINUATION_R1');
  assert.equal(sampleProposal.templateOnly, true);
  assert.equal(sampleProposal.authorized, false);
  assert.equal(sampleProposal.ownerApproved, false);
  assert.equal(sampleProposal.fromBatch, 'fit-1');
  assert.equal(sampleProposal.toBatch, 'fit-2');
});

test('S5A-10: runStage5aPhysicalBatchForTestOnly enforces exact pre-init check order and refuses missing flag', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-order-'), 'study');
  const clock = makeFakeBatchClock();

  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ batchId: 'fit-1', studyDir, deps: makeBaseTestOnlyDeps(clock) }), /SYNTHETIC_TEST_ONLY_REQUIRED/);

  const fit1Trace = [];
  const fit1Dry = await runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock), trace: fit1Trace });
  assert.equal(fit1Dry.ok, true);
  assert.equal(fit1Dry.syntheticTestOnly, true);
  assert.equal(fit1Dry.liveQualified, false);
  assert.deepEqual(fit1Trace, ['p14_integrity', 'batch_allowlist', 'receipt_check', 'study_dir_check', 'host_preflight', 'artifact_check', 'wire_factories']);

  const badP14Trace = [];
  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock, { verifyP14: () => ({ ok: false, failures: ['TAMPERED'] }) }), trace: badP14Trace }), /P14_INTEGRITY_FAILED/);
  assert.deepEqual(badP14Trace, ['p14_integrity']);

  const badBatchTrace = [];
  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'offline-1', studyDir, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock), trace: badBatchTrace }), /STAGE5A_PHYSICAL_BATCH_ID_INVALID/);
  assert.deepEqual(badBatchTrace, ['p14_integrity', 'batch_allowlist']);

  const badContTrace = [];
  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'fit-2', studyDir, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock), trace: badContTrace }), /CONTINUATION_RECEIPT_MISSING/);
  assert.deepEqual(badContTrace, ['p14_integrity', 'batch_allowlist', 'receipt_check', 'continuation_check']);

  const nativeStudy = path.win32.join(DEFAULT_REPO_ROOT, 'calibration\\region-lab\\native\\s5a-study');
  const nativeTrace = [];
  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir: nativeStudy, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock), trace: nativeTrace }), /STUDY_DIR_FORBIDDEN_NATIVE_DIR/);
  assert.deepEqual(nativeTrace, ['p14_integrity', 'batch_allowlist', 'receipt_check', 'study_dir_check']);

  const p14Study = path.win32.join(DEFAULT_P14_DIR, 's5a-study');
  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir: p14Study, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock) }), /STUDY_DIR_FORBIDDEN_INSIDE_P14/);

  await assert.rejects(() => runStage5aPhysicalBatchForTestOnly({ allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir, dryRunOnly: true, deps: makeBaseTestOnlyDeps(clock, { pinBridge: { syntheticTestOnly: false, liveWin32Qualified: true } }) }), /TEST_PIN_BRIDGE_MUST_BE_SYNTHETIC/);
});

test('S5A-11: end-to-end synthetic fit-1 writes 4 collections, monitors, disposes stdout under pin, records observer ack, and writes inactive proposal', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-e2e-fit1-'), 'study');
  const clock = makeFakeBatchClock();
  const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });

  const fit1Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    deps: makeBaseTestOnlyDeps(clock, {
      store,
      observer: createSyntheticTestObserver(clock, { observerId: 's5a-test-observer' }),
      workerLauncher: (unit, ctx) => makeSyntheticPhysicalLauncher(ctx)(unit),
    }),
  });

  assert.equal(fit1Res.ok, true);
  assert.equal(fit1Res.syntheticTestOnly, true);
  assert.equal(fit1Res.liveQualified, false);
  assert.equal(fit1Res.batchResult.status, 'VERIFIED_COMPLETED');
  assert.equal(fit1Res.batchResult.eligibleForContinuation, true);
  assert.equal(fit1Res.batchResult.completedUnits.length, 4);
  assert.equal(fit1Res.helperFailureDiagnostic, null);
  assert.equal(listFilesRecursive(path.win32.join(studyDir, 'captures')).filter(f => f.endsWith('.collection.json')).length, 4);
  assert.equal(listFilesRecursive(path.win32.join(studyDir, 'monitors')).filter(f => f.endsWith('.monitor.ndjson')).length, 4);
  assert.equal(listFilesRecursive(path.win32.join(studyDir, 'tmp-stdout')).length, 0);
  const pinEvents = pinFixture.getPinEvents();
  assert.ok(pinEvents.some(e => e.op === 'acquireReadPin'));
  assert.ok(pinEvents.some(e => e.op === 'release'));
  const diskProposal = JSON.parse(fs.readFileSync(fit1Res.proposalPath, 'utf8'));
  assert.equal(diskProposal.templateOnly, true);
  assert.equal(diskProposal.authorized, false);
  assert.equal(diskProposal.ownerApproved, false);
  assert.equal(diskProposal.priorContinuationGrantSha256, fit1Res.batchResult.continuationGrantSha256);
});

test('S5A-12: continuation from fit-1 into fit-2 reconstructs both 4x locked pooled fits (C & V) from disk and admits remaining study storage', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-e2e-fit2-'), 'study');
  const clock = makeFakeBatchClock();

  const pinFixture1 = createSyntheticProtectedPinFixture({ studyDir });
  const store1 = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture1.fsOps, collectionPinProvider: pinFixture1.collectionPinProvider });
  const fit1Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
    deps: makeBaseTestOnlyDeps(clock, { store: store1, observer: createSyntheticTestObserver(clock, { observerId: 's5a-test-observer' }), workerLauncher: (unit, ctx) => makeSyntheticPhysicalLauncher(ctx)(unit) }),
  });
  assert.equal(fit1Res.ok, true);

  const pinFixture2 = createSyntheticProtectedPinFixture({ studyDir });
  const store2 = createConfirmatoryStore({ studyDir, allowCreate: false, fsOps: pinFixture2.fsOps, collectionPinProvider: pinFixture2.collectionPinProvider });
  const fit2Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true, batchId: 'fit-2', studyDir,
    priorBatchEvidence: {
      batchId: 'fit-1',
      attemptSha256: fit1Res.batchResult.attemptSha256,
      transcriptSha256: fit1Res.batchResult.transcriptSha256,
      finalizationSha256: fit1Res.batchResult.finalizationSha256,
      observerAckSha256: fit1Res.batchResult.observerAckSha256,
      continuationGrantSha256: fit1Res.batchResult.continuationGrantSha256,
      observedPostAckMs: fit1Res.batchResult.observedPostAckElapsedMs,
    },
    continuationReceipt: makeActiveContinuationFromProposal(fit1Res.proposal),
    deps: makeBaseTestOnlyDeps(clock, { store: store2, observer: createSyntheticTestObserver(clock, { observerId: 's5a-test-observer' }), workerLauncher: (unit, ctx) => makeSyntheticPhysicalLauncher(ctx)(unit) }),
  });
  assert.equal(fit2Res.ok, true);
  assert.equal(fit2Res.batchResult.status, 'VERIFIED_COMPLETED');
  assert.equal(fit2Res.batchResult.completedUnits.length, 4);

  const freshStore = createConfirmatoryStore({ studyDir, allowCreate: false });
  const persisted = freshStore.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: PACKET_SHA, isDryRunForTestOnly: true });
  assert.equal(persisted.reconstructedFitC.segmentIds.length, 4);
  assert.equal(persisted.reconstructedFitV.segmentIds.length, 4);
  const admission = verifyAndAdmitRemainingStudyStorage({ store: freshStore, design: REAL_DESIGN, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
  assert.equal(admission.admitted, true);
  assert.equal(admission.heldoutPlans.orderedPlans.length, 18);
});

// ---------------------------------------------------------------------------
// S5A-13..S5A-19: Stage 5A R1.1 helper-failure diagnostics & inactive gate
// ---------------------------------------------------------------------------

test('S5A-13: valid helper failure preserves exitCode, redacted stderr, and validated telemetry BEFORE scratch cleanup', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-s13-'), 'study');
  const clock = makeFakeBatchClock();
  const baseEpoch = 1767016000000;
  let capturedArgs = null;

  const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });

  const res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    deps: makeBaseTestOnlyDeps(clock, {
      store,
      nowEpochMs: () => baseEpoch,
      observer: createSyntheticTestObserver(clock, { observerId: 's5a-r11-obs' }),
      execHelper: psArgs => {
        capturedArgs = parsePsArgs(psArgs);
        const failResult = makeHelperResultFromArgs(psArgs, {
          failureReason: 'DURING_RUN_RAM_BELOW_MIN:516.3',
          minDuringAvailableMiB: 516.3,
          maxMonitorGapMs: 842.5,
          peakJobCommitBytes: 109981696,
        });
        fs.writeFileSync(capturedArgs.ResultPath, JSON.stringify(failResult, null, 2) + '\n', 'utf8');
        fs.writeFileSync(`${capturedArgs.ResultPath}.stderr.txt`, 'helper aborted due to low RAM\n', 'utf8');
        const ts = new Date(baseEpoch + 2000);
        fs.utimesSync(capturedArgs.ResultPath, ts, ts);
        throw makeHelperExecError('Command failed: powershell.exe exit 1', { status: 1, stderr: 'ps stderr line' });
      },
    }),
  });

  assert.equal(res.ok, false);
  assert.equal(res.runnerRevision, 'R1.2');
  assert.equal(res.batchResult.status, 'FAILED');
  assert.equal(res.batchResult.eligibleForContinuation, false);
  assert.equal(res.batchResult.attemptConsumed, true);
  assert.deepEqual(res.batchResult.completedUnits, []);
  assert.equal(fs.existsSync(path.win32.join(studyDir, 'study.lock.json')), false);

  const diag = res.helperFailureDiagnostic;
  assert.ok(diag);
  assert.equal(diag.exitCode, 1);
  assert.equal(diag.timedOut, false);
  assert.equal(diag.resultStatus, 'VALID');
  assert.deepEqual(diag.resultRejectionReasons, []);
  assert.deepEqual(diag.fieldValidationErrors, []);
  assert.equal(diag.failureReason, 'DURING_RUN_RAM_BELOW_MIN:516.3');
  assert.equal(diag.minDuringAvailableMiB, 516.3);
  assert.equal(diag.maxMonitorGapMs, 842.5);
  assert.equal(diag.peakJobCommitBytes, 109981696);
  assert.match(diag.stderr, /helper aborted due to low RAM/);
  assert.match(diag.stderr, /ps stderr line/);
  assert.equal(diag.capturedBeforeScratchCleanup, true);
  assert.equal(diag.scratchCleanedAfterFailure, true);

  // Scratch dir deleted after diagnostic capture; tmp-stdout empty
  const unitScratchDir = path.win32.dirname(capturedArgs.ResultPath);
  assert.equal(fs.existsSync(unitScratchDir), false);
  assert.equal(listFilesRecursive(path.win32.join(studyDir, 'tmp-stdout')).length, 0);

  // Persisted summary & transcript agree
  const summaryDisk = JSON.parse(fs.readFileSync(res.summaryPath, 'utf8'));
  assert.equal(summaryDisk.format, 'RL_SV_STAGE5A_BATCH_SUMMARY_R1_2');
  assert.equal(summaryDisk.eligibleForContinuation, false);
  assert.equal(summaryDisk.helperFailureDiagnostic.failureReason, 'DURING_RUN_RAM_BELOW_MIN:516.3');
  assert.equal(summaryDisk.helperFailureDiagnostic.minDuringAvailableMiB, 516.3);
  assert.equal(summaryDisk.helperFailureDiagnostic.maxMonitorGapMs, 842.5);
  assert.equal(summaryDisk.helperFailureDiagnostic.peakJobCommitBytes, 109981696);
  assert.equal(summaryDisk.helperFailureDiagnostic.exitCode, 1);

  assert.match(res.batchResult.error, /exit=1/);
  assert.match(res.batchResult.error, /DURING_RUN_RAM_BELOW_MIN:516\.3/);
  assert.match(res.batchResult.error, /minRamMiB=516\.3/);
  assert.match(res.batchResult.error, /maxGapMs=842\.5/);
  assert.match(res.batchResult.error, /peakCommitB=109981696/);

  const txPath = path.win32.join(studyDir, 'process-evidence', 'fit-1.process-transcript.json');
  const txText = fs.readFileSync(txPath, 'utf8');
  assert.match(txText, /DURING_RUN_RAM_BELOW_MIN:516\.3/);
  assert.match(txText, /exit=1/);
});

test('S5A-14: stderr is strictly bounded (<= 2048 B) and secrets, tokens, PEM blocks, and OS user paths are redacted everywhere', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-s14-'), 'study');
  const clock = makeFakeBatchClock();
  const baseEpoch = 1767016000000;
  let capturedToken = null;
  let capturedNonce = null;

  const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });

  // Unit test redactAndBoundText directly for multi-byte UTF-8 and PEM/Bearer/path redaction
  const direct = redactAndBoundText(
    'GROQ_API_KEY=gsk_unitsecret987654\nAuthorization: Bearer my.jwt.tok\nC:\\Users\\alice\\repo\\a.txt\n/home/bob/.env\n' +
    '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQ\n-----END PRIVATE KEY-----\n' +
    'é'.repeat(2000),
    { maxBytes: MAX_DIAGNOSTIC_STDERR_BYTES, redactTokens: ['deadbeefcafebabe'] }
  );
  assert.ok(Buffer.byteLength(direct.text, 'utf8') <= MAX_DIAGNOSTIC_STDERR_BYTES);
  assert.equal(direct.truncated, true);
  assert.ok(!direct.text.includes('gsk_unitsecret987654'));
  assert.ok(!direct.text.includes('my.jwt.tok'));
  assert.ok(!direct.text.includes('alice'));
  assert.ok(!direct.text.includes('bob'));
  assert.ok(!direct.text.includes('MIIEvgIBADANBgkqhkiG9w0BAQ'));
  assert.ok(direct.text.includes('[REDACTED]'));
  assert.ok(direct.text.includes('[REDACTED_USER]'));
  assert.ok(direct.text.includes('[REDACTED_PRIVATE_KEY]'));

  const res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    deps: makeBaseTestOnlyDeps(clock, {
      store,
      nowEpochMs: () => baseEpoch,
      observer: createSyntheticTestObserver(clock, { observerId: 's5a-r11-obs' }),
      execHelper: psArgs => {
        const args = parsePsArgs(psArgs);
        const payload = JSON.parse(fs.readFileSync(args.PayloadPath, 'utf8'));
        capturedToken = payload.physicalEvidenceToken;
        capturedNonce = args.RunNonce;
        const secretBlob = [
          'GROQ_API_KEY=gsk_supersecret123456',
          'Authorization: Bearer eyJsecret.jwt.token',
          'PASSWORD=hunter2',
          'PATH=C:\\Users\\mubas\\secret-dir\\file.txt',
          `TOKEN_LEAK=${capturedToken}`,
          `NONCE_LEAK=${capturedNonce}`,
          '-----BEGIN RSA PRIVATE KEY-----',
          'SUPERSECRETPEMBODY1234567890',
          '-----END RSA PRIVATE KEY-----',
          'X'.repeat(22000),
        ].join('\n');
        fs.writeFileSync(`${args.ResultPath}.stderr.txt`, secretBlob, 'utf8');
        const failResult = makeHelperResultFromArgs(psArgs, {
          failureReason: `FAILED_WITH_SECRET gsk_reasonsecret999 C:\\Users\\mubas\\x`,
        });
        fs.writeFileSync(args.ResultPath, JSON.stringify(failResult, null, 2) + '\n', 'utf8');
        const ts = new Date(baseEpoch + 1000);
        fs.utimesSync(args.ResultPath, ts, ts);
        throw makeHelperExecError(
          'Command failed: C:\\Users\\mubas\\bin GROQ_API_KEY=gsk_errsecret555',
          { status: 1, stderr: 'Bearer eyJexecerr.secret.val' }
        );
      },
    }),
  });

  const diag = res.helperFailureDiagnostic;
  assert.ok(Buffer.byteLength(diag.stderr, 'utf8') <= MAX_DIAGNOSTIC_STDERR_BYTES);
  assert.equal(diag.stderrTruncated, true);

  const summaryRaw = fs.readFileSync(res.summaryPath, 'utf8');
  const txRaw = fs.readFileSync(path.win32.join(studyDir, 'process-evidence', 'fit-1.process-transcript.json'), 'utf8');
  const surfaces = [diag.stderr, diag.originalError, diag.failureReason, res.batchResult.error, summaryRaw, txRaw];
  const forbiddenSecrets = [
    'gsk_supersecret123456',
    'gsk_reasonsecret999',
    'gsk_errsecret555',
    'eyJsecret.jwt.token',
    'eyJexecerr.secret.val',
    'hunter2',
    'SUPERSECRETPEMBODY1234567890',
    'mubas',
    capturedToken,
    capturedNonce,
  ];
  for (const s of forbiddenSecrets) {
    assert.ok(s && s.length > 0);
    for (const surface of surfaces) {
      assert.ok(!String(surface).includes(s), `secret leaked: ${s}`);
    }
  }
  assert.ok(diag.originalError.includes('[REDACTED_USER]'));
  assert.ok(diag.stderr.includes('[REDACTED]'));
});

test('S5A-15: missing and malformed v6-unit-result.json preserve original failure without masking', async t => {
  const baseEpoch = 1767016000000;

  // Subcase A1: missing result on exit 1
  {
    const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-miss1-'), 'study');
    const clock = makeFakeBatchClock();
    let scratchDir = null;
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          scratchDir = path.win32.dirname(parsePsArgs(psArgs).ResultPath);
          throw makeHelperExecError('ps exited abruptly', { status: 1, stderr: 'fatal crash' });
        },
      }),
    });
    assert.equal(res.batchResult.status, 'FAILED');
    assert.equal(res.batchResult.eligibleForContinuation, false);
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'MISSING');
    assert.equal(res.helperFailureDiagnostic.exitCode, 1);
    assert.equal(res.helperFailureDiagnostic.failureReason, null);
    assert.equal(res.helperFailureDiagnostic.minDuringAvailableMiB, null);
    assert.equal(res.helperFailureDiagnostic.maxMonitorGapMs, null);
    assert.equal(res.helperFailureDiagnostic.peakJobCommitBytes, null);
    assert.match(res.helperFailureDiagnostic.originalError, /ps exited abruptly/);
    assert.match(res.helperFailureDiagnostic.stderr, /fatal crash/);
    assert.equal(res.helperFailureDiagnostic.scratchCleanedAfterFailure, true);
    assert.equal(fs.existsSync(scratchDir), false);
  }

  // Subcase A2: missing result on ETIMEDOUT / SIGTERM
  {
    const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-miss-to-'), 'study');
    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: () => {
          throw makeHelperExecError('spawnSync powershell.exe ETIMEDOUT', { status: null, signal: 'SIGTERM', code: 'ETIMEDOUT', killed: true });
        },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'MISSING');
    assert.equal(res.helperFailureDiagnostic.exitCode, null);
    assert.equal(res.helperFailureDiagnostic.signal, 'SIGTERM');
    assert.equal(res.helperFailureDiagnostic.errorCode, 'ETIMEDOUT');
    assert.equal(res.helperFailureDiagnostic.timedOut, true);
    assert.match(res.batchResult.error, /ETIMEDOUT/);
  }

  // Subcase B: malformed JSON, non-object JSON, and oversized result file
  const malformedCases = [
    ['invalid_json', '{broken'],
    ['non_object_json', '[1,2,3]'],
    ['oversized_json', '{"pad":"' + 'a'.repeat(MAX_DIAGNOSTIC_RESULT_BYTES + 100) + '"}'],
  ];
  for (const [label, body] of malformedCases) {
    const studyDir = path.win32.join(makeTmpDir(t, `sf-s5a-r11-mal-${label}-`), 'study');
    const clock = makeFakeBatchClock();
    let scratchDir = null;
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          const args = parsePsArgs(psArgs);
          scratchDir = path.win32.dirname(args.ResultPath);
          fs.writeFileSync(args.ResultPath, body, 'utf8');
          throw makeHelperExecError(`orig_err_${label}`, { status: 2 });
        },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'MALFORMED', label);
    assert.equal(res.helperFailureDiagnostic.exitCode, 2, label);
    assert.equal(res.helperFailureDiagnostic.failureReason, null, label);
    assert.equal(res.helperFailureDiagnostic.minDuringAvailableMiB, null, label);
    assert.equal(res.helperFailureDiagnostic.maxMonitorGapMs, null, label);
    assert.equal(res.helperFailureDiagnostic.peakJobCommitBytes, null, label);
    assert.match(res.helperFailureDiagnostic.originalError, new RegExp(`orig_err_${label}`));
    assert.equal(fs.existsSync(scratchDir), false, label);
  }
});

test('S5A-16: stale v6-unit-result.json (pre-existing file, old mtime, wrong/missing runNonce) is rejected without masking original failure', async t => {
  const baseEpoch = 1767016000000;

  // Subcase A: pre-existing stale file unlinked before launch -> post-failure sees MISSING
  {
    const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-stale-pre-'), 'study');
    const preScratch = path.win32.join(studyDir, 'stage5a-scratch', 'fit_C_1');
    fs.mkdirSync(preScratch, { recursive: true });
    const preResultPath = path.win32.join(preScratch, 'v6-unit-result.json');
    fs.writeFileSync(preResultPath, JSON.stringify({
      ok: false, unitId: 'fit/C/1', runNonce: 'f'.repeat(64), packetSha256: PACKET_SHA,
      failureReason: 'PREEXISTING_STALE_REASON', minDuringAvailableMiB: 100,
    }), 'utf8');

    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          assert.equal(fs.existsSync(parsePsArgs(psArgs).ResultPath), false, 'stale file must be unlinked before launch');
          throw makeHelperExecError('helper crashed before writing', { status: 3 });
        },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'MISSING');
    assert.equal(res.helperFailureDiagnostic.exitCode, 3);
    assert.equal(res.helperFailureDiagnostic.failureReason, null);
  }

  // Subcase B: STALE_MTIME_BEFORE_LAUNCH
  {
    const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-stale-mtime-'), 'study');
    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          const args = parsePsArgs(psArgs);
          fs.writeFileSync(args.ResultPath, JSON.stringify(makeHelperResultFromArgs(psArgs)), 'utf8');
          const oldTs = new Date(baseEpoch - 60000);
          fs.utimesSync(args.ResultPath, oldTs, oldTs);
          throw makeHelperExecError('stale mtime failure', { status: 4 });
        },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'STALE');
    assert.ok(res.helperFailureDiagnostic.resultRejectionReasons.includes('STALE_MTIME_BEFORE_LAUNCH'));
    assert.equal(res.helperFailureDiagnostic.failureReason, null);
    assert.equal(res.helperFailureDiagnostic.minDuringAvailableMiB, null);
    assert.equal(res.helperFailureDiagnostic.exitCode, 4);
  }

  // Subcase C: STALE_RUN_NONCE_MISMATCH and STALE_RUN_NONCE_MISSING_OR_INVALID
  for (const [label, nonceOverride, expectedCode] of [
    ['wrong_nonce', '9'.repeat(64), 'STALE_RUN_NONCE_MISMATCH'],
    ['missing_nonce', undefined, 'STALE_RUN_NONCE_MISSING_OR_INVALID'],
  ]) {
    const studyDir = path.win32.join(makeTmpDir(t, `sf-s5a-r11-stale-${label}-`), 'study');
    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          const args = parsePsArgs(psArgs);
          const obj = makeHelperResultFromArgs(psArgs);
          if (nonceOverride === undefined) delete obj.runNonce;
          else obj.runNonce = nonceOverride;
          fs.writeFileSync(args.ResultPath, JSON.stringify(obj), 'utf8');
          const ts = new Date(baseEpoch + 1000);
          fs.utimesSync(args.ResultPath, ts, ts);
          throw makeHelperExecError(`orig_${label}`, { status: 5 });
        },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'STALE', label);
    assert.ok(res.helperFailureDiagnostic.resultRejectionReasons.includes(expectedCode), label);
    assert.equal(res.helperFailureDiagnostic.failureReason, null, label);
    assert.equal(res.helperFailureDiagnostic.exitCode, 5, label);
  }
});

test('S5A-17: mismatched results, exit 0 ok:false, invalid fields, and throwing err.message getter fail closed without masking', async t => {
  const baseEpoch = 1767016000000;

  const mismatchCases = [
    ['wrong_unitId', { unitId: 'fit/V/99' }, 'MISMATCH_UNIT_ID'],
    ['wrong_packetSha256', { packetSha256: '0'.repeat(64) }, 'MISMATCH_PACKET_SHA256'],
    ['wrong_v6DllSha256', { v6DllSha256: '0'.repeat(64) }, 'MISMATCH_V6_DLL_SHA256'],
    ['wrong_workerScriptSha256', { workerScriptSha256: '0'.repeat(64) }, 'MISMATCH_WORKER_SCRIPT_SHA256'],
    ['ok_true_on_exit_1', { ok: true }, 'MISMATCH_OK_NOT_FALSE_ON_FAILURE'],
  ];

  for (const [label, override, expectedReason] of mismatchCases) {
    const studyDir = path.win32.join(makeTmpDir(t, `sf-s5a-r11-mm-${label}-`), 'study');
    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          const args = parsePsArgs(psArgs);
          fs.writeFileSync(args.ResultPath, JSON.stringify(makeHelperResultFromArgs(psArgs, override)), 'utf8');
          const ts = new Date(baseEpoch + 1000);
          fs.utimesSync(args.ResultPath, ts, ts);
          throw makeHelperExecError(`mm_${label}`, { status: 1 });
        },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'MISMATCHED', label);
    assert.ok(res.helperFailureDiagnostic.resultRejectionReasons.includes(expectedReason), label);
    assert.equal(res.helperFailureDiagnostic.failureReason, null, label);
    assert.equal(res.helperFailureDiagnostic.minDuringAvailableMiB, null, label);
    assert.equal(res.helperFailureDiagnostic.maxMonitorGapMs, null, label);
    assert.equal(res.helperFailureDiagnostic.peakJobCommitBytes, null, label);
    assert.equal(res.helperFailureDiagnostic.exitCode, 1, label);
  }

  // Exit 0 with ok: false still fails closed and captures validated telemetry
  {
    const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-exit0-'), 'study');
    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: psArgs => {
          const args = parsePsArgs(psArgs);
          fs.writeFileSync(args.ResultPath, JSON.stringify(makeHelperResultFromArgs(psArgs, { ok: false, exitCode: 0, failureReason: 'LATE_CLOSE_FAIL' })), 'utf8');
          const ts = new Date(baseEpoch + 1000);
          fs.utimesSync(args.ResultPath, ts, ts);
          // Return normally (exit 0)
        },
      }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.batchResult.eligibleForContinuation, false);
    assert.equal(res.helperFailureDiagnostic.exitCode, 0);
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'VALID');
    assert.equal(res.helperFailureDiagnostic.failureReason, 'LATE_CLOSE_FAIL');
  }

  // Valid binding with invalid individual telemetry fields -> invalid fields nulled + errors recorded
  {
    const tmpDir = makeTmpDir(t, 'sf-s5a-r11-fields-');
    const rp = path.win32.join(tmpDir, 'v6-unit-result.json');
    const nonce = '2'.repeat(64);
    fs.writeFileSync(rp, JSON.stringify({
      ok: false, unitId: 'fit/C/1', runNonce: nonce, packetSha256: PACKET_SHA,
      v6DllSha256: QUALIFIED_V6_DLL_SHA256, nodeExeSha256: '3'.repeat(64),
      powerHelperSha256: '4'.repeat(64), workerScriptSha256: WORKER_FAKE_SHA,
      failureReason: 999, minDuringAvailableMiB: -1, maxMonitorGapMs: 'bad', peakJobCommitBytes: 12.5,
    }), 'utf8');
    const ts = new Date(baseEpoch + 1000);
    fs.utimesSync(rp, ts, ts);
    const val = validateHelperResultObject({
      resultPath: rp,
      launchWallStartMs: baseEpoch,
      expected: {
        unitId: 'fit/C/1', runNonce: nonce, packetSha256: PACKET_SHA,
        v6DllSha256: QUALIFIED_V6_DLL_SHA256, nodeExeSha256: '3'.repeat(64),
        powerHelperSha256: '4'.repeat(64), workerScriptSha256: WORKER_FAKE_SHA,
        expectFailureResult: true,
      },
    });
    assert.equal(val.resultStatus, 'VALID');
    assert.equal(val.validated.failureReason, null);
    assert.equal(val.validated.minDuringAvailableMiB, null);
    assert.equal(val.validated.maxMonitorGapMs, null);
    assert.equal(val.validated.peakJobCommitBytes, null);
    assert.deepEqual(val.fieldValidationErrors.sort(), [
      'INVALID_FAILURE_REASON',
      'INVALID_MAX_MONITOR_GAP_MS',
      'INVALID_MIN_DURING_AVAILABLE_MIB',
      'INVALID_PEAK_JOB_COMMIT_BYTES',
    ]);
  }

  // Throwing err.message getter settles safely with fallback
  {
    const nastyErr = Object.create(null);
    Object.defineProperty(nastyErr, 'message', { get() { throw new Error('GETTER_BOOM'); } });
    nastyErr.status = 7;
    assert.equal(safeErrorMessage(nastyErr, 'FALLBACK_MSG'), 'FALLBACK_MSG');
    const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-getter-'), 'study');
    const clock = makeFakeBatchClock();
    const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
    const res = await runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
      deps: makeBaseTestOnlyDeps(clock, {
        store, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: () => { throw nastyErr; },
      }),
    });
    assert.equal(res.helperFailureDiagnostic.exitCode, 7);
    assert.equal(res.helperFailureDiagnostic.originalError, 'HELPER_EXEC_FAILED');
    assert.equal(res.helperFailureDiagnostic.resultStatus, 'MISSING');
  }
});

test('S5A-18: multi-unit helper failure cleans all scratch, releases lock, blocks retry and continuation, and preserves prior captures', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r11-cont-'), 'study');
  const clock = makeFakeBatchClock();
  const baseEpoch = 1767016000000;

  // Complete fit-1 (4 captures)
  const pinFixture1 = createSyntheticProtectedPinFixture({ studyDir });
  const store1 = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture1.fsOps, collectionPinProvider: pinFixture1.collectionPinProvider });
  const fit1Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true, batchId: 'fit-1', studyDir,
    deps: makeBaseTestOnlyDeps(clock, {
      store: store1, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
      workerLauncher: (unit, ctx) => makeSyntheticPhysicalLauncher(ctx)(unit),
    }),
  });
  assert.equal(fit1Res.ok, true);
  const fit1HashesBefore = Object.fromEntries(
    listFilesRecursive(path.win32.join(studyDir, 'captures'))
      .filter(f => f.endsWith('.collection.json'))
      .map(f => [path.basename(f), crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')])
  );
  assert.equal(Object.keys(fit1HashesBefore).length, 4);

  // Run fit-2: unit 1 succeeds via execHelper, unit 2 fails via execHelper
  const pinFixture2 = createSyntheticProtectedPinFixture({ studyDir });
  const store2 = createConfirmatoryStore({ studyDir, allowCreate: false, fsOps: pinFixture2.fsOps, collectionPinProvider: pinFixture2.collectionPinProvider });
  let callCount = 0;
  const scratchDirs = [];
  const fit2Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true, batchId: 'fit-2', studyDir,
    priorBatchEvidence: {
      batchId: 'fit-1',
      attemptSha256: fit1Res.batchResult.attemptSha256,
      transcriptSha256: fit1Res.batchResult.transcriptSha256,
      finalizationSha256: fit1Res.batchResult.finalizationSha256,
      observerAckSha256: fit1Res.batchResult.observerAckSha256,
      continuationGrantSha256: fit1Res.batchResult.continuationGrantSha256,
      observedPostAckMs: fit1Res.batchResult.observedPostAckElapsedMs,
    },
    continuationReceipt: makeActiveContinuationFromProposal(fit1Res.proposal),
    deps: makeBaseTestOnlyDeps(clock, {
      store: store2,
      nowEpochMs: () => baseEpoch,
      observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
      execHelper: psArgs => {
        callCount += 1;
        const args = parsePsArgs(psArgs);
        scratchDirs.push(path.win32.dirname(args.ResultPath));
        const payload = JSON.parse(fs.readFileSync(args.PayloadPath, 'utf8'));
        if (callCount === 1) {
          writeHelperSuccessArtifacts(psArgs, payload, makeValidMonitoring(payload.plan));
          return;
        }
        fs.writeFileSync(args.ResultPath, JSON.stringify(makeHelperResultFromArgs(psArgs, {
          failureReason: 'DURING_RUN_RAM_BELOW_MIN:512.0',
          minDuringAvailableMiB: 512.0,
        })), 'utf8');
        const ts = new Date(baseEpoch + 1000);
        fs.utimesSync(args.ResultPath, ts, ts);
        throw makeHelperExecError('unit 2 helper failed', { status: 1 });
      },
    }),
  });

  assert.equal(callCount, 2);
  assert.equal(fit2Res.ok, false);
  assert.equal(fit2Res.batchResult.status, 'FAILED');
  assert.equal(fit2Res.batchResult.eligibleForContinuation, false);
  assert.equal(fit2Res.batchResult.observerAckSha256, null);
  assert.equal(fit2Res.batchResult.continuationGrantSha256, null);
  assert.equal(fit2Res.helperFailureDiagnostic.failureReason, 'DURING_RUN_RAM_BELOW_MIN:512.0');
  assert.equal(fit2Res.helperFailureDiagnostic.scratchCleanedAfterFailure, true);
  for (const sd of scratchDirs) assert.equal(fs.existsSync(sd), false);
  assert.equal(listFilesRecursive(path.win32.join(studyDir, 'tmp-stdout')).length, 0);
  assert.equal(fs.existsSync(path.win32.join(studyDir, 'study.lock.json')), false);
  assert.equal(fs.existsSync(path.win32.join(studyDir, 'attempts', 'attempt.fit-2.json')), true);

  // Prior 4 fit-1 captures untouched
  for (const [name, expectedSha] of Object.entries(fit1HashesBefore)) {
    const actualSha = crypto.createHash('sha256').update(fs.readFileSync(path.win32.join(studyDir, 'captures', name))).digest('hex');
    assert.equal(actualSha, expectedSha);
  }

  // Retrying fit-2 is rejected before any helper call
  let retryCalls = 0;
  const retryStore = createConfirmatoryStore({ studyDir, allowCreate: false, fsOps: pinFixture2.fsOps, collectionPinProvider: pinFixture2.collectionPinProvider });
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'fit-2', studyDir,
      priorBatchEvidence: {
        batchId: 'fit-1',
        attemptSha256: fit1Res.batchResult.attemptSha256,
        transcriptSha256: fit1Res.batchResult.transcriptSha256,
        finalizationSha256: fit1Res.batchResult.finalizationSha256,
        observerAckSha256: fit1Res.batchResult.observerAckSha256,
        continuationGrantSha256: fit1Res.batchResult.continuationGrantSha256,
        observedPostAckMs: fit1Res.batchResult.observedPostAckElapsedMs,
      },
      continuationReceipt: makeActiveContinuationFromProposal(fit1Res.proposal),
      deps: makeBaseTestOnlyDeps(clock, {
        store: retryStore, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: () => { retryCalls += 1; },
      }),
    }),
    /UNIT_ATTEMPT_ALREADY_CONSUMED:fit-2/
  );
  assert.equal(retryCalls, 0);

  // Continuing to heldout-1 even with a manually activated failed fit-2 proposal is rejected before helper launch
  let ho1Calls = 0;
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true, batchId: 'heldout-1', studyDir,
      priorBatchEvidence: {
        batchId: 'fit-2',
        attemptSha256: fit2Res.batchResult.attemptSha256,
        transcriptSha256: fit2Res.batchResult.transcriptSha256,
        finalizationSha256: fit2Res.batchResult.finalizationSha256,
        observerAckSha256: fit2Res.batchResult.observerAckSha256,
        continuationGrantSha256: fit2Res.batchResult.continuationGrantSha256,
        observedPostAckMs: fit2Res.batchResult.observedPostAckElapsedMs,
      },
      continuationReceipt: makeActiveContinuationFromProposal(fit2Res.proposal),
      deps: makeBaseTestOnlyDeps(clock, {
        store: retryStore, nowEpochMs: () => baseEpoch, observer: createSyntheticTestObserver(clock, { observerId: 'obs' }),
        execHelper: () => { ho1Calls += 1; },
      }),
    })
  );
  assert.equal(ho1Calls, 0);
});

test('S5A-19: R1.2 inactive gate blocks live execution on active P14 copy and rejects execHelper/nowEpochMs live injection', async t => {
  assert.equal(STAGE5A_R1_2_STATUS.active, false);
  assert.equal(STAGE5A_R1_2_STATUS.liveExecutionAuthorized, false);
  assert.ok(FORBIDDEN_LIVE_KEYS.includes('execHelper'));
  assert.ok(FORBIDDEN_LIVE_KEYS.includes('nowEpochMs'));

  await assert.rejects(() => runStage5aPhysicalBatch({ batchId: 'fit-1', execHelper: () => {} }), /LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:execHelper/);
  await assert.rejects(() => runStage5aPhysicalBatch({ batchId: 'fit-1', nowEpochMs: () => 0 }), /LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:nowEpochMs/);

  const tmpP14 = makeTmpDir(t, 'sf-s5a-r12-active-p14-');
  copyP14ToTemp(tmpP14, { restoreInactiveArchive: true });
  fs.writeFileSync(
    path.win32.join(tmpP14, 'approval.confirmatory.json'),
    JSON.stringify(makeActiveReceipt({ authorizedBatches: ['fit-1'], overrides: { syntheticTestOnly: false } }), null, 2) + '\n',
    'utf8'
  );
  await assert.rejects(
    () => runStage5aPhysicalBatch({ batchId: 'fit-1', studyDir: '', p14Dir: tmpP14 }),
    /STAGE5A_R1_2_RUNNER_INACTIVE_EXECUTION_DISABLED/
  );
});

test('S5A-20: R1.2 monitor interval (450 ms) fits Option C 700-sample cap at 300 s and is forwarded verbatim to PS1', async t => {
  assert.equal(STAGE5A_MONITOR_INTERVAL_MS, 450);
  assert.ok(STAGE5A_MONITOR_INTERVAL_MS <= RULES.monitorIntervalMs);
  assert.ok(STAGE5A_MONITOR_INTERVAL_MS < RULES.monitorMaxGapMs);
  const maxSamplesAt300s = 4 + Math.floor(CONFIRMATORY_LIMITS.maxSingleWorkMs / STAGE5A_MONITOR_INTERVAL_MS);
  assert.ok(maxSamplesAt300s <= OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture, `maxSamplesAt300s=${maxSamplesAt300s}`);

  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-r12-interval-'), 'study');
  const clock = makeFakeBatchClock();
  const baseEpoch = 1767016000000;
  let observedInterval = null;
  const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pinFixture.fsOps, collectionPinProvider: pinFixture.collectionPinProvider });
  await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    deps: makeBaseTestOnlyDeps(clock, {
      store,
      nowEpochMs: () => baseEpoch,
      observer: createSyntheticTestObserver(clock, { observerId: 's5a-r12-obs' }),
      execHelper: psArgs => {
        const parsed = parsePsArgs(psArgs);
        observedInterval = Number(parsed.MonitorIntervalMs);
        throw makeHelperExecError('capture interval checked', { status: 1 });
      },
    }),
  });
  assert.equal(observedInterval, 450);
  assert.ok(4 + Math.floor(300000 / observedInterval) <= OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture);
});
