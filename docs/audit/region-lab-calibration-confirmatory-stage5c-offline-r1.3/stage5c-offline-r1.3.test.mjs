// Stage 5C R1.3 offline synthetic regression suite (21 tests: S5C-01..S5C-21).
// Uses synthetic fixtures and in-memory/disposable test doubles ONLY.
// Zero real broker launches, native loads, live predictions, or mutations to R1/R1.1/R1.2/Qual R1/R2/R1-R3/P12/P14/R1.4.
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
import {
  evaluateConfirmatoryDiagnostics,
  evaluateConfirmatoryPrimary,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/evaluator.mjs';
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
import { buildCanonicalQualificationProofObject } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  serializeCompactCanonical,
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
  STAGE5C_QUAL_R2_PINS,
  STAGE5C_R1_3_STATUS,
  assertStage5cLiveAuthorized,
  createLiveDuringHostMonitor,
  createPeriodicHostMonitor,
  createStage5cLiveCompletionObserver,
  inspectStudyReadOnlyForTestOnly,
  parsePowerHelperStdout,
  persistSlotOutputsSafeForTestOnly,
  resolveArtifactCheck,
  runStage5cOfflineSlot,
  runStage5cOfflineSlotForTestOnly,
  runStage5cVerifyOnly,
  verifyStage5cFilesForTestOnly,
} from './stage5c-offline-runner.mjs';
import {
  STAGE5C_QUALIFICATION_GAPS,
  STAGE5C_QUALIFICATION_TRACE,
  extractRequiredPriorObservedPostAckMs,
  reconcileObserverCompletionForTestOnly,
  runStage5cOfflineSlotCore,
  validateDuringHostSampleBatch,
  validateWorkerOutcomeFrame,
} from './stage5c-offline-slot-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const P14_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14');
const EXEC_R3_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r3-p14');
const CONF_R3_DIR = process.env.SF_S5C11_REAL_R3_DIR
  ? path.resolve(process.env.SF_S5C11_REAL_R3_DIR)
  : path.join(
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

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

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
    optionCStoragePolicyApproved: true,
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
    priorObservedPostAckMs: priorRes.observedPostAckElapsedMs ?? priorRes.observedPostAckMs,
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

function makeMinimalPhysicalOutcome(unit) {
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
          engineeringValid: true,
          failures: [],
          measured: VALID_METRICS,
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
  mode = 'NORMAL',
  frameMutator = null,
  onRole = null,
  onLaunchSpec = null,
}) {
  let alive = true;
  let workFrame = null;
  let verifyCount = 0;
  let killCalls = 0;

  return {
    getKillCalls: () => killCalls,
    send: () => {},
    isBrokerAlive: () => (mode === 'BROKER_UNKNOWN_LIVENESS' ? undefined : alive),
    killBroker: () => {
      killCalls += 1;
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
      if (onLaunchSpec) onLaunchSpec(request.launchSpec, request.entry);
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
        compactBytes: serializeCompactCanonical(record).length,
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

let _sharedStudyDir = null;
let _sharedBackupDir = null;
let _cachedSeedMeta = null;

test.after(() => {
  if (_sharedStudyDir && fs.existsSync(_sharedStudyDir)) {
    fs.rmSync(_sharedStudyDir, { recursive: true, force: true });
    _sharedStudyDir = null;
  }
  if (_sharedBackupDir && fs.existsSync(_sharedBackupDir)) {
    fs.rmSync(_sharedBackupDir, { recursive: true, force: true });
    _sharedBackupDir = null;
  }
});

/**
 * Seeds fit-1, fit-2, heldout-1, heldout-2, heldout-3 ONCE inside a fixed `_sharedStudyDir`
 * and backs it up to `_sharedBackupDir`. Every subsequent call restores the backup back
 * into the EXACT same `_sharedStudyDir` path so `planIdentityHash` (which embeds
 * `store.studyDir` in frozen `storage-store.mjs:673`) remains exact across resets.
 */
async function resetSyntheticPhysicalStudy({ maxNewStudyBytes = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes } = {}) {
  if (!_sharedStudyDir) {
    _sharedStudyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s5c11-shared-'));
    _sharedBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s5c11-backup-'));
    fs.rmSync(_sharedBackupDir, { recursive: true, force: true });

    const { design } = loadAndVerifyConfirmatoryDesign(ROOT);
    const phys = buildConfirmatoryPhysicalPlan(design);
    const pinFix = createSyntheticProtectedPinFixture({ studyDir: _sharedStudyDir });
    const seedStore = createConfirmatoryStore({
      studyDir: _sharedStudyDir,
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
      workerLauncher: u => makeMinimalPhysicalOutcome(u),
      clock, invocationId: 'syn_fit1_0001', completionObserver: obs, isDryRunForTestOnly: true,
    });
    assert.equal(fit1.status, 'VERIFIED_COMPLETED');

    const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');
    const fit2 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-2', units: fit2Units, design, packetSha256: P14_SHA, receipt,
      continuationReceipt: makeContinuation('fit-1', 'fit-2', fit1),
      priorBatchEvidence: fit1, store: seedStore,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      workerLauncher: u => makeMinimalPhysicalOutcome(u),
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
        priorBatchEvidence: prev, store: seedStore,
        hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
        workerLauncher: u => makeMinimalPhysicalOutcome(u),
        clock, invocationId: `syn_${ho.replace('-', '')}_0001`, completionObserver: obs, isDryRunForTestOnly: true,
      });
      assert.equal(res.status, 'VERIFIED_COMPLETED', `${ho} failed: ${res.error}`);
      lastPlanId = res.planIdentityHash;
      prev = res;
    }

    fs.cpSync(_sharedStudyDir, _sharedBackupDir, { recursive: true });
    _cachedSeedMeta = { design, phys, receipt, heldout3: prev, ablC, ablV, fitHashesByTierFamily, fitsByTierFamily, planIdentityHash: lastPlanId };
  } else {
    fs.rmSync(_sharedStudyDir, { recursive: true, force: true });
    fs.cpSync(_sharedBackupDir, _sharedStudyDir, { recursive: true });
  }

  // Offline slots do NOT require a collectionPinProvider (Finding #4).
  const store = createConfirmatoryStore({
    studyDir: _sharedStudyDir,
    maxNewStudyBytes,
    allowCreate: false,
  });
  return { ..._cachedSeedMeta, studyDir: _sharedStudyDir, store };
}

function makeTempStudyDir(prefix = 'sf-s5c11-test-') {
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

function makeAuthorizedTempP14({ receiptOverrides = {}, continuationOverrides = {} } = {}) {
  const tmpP14 = makeTempStudyDir('sf-s5c11-p14-');
  fs.cpSync(P14_DIR, tmpP14, { recursive: true });
  const appPath = path.join(tmpP14, 'approval.confirmatory.json');
  const app = JSON.parse(fs.readFileSync(appPath, 'utf8'));
  Object.assign(app, {
    authorized: true,
    authorizedBatches: ['offline-1'],
    attemptsAuthorized: 1,
    authorizedOfflinePredictions: 252,
    optionCStoragePolicyApproved: true,
    ...receiptOverrides,
  });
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
    observedPostAckElapsedMs: 12.5,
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
    priorObservedPostAckMs: prior.observedPostAckElapsedMs,
    ...continuationOverrides,
  });
  fs.writeFileSync(c1Path, JSON.stringify(c1, null, 2));
  const priorPath = path.join(tmpP14, 'prior-ho3.json');
  fs.writeFileSync(priorPath, JSON.stringify(prior, null, 2));
  return { tmpP14, priorPath, prior };
}

