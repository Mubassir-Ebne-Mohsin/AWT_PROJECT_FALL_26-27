import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  RULES,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/planner.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/pooled-fit.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/storage-store.mjs';
import {
  createSyntheticTestObserver,
  recordIndependentObserverAck,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs';
import { createConfirmatoryEnginePredict } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs';
import { FakeHostController } from '../../../calibration/region-lab/pilots/owned-host-v6-source/host-model.mjs';
import { runV6ContainedCase } from '../../../calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs';
import {
  PACKET_SHA,
  createReferenceParentWatchdogModel,
  createTemplateFixture,
  makeCont,
  makeControllableClock,
  makeFakeBinding,
  makeFakeNativeHost,
  makeFitSeg,
  makeRawSummary,
  makeReceipt,
  makeRow,
  makeTraceCollector,
  priorEv,
} from './review-harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const TRACES = makeTraceCollector();

const VALID_V6_REQUEST = Object.freeze({
  image: 'C:\\Program Files\\nodejs\\node.exe',
  args: ['worker.mjs'],
  cwd: 'C:\\Temp\\sf-ow-case',
  ownedDirectory: 'C:\\Temp\\sf-ow-case',
  output: 'C:\\Temp\\sf-ow-case\\stdout.ndjson',
  error: 'C:\\Temp\\sf-ow-case\\stderr.txt',
  environment: [
    'SystemRoot=C:\\Windows',
    'WINDIR=C:\\Windows',
    'TEMP=C:\\Temp\\sf-ow-case',
    'TMP=C:\\Temp\\sf-ow-case',
  ],
  imageSha256: '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f',
  workMs: 45000,
  cleanupMs: 30000,
});

let FIX = null;
let PHYS_TPL = null;

function ensurePhysicalTemplate() {
  if (!PHYS_TPL) PHYS_TPL = createTemplateFixture(REPO_ROOT);
  return PHYS_TPL;
}

function getH3() {
  return ensurePhysicalTemplate().h3;
}

before(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ow-mem-'));
  const design = loadAndVerifyConfirmatoryDesign(REPO_ROOT).design;
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const phys = buildConfirmatoryPhysicalPlan(design);
  const receipt = makeReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
  const segsC = [1, 2, 3, 4].map(s => makeFitSeg('C', s, 20, 5));
  const segsV = [1, 2, 3, 4].map(s => makeFitSeg('V', s, 20, 5));
  const ablC = buildAblationFits(segsC, 'C');
  const ablV = buildAblationFits(segsV, 'V');
  const fitsMap = new Map([
    ['fit-1x-seg1|C', ablC.fit1x], ['fit-2x-seg1-2|C', ablC.fit2x], ['fit-4x-pooled|C', ablC.fit4x],
    ['fit-1x-seg1|V', ablV.fit1x], ['fit-2x-seg1-2|V', ablV.fit2x], ['fit-4x-pooled|V', ablV.fit4x],
  ]);
  const ablationFitHashes = {
    'fit-1x-seg1|C': ablC.fit1x.fitHash, 'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
    'fit-1x-seg1|V': ablV.fit1x.fitHash, 'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
  };
  const segById = new Map([...segsC, ...segsV].map(s => [s.unitId, s]));
  FIX = { root, design, offlinePlan, phys, receipt, ablC, ablV, fitsMap, ablationFitHashes, segById };
});

after(() => {
  if (PHYS_TPL) PHYS_TPL.dispose();
  if (FIX) fs.rmSync(FIX.root, { recursive: true, force: true });
  if (process.env.WRITE_TRACES === '1') {
    fs.writeFileSync(
      path.join(HERE, 'lifecycle-traces.json'),
      JSON.stringify({
        format: 'RL_SV_CONFIRMATORY_OBSERVER_WATCHDOG_TRACES_R1',
        generatedAt: new Date().toISOString(),
        referenceModelNotice: 'Entries with targetScope=REFERENCE_WATCHDOG_MODEL_ONLY model missing out-of-process interruption semantics; they do NOT prove production enforcement.',
        totalCases: TRACES.getAll().length,
        traces: TRACES.getAll(),
      }, null, 2) + '\n',
      'utf8'
    );
  }
});

function openClonedStore(name) {
  const studyDir = ensurePhysicalTemplate().clone(name);
  const pin = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({
    studyDir, allowCreate: false, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider,
  });
  return { studyDir, pin, store };
}

function makeHealthyWorker(store, { compact = false } = {}) {
  return u => {
    const seg = compact ? null : FIX.segById.get(u.unitId);
    const rows = seg ? seg.rows : [makeRow(0)];
    const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: rows.length });
    for (const r of rows) w.writeRow(r);
    w.close();
    return {
      v6DllSha256: QUALIFIED_V6_DLL_SHA256,
      limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
      jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
      activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
      minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
      workDurationMs: 1000, cleanupDurationMs: 100, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
      collection: seg ? { ...seg, packetSha256: PACKET_SHA } : { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows },
      stdoutWriter: w,
    };
  };
}

function makeFreshStore(name) {
  const studyDir = path.join(FIX.root, `${name}-${Math.random().toString(16).slice(2, 10)}`);
  fs.mkdirSync(studyDir, { recursive: true });
  const pin = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({
    studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider,
  });
  return { studyDir, pin, store };
}

