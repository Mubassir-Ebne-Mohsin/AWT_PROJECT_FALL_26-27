// Stage 5A comprehensive offline test suite (S5A-01..S5A-12).
// Runs strictly in disposable os.tmpdir() directories using fake monotonic clocks,
// synthetic receipts, and synthetic pin fixtures.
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
  EXPECTED_V6_JOB_LIMITS,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  buildConfirmatoryPhysicalPlan,
  generateConfirmatoryCapturePlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import {
  buildLockedPooledFit,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';
import {
  createSyntheticTestObserver,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  serializeCompactCanonical,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import {
  VERSION as R2_VERSION,
} from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  STAGE5_EXPECTED_P14,
  STAGE5_POWER_HELPER,
  verifyP14PacketIntegrity,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import {
  NATIVE_ARTIFACT_SPECS,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs';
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
  STAGE5A_PHYSICAL_BATCH_IDS,
  buildInactiveContinuationProposal,
  runStage5aPhysicalBatch,
  runStage5aPhysicalBatchForTestOnly,
  runStage5aVerifyOnly,
} from './stage5a-physical-runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNNER_CLI = path.join(HERE, 'stage5a-physical-runner.mjs');
const PS1_PATH = path.join(HERE, 'Invoke-V6PhysicalUnit.ps1');
const EXPECTED_FLAGS_HEX = '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16);
const TOKEN_A = 'a'.repeat(64);
const PACKET_SHA = STAGE5_EXPECTED_P14.packetSha256;

const { design: REAL_DESIGN } = loadAndVerifyConfirmatoryDesign(DEFAULT_REPO_ROOT);
const REAL_PHYS_PLAN = buildConfirmatoryPhysicalPlan(REAL_DESIGN);

function makeTmpDir(t, prefix = 'sf-s5a-test-') {
  const dir = path.win32.resolve(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function copyP14ToTemp(destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const name of fs.readdirSync(DEFAULT_P14_DIR)) {
    if (name === 'runs') continue;
    const src = path.win32.join(DEFAULT_P14_DIR, name);
    const dst = path.win32.join(destDir, name);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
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
  // Exact synchronous two-stage replay matching stage5a-physical-worker.mjs for
  // synchronous runConfirmatoryPhysicalBatch workerLauncher calls in S5A-11/S5A-12.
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
  return {
    syntheticTestOnly: true,
    liveWin32Qualified: false,
  };
}

function makeBaseTestOnlyDeps(clock, overrides = {}) {
  return {
    verifyP14: () => ({ ok: true, failures: [], packetSha256: PACKET_SHA, receipt: makeActiveReceipt({ authorizedBatches: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3'] }) }),
    hostPreflight: () => ({ ok: true, failures: [], freeMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
    verifyArtifacts: () => makeFakeValidArtifacts(),
    verifyStage5aFiles: () => ({ ok: true, failures: [], hashes: { 'stage5a-physical-worker.mjs': '1'.repeat(64) } }),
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
// S5A-01: Worker confirmatory plan validation & input BOM parsing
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

  // UTF-8 BOM tolerance
  assert.deepEqual(parseWorkerInputText('\uFEFF{"ok":1}'), { ok: 1 });
  assert.throws(() => parseWorkerInputText(''), /WORKER_INPUT_EMPTY/);

  // Reject legacy R2 plan
  const legacyPlan = { ...fitC1Plan, version: R2_VERSION };
  delete legacyPlan.planHash;
  legacyPlan.planHash = hash(legacyPlan);
  assert.throws(() => validateConfirmatoryCapturePlan(legacyPlan));

  // Reject tampered planHash
  assert.throws(() => validateConfirmatoryCapturePlan({ ...fitC1Plan, planHash: '0'.repeat(64) }), /PLAN_HASH/);

  // Reject mismatched cellId prefix / phase
  const badIdBody = { ...fitC1Plan, cellId: 'fit/V/1' };
  delete badIdBody.planHash;
  assert.throws(
    () => validateConfirmatoryCapturePlan({ ...badIdBody, planHash: hash(badIdBody) }),
    /PLAN_ID/
  );

  // Reject bad fit rateRps !== 5
  const badRateBody = { ...fitC1Plan, rateRps: 6 };
  delete badRateBody.planHash;
  assert.throws(
    () => validateConfirmatoryCapturePlan({ ...badRateBody, planHash: hash(badRateBody) }),
    /PLAN_PHASE/
  );

  // Reject constant-family targetMs !== 20
  const badConstArrivals = fitC1Plan.arrivals.map((a, i) => (i === 0 ? { ...a, targetMs: 21 } : a));
  const badConstBody = { ...fitC1Plan, arrivals: badConstArrivals };
  delete badConstBody.planHash;
  assert.throws(
    () => validateConfirmatoryCapturePlan({ ...badConstBody, planHash: hash(badConstBody) }),
    /CONSTANT_TARGET/
  );

  // Reject bad physicalEvidenceToken, missing handshake, bad spinWindowMs
  // Fail immediately via onLine if validation is bypassed instead of entering the real-time timer loop.
  const validHs = { parentOriginNs: '1000', handshakeStartParentNs: '1000' };
  const failFastOpts = { onLine: () => { throw new Error('UNEXPECTED_EXECUTION_PASSED_VALIDATION'); } };
  await assert.rejects(
    () => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: 'bad' }, failFastOpts),
    /PHYSICAL_TOKEN_INVALID/
  );
  await assert.rejects(
    () => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, physicalEvidenceToken: TOKEN_A }, failFastOpts),
    /WORKER_HANDSHAKE_REQUIRED/
  );
  await assert.rejects(
    () => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: TOKEN_A }, { ...failFastOpts, spinWindowMs: -1 }),
    /SPIN_WINDOW_INVALID/
  );
  await assert.rejects(
    () => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: TOKEN_A }, { ...failFastOpts, spinWindowMs: 51 }),
    /SPIN_WINDOW_INVALID/
  );
  await assert.rejects(
    () => runConfirmatoryPhysicalWorkerInProcess({ plan: fitC1Plan, handshake: validHs, physicalEvidenceToken: TOKEN_A }, { ...failFastOpts, spinWindowMs: Number.NaN }),
    /SPIN_WINDOW_INVALID/
  );
});

// ---------------------------------------------------------------------------
// S5A-02: Worker in-process execution with fake monotonic clock
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// S5A-03: Collector accepted by BOTH writePhysicalCollection & buildLockedPooledFit
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// S5A-04: Collector rejects bad host provenance
// ---------------------------------------------------------------------------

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
    assert.throws(
      () => validatePhysicalHostProvenance(makeValidHostProvenance(TOKEN_A, override), TOKEN_A),
      re,
      `expected provenance failure for ${label}`
    );
  }

  // Reject synthetic capture masquerading as physical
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

// ---------------------------------------------------------------------------
// S5A-05: Collector causality/closure/monitor/lag + bounded stdout writer
// ---------------------------------------------------------------------------

test('S5A-05: collector rejects causality/closure/monitor/lag faults and writeRowsToBoundedStdoutWriter enforces compact bound & closes', () => {
  const fitC1Unit = REAL_PHYS_PLAN.fitUnits.find(u => u.unitId === 'fit/C/1');
  const plan = generateConfirmatoryCapturePlan(fitC1Unit, null).plan;
  const baseCapture = makeValidFastCaptureSync(plan, TOKEN_A);
  const baseMon = makeValidMonitoring(plan);
  const hp = makeValidHostProvenance(TOKEN_A);

  // Early dispatch
  const earlyRows = baseCapture.rows.map((r, i) => (i === 0 ? { ...r, dispatchMs: Math.max(0, r.scheduledMs - 1) } : r));
  assert.throws(
    () => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: earlyRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }),
    /EARLY_DISPATCH/
  );

  // Service early release
  const earlySvcRows = baseCapture.rows.map((r, i) => (i === 0 ? { ...r, serviceEndMs: r.serviceStartMs + r.targetMs - 1 } : r));
  assert.throws(
    () => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: earlySvcRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }),
    /SERVICE_EARLY_RELEASE/
  );

  // Stub early release
  const earlyStubRows = baseCapture.rows.map((r, i) => (i === 0 ? { ...r, stubEndMs: r.stubStartMs + r.stubTargetMs - 1 } : r));
  assert.throws(
    () => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: earlyStubRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }),
    /STUB_EARLY_RELEASE/
  );

  // Slot overlap / FIFO violation (pick consecutive pair where row[i] arrived before row[i-1] released)
  let overlapIdx = baseCapture.rows.findIndex((r, i) => i > 0 && r.dispatchMs !== null && baseCapture.rows[i - 1].appReleaseMs !== null && r.dispatchMs < baseCapture.rows[i - 1].appReleaseMs);
  if (overlapIdx === -1) {
    // Fallback: synthesize overlap on row 1 by shifting row 0's appReleaseMs past row 1's serviceStartMs
    overlapIdx = 1;
  }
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
  assert.throws(
    () => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: overlapRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }),
    /SLOT_OVERLAP_OR_FIFO/
  );

  // Capture timestamp past cutoff
  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  const lateRows = baseCapture.rows.map((r, i) =>
    i === baseCapture.rows.length - 1 ? { ...r, outcome: 'DEADLINE', terminalMs: cutoff + 1 } : r
  );
  assert.throws(
    () => collectConfirmatoryPhysicalCell({ plan, capture: { ...baseCapture, rows: lateRows }, monitoring: baseMon, hostProvenance: hp, packetSha256: PACKET_SHA }),
    /CAPTURE_AFTER_STOP/
  );

  // Non-monotonic monitor clock
  const badMonClock = [baseMon[0], { ...baseMon[2] }, { ...baseMon[1] }, ...baseMon.slice(3)];
  assert.throws(
    () => collectConfirmatoryPhysicalCell({ plan, capture: baseCapture, monitoring: badMonClock, hostProvenance: hp, packetSha256: PACKET_SHA }),
    /MONITOR_CLOCK/
  );

  // Closure failure
  const closureRes = collectConfirmatoryPhysicalCell({
    plan,
    capture: { ...baseCapture, remainingBusy: true },
    monitoring: baseMon,
    hostProvenance: hp,
    packetSha256: PACKET_SHA,
  });
  assert.equal(closureRes.engineeringValid, false);
  assert.ok(closureRes.failures.includes('ROOT_OR_SERVICE_CLOSURE'));

  // Monitor gap > 1000 ms
  const gapMon = [baseMon[0], ...baseMon.filter(m => m.atMs >= 1500)];
  const gapRes = collectConfirmatoryPhysicalCell({
    plan,
    capture: baseCapture,
    monitoring: gapMon,
    hostProvenance: hp,
    packetSha256: PACKET_SHA,
  });
  assert.equal(gapRes.engineeringValid, false);
  assert.ok(gapRes.failures.includes('MONITOR_COVERAGE'));

  // Monitor low RAM during
  const lowRamMon = baseMon.map((m, i) => (i === 5 ? { ...m, availableMiB: 1500 } : m));
  const ramRes = collectConfirmatoryPhysicalCell({
    plan,
    capture: baseCapture,
    monitoring: lowRamMon,
    hostProvenance: hp,
    packetSha256: PACKET_SHA,
  });
  assert.equal(ramRes.engineeringValid, false);
  assert.ok(ramRes.failures.includes('RESOURCE_GATE'));

  // Descendant leak at monitor end
  const descMon = baseMon.map((m, i) => (i === baseMon.length - 1 ? { ...m, descendants: 1 } : m));
  const descRes = collectConfirmatoryPhysicalCell({
    plan,
    capture: baseCapture,
    monitoring: descMon,
    hostProvenance: hp,
    packetSha256: PACKET_SHA,
  });
  assert.equal(descRes.engineeringValid, false);
  assert.ok(descRes.failures.includes('DESCENDANT_LEAK'));

  // Generator lag (> RULES.generatorMaxMs = 50 ms on an arrival with room >= 55 ms after its predecessor)
  const lagIdx = plan.arrivals.findIndex((a, i) => i > 0 && a.scheduledMs - plan.arrivals[i - 1].scheduledMs > 60);
  assert.ok(lagIdx > 0, 'expected arrival gap > 60 ms in fit/C/1');
  const lagPlan = {
    ...plan,
    arrivals: plan.arrivals.map((a, i) => (i === lagIdx ? { ...a, scheduledMs: a.scheduledMs - 55 } : a)),
  };
  delete lagPlan.planHash;
  lagPlan.planHash = hash(lagPlan);
  const lagAdjustedRows = baseCapture.rows.map((r, i) => (i === lagIdx ? { ...r, scheduledMs: lagPlan.arrivals[lagIdx].scheduledMs } : r));
  const lagRes = collectConfirmatoryPhysicalCell({
    plan: lagPlan,
    capture: { ...baseCapture, planHash: lagPlan.planHash, rows: lagAdjustedRows },
    monitoring: baseMon,
    hostProvenance: hp,
    packetSha256: PACKET_SHA,
  });
  assert.equal(lagRes.engineeringValid, false);
  assert.ok(lagRes.failures.includes('GENERATOR_LAG'));

  // writeRowsToBoundedStdoutWriter streams rows and closes writer on success and error
  const written = [];
  let closedCount = 0;
  const goodWriter = {
    writeRow: r => written.push(r),
    close: () => { closedCount += 1; return { closed: true, count: written.length }; },
  };
  const closeOut = writeRowsToBoundedStdoutWriter(goodWriter, baseCapture.rows);
  assert.equal(written.length, baseCapture.rows.length);
  assert.equal(closedCount, 1);
  assert.equal(closeOut.closed, true);

  let errClosed = 0;
  const failWriter = {
    writeRow: () => { throw new Error('ROW_EXCEEDS_OPTION_C_COMPACT_CAP'); },
    close: () => { errClosed += 1; return { closed: true }; },
  };
  assert.throws(() => writeRowsToBoundedStdoutWriter(failWriter, baseCapture.rows), /ROW_EXCEEDS_OPTION_C_COMPACT_CAP/);
  assert.equal(errClosed, 1);
});