test('S5C-01: inactive gates, forbidden live keys, frozen R1.4 guard trace, and no pin-bridge leak', async () => {
  assert.equal(STAGE5C_R1_3_STATUS.revision, 'R1.3');
  assert.equal(STAGE5C_R1_3_STATUS.active, false);
  assert.equal(STAGE5C_R1_3_STATUS.liveExecutionAuthorized, false);
  assert.equal(STAGE5C_R1_3_STATUS.qualificationGapsOpen, false);
  assert.equal(STAGE5C_QUALIFICATION_GAPS.filter(g => g.status === 'OPEN_BLOCKING').length, 0);
  assert.equal(STAGE5C_QUALIFICATION_GAPS.filter(g => g.status === 'CLOSED_QUALIFIED').length, 4);
  assert.equal(STAGE5C_QUALIFICATION_GAPS.filter(g => g.status === 'CLOSED_IN_R1_1' || g.status === 'CLOSED_IN_R1_2').length, 2);
  assert.ok(STAGE5C_QUALIFICATION_TRACE['runner.mjs:2114-2118'].guard === 'LIVE_WIN32_BROKER_UNQUALIFIED');
  assert.ok(STAGE5C_QUALIFICATION_TRACE['runner.mjs:1717'].guard === 'R12_LIVE_OFFLINE_DISABLED');

  // Verify live runner does NOT import or instantiate createLiveQualifiedWindowsPinBridge (Finding #4).
  const runnerSrc = fs.readFileSync(path.join(HERE, 'stage5c-offline-runner.mjs'), 'utf8');
  assert.equal(runnerSrc.includes('createLiveQualifiedWindowsPinBridge('), false);

  // Verify frozen R1.4 guards still fire unmodified.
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

  // Live entrypoint rejects non-offline batch IDs.
  await assert.rejects(
    () => runStage5cOfflineSlot({ batchId: 'fit-1' }),
    /STAGE5C_OFFLINE_BATCH_ID_INVALID:fit-1/
  );

  // Live entrypoint against P14 fails closed.
  await assert.rejects(
    () => runStage5cOfflineSlot({ batchId: 'offline-1' }),
    /RECEIPT_NOT_AUTHORIZED|BATCH_NOT_AUTHORIZED:offline-1/
  );

  // Both live authorization gates fail independently.
  assert.throws(
    () => assertStage5cLiveAuthorized({ liveExecutionAuthorized: false, qualificationGapsOpen: false }),
    /STAGE5C_R1_3_RUNNER_INACTIVE_EXECUTION_DISABLED/
  );
  assert.throws(
    () => assertStage5cLiveAuthorized({ liveExecutionAuthorized: true, qualificationGapsOpen: true }),
    /STAGE5C_LIVE_OFFLINE_QUALIFICATION_GAP_BLOCKED/
  );
  assert.doesNotThrow(
    () => assertStage5cLiveAuthorized({ liveExecutionAuthorized: true, qualificationGapsOpen: false })
  );

  // Read-only verify-only leaves P14 untouched.
  const before = snapshotDirState(P14_DIR);
  const vo = runStage5cVerifyOnly({ repoRoot: ROOT, p14Dir: P14_DIR });
  const after = snapshotDirState(P14_DIR);
  assert.deepEqual(after, before);
  assert.equal(vo.runnerRevision, 'R1.3');
  assert.equal(vo.runnerActive, false);
  assert.equal(vo.liveExecutionAuthorized, false);
  assert.equal(vo.qualificationGapsOpen, false);
  assert.equal(vo.qualR2Verified, true);
  assert.equal(vo.livePathExecutes, false);
  assert.equal(vo.pinnedFilesVerified, 43);
});

test('S5C-02: inactive, mismatched, wrong-packet, auto-retry, and live-path receipts fail closed at preflight', async () => {
  // Live-path receipt & continuation checks (not only ForTestOnly).
  const cases = [
    [{ authorized: false }, {}, /RECEIPT_NOT_AUTHORIZED/],
    [{ authorizedOfflinePredictions: 251 }, {}, /OFFLINE_PREDICTIONS_COUNT_INVALID:251/],
    [{ optionCStoragePolicyApproved: false }, {}, /OPTION_C_STORAGE_POLICY_NOT_APPROVED/],
    [{}, { priorObservedPostAckMs: 13.5 }, /CONTINUATION_OUTER_TIMING_MISMATCH/],
    [{}, { templateOnly: true }, /CONTINUATION_IS_TEMPLATE/],
    [{}, {}, /STAGE5C_R1_3_RUNNER_INACTIVE_EXECUTION_DISABLED/],
  ];
  for (const [recOv, contOv, pat] of cases) {
    const { tmpP14, priorPath } = makeAuthorizedTempP14({ receiptOverrides: recOv, continuationOverrides: contOv });
    try {
      await assert.rejects(
        () => runStage5cOfflineSlot({ batchId: 'offline-1', p14Dir: tmpP14, priorEvidencePath: priorPath }),
        pat
      );
    } finally {
      fs.rmSync(tmpP14, { recursive: true, force: true });
    }
  }

  // ForTestOnly negative checks.
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
});

test('S5C-03: premature offline-2 before offline-1 completion fails closed without consuming attempt or writing summary', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
  assert.equal(res.summaryPath, null);
  assert.equal(res.proposalPath, null);
  assert.match(res.slotResult.error, /PREDECESSOR_ATTEMPT_MISSING_ON_DISK:offline-1/);
  assert.equal(fs.existsSync(path.join(studyDir, 'attempts', 'attempt.offline-2.json')), false);
  assert.equal(fs.existsSync(path.join(studyDir, 'stage5c-summaries', 'batch-offline-2.summary.json')), false);
});

test('S5C-04: altered fits, adapter binding mismatch, altered offlinePlan, and stale planIdentityHash rejected', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
});

test('S5C-05: clean full 252/252 offline-1 run verifies exact split, compact summary, evaluator compatibility, and pending verdict', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
    assert.equal(res.slotResult.persistedTotalCount, 252);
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
    assert.equal(seeded.store.hasStudyLock(), false);

    // Compact summary omits redundant processedRoleKeys array and tracks processedRoleCount.
    const summaryDisk = JSON.parse(fs.readFileSync(res.summaryPath, 'utf8'));
    assert.equal(summaryDisk.processedRoleCount, 252);
    assert.equal('processedRoleKeys' in summaryDisk, false);

    // End-to-end frozen r1.4/evaluator.mjs compatibility (Finding #9).
    const capsDir = path.join(studyDir, 'captures');
    const physicalCaptures = fs.readdirSync(capsDir).filter(n => n.endsWith('.collection.json')).sort().map(n =>
      JSON.parse(fs.readFileSync(path.join(capsDir, n), 'utf8'))
    );
    const recDir = path.join(studyDir, 'records');
    const recsMap = new Map();
    for (const n of fs.readdirSync(recDir).filter(f => f.endsWith('.json')).sort()) {
      const rec = JSON.parse(fs.readFileSync(path.join(recDir, n), 'utf8'));
      recsMap.set(rec.roleKey, rec);
    }
    const primaryRes = evaluateConfirmatoryPrimary({
      physicalCaptures,
      lockedFitC: seeded.ablC.fit4x,
      lockedFitV: seeded.ablV.fit4x,
      primaryPredictionSeeds: [...REGISTERED_PRIMARY_SEEDS],
      primaryPredictionsByRoleKey: recsMap,
    });
    assert.equal(primaryRes.distinctPrimaryRecordsValidCount, 36);
    assert.equal(primaryRes.totalCandidateDChecks, 54);
    assert.equal(primaryRes.all26EngineeringValid, true);
    assert.equal(primaryRes.releaseAccepted, false);
    assert.equal(primaryRes.productionCalibrated, false);

    const diagRes = evaluateConfirmatoryDiagnostics({
      offlinePlan: buildConfirmatoryOfflinePlan(seeded.design),
      retainedRecordsByRoleKey: recsMap,
      physicalCaptures,
    });
    assert.equal(diagRes.coverage.all252Present, true);
    assert.equal(diagRes.coverage.all252Succeeded, true);
    assert.equal(diagRes.coverage.primaryReusedWithoutDoubleCount, 36);
    assert.equal(diagRes.canOverridePrimary, false);
});

