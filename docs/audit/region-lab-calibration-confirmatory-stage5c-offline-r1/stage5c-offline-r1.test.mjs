// Stage 5C R1 offline synthetic regression suite (13 tests: S5C-01..S5C-13).
// Uses synthetic fixtures and in-memory/disposable test doubles ONLY.
// Zero real broker launches, native loads, live predictions, or mutations to R1-R3/P12/P14/R1.4.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  REGISTERED_PRIMARY_SEEDS,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import { observeWindowsBrokerRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/parent-watchdog.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryPhysicalBatch,
  runWindowsSupervisedOfflineSlot,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import {
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/v6-host-adapter.mjs';
import { STAGE4_QUALIFICATION_PINS } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import { STAGE5_PINNED_V2_SOURCES } from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import { runOfflineRoleSpec } from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-offline-worker.mjs';
import {
  FORBIDDEN_LIVE_KEYS,
  STAGE5C_R1_STATUS,
  runStage5cOfflineSlot,
  runStage5cOfflineSlotForTestOnly,
  runStage5cVerifyOnly,
} from './stage5c-offline-runner.mjs';
import {
  STAGE5C_QUALIFICATION_GAPS,
  STAGE5C_QUALIFICATION_TRACE,
  validateWorkerOutcomeFrame,
} from './stage5c-offline-slot-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const P14_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14');
const EXEC_R3_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r3-p14');
const CONF_R3_DIR = path.join(
  ROOT,
  'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2-live/runs/confirmatory-r3'
);
const P14_SHA = crypto.createHash('sha256').update(fs.readFileSync(path.join(P14_DIR, 'packet.json'))).digest('hex');

const VALID_METRICS = Object.freeze({
  errorRate: 0,
  failures: 0,
  offered: 1400,
  p50Ms: 25.0,
  p95Ms: 48.0,
  successes: 1400,
  throughputRps: 7.4,
  unresolved: 0,
});

function makeFakeClock(startMs = 0) {
  let now = startMs;
  const baseEpoch = Date.parse('2026-12-30T08:00:00.000Z');
  return {
    nowMs: () => now,
    advance: ms => { now += ms; return now; },
    set: ms => { now = ms; return now; },
    isoNow: () => new Date(baseEpoch + Math.round(now)).toISOString(),
  };
}

function makeFakeScheduler(clock) {
  const timers = [];
  return {
    syntheticOnly: true,
    at(deadline, cb) {
      const entry = { deadline, cb, cancelled: false };
      timers.push(entry);
      return () => { entry.cancelled = true; };
    },
    fireDue() {
      const now = clock.nowMs();
      for (const t of [...timers]) {
        if (!t.cancelled && t.deadline <= now) {
          t.cancelled = true;
          t.cb();
        }
      }
    },
    countActive: () => timers.filter(t => !t.cancelled).length,
  };
}

function makeSyntheticReceipt(batches, extra = {}) {
  return {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetId: 'rl-sv-confirmatory-r1-p14',
    packetSha256: P14_SHA,
    authorized: true,
    authorizedBatches: batches,
    attemptsAuthorized: batches.length,
    authorizedOfflinePredictions: batches.some(b => b.startsWith('offline-')) ? 252 : 0,
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
    ...extra,
  };
}

function makeContinuation(fromBatch, toBatch, priorRes, extra = {}) {
  return {
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    packetId: 'rl-sv-confirmatory-r1-p14',
    packetSha256: P14_SHA,
    fromBatch,
    toBatch,
    templateOnly: false,
    authorized: true,
    ownerApproved: true,
    priorAttemptSha256: priorRes.attemptSha256,
    priorTranscriptSha256: priorRes.transcriptSha256,
    priorFinalizationSha256: priorRes.finalizationSha256,
    priorObserverAckSha256: priorRes.observerAckSha256,
    priorContinuationGrantSha256: priorRes.continuationGrantSha256,
    priorObservedPostAckMs: priorRes.observedPostAckElapsedMs,
    syntheticTestOnly: true,
    ...extra,
  };
}

function makeSyntheticFitSegment(unit) {
  const rows = [];
  for (let i = 0; i < 1005; i++) {
    const start = 20000 + i * 200;
    const hold = unit.family === 'C' ? 20.0 + (i % 2) * 0.01 : (i % 2 === 0 ? 10.0 : 30.0);
    const stub = 5.0 + (i % 2) * 0.005;
    const serviceEnd = start + hold;
    const stubEnd = serviceEnd + stub;
    rows.push({
      id: i,
      scheduledMs: start,
      targetMs: hold,
      stubTargetMs: 5,
      dispatchMs: start,
      serviceStartMs: start,
      serviceEndMs: serviceEnd,
      stubStartMs: serviceEnd,
      stubEndMs: stubEnd,
      appReleaseMs: stubEnd,
      terminalMs: stubEnd,
      outcome: 'SUCCESS',
    });
  }
  const body = {
    version: CONFIRMATORY_VERSION,
    cellId: unit.unitId,
    unitId: unit.unitId,
    phase: 'fit',
    family: unit.family,
    segment: unit.segment,
    warmupMs: 20000,
    measurementMs: 240000,
    drainMs: 5000,
    engineeringValid: true,
    failures: [],
    packetSha256: P14_SHA,
    rows,
  };
  return { ...body, captureHash: hash(body) };
}

function makeMinimalPhysicalOutcome(unit, store) {
  const isFit = unit.phase === 'fit';
  const col = isFit
    ? makeSyntheticFitSegment(unit)
    : (() => {
        const body = {
          version: CONFIRMATORY_VERSION,
          cellId: unit.unitId,
          unitId: unit.unitId,
          phase: 'heldout',
          family: unit.family,
          rho: unit.rhoNum,
          rep: unit.rep,
          packetSha256: P14_SHA,
          rows: [],
        };
        return { ...body, captureHash: hash(body) };
      })();
  return {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    maxMonitorGapMs: 450,
    workDurationMs: 1000,
    cleanupDurationMs: 200,
    timedOut: false,
    terminationError: 0,
    rootExited: true,
    jobEmptyVerified: true,
    minDuringAvailableMiB: 3200,
    exitCode: 0,
    signal: null,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    collection: col,
    stdoutWriter: null,
    monitorSamples: [],
  };
}

function makeBindingTargets() {
  return {
    qualifiedV6Dll: { path: 'C:\\fake\\v6.dll', sha256: QUALIFIED_V6_DLL_SHA256 },
    pinnedNodeExe: { path: 'C:\\fake\\node.exe', sha256: PINNED_NODE_SHA256 },
    brokerExecutable: { path: 'C:\\fake\\broker.exe', sha256: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256 },
    pinnedPowerHelper: { path: 'C:\\fake\\power.exe', sha256: PINNED_POWER_HELPER_SHA256 },
    protectedV2EngineSources: {
      files: [
        { path: 'C:\\fake\\scenario-v2.ts', sha256: STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.sha256 },
        { path: 'C:\\fake\\regional-engine-v2.ts', sha256: STAGE5_PINNED_V2_SOURCES.regionalEngineV2Ts.sha256 },
      ],
    },
  };
}