test('T01. Exact deadline boundary precision: 44,999 / 45,000 / 45,000.001 / 45,001 ms, 5,000 / 5,001 ms post-ack, and host cutoff', () => {
  const entry = FIX.offlinePlan.batches[0].records[0];
  const boundaryResults = [];
  for (const delta of [44999, 45000, 45000.001, 45001]) {
    const clk = makeControllableClock(1000);
    const pred = createConfirmatoryEnginePredict({
      binding: makeFakeBinding({ simulateFn: () => { clk.advance(delta); return makeRawSummary(); } }),
      fitsByTierFamily: FIX.fitsMap,
      clock: clk,
    });
    const res = pred(entry);
    boundaryResults.push({ delta, status: res.status, errorCode: res.errorCode ?? null });
    if (delta <= 45000) assert.equal(res.status, 'SUCCESS', `expected SUCCESS at ${delta} ms`);
    else {
      assert.equal(res.status, 'ERROR', `expected ERROR at ${delta} ms`);
      assert.equal(res.errorCode, 'ENGINE_WALL_EXCEEDED');
    }
  }
  TRACES.record({
    caseId: 'T01a-engine-wall-boundaries',
    category: 'deadline_boundaries',
    targetScope: 'EXISTING_P13_R1_1',
    eventSequence: boundaryResults,
    timestamps: { maxEngineWallMs: RULES.maxEngineWallMs },
    expectedOutcome: '44999/45000 SUCCESS; 45000.001/45001 ENGINE_WALL_EXCEEDED',
    observedOutcome: boundaryResults,
    continuationDecision: 'N/A',
  });

  // Post-ack 5,000 ms passes vs 5,001 ms fails on real runConfirmatoryPhysicalBatch
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  for (const ackDelay of [5000, 5001]) {
    const { store } = makeFreshStore(`t01-ack-${ackDelay}`);
    const clk = makeControllableClock(0);
    const observer = ctx => {
      clk.advance(ackDelay);
      return createSyntheticTestObserver(clk)(ctx);
    };
    const r = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
      design: FIX.design,
      packetSha256: PACKET_SHA,
      receipt: FIX.receipt,
      store, hostProbe,
      workerLauncher: makeHealthyWorker(store, { compact: true }),
      clock: clk,
      invocationId: `inv-t01-ack-${ackDelay}`,
      completionObserver: observer,
      isDryRunForTestOnly: true,
    });
    if (ackDelay === 5000) {
      assert.equal(r.status, 'VERIFIED_COMPLETED');
      assert.equal(r.eligibleForContinuation, true);
    } else {
      assert.equal(r.status, 'FAILED');
      assert.equal(r.eligibleForContinuation, false);
      assert.match(r.error, /OBSERVER_POST_ACK_WALL_ALLOWANCE_EXCEEDED/);
    }
    TRACES.record({
      caseId: `T01b-post-ack-${ackDelay}ms`,
      category: 'deadline_boundaries',
      targetScope: 'EXISTING_P13_R1_1',
      timestamps: { ackDelay, supervisorAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs },
      expectedOutcome: ackDelay <= 5000 ? 'VERIFIED_COMPLETED' : 'FAILED',
      observedOutcome: r.status,
      attemptState: r.attemptConsumed ? 'CONSUMED' : 'UNUSED',
      continuationDecision: r.eligibleForContinuation ? 'ELIGIBLE' : 'DENIED',
    });
  }

  // Host model exact cutoff: 44,999 rejected as EARLY_WATCHDOG; 45,000 expires & cleans up
  let t = 1000;
  const h = makeFakeNativeHost({ nowFn: () => t });
  const ctrl = new FakeHostController(h.native);
  ctrl.create(VALID_V6_REQUEST);
  ctrl.resume();
  t = 45999;
  assert.throws(() => ctrl.expire(), /EARLY_WATCHDOG/);
  t = 46000;
  const expRes = ctrl.expire();
  assert.equal(expRes.modelCleanupVerified, true);
  assert.equal(expRes.nativeQualified, false);
  assert.ok(h.calls.includes('terminate') && h.calls.includes('waitForExit') && h.calls.includes('close'));
});

test('T02. Uninterruptible synchronous engine call (D1) vs reference out-of-process watchdog interruption model', () => {
  const entry = FIX.offlinePlan.batches[0].records[0];
  const clk = makeControllableClock(0);
  let timerFiredInsideEngine = false;
  let passedArgsLen = -1;
  const pred = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({
      simulateFn: (...args) => {
        passedArgsLen = args.length;
        setTimeout(() => { timerFiredInsideEngine = true; }, 0);
        clk.advance(45001);
        return makeRawSummary();
      },
    }),
    fitsByTierFamily: FIX.fitsMap,
    clock: clk,
  });
  const res = pred(entry);
  assert.equal(typeof res?.then, 'undefined');
  assert.equal(timerFiredInsideEngine, false);
  assert.equal(passedArgsLen, 1);
  assert.equal(res.status, 'ERROR');
  assert.equal(res.errorCode, 'ENGINE_WALL_EXCEEDED');

  TRACES.record({
    caseId: 'T02a-p13-r1.1-sync-no-preemption',
    category: 'uninterruptible_sync_hang',
    targetScope: 'EXISTING_P13_R1_1',
    timestamps: { simulatedStallMs: 45001, maxEngineWallMs: RULES.maxEngineWallMs },
    expectedOutcome: 'DEFECT_D1: synchronous return-only check cannot fire timer mid-call',
    observedOutcome: { returnSync: true, timerFiredInsideEngine, passedArgsLen, errorCode: res.errorCode },
    cancellationCalls: [],
    cleanupCalls: [],
    continuationDecision: 'N/A',
  });

  // Reference out-of-process watchdog model interrupts a non-returning child at 45,000 ms
  const refClk = makeControllableClock(1000);
  const watchdog = createReferenceParentWatchdogModel({ clock: refClk, workDeadlineMs: 45000, cleanupDeadlineMs: 30000 });
  const refRes = watchdog.runContained({
    invocationId: 'inv-ref-hang-001',
    scriptedEvents: [
      { type: 'TIMER_WAKEUP', atMs: 46000 },
    ],
    treeState: { rootExited: false, activeProcesses: 1, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 120 },
  });
  assert.equal(refRes.referenceModelOnly, true);
  assert.equal(refRes.status, 'FAILED_CONTAINED');
  assert.equal(refRes.terminal, 'ENGINE_WALL_EXCEEDED');
  assert.equal(refRes.continuationDecision, 'DENIED');
  assert.equal(refRes.cancellationCalls.length, 1);
  TRACES.record({
    caseId: 'T02b-reference-watchdog-interrupt',
    category: 'uninterruptible_sync_hang',
    targetScope: 'REFERENCE_WATCHDOG_MODEL_ONLY',
    eventSequence: refRes.eventSequence,
    timestamps: refRes.timestamps,
    expectedOutcome: 'FAILED_CONTAINED / ENGINE_WALL_EXCEEDED / DENIED',
    observedOutcome: { status: refRes.status, terminal: refRes.terminal },
    cancellationCalls: refRes.cancellationCalls,
    cleanupCalls: refRes.cleanupCalls,
    recordState: refRes.recordState,
    attemptState: refRes.attemptState,
    lockState: refRes.lockState,
    continuationDecision: refRes.continuationDecision,
  });
});