test('S5C-06: partial offline-1 (time reserve stop at ~126/252) + offline-2 restart completes exact 252/252', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
          stepMs: 1786,
          onRole: rk => run1Dispatched.push(rk),
        }),
        invocationId: 'syn_offline-1_part',
      },
    });
    assert.equal(r1.ok, true, r1.slotResult.error);
    assert.equal(r1.slotResult.stopReason, 'INSUFFICIENT_TIME_RESERVE');
    assert.equal(r1.slotResult.slotCleanPartialInvocation, true);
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
});

test('S5C-07: missing/tampered prior record caught at offline-2 preflight & mid-invocation mutation caught at reconciliation', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
      brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clock1, scheduler: sched1, fitHashesByTierFamily: seeded.fitHashesByTierFamily, stepMs: 40000 }),
      invocationId: 'syn_offline-1_mut',
    },
  });
  assert.equal(r1.ok, true);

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
        stepMs: 40000,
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
  assert.equal(rMid.proposalPath, null);
  assert.equal(fs.existsSync(path.join(studyDir, 'stage5c-summaries', 'batch-offline-2.summary.json')), false);
  assert.match(path.basename(rMid.summaryPath), /^failed-offline-2-/);
});

test('S5C-08: unresolved interrupted role never retried & REJECTED_PREFLIGHT does not clobber completed summary/proposal', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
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
      brokerTransportFactory: () => makeSyntheticBrokerTransport({ clock: clock1, scheduler: sched1, fitHashesByTierFamily: seeded.fitHashesByTierFamily, stepMs: 40000 }),
      invocationId: 'syn_offline-1_adm',
    },
  });
  assert.equal(r1.ok, true);
  const origSumSha = sha256File(r1.summaryPath);
  const origPropSha = sha256File(r1.proposalPath);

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
  assert.equal(rRetry.summaryPath, null);
  assert.equal(rRetry.proposalPath, null);
  assert.equal(sha256File(r1.summaryPath), origSumSha);
  assert.equal(sha256File(r1.proposalPath), origPropSha);

  const lock = seeded.store.acquireStudyLock({ unitId: 'offline-1', invocationId: 'other_holder', packetSha256: P14_SHA });
  try {
    const rLocked = await runStage5cOfflineSlotForTestOnly({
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
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_offline-1_locked',
      },
    });
    assert.equal(rLocked.slotResult.status, 'REJECTED_PREFLIGHT');
    assert.equal(rLocked.summaryPath, null);
    assert.equal(rLocked.proposalPath, null);
    assert.equal(sha256File(r1.summaryPath), origSumSha);
    assert.equal(sha256File(r1.proposalPath), origPropSha);
  } finally {
    lock.release();
  }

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
        stepMs: 40000,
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
});

test('S5C-09: engine wall timeout, slot deadline lock retention, and preflight reserve exhaustion', async () => {
  const seededA = await resetSyntheticPhysicalStudy();
  const lateClock = makeFakeClock(0);
  const rReserve = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededA.studyDir,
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

  const clockA = makeFakeClock(0);
  const schedA = makeFakeScheduler(clockA);
  const rHang = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededA.studyDir,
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

  const seededB = await resetSyntheticPhysicalStudy();
  const clockB = makeFakeClock(0);
  const schedB = makeFakeScheduler(clockB);
  const rSlot = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededB.studyDir,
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
  assert.equal(rSlot.summaryPath, null);
});

test('S5C-10: cleanup uncertainty, broker liveness, final verify fail, peak commit >192 MiB, and abrupt post-port throw', async () => {
  const cases = [
    ['CLEANUP_HANG', /CLEANUP_DEADLINE_EXCEEDED|CLEANUP_UNCERTAIN/],
    ['BROKER_STILL_ALIVE', /BROKER_STILL_ALIVE_AFTER_RELEASE|BROKER_TERMINATION_UNVERIFIED/],
    ['BROKER_UNKNOWN_LIVENESS', /BROKER_LIVENESS_UNVERIFIED|BROKER_TERMINATION_UNVERIFIED/],
    ['FINAL_VERIFY_FAIL', /FINAL_BINDING_FAILED/],
    ['PEAK_COMMIT_HIGH', /CLEANUP_UNCERTAIN|CLEANUP_INCOMPLETE|CLEANUP_DEADLINE_EXCEEDED|CLEANUP_PEAK_COMMIT_INVALID|CLEANUP_HANDLES_OR_TREE_OPEN/],
    ['PEAK_COMMIT_FALSE', /CLEANUP_UNCERTAIN|CLEANUP_INCOMPLETE|CLEANUP_DEADLINE_EXCEEDED|CLEANUP_PEAK_COMMIT_INVALID|CLEANUP_HANDLES_OR_TREE_OPEN/],
  ];
  for (const [mode, pat] of cases) {
    const seeded = await resetSyntheticPhysicalStudy();
    const clock = makeFakeClock(0);
    const sched = makeFakeScheduler(clock);
    const res = await runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir: seeded.studyDir,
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
    assert.equal(res.slotResult.eligibleForContinuation, false);
    assert.equal(res.slotResult.studyLockRetained, true);
    assert.equal(seeded.store.hasStudyLock(), true);
    assert.match(String(res.slotResult.error), pat);
  }

  for (const [aliveBefore, killSucceeds] of [[true, true], [true, false], [false, false]]) {
    const seeded = await resetSyntheticPhysicalStudy();
    const clock = makeFakeClock(0);
    const sched = makeFakeScheduler(clock);
    let alive = aliveBefore;
    let killCalls = 0;
    const res = await runStage5cOfflineSlotCore({
      slotId: 'offline-1',
      design: seeded.design,
      offlinePlan: buildConfirmatoryOfflinePlan(seeded.design),
      packetSha256: P14_SHA,
      receipt: seeded.receipt,
      continuationReceipt: makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
      priorBatchEvidence: seeded.heldout3,
      store: seeded.store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
      brokerPortFactory: async () => {
        clock.advance(230000);
        return {
          syntheticOnly: true,
          isBrokerAlive: () => alive,
          killBroker: () => {
            killCalls += 1;
            if (killSucceeds) alive = false;
            return killSucceeds;
          },
        };
      },
      scheduler: sched,
      nodeExePath: 'C:\\fake\\node.exe',
      workerScriptPath: 'C:\\fake\\worker.mjs',
      clock,
      invocationId: `syn_abrupt_${aliveBefore ? (killSucceeds ? 'ok' : 'stuck') : 'exited'}`,
      isDryRunForTestOnly: true,
    });
    assert.equal(res.status, 'FAILED');
    assert.equal(res.eligibleForContinuation, false);
    if (!aliveBefore) {
      assert.equal(killCalls, 0, 'Design R10: skip kill when broker already strictly exited');
      assert.equal(res.studyLockRetained, false);
    } else if (killSucceeds) {
      assert.equal(killCalls, 1, 'expected broker kill on abrupt throw (killSucceeds=true)');
      assert.equal(alive, false);
      assert.equal(res.studyLockRetained, false);
    } else {
      assert.equal(killCalls, 1, 'expected broker kill on abrupt throw (killSucceeds=false)');
      assert.equal(alive, true);
      assert.equal(res.studyLockRetained, true);
      assert.equal(seeded.store.hasStudyLock(), true);
    }
    assert.match(res.error, /ROLE_RESERVE_EXHAUSTED/);
  }
});