function makeFakeHashFile() {
  const map = new Map([
    ['C:\\fake\\v6.dll', QUALIFIED_V6_DLL_SHA256],
    ['C:\\fake\\node.exe', PINNED_NODE_SHA256],
    ['C:\\fake\\broker.exe', STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256],
    ['C:\\fake\\power.exe', PINNED_POWER_HELPER_SHA256],
    ['C:\\fake\\scenario-v2.ts', STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.sha256],
    ['C:\\fake\\regional-engine-v2.ts', STAGE5_PINNED_V2_SOURCES.regionalEngineV2Ts.sha256],
  ]);
  return async p => {
    const v = map.get(p);
    if (!v) throw new Error(`UNKNOWN_HASH_TARGET:${p}`);
    return v;
  };
}

function makeSyntheticBrokerTransport({
  clock,
  scheduler = null,
  fitHashesByTierFamily,
  stepMs = 10,
  mode = 'NORMAL', // 'NORMAL' | 'WORK_HANG' | 'CLEANUP_HANG' | 'BROKER_STILL_ALIVE' | 'BROKER_UNKNOWN_LIVENESS' | 'FINAL_VERIFY_FAIL' | 'PEAK_COMMIT_HIGH' | 'PEAK_COMMIT_FALSE' | 'OVERSIZE_FRAME'
  frameMutator = null,
  onRole = null,
}) {
  let alive = true;
  let lastToken = null;
  let workFrame = null;
  let verifyCount = 0;

  return {
    send: () => {},
    isBrokerAlive: () => (mode === 'BROKER_UNKNOWN_LIVENESS' ? undefined : alive),
    killBroker: () => {
      if (mode === 'BROKER_STILL_ALIVE') return false;
      alive = false;
      return true;
    },
    verifyBindings: async ({ token }) => {
      verifyCount += 1;
      if (mode === 'FINAL_VERIFY_FAIL' && verifyCount >= 2) {
        return { event: 'verify_bindings_result', token, verified: false };
      }
      return {
        event: 'verify_bindings_result',
        token,
        verified: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        nodeSha256: PINNED_NODE_SHA256,
        powerHelperSha256: PINNED_POWER_HELPER_SHA256,
      };
    },
    openSuspended: async ({ token, request }) => {
      lastToken = token;
      const entry = request.entry;
      const fitHash = fitHashesByTierFamily[`${entry.fitTier}|${entry.family}`];
      const invId = token.split('/')[0];
      const slotId = invId.includes('offline-2') ? 'offline-2' : 'offline-1';
      if (onRole) onRole(entry.roleKey);
      const baseRec = {
        format: OFFLINE_RECORD_FORMAT,
        version: CONFIRMATORY_VERSION,
        packetSha256: P14_SHA,
        slotId,
        invocationId: invId,
        fitHash,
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
        status: 'SUCCESS',
        errorCode: null,
        inputHash: hash({ syntheticInput: entry.roleKey, fitHash }),
        metrics: VALID_METRICS,
      };
      const record = { ...baseRec, recordHash: hash(baseRec) };
      let frameObj = {
        status: 'SUCCESS',
        roleKey: entry.roleKey,
        errorCode: null,
        inputHash: record.inputHash,
        metrics: record.metrics,
        record,
        compactBytes: Buffer.byteLength(JSON.stringify(record), 'utf8'),
        withinRecordCap: true,
      };
      if (frameMutator) frameObj = frameMutator(frameObj, entry, record);
      workFrame = mode === 'OVERSIZE_FRAME'
        ? JSON.stringify({ ...frameObj, pad: 'x'.repeat(2100000) })
        : JSON.stringify(frameObj);
      return {
        event: 'suspended_ready',
        token,
        assignedBeforeResume: true,
        killOnClose: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        limits: {
          flags: EXPECTED_V6_JOB_LIMITS.flags,
          killOnJobClose: true,
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          processCommitBytes: EXPECTED_V6_JOB_LIMITS.processCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
        },
      };
    },
    resume: async (token, recv) => {
      if (mode === 'WORK_HANG') {
        setImmediate(() => {
          clock.advance(45001);
          if (scheduler) scheduler.fireDue();
        });
        return { event: 'resume_ack', token, resumed: true };
      }
      clock.advance(stepMs);
      queueMicrotask(() => {
        recv({
          event: 'exit',
          token,
          exitCode: 0,
          signal: null,
          timedOut: false,
          terminationError: 0,
          frame: workFrame,
        });
      });
      return { event: 'resume_ack', token, resumed: true };
    },
    terminateTree: async token => ({ event: 'terminate_ack', token, requested: true }),
    snapshot: async token => {
      if (mode === 'CLEANUP_HANG') {
        clock.advance(30001);
        return {
          event: 'snapshot_result',
          token,
          hasExited: false,
          stdioClosed: false,
          nativeHandlesClosed: false,
          active: 1,
          pids: [1234],
          jobEmptyVerified: false,
          tempRemoved: false,
          peakJobCommitBytes: 100000000,
          peakCommitOk: true,
        };
      }
      const peakBytes = mode === 'PEAK_COMMIT_HIGH' ? 201326593 : 172593152;
      const peakOk = mode === 'PEAK_COMMIT_FALSE' ? false : peakBytes <= 201326592;
      return {
        event: 'snapshot_result',
        token,
        hasExited: true,
        stdioClosed: true,
        nativeHandlesClosed: true,
        active: 0,
        pids: [],
        jobEmptyVerified: true,
        tempRemoved: true,
        peakJobCommitBytes: peakBytes,
        peakCommitOk: peakOk,
      };
    },
    release: async token => ({
      event: 'release_ack',
      token,
      released: true,
      closedNativeHandles: false,
      deletedTempDir: false,
    }),
    shutdown: async token => {
      if (mode === 'BROKER_STILL_ALIVE') {
        setImmediate(() => {
          clock.advance(30001);
          if (scheduler) scheduler.fireDue();
        });
      } else if (mode !== 'BROKER_UNKNOWN_LIVENESS') {
        alive = false;
      }
      return { event: 'shutdown_ack', token, exiting: true };
    },
  };
}

let _cachedSeedDir = null;
let _cachedSeedMeta = null;

test.after(() => {
  if (_cachedSeedDir && fs.existsSync(_cachedSeedDir)) {
    fs.rmSync(_cachedSeedDir, { recursive: true, force: true });
    _cachedSeedDir = null;
  }
});