test('T03. Stalled worker, progress-forever heartbeat, early wakeup, delayed callback, invalid/backward clock, and completion/timeout races', () => {
  // Progress-forever heartbeats never reset the absolute 45,000 ms deadline (reference model)
  const clkHb = makeControllableClock(0);
  const wdHb = createReferenceParentWatchdogModel({ clock: clkHb, workDeadlineMs: 45000, cleanupDeadlineMs: 30000 });
  const hbRes = wdHb.runContained({
    invocationId: 'inv-ref-hb-001',
    scriptedEvents: [
      { type: 'HEARTBEAT', atMs: 15000 },
      { type: 'HEARTBEAT', atMs: 30000 },
      { type: 'TIMER_WAKEUP', atMs: 35000 }, // early wakeup must re-arm
      { type: 'HEARTBEAT', atMs: 44999 },
      { type: 'HEARTBEAT', atMs: 45000 },
    ],
    treeState: { rootExited: false, activeProcesses: 1, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 25 },
  });
  assert.equal(hbRes.terminal, 'ENGINE_WALL_EXCEEDED');
  assert.ok(hbRes.eventSequence.some(e => e.event === 'EARLY_WAKEUP_REARM'));
  assert.equal(hbRes.continuationDecision, 'DENIED');

  // Race A: completion at 44,999 before delayed timer wakeup at 45,500
  const wdRaceA = createReferenceParentWatchdogModel({ clock: makeControllableClock(0) });
  const raceA = wdRaceA.runContained({
    invocationId: 'inv-ref-race-a',
    scriptedEvents: [
      { type: 'CHILD_RESULT', atMs: 44999 },
      { type: 'TIMER_WAKEUP', atMs: 45500 },
    ],
    treeState: { rootExited: true, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
  });
  assert.equal(raceA.status, 'VERIFIED_COMPLETED');
  assert.equal(raceA.recordState, 'SUCCESS');

  // Race B: timeout at 45,000 before late completion at 45,001
  const wdRaceB = createReferenceParentWatchdogModel({ clock: makeControllableClock(0) });
  const raceB = wdRaceB.runContained({
    invocationId: 'inv-ref-race-b',
    scriptedEvents: [
      { type: 'TIMER_WAKEUP', atMs: 45000 },
      { type: 'CHILD_RESULT', atMs: 45001 },
    ],
    treeState: { rootExited: false, activeProcesses: 1, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
  });
  assert.equal(raceB.terminal, 'ENGINE_WALL_EXCEEDED');
  assert.equal(raceB.lateResultIgnored, true);
  assert.equal(raceB.continuationDecision, 'DENIED');

  // Existing adapter rejects backward and NaN clocks
  const entry = FIX.offlinePlan.batches[0].records[0];
  for (const badDelta of [-1, -5000, NaN, Infinity]) {
    const c = makeControllableClock(10000);
    const pred = createConfirmatoryEnginePredict({
      binding: makeFakeBinding({ simulateFn: () => { c.advance(badDelta); return makeRawSummary(); } }),
      fitsByTierFamily: FIX.fitsMap,
      clock: c,
    });
    const res = pred(entry);
    assert.equal(res.status, 'ERROR');
    assert.equal(res.errorCode, 'ENGINE_WALL_EXCEEDED');
  }

  // Existing host model rejects backward clock regression
  let tHost = 2000;
  const hBack = makeFakeNativeHost({ nowFn: () => tHost });
  const cBack = new FakeHostController(hBack.native);
  cBack.create(VALID_V6_REQUEST);
  tHost = 1500;
  assert.throws(() => cBack.resume(), /CLOCK_REGRESSION/);
  assert.equal(cBack.state, 'failed');

  TRACES.record({
    caseId: 'T03-heartbeat-wakeup-races-clocks',
    category: 'stalled_and_clock_faults',
    targetScope: 'EXISTING_P13_R1_1_AND_EXISTING_V6_HOST_MODEL_AND_REF',
    eventSequence: hbRes.eventSequence,
    expectedOutcome: 'absolute deadline enforced; early wakeup re-arms; races deterministic; bad clocks rejected',
    observedOutcome: { hbTerminal: hbRes.terminal, raceA: raceA.status, raceB: raceB.terminal, badClocksRejected: true, hostClockRegressionRejected: true },
    continuationDecision: 'RACE_A_ELIGIBLE_RACE_B_DENIED',
  });
});

test('T04. Late success after timeout, duplicate completion, stale invocation event, and result during cleanup', async () => {
  // Reference model: stale invocation event ignored; duplicate completion ignored
  const wd = createReferenceParentWatchdogModel({ clock: makeControllableClock(0) });
  const dupRes = wd.runContained({
    invocationId: 'inv-ref-dup-001',
    scriptedEvents: [
      { type: 'HEARTBEAT', invocationId: 'inv-stale-999', atMs: 1000 },
      { type: 'CHILD_RESULT', atMs: 5000 },
      { type: 'CHILD_RESULT', atMs: 5001 },
    ],
    treeState: { rootExited: true, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
  });
  assert.equal(dupRes.staleEventIgnored, true);
  assert.equal(dupRes.duplicateResultIgnored, true);
  assert.equal(dupRes.status, 'VERIFIED_COMPLETED');

  // Existing v6-host-adapter rejects DUPLICATE_CAPTURE
  await assert.rejects(
    () => runV6ContainedCase({
      plan: { caseId: 'c-dup' },
      clock: { nowNs: () => 1000n },
      timeouts: { workMs: 45000, cleanupMs: 30000 },
      hostLauncher: async () => ({
        exitCode: 0, timedOut: false, terminationError: 0, handshakeEndParentNs: '2000',
        limitsReadback: EXPECTED_V6_JOB_LIMITS,
        cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
        stdoutText: [
          JSON.stringify({ type: 'handshake_ack', childOriginNs: '1500', childHandshakeNs: '1500' }),
          JSON.stringify({ type: 'capture', rows: [] }),
          JSON.stringify({ type: 'capture', rows: [] }),
        ].join('\n'),
      }),
    }),
    /DUPLICATE_CAPTURE/
  );

  // Existing storage-store rejects mismatched invocationId on observer ack and duplicate continuation grant
  const { store } = openClonedStore('t04-stale-ack');
  assert.throws(
    () => store.verifyAuthoritativeUnitCompletion('heldout-3', {
      expectedPacketSha256: PACKET_SHA,
      expectedInvocationId: 'inv-wrong-stale-999',
      isDryRunForTestOnly: true,
      requiredOnDisk: true,
    }),
    /PREDECESSOR_ATTEMPT_INVOCATION_MISMATCH/
  );
  assert.throws(
    () => recordIndependentObserverAck({
      store,
      unitId: 'heldout-3',
      invocationId: 'inv-wrong-stale-999',
      packetSha256: PACKET_SHA,
      attemptSha256: getH3().attemptSha256,
      transcriptSha256: getH3().transcriptSha256,
      finalizationSha256: getH3().finalizationSha256,
      workerResult: { status: 'PROVISIONAL_COMPLETED', error: null, postAckElapsedMs: 1 },
      observedPostAckElapsedMs: 1,
      observerId: 'test-obs',
      observerClockDomain: 'FAKE',
      observerMode: 'SYNTHETIC_TEST_OBSERVER',
      syntheticTestOnly: true,
    }),
    /OBSERVER_ACK_ALREADY_EXISTS/
  );

  // Reference model: result arriving after cutoff / during cleanup is ignored
  const wdLate = createReferenceParentWatchdogModel({ clock: makeControllableClock(0) });
  const lateDuringCleanup = wdLate.runContained({
    invocationId: 'inv-ref-late-cln',
    scriptedEvents: [
      { type: 'CHILD_RESULT', atMs: 45000 },
    ],
    treeState: { rootExited: false, activeProcesses: 1, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
  });
  assert.equal(lateDuringCleanup.terminal, 'ENGINE_WALL_EXCEEDED');
  assert.equal(lateDuringCleanup.lateResultIgnored, true);
  assert.equal(lateDuringCleanup.continuationDecision, 'DENIED');

  TRACES.record({
    caseId: 'T04-late-duplicate-stale-events',
    category: 'late_and_duplicate_events',
    targetScope: 'EXISTING_P13_R1_1_AND_V6_ADAPTER_AND_REF',
    expectedOutcome: 'stale/duplicate/late events rejected without corrupting committed state',
    observedOutcome: { duplicateCaptureRejected: true, staleInvocationRejected: true, duplicateAckRejected: true, lateResultIgnored: true },
    continuationDecision: 'DENIED_ON_STALE_OR_LATE',
  });
});

test('T05. Crash before readiness, crash during work, parent observer failure, and surviving descendants', async () => {
  // Crash before readiness: root exited before resume in FakeHostController
  const hPre = makeFakeNativeHost({ snap: { rootExited: true, active: 0, pids: [] } });
  const cPre = new FakeHostController(hPre.native);
  cPre.create(VALID_V6_REQUEST);
  assert.throws(() => cPre.resume(), /ROOT_NOT_RESUMABLE/);
  assert.equal(cPre.state, 'failed');

  // Crash before readiness: HANDSHAKE_MISSING in v6-host-adapter
  await assert.rejects(
    () => runV6ContainedCase({
      plan: { caseId: 'c-no-hs' },
      clock: { nowNs: () => 1000n },
      timeouts: { workMs: 45000, cleanupMs: 30000 },
      hostLauncher: async () => ({
        exitCode: 0, timedOut: false, terminationError: 0, handshakeEndParentNs: '2000',
        limitsReadback: EXPECTED_V6_JOB_LIMITS,
        cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
        stdoutText: JSON.stringify({ type: 'capture', rows: [] }),
      }),
    }),
    /HANDSHAKE_MISSING/
  );

  // Parent observer failure -> FAILED + conflict record, no continuation grant
  const { store, studyDir } = makeFreshStore('t05-obs-fail');
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const clk = makeControllableClock(0);
  const obsFailRes = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
    design: FIX.design,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    store, hostProbe,
    workerLauncher: makeHealthyWorker(store),
    clock: clk,
    invocationId: 'inv-t05-obs-fail',
    completionObserver: () => { throw new Error('PARENT_OBSERVER_CRASH'); },
    isDryRunForTestOnly: true,
  });
  assert.equal(obsFailRes.status, 'FAILED');
  assert.equal(obsFailRes.eligibleForContinuation, false);
  assert.equal(obsFailRes.continuationGrantSha256, null);
  assert.equal(fs.existsSync(path.join(studyDir, 'process-evidence', 'fit-1.continuation-grant.json')), false);
  assert.equal(fs.existsSync(path.join(studyDir, 'process-evidence', 'fit-1.finalization-conflict.json')), true);

  // Intermediate exit with surviving descendant -> UNVERIFIED_TREE / DESCENDANT_LEAK / CLEANUP_INCOMPLETE
  const hLeak = makeFakeNativeHost({ snap: { rootExited: false, active: 1, pids: [101] } });
  const cLeak = new FakeHostController(hLeak.native);
  cLeak.create(VALID_V6_REQUEST);
  cLeak.resume();
  hLeak.state.rootExited = true;
  hLeak.state.active = 1;
  hLeak.state.pids = [202];
  assert.throws(() => cLeak.closeVerified(), /UNVERIFIED_TREE/);

  await assert.rejects(
    () => runV6ContainedCase({
      plan: { caseId: 'c-leak' },
      clock: { nowNs: () => 1000n },
      timeouts: { workMs: 45000, cleanupMs: 30000 },
      hostLauncher: async () => ({
        exitCode: 0, timedOut: false, terminationError: 0, handshakeEndParentNs: '2000',
        limitsReadback: EXPECTED_V6_JOB_LIMITS,
        cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 1, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
        stdoutText: [
          JSON.stringify({ type: 'handshake_ack', childOriginNs: '1500', childHandshakeNs: '1500' }),
          JSON.stringify({ type: 'capture', rows: [] }),
        ].join('\n'),
      }),
    }),
    /DESCENDANT_LEAK/
  );

  // Completion claimed with surviving descendant in runner
  const { store: sLeak } = makeFreshStore('t05-runner-leak');
  const leakRun = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
    design: FIX.design,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    store: sLeak, hostProbe,
    workerLauncher: u => ({ ...makeHealthyWorker(sLeak, { compact: true })(u), activeAfter: 1, pidsAfter: 1 }),
    clock: makeControllableClock(0),
    invocationId: 'inv-t05-desc-leak',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(leakRun.status, 'FAILED');
  assert.equal(leakRun.eligibleForContinuation, false);
  assert.match(leakRun.error, /CLEANUP_INCOMPLETE/);

  TRACES.record({
    caseId: 'T05-crashes-observer-failure-descendants',
    category: 'crashes_and_descendants',
    targetScope: 'EXISTING_P13_R1_1_AND_V6_HOST_MODEL',
    expectedOutcome: 'all crashes, observer failures, and surviving descendants fail closed',
    observedOutcome: { preReadyRejected: true, handshakeMissingRejected: true, obsFailStatus: obsFailRes.status, leakRunStatus: leakRun.status },
    continuationDecision: 'DENIED',
  });
});

test('T06. Termination failure, missing/contradictory cleanup evidence, and separate 30,000 ms cleanup deadline', async () => {
  // FakeHostController: terminate() returns false -> TERMINATE_FAILED -> emergency failed state
  const hTermFail = makeFakeNativeHost({ terminateOk: false });
  const cTermFail = new FakeHostController(hTermFail.native);
  cTermFail.create(VALID_V6_REQUEST);
  cTermFail.resume();
  assert.throws(() => cTermFail.cleanup(30000), /TERMINATE_FAILED/);
  assert.equal(cTermFail.state, 'failed');
  assert.equal(cTermFail.verified, false);

  // FakeHostController: waitForExit() returns false -> CLEANUP_TIMEOUT
  const hWaitFail = makeFakeNativeHost({ waitOk: false });
  const cWaitFail = new FakeHostController(hWaitFail.native);
  cWaitFail.create(VALID_V6_REQUEST);
  cWaitFail.resume();
  assert.throws(() => cWaitFail.cleanup(30000), /CLEANUP_TIMEOUT/);
  assert.equal(cWaitFail.verified, false);

  // v6-host-adapter: terminationError nonzero rejected
  await assert.rejects(
    () => runV6ContainedCase({
      plan: { caseId: 'c-term-err' },
      clock: { nowNs: () => 1000n },
      timeouts: { workMs: 45000, cleanupMs: 30000 },
      hostLauncher: async () => ({
        exitCode: 0, timedOut: false, terminationError: 5, handshakeEndParentNs: '2000',
        limitsReadback: EXPECTED_V6_JOB_LIMITS,
        cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
        stdoutText: [
          JSON.stringify({ type: 'handshake_ack', childOriginNs: '1500', childHandshakeNs: '1500' }),
          JSON.stringify({ type: 'capture', rows: [] }),
        ].join('\n'),
      }),
    }),
    /TERMINATION_ERROR/
  );

  // Runner: cleanupDurationMs 30,001 > 30,000 ms fails with CLEANUP_WALL_EXCEEDED
  const { store: sCln } = makeFreshStore('t06-cleanup-wall');
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const clnFail = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
    design: FIX.design,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    store: sCln, hostProbe,
    workerLauncher: u => ({ ...makeHealthyWorker(sCln, { compact: true })(u), cleanupDurationMs: 30001 }),
    clock: makeControllableClock(0),
    invocationId: 'inv-t06-cln-30001',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(clnFail.status, 'FAILED');
  assert.match(clnFail.error, /CLEANUP_WALL_EXCEEDED/);

  // Runner: tempRemoved=false fails with CLEANUP_INCOMPLETE
  const { store: sTmp } = makeFreshStore('t06-temp-false');
  const tmpFail = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
    design: FIX.design,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    store: sTmp, hostProbe,
    workerLauncher: u => ({ ...makeHealthyWorker(sTmp, { compact: true })(u), tempRemoved: false }),
    clock: makeControllableClock(0),
    invocationId: 'inv-t06-tmp-false',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(tmpFail.status, 'FAILED');
  assert.match(tmpFail.error, /CLEANUP_INCOMPLETE/);

  // Reference model: terminating at 45,000 ms vs proving cleanup finished by separate 30,000 ms deadline
  const wdClnOver = createReferenceParentWatchdogModel({ clock: makeControllableClock(0), workDeadlineMs: 45000, cleanupDeadlineMs: 30000 });
  const overRes = wdClnOver.runContained({
    invocationId: 'inv-ref-cln-over',
    scriptedEvents: [{ type: 'TIMER_WAKEUP', atMs: 45000 }],
    treeState: { rootExited: false, activeProcesses: 1, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 30001 },
  });
  assert.equal(overRes.terminal, 'CLEANUP_TIMEOUT');
  assert.equal(overRes.lockState, 'RETAINED');
  assert.equal(overRes.continuationDecision, 'DENIED');

  TRACES.record({
    caseId: 'T06-termination-and-cleanup-deadline',
    category: 'cleanup_and_termination',
    targetScope: 'EXISTING_P13_R1_1_AND_V6_HOST_MODEL_AND_REF',
    expectedOutcome: 'failed termination, unverified cleanup, and >30,000 ms cleanup all fail closed',
    observedOutcome: { hostTermFail: true, hostWaitFail: true, runnerCln30001: clnFail.error, runnerTmpFalse: tmpFail.error, refOver30s: overRes.terminal },
    continuationDecision: 'DENIED',
  });
});

test('T07. Final binding.verify() failure overrides success, throw, wall overrun, oversized output, and serialization failure', () => {
  const entry = FIX.offlinePlan.batches[0].records[0];
  const circular = {};
  circular.self = circular;
  const scenarios = [
    { name: 'normal_success', sim: () => makeRawSummary(), delay: 10 },
    { name: 'engine_throw', sim: () => { throw new Error('BOOM'); }, delay: 10 },
    { name: 'wall_overrun', sim: () => makeRawSummary(), delay: 45001 },
    { name: 'oversized_output', sim: () => ({ ...makeRawSummary(), pad: 'x'.repeat(RULES.maxResultBytes + 100) }), delay: 10 },
    { name: 'serialization_failure', sim: () => circular, delay: 10 },
  ];
  const outcomes = [];
  for (const sc of scenarios) {
    let verifyCalls = 0;
    const clk = makeControllableClock(0);
    const pred = createConfirmatoryEnginePredict({
      binding: makeFakeBinding({
        verifyFn: () => {
          verifyCalls++;
          if (verifyCalls === 2) {
            const e = new Error('BINDING_DRIFT');
            e.code = 'SOURCE_INTEGRITY_ERROR';
            throw e;
          }
          return { verified: true };
        },
        simulateFn: () => { clk.advance(sc.delay); return sc.sim(); },
      }),
      fitsByTierFamily: FIX.fitsMap,
      clock: clk,
    });
    const res = pred(entry);
    assert.equal(verifyCalls, 2, `final verify missing for ${sc.name}`);
    assert.equal(res.status, 'ERROR', `${sc.name} must never return SUCCESS`);
    outcomes.push({ name: sc.name, verifyCalls, status: res.status, errorCode: res.errorCode });
  }
  TRACES.record({
    caseId: 'T07-final-binding-verify-all-exits',
    category: 'adapter_source_verification',
    targetScope: 'EXISTING_P13_R1_1',
    eventSequence: outcomes,
    expectedOutcome: 'every exit calls final binding.verify() and fails closed as ERROR',
    observedOutcome: outcomes,
    continuationDecision: 'N/A',
  });
});

test('T08. Persistence failure, interrupted finalization, restart blocking, ambiguous grant, and D2 over-300s note', () => {
  const fitHashMap = Object.fromEntries([...FIX.fitsMap.entries()].map(([k, v]) => [k, v.fitHash]));
  const oneRecordStopPred = clk => Object.defineProperty(
    () => { clk.advance(230000); return { status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' }; },
    'getFitBinding',
    { value: () => ({ fitHashesByTierFamily: fitHashMap }) }
  );

  // 1. Slow persistence breaching 5,000 ms post-ack fails closed (uses lightweight offline-1 on cloned template)
  const { store: sSlow, studyDir: dSlow } = openClonedStore('t08-slow-tx');
  const clkSlow = makeControllableClock(0);
  const origWriteTx = sSlow.writeProcessTranscript;
  const slowStore = { ...sSlow, writeProcessTranscript: (...a) => { clkSlow.advance(5001); return origWriteTx(...a); } };
  const slowRes = runConfirmatoryOfflineSlot({
    slotId: 'offline-1',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: FIX.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', getH3()),
    priorBatchEvidence: priorEv('heldout-3', getH3()),
    store: slowStore,
    enginePredict: oneRecordStopPred(clkSlow),
    clock: clkSlow,
    invocationId: 'inv-t08-slow-5001',
    completionObserver: createSyntheticTestObserver(clkSlow),
    isDryRunForTestOnly: true,
  });
  assert.equal(slowRes.status, 'FAILED');
  assert.equal(slowRes.eligibleForContinuation, false);
  assert.equal(fs.existsSync(path.join(dSlow, 'process-evidence', 'offline-1.continuation-grant.json')), false);

  // 1b. Slow continuation-grant pre-commit exceeding 5,000 ms fails closed (no grant written)
  const dGrant = ensurePhysicalTemplate().clone('t08-grant-5001');
  const clkGrant = makeControllableClock(0);
  const pinGrant = createSyntheticProtectedPinFixture({ studyDir: dGrant });
  const sGrant = createConfirmatoryStore({
    studyDir: dGrant,
    allowCreate: false,
    fsOps: pinGrant.fsOps,
    collectionPinProvider: pinGrant.collectionPinProvider,
    beforeRenameHook: (absPath) => {
      if (absPath.endsWith('continuation-grant.json')) clkGrant.advance(5001);
    },
  });
  const grantSlowRes = runConfirmatoryOfflineSlot({
    slotId: 'offline-1',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: FIX.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', getH3()),
    priorBatchEvidence: priorEv('heldout-3', getH3()),
    store: sGrant,
    enginePredict: oneRecordStopPred(clkGrant),
    clock: clkGrant,
    invocationId: 'inv-t08-grant5001',
    completionObserver: createSyntheticTestObserver(clkGrant),
    isDryRunForTestOnly: true,
  });
  assert.equal(grantSlowRes.status, 'FAILED');
  assert.equal(grantSlowRes.eligibleForContinuation, false);
  assert.equal(fs.existsSync(path.join(dGrant, 'process-evidence', 'offline-1.continuation-grant.json')), false);

  // 2. Ambiguous continuation grant: observer-ack.json exists without continuation-grant.json -> fails closed
  const { store: sAmb, studyDir: dAmb } = openClonedStore('t08-no-grant');
  fs.unlinkSync(path.join(dAmb, 'process-evidence', 'heldout-3.continuation-grant.json'));
  assert.throws(
    () => sAmb.verifyAuthoritativeUnitCompletion('heldout-3', {
      expectedPacketSha256: PACKET_SHA,
      isDryRunForTestOnly: true,
      requiredOnDisk: true,
    }),
    /PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK/
  );

  // 3. Retained study.lock.json blocks restart continuation
  const { store: sLock } = openClonedStore('t08-lock');
  sLock.acquireStudyLock({ unitId: 'offline-1', invocationId: 'inv-crash-lock-01', packetSha256: PACKET_SHA });
  assert.throws(
    () => sLock.verifyAuthoritativeUnitCompletion('heldout-3', {
      expectedPacketSha256: PACKET_SHA,
      isDryRunForTestOnly: true,
      requiredOnDisk: true,
    }),
    /PREDECESSOR_STUDY_LOCK_UNRESOLVED/
  );

  // 4. Interrupted admitted role marker prevents re-dispatch after restart:
  //    (a) fresh offline-1 fails preflight on orphaned admitted marker;
  //    (b) offline-2 skips the unresolved admitted role without re-dispatching it.
  const { store: sAdm1 } = openClonedStore('t08-admitted-off1');
  const firstEntry = FIX.offlinePlan.batches[0].records[0];
  sAdm1.writeAdmittedRoleMarker(firstEntry.roleKey, { slotId: 'offline-1', invocationId: 'inv-crashed-off1', packetSha256: PACKET_SHA });
  const off1Rej = runConfirmatoryOfflineSlot({
    slotId: 'offline-1',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: FIX.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', getH3()),
    priorBatchEvidence: priorEv('heldout-3', getH3()),
    store: sAdm1,
    enginePredict: Object.defineProperty(
      () => { throw new Error('MUST_NOT_DISPATCH_OFFLINE_1'); },
      'getFitBinding',
      { value: () => ({ fitHashesByTierFamily: Object.fromEntries([...FIX.fitsMap.entries()].map(([k, v]) => [k, v.fitHash])) }) }
    ),
    clock: makeControllableClock(0),
    invocationId: 'inv-t08-off1-rej',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(off1Rej.status, 'REJECTED_PREFLIGHT');
  assert.match(off1Rej.error, /FRESH_OFFLINE_1_HAS_UNSUPPORTED_RECORDS:0:1/);

  const { store: sAdm } = openClonedStore('t08-admitted-off2');
  const clkOff1 = makeControllableClock(0);
  const off1Ok = runConfirmatoryOfflineSlot({
    slotId: 'offline-1',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: FIX.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', getH3()),
    priorBatchEvidence: priorEv('heldout-3', getH3()),
    store: sAdm,
    enginePredict: Object.defineProperty(
      () => { clkOff1.advance(230000); return { status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' }; },
      'getFitBinding',
      { value: () => ({ fitHashesByTierFamily: fitHashMap }) }
    ),
    clock: clkOff1,
    invocationId: 'inv-t08-off1-ok1',
    completionObserver: createSyntheticTestObserver(clkOff1),
    isDryRunForTestOnly: true,
  });
  assert.equal(off1Ok.status, 'VERIFIED_COMPLETED');
  const secondEntry = FIX.offlinePlan.batches[0].records[1];
  sAdm.writeAdmittedRoleMarker(secondEntry.roleKey, { slotId: 'offline-2', invocationId: 'inv-crashed-off2', packetSha256: PACKET_SHA });
  const clkOff2 = makeControllableClock(0);
  let calledRoles = [];
  const offRes = runConfirmatoryOfflineSlot({
    slotId: 'offline-2',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: FIX.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('offline-1', 'offline-2', off1Ok),
    priorBatchEvidence: priorEv('offline-1', off1Ok),
    store: sAdm,
    enginePredict: Object.defineProperty(
      e => {
        calledRoles.push(e.roleKey);
        clkOff2.advance(230000); // stop after 1 record cleanly
        return { status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' };
      },
      'getFitBinding',
      { value: () => ({ fitHashesByTierFamily: fitHashMap }) }
    ),
    clock: clkOff2,
    invocationId: 'inv-t08-off2-adm',
    completionObserver: createSyntheticTestObserver(clkOff2),
    isDryRunForTestOnly: true,
  });
  assert.equal(calledRoles.includes(secondEntry.roleKey), false);
  assert.equal(offRes.unresolvedSkippedCount, 1);
  assert.equal(offRes.studyCompletionState, 'INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED');
  assert.equal(offRes.all252OutcomesRetained, false);

  TRACES.record({
    caseId: 'T08-persistence-lock-grant-restart',
    category: 'persistence_and_restart',
    targetScope: 'EXISTING_P13_R1_1',
    expectedOutcome: 'slow ack fails, missing grant fails, retained lock blocks, admitted marker skips redispatch',
    observedOutcome: { slowAckStatus: slowRes.status, missingGrantRejected: true, retainedLockBlocked: true, unresolvedSkipped: offRes.unresolvedSkippedCount, completionState: offRes.studyCompletionState },
    continuationDecision: 'DENIED',
  });
});

test('T09. Preflight rejections consume zero attempts and make zero engine calls; admitted failure preserves consumed attempt', () => {
  const { store, studyDir } = openClonedStore('t09-preflight');
  let engineCalls = 0;
  const badPred = Object.defineProperty(
    () => { engineCalls++; return { status: 'ERROR', errorCode: 'ENGINE_ERROR' }; },
    'getFitBinding',
    { value: () => ({ fitHashesByTierFamily: Object.fromEntries([...FIX.fitsMap.entries()].map(([k, v]) => [k, k === 'fit-4x-pooled|C' ? 'f'.repeat(64) : v.fitHash])) }) }
  );
  const rej = runConfirmatoryOfflineSlot({
    slotId: 'offline-1',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: FIX.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', getH3()),
    priorBatchEvidence: priorEv('heldout-3', getH3()),
    store,
    enginePredict: badPred,
    clock: makeControllableClock(0),
    invocationId: 'inv-t09-bad-fit',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(rej.status, 'REJECTED_PREFLIGHT');
  assert.equal(rej.attemptConsumed, false);
  assert.equal(engineCalls, 0);
  assert.equal(fs.existsSync(path.join(studyDir, 'attempts', 'attempt.offline-1.json')), false);
  assert.equal(fs.existsSync(path.join(studyDir, 'process-evidence', 'rejected', 'offline-1.rejected-inv-t09-bad-fit.json')), true);

  // Admitted failure keeps attempt.fit-1.json consumed and blocks retry
  const { store: sAdm, studyDir: dAdm } = makeFreshStore('t09-admitted');
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const fail1 = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
    design: FIX.design,
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    store: sAdm, hostProbe,
    workerLauncher: () => { throw new Error('WORKER_CRASH'); },
    clock: makeControllableClock(0),
    invocationId: 'inv-t09-crash-1',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(fail1.status, 'FAILED');
  assert.equal(fail1.attemptConsumed, true);
  assert.equal(fs.existsSync(path.join(dAdm, 'attempts', 'attempt.fit-1.json')), true);
  assert.throws(
    () => runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: FIX.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
      design: FIX.design,
      packetSha256: PACKET_SHA,
      receipt: FIX.receipt,
      store: sAdm, hostProbe,
      workerLauncher: makeHealthyWorker(sAdm),
      clock: makeControllableClock(0),
      invocationId: 'inv-t09-retry-2',
      completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
      isDryRunForTestOnly: true,
    }),
    /UNIT_ATTEMPT_ALREADY_CONSUMED:fit-1/
  );

  TRACES.record({
    caseId: 'T09-preflight-vs-admitted-accounting',
    category: 'attempt_accounting',
    targetScope: 'EXISTING_P13_R1_1',
    expectedOutcome: 'preflight fails without consuming attempt or calling engine; admitted failure blocks retry',
    observedOutcome: { preflightStatus: rej.status, engineCalls, admittedFailureStatus: fail1.status, retryBlocked: 'UNIT_ATTEMPT_ALREADY_CONSUMED:fit-1' },
    attemptState: 'CONSUMED_ON_ADMITTED_ONLY',
    continuationDecision: 'DENIED',
  });
});

test('T10. Fit binding, pooled-key override refusal, R1.1 limit ceilings, and D3 spawnSync timeout audit', () => {
  // Pooled-key override in ablationFitHashes refused preflight
  const { store } = openClonedStore('t10-pooled-override');
  const rejPool = runConfirmatoryOfflineSlot({
    slotId: 'offline-1',
    offlinePlan: FIX.offlinePlan,
    expectedOfflinePlan: FIX.offlinePlan,
    lockedFitC: FIX.ablC.fit4x,
    lockedFitV: FIX.ablV.fit4x,
    ablationFitHashes: { ...FIX.ablationFitHashes, 'fit-4x-pooled|C': 'b'.repeat(64) },
    packetSha256: PACKET_SHA,
    receipt: FIX.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', getH3()),
    priorBatchEvidence: priorEv('heldout-3', getH3()),
    store,
    enginePredict: () => { throw new Error('MUST_NOT_CALL'); },
    clock: makeControllableClock(0),
    invocationId: 'inv-t10-pool-ov',
    completionObserver: createSyntheticTestObserver(makeControllableClock(0)),
    isDryRunForTestOnly: true,
  });
  assert.equal(rejPool.status, 'REJECTED_PREFLIGHT');
  assert.equal(rejPool.attemptConsumed, false);
  assert.match(rejPool.error, /ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN/);

  // Limit override validation preserves R1.1 ceilings and allows stricter test limits
  for (const bad of [0, -1, NaN, Infinity, 1.5, RULES.maxEngineWallMs + 1]) {
    assert.throws(
      () => createConfirmatoryEnginePredict({ binding: makeFakeBinding(), fitsByTierFamily: FIX.fitsMap, maxEngineWallMs: bad }),
      /LIMIT_OVERRIDE_INVALID:maxEngineWallMs/
    );
  }
  const clkStrict = makeControllableClock(0);
  const strictPred = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => { clkStrict.advance(101); return makeRawSummary(); } }),
    fitsByTierFamily: FIX.fitsMap,
    clock: clkStrict,
    maxEngineWallMs: 100,
  });
  assert.equal(strictPred(FIX.offlinePlan.batches[0].records[0]).errorCode, 'ENGINE_WALL_EXCEEDED');

  // Verify D3 source gap remains accurately characterized in continuation-verifier.mjs
  const contVerSrc = fs.readFileSync(path.join(REPO_ROOT, 'calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs'), 'utf8');
  const spawnBlock = contVerSrc.match(/spawnSync\(process\.execPath,\s*args,\s*\{[\s\S]*?\}\)/)?.[0] ?? '';
  assert.ok(spawnBlock.length > 0);
  assert.equal(/\btimeout\s*:/.test(spawnBlock), false);

  TRACES.record({
    caseId: 'T10-fit-binding-limits-and-d3-audit',
    category: 'limits_and_fit_binding',
    targetScope: 'EXISTING_P13_R1_1_AND_EXISTING_FOLLOWUP_PARENT',
    expectedOutcome: 'pooled override rejected, invalid limit overrides rejected, stricter limit enforced, D3 unbounded spawnSync confirmed',
    observedOutcome: { pooledOverrideRejected: true, strictLimitEnforced: true, d3HasTimeout: false },
    continuationDecision: 'DENIED_ON_VIOLATION',
  });
});