test('S5C-11: storage exhaustion, oversized frame, prelaunch RAM, and periodic async during-slot monitor gates (Finding #6)', async () => {
  const seededA = await resetSyntheticPhysicalStudy();
  const rRam = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededA.studyDir,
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

  const baseState = () => ({ startMs: 0, lastSampleMs: null, sampleCount: 0, minFreeMiB: null, maxGapMs: 0 });
  assert.doesNotThrow(() =>
    validateDuringHostSampleBatch(
      [
        { tMs: 0, freeMiB: 2500, acStatus: 'Online' },
        { tMs: 500, freeMiB: 2400, acStatus: 'Online' },
        { tMs: 1000, freeMiB: 2300, acStatus: 'Online' },
        { tMs: 1500, freeMiB: 2200, acStatus: 'Online' },
        { tMs: 2000, freeMiB: 2100, acStatus: 'Online' },
        { tMs: 2500, freeMiB: 2050, acStatus: 'Online' },
      ],
      baseState(),
      { referenceEndMs: 2500 }
    )
  );
  assert.throws(() => validateDuringHostSampleBatch([{ tMs: 1001, freeMiB: 2500, acStatus: 'Online' }], baseState()), /MONITOR_GAP_EXCEEDED:1001/);
  assert.throws(() => validateDuringHostSampleBatch([], baseState(), { referenceEndMs: 1500 }), /MONITOR_GAP_EXCEEDED:STALLED:1500/);
  assert.throws(() => {
    const st = baseState();
    validateDuringHostSampleBatch([{ tMs: 500, freeMiB: 2500, acStatus: 'Online' }], st);
    validateDuringHostSampleBatch([{ tMs: 499, freeMiB: 2500, acStatus: 'Online' }], st);
  }, /DURING_HOST_TIME_REGRESSION/);
  assert.throws(() => validateDuringHostSampleBatch([{ tMs: 0, freeMiB: 1200, acStatus: 'Online' }], baseState()), /DURING_RAM_BELOW_1536/);
  assert.throws(() => validateDuringHostSampleBatch([{ tMs: 0, freeMiB: 2500, acStatus: 'Offline' }], baseState()), /DURING_AC_POWER_NOT_ONLINE/);

  const clockOk = makeFakeClock(0);
  const schedOk = makeFakeScheduler(clockOk);
  let stopCalls = 0;
  let roleSamples = [];
  const fakeMonitor = {
    start: () => { roleSamples.push({ tMs: clockOk.nowMs(), freeMiB: 2600, acStatus: 'Online' }); },
    drainSamples: () => { const out = roleSamples; roleSamples = []; return out; },
    stop: () => { stopCalls += 1; const out = roleSamples; roleSamples = []; return out; },
  };
  const rMonOk = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededA.studyDir,
    design: seededA.design,
    receipt: seededA.receipt,
    continuationReceipt: makeContinuation('heldout-3', 'offline-1', seededA.heldout3),
    priorBatchEvidence: seededA.heldout3,
    deps: {
      verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seededA.receipt }),
      store: seededA.store,
      hostProbe: () => {
        clockOk.advance(218000);
        return { availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' };
      },
      duringHostMonitor: fakeMonitor,
      clock: clockOk,
      scheduler: schedOk,
      fitBindingProvider: () => ({ fitHashesByTierFamily: seededA.fitHashesByTierFamily }),
      bindingTargets: makeBindingTargets(),
      hashFile: makeFakeHashFile(),
      brokerTransportFactory: () => makeSyntheticBrokerTransport({
        clock: clockOk,
        scheduler: schedOk,
        fitHashesByTierFamily: seededA.fitHashesByTierFamily,
        stepMs: 2500,
        onRole: () => {
          const base = clockOk.nowMs();
          for (const dt of [500, 1000, 1500, 2000, 2500]) {
            roleSamples.push({ tMs: base + dt, freeMiB: 2400, acStatus: 'Online' });
          }
        },
      }),
      invocationId: 'syn_mon_ok',
    },
  });
  assert.equal(rMonOk.ok, true, rMonOk.slotResult.error);
  assert.equal(stopCalls >= 1, true);
  assert.equal(rMonOk.slotResult.processedCount, 3);
  assert.ok(rMonOk.slotResult.duringHostMonitorSummary.sampleCount >= 15);
  assert.ok(rMonOk.slotResult.duringHostMonitorSummary.maxGapMs <= 1000);

  const seededB = await resetSyntheticPhysicalStudy();
  const nearFullStore = {
    ...seededB.store,
    getEffectiveChargedBytes: () => 65000000,
  };
  const rCap = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededB.studyDir,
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

  const clockB = makeFakeClock(0);
  const schedB = makeFakeScheduler(clockB);
  const rOversize = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seededB.studyDir,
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

  const pmClock = makeFakeClock(0);
  const pm = createPeriodicHostMonitor({
    clock: pmClock,
    sampleOnce: tMs => ({ tMs, freeMiB: 2500, acStatus: 'Online' }),
    intervalMs: 450,
  });
  pm.start();
  const first = pm.drainSamples();
  assert.equal(first.length, 1);
  pm.stop();
});

test('S5C-12: strict validateWorkerOutcomeFrame (Finding #2) & synthetic stage5-offline-worker contract', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(ROOT);
  const plan = buildConfirmatoryOfflinePlan(design);
  const entry = plan.batches[0].records[0];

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
  const ctx = {
    entry,
    packetSha256: P14_SHA,
    slotId: 'offline-1',
    invocationId: 'syn_wrk_inv_0001',
    expectedProfileFitHash: fakeFit.fitHash,
    expectedRateAnchorFitHash: fakeFit.fitHash,
  };
  assert.equal(validateWorkerOutcomeFrame(workerRes, ctx).status, 'ERROR');
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, roleKey: 'wrong' }, ctx), /WORKER_FRAME_ROLE_MISMATCH/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, withinRecordCap: false }, ctx), /WORKER_FRAME_RECORD_CAP_FLAG_INVALID/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, withinRecordCap: undefined }, ctx), /WORKER_FRAME_RECORD_CAP_FLAG_INVALID/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, compactBytes: 0 }, ctx), /WORKER_FRAME_COMPACT_BYTES_INVALID/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, compactBytes: undefined }, ctx), /WORKER_FRAME_COMPACT_BYTES_INVALID/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, record: null }, ctx), /WORKER_FRAME_RECORD_MISSING/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, record: undefined }, ctx), /WORKER_FRAME_RECORD_MISSING/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, profileFitHash: 'b'.repeat(64) }, ctx), /WORKER_FRAME_PROFILE_FIT_MISMATCH/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, rateAnchorFitHash: 'b'.repeat(64) }, ctx), /WORKER_FRAME_ANCHOR_FIT_MISMATCH/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, metrics: VALID_METRICS }, ctx), /WORKER_FRAME_ERROR_METRICS_FORBIDDEN/);
  assert.throws(() => validateWorkerOutcomeFrame({ ...workerRes, record: { ...workerRes.record, fitHash: 'a'.repeat(64) } }, ctx), /RECORD_HASH_MISMATCH|WORKER_FRAME_RECORD_HASH_MISMATCH|WORKER_FRAME_RECORD_FIT_MISMATCH/);

  // SUCCESS frame with tampered frame.metrics vs frame.record.metrics must be rejected (Finding #2).
  const okRecBody = {
    format: OFFLINE_RECORD_FORMAT,
    version: CONFIRMATORY_VERSION,
    packetSha256: P14_SHA,
    slotId: 'offline-1',
    invocationId: 'syn_wrk_inv_0001',
    fitHash: fakeFit.fitHash,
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
    inputHash: hash({ x: 1 }),
    metrics: VALID_METRICS,
  };
  const okRec = { ...okRecBody, recordHash: hash(okRecBody) };
  const okFrame = {
    status: 'SUCCESS',
    roleKey: entry.roleKey,
    errorCode: null,
    inputHash: okRec.inputHash,
    metrics: VALID_METRICS,
    record: okRec,
    compactBytes: serializeCompactCanonical(okRec).length,
    withinRecordCap: true,
  };
  assert.equal(validateWorkerOutcomeFrame(okFrame, ctx).status, 'SUCCESS');
  assert.throws(
    () => validateWorkerOutcomeFrame({ ...okFrame, metrics: { ...VALID_METRICS, p95Ms: 999.0 } }, ctx),
    /WORKER_FRAME_RECORD_METRICS_MISMATCH/
  );
  assert.throws(
    () => validateWorkerOutcomeFrame({ ...okFrame, compactBytes: okFrame.compactBytes + 1 }, ctx),
    /WORKER_FRAME_COMPACT_BYTES_MISMATCH/
  );
});