async function seedSyntheticPhysicalStudy(studyDir, { maxNewStudyBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes } = {}) {
  if (!_cachedSeedDir) {
    _cachedSeedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s5c-seedcache-'));
    const { design } = loadAndVerifyConfirmatoryDesign(ROOT);
    const phys = buildConfirmatoryPhysicalPlan(design);
    const pinFix = createSyntheticProtectedPinFixture({ studyDir: _cachedSeedDir });
    const seedStore = createConfirmatoryStore({
      studyDir: _cachedSeedDir,
      maxNewStudyBytes: CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
      allowCreate: true,
      collectionPinProvider: pinFix.collectionPinProvider,
    });
    const receipt = makeSyntheticReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
    const clock = makeFakeClock(0);
    const obs = createSyntheticTestObserver(clock);

    const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
    const fit1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: fit1Units, design, packetSha256: P14_SHA, receipt, store: seedStore,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      workerLauncher: u => makeMinimalPhysicalOutcome(u, seedStore),
      clock, invocationId: 'syn_fit1_0001', completionObserver: obs, isDryRunForTestOnly: true,
    });
    assert.equal(fit1.status, 'VERIFIED_COMPLETED');

    const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');
    const fit2 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-2', units: fit2Units, design, packetSha256: P14_SHA, receipt,
      continuationReceipt: makeContinuation('fit-1', 'fit-2', fit1),
      priorBatchEvidence: fit1, store: seedStore,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      workerLauncher: u => makeMinimalPhysicalOutcome(u, seedStore),
      clock, invocationId: 'syn_fit2_0001', completionObserver: obs, isDryRunForTestOnly: true,
    });
    assert.equal(fit2.status, 'VERIFIED_COMPLETED');

    const fits = seedStore.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: P14_SHA, isDryRunForTestOnly: true });
    const ablC = buildAblationFits(fits.fitSegmentsC, 'C');
    const ablV = buildAblationFits(fits.fitSegmentsV, 'V');
    const fitHashesByTierFamily = {
      'fit-1x-seg1|C': ablC.fit1x.fitHash,
      'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
      'fit-4x-pooled|C': ablC.fit4x.fitHash,
      'fit-1x-seg1|V': ablV.fit1x.fitHash,
      'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
      'fit-4x-pooled|V': ablV.fit4x.fitHash,
    };
    const fitsByTierFamily = {
      'fit-1x-seg1|C': ablC.fit1x,
      'fit-2x-seg1-2|C': ablC.fit2x,
      'fit-4x-pooled|C': ablC.fit4x,
      'fit-1x-seg1|V': ablV.fit1x,
      'fit-2x-seg1-2|V': ablV.fit2x,
      'fit-4x-pooled|V': ablV.fit4x,
    };
    _cachedSeedMeta = { design, phys, receipt, fit2, ablC, ablV, fitHashesByTierFamily, fitsByTierFamily };
  }

  fs.cpSync(_cachedSeedDir, studyDir, { recursive: true });
  const pinFix = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({
    studyDir,
    maxNewStudyBytes,
    allowCreate: false,
    collectionPinProvider: pinFix.collectionPinProvider,
  });
  const { design, phys, receipt, fit2, ablC, ablV, fitHashesByTierFamily, fitsByTierFamily } = _cachedSeedMeta;
  const clock = makeFakeClock(10000);
  const obs = createSyntheticTestObserver(clock);
  let prev = fit2;
  let lastPlanId = null;
  for (const ho of ['heldout-1', 'heldout-2', 'heldout-3']) {
    const hoUnits = phys.heldoutUnits.filter(u => u.batchId === ho).map(u => ({
      ...u,
      rateRps: (u.rhoNum * 1000) / (u.family === 'C' ? ablC.fit4x.totalMeanMs : ablV.fit4x.totalMeanMs),
    }));
    const res = runConfirmatoryPhysicalBatch({
      batchId: ho, units: hoUnits, design,
      lockedFitC: ablC.fit4x, lockedFitV: ablV.fit4x,
      packetSha256: P14_SHA, receipt,
      continuationReceipt: makeContinuation(prev.batchId, ho, prev),
      priorBatchEvidence: prev, store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      workerLauncher: u => makeMinimalPhysicalOutcome(u, store),
      clock, invocationId: `syn_${ho.replace('-', '')}_0001`, completionObserver: obs, isDryRunForTestOnly: true,
    });
    assert.equal(res.status, 'VERIFIED_COMPLETED', `${ho} failed: ${res.error}`);
    lastPlanId = res.planIdentityHash;
    prev = res;
  }
  return { design, store, receipt, heldout3: prev, ablC, ablV, fitHashesByTierFamily, fitsByTierFamily, planIdentityHash: lastPlanId };
}

function makeTempStudyDir(prefix = 'sf-s5c-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function snapshotDirState(dir) {
  const entries = [];
  function walk(cur, rel) {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(cur, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        entries.push(`D:${r}`);
        walk(full, r);
      } else {
        const st = fs.statSync(full);
        entries.push(`F:${r}:${st.size}:${st.mtimeMs}`);
      }
    }
  }
  walk(dir, '');
  return entries;
}