// ---------------------------------------------------------------------------
// S5A-06: Invoke-V6PhysicalUnit.ps1 AST parse & mandatory safety invariants
// ---------------------------------------------------------------------------

test('S5A-06: Invoke-V6PhysicalUnit.ps1 passes PowerShell AST parse with 0 errors and enforces safety invariants', () => {
  const escaped = PS1_PATH.replace(/'/g, "''");
  const parseCmd = `$tokens=$null; $errs=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${escaped}', [ref]$tokens, [ref]$errs); Write-Output ($errs.Count)`;
  const errCountRaw = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', parseCmd],
    { encoding: 'utf8', timeout: 30000, windowsHide: true }
  ).trim();
  assert.equal(errCountRaw, '0', `PowerShell AST parse errors: ${errCountRaw}`);

  const ps1Text = fs.readFileSync(PS1_PATH, 'utf8');
  const requiredInvariants = [
    '[IntPtr]::Size -ne 8',
    'ReparsePoint',
    'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
    '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f',
    '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
    'ExpectedWorkerSha',
    '0x2308',
    '268435456',
    'ActiveProcessLimit',
    '201326592',
    '1536',
    '300000',
    '30000',
    '500',
    '1000',
    'Online',
    '--max-old-space-size=128',
    'CreateSuspended',
    'GetLimits',
    'Resume',
    'WaitForExit',
    'CloseVerified',
    'Dispose',
    'tempRemoved',
    'SystemRoot=',
    'WINDIR=',
    'TEMP=',
    'TMP=',
    'UTF8Encoding($false)',
  ];
  for (const needle of requiredInvariants) {
    assert.ok(ps1Text.includes(needle), `Invoke-V6PhysicalUnit.ps1 missing invariant: ${needle}`);
  }
});