test('S5C-13: read-only verify-only checks all 5 physical batches + DEFAULT_STAGED_MANIFEST_PATH parity (Finding #8)', () => {
  const beforeR3 = snapshotDirState(CONF_R3_DIR);
  const beforeRec = snapshotDirState(EXEC_R3_DIR);
  const vo = runStage5cVerifyOnly({ repoRoot: ROOT, p14Dir: EXEC_R3_DIR, studyDir: CONF_R3_DIR });
  const afterR3 = snapshotDirState(CONF_R3_DIR);
  const afterRec = snapshotDirState(EXEC_R3_DIR);
  assert.deepEqual(afterR3, beforeR3);
  assert.deepEqual(afterRec, beforeRec);
  assert.equal(vo.runnerRevision, 'R1.3');
  assert.equal(vo.runnerActive, false);
  assert.equal(vo.liveExecutionAuthorized, false);
  assert.equal(vo.qualR2Verified, true);
  assert.equal(vo.offlineReceiptsInactive, true);
  assert.equal(vo.studyCheck.capturesCount, 26);
  assert.equal(vo.studyCheck.monitorsCount, 26);
  assert.equal(vo.studyCheck.physicalBatchesVerified, 5);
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

  // Missing heldout-3 continuation grant in a temp copy MUST fail inspectStudyReadOnly.
  const tmpCopy = makeTempStudyDir('sf-s5c11-r3copy-');
  try {
    fs.cpSync(CONF_R3_DIR, tmpCopy, { recursive: true });
    const ho3Grant = path.join(tmpCopy, 'process-evidence', 'heldout-3.continuation-grant.json');
    assert.equal(fs.existsSync(ho3Grant), true);
    fs.unlinkSync(ho3Grant);
    const badCheck = inspectStudyReadOnlyForTestOnly({
      studyDir: tmpCopy,
      repoRoot: ROOT,
      packetSha256: P14_SHA,
    });
    assert.equal(badCheck.ok, false);
    assert.ok(badCheck.failures.some(f => f.includes('PHYSICAL_BATCH_COMPLETION_FAILED:heldout-3') && f.includes('CONTINUATION_GRANT_MISSING_ON_DISK')));
  } finally {
    fs.rmSync(tmpCopy, { recursive: true, force: true });
  }

  // resolveArtifactCheck uses defaultManifestPath when present and manifestPath is null.
  const tmpMan = path.join(os.tmpdir(), `sf-s5c11-defman-${crypto.randomBytes(4).toString('hex')}.json`);
  fs.writeFileSync(tmpMan, '{}', 'utf8');
  try {
    const chk = resolveArtifactCheck({ manifestPath: null, defaultManifestPath: tmpMan, repoRoot: ROOT });
    assert.equal(chk.manifestPathUsed, tmpMan);
    assert.equal(chk.res.ok, false);
  } finally {
    fs.rmSync(tmpMan, { force: true });
  }
});

test('S5C-14: observedPostAckElapsedMs summary field mismatch rejected (Finding #5)', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
  const summaryShapedPrior = {
    batchId: 'heldout-3',
    attemptSha256: seeded.heldout3.attemptSha256,
    transcriptSha256: seeded.heldout3.transcriptSha256,
    finalizationSha256: seeded.heldout3.finalizationSha256,
    observerAckSha256: seeded.heldout3.observerAckSha256,
    continuationGrantSha256: seeded.heldout3.continuationGrantSha256,
    observedPostAckElapsedMs: seeded.heldout3.observedPostAckElapsedMs,
  };
  assert.equal(extractRequiredPriorObservedPostAckMs(summaryShapedPrior), seeded.heldout3.observedPostAckElapsedMs);
  assert.throws(() => extractRequiredPriorObservedPostAckMs({ batchId: 'heldout-3' }), /PRIOR_OBSERVED_POST_ACK_MS_MISSING_OR_INVALID/);

  const tamperedCont = makeContinuation('heldout-3', 'offline-1', summaryShapedPrior, {
    priorObservedPostAckMs: seeded.heldout3.observedPostAckElapsedMs + 1,
  });
  const clock = makeFakeClock(0);
  await assert.rejects(
    () => runStage5cOfflineSlotForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      design: seeded.design,
      receipt: seeded.receipt,
      continuationReceipt: tamperedCont,
      priorBatchEvidence: summaryShapedPrior,
      deps: {
        verifyP14: () => ({ ok: true, packetSha256: P14_SHA, receipt: seeded.receipt }),
        store: seeded.store,
        clock,
        scheduler: makeFakeScheduler(clock),
        fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
        bindingTargets: makeBindingTargets(),
        hashFile: makeFakeHashFile(),
        brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
        invocationId: 'syn_timing_tamper',
      },
    }),
    /CONTINUATION_OUTER_TIMING_MISMATCH/
  );
});

test('S5C-15: launchSpec and on-disk role-spec.json round-trip through real runOfflineRoleSpec (Finding #9)', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
  const clock = makeFakeClock(0);
  const sched = makeFakeScheduler(clock);
  let capturedLaunch = null;
  let roleSpecParsed = null;
  let workerFrameOut = null;

  await runStage5cOfflineSlotForTestOnly({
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
      brokerTransportFactory: () => makeSyntheticBrokerTransport({
        clock,
        scheduler: sched,
        fitHashesByTierFamily: seeded.fitHashesByTierFamily,
        stepMs: 230000,
        onLaunchSpec: spec => {
          capturedLaunch = spec;
          const roleFilePath = spec.args[2];
          roleSpecParsed = JSON.parse(fs.readFileSync(roleFilePath, 'utf8'));
          workerFrameOut = runOfflineRoleSpec(roleSpecParsed, {
            bindingFactory: () => ({
              verify: () => true,
              load: mod => mod.includes('scenario-v2')
                ? { adaptRegionalScenarioV2: s => ({ input: s }), estimateRegionalEventsV2: () => ({ estimatedEvents: 1000 }) }
                : { simulateRegionalV2: () => ({ summary: { offeredRequests: 67, successfulRequests: 67, failedRequests: 0, unresolvedRequests: 0, latency: { p50Ms: 25, p95Ms: null } } }) },
            }),
          });
        },
      }),
      invocationId: 'syn_launch_rt',
    },
  });

  assert.ok(capturedLaunch);
  assert.equal(capturedLaunch.args[0], '--max-old-space-size=128');
  assert.equal(Array.isArray(capturedLaunch.env), true);
  assert.equal(capturedLaunch.env.map(s => s.split('=')[0]).sort().join(','), 'SystemRoot,TEMP,TMP,WINDIR');
  assert.equal(capturedLaunch.env.includes(`TEMP=${capturedLaunch.ownedDirectory}`), true);
  assert.equal(capturedLaunch.env.includes(`TMP=${capturedLaunch.ownedDirectory}`), true);
  assert.ok(roleSpecParsed && roleSpecParsed.packetSha256 === P14_SHA && roleSpecParsed.slotId === 'offline-1');
  assert.equal(workerFrameOut.withinRecordCap, true);
  assert.equal(workerFrameOut.record.invocationId, 'syn_launch_rt');
  assert.equal(workerFrameOut.record.fitHash, roleSpecParsed.expectedProfileFitHash);
});