test('S5C-01: inactive gates, forbidden live keys, frozen R1.4 guard trace, and read-only verify-only', async () => {
  assert.equal(STAGE5C_R1_STATUS.active, false);
  assert.equal(STAGE5C_R1_STATUS.liveExecutionAuthorized, false);
  assert.equal(STAGE5C_R1_STATUS.qualificationGapsOpen, true);
  assert.equal(STAGE5C_QUALIFICATION_GAPS.length, 4);
  assert.ok(STAGE5C_QUALIFICATION_TRACE['runner.mjs:2114-2118'].guard === 'LIVE_WIN32_BROKER_UNQUALIFIED');
  assert.ok(STAGE5C_QUALIFICATION_TRACE['runner.mjs:1717'].guard === 'R12_LIVE_OFFLINE_DISABLED');

  // Verify frozen R1.4 guards still fire unmodified (no edits, no dry-run impersonation).
  await assert.rejects(
    () => runWindowsSupervisedOfflineSlot({ port: null, scheduler: null, slotId: 'offline-1', isDryRunForTestOnly: false }),
    /LIVE_WIN32_BROKER_UNQUALIFIED/
  );
  assert.throws(
    () => observeWindowsBrokerRole({ port: { syntheticOnly: false }, scheduler: null, clock: null, request: { token: 't' }, allowSyntheticForTestOnly: false }),
    /LIVE_WIN32_BROKER_UNQUALIFIED/
  );

  // Reject every forbidden synthetic injection key on live entrypoint.
  for (const key of FORBIDDEN_LIVE_KEYS) {
    await assert.rejects(
      () => runStage5cOfflineSlot({ batchId: 'offline-1', [key]: true }),
      new RegExp(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`)
    );
  }

  // Live entrypoint rejects non-offline batch IDs before receipt checks.
  await assert.rejects(
    () => runStage5cOfflineSlot({ batchId: 'fit-1' }),
    /STAGE5C_OFFLINE_BATCH_ID_INVALID:fit-1/
  );

  // Live entrypoint against P14 (Stage 5B authorized only fit-1..heldout-2, never offline-1).
  await assert.rejects(
    () => runStage5cOfflineSlot({ batchId: 'offline-1' }),
    /RECEIPT_NOT_AUTHORIZED|BATCH_NOT_AUTHORIZED:offline-1/
  );

  // Live entrypoint with authorized synthetic-dir receipt still hits STAGE5C_R1_RUNNER_INACTIVE_EXECUTION_DISABLED.
  const tmpP14 = makeTempStudyDir('sf-s5c-p14-');
  try {
    fs.cpSync(P14_DIR, tmpP14, { recursive: true });
    const appPath = path.join(tmpP14, 'approval.confirmatory.json');
    const app = JSON.parse(fs.readFileSync(appPath, 'utf8'));
    app.authorized = true;
    app.authorizedBatches = ['offline-1'];
    app.attemptsAuthorized = 1;
    app.authorizedOfflinePredictions = 252;
    fs.writeFileSync(appPath, JSON.stringify(app, null, 2));
    const c1Path = path.join(tmpP14, 'continuation.heldout-3-to-offline.json');
    const c1 = JSON.parse(fs.readFileSync(c1Path, 'utf8'));
    const prior = {
      batchId: 'heldout-3',
      attemptSha256: 'a'.repeat(64),
      transcriptSha256: 'b'.repeat(64),
      finalizationSha256: 'c'.repeat(64),
      observerAckSha256: 'd'.repeat(64),
      continuationGrantSha256: 'e'.repeat(64),
      observedPostAckMs: 12,
    };
    Object.assign(c1, {
      templateOnly: false,
      authorized: true,
      ownerApproved: true,
      priorAttemptSha256: prior.attemptSha256,
      priorTranscriptSha256: prior.transcriptSha256,
      priorFinalizationSha256: prior.finalizationSha256,
      priorObserverAckSha256: prior.observerAckSha256,
      priorContinuationGrantSha256: prior.continuationGrantSha256,
      priorObservedPostAckMs: prior.observedPostAckMs,
    });
    fs.writeFileSync(c1Path, JSON.stringify(c1, null, 2));
    const priorPath = path.join(tmpP14, 'prior-ho3.json');
    fs.writeFileSync(priorPath, JSON.stringify(prior, null, 2));
    await assert.rejects(
      () => runStage5cOfflineSlot({ batchId: 'offline-1', p14Dir: tmpP14, priorEvidencePath: priorPath }),
      /STAGE5C_R1_RUNNER_INACTIVE_EXECUTION_DISABLED/
    );
  } finally {
    fs.rmSync(tmpP14, { recursive: true, force: true });
  }

  // Read-only verify-only leaves P14 completely untouched.
  const before = snapshotDirState(P14_DIR);
  const vo = runStage5cVerifyOnly({ repoRoot: ROOT, p14Dir: P14_DIR });
  const after = snapshotDirState(P14_DIR);
  assert.deepEqual(after, before);
  assert.equal(vo.runnerActive, false);
  assert.equal(vo.liveExecutionAuthorized, false);
  assert.equal(vo.qualificationGapsOpen, true);
  assert.equal(vo.livePathExecutes, false);
  assert.equal(vo.pinnedFilesVerified, 43);
});

test('S5C-02: inactive, mismatched, wrong-packet, auto-retry receipts fail closed at preflight', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    let brokerCalls = 0;
    const baseRun = (receipt, cont) => runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt,
      continuationReceipt: cont,
      priorBatchEvidence: seeded.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt }),
        store: seeded.store,
        clock: makeFakeClock(0),
        scheduler: makeFakeScheduler(makeFakeClock(0)),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { brokerCalls++; return makeSyntheticBrokerTransport({ clock: makeFakeClock(0), fitHashesByTierFamily: seeded.fitHashesByTierFamily }); },
        invocationId: `syn_neg_${crypto.randomBytes(4).toString('hex')}`,
      },
    });

    await assert.rejects(() => baseRun(makeSyntheticReceipt(['offline-1'], { authorized: false }), makeContinuation('heldout-3', 'offline-1', seeded.heldout3)), /RECEIPT_NOT_AUTHORIZED/);
    await assert.rejects(() => baseRun(makeSyntheticReceipt(['offline-1'], { packetSha256: '0'.repeat(64) }), makeContinuation('heldout-3', 'offline-1', seeded.heldout3)), /RECEIPT_PACKET_MISMATCH/);
    await assert.rejects(() => baseRun(makeSyntheticReceipt(['offline-1'], { automaticRetry: true }), makeContinuation('heldout-3', 'offline-1', seeded.heldout3)), /AUTO_RETRY_FORBIDDEN/);
    await assert.rejects(() => baseRun(makeSyntheticReceipt(['offline-1']), makeContinuation('heldout-3', 'offline-1', seeded.heldout3, { templateOnly: true })), /CONTINUATION_IS_TEMPLATE/);
    await assert.rejects(() => baseRun(makeSyntheticReceipt(['offline-1']), makeContinuation('heldout-3', 'offline-1', seeded.heldout3, { priorContinuationGrantSha256: 'f'.repeat(64) })), /CONTINUATION_GRANT_HASH_MISMATCH/);
    assert.equal(brokerCalls, 0);
    assert.equal(fs.existsSync(path.join(studyDir, 'attempts', 'attempt.offline-1.json')), false);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-03: premature offline-2 before offline-1 completion fails closed without consuming attempt', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    const clock = makeFakeClock(0);
    const scheduler = makeFakeScheduler(clock);
    const res = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-2',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('offline-1', 'offline-2', seeded.heldout3),
      priorBatchEvidence: { ...seeded.heldout3, batchId: 'offline-1' },
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock,
        scheduler,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_off2_premature',
      },
    });
    assert.equal(res.ok, false);
    assert.equal(res.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.equal(res.slotResult.attemptConsumed, false);
    assert.match(res.slotResult.error, /PREDECESSOR_ATTEMPT_MISSING_ON_DISK:offline-1/);
    assert.equal(fs.existsSync(path.join(studyDir, 'attempts', 'attempt.offline-2.json')), false);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-04: altered fits, adapter binding mismatch, altered offlinePlan, and stale planIdentityHash rejected', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    const attempt = async overrides => {
      const clock = makeFakeClock(0);
      return runStage5cOfflineSlotForTestOnly({
        allowSyntheticForTestOnly: true,
        batchId: 'offline-1',
        studyDir,
        design: seeded.design,
        receipt: seeded.receipt,
        continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
        priorBatchEvidence: seeded.heldout3,
        ...overrides.top,
        deps: {
          verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
          store: seeded.store,
          clock,
          scheduler: makeFakeScheduler(clock),
          fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
          bindingTargets: makeBindingTargets(),
          hashFile: makeFakeHashFile(),
          brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
          invocationId: `syn_fit_${crypto.randomBytes(4).toString('hex')}`,
          ...overrides.deps,
        },
      });
    };

    const badFitC = { ...seeded.ablC.fit4x, meanMs: seeded.ablC.fit4x.meanMs + 1 };
    const { fitHash: _ig, ...badFitBody } = badFitC;
    const tamperedFitC = { ...badFitBody, fitHash: hash(badFitBody) };
    const r1 = await attempt({ top: { lockedFitC: tamperedFitC } });
    assert.equal(r1.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(r1.slotResult.error, /PREFLIGHT_RUNNER_FIT_DISK_MISMATCH:fit-4x-pooled\|C/);

    const r2 = await attempt({ top: { ablationFitHashes: { 'fit-1x-seg1|C': '0'.repeat(64) } } });
    assert.equal(r2.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(r2.slotResult.error, /PREFLIGHT_RUNNER_FIT_DISK_MISMATCH:fit-1x-seg1\|C/);

    const r3 = await attempt({ top: { ablationFitHashes: { 'fit-4x-pooled|C': '0'.repeat(64) } } });
    assert.equal(r3.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(r3.slotResult.error, /ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN/);

    const r4 = await attempt({ deps: { fitBindingProvider: () => ({ fitHashesByTierFamily: { ...seeded.fitHashesByTierFamily, 'fit-2x-seg1-2|V': 'f'.repeat(64) } }) } });
    assert.equal(r4.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(r4.slotResult.error, /PREFLIGHT_ADAPTER_FIT_MISMATCH:fit-2x-seg1-2\|V/);

    const badPlan = buildConfirmatoryOfflinePlan(seeded.design);
    const alteredPlan = { ...badPlan, planHash: '0'.repeat(64) };
    const r5 = await attempt({ top: { offlinePlan: alteredPlan } });
    assert.equal(r5.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(r5.slotResult.error, /OFFLINE_PLAN_HASH_MISMATCH/);

    const r6 = await attempt({ top: { expectedPlanIdentityHash: '1'.repeat(64) } });
    assert.equal(r6.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(r6.slotResult.error, /ADMISSION_STALE_FIT_OR_PLAN_CHANGED:planIdentity/);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-05: clean full 252/252 offline-1 run verifies exact split, zero duplicates, clean lock, and pending verdict', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    const clock = makeFakeClock(0);
    const scheduler = makeFakeScheduler(clock);
    const dispatched = [];
    const res = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
      priorBatchEvidence: seeded.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock,
        scheduler,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({
          clock,
          scheduler,
          fitHashesByTierFamily: seeded.fitHashesByTierFamily,
          stepMs: 10,
          onRole: rk => dispatched.push(rk),
        }),
        invocationId: 'syn_offline-1_full',
      },
    });
    assert.equal(res.ok, true, res.slotResult.error);
    assert.equal(res.syntheticTestOnly, true);
    assert.equal(res.liveQualified, false);
    assert.equal(res.slotResult.processedCount, 252);
    assert.equal(res.slotResult.skippedCount, 0);
    assert.equal(res.slotResult.persistedTotalCount, 252);
    assert.equal(res.slotResult.persistedSuccessCount, 252);
    assert.equal(res.slotResult.unresolvedInterruptedCount, 0);
    assert.equal(res.slotResult.missingRoleCount, 0);
    assert.equal(res.slotResult.all252OutcomesRetained, true);
    assert.equal(res.slotResult.all252Succeeded, true);
    assert.equal(res.slotResult.studyLockRetained, false);
    assert.equal(res.slotResult.eligibleForContinuation, true);
    assert.equal(res.slotResult.confirmatoryNumericalAccepted, false);
    assert.equal(res.slotResult.releaseAccepted, false);
    assert.equal(res.slotResult.productionCalibrated, false);
    assert.equal(new Set(dispatched).size, 252);
    assert.equal(fs.readdirSync(path.join(studyDir, 'admitted')).length, 0);
    assert.equal(res.proposal.authorized, false);
    assert.equal(res.proposal.ownerApproved, false);
    assert.equal(res.proposal.templateOnly, true);
    assert.equal(res.proposal.toBatch, 'offline-2');
    assert.equal(seeded.store.hasStudyLock(), false);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-06: partial offline-1 (time reserve stop at 126/252) + offline-2 restart completes exact 252/252', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    const clock1 = makeFakeClock(0);
    const sched1 = makeFakeScheduler(clock1);
    const run1Dispatched = [];
    const r1 = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
      priorBatchEvidence: seeded.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock1,
        scheduler: sched1,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({
          clock: clock1,
          scheduler: sched1,
          fitHashesByTierFamily: seeded.fitHashesByTierFamily,
          stepMs: 1786, // ~126 roles fit before 225,000 ms (300 s - 75 s reserve)
          onRole: rk => run1Dispatched.push(rk),
        }),
        invocationId: 'syn_offline-1_part',
      },
    });
    assert.equal(r1.ok, true, r1.slotResult.error);
    assert.equal(r1.slotResult.stopReason, 'INSUFFICIENT_TIME_RESERVE');
    assert.equal(r1.slotResult.slotCleanPartialInvocation, true);
    assert.equal(r1.slotResult.all252OutcomesRetained, false);
    assert.ok(r1.slotResult.processedCount >= 120 && r1.slotResult.processedCount <= 130);

    const clock2 = makeFakeClock(0);
    const sched2 = makeFakeScheduler(clock2);
    const run2Dispatched = [];
    const r2 = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-2',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('offline-1', 'offline-2', r1.slotResult),
      priorBatchEvidence: { ...r1.slotResult, batchId: 'offline-1' },
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock2,
        scheduler: sched2,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({
          clock: clock2,
          scheduler: sched2,
          fitHashesByTierFamily: seeded.fitHashesByTierFamily,
          stepMs: 10,
          onRole: rk => run2Dispatched.push(rk),
        }),
        invocationId: 'syn_offline-2_rest',
      },
    });
    assert.equal(r2.ok, true, r2.slotResult.error);
    assert.equal(r2.slotResult.skippedCount, r1.slotResult.processedCount);
    assert.equal(r2.slotResult.processedCount, 252 - r1.slotResult.processedCount);
    assert.equal(r2.slotResult.persistedTotalCount, 252);
    assert.equal(r2.slotResult.all252OutcomesRetained, true);
    assert.equal(r2.slotResult.all252Succeeded, true);
    assert.equal(run1Dispatched.filter(k => run2Dispatched.includes(k)).length, 0);
    assert.equal(r2.proposal.format, 'RL_SV_CONFIRMATORY_FINAL_EVAL_PROPOSAL_R1');
    assert.equal(r2.proposal.authorized, false);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-07: missing/tampered prior record caught at offline-2 preflight & mid-invocation mutation caught at reconciliation', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    const clock1 = makeFakeClock(0);
    const sched1 = makeFakeScheduler(clock1);
    const r1 = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
      priorBatchEvidence: seeded.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock1,
        scheduler: sched1,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clock1, scheduler: sched1, fitHashesByTierFamily: seeded.fitHashesByTierFamily, stepMs: 1800 }),
        invocationId: 'syn_offline-1_mut',
      },
    });
    assert.equal(r1.ok, true);

    // Tamper by deleting one persisted offline-1 record -> offline-2 preflight rejects.
    const recDir = path.join(studyDir, 'records');
    const files = fs.readdirSync(recDir).sort();
    const savedPath = path.join(recDir, files[0]);
    const savedContent = fs.readFileSync(savedPath);
    fs.unlinkSync(savedPath);

    const clock2 = makeFakeClock(0);
    const rBad = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-2',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('offline-1', 'offline-2', r1.slotResult),
      priorBatchEvidence: { ...r1.slotResult, batchId: 'offline-1' },
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock2,
        scheduler: makeFakeScheduler(clock2),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_offline-2_miss',
      },
    });
    assert.equal(rBad.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.equal(rBad.slotResult.attemptConsumed, false);
    assert.match(rBad.slotResult.error, /PRIOR_TRANSCRIPT_ROLE_SET_MISMATCH|PRIOR_STORE_RECORDS_HASH_MISMATCH/);

    // Restore record, then delete it mid-invocation during offline-2 -> final reconciliation catches tamper.
    fs.writeFileSync(savedPath, savedContent);
    const clock3 = makeFakeClock(0);
    const sched3 = makeFakeScheduler(clock3);
    let deletedMidRun = false;
    const rMid = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-2',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('offline-1', 'offline-2', r1.slotResult),
      priorBatchEvidence: { ...r1.slotResult, batchId: 'offline-1' },
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock3,
        scheduler: sched3,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({
          clock: clock3,
          scheduler: sched3,
          fitHashesByTierFamily: seeded.fitHashesByTierFamily,
          stepMs: 10,
          onRole: () => {
            if (!deletedMidRun) {
              deletedMidRun = true;
              fs.unlinkSync(savedPath);
            }
          },
        }),
        invocationId: 'syn_offline-2_mid',
      },
    });
    assert.equal(rMid.ok, false);
    assert.equal(rMid.slotResult.eligibleForContinuation, false);
    assert.equal(rMid.slotResult.studyCompletionState, 'INCOMPLETE_RETAINED_SUBSET_TAMPERED');
    assert.match(rMid.slotResult.error, /RETAINED_SUBSET_MUTATED_MID_INVOCATION/);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-08: unresolved interrupted admitted role is never auto-retried and duplicate slot attempt is blocked', async () => {
  const studyDir = makeTempStudyDir();
  try {
    const seeded = await seedSyntheticPhysicalStudy(studyDir);
    const clock1 = makeFakeClock(0);
    const sched1 = makeFakeScheduler(clock1);
    const r1 = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
      priorBatchEvidence: seeded.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock1,
        scheduler: sched1,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clock1, scheduler: sched1, fitHashesByTierFamily: seeded.fitHashesByTierFamily, stepMs: 2000 }),
        invocationId: 'syn_offline-1_adm',
      },
    });
    assert.equal(r1.ok, true);

    // Blocked retry on already-consumed offline-1: runner rejects without consuming & store rejects atomic re-consumption.
    const rRetry = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
      priorBatchEvidence: seeded.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: makeFakeClock(0),
        scheduler: makeFakeScheduler(makeFakeClock(0)),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_RETRY'); },
        invocationId: 'syn_offline-1_retry',
      },
    });
    assert.equal(rRetry.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.equal(rRetry.slotResult.attemptConsumed, false);
    assert.match(rRetry.slotResult.error, /FRESH_OFFLINE_1_HAS_UNSUPPORTED_RECORDS|RECORD_SLOT_ID_UNEXPECTED/);
    assert.throws(
      () => seeded.store.consumeUnitAttemptAtomic('offline-1', {
        invocationId: 'syn_offline-1_retry2',
        packetSha256: P14_SHA,
        receiptSha256: '0'.repeat(64),
        startedAt: '2026-12-30T08:00:00.000Z',
        executionMode: 'SYNTHETIC_DRY_RUN',
      }),
      /UNIT_ATTEMPT_ALREADY_CONSUMED:offline-1/
    );

    // Plant one unresolved admitted marker for an unprocessed role.
    const plan = buildConfirmatoryOfflinePlan(seeded.design);
    const nextRole = plan.batches.flatMap(b => b.records).find(e => !r1.slotResult.processedRoleKeys.includes(e.roleKey));
    seeded.store.writeAdmittedRoleMarker(nextRole.roleKey, { slotId: 'offline-1', invocationId: 'syn_offline-1_adm', packetSha256: P14_SHA });

    const clock2 = makeFakeClock(0);
    const sched2 = makeFakeScheduler(clock2);
    const run2Roles = [];
    const r2 = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-2',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('offline-1', 'offline-2', r1.slotResult),
      priorBatchEvidence: { ...r1.slotResult, batchId: 'offline-1' },
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock: clock2,
        scheduler: sched2,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({
          clock: clock2,
          scheduler: sched2,
          fitHashesByTierFamily: seeded.fitHashesByTierFamily,
          stepMs: 10,
          onRole: rk => run2Roles.push(rk),
        }),
        invocationId: 'syn_offline-2_unr',
      },
    });
    assert.equal(r2.ok, true);
    assert.equal(run2Roles.includes(nextRole.roleKey), false);
    assert.equal(r2.slotResult.unresolvedSkippedCount, 1);
    assert.equal(r2.slotResult.unresolvedInterruptedCount, 1);
    assert.equal(r2.slotResult.all252OutcomesRetained, false);
    assert.equal(r2.slotResult.studyCompletionState, 'INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED');
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-09: engine wall timeout, slot deadline lock retention, and preflight reserve exhaustion', async () => {
  const studyDirA = makeTempStudyDir();
  const studyDirB = makeTempStudyDir();
  try {
    const seededA = await seedSyntheticPhysicalStudy(studyDirA);
    // Preflight reserve exhaustion (< 75 s remaining) -> REJECTED_PREFLIGHT, attempt NOT consumed.
    const lateClock = makeFakeClock(0);
    const rReserve = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirA,
      design: seededA.design,
      receipt: seededA.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededA.heldout3),
      priorBatchEvidence: seededA.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededA.receipt }),
        store: seededA.store,
        hostProbe: () => {
          lateClock.advance(230000);
          return { availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' };
        },
        clock: lateClock,
        scheduler: makeFakeScheduler(lateClock),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededA.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_off1_res_low',
      },
    });
    assert.equal(rReserve.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.equal(rReserve.slotResult.attemptConsumed, false);
    assert.match(rReserve.slotResult.error, /ROLE_RESERVE_EXHAUSTED|SLOT_PREFLIGHT_RESERVE_EXHAUSTED/);

    // Engine wall hang (> 45 s) -> ENGINE_WALL_EXCEEDED, continuation blocked.
    const clockA = makeFakeClock(0);
    const schedA = makeFakeScheduler(clockA);
    const rHang = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirA,
      design: seededA.design,
      receipt: seededA.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededA.heldout3),
      priorBatchEvidence: seededA.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededA.receipt }),
        store: seededA.store,
        clock: clockA,
        scheduler: schedA,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededA.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clockA, scheduler: schedA, fitHashesByTierFamily: seededA.fitHashesByTierFamily, mode: 'WORK_HANG' }),
        invocationId: 'syn_off1_whang',
      },
    });
    assert.equal(rHang.ok, false);
    assert.equal(rHang.slotResult.eligibleForContinuation, false);
    assert.match(rHang.slotResult.error, /ENGINE_WALL_EXCEEDED/);

    // Slot deadline exceeded mid-run -> FAILED, studyLockRetained: true.
    const seededB = await seedSyntheticPhysicalStudy(studyDirB);
    const clockB = makeFakeClock(0);
    const schedB = makeFakeScheduler(clockB);
    const rSlot = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirB,
      design: seededB.design,
      receipt: seededB.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededB.heldout3),
      priorBatchEvidence: seededB.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededB.receipt }),
        store: seededB.store,
        clock: clockB,
        scheduler: schedB,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededB.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clockB, scheduler: schedB, fitHashesByTierFamily: seededB.fitHashesByTierFamily, stepMs: 300001 }),
        invocationId: 'syn_off1_slotdl',
      },
    });
    assert.equal(rSlot.ok, false);
    assert.equal(rSlot.slotResult.eligibleForContinuation, false);
    assert.equal(rSlot.slotResult.studyLockRetained, true);
    assert.equal(seededB.store.hasStudyLock(), true);
  } finally {
    fs.rmSync(studyDirA, { recursive: true, force: true });
    fs.rmSync(studyDirB, { recursive: true, force: true });
  }
});

test('S5C-10: cleanup uncertainty, broker liveness, final verify fail, and peak commit >192 MiB fail closed retaining lock', async () => {
  const cases = [
    ['CLEANUP_HANG', /CLEANUP_DEADLINE_EXCEEDED|CLEANUP_UNCERTAIN/],
    ['BROKER_STILL_ALIVE', /BROKER_STILL_ALIVE_AFTER_RELEASE|BROKER_TERMINATION_UNVERIFIED/],
    ['BROKER_UNKNOWN_LIVENESS', /BROKER_LIVENESS_UNVERIFIED|BROKER_TERMINATION_UNVERIFIED/],
    ['FINAL_VERIFY_FAIL', /FINAL_BINDING_FAILED/],
    ['PEAK_COMMIT_HIGH', /CLEANUP_UNCERTAIN|CLEANUP_INCOMPLETE|CLEANUP_DEADLINE_EXCEEDED|CLEANUP_PEAK_COMMIT_INVALID|CLEANUP_HANDLES_OR_TREE_OPEN/],
    ['PEAK_COMMIT_FALSE', /CLEANUP_UNCERTAIN|CLEANUP_INCOMPLETE|CLEANUP_DEADLINE_EXCEEDED|CLEANUP_PEAK_COMMIT_INVALID|CLEANUP_HANDLES_OR_TREE_OPEN/],
  ];
  for (const [mode, pat] of cases) {
    const studyDir = makeTempStudyDir(`sf-s5c-c-${mode}-`);
    try {
      const seeded = await seedSyntheticPhysicalStudy(studyDir);
      const clock = makeFakeClock(0);
      const sched = makeFakeScheduler(clock);
      const res = await runStage5cOfflineSlotForTestOnly({
        allowSyntheticForTestOnly: true,
        batchId: 'offline-1',
        studyDir,
        design: seeded.design,
        receipt: seeded.receipt,
        continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
        priorBatchEvidence: seeded.heldout3,
        deps: {
          verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
          store: seeded.store,
          clock,
          scheduler: sched,
          fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
          bindingTargets: makeBindingTargets(),
          hashFile: makeFakeHashFile(),
          brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock, scheduler: sched, fitHashesByTierFamily: seeded.fitHashesByTierFamily, mode }),
          invocationId: `syn_c_${mode.toLowerCase().slice(0, 12)}`,
        },
      });
      assert.equal(res.ok, false, `${mode} unexpectedly passed`);
      assert.equal(res.slotResult.eligibleForContinuation, false, `${mode} allowed continuation`);
      assert.equal(res.slotResult.studyLockRetained, true, `${mode} released study lock`);
      assert.equal(seeded.store.hasStudyLock(), true, `${mode} lock file missing`);
      assert.match(String(res.slotResult.error), pat, `${mode} unexpected error: ${res.slotResult.error}`);
    } finally {
      fs.rmSync(studyDir, { recursive: true, force: true });
    }
  }
});

test('S5C-11: storage exhaustion, oversized frame, low RAM during slot, and AC offline fail closed', async () => {
  const studyDirA = makeTempStudyDir();
  const studyDirAc = makeTempStudyDir();
  const studyDirB = makeTempStudyDir();
  try {
    const seededA = await seedSyntheticPhysicalStudy(studyDirA);
    // Low host RAM preflight
    const rRam = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirA,
      design: seededA.design,
      receipt: seededA.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededA.heldout3),
      priorBatchEvidence: seededA.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededA.receipt }),
        store: seededA.store,
        hostProbe: () => ({ availableMiB: 1800, logicalCpus: 8, acStatus: 'Online' }),
        clock: makeFakeClock(0),
        scheduler: makeFakeScheduler(makeFakeClock(0)),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededA.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_low_ram_pre',
      },
    });
    assert.equal(rRam.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.match(rRam.slotResult.error, /PRELAUNCH_RAM_BELOW_2048/);

    // During-slot RAM drop < 1536 MiB fails closed.
    const clockA = makeFakeClock(0);
    const schedA = makeFakeScheduler(clockA);
    let sampleCall = 0;
    const rDur = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirA,
      design: seededA.design,
      receipt: seededA.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededA.heldout3),
      priorBatchEvidence: seededA.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededA.receipt }),
        store: seededA.store,
        duringHostSample: () => (++sampleCall === 1 ? { tMs: 0, freeMiB: 2500, acStatus: 'Online' } : { tMs: 400, freeMiB: 1200, acStatus: 'Online' }),
        clock: clockA,
        scheduler: schedA,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededA.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clockA, scheduler: schedA, fitHashesByTierFamily: seededA.fitHashesByTierFamily }),
        invocationId: 'syn_dur_ram_low',
      },
    });
    assert.equal(rDur.ok, false);
    assert.match(rDur.slotResult.error, /DURING_RAM_BELOW_1536/);

    // During-slot AC offline fails closed (fresh studyDirAc).
    const seededAc = await seedSyntheticPhysicalStudy(studyDirAc);
    const clockAc = makeFakeClock(0);
    const schedAc = makeFakeScheduler(clockAc);
    const rAc = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirAc,
      design: seededAc.design,
      receipt: seededAc.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededAc.heldout3),
      priorBatchEvidence: seededAc.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededAc.receipt }),
        store: seededAc.store,
        duringHostSample: () => ({ tMs: 0, freeMiB: 2500, acStatus: 'Offline' }),
        clock: clockAc,
        scheduler: schedAc,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededAc.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clockAc, scheduler: schedAc, fitHashesByTierFamily: seededAc.fitHashesByTierFamily }),
        invocationId: 'syn_dur_ac_off',
      },
    });
    assert.equal(rAc.ok, false);
    assert.match(rAc.slotResult.error, /DURING_AC_POWER_NOT_ONLINE/);

    // Preflight storage exhaustion -> REJECTED_PREFLIGHT without consuming attempt.
    const seededB = await seedSyntheticPhysicalStudy(studyDirB);
    const nearFullStore = {
      ...seededB.store,
      getEffectiveChargedBytes: () => 65000000,
    };
    const rCap = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirB,
      design: seededB.design,
      receipt: seededB.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededB.heldout3),
      priorBatchEvidence: seededB.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededB.receipt }),
        store: nearFullStore,
        clock: makeFakeClock(0),
        scheduler: makeFakeScheduler(makeFakeClock(0)),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededB.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_storage_cap',
      },
    });
    assert.equal(rCap.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.equal(rCap.slotResult.attemptConsumed, false);
    assert.match(rCap.slotResult.error, /STORAGE_REMAINING_STUDY_CAP_EXCEEDED/);

    // Oversized worker frame (> 2 MiB) fails closed.
    const clockB = makeFakeClock(0);
    const schedB = makeFakeScheduler(clockB);
    const rOversize = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: studyDirB,
      design: seededB.design,
      receipt: seededB.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededB.heldout3),
      priorBatchEvidence: seededB.heldout3,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededB.receipt }),
        store: seededB.store,
        clock: clockB,
        scheduler: schedB,
        fitBindingProvider: () => ({ fitHashesByTierFamily: seededB.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clockB, scheduler: schedB, fitHashesByTierFamily: seededB.fitHashesByTierFamily, mode: 'OVERSIZE_FRAME' }),
        invocationId: 'syn_oversize_frm',
      },
    });
    assert.equal(rOversize.ok, false);
    assert.equal(rOversize.slotResult.eligibleForContinuation, false);
  } finally {
    fs.rmSync(studyDirA, { recursive: true, force: true });
    fs.rmSync(studyDirAc, { recursive: true, force: true });
    fs.rmSync(studyDirB, { recursive: true, force: true });
  }
});

test('S5C-12: worker frame validation & synthetic stage5-offline-worker PRODUCER_METRICS_INVALID contract', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(ROOT);
  const plan = buildConfirmatoryOfflinePlan(design);
  const entry = plan.batches[0].records[0];
  const fitHash = 'a'.repeat(64);
  const anchorHash = 'a'.repeat(64);

  // Synthetic binding for runOfflineRoleSpec (zero live engine call).
  const fakeFitBody = {
    version: CONFIRMATORY_VERSION,
    family: 'C',
    fitTier: 'fit-4x-pooled',
    segmentIds: ['fit/C/1', 'fit/C/2', 'fit/C/3', 'fit/C/4'],
    sourceCaptureHashes: ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64), '4'.repeat(64)],
    sampleCount: 4800,
    meanMs: 20,
    sdMs: 0.05,
    cv: 0.05 / 20,
    stubMeanMs: 5,
    stubSdMs: 0.01,
    stubCv: 0.01 / 5,
    totalMeanMs: 25,
    observedHoldMeanMs: 20,
    isPrimaryFit: true,
    lockedBeforeHeldout: true,
  };
  const fakeFit = { ...fakeFitBody, fitHash: hash(fakeFitBody) };
  const workerRes = runOfflineRoleSpec(
    {
      packetSha256: P14_SHA,
      slotId: 'offline-1',
      invocationId: 'syn_wrk_inv_0001',
      entry,
      fitsByTierFamily: { 'fit-4x-pooled|C': fakeFit },
      expectedProfileFitHash: fakeFit.fitHash,
      expectedRateAnchorFitHash: fakeFit.fitHash,
    },
    {
      bindingFactory: () => ({
        verify: () => true,
        load: mod => mod.includes('scenario-v2')
          ? {
              adaptRegionalScenarioV2: s => ({ input: s }),
              estimateRegionalEventsV2: () => ({ estimatedEvents: 1000 }),
            }
          : {
              simulateRegionalV2: () => ({
                summary: { offeredRequests: 67, successfulRequests: 67, failedRequests: 0, unresolvedRequests: 0, latency: { p50Ms: 25, p95Ms: null } },
              }),
            },
      }),
    }
  );
  assert.equal(workerRes.status, 'ERROR');
  assert.equal(workerRes.errorCode, 'PRODUCER_METRICS_INVALID');
  assert.equal(workerRes.withinRecordCap, true);
  assert.ok(workerRes.compactBytes <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes);
  const validated = validateWorkerOutcomeFrame(workerRes, {
    entry,
    packetSha256: P14_SHA,
    slotId: 'offline-1',
    invocationId: 'syn_wrk_inv_0001',
    expectedProfileFitHash: fakeFit.fitHash,
    expectedRateAnchorFitHash: fakeFit.fitHash,
  });
  assert.equal(validated.status, 'ERROR');
  assert.equal(validated.errorCode, 'PRODUCER_METRICS_INVALID');

  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, roleKey: 'wrong' }, { entry, packetSha256: P14_SHA, slotId: 'offline-1', invocationId: 'syn_wrk_inv_0001', expectedProfileFitHash: fakeFit.fitHash, expectedRateAnchorFitHash: fakeFit.fitHash }), /WORKER_FRAME_ROLE_MISMATCH/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, withinRecordCap: false }, { entry, packetSha256: P14_SHA, slotId: 'offline-1', invocationId: 'syn_wrk_inv_0001', expectedProfileFitHash: fakeFit.fitHash, expectedRateAnchorFitHash: fakeFit.fitHash }), /WORKER_FRAME_RECORD_CAP_FLAG_FALSE/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, profileFitHash: 'b'.repeat(64) }, { entry, packetSha256: P14_SHA, slotId: 'offline-1', invocationId: 'syn_wrk_inv_0001', expectedProfileFitHash: fakeFit.fitHash, expectedRateAnchorFitHash: fakeFit.fitHash }), /WORKER_FRAME_PROFILE_FIT_MISMATCH/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, rateAnchorFitHash: 'b'.repeat(64) }, { entry, packetSha256: P14_SHA, slotId: 'offline-1', invocationId: 'syn_wrk_inv_0001', expectedProfileFitHash: fakeFit.fitHash, expectedRateAnchorFitHash: fakeFit.fitHash }), /WORKER_FRAME_ANCHOR_FIT_MISMATCH/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, record: { ...workerRes.record, fitHash: fitHash } }, { entry, packetSha256: P14_SHA, slotId: 'offline-1', invocationId: 'syn_wrk_inv_0001', expectedProfileFitHash: fakeFit.fitHash, expectedRateAnchorFitHash: anchorHash }), /RECORD_HASH_MISMATCH|WORKER_FRAME_RECORD_HASH_MISMATCH|WORKER_FRAME_RECORD_FIT_MISMATCH/);
});

test('S5C-13: read-only verification against real confirmatory-r3 & exec-r3-p14 causes zero side effects', () => {
  const beforeR3 = snapshotDirState(CONF_R3_DIR);
  const beforeRec = snapshotDirState(EXEC_R3_DIR);
  const vo = runStage5cVerifyOnly({ repoRoot: ROOT, p14Dir: EXEC_R3_DIR, studyDir: CONF_R3_DIR });
  const afterR3 = snapshotDirState(CONF_R3_DIR);
  const afterRec = snapshotDirState(EXEC_R3_DIR);
  assert.deepEqual(afterR3, beforeR3);
  assert.deepEqual(afterRec, beforeRec);
  assert.equal(vo.runnerActive, false);
  assert.equal(vo.liveExecutionAuthorized, false);
  assert.equal(vo.offlineReceiptsInactive, true);
  assert.equal(vo.studyCheck.capturesCount, 26);
  assert.equal(vo.studyCheck.monitorsCount, 26);
  assert.equal(vo.studyCheck.captureMonitorPairsOk, true);
  assert.equal(vo.studyCheck.lockExists, false);
  assert.equal(vo.studyCheck.storageAdmitted, true);
  assert.match(vo.studyCheck.planIdentityHash, /^[a-f0-9]{64}$/);
  if (path.resolve(ROOT).toLowerCase() === 'c:\\advanced web tech\\awt_project_fall_26-27\\stressforge') {
    assert.equal(vo.studyCheck.planIdentityHash, '4842ee883919a92289bea735b7459f488763ecd512d667489b66dbc6cfbd074e');
  }
  assert.equal(vo.studyCheck.persistedOfflineRecords, 0);
  assert.equal(vo.studyCheck.unresolvedInterruptedOffline, 0);
  assert.ok(vo.studyCheck.headroomBytes > 30 * 1024 * 1024);
});