// ---------------------------------------------------------------------------
// S5A-07: runner --verify-only passes without executing live path
// ---------------------------------------------------------------------------

test('S5A-07: stage5a-physical-runner --verify-only passes with P14 inactive and runs/ absent', () => {
  const apiRes = runStage5aVerifyOnly();
  assert.equal(apiRes.ok, true);
  assert.equal(apiRes.mode, 'VERIFY_ONLY');
  assert.equal(apiRes.packetSha256, PACKET_SHA);
  assert.equal(apiRes.pinnedFilesVerified, 43);
  assert.equal(apiRes.qualificationPinsExact, true);
  assert.equal(apiRes.receiptAuthorized, false);
  assert.equal(apiRes.attemptsAuthorized, 0);
  assert.equal(apiRes.runsDirExists, false);
  assert.equal(apiRes.livePathExecutes, false);
  assert.deepEqual(apiRes.batchAllowlist, ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3']);

  const cliRaw = execFileSync(process.execPath, [RUNNER_CLI, '--verify-only'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  const cliOut = JSON.parse(cliRaw);
  assert.equal(cliOut.ok, true);
  assert.equal(cliOut.receiptAuthorized, false);
  assert.equal(cliOut.attemptsAuthorized, 0);
  assert.equal(cliOut.runsDirExists, false);
  assert.equal(cliOut.livePathExecutes, false);

  // If the default staged manifest is accessible in this environment, verify --manifest passes too.
  let manifestAccessible = false;
  try {
    manifestAccessible = fs.existsSync(DEFAULT_STAGED_MANIFEST_PATH);
  } catch {
    manifestAccessible = false;
  }
  if (manifestAccessible) {
    const manRaw = execFileSync(process.execPath, [RUNNER_CLI, '--verify-only', '--manifest', DEFAULT_STAGED_MANIFEST_PATH], {
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    const manOut = JSON.parse(manRaw);
    assert.equal(manOut.ok, true);
    assert.equal(manOut.manifestVerified, true);
    assert.equal(manOut.receiptAuthorized, false);
    assert.equal(manOut.runsDirExists, false);
  }
});

// ---------------------------------------------------------------------------
// S5A-08: runner --batch fit-1 fails closed against inactive P14
// ---------------------------------------------------------------------------

test('S5A-08: stage5a-physical-runner --batch fit-1 fails closed against inactive P14', () => {
  const proc = spawnSync(process.execPath, [RUNNER_CLI, '--batch', 'fit-1'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  assert.equal(proc.status, 1);
  const stderrObj = JSON.parse(String(proc.stderr ?? '').trim());
  assert.equal(stderrObj.ok, false);
  assert.match(stderrObj.error, /RECEIPT_NOT_AUTHORIZED/);
  assert.equal(fs.existsSync(path.join(DEFAULT_P14_DIR, 'runs')), false);
});

// ---------------------------------------------------------------------------
// S5A-09: runStage5aPhysicalBatch rejects forbidden keys, invalid batches, bad continuation
// ---------------------------------------------------------------------------

test('S5A-09: runStage5aPhysicalBatch rejects all FORBIDDEN_LIVE_KEYS, offline/unknown batches, and missing continuation before host/pin init', async t => {
  for (const key of FORBIDDEN_LIVE_KEYS) {
    await assert.rejects(
      () => runStage5aPhysicalBatch({ batchId: 'fit-1', [key]: true }),
      new RegExp(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`)
    );
  }

  // Temp P14 copy with active (non-synthetic) approval to reach batch allowlist and continuation checks
  const tmpP14 = makeTmpDir(t, 'sf-s5a-p14-');
  copyP14ToTemp(tmpP14);
  const approvalPath = path.win32.join(tmpP14, 'approval.confirmatory.json');
  const activeApproval = makeActiveReceipt({
    authorizedBatches: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2'],
    overrides: { syntheticTestOnly: false },
  });
  fs.writeFileSync(approvalPath, JSON.stringify(activeApproval, null, 2) + '\n', 'utf8');

  for (const badBatch of ['offline-1', 'offline-2', 'unknown-batch', '']) {
    await assert.rejects(
      () => runStage5aPhysicalBatch({ batchId: badBatch, p14Dir: tmpP14 }),
      /STAGE5A_PHYSICAL_BATCH_ID_INVALID/
    );
  }

  // Missing/forged continuation on non-fit-1 rejects BEFORE studyDir / host / pin init.
  // Passing studyDir: '' guarantees that even if continuation were bypassed, Step 5 fails
  // immediately with STUDY_DIR_REQUIRED without touching hostPreflight or native helpers.
  await assert.rejects(
    () => runStage5aPhysicalBatch({ batchId: 'fit-2', studyDir: '', p14Dir: tmpP14 }),
    /CONTINUATION_IS_TEMPLATE|CONTINUATION_NOT_APPROVED|PRIOR_EVIDENCE_PATH_REQUIRED/
  );

  const priorPath = path.win32.join(tmpP14, 'prior-fit-1.json');
  fs.writeFileSync(priorPath, JSON.stringify({
    batchId: 'fit-1',
    attemptSha256: '1'.repeat(64),
    transcriptSha256: '2'.repeat(64),
    finalizationSha256: '3'.repeat(64),
    observerAckSha256: '4'.repeat(64),
    continuationGrantSha256: '5'.repeat(64),
    observedPostAckMs: 50,
  }), 'utf8');

  for (const batch of ['fit-2', 'heldout-1', 'heldout-2', 'heldout-3']) {
    await assert.rejects(
      () => runStage5aPhysicalBatch({ batchId: batch, studyDir: '', p14Dir: tmpP14, priorEvidencePath: priorPath }),
      /PRIOR_BATCH_ID_MISMATCH|CONTINUATION_IS_TEMPLATE/
    );
  }

  // Tampered P14 packet rejects with P14_INTEGRITY_FAILED before batch allowlist / receipt / host init
  const tamperedP14 = makeTmpDir(t, 'sf-s5a-badp14-');
  copyP14ToTemp(tamperedP14);
  fs.writeFileSync(path.win32.join(tamperedP14, 'packet.json'), '{"tampered":true}\n', 'utf8');
  await assert.rejects(
    () => runStage5aPhysicalBatch({ batchId: 'fit-1', studyDir: '', p14Dir: tamperedP14 }),
    /P14_INTEGRITY_FAILED/
  );

  // Inactive continuation proposal builder always emits inactive templateOnly proposal
  const sampleProposal = buildInactiveContinuationProposal({
    fromBatch: 'fit-1',
    packetSha256: PACKET_SHA,
    batchResult: {
      attemptSha256: '1'.repeat(64),
      transcriptSha256: '2'.repeat(64),
      finalizationSha256: '3'.repeat(64),
      observerAckSha256: '4'.repeat(64),
      continuationGrantSha256: '5'.repeat(64),
      observedPostAckElapsedMs: 25,
    },
  });
  assert.equal(sampleProposal.format, 'RL_SV_CONFIRMATORY_CONTINUATION_R1');
  assert.equal(sampleProposal.templateOnly, true);
  assert.equal(sampleProposal.authorized, false);
  assert.equal(sampleProposal.ownerApproved, false);
  assert.equal(sampleProposal.fromBatch, 'fit-1');
  assert.equal(sampleProposal.toBatch, 'fit-2');
});

// ---------------------------------------------------------------------------
// S5A-10: runStage5aPhysicalBatchForTestOnly exact pre-init order & gate
// ---------------------------------------------------------------------------

test('S5A-10: runStage5aPhysicalBatchForTestOnly enforces exact pre-init check order and refuses missing flag', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-order-'), 'study');
  const clock = makeFakeBatchClock();

  // Must refuse when allowSyntheticForTestOnly !== true
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({ batchId: 'fit-1', studyDir, deps: makeBaseTestOnlyDeps(clock) }),
    /SYNTHETIC_TEST_ONLY_REQUIRED/
  );

  // fit-1 exact pre-init order
  const fit1Trace = [];
  const fit1Dry = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    dryRunOnly: true,
    deps: makeBaseTestOnlyDeps(clock),
    trace: fit1Trace,
  });
  assert.equal(fit1Dry.ok, true);
  assert.equal(fit1Dry.syntheticTestOnly, true);
  assert.equal(fit1Dry.liveQualified, false);
  assert.deepEqual(fit1Trace, [
    'p14_integrity',
    'batch_allowlist',
    'receipt_check',
    'study_dir_check',
    'host_preflight',
    'artifact_check',
    'wire_factories',
  ]);

  // P14 failure stops at step 1
  const badP14Trace = [];
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-1',
      studyDir,
      dryRunOnly: true,
      deps: makeBaseTestOnlyDeps(clock, { verifyP14: () => ({ ok: false, failures: ['TAMPERED'] }) }),
      trace: badP14Trace,
    }),
    /P14_INTEGRITY_FAILED/
  );
  assert.deepEqual(badP14Trace, ['p14_integrity']);

  // offline-1 rejected at batch_allowlist
  const badBatchTrace = [];
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      dryRunOnly: true,
      deps: makeBaseTestOnlyDeps(clock),
      trace: badBatchTrace,
    }),
    /STAGE5A_PHYSICAL_BATCH_ID_INVALID/
  );
  assert.deepEqual(badBatchTrace, ['p14_integrity', 'batch_allowlist']);

  // Missing continuation on fit-2 stops at continuation_check (before study_dir/host/artifact/wire)
  const badContTrace = [];
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-2',
      studyDir,
      dryRunOnly: true,
      deps: makeBaseTestOnlyDeps(clock),
      trace: badContTrace,
    }),
    /CONTINUATION_RECEIPT_MISSING/
  );
  assert.deepEqual(badContTrace, ['p14_integrity', 'batch_allowlist', 'receipt_check', 'continuation_check']);

  // StudyDir inside native/ or P14 rejected at study_dir_check
  const nativeStudy = path.win32.join(DEFAULT_REPO_ROOT, 'calibration\\region-lab\\native\\s5a-study');
  const nativeTrace = [];
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-1',
      studyDir: nativeStudy,
      dryRunOnly: true,
      deps: makeBaseTestOnlyDeps(clock),
      trace: nativeTrace,
    }),
    /STUDY_DIR_FORBIDDEN_NATIVE_DIR/
  );
  assert.deepEqual(nativeTrace, ['p14_integrity', 'batch_allowlist', 'receipt_check', 'study_dir_check']);

  const p14Study = path.win32.join(DEFAULT_P14_DIR, 's5a-study');
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-1',
      studyDir: p14Study,
      dryRunOnly: true,
      deps: makeBaseTestOnlyDeps(clock),
    }),
    /STUDY_DIR_FORBIDDEN_INSIDE_P14/
  );

  // Refuse pinBridge claiming liveWin32Qualified: true in test-only path
  await assert.rejects(
    () => runStage5aPhysicalBatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-1',
      studyDir,
      dryRunOnly: true,
      deps: makeBaseTestOnlyDeps(clock, { pinBridge: { syntheticTestOnly: false, liveWin32Qualified: true } }),
    }),
    /TEST_PIN_BRIDGE_MUST_BE_SYNTHETIC/
  );
});

// ---------------------------------------------------------------------------
// S5A-11 & S5A-12: Full end-to-end synthetic fit-1 -> continuation -> fit-2
// ---------------------------------------------------------------------------

test('S5A-11: end-to-end synthetic fit-1 writes 4 collections, monitors, disposes stdout under pin, records observer ack, and writes inactive proposal', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-e2e-fit1-'), 'study');
  const clock = makeFakeBatchClock();
  const pinFixture = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({
    studyDir,
    allowCreate: true,
    fsOps: pinFixture.fsOps,
    collectionPinProvider: pinFixture.collectionPinProvider,
  });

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

  // Verify 4 collection.json files, 4 monitor.ndjson files, tmp-stdout disposed, pin events recorded
  const colFiles = listFilesRecursive(path.win32.join(studyDir, 'captures')).filter(f => f.endsWith('.collection.json'));
  const monFiles = listFilesRecursive(path.win32.join(studyDir, 'monitors')).filter(f => f.endsWith('.monitor.ndjson'));
  const rawLeft = listFilesRecursive(path.win32.join(studyDir, 'tmp-stdout'));
  assert.equal(colFiles.length, 4);
  assert.equal(monFiles.length, 4);
  assert.equal(rawLeft.length, 0);
  const pinEvents = pinFixture.getPinEvents();
  assert.ok(pinEvents.some(e => e.op === 'acquireReadPin'));
  assert.ok(pinEvents.some(e => e.op === 'release'));

  // Verify observer-ack.json persisted
  const evidenceFiles = listFilesRecursive(path.win32.join(studyDir, 'process-evidence'));
  assert.ok(evidenceFiles.some(f => f.endsWith('observer-ack.json')));
  assert.ok(evidenceFiles.some(f => f.endsWith('continuation-grant.json')));

  // Verify inactive proposal JSON bindings match batchResult exactly
  const diskProposal = JSON.parse(fs.readFileSync(fit1Res.proposalPath, 'utf8'));
  assert.equal(diskProposal.format, 'RL_SV_CONFIRMATORY_CONTINUATION_R1');
  assert.equal(diskProposal.templateOnly, true);
  assert.equal(diskProposal.authorized, false);
  assert.equal(diskProposal.ownerApproved, false);
  assert.equal(diskProposal.fromBatch, 'fit-1');
  assert.equal(diskProposal.toBatch, 'fit-2');
  assert.equal(diskProposal.packetSha256, PACKET_SHA);
  assert.equal(diskProposal.priorAttemptSha256, fit1Res.batchResult.attemptSha256);
  assert.equal(diskProposal.priorTranscriptSha256, fit1Res.batchResult.transcriptSha256);
  assert.equal(diskProposal.priorFinalizationSha256, fit1Res.batchResult.finalizationSha256);
  assert.equal(diskProposal.priorObserverAckSha256, fit1Res.batchResult.observerAckSha256);
  assert.equal(diskProposal.priorContinuationGrantSha256, fit1Res.batchResult.continuationGrantSha256);
  assert.equal(diskProposal.priorObservedPostAckMs, fit1Res.batchResult.observedPostAckElapsedMs);
});

test('S5A-12: continuation from fit-1 into fit-2 reconstructs both 4x locked pooled fits (C & V) from disk and admits remaining study storage', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5a-e2e-fit2-'), 'study');
  const clock = makeFakeBatchClock();

  // Run fit-1
  const pinFixture1 = createSyntheticProtectedPinFixture({ studyDir });
  const store1 = createConfirmatoryStore({
    studyDir,
    allowCreate: true,
    fsOps: pinFixture1.fsOps,
    collectionPinProvider: pinFixture1.collectionPinProvider,
  });
  const fit1Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    deps: makeBaseTestOnlyDeps(clock, {
      store: store1,
      observer: createSyntheticTestObserver(clock, { observerId: 's5a-test-observer' }),
      workerLauncher: (unit, ctx) => makeSyntheticPhysicalLauncher(ctx)(unit),
    }),
  });
  assert.equal(fit1Res.ok, true);

  // Simulate restart with fresh pin fixture and store handle
  const pinFixture2 = createSyntheticProtectedPinFixture({ studyDir });
  const store2 = createConfirmatoryStore({
    studyDir,
    allowCreate: false,
    fsOps: pinFixture2.fsOps,
    collectionPinProvider: pinFixture2.collectionPinProvider,
  });
  const priorBatchEvidence = {
    batchId: 'fit-1',
    attemptSha256: fit1Res.batchResult.attemptSha256,
    transcriptSha256: fit1Res.batchResult.transcriptSha256,
    finalizationSha256: fit1Res.batchResult.finalizationSha256,
    observerAckSha256: fit1Res.batchResult.observerAckSha256,
    continuationGrantSha256: fit1Res.batchResult.continuationGrantSha256,
    observedPostAckMs: fit1Res.batchResult.observedPostAckElapsedMs,
  };
  const fit2Res = await runStage5aPhysicalBatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-2',
    studyDir,
    priorBatchEvidence,
    continuationReceipt: makeActiveContinuationFromProposal(fit1Res.proposal),
    deps: makeBaseTestOnlyDeps(clock, {
      store: store2,
      observer: createSyntheticTestObserver(clock, { observerId: 's5a-test-observer' }),
      workerLauncher: (unit, ctx) => makeSyntheticPhysicalLauncher(ctx)(unit),
    }),
  });
  assert.equal(fit2Res.ok, true);
  assert.equal(fit2Res.batchResult.status, 'VERIFIED_COMPLETED');
  assert.equal(fit2Res.batchResult.completedUnits.length, 4);
  assert.equal(fit2Res.proposal.fromBatch, 'fit-2');
  assert.equal(fit2Res.proposal.toBatch, 'heldout-1');
  assert.equal(fit2Res.proposal.templateOnly, true);
  assert.equal(fit2Res.proposal.authorized, false);

  // Verify 8 total persisted collections & monitors, 0 remaining raw stdout
  const colFiles = listFilesRecursive(path.win32.join(studyDir, 'captures')).filter(f => f.endsWith('.collection.json'));
  const monFiles = listFilesRecursive(path.win32.join(studyDir, 'monitors')).filter(f => f.endsWith('.monitor.ndjson'));
  assert.equal(colFiles.length, 8);
  assert.equal(monFiles.length, 8);
  assert.equal(listFilesRecursive(path.win32.join(studyDir, 'tmp-stdout')).length, 0);

  // Reconstruct BOTH 4x locked pooled fits purely from disk via fresh store handle
  const freshStore = createConfirmatoryStore({ studyDir, allowCreate: false });
  const persisted = freshStore.loadAndVerifyPersistedFitSegments({
    expectedPacketSha256: PACKET_SHA,
    isDryRunForTestOnly: true,
  });
  assert.equal(persisted.reconstructedFitC.family, 'C');
  assert.equal(persisted.reconstructedFitC.fitTier, 'fit-4x-pooled');
  assert.equal(persisted.reconstructedFitC.lockedBeforeHeldout, true);
  assert.equal(persisted.reconstructedFitC.isPrimaryFit, true);
  assert.equal(persisted.reconstructedFitC.segmentIds.length, 4);
  assert.ok(persisted.reconstructedFitC.sampleCount >= 4000);

  assert.equal(persisted.reconstructedFitV.family, 'V');
  assert.equal(persisted.reconstructedFitV.fitTier, 'fit-4x-pooled');
  assert.equal(persisted.reconstructedFitV.lockedBeforeHeldout, true);
  assert.equal(persisted.reconstructedFitV.isPrimaryFit, true);
  assert.equal(persisted.reconstructedFitV.segmentIds.length, 4);
  assert.ok(persisted.reconstructedFitV.sampleCount >= 4000);

  // Run remaining-study storage admission against the persisted fits
  const admission = verifyAndAdmitRemainingStudyStorage({
    store: freshStore,
    design: REAL_DESIGN,
    packetSha256: PACKET_SHA,
    isDryRunForTestOnly: true,
  });
  assert.equal(admission.admitted, true);
  assert.equal(admission.heldoutPlans.orderedPlans.length, 18);
  assert.equal(admission.lockedFitCHash, persisted.reconstructedFitC.fitHash);
  assert.equal(admission.lockedFitVHash, persisted.reconstructedFitV.fitHash);
});