test('S5C-16: live completion observer wrapper returns PUBLISHED_CLEAN & reconcile fault paths retain lock (Findings #7 & #9)', () => {
  const studyDir = makeTempStudyDir();
  try {
    const store = createConfirmatoryStore({ studyDir, allowCreate: true });
    const clock = makeFakeClock(100);
    const proof = buildCanonicalQualificationProofObject();
    const obs = createStage5cLiveCompletionObserver({
      clock,
      qualificationProof: proof,
      ackRecorder: () => {
        clock.advance(5);
        return {
          observerAckSha256: 'a'.repeat(64),
          observedPostAckElapsedMs: 5,
        };
      },
    });
    assert.equal(obs.isSyntheticTestOnly, false);
    assert.equal(obs.liveQualified, true);
    const res = obs({ store, unitId: 'offline-1', invocationId: 'inv1', packetSha256: P14_SHA, postAckStartMs: 100 });
    assert.equal(res.observerAckSha256, 'a'.repeat(64));
    assert.equal(res.observedPostAckElapsedMs, 5);

    // Observer throws before ack -> FAILED + conflict recorded.
    const fakeStoreBase = {
      verifyStudyIntegrity: () => ({ ok: true }),
      removeUnverifiedObserverAck: () => ({ existedBefore: false, removed: false }),
      writeAndVerifyFinalizationConflict: () => ({ sha256: 'c'.repeat(64) }),
      corroborateContinuationGrantAbsence: () => ({ classification: 'UNANIMOUS_ABSENT' }),
    };
    const rObsThrow = reconcileObserverCompletionForTestOnly({
      store: {
        ...fakeStoreBase,
        verifyObserverAckForGrant: () => { throw new Error('PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:offline-1'); },
      },
      slotId: 'offline-1',
      invocationId: 'inv_t1',
      packetSha256: P14_SHA,
      attemptSha256: '1'.repeat(64),
      finalized: { transcriptSha256: '2'.repeat(64), finalizationSha256: '3'.repeat(64) },
      activeObserver: () => { throw new Error('OBSERVER_BOOM'); },
      clock,
      postAckStartMs: 100,
      isDryRunForTestOnly: true,
      onUnreconcilableFailure: () => {},
    });
    assert.equal(rObsThrow.status, 'FAILED');
    assert.equal(rObsThrow.eligibleForContinuation, false);
    assert.equal(rObsThrow.observerReconciliation.conflictRecorded, true);

    // Clean disk ack + live observer wrapper wired directly into reconcileObserverCompletion -> PUBLISHED_CLEAN, postPublishDiagnostic: null.
    const rClean = reconcileObserverCompletionForTestOnly({
      store: {
        ...fakeStoreBase,
        verifyObserverAckForGrant: () => ({ observerAckSha256: 'a'.repeat(64), observedPostAckElapsedMs: 5 }),
        writeContinuationGrant: () => ({ sha256: 'g'.repeat(64) }),
      },
      slotId: 'offline-1',
      invocationId: 'inv_t2',
      packetSha256: P14_SHA,
      attemptSha256: '1'.repeat(64),
      finalized: { transcriptSha256: '2'.repeat(64), finalizationSha256: '3'.repeat(64) },
      activeObserver: obs,
      clock,
      postAckStartMs: clock.nowMs(),
      isDryRunForTestOnly: true,
      onUnreconcilableFailure: () => {},
    });
    assert.equal(rClean.status, 'VERIFIED_COMPLETED');
    assert.equal(rClean.postPublishDiagnostic, null);
    assert.equal(rClean.observerReconciliation.outcome, 'PUBLISHED_CLEAN');

    // Grant write failure with UNRECONCILABLE storage classification -> throws & calls onUnreconcilableFailure().
    let lockRetainFlag = false;
    assert.throws(
      () => reconcileObserverCompletionForTestOnly({
        store: {
          ...fakeStoreBase,
          verifyObserverAckForGrant: () => ({ observerAckSha256: 'a'.repeat(64), observedPostAckElapsedMs: 5 }),
          writeContinuationGrant: () => { throw new Error('DISK_IO_FAIL'); },
          verifyAuthoritativeUnitCompletion: () => { throw new Error('VERIFY_FAIL'); },
          corroborateContinuationGrantAbsence: () => ({ classification: 'UNRECONCILABLE' }),
        },
        slotId: 'offline-1',
        invocationId: 'inv_t3',
        packetSha256: P14_SHA,
        attemptSha256: '1'.repeat(64),
        finalized: { transcriptSha256: '2'.repeat(64), finalizationSha256: '3'.repeat(64) },
        activeObserver: () => ({ observerAckSha256: 'a'.repeat(64), observedPostAckElapsedMs: 5 }),
        clock,
        postAckStartMs: 100,
        isDryRunForTestOnly: true,
        onUnreconcilableFailure: () => { lockRetainFlag = true; },
      }),
      /UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE/
    );
    assert.equal(lockRetainFlag, true);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S5C-17: missing planIdentityHash on predecessor heldout-3 transcript fails closed (Finding #10)', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
  const ho3TxPath = path.join(studyDir, 'process-evidence', 'heldout-3.process-transcript.json');
  assert.equal(fs.existsSync(ho3TxPath), true);
  const txObj = JSON.parse(fs.readFileSync(ho3TxPath, 'utf8'));
  delete txObj.planIdentityHash;
  fs.writeFileSync(ho3TxPath, JSON.stringify(txObj, null, 2));

  const clock = makeFakeClock(0);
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
      scheduler: makeFakeScheduler(clock),
      fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
      bindingTargets: makeBindingTargets(),
      hashFile: makeFakeHashFile(),
      brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
      invocationId: 'syn_no_plan_id',
    },
  });
  assert.equal(res.slotResult.status, 'REJECTED_PREFLIGHT');
  assert.equal(res.slotResult.attemptConsumed, false);
  assert.match(res.slotResult.error, /PREDECESSOR_TRANSCRIPT_DISK_HASH_MISMATCH|PREDECESSOR_TRANSCRIPT_HASH_MISMATCH|PRIOR_PLAN_IDENTITY_HASH_MISSING/);
});

test('S5C-18: missing planIdentityHash on valid-hash predecessor transcript rejected directly by core check (Finding #10)', async () => {
  const seeded = await resetSyntheticPhysicalStudy();
  const studyDir = seeded.studyDir;
  const origVerify = seeded.store.verifyAuthoritativeUnitCompletion.bind(seeded.store);
  const proxyStore = {
    ...seeded.store,
    verifyAuthoritativeUnitCompletion: (unitId, opts) => {
      const res = origVerify(unitId, opts);
      if (unitId === 'heldout-3') {
        const { planIdentityHash: _drop, ...txRest } = res.transcript;
        return { ...res, transcript: txRest };
      }
      return res;
    },
  };
  const clock = makeFakeClock(0);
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
      store: proxyStore,
      clock,
      scheduler: makeFakeScheduler(clock),
      fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
      bindingTargets: makeBindingTargets(),
      hashFile: makeFakeHashFile(),
      brokerTransportFactory: () => { throw new Error('MUST_NOT_LAUNCH'); },
      invocationId: 'syn_no_plan_id_dir',
    },
  });
  assert.equal(res.slotResult.status, 'REJECTED_PREFLIGHT');
  assert.match(res.slotResult.error, /PRIOR_PLAN_IDENTITY_HASH_MISSING:offline-1/);
});

test('S5C-19: missing observer ack after continuation grant write failure cleanly fails with conflict recorded', () => {
  const clock = makeFakeClock(100);
  let removeCalled = false;
  const r = reconcileObserverCompletionForTestOnly({
    store: {
      verifyStudyIntegrity: () => ({ ok: true }),
      verifyObserverAckForGrant: () => ({ observerAckSha256: 'a'.repeat(64), observedPostAckElapsedMs: 5 }),
      writeContinuationGrant: () => { throw new Error('IO_ERR'); },
      verifyAuthoritativeUnitCompletion: () => { throw new Error('MISSING_GRANT'); },
      corroborateContinuationGrantAbsence: () => ({ classification: 'UNANIMOUS_ABSENT' }),
      removeUnverifiedObserverAck: () => { removeCalled = true; return { existedBefore: true, removed: true }; },
      writeAndVerifyFinalizationConflict: () => ({ sha256: 'd'.repeat(64) }),
    },
    slotId: 'offline-1',
    invocationId: 'inv_grant_abs',
    packetSha256: P14_SHA,
    attemptSha256: '1'.repeat(64),
    finalized: { transcriptSha256: '2'.repeat(64), finalizationSha256: '3'.repeat(64) },
    activeObserver: () => ({ observerAckSha256: 'a'.repeat(64), observedPostAckElapsedMs: 5 }),
    clock,
    postAckStartMs: 100,
    isDryRunForTestOnly: true,
    onUnreconcilableFailure: () => {},
  });
  assert.equal(r.status, 'FAILED');
  assert.equal(r.eligibleForContinuation, false);
  assert.equal(removeCalled, true);
  assert.equal(r.observerReconciliation.conflictRecorded, true);
});

test('S5C-20: plain-text power helper parsing, stop/kill guard, effective-bytes temp overhead, and sampleCount >= 1', () => {
  // High #1: plain-text power helper output (NEVER JSON).
  assert.equal(parsePowerHelperStdout('Online'), 'Online');
  assert.equal(parsePowerHelperStdout('\uFEFFOnline\r\n'), 'Online');
  assert.equal(parsePowerHelperStdout('Offline\n'), 'Offline');
  assert.equal(parsePowerHelperStdout('{"acStatus":"Online"}'), 'UNKNOWN');
  assert.equal(parsePowerHelperStdout(''), 'UNKNOWN');

  // Medium #1: createLiveDuringHostMonitor parses plain-text output and kills/ignores in-flight execFile on stop().
  const clock = makeFakeClock(0);
  let capturedCb = null;
  let killCalled = 0;
  let nextStdout = 'Online\r\n';
  let nextErr = null;
  let holdCallback = false;
  let throwOnClockAfterStop = false;
  const monClock = {
    nowMs: () => {
      if (throwOnClockAfterStop) throw new Error('CLOCK_DEAD_AFTER_STOP');
      return clock.nowMs();
    },
  };
  const liveMon = createLiveDuringHostMonitor({
    clock: monClock,
    powerHelperPath: 'C:\\fake\\power.exe',
    initialAcStatus: 'Online',
    intervalMs: 450,
    freeMemFn: () => 3000 * 1048576,
    execFileFn: (_cmd, _args, _opts, cb) => {
      capturedCb = cb;
      if (!holdCallback) cb(nextErr, nextStdout);
      return { kill: () => { killCalled += 1; } };
    },
  });
  liveMon.start();
  const s1 = liveMon.drainSamples();
  assert.equal(s1.length, 1);
  assert.equal(s1[0].acStatus, 'Online');
  liveMon.stop();

  // Transition to Offline.
  nextStdout = 'Offline\n';
  const liveMonOff = createLiveDuringHostMonitor({
    clock: monClock,
    powerHelperPath: 'C:\\fake\\power.exe',
    initialAcStatus: 'Online',
    intervalMs: 450,
    freeMemFn: () => 3000 * 1048576,
    execFileFn: (_cmd, _args, _opts, cb) => {
      cb(null, 'Offline\n');
      return { kill: () => {} };
    },
  });
  liveMonOff.start();
  const sOff = liveMonOff.drainSamples();
  assert.equal(sOff[0].acStatus, 'Offline');
  liveMonOff.stop();

  // In-flight callback after stop(): kill() called, late callback ignored even if clock throws.
  holdCallback = true;
  killCalled = 0;
  const liveMonStop = createLiveDuringHostMonitor({
    clock: monClock,
    powerHelperPath: 'C:\\fake\\power.exe',
    initialAcStatus: 'Online',
    intervalMs: 450,
    freeMemFn: () => 3000 * 1048576,
    execFileFn: (_cmd, _args, _opts, cb) => {
      capturedCb = cb;
      return { kill: () => { killCalled += 1; } };
    },
  });
  liveMonStop.start();
  liveMonStop.stop();
  assert.equal(killCalled, 1);
  throwOnClockAfterStop = true;
  assert.doesNotThrow(() => capturedCb(null, 'Online\r\n'));

  // Medium #2: persistSlotOutputsSafe uses getEffectiveChargedBytes + transient .tmp.* overhead and honors studyLockRetained.
  const tmpDir = makeTempStudyDir('sf-s5c12-pers-');
  try {
    const cap = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes;
    const baseSlot = {
      status: 'VERIFIED_COMPLETED',
      eligibleForContinuation: true,
      studyLockRetained: false,
      invocationId: 'inv_pers_1',
      attemptSha256: '1'.repeat(64),
      transcriptSha256: '2'.repeat(64),
      finalizationSha256: '3'.repeat(64),
      observerAckSha256: '4'.repeat(64),
      continuationGrantSha256: '5'.repeat(64),
      observedPostAckElapsedMs: 10,
      processedRoleKeys: [],
    };
    const fakeStore = {
      getTotalBytesUsed: () => 1000,
      getEffectiveChargedBytes: () => cap - 500,
    };
    assert.throws(
      () => persistSlotOutputsSafeForTestOnly({
        slotResult: baseSlot,
        batchId: 'offline-1',
        resolvedStudyDir: tmpDir,
        resolvedProposalPath: path.win32.join(tmpDir, 'stage5c-proposals', 'continuation.offline-1-to-offline-2.proposal.json'),
        packetSha256: P14_SHA,
        store: fakeStore,
        extraSummaryFields: {},
      }),
      /SUMMARY_PROPOSAL_STORAGE_CAP_EXCEEDED/
    );
    const lockedRes = persistSlotOutputsSafeForTestOnly({
      slotResult: { ...baseSlot, studyLockRetained: true },
      batchId: 'offline-1',
      resolvedStudyDir: tmpDir,
      resolvedProposalPath: path.win32.join(tmpDir, 'stage5c-proposals', 'continuation.offline-1-to-offline-2.proposal.json'),
      packetSha256: P14_SHA,
      store: { getTotalBytesUsed: () => 0, getEffectiveChargedBytes: () => 0 },
      extraSummaryFields: {},
    });
    assert.equal(lockedRes.summaryPath, null);
    assert.equal(lockedRes.proposalPath, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Low #1: validateDuringHostSampleBatch requires at least one sample at final check even on short < 1,000 ms slot.
  assert.throws(
    () => validateDuringHostSampleBatch(
      [],
      { startMs: 0, lastSampleMs: null, sampleCount: 0, minFreeMiB: null, maxGapMs: 0 },
      { referenceEndMs: 500, requireAtLeastOneSample: true }
    ),
    /DURING_HOST_NO_SAMPLES_COLLECTED/
  );
});

test('S5C-21: R1.3 Qual R2 pin verification, live-mode v2BundleInfo & verifyPostBaseline gates, and post-baseline failure handling', async () => {
  assert.equal(FORBIDDEN_LIVE_KEYS.includes('v2BundleInfo'), true);
  assert.equal(FORBIDDEN_LIVE_KEYS.includes('verifyPostBaseline'), true);
  assert.equal(STAGE5C_QUAL_R2_PINS.qualR2ResultSha256, '6bb765f6affd54241d952e1775e72c8c37157a3f67deb126b246199356f02348');

  // Real Qual R2 pin check passes.
  const goodVerify = verifyStage5cFilesForTestOnly({ repoRoot: ROOT });
  assert.equal(goodVerify.ok, true);
  assert.equal(goodVerify.qualR2Verified, true);
  assert.ok(goodVerify.workerPath.endsWith('stage5-offline-worker-r2.mjs'));

  // Tampered stage5c-qual-r2-result.json hash fails closed.
  const badVerify = verifyStage5cFilesForTestOnly({
    repoRoot: ROOT,
    hashFile: p => (String(p).endsWith('stage5c-qual-r2-result.json') ? '0'.repeat(64) : sha256File(p)),
  });
  assert.equal(badVerify.ok, false);
  assert.equal(badVerify.qualR2Verified, false);
  assert.ok(badVerify.failures.some(f => f.startsWith('QUAL_R2_HASH_MISMATCH:stage5c-qual-r2-result.json')));

  // Live-mode core checks require v2BundleInfo and verifyPostBaseline.
  const seeded = await resetSyntheticPhysicalStudy();
  const liveObs = () => ({ acknowledged: true });
  liveObs.isSyntheticTestOnly = false;
  const liveMonitor = { start: () => {}, drainSamples: () => [], stop: () => [] };
  const liveReceipt = {
    ...seeded.receipt,
    authorized: true,
    ownerApproved: true,
    syntheticTestOnly: false,
    templateOnly: false,
    authorizedOfflinePredictions: 252,
    optionCStoragePolicyApproved: true,
  };
  const liveCont = {
    ...makeContinuation('heldout-3', 'offline-1', seeded.heldout3),
    authorized: true,
    ownerApproved: true,
    syntheticTestOnly: false,
    templateOnly: false,
  };

  {
    const clock = makeFakeClock(0);
    const resNoBundle = await runStage5cOfflineSlotCore({
      slotId: 'offline-1',
      design: seeded.design,
      offlinePlan: buildConfirmatoryOfflinePlan(seeded.design),
      expectedOfflinePlan: buildConfirmatoryOfflinePlan(seeded.design),
      packetSha256: P14_SHA,
      receipt: liveReceipt,
      continuationReceipt: liveCont,
      priorBatchEvidence: seeded.heldout3,
      store: seeded.store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      duringHostMonitor: liveMonitor,
      fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
      brokerPortFactory: async () => { throw new Error('MUST_NOT_LAUNCH'); },
      scheduler: makeFakeScheduler(clock),
      nodeExePath: 'C:\\Program Files\\nodejs\\node.exe',
      workerScriptPath: 'C:\\fake\\stage5-offline-worker-r2.mjs',
      v2BundleInfo: null,
      verifyPostBaseline: () => ({ verified: true }),
      clock,
      invocationId: 'live_no_bundle_1',
      completionObserver: liveObs,
      isDryRunForTestOnly: false,
    });
    assert.equal(resNoBundle.status, 'REJECTED_PREFLIGHT');
    assert.match(resNoBundle.error, /V2_BUNDLE_INFO_REQUIRED_IN_LIVE_MODE/);
  }

  {
    const clock = makeFakeClock(0);
    const resNoPost = await runStage5cOfflineSlotCore({
      slotId: 'offline-1',
      design: seeded.design,
      offlinePlan: buildConfirmatoryOfflinePlan(seeded.design),
      expectedOfflinePlan: buildConfirmatoryOfflinePlan(seeded.design),
      packetSha256: P14_SHA,
      receipt: liveReceipt,
      continuationReceipt: liveCont,
      priorBatchEvidence: seeded.heldout3,
      store: seeded.store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' }),
      duringHostMonitor: liveMonitor,
      fitBindingProvider: () => ({ fitHashesByTierFamily: seeded.fitHashesByTierFamily }),
      brokerPortFactory: async () => { throw new Error('MUST_NOT_LAUNCH'); },
      scheduler: makeFakeScheduler(clock),
      nodeExePath: 'C:\\Program Files\\nodejs\\node.exe',
      workerScriptPath: 'C:\\fake\\stage5-offline-worker-r2.mjs',
      v2BundleInfo: { bundlePath: 'C:\\fake\\bundle.json', bundleSha256: 'a'.repeat(64) },
      verifyPostBaseline: null,
      clock,
      invocationId: 'live_no_post_1',
      completionObserver: liveObs,
      isDryRunForTestOnly: false,
    });
    assert.equal(resNoPost.status, 'REJECTED_PREFLIGHT');
    assert.match(resNoPost.error, /POST_BASELINE_VERIFIER_REQUIRED_IN_LIVE_MODE/);
  }

  // Forwarded v2BundleInfo lands in role-spec.json and failing verifyPostBaseline() fails the slot.
  const bundleInfo = { bundlePath: 'C:\\fake\\v2-transpiled-bundle.json', bundleSha256: 'f'.repeat(64) };
  let capturedBundleInRoleSpec = null;
  let postBaseCalled = false;
  const clock = makeFakeClock(0);
  const sched = makeFakeScheduler(clock);
  const resBadPost = await runStage5cOfflineSlotForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir: seeded.studyDir,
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
      v2BundleInfo: bundleInfo,
      verifyPostBaseline: () => {
        postBaseCalled = true;
        return { verified: false };
      },
      brokerTransportFactory: () => makeSyntheticBrokerTransport({
        clock,
        scheduler: sched,
        fitHashesByTierFamily: seeded.fitHashesByTierFamily,
        stepMs: 40000,
        onLaunchSpec: spec => {
          const specPath = spec?.args?.[2];
          if (specPath && fs.existsSync(specPath)) {
            const sp = JSON.parse(fs.readFileSync(specPath, 'utf8'));
            if (capturedBundleInRoleSpec == null) {
              capturedBundleInRoleSpec = { path: sp.v2BundlePath, sha: sp.v2BundleSha256 };
            }
          }
        },
      }),
      completionObserver: createSyntheticTestObserver(clock),
      invocationId: 'syn_post_base_fail',
    },
  });
  assert.equal(resBadPost.slotResult.status, 'FAILED', `unexpected status: ${resBadPost.slotResult.error}`);
  assert.equal(postBaseCalled, true, `postBase not called; error=${resBadPost.slotResult.error}`);
  assert.deepEqual(capturedBundleInRoleSpec, { path: bundleInfo.bundlePath, sha: bundleInfo.bundleSha256 });
  assert.equal(resBadPost.slotResult.eligibleForContinuation, false);
  assert.match(String(resBadPost.slotResult.error), /PARENT_POST_BASELINE_FAILED/);
});
