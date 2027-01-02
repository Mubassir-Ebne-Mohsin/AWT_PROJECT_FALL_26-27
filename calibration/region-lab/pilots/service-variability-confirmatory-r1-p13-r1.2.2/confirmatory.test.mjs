import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ADMITTED_MARKER_MAX_BYTES,
  AUTHORITATIVE_COMMIT_POINT,
  COLLECTION_PIN_CONTRACT_VERSION,
  CONFIRMATORY_LIMITS,
  EXPECTED_V6_JOB_LIMITS,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  FINALIZATION_CONFLICT_FORMAT,
  FINALIZATION_RECORD_FORMAT,
  OBSERVER_ACK_FORMAT,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  PIN_INTACT_OK_TOKEN,
  QUALIFIED_V6_DLL_SHA256,
  REGISTERED_PRIMARY_SEEDS,
  STUDY_LOCK_MAX_BYTES,
  TRANSCRIPT_FORMAT,
  canonical,
  hash,
  loadAndVerifyConfirmatoryDesign,
  sha256File,
} from './contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
  generateAllHeldoutPlansFromLockedFits,
  generateConfirmatoryCapturePlan,
} from './planner.mjs';
import {
  admitFittingPhaseStorage,
  assessConfirmatoryStorageFeasibility,
  assertOfflineRecordBufferWithinCaps,
  computeDeterministicConfirmatoryRootCounts,
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  validateCompactMonitorBound,
  validateCompactRowBound,
  verifyAndAdmitRemainingStudyStorage,
} from './storage-store.mjs';
import {
  buildAblationFits,
  buildLockedPooledFit,
} from './pooled-fit.mjs';
import {
  evaluateConfirmatoryDiagnostics,
  evaluateConfirmatoryPrimary,
} from './evaluator.mjs';
import {
  createSyntheticTestObserver,
  estimateStandaloneWorkflow,
  recordIndependentObserverAck,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
  validateOfflinePlanBeforeAttempt,
  verifyCompletedUnitForContinuation,
  verifyContinuationApproval,
} from './runner.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const { design, designSha256 } = loadAndVerifyConfirmatoryDesign(ROOT);
let cachedDesignFeasibility = null;
const getDesignFeasibility = () => (cachedDesignFeasibility ??= assessConfirmatoryStorageFeasibility(design));

function makeFakeClock(startMs = 0) {
  let now = startMs;
  return {
    nowMs: () => now,
    advance: (ms) => { now += ms; },
    isoNow: () => new Date(1798280000000 + now).toISOString(),
  };
}

function makeSyntheticFitSegment(family, segNum, count = 1005, overrides = {}) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const start = 20000 + i * 200;
    const appDur = family === 'C' ? 20.1 : 18 + (i % 5);
    const stubDur = 5.02;
    rows.push({
      id: i,
      scheduledMs: start,
      targetMs: 20,
      stubTargetMs: 5,
      dispatchMs: start + 0.1,
      serviceStartMs: start + 0.1,
      serviceEndMs: start + 0.1 + appDur,
      stubStartMs: start + 0.1 + appDur,
      stubEndMs: start + 0.1 + appDur + stubDur,
      appReleaseMs: start + 0.1 + appDur + stubDur,
      terminalMs: start + 0.1 + appDur + stubDur,
      outcome: 'SUCCESS',
    });
  }
  const cellId = `fit/${family}/${segNum}`;
  const base = {
    cellId,
    phase: 'fit',
    family,
    warmupMs: 20000,
    measurementMs: 240000,
    engineeringValid: true,
    failures: [],
    rows,
    captureHash: hash({ cellId, count, seed: segNum }),
  };
  return { ...base, ...overrides };
}

function makeGoodHost() {
  return { availableMiB: 3000, logicalCpus: 12, acStatus: 'Online' };
}

function makeGoodOutcome(unit) {
  return {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    minDuringAvailableMiB: 2800,
    maxMonitorGapMs: 600,
    exitCode: 0,
    signal: null,
    workDurationMs: unit.plannedWorkMs,
    cleanupDurationMs: 120, timedOut: false, terminationError: 0, rootExited: true, jobEmptyVerified: true,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    collection: { unitId: unit.unitId, phase: unit.phase, rows: [] },
  };
}

function makeValidMetrics(p50Ms = 25, p95Ms = 50, throughputRps = 8, errorRate = 0) {
  return { offered: 1500, successes: 1500, failures: 0, unresolved: 0, throughputRps, errorRate, p50Ms, p95Ms };
}

test('1. Deterministic 26-capture physical plan and 252-record unique offline plan', () => {
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  assert.equal(phys.totalUnits, 26);
  assert.equal(phys.totalPlannedWorkMs, 5981000);
  assert.equal(phys.fitUnits.length, 8);
  assert.equal(phys.heldoutUnits.length, 18);
  assert.equal(phys.heldoutUnits[0].window, 'early');
  assert.equal(phys.heldoutUnits[2].window, 'middle');
  assert.equal(phys.heldoutUnits[4].window, 'late');

  const off = buildConfirmatoryOfflinePlan(design);
  assert.equal(off.totalUniqueRecords, 252);
  assert.equal(off.primaryConfirmatoryRecords, 36);
  assert.equal(off.panel15SeedRecords, 180);
  assert.equal(off.ablationExtraRecords, 72);
  assert.equal(off.batches.length, 6);
  assert.ok(off.batches.every(b => b.records.length === 42));
  const allKeys = off.batches.flatMap(b => b.records.map(r => r.roleKey));
  assert.equal(new Set(allKeys).size, 252);
});

test('2. Storage feasibility proves dual-copy > 64 MiB and Option C single-copy fits inside 64 MiB pending sign-off', () => {
  const report = getDesignFeasibility();
  assert.equal(report.capBytes, 67108864);
  assert.equal(report.feasibleUnderRegisteredR2DualCopy, false);
  assert.equal(report.feasibleUnderRegisteredR2SingleCopy, false);
  assert.equal(report.feasibleUnderSchemaDualCopyAt22Ms, false);
  assert.equal(report.feasibleUnderWorstCase, false);
  assert.equal(report.feasibleOptionCAt25Ms, true);
  assert.equal(report.feasibleOptionCAt22MsFloor, true);
  assert.equal(report.optionCSignoffRequired, true);
  assert.equal(report.status, 'OPTION_C_BOUND_PROVEN_PENDING_OWNER_SIGNOFF_AND_LIVE_WIRING');
  assert.ok(report.unchangedR2RegisteredDualCopyBytesAt22Ms > report.capBytes);
  assert.ok(report.at22MsFloor.dualCopyPersistentBytes > report.capBytes);
  assert.ok(report.at25Ms.singleCopyPeakBytes <= report.capBytes);
  assert.ok(report.at22MsFloor.singleCopyPeakBytes <= report.capBytes);
  assert.equal(report.policyTermsRequiringOwnerSignoff.length, 2);
});

test('3. Locked 4x pooled fit enforces segment validity, sample floor, family and no held-out contamination', () => {
  const segsC = [1, 2, 3, 4].map(n => makeSyntheticFitSegment('C', n));
  const { fit1x, fit2x, fit4x } = buildAblationFits(segsC, 'C');
  assert.equal(fit1x.sampleCount, 1005);
  assert.equal(fit2x.sampleCount, 2010);
  assert.equal(fit4x.sampleCount, 4020);
  assert.equal(fit4x.lockedBeforeHeldout, true);
  assert.equal(fit4x.isPrimaryFit, true);
  assert.equal(fit1x.isPrimaryFit, false);

  // Reject held-out contamination
  assert.throws(() => buildLockedPooledFit([...segsC.slice(0, 3), makeSyntheticFitSegment('C', 4, 1005, { phase: 'heldout' })], 'C'), /HELDOUT_FIT_CONTAMINATION/);
  // Reject cross-family contamination
  assert.throws(() => buildLockedPooledFit([...segsC.slice(0, 3), makeSyntheticFitSegment('V', 4)], 'C'), /CROSS_FAMILY_FIT_CONTAMINATION/);
  // Reject duplicate segment
  assert.throws(() => buildLockedPooledFit([...segsC.slice(0, 3), makeSyntheticFitSegment('C', 1)], 'C'), /FIT_SEGMENT_DUPLICATE/);
  // Reject < 1000 sample floor
  assert.throws(() => buildLockedPooledFit([...segsC.slice(0, 3), makeSyntheticFitSegment('C', 4, 999)], 'C'), /FIT_SEGMENT_SAMPLE_FLOOR/);
});

test('4. Strict primary evaluator enforces 26/26, 54/54, parity, improvement, and blocks diagnostic override', () => {
  const segsC = [1, 2, 3, 4].map(n => makeSyntheticFitSegment('C', n));
  const segsV = [1, 2, 3, 4].map(n => makeSyntheticFitSegment('V', n));
  const lockedFitC = buildLockedPooledFit(segsC, 'C');
  const lockedFitV = buildLockedPooledFit(segsV, 'V');
  const primarySeeds = design.seedPolicy.confirmPredictionSeeds.map(e => e.seed);

  const captures = [
    ...segsC.map(s => ({ ...s, measured: makeValidMetrics(25, 50, 8, 0) })),
    ...segsV.map(s => ({ ...s, measured: makeValidMetrics(25, 50, 8, 0) })),
  ];
  const preds = new Map();
  for (const family of ['C', 'V']) {
    for (const rho of ['0.20', '0.50', '0.80']) {
      for (let rep = 1; rep <= 3; rep++) {
        const cellId = `heldout/${family}/${rho}/${rep}`;
        captures.push({ cellId, phase: 'heldout', family, engineeringValid: true, failures: [], measured: makeValidMetrics(25, 100, 8, 0), rows: segsC[0].rows.slice(0, 10) });
      }
      for (const seed of primarySeeds) {
        const mP95 = family === 'V' && rho !== '0.20' ? 140 : 100; // 40% error on M vs 0% on D
        preds.set(`fit-4x-pooled|${family}|${rho}|M|${seed}`, { status: 'SUCCESS', metrics: makeValidMetrics(25, mP95, 8, 0) });
        preds.set(`fit-4x-pooled|${family}|${rho}|D|${seed}`, { status: 'SUCCESS', metrics: makeValidMetrics(25, 100, 8, 0) });
      }
    }
  }

  const passRes = evaluateConfirmatoryPrimary({ physicalCaptures: captures, lockedFitC, lockedFitV, primaryPredictionSeeds: primarySeeds, primaryPredictionsByRoleKey: preds });
  assert.equal(passRes.confirmatoryNumericalAccepted, true);
  assert.equal(passRes.candidateDPassCount, 54);
  assert.equal(passRes.releaseAccepted, false);
  assert.equal(passRes.productionCalibrated, false);
  assert.equal(passRes.secondaryDiagnosticsCanOverridePrimary, false);

  // Single failing (family, rho, seed) prediction affects all 3 replicates -> 51/54 FAIL
  const badPreds = new Map(preds);
  badPreds.set(`fit-4x-pooled|V|0.80|D|${primarySeeds[0]}`, { status: 'SUCCESS', metrics: makeValidMetrics(25, 150, 8, 0) });
  const failRes = evaluateConfirmatoryPrimary({ physicalCaptures: captures, lockedFitC, lockedFitV, primaryPredictionSeeds: primarySeeds, primaryPredictionsByRoleKey: badPreds });
  assert.equal(failRes.confirmatoryNumericalAccepted, false);
  assert.equal(failRes.candidateDPassCount, 51);

  // Constant parity violation throws
  const badParity = new Map(preds);
  badParity.set(`fit-4x-pooled|C|0.50|D|${primarySeeds[0]}`, { status: 'SUCCESS', metrics: makeValidMetrics(26, 100, 8, 0) });
  assert.throws(() => evaluateConfirmatoryPrimary({ physicalCaptures: captures, lockedFitC, lockedFitV, primaryPredictionSeeds: primarySeeds, primaryPredictionsByRoleKey: badParity }), /CONSTANT_CONTROL_PARITY_FAILED/);
});

test('5. Diagnostics reconcile exact 252 records without double-counting and remain non-overriding', () => {
  const off = buildConfirmatoryOfflinePlan(design);
  const retained = new Map();
  for (const b of off.batches) {
    for (const r of b.records) retained.set(r.roleKey, { status: 'SUCCESS' });
  }
  const diag = evaluateConfirmatoryDiagnostics({ offlinePlan: off, retainedRecordsByRoleKey: retained, physicalCaptures: [] });
  assert.equal(diag.diagnosticOnly, true);
  assert.equal(diag.canOverridePrimary, false);
  assert.equal(diag.coverage.all252Present, true);
  assert.equal(diag.coverage.primaryReusedWithoutDoubleCount, 36);
  assert.equal(diag.coverage.panel15SeedRecords, 180);
  assert.equal(diag.coverage.ablationExtraRecords, 72);

  // Partial coverage rejected
  retained.delete(off.batches[0].records[0].roleKey);
  const partial = evaluateConfirmatoryDiagnostics({ offlinePlan: off, retainedRecordsByRoleKey: retained, physicalCaptures: [] });
  assert.equal(partial.coverage.all252Present, false);
  assert.equal(partial.coverage.missingKeys.length, 1);
});

test('6. Runner enforces preflight rejection before attempt consumption, cleanup, timing, bytes, receipts & no-retry', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-runner-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
    const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
    const clock = makeFakeClock();
    const packetSha = 'a'.repeat(64);
    const liveReceipt = {
      format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
      packetSha256: packetSha,
      authorized: true,
      authorizedBatches: ['fit-1', 'fit-2'],
      automaticRetry: false,
      releasePromotionAuthorized: false,
      productionPromotionAuthorized: false,
      gateChangesAuthorized: false,
      syntheticTestOnly: true,
    };

    // a) Synthetic receipt rejected in live mode BEFORE attempt consumption
    const rej1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt: liveReceipt,
      store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
      invocationId: 'inv-live-rej-01', isDryRunForTestOnly: false,
    });
    assert.equal(rej1.status, 'REJECTED_PREFLIGHT');
    assert.equal(rej1.attemptConsumed, false);
    assert.match(rej1.error, /SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE/);

    // b) Low RAM rejected BEFORE attempt consumption
    const rej2 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt: liveReceipt,
      store, hostProbe: () => ({ availableMiB: 1024, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: makeGoodOutcome, clock, invocationId: 'inv-ram-rej-02', isDryRunForTestOnly: true,
    });
    assert.equal(rej2.status, 'REJECTED_PREFLIGHT');
    assert.equal(rej2.attemptConsumed, false);
    assert.match(rej2.error, /PRELAUNCH_RAM_BELOW_2048/);

    // c) Valid dry-run consumes attempt & completes fit-1
    const ok1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt: liveReceipt,
      store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
      invocationId: 'inv-fit1-ok-03', isDryRunForTestOnly: true,
    });
    assert.equal(ok1.status, 'VERIFIED_COMPLETED');
    assert.equal(ok1.attemptConsumed, true);
    assert.equal(ok1.completedUnits.length, 4);

    // d) Retry of fit-1 blocked (single-use attempt)
    assert.throws(() => runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt: liveReceipt,
      store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
      invocationId: 'inv-fit1-retry-04', isDryRunForTestOnly: true,
    }), /UNIT_ATTEMPT_ALREADY_CONSUMED/);

    // e) fit-2 without continuation receipt rejected BEFORE attempt consumption
    const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');
    const rejCont = runConfirmatoryPhysicalBatch({
      batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt: liveReceipt,
      priorBatchEvidence: { batchId: 'fit-1', attemptSha256: ok1.attemptSha256, transcriptSha256: ok1.transcriptSha256 },
      store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
      invocationId: 'inv-fit2-nocont-05', isDryRunForTestOnly: true,
    });
    assert.equal(rejCont.status, 'REJECTED_PREFLIGHT');
    assert.equal(rejCont.attemptConsumed, false);
    assert.match(rejCont.error, /CONTINUATION_RECEIPT_MISSING/);

    // f) Incomplete cleanup fails fit-2 and preserves evidence
    const cont12 = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
      templateOnly: false,
      authorized: true,
      ownerApproved: true,
      packetSha256: packetSha,
      fromBatch: 'fit-1',
      toBatch: 'fit-2',
      priorAttemptSha256: ok1.attemptSha256,
      priorTranscriptSha256: ok1.transcriptSha256,
      priorFinalizationSha256: ok1.finalizationSha256,
      priorObserverAckSha256: ok1.observerAckSha256,
      priorContinuationGrantSha256: ok1.continuationGrantSha256,
      priorObservedPostAckMs: ok1.observedPostAckElapsedMs,
      syntheticTestOnly: true,
    };
    const failClean = runConfirmatoryPhysicalBatch({
      batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt: liveReceipt, continuationReceipt: cont12,
      priorBatchEvidence: priorFromResult('fit-1', ok1),
      store, hostProbe: makeGoodHost,
      workerLauncher: u => ({ ...makeGoodOutcome(u), activeAfter: 1 }),
      clock, invocationId: 'inv-fit2-leak-06', isDryRunForTestOnly: true,
    });
    assert.equal(failClean.status, 'FAILED');
    assert.equal(failClean.attemptConsumed, true);
    assert.match(failClean.error, /CLEANUP_INCOMPLETE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. Offline slot skips persisted records on resume, stops on time/byte reserve, and cleans temp files', () => {
  // Note (AGENTS.md): Updated from P2's obsolete empty-store caller-supplied retainedRoleKeys setup (Defect A).
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-off-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, maxNewStudyBytes: 20 * 1024 * 1024, allowCreate: true });
    const off = buildConfirmatoryOfflinePlan(design);
    const clock = makeFakeClock();
    const packetSha = 'b'.repeat(64);
    const receipt = {
      format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: packetSha, authorized: true,
      authorizedBatches: ['offline-1', 'offline-2'], automaticRetry: false, releasePromotionAuthorized: false,
      productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
    };
    // Note (AGENTS.md): P6 requires mandatory on-disk predecessor observer-ack quartet on every transition.
    const priorHeldout3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-07' });
    const contH3ToOff1 = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'heldout-3', toBatch: 'offline-1',
      priorAttemptSha256: priorHeldout3.attemptSha256, priorTranscriptSha256: priorHeldout3.transcriptSha256,
      priorFinalizationSha256: priorHeldout3.finalizationSha256, priorObserverAckSha256: priorHeldout3.observerAckSha256,
      priorContinuationGrantSha256: priorHeldout3.continuationGrantSha256,
      priorObservedPostAckMs: priorHeldout3.observedPostAckMs,
      syntheticTestOnly: true,
    };
    // Run offline-1: 4 records x 60s = 240s > 225s effective window -> stops cleanly with 4 persisted records
    const res1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: contH3ToOff1, priorBatchEvidence: priorHeldout3,
      store,
      enginePredict: () => { clock.advance(60000); return { status: 'SUCCESS' }; },
      clock, invocationId: 'inv-off-01', isDryRunForTestOnly: true,
    });
    assert.equal(res1.status, 'VERIFIED_COMPLETED');
    assert.equal(res1.skippedCount, 0);
    assert.equal(res1.processedCount, 4);
    assert.equal(res1.persistedTotalCount, 4);
    assert.equal(res1.all252OutcomesRetained, false);
    assert.equal(res1.slotCleanPartialInvocation, true);
    assert.equal(res1.stopReason, 'INSUFFICIENT_TIME_RESERVE');

    // Resume in offline-2: skips the 4 verified disk records without redispatch
    const clock2 = makeFakeClock();
    const contOff1To2 = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'offline-1', toBatch: 'offline-2',
      priorAttemptSha256: res1.attemptSha256, priorTranscriptSha256: res1.transcriptSha256,
      priorFinalizationSha256: res1.finalizationSha256, priorObserverAckSha256: res1.observerAckSha256,
      priorContinuationGrantSha256: res1.continuationGrantSha256,
      priorObservedPostAckMs: res1.observedPostAckElapsedMs,
      syntheticTestOnly: true,
    };
    const res2 = runConfirmatoryOfflineSlot({
      slotId: 'offline-2', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: contOff1To2,
      priorBatchEvidence: priorFromResult('offline-1', res1),
      store,
      enginePredict: () => { clock2.advance(120000); return { status: 'SUCCESS' }; },
      clock: clock2, invocationId: 'inv-off-02', isDryRunForTestOnly: true,
    });
    assert.equal(res2.status, 'VERIFIED_COMPLETED');
    assert.equal(res2.skippedCount, 4);
    assert.equal(res2.processedCount, 2);
    assert.equal(res2.persistedTotalCount, 6);
    assert.equal(res2.stopReason, 'INSUFFICIENT_TIME_RESERVE');

    // Byte exhaustion test
    const tinyStore = createConfirmatoryStore({ studyDir: path.join(tmpDir, 'tiny'), maxNewStudyBytes: 1024, allowCreate: true });
    assert.throws(() => tinyStore.reserveForOfflineUnit('test-role'), /STORAGE_CAP_EXCEEDED/);

    // Interrupted atomic write cleans up temp file
    const intStore = createConfirmatoryStore({
      studyDir: path.join(tmpDir, 'int'), allowCreate: true,
      beforeRenameHook: () => { throw new Error('INJECTED_RENAME_IO_ERROR'); },
    });
    assert.throws(() => intStore.writeCompactArtifact('a.json', { ok: true }), /INJECTED_RENAME_IO_ERROR/);
    assert.equal(fs.existsSync(path.join(tmpDir, 'int/a.json')), false);
    assert.equal(fs.readdirSync(path.join(tmpDir, 'int')).filter(f => f.includes('.tmp.')).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('8. Standalone workflow estimate distinguishes 26 captures, 6 logical batches & 6-7 invocations', () => {
  const wf = estimateStandaloneWorkflow();
  assert.equal(wf.physicalCaptures, 26);
  assert.equal(wf.physicalStandaloneInvocations, 5);
  assert.equal(wf.offlineLogicalBatches, 6);
  assert.equal(wf.offlineUniqueRecords, 252);
  assert.equal(wf.totalStandaloneInvocationsNominal, 6);
  assert.equal(wf.totalStandaloneInvocationsContingency, 7);
});

function makePrimaryEvalFixture() {
  const segsC = [1, 2, 3, 4].map(n => makeSyntheticFitSegment('C', n));
  const segsV = [1, 2, 3, 4].map(n => makeSyntheticFitSegment('V', n));
  const lockedFitC = buildLockedPooledFit(segsC, 'C');
  const lockedFitV = buildLockedPooledFit(segsV, 'V');
  const captures = [
    ...segsC.map(s => ({ ...s, measured: makeValidMetrics(25, 50, 8, 0) })),
    ...segsV.map(s => ({ ...s, measured: makeValidMetrics(25, 50, 8, 0) })),
  ];
  const preds = new Map();
  for (const family of ['C', 'V']) {
    for (const rho of ['0.20', '0.50', '0.80']) {
      for (let rep = 1; rep <= 3; rep++) {
        captures.push({
          cellId: `heldout/${family}/${rho}/${rep}`, phase: 'heldout', family,
          engineeringValid: true, failures: [], measured: makeValidMetrics(25, 100, 8, 0), rows: segsC[0].rows.slice(0, 5),
        });
      }
      for (const seed of REGISTERED_PRIMARY_SEEDS) {
        const mP95 = family === 'V' && rho !== '0.20' ? 140 : 100;
        preds.set(`fit-4x-pooled|${family}|${rho}|M|${seed}`, { status: 'SUCCESS', seed, family, rho, candidate: 'M', fitTier: 'fit-4x-pooled', metrics: makeValidMetrics(25, mP95, 8, 0) });
        preds.set(`fit-4x-pooled|${family}|${rho}|D|${seed}`, { status: 'SUCCESS', seed, family, rho, candidate: 'D', fitTier: 'fit-4x-pooled', metrics: makeValidMetrics(25, 100, 8, 0) });
      }
    }
  }
  return { captures, lockedFitC, lockedFitV, preds };
}

test('9. Primary evaluator rejects repeated seed, unregistered seed, missing 1 of 36 primary records, and identity mismatch', () => {
  const { captures, lockedFitC, lockedFitV, preds } = makePrimaryEvalFixture();
  const s0 = REGISTERED_PRIMARY_SEEDS[0];

  // a) Repeated primary seed [s0, s0, s0] with 12 unique M/D records must NEVER award 54/54
  const preds12 = new Map([...preds.entries()].filter(([k]) => k.endsWith(`|${s0}`)));
  assert.equal(preds12.size, 12);
  assert.throws(
    () => evaluateConfirmatoryPrimary({
      physicalCaptures: captures, lockedFitC, lockedFitV,
      primaryPredictionSeeds: [s0, s0, s0], primaryPredictionsByRoleKey: preds12,
    }),
    /PRIMARY_SEED_DUPLICATE/
  );

  // b) Unregistered 3 distinct seeds rejected
  assert.throws(
    () => evaluateConfirmatoryPrimary({
      physicalCaptures: captures, lockedFitC, lockedFitV,
      primaryPredictionSeeds: [1, 2, 3], primaryPredictionsByRoleKey: preds,
    }),
    /PRIMARY_SEEDS_NOT_REGISTERED/
  );

  // c) Missing 1 of 36 distinct primary M/D records (35/36) cannot accept or complete
  const preds35 = new Map(preds);
  const droppedKey = `fit-4x-pooled|C|0.20|M|${s0}`;
  preds35.delete(droppedKey);
  const res35 = evaluateConfirmatoryPrimary({
    physicalCaptures: captures, lockedFitC, lockedFitV,
    primaryPredictionSeeds: [...REGISTERED_PRIMARY_SEEDS], primaryPredictionsByRoleKey: preds35,
  });
  assert.equal(res35.studyComplete, false);
  assert.equal(res35.confirmatoryNumericalAccepted, false);
  assert.equal(res35.distinctPrimaryRecordsValidCount, 35);
  assert.ok(res35.reasons.some(r => r.startsWith('MISSING_OR_FAILED_PRIMARY_RECORD:')));

  // d) Record seed identity mismatch rejected
  const predsBadId = new Map(preds);
  const badKey = `fit-4x-pooled|V|0.50|D|${REGISTERED_PRIMARY_SEEDS[1]}`;
  predsBadId.set(badKey, { ...preds.get(badKey), seed: s0 });
  assert.throws(
    () => evaluateConfirmatoryPrimary({
      physicalCaptures: captures, lockedFitC, lockedFitV,
      primaryPredictionSeeds: [...REGISTERED_PRIMARY_SEEDS], primaryPredictionsByRoleKey: predsBadId,
    }),
    /PRIMARY_RECORD_IDENTITY_MISMATCH/
  );
});

test('10. Offline runner rejects forged/duplicate/tampered offline plans BEFORE attempt consumption', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-plan-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const packetSha = 'e'.repeat(64);
    const receipt = {
      format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: packetSha, authorized: true,
      authorizedBatches: ['offline-1'], automaticRetry: false, releasePromotionAuthorized: false,
      productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
    };
    // Note (AGENTS.md): P6 requires mandatory on-disk predecessor observer-ack quartet on every transition.
    const prior = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-10' });
    const cont = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'heldout-3', toBatch: 'offline-1',
      priorAttemptSha256: prior.attemptSha256, priorTranscriptSha256: prior.transcriptSha256,
      priorFinalizationSha256: prior.finalizationSha256, priorObserverAckSha256: prior.observerAckSha256,
      priorContinuationGrantSha256: prior.continuationGrantSha256,
      priorObservedPostAckMs: prior.observedPostAckMs,
      syntheticTestOnly: true,
    };
    const clock = makeFakeClock();
    const attemptPath = path.join(tmpDir, 'attempts/attempt.offline-1.json');

    // a) Forged totalUniqueRecords: 252 with 1 batch / 1 fake record
    const forged = { totalUniqueRecords: 252, batches: [{ batchId: 'offline-1', records: [{ roleKey: 'fake' }] }] };
    const r1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: forged, packetSha256: packetSha, receipt,
      continuationReceipt: cont, priorBatchEvidence: prior, store,
      enginePredict: () => ({ status: 'SUCCESS' }), clock, invocationId: 'inv-forged-01', isDryRunForTestOnly: true,
    });
    assert.equal(r1.status, 'REJECTED_PREFLIGHT');
    assert.equal(r1.attemptConsumed, false);
    assert.equal(fs.existsSync(attemptPath), false);
    assert.ok(fs.existsSync(path.join(tmpDir, 'process-evidence/rejected/offline-1.rejected-inv-forged-01.json')));

    // b) Duplicate role across 6 batches of 42 (even with recomputed workHash & planHash)
    const valid = buildConfirmatoryOfflinePlan(design);
    const dupBatches = valid.batches.map((b, i) => {
      if (i !== 1) return b;
      const recs = [...b.records];
      recs[0] = valid.batches[0].records[0];
      return { ...b, records: recs, workHash: hash(recs.map(r => r.roleKey)) };
    });
    const dupBody = {
      version: valid.version, totalUniqueRecords: 252, primaryConfirmatoryRecords: 36,
      panel15SeedRecords: 180, ablationExtraRecords: 72, batches: dupBatches,
    };
    const dupPlan = { ...dupBody, planHash: hash(dupBody) };
    const r2 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: dupPlan, packetSha256: packetSha, receipt,
      continuationReceipt: cont, priorBatchEvidence: prior, store,
      enginePredict: () => ({ status: 'SUCCESS' }), clock, invocationId: 'inv-duprole-02', isDryRunForTestOnly: true,
    });
    assert.equal(r2.status, 'REJECTED_PREFLIGHT');
    assert.equal(r2.attemptConsumed, false);
    assert.match(r2.error, /OFFLINE_PLAN_DUPLICATE_ROLE/);
    assert.equal(fs.existsSync(attemptPath), false);

    // c) Tampered batch workHash rejected
    const badHashBatches = valid.batches.map((b, i) => i === 0 ? { ...b, workHash: '0'.repeat(64) } : b);
    const badHashPlan = { ...valid, batches: badHashBatches };
    assert.throws(() => validateOfflinePlanBeforeAttempt(badHashPlan), /OFFLINE_PLAN_BATCH_WORKHASH_MISMATCH/);

    // d) Tampered planHash rejected
    assert.throws(() => validateOfflinePlanBeforeAttempt({ ...valid, planHash: '0'.repeat(64) }), /OFFLINE_PLAN_HASH_MISMATCH/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('11. Offline runner enforces heldout-3 -> offline-1 and offline-1 -> offline-2 continuation receipts before attempt consumption', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-offcont-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const valid = buildConfirmatoryOfflinePlan(design);
    const packetSha = 'f'.repeat(64);
    const receipt = {
      format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: packetSha, authorized: true,
      authorizedBatches: ['offline-1', 'offline-2'], automaticRetry: false, releasePromotionAuthorized: false,
      productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
    };
    // Note (AGENTS.md): P6 requires mandatory on-disk predecessor observer-ack quartet on every transition.
    const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-11' });
    const clock = makeFakeClock();
    const attempt1Path = path.join(tmpDir, 'attempts/attempt.offline-1.json');
    const attempt2Path = path.join(tmpDir, 'attempts/attempt.offline-2.json');

    // a) Missing continuation receipt leaves attempt unused
    const rMissing = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: valid, packetSha256: packetSha, receipt,
      priorBatchEvidence: priorH3, store, enginePredict: () => ({ status: 'SUCCESS' }),
      clock, invocationId: 'inv-offcont-miss-01', isDryRunForTestOnly: true,
    });
    assert.equal(rMissing.status, 'REJECTED_PREFLIGHT');
    assert.equal(rMissing.attemptConsumed, false);
    assert.match(rMissing.error, /CONTINUATION_RECEIPT_MISSING/);
    assert.equal(fs.existsSync(attempt1Path), false);

    // b) Wrong fromBatch (heldout-2 instead of heldout-3) rejected
    const badFromCont = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'heldout-2', toBatch: 'offline-1',
      priorAttemptSha256: priorH3.attemptSha256, priorTranscriptSha256: priorH3.transcriptSha256,
      priorFinalizationSha256: priorH3.finalizationSha256, priorObserverAckSha256: priorH3.observerAckSha256,
      priorContinuationGrantSha256: priorH3.continuationGrantSha256,
      priorObservedPostAckMs: priorH3.observedPostAckMs, syntheticTestOnly: true,
    };
    const rWrongFrom = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: valid, packetSha256: packetSha, receipt,
      continuationReceipt: badFromCont, priorBatchEvidence: { ...priorH3, batchId: 'heldout-2' },
      store, enginePredict: () => ({ status: 'SUCCESS' }),
      clock, invocationId: 'inv-offcont-from-02', isDryRunForTestOnly: true,
    });
    assert.equal(rWrongFrom.status, 'REJECTED_PREFLIGHT');
    assert.equal(rWrongFrom.attemptConsumed, false);
    assert.match(rWrongFrom.error, /PRIOR_BATCH_ID_MISMATCH/);
    assert.equal(fs.existsSync(attempt1Path), false);

    // c) Synthetic continuation receipt rejected in live mode
    const validH3Cont = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'heldout-3', toBatch: 'offline-1',
      priorAttemptSha256: priorH3.attemptSha256, priorTranscriptSha256: priorH3.transcriptSha256,
      priorFinalizationSha256: priorH3.finalizationSha256, priorObserverAckSha256: priorH3.observerAckSha256,
      priorContinuationGrantSha256: priorH3.continuationGrantSha256,
      priorObservedPostAckMs: priorH3.observedPostAckMs, syntheticTestOnly: true,
    };
    const liveReceipt = { ...receipt, syntheticTestOnly: false };
    // Note (AGENTS.md): P6 checks live observer preflight before continuation; pass a sentinel live-shaped
    // observer so sub-case (c) still verifies SYNTHETIC_CONTINUATION_FORBIDDEN_IN_LIVE_MODE.
    const sentinelLiveObserver = () => { throw new Error('MUST_NOT_RUN'); };
    const rLiveSyn = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: valid, packetSha256: packetSha, receipt: liveReceipt,
      continuationReceipt: validH3Cont, priorBatchEvidence: priorH3, store, enginePredict: () => ({ status: 'SUCCESS' }),
      clock, invocationId: 'inv-offcont-live-03', completionObserver: sentinelLiveObserver, isDryRunForTestOnly: false,
    });
    assert.equal(rLiveSyn.status, 'REJECTED_PREFLIGHT');
    assert.equal(rLiveSyn.attemptConsumed, false);
    assert.match(rLiveSyn.error, /SYNTHETIC_CONTINUATION_FORBIDDEN_IN_LIVE_MODE/);
    assert.equal(fs.existsSync(attempt1Path), false);

    // d) Template-only continuation receipt rejected
    const rTemplate = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: valid, packetSha256: packetSha, receipt,
      continuationReceipt: { ...validH3Cont, templateOnly: true }, priorBatchEvidence: priorH3,
      store, enginePredict: () => ({ status: 'SUCCESS' }),
      clock, invocationId: 'inv-offcont-tmpl-04', isDryRunForTestOnly: true,
    });
    assert.equal(rTemplate.status, 'REJECTED_PREFLIGHT');
    assert.equal(rTemplate.attemptConsumed, false);
    assert.match(rTemplate.error, /CONTINUATION_IS_TEMPLATE/);
    assert.equal(fs.existsSync(attempt1Path), false);

    // e) Valid heldout-3 -> offline-1 succeeds even after prior preflight rejections (no permanent transcript collision!)
    const ok1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: valid, packetSha256: packetSha, receipt,
      continuationReceipt: validH3Cont, priorBatchEvidence: priorH3,
      store, enginePredict: () => { clock.advance(250000); return { status: 'SUCCESS' }; },
      clock, invocationId: 'inv-offcont-ok-05', isDryRunForTestOnly: true,
    });
    assert.equal(ok1.status, 'VERIFIED_COMPLETED');
    assert.equal(ok1.attemptConsumed, true);
    assert.ok(fs.existsSync(path.join(tmpDir, 'process-evidence/offline-1.process-transcript.json')));

    // f) offline-2 cannot reuse heldout-3 -> offline-1 continuation receipt
    const rReuse = runConfirmatoryOfflineSlot({
      slotId: 'offline-2', offlinePlan: valid, packetSha256: packetSha, receipt,
      continuationReceipt: validH3Cont, priorBatchEvidence: priorH3,
      store, enginePredict: () => ({ status: 'SUCCESS' }),
      clock, invocationId: 'inv-off2-reuse-06', isDryRunForTestOnly: true,
    });
    assert.equal(rReuse.status, 'REJECTED_PREFLIGHT');
    assert.equal(rReuse.attemptConsumed, false);
    assert.match(rReuse.error, /PRIOR_BATCH_ID_MISMATCH/);
    assert.equal(fs.existsSync(attempt2Path), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. Option C schema bounds hold and admit all 26 physical captures (22ms floor) + 252 offline records inside 64 MiB', () => {
  // a) Exact worst-case compact JSON schema checks (Zod-validated)
  const worstMs = Number('1.1111111111111112e-100');
  const worstTarget = 199.99999999999997;
  const rowBytes = validateCompactRowBound({
    id: 19999, scheduledMs: worstMs, targetMs: worstTarget, stubTargetMs: worstTarget,
    dispatchMs: worstMs, serviceStartMs: worstMs, serviceEndMs: worstMs,
    stubStartMs: worstMs, stubEndMs: worstMs, appReleaseMs: worstMs, terminalMs: worstMs, outcome: 'UNRESOLVED',
  });
  assert.ok(rowBytes <= OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact, `rowBytes=${rowBytes}`);
  const monBytes = validateCompactMonitorBound({ atMs: worstMs, availableMiB: 999999.9999999999, descendants: 32 });
  assert.ok(monBytes <= OPTION_C_SCHEMA_BOUNDS.maxMonitorBytesCompact, `monBytes=${monBytes}`);
  const arrBytes = Buffer.byteLength(
    JSON.stringify(canonical({ id: 19999, scheduledMs: worstMs, targetMs: worstTarget, stubTargetMs: worstTarget })) + ',',
    'utf8'
  );
  assert.ok(arrBytes <= OPTION_C_SCHEMA_BOUNDS.maxArrivalBytesCompact, `arrBytes=${arrBytes}`);

  // b) End-to-end worst-case 26 physical + 252 offline + 7 invocations reservation simulation at 22.0 ms floor
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-optc-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, maxNewStudyBytes: CONFIRMATORY_LIMITS.maxCumulativeStudyBytes, allowCreate: true });
    const counts = computeDeterministicConfirmatoryRootCounts(design, OPTION_C_SCHEMA_BOUNDS.minAssumedPooledFitTotalMeanMs);
    assert.equal(counts.fitRoots, 10307);
    assert.equal(counts.total26Roots, 95558);

    const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 22.0, V: 22.0 } });
    const allPhys = [...phys.fitUnits, ...phys.heldoutUnits];
    assert.equal(allPhys.length, 26);

    // Reserve and persist exact worst-case Option C single-copy persistent bytes for all 26 captures (incl. 26th capture!)
    const capDir = path.join(tmpDir, 'captures');
    fs.mkdirSync(capDir, { recursive: true });
    let lastPhysReservation = null;
    for (const u of allPhys) {
      lastPhysReservation = store.reserveForPhysicalUnit(u);
      const n = counts.perCaptureCounts[u.unitId];
      const persistentCaptureBytes =
        n * (OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact + OPTION_C_SCHEMA_BOUNDS.maxArrivalBytesCompact) +
        OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes +
        OPTION_C_SCHEMA_BOUNDS.maxPlanHeaderBytes +
        OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture * OPTION_C_SCHEMA_BOUNDS.maxMonitorBytesCompact;
      fs.writeFileSync(path.join(capDir, `${u.unitId.replace(/\//g, '_')}.bin`), Buffer.alloc(persistentCaptureBytes));
    }
    assert.ok(lastPhysReservation.projectedBytes <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes);

    // Add worst-case metadata budget for 7 standalone invocations
    const metaDir = path.join(tmpDir, 'metadata');
    fs.mkdirSync(metaDir, { recursive: true });
    fs.writeFileSync(
      path.join(metaDir, 'invocations.bin'),
      Buffer.alloc(OPTION_C_SCHEMA_BOUNDS.maxStandaloneInvocations * OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation)
    );

    // Reserve and persist exact worst-case 16,384 B for all 252 offline records (incl. 252nd record!)
    const off = buildConfirmatoryOfflinePlan(design);
    const allOffline = off.batches.flatMap(b => b.records);
    assert.equal(allOffline.length, 252);
    const recDir = path.join(tmpDir, 'records');
    fs.mkdirSync(recDir, { recursive: true });
    let lastOffReservation = null;
    for (const r of allOffline) {
      lastOffReservation = store.reserveForOfflineUnit(r.roleKey);
      fs.writeFileSync(
        path.join(recDir, `${hash({ roleKey: r.roleKey }).slice(0, 24)}.json`),
        Buffer.alloc(OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes)
      );
    }
    assert.ok(lastOffReservation.projectedBytes <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes);
    const integrity = store.verifyStudyIntegrity();
    assert.equal(integrity.verified, true);
    assert.ok(integrity.totalBytes <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes);

    // c) Oversized/non-schema offline record rejected strictly (P13 separates envelope vs buffer-cap guards)
    assert.throws(
      () => store.writeOfflineRecord('oversized-role', { payload: 'x'.repeat(OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes) }),
      /OFFLINE_RECORD_KEYS_INVALID/
    );
    assert.throws(
      () => assertOfflineRecordBufferWithinCaps(Buffer.alloc(OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes + 1, 0x61), 'oversized-role'),
      /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
    );

    // d) Over-cap extra reservation still rejected
    const headroom = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes - store.getTotalBytesUsed();
    assert.throws(() => store.reserveBytes(headroom + 1, 'OVER_CAP'), /STORAGE_CAP_EXCEEDED/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function priorFromResult(batchId, res) {
  return {
    batchId,
    attemptSha256: res.attemptSha256,
    transcriptSha256: res.transcriptSha256,
    finalizationSha256: res.finalizationSha256,
    observerAckSha256: res.observerAckSha256,
    continuationGrantSha256: res.continuationGrantSha256,
    observedPostAckMs: res.observedPostAckElapsedMs,
  };
}

function seedObservedPredecessor(store, unitId, { packetSha256, receipt, invocationId = 'inv-seed-pred-01', observedPostAckMs = 10, observerMode = 'SYNTHETIC_TEST_OBSERVER', syntheticTestOnly = true } = {}) {
  const recHash = hash(receipt ?? { seed: unitId });
  const att = store.consumeUnitAttemptAtomic(unitId, {
    invocationId,
    packetSha256,
    receiptSha256: recHash,
    startedAt: new Date(1798280000000).toISOString(),
    executionMode: syntheticTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY',
  });
  const tx = store.writeProcessTranscript(
    unitId,
    invocationId,
    {
      format: TRANSCRIPT_FORMAT,
      transcriptAuthority: 'WORKER_PROVISIONAL',
      eligibleForContinuation: false,
      workerOutcome: 'WORKER_CLEAN_PENDING_FINALIZATION',
      status: 'PROVISIONAL_PENDING_FINALIZATION',
      packetSha256,
      attemptSha256: att.sha256,
      completedUnits: [],
      error: null,
    },
    { attemptConsumedByThisInvocation: true }
  );
  const fin = store.writeFinalizationRecord(unitId, invocationId, {
    authority: 'WORKER_PROVISIONAL_FINALIZER',
    status: 'PROVISIONAL_AWAITING_OBSERVER',
    eligibleForContinuation: false,
    packetSha256,
    attemptSha256: att.sha256,
    transcriptSha256: tx.sha256,
    transcriptWriteElapsedMs: observedPostAckMs,
    maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    failureReason: null,
  });
  const obs = store.writeObserverAck(unitId, invocationId, {
    authority: 'INDEPENDENT_POST_RENAME_OBSERVER',
    status: 'OBSERVER_VERIFIED_COMPLETED',
    eligibleForContinuation: false,
    observerMode,
    syntheticTestOnly,
    observerId: 'synthetic-seed-observer',
    observerClockDomain: 'SYNTHETIC_FAKE_CLOCK',
    packetSha256,
    attemptSha256: att.sha256,
    transcriptSha256: tx.sha256,
    finalizationSha256: fin.sha256,
    workerStatus: 'PROVISIONAL_COMPLETED',
    workerOutcome: 'WORKER_CLEAN_PENDING_FINALIZATION',
    workerPostAckElapsedMs: observedPostAckMs,
    observedPostAckElapsedMs: observedPostAckMs,
  });
  const grant = store.writeContinuationGrant(
    unitId,
    invocationId,
    {
      packetSha256,
      attemptSha256: att.sha256,
      transcriptSha256: tx.sha256,
      finalizationSha256: fin.sha256,
      observerAckSha256: obs.sha256,
      observedPostAckElapsedMs: observedPostAckMs,
    },
    { isDryRunForTestOnly: syntheticTestOnly }
  );
  return {
    batchId: unitId,
    attemptSha256: att.sha256,
    transcriptSha256: tx.sha256,
    finalizationSha256: fin.sha256,
    observerAckSha256: obs.sha256,
    continuationGrantSha256: grant.sha256,
    observedPostAckMs,
  };
}

function makeOfflineTestFixtures(packetSha = 'a'.repeat(64)) {
  const receipt = {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: packetSha, authorized: true,
    authorizedBatches: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2'],
    automaticRetry: false, releasePromotionAuthorized: false,
    productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
  };
  const makeCont = (fromBatch, toBatch, prior) => ({
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
    packetSha256: packetSha, fromBatch, toBatch,
    priorAttemptSha256: prior.attemptSha256,
    priorTranscriptSha256: prior.transcriptSha256,
    priorFinalizationSha256: prior.finalizationSha256 ?? null,
    priorObserverAckSha256: prior.observerAckSha256 ?? null,
    priorContinuationGrantSha256: prior.continuationGrantSha256 ?? null,
    priorObservedPostAckMs: prior.observedPostAckMs ?? 0,
    syntheticTestOnly: true,
  });
  return { packetSha, receipt, makeCont };
}

function makeSyntheticLockedFitWithMean(family, targetMeanMs) {
  const appMean = targetMeanMs - 5.0;
  const segs = [1, 2, 3, 4].map(segNum => {
    const count = 1005;
    const rows = Array.from({ length: count }, (_, i) => {
      const start = 20000 + i * 200;
      const appDur = family === 'C' ? appMean : appMean + ((i % 3) - 1) * (appMean * 0.4);
      const stubDur = 5.0;
      return {
        id: i, scheduledMs: start, targetMs: 20, stubTargetMs: 5,
        dispatchMs: start + 0.1, serviceStartMs: start + 0.1,
        serviceEndMs: start + 0.1 + appDur,
        stubStartMs: start + 0.1 + appDur,
        stubEndMs: start + 0.1 + appDur + stubDur,
        appReleaseMs: start + 0.1 + appDur + stubDur,
        terminalMs: start + 0.1 + appDur + stubDur,
        outcome: 'SUCCESS',
      };
    });
    const cellId = `fit/${family}/${segNum}`;
    return {
      cellId, phase: 'fit', family, warmupMs: 20000, measurementMs: 240000,
      engineeringValid: true, failures: [], rows, captureHash: hash({ cellId, targetMeanMs, segNum }),
    };
  });
  return { segs, lockedFit: buildLockedPooledFit(segs, family) };
}

test('13. Empty-store 252-claimed-keys rejected with zero dispatch and fresh offline-1 rejects pre-existing records', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t13-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const off = buildConfirmatoryOfflinePlan(design);
    const all252 = off.batches.flatMap(b => b.records.map(r => r.roleKey));
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('1'.repeat(64));
    const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-13' });
    let engineCalls = 0;

    // a) Exact Defect A reproduction: empty store + 252 claimed retainedRoleKeys
    const resA = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off, retainedRoleKeys: new Set(all252),
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: () => { engineCalls++; throw new Error('ENGINE_MUST_NOT_BE_CALLED'); },
      clock: makeFakeClock(), invocationId: 'inv-t13-empty-01', isDryRunForTestOnly: true,
    });
    assert.equal(resA.status, 'REJECTED_PREFLIGHT');
    assert.equal(resA.attemptConsumed, false);
    assert.equal(engineCalls, 0);
    assert.match(resA.error, /RETAINED_ROLE_KEYS_MISMATCH_DISK/);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.offline-1.json')), false);
    assert.ok(fs.existsSync(path.join(tmpDir, 'process-evidence/rejected/offline-1.rejected-inv-t13-empty-01.json')));

    // b) Fresh offline-1 rejects unsupported pre-existing record on disk (and P13 rejects { ok: true } metrics)
    const r0 = off.batches[0].records[0];
    assert.throws(
      () => store.writeOfflineRecord(r0.roleKey, {
        format: OFFLINE_RECORD_FORMAT, version: 'RL-SV-CONFIRMATORY-R1', packetSha256: packetSha,
        slotId: 'offline-1', invocationId: 'stale-inv-0001',
        ...r0, fitHash: null, status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: { ok: true }, errorCode: null,
      }),
      /OFFLINE_METRICS_KEYS_INVALID/
    );
    store.writeOfflineRecord(r0.roleKey, {
      format: OFFLINE_RECORD_FORMAT, version: 'RL-SV-CONFIRMATORY-R1', packetSha256: packetSha,
      slotId: 'offline-1', invocationId: 'stale-inv-0001',
      ...r0, fitHash: null, status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0), errorCode: null,
    });
    const resB = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: () => { engineCalls++; return { status: 'SUCCESS' }; },
      clock: makeFakeClock(), invocationId: 'inv-t13-stale-02', isDryRunForTestOnly: true,
    });
    assert.equal(resB.status, 'REJECTED_PREFLIGHT');
    assert.equal(resB.attemptConsumed, false);
    assert.equal(engineCalls, 0);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.offline-1.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. Partial valid retention (SUCCESS + ERROR), exact resume with zero redispatch, and unresolved interrupted role', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t14-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const off = buildConfirmatoryOfflinePlan(design);
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('5'.repeat(64));
    const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-14' });
    const clock1 = makeFakeClock();
    const seen1 = [];
    const res1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: (entry) => {
        seen1.push(entry.roleKey);
        clock1.advance(60000);
        if (seen1.length === 2) throw new Error('SYNTHETIC_ENGINE_BOOM');
        return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) };
      },
      clock: clock1, invocationId: 'inv-t14-slot1-01', isDryRunForTestOnly: true,
    });
    assert.equal(res1.status, 'VERIFIED_COMPLETED');
    assert.equal(res1.processedCount, 4);
    assert.equal(res1.persistedSuccessCount, 3);
    assert.equal(res1.persistedErrorCount, 1);
    assert.equal(res1.all252OutcomesRetained, false);
    assert.equal(res1.slotCleanPartialInvocation, true);

    // Simulate an interrupted 5th role: admitted marker exists without durable record
    const interruptedRole = off.batches[0].records[4].roleKey;
    store.writeAdmittedRoleMarker(interruptedRole, { slotId: 'offline-1', invocationId: 'inv-t14-slot1-01', packetSha256: packetSha });

    // Resume in offline-2: skips 4 durable (3 SUCCESS + 1 ERROR) AND skips interrupted 5th role without auto-retry!
    const seen2 = [];
    const prior1 = priorFromResult('offline-1', res1);
    const res2 = runConfirmatoryOfflineSlot({
      slotId: 'offline-2', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('offline-1', 'offline-2', prior1),
      priorBatchEvidence: prior1, store,
      enginePredict: (entry) => { seen2.push(entry.roleKey); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
      clock: makeFakeClock(), invocationId: 'inv-t14-slot2-02', isDryRunForTestOnly: true,
    });
    assert.equal(res2.status, 'VERIFIED_COMPLETED');
    assert.equal(res2.skippedCount, 4);
    assert.equal(res2.unresolvedSkippedCount, 1);
    assert.equal(seen2.includes(interruptedRole), false);
    for (const k of seen1) assert.equal(seen2.includes(k), false);
    assert.equal(res2.processedCount, 247);
    assert.equal(res2.persistedTotalCount, 251);
    assert.equal(res2.unresolvedInterruptedCount, 1);
    assert.equal(res2.all252OutcomesRetained, false);
    assert.equal(res2.studyCompletionState, 'INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED');
    assert.equal(res2.slotCleanPartialInvocation, false);
    assert.notEqual(res2.stopReason, 'ALL_252_RECORDS_COMPLETE');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('15. Corrupted, stray, mismatched, stale, altered, and bad-predecessor records rejected before attempt consumption', () => {
  const off = buildConfirmatoryOfflinePlan(design);
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('8'.repeat(64));
  const priorH3 = { batchId: 'heldout-3', attemptSha256: '9'.repeat(64), transcriptSha256: 'a'.repeat(64) };
  const fitC = makeSyntheticLockedFitWithMean('C', 25.0).lockedFit;

  function setupSlot1() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t15-'));
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
    const clock = makeFakeClock();
    const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-15' });
    const res1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off, lockedFitC: fitC,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: () => { clock.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
      clock, invocationId: 'inv-t15-slot1-01', isDryRunForTestOnly: true,
    });
    assert.equal(res1.processedCount, 2);
    return { dir, store, res1, prior1: priorFromResult('offline-1', res1) };
  }

  const cases = [
    ['MALFORMED_JSON', (dir) => {
      const f = fs.readdirSync(path.join(dir, 'records'))[0];
      fs.writeFileSync(path.join(dir, 'records', f), '{broken', 'utf8');
    }, /RECORD_MALFORMED_JSON/],
    ['STRAY_FILE', (dir) => {
      fs.writeFileSync(path.join(dir, 'records', 'stray.txt'), 'nope', 'utf8');
    }, /RECORDS_UNEXPECTED_FILENAME/],
    ['ALTERED_RECORD_HASH', (dir) => {
      const f = fs.readdirSync(path.join(dir, 'records'))[0];
      const full = path.join(dir, 'records', f);
      const j = JSON.parse(fs.readFileSync(full, 'utf8'));
      j.seed = 123456;
      fs.writeFileSync(full, JSON.stringify(j), 'utf8');
    }, /RECORD_ROLE_FIELD_MISMATCH|RECORD_HASH_MISMATCH/],
    ['DUPLICATE_RECORD_FILENAME', (dir) => {
      const f = fs.readdirSync(path.join(dir, 'records'))[0];
      const content = fs.readFileSync(path.join(dir, 'records', f), 'utf8');
      fs.writeFileSync(path.join(dir, 'records', 'f'.repeat(24) + '.json'), content, 'utf8');
    }, /RECORD_FILENAME_ROLE_MISMATCH/],
    ['STALE_PACKET_SHA', (dir) => {
      const f = fs.readdirSync(path.join(dir, 'records'))[0];
      const full = path.join(dir, 'records', f);
      const j = JSON.parse(fs.readFileSync(full, 'utf8'));
      const { recordHash: _rh, ...body } = j;
      body.packetSha256 = '0'.repeat(64);
      fs.writeFileSync(full, JSON.stringify({ ...body, recordHash: hash(body) }), 'utf8');
    }, /RECORD_PACKET_SHA_MISMATCH/],
    ['BAD_PREDECESSOR_TRANSCRIPT_HASH', (dir) => {
      const p = path.join(dir, 'process-evidence/offline-1.process-transcript.json');
      fs.appendFileSync(p, ' ', 'utf8');
    }, /PREDECESSOR_TRANSCRIPT_DISK_HASH_MISMATCH/],
    ['MISSING_PREDECESSOR_ATTEMPT', (dir) => {
      fs.unlinkSync(path.join(dir, 'attempts/attempt.offline-1.json'));
    }, /PREDECESSOR_ATTEMPT_MISSING_ON_DISK/],
  ];

  for (const [label, corruptFn, expectedRe] of cases) {
    const { dir, store, prior1 } = setupSlot1();
    try {
      corruptFn(dir);
      const res2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, lockedFitC: fitC,
        packetSha256: packetSha, receipt, continuationReceipt: makeCont('offline-1', 'offline-2', prior1),
        priorBatchEvidence: prior1, store,
        enginePredict: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: `inv-t15-${label.slice(0, 8)}`, isDryRunForTestOnly: true,
      });
      assert.equal(res2.status, 'REJECTED_PREFLIGHT', label);
      assert.equal(res2.attemptConsumed, false, label);
      assert.match(res2.error, expectedRe, label);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.offline-2.json')), false, label);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('16. Partial 251/252 cannot claim completion; valid 252/252 reconciles SUCCESS vs ERROR cleanly', () => {
  const off = buildConfirmatoryOfflinePlan(design);
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('c'.repeat(64));
  const priorH3 = { batchId: 'heldout-3', attemptSha256: 'd'.repeat(64), transcriptSha256: 'e'.repeat(64) };

  // a) 251/252 partial run
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t16a-'));
  try {
    const store = createConfirmatoryStore({ studyDir: dirA, allowCreate: true });
    const priorH3A = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-16a' });
    const clock = makeFakeClock();
    let count = 0;
    const res = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3A),
      priorBatchEvidence: priorH3A, store,
      enginePredict: () => {
        count++;
        if (count === 251) clock.advance(230000);
        return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) };
      },
      clock, invocationId: 'inv-t16-251-01', isDryRunForTestOnly: true,
    });
    assert.equal(res.persistedTotalCount, 251);
    assert.equal(res.all252OutcomesRetained, false);
    assert.equal(res.all252Succeeded, false);
    assert.equal(res.studyCompletionState, 'PARTIAL_RETAINED');
    assert.notEqual(res.stopReason, 'ALL_252_RECORDS_COMPLETE');
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
  }

  // b) 252/252 all SUCCESS
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t16b-'));
  try {
    const store = createConfirmatoryStore({ studyDir: dirB, allowCreate: true });
    const priorH3B = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-16b' });
    const res = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3B),
      priorBatchEvidence: priorH3B, store,
      enginePredict: () => ({ status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }),
      clock: makeFakeClock(), invocationId: 'inv-t16-252ok-02', isDryRunForTestOnly: true,
    });
    assert.equal(res.persistedTotalCount, 252);
    assert.equal(res.persistedSuccessCount, 252);
    assert.equal(res.persistedErrorCount, 0);
    assert.equal(res.all252OutcomesRetained, true);
    assert.equal(res.all252Succeeded, true);
    assert.equal(res.studyCompletionState, 'ALL_252_OUTCOMES_RETAINED_ALL_SUCCESS');
    assert.equal(res.stopReason, 'ALL_252_RECORDS_COMPLETE');
    assert.equal(res.confirmatoryNumericalAccepted, false);
    assert.equal(res.releaseAccepted, false);
  } finally {
    fs.rmSync(dirB, { recursive: true, force: true });
  }

  // c) 251 SUCCESS + 1 ERROR (retained ERROR stays visible, NOT counted as success, and fails primary eval)
  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t16c-'));
  try {
    const store = createConfirmatoryStore({ studyDir: dirC, allowCreate: true });
    const priorH3C = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-16c' });
    const firstKey = off.batches[0].records[0].roleKey;
    const res = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3C),
      priorBatchEvidence: priorH3C, store,
      enginePredict: (entry) => entry.roleKey === firstKey
        ? { status: 'ERROR', errorCode: 'SYNTHETIC_FAILURE' }
        : { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) },
      clock: makeFakeClock(), invocationId: 'inv-t16-252err-03', isDryRunForTestOnly: true,
    });
    assert.equal(res.persistedTotalCount, 252);
    assert.equal(res.persistedSuccessCount, 251);
    assert.equal(res.persistedErrorCount, 1);
    assert.equal(res.all252OutcomesRetained, true);
    assert.equal(res.all252Succeeded, false);
    assert.equal(res.studyCompletionState, 'ALL_252_OUTCOMES_RETAINED_WITH_ERRORS');

    const { captures, lockedFitC, lockedFitV, preds } = makePrimaryEvalFixture();
    const predsWithErr = new Map(preds);
    predsWithErr.set(firstKey, { status: 'ERROR', errorCode: 'SYNTHETIC_FAILURE' });
    const evalRes = evaluateConfirmatoryPrimary({
      physicalCaptures: captures, lockedFitC, lockedFitV,
      primaryPredictionSeeds: [...REGISTERED_PRIMARY_SEEDS], primaryPredictionsByRoleKey: predsWithErr,
    });
    assert.equal(evalRes.confirmatoryNumericalAccepted, false);
    assert.equal(evalRes.studyComplete, false);
  } finally {
    fs.rmSync(dirC, { recursive: true, force: true });
  }
});

function persistSyntheticFitPhase(store, { segsC, segsV, packetSha256, receipt, makeCont, padToFullFitBytes = false }) {
  const segById = new Map([...segsC, ...segsV].map(s => [s.cellId, s]));
  const phys = buildConfirmatoryPhysicalPlan(design);
  const workerWithSeg = (unit) => {
    const seg = segById.get(unit.unitId);
    assert.ok(seg, `Missing synthetic fit segment: ${unit.unitId}`);
    return { ...makeGoodOutcome(unit), collection: { ...seg, packetSha256 } };
  };
  const fit1 = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
    design, packetSha256, receipt, store,
    hostProbe: makeGoodHost, workerLauncher: workerWithSeg,
    clock: makeFakeClock(), invocationId: 'inv-fit1-pers-01', isDryRunForTestOnly: true,
  });
  assert.equal(fit1.status, 'VERIFIED_COMPLETED', fit1.error ?? 'fit-1 failed');
  const prior1 = priorFromResult('fit-1', fit1);
  const fit2 = runConfirmatoryPhysicalBatch({
    batchId: 'fit-2',
    units: phys.fitUnits.filter(u => u.batchId === 'fit-2'),
    design, packetSha256, receipt,
    continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
    store, hostProbe: makeGoodHost, workerLauncher: workerWithSeg,
    clock: makeFakeClock(), invocationId: 'inv-fit2-pers-02', isDryRunForTestOnly: true,
  });
  assert.equal(fit2.status, 'VERIFIED_COMPLETED', fit2.error ?? 'fit-2 failed');
  if (padToFullFitBytes) {
    const fitAdm = admitFittingPhaseStorage({ store, design, remainingFitUnits: phys.fitUnits, remainingFitBatches: 2 });
    const extra = Math.max(0, fitAdm.projectedFinalPersistentBytes - store.getTotalBytesUsed());
    if (extra > 0) fs.writeFileSync(path.join(store.studyDir, 'fit-phase-persisted-pad.bin'), Buffer.alloc(extra));
  }
  return {
    fit1, fit2,
    prior2: priorFromResult('fit-2', fit2),
  };
}

test('17. Separate C/V locked-fit storage admission across 25/25, 22/22, 20/20, 20/25, 25/20, and infeasible 15/15 ms', () => {
  // Note (AGENTS.md): Updated fixture to persist genuine synthetic fit-1/fit-2 evidence per scenario (P4 Blocker 1 requires durable on-disk fit evidence).
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('a'.repeat(64));
  const results = {};
  for (const [label, meanC, meanV] of [['25/25', 25, 25], ['22/22', 22, 22], ['20/20', 20, 20], ['20/25', 20, 25], ['25/20', 25, 20], ['15/15', 15, 15]]) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t17-'));
    try {
      const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
      const fC = makeSyntheticLockedFitWithMean('C', meanC);
      const fV = makeSyntheticLockedFitWithMean('V', meanV);
      persistSyntheticFitPhase(store, { segsC: fC.segs, segsV: fV.segs, packetSha256: packetSha, receipt, makeCont, padToFullFitBytes: true });
      const adm = verifyAndAdmitRemainingStudyStorage({
        store, design,
        fitSegmentsC: fC.segs, fitSegmentsV: fV.segs,
        lockedFitC: fC.lockedFit, lockedFitV: fV.lockedFit,
        remainingPhysicalBatchIds: ['heldout-1', 'heldout-2', 'heldout-3'],
        remainingOfflineSlots: 2, verifiedPersistedOfflineCount: 0,
        packetSha256: packetSha, isDryRunForTestOnly: true,
      });
      results[label] = adm;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  assert.equal(results['25/25'].admitted, true);
  assert.equal(results['22/22'].admitted, true);
  // Actual execution-order peak for 20/20 fits inside 64 MiB (NO hard-coded 22 ms cutoff!)
  assert.equal(results['20/20'].admitted, true);
  assert.ok(results['20/20'].projectedPeakBytes > results['22/22'].projectedPeakBytes);
  assert.ok(results['22/22'].projectedPeakBytes > results['25/25'].projectedPeakBytes);
  // Asymmetric 20/25 and 25/20 must differ (separate C and V rates!)
  assert.notEqual(results['20/25'].projectedPeakBytes, results['25/20'].projectedPeakBytes);
  assert.notEqual(results['20/25'].heldoutPlans.totalHeldoutPlanBytes, results['25/20'].heldoutPlans.totalHeldoutPlanBytes);
  // Infeasible 15/15 exceeds 64 MiB and reports exact positive shortfallBytes
  assert.equal(results['15/15'].admitted, false);
  assert.ok(results['15/15'].shortfallBytes > 0);
  assert.equal(results['15/15'].projectedPeakBytes - results['15/15'].capBytes, results['15/15'].shortfallBytes);
  assert.equal(results['15/15'].peakStep, 'heldout/V/0.80/3:capture');
});

test('18. Exact-cap, 1-byte-over-cap, write-boundary schema enforcement, and stdout verified disposal', () => {
  // Note (AGENTS.md): Updated fixture to persist genuine synthetic fit-1/fit-2 evidence (P4 Blocker 1).
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t18-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('a'.repeat(64));
    const fC = makeSyntheticLockedFitWithMean('C', 22.0);
    const fV = makeSyntheticLockedFitWithMean('V', 22.0);
    persistSyntheticFitPhase(store, { segsC: fC.segs, segsV: fV.segs, packetSha256: packetSha, receipt, makeCont });
    const currentBytes = store.getTotalBytesUsed();
    const baseAdm = verifyAndAdmitRemainingStudyStorage({
      store, design, lockedFitC: fC.lockedFit, lockedFitV: fV.lockedFit,
      packetSha256: packetSha, isDryRunForTestOnly: true,
    });
    // Explicitly verify capture step peak includes study lock + transient stdout + monitor + plan + failure reserve
    const firstPlan = baseAdm.heldoutPlans.orderedPlans[0];
    const firstCapStep = baseAdm.stepTrace.find(s => s.step === `${firstPlan.unitId}:capture`);
    const expectedFirstCapPeak =
      currentBytes +
      STUDY_LOCK_MAX_BYTES +
      firstPlan.serializedBytes +
      OPTION_C_SCHEMA_BOUNDS.maxMonitorSamplesPerCapture * OPTION_C_SCHEMA_BOUNDS.maxMonitorBytesCompact +
      firstPlan.arrivalCount * OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact * 2 +
      OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes +
      FAILURE_EVIDENCE_RESERVE_BYTES;
    assert.equal(firstCapStep.projectedPeakBytes, expectedFirstCapPeak);
    // Exact cap admitted; 1 byte over cap rejected with shortfallBytes === 1
    const exactOk = verifyAndAdmitRemainingStudyStorage({
      store, design, lockedFitC: fC.lockedFit, lockedFitV: fV.lockedFit,
      packetSha256: packetSha, isDryRunForTestOnly: true, capBytes: baseAdm.projectedPeakBytes,
    });
    assert.equal(exactOk.admitted, true);
    assert.equal(exactOk.headroomBytes, 0);
    const over1 = verifyAndAdmitRemainingStudyStorage({
      store, design, lockedFitC: fC.lockedFit, lockedFitV: fV.lockedFit,
      packetSha256: packetSha, isDryRunForTestOnly: true, capBytes: baseAdm.projectedPeakBytes - 1,
    });
    assert.equal(over1.admitted, false);
    assert.equal(over1.shortfallBytes, 1);

    // Oversized collection header rejected at write time
    assert.throws(
      () => store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', note: 'x'.repeat(5000), rows: [] }),
      /COLLECTION_HEADER_CAP_EXCEEDED/
    );
    // Oversized monitor count (> 700) rejected at write time
    assert.throws(
      () => store.writeMonitorLog('fit/C/1', Array.from({ length: 701 }, (_, i) => ({ atMs: i, availableMiB: 2500, descendants: 1 }))),
      /MONITOR_SAMPLE_COUNT_EXCEEDED/
    );
    // Note (AGENTS.md): P6 collections are write-once immutable (0o444); P7 mandates a trusted non-deletable/non-writable pin
    // for every disposal. Migrate positive fixture to createSyntheticProtectedPinFixture + retain negative unpinned check.
    const subDir = path.join(tmpDir, 'stdout-sub');
    const subPin = createSyntheticProtectedPinFixture({ studyDir: subDir });
    const subStore = createConfirmatoryStore({ studyDir: subDir, allowCreate: true, fsOps: subPin.fsOps, collectionPinProvider: subPin.collectionPinProvider });
    // Bounded stdout writer enforces row count & refuses disposal before verified collection hash
    const writer = subStore.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
    const sampleRow = {
      id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
      dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
      stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26, outcome: 'SUCCESS',
    };
    writer.writeRow(sampleRow);
    assert.throws(() => writer.writeRow(sampleRow), /STDOUT_ROW_COUNT_EXCEEDED/);
    writer.close();
    const colWritten = subStore.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [sampleRow] }, { expectedRootCount: 1 });
    assert.throws(
      () => writer.disposeAfterVerifiedCommit({ collectionPath: colWritten.absPath, expectedCollectionSha256: '0'.repeat(64), allowSyntheticPinForTestOnly: true }),
      /COLLECTION_HASH_MISMATCH_FOR_STDOUT_DISPOSE/
    );
    assert.equal(fs.existsSync(writer.absPath), true);
    const disp = writer.disposeAfterVerifiedCommit({ collectionPath: colWritten.absPath, expectedCollectionSha256: colWritten.sha256, allowSyntheticPinForTestOnly: true });
    assert.equal(disp.disposed, true);
    assert.equal(fs.existsSync(writer.absPath), false);

    // Negative check: unpinned store refuses default disposal and preserves raw stdout bytes.
    const unpinnedDir = path.join(tmpDir, 'stdout-unpinned');
    const unpinnedStore = createConfirmatoryStore({ studyDir: unpinnedDir, allowCreate: true });
    const uw = unpinnedStore.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
    uw.writeRow(sampleRow);
    uw.close();
    const uRaw = fs.readFileSync(uw.absPath);
    const uCol = unpinnedStore.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [sampleRow] }, { expectedRootCount: 1 });
    assert.throws(
      () => uw.disposeAfterVerifiedCommit({ collectionPath: uCol.absPath, expectedCollectionSha256: uCol.sha256 }),
      /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE/
    );
    assert.equal(Buffer.compare(fs.readFileSync(uw.absPath), uRaw), 0);

    // Per-invocation metadata cap (65,536 B) enforced at write time
    assert.throws(
      () => store.writeProcessTranscript('fit-1', 'inv-meta-big-01', { dump: 'x'.repeat(70000) }, { attemptConsumedByThisInvocation: false }),
      /INVOCATION_METADATA_CAP_EXCEEDED/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('19. Stale fit/plan after reservation and multi-unit cumulative batch overflow rejected before attempt consumption', () => {
  // Note (AGENTS.md): Updated fixture to persist genuine synthetic fit-1/fit-2 evidence (P4 Blocker 1).
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t19-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('7'.repeat(64));
    const fC1 = makeSyntheticLockedFitWithMean('C', 25.0);
    const fV1 = makeSyntheticLockedFitWithMean('V', 25.0);
    const fC2 = makeSyntheticLockedFitWithMean('C', 24.0);
    const { prior2 } = persistSyntheticFitPhase(store, { segsC: fC1.segs, segsV: fV1.segs, packetSha256: packetSha, receipt, makeCont });
    const adm1 = verifyAndAdmitRemainingStudyStorage({
      store, design, lockedFitC: fC1.lockedFit, lockedFitV: fV1.lockedFit,
      packetSha256: packetSha, isDryRunForTestOnly: true,
    });
    const phys2 = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fC2.lockedFit, lockedFitV: fV1.lockedFit }).physicalPlan;
    const h1Units = phys2.heldoutUnits.filter(u => u.batchId === 'heldout-1');

    // Changed fit after reservation rejected BEFORE attempt consumption
    const rejStale = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: h1Units, design,
      fitSegmentsC: fC2.segs, fitSegmentsV: fV1.segs,
      lockedFitC: fC2.lockedFit, lockedFitV: fV1.lockedFit,
      expectedAdmission: adm1,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t19-stale-01', isDryRunForTestOnly: true,
    });
    assert.equal(rejStale.status, 'REJECTED_PREFLIGHT');
    assert.equal(rejStale.attemptConsumed, false);
    assert.match(rejStale.error, /CALLER_FIT_SEGMENTS_MISMATCH_DISK|ADMISSION_STALE_FIT_OR_PLAN_CHANGED/);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.heldout-1.json')), false);

    // Individual units fit in free space, but cumulative remaining study exceeds 64 MiB -> rejected!
    const phys1 = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fC1.lockedFit, lockedFitV: fV1.lockedFit }).physicalPlan;
    const h1Units1 = phys1.heldoutUnits.filter(u => u.batchId === 'heldout-1');
    fs.writeFileSync(path.join(tmpDir, 'prior-bytes.bin'), Buffer.alloc(30 * 1024 * 1024));
    const singleUnitOk = store.reserveForPhysicalUnit(h1Units1[0]);
    assert.ok(singleUnitOk.projectedBytes <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes);
    const rejCum = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: h1Units1, design,
      lockedFitC: fC1.lockedFit, lockedFitV: fV1.lockedFit,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t19-cum-02', isDryRunForTestOnly: true,
    });
    assert.equal(rejCum.status, 'REJECTED_PREFLIGHT');
    assert.equal(rejCum.attemptConsumed, false);
    assert.match(rejCum.error, /STORAGE_REMAINING_STUDY_CAP_EXCEEDED/);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.heldout-1.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('20. Fit evidence preserved and heldout-1 attempt remains unconsumed after storage rejection', () => {
  // Note (AGENTS.md): Updated fixture to persist genuine 15/15 synthetic fit-1/fit-2 evidence (P4 Blocker 1).
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p3-t20-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('f'.repeat(64));
    const fC15 = makeSyntheticLockedFitWithMean('C', 15.0);
    const fV15 = makeSyntheticLockedFitWithMean('V', 15.0);
    const { prior2 } = persistSyntheticFitPhase(store, {
      segsC: fC15.segs, segsV: fV15.segs, packetSha256: packetSha, receipt, makeCont, padToFullFitBytes: true,
    });

    const hoPlan = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fC15.lockedFit, lockedFitV: fV15.lockedFit }).physicalPlan;
    const rejH1 = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: hoPlan.heldoutUnits.filter(u => u.batchId === 'heldout-1'), design,
      fitSegmentsC: fC15.segs, fitSegmentsV: fV15.segs,
      lockedFitC: fC15.lockedFit, lockedFitV: fV15.lockedFit,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t20-h1rej-03', isDryRunForTestOnly: true,
    });
    assert.equal(rejH1.status, 'REJECTED_PREFLIGHT');
    assert.equal(rejH1.attemptConsumed, false);
    assert.match(rejH1.error, /STORAGE_REMAINING_STUDY_CAP_EXCEEDED/);
    assert.ok(rejH1.admission.shortfallBytes > 0);
    // Fit evidence preserved; heldout-1 attempt absent!
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.fit-1.json')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.fit-2.json')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.heldout-1.json')), false);
    assert.equal(fs.readdirSync(path.join(tmpDir, 'captures')).length, 8);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('21. Blocker 1 fix: forged 15->25 ms means with unchanged hashes, stale stats, and replacement fits rejected before attempt', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t21-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('a'.repeat(64));
    const fC15 = makeSyntheticLockedFitWithMean('C', 15.0);
    const fV15 = makeSyntheticLockedFitWithMean('V', 15.0);
    const { prior2 } = persistSyntheticFitPhase(store, {
      segsC: fC15.segs, segsV: fV15.segs, packetSha256: packetSha, receipt, makeCont, padToFullFitBytes: true,
    });

    // a) Both families forged 15 -> 25 with unchanged fitHash
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store, design,
        fitSegmentsC: fC15.segs, fitSegmentsV: fV15.segs,
        lockedFitC: { ...fC15.lockedFit, totalMeanMs: 25 },
        lockedFitV: { ...fV15.lockedFit, totalMeanMs: 25 },
        packetSha256: packetSha, isDryRunForTestOnly: true,
      }),
      /LOCKED_FIT_C_BODY_MISMATCH/
    );
    // b) C-only forged
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store, design,
        lockedFitC: { ...fC15.lockedFit, totalMeanMs: 25 },
        lockedFitV: fV15.lockedFit,
        packetSha256: packetSha, isDryRunForTestOnly: true,
      }),
      /LOCKED_FIT_C_BODY_MISMATCH/
    );
    // c) V-only forged
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store, design,
        lockedFitC: fC15.lockedFit,
        lockedFitV: { ...fV15.lockedFit, totalMeanMs: 25 },
        packetSha256: packetSha, isDryRunForTestOnly: true,
      }),
      /LOCKED_FIT_V_BODY_MISMATCH/
    );
    // d) Changed component stat / provenance with stale hash
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store, design,
        lockedFitC: { ...fC15.lockedFit, meanMs: 99 },
        lockedFitV: fV15.lockedFit,
        packetSha256: packetSha, isDryRunForTestOnly: true,
      }),
      /LOCKED_FIT_C_BODY_MISMATCH/
    );
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store, design,
        lockedFitC: fC15.lockedFit,
        lockedFitV: { ...fV15.lockedFit, sourceCaptureHashes: ['0'.repeat(64)] },
        packetSha256: packetSha, isDryRunForTestOnly: true,
      }),
      /LOCKED_FIT_V_BODY_MISMATCH/
    );
    // e) Self-consistent replacement 25/25 fits differing from locked 15/15 disk evidence
    const fC25 = makeSyntheticLockedFitWithMean('C', 25.0);
    const fV25 = makeSyntheticLockedFitWithMean('V', 25.0);
    const hoPlan25 = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fC25.lockedFit, lockedFitV: fV25.lockedFit }).physicalPlan;
    const rej = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: hoPlan25.heldoutUnits.filter(u => u.batchId === 'heldout-1'), design,
      lockedFitC: fC25.lockedFit, lockedFitV: fV25.lockedFit,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t21-repl-01', isDryRunForTestOnly: true,
    });
    assert.equal(rej.status, 'REJECTED_PREFLIGHT');
    assert.equal(rej.attemptConsumed, false);
    assert.match(rej.error, /LOCKED_FIT_C_HASH_MISMATCH/);
    assert.equal(fs.existsSync(path.join(tmpDir, 'attempts/attempt.heldout-1.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('22. Absent/missing/tampered fit evidence, batch unit tampering, and heldout-1->2 immutable planIdentityHash', () => {
  // a) Absent on-disk fit evidence rejected even if caller passes segments & fits
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t22e-'));
  try {
    const emptyStore = createConfirmatoryStore({ studyDir: emptyDir, allowCreate: true });
    const fC = makeSyntheticLockedFitWithMean('C', 25.0);
    const fV = makeSyntheticLockedFitWithMean('V', 25.0);
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store: emptyStore, design, fitSegmentsC: fC.segs, fitSegmentsV: fV.segs,
        lockedFitC: fC.lockedFit, lockedFitV: fV.lockedFit,
        packetSha256: 'a'.repeat(64), isDryRunForTestOnly: true,
      }),
      /FIT_ATTEMPT_MISSING:fit-1/
    );
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }

  // b) Tampered fit capture file hash rejected
  const tampDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t22t-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tampDir, allowCreate: true });
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('a'.repeat(64));
    const fC = makeSyntheticLockedFitWithMean('C', 25.0);
    const fV = makeSyntheticLockedFitWithMean('V', 25.0);
    persistSyntheticFitPhase(store, { segsC: fC.segs, segsV: fV.segs, packetSha256: packetSha, receipt, makeCont });
    // Note (AGENTS.md): P6 marks collections read-only (0o444); clear attribute to simulate tampering.
    const tampColPath = path.join(tampDir, 'captures/fit_V_4.collection.json');
    fs.chmodSync(tampColPath, 0o666);
    fs.appendFileSync(tampColPath, ' ', 'utf8');
    assert.throws(
      () => verifyAndAdmitRemainingStudyStorage({
        store, design, packetSha256: packetSha, isDryRunForTestOnly: true,
      }),
      /FIT_SEGMENT_FILE_HASH_MISMATCH:fit\/V\/4/
    );
  } finally {
    fs.rmSync(tampDir, { recursive: true, force: true });
  }

  // c) Missing/duplicate/reordered units & altered plan fields preserving seed+rate; valid heldout-1 -> heldout-2
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t22u-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, allowCreate: true });
    const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('b'.repeat(64));
    const fC = makeSyntheticLockedFitWithMean('C', 25.0);
    const fV = makeSyntheticLockedFitWithMean('V', 20.0); // Asymmetric C=25, V=20
    const { prior2 } = persistSyntheticFitPhase(store, { segsC: fC.segs, segsV: fV.segs, packetSha256: packetSha, receipt, makeCont });
    const hoPlan = generateAllHeldoutPlansFromLockedFits(design, { lockedFitC: fC.lockedFit, lockedFitV: fV.lockedFit }).physicalPlan;
    const h1 = hoPlan.heldoutUnits.filter(u => u.batchId === 'heldout-1');
    const h2 = hoPlan.heldoutUnits.filter(u => u.batchId === 'heldout-2');

    // Missing unit
    const rMiss = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: h1.slice(0, 5), design,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t22-miss-01', isDryRunForTestOnly: true,
    });
    assert.equal(rMiss.status, 'REJECTED_PREFLIGHT');
    assert.match(rMiss.error, /BATCH_UNIT_COUNT_MISMATCH/);

    // Duplicate unit
    const rDup = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: [h1[0], h1[0], ...h1.slice(2)], design,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t22-dup-02', isDryRunForTestOnly: true,
    });
    assert.equal(rDup.status, 'REJECTED_PREFLIGHT');
    assert.match(rDup.error, /BATCH_UNIT_ORDER_OR_DUPLICATE_MISMATCH/);

    // Reordered units
    const rReord = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: [h1[1], h1[0], ...h1.slice(2)], design,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t22-reord-03', isDryRunForTestOnly: true,
    });
    assert.equal(rReord.status, 'REJECTED_PREFLIGHT');
    assert.match(rReord.error, /BATCH_UNIT_ORDER_OR_DUPLICATE_MISMATCH/);

    // Altered measurementMs preserving streamSeed and rateRps
    const rAlt = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: [{ ...h1[0], measurementMs: 1000 }, ...h1.slice(1)], design,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t22-alt-04', isDryRunForTestOnly: true,
    });
    assert.equal(rAlt.status, 'REJECTED_PREFLIGHT');
    assert.match(rAlt.error, /UNIT_PLAN_MISMATCH_AFTER_ADMISSION/);

    // Valid heldout-1 then heldout-2 shares exact immutable planIdentityHash while admissionHash changes with disk usage
    const okH1 = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-1', units: h1, design,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', prior2),
      priorBatchEvidence: prior2, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t22-h1ok-05', isDryRunForTestOnly: true,
    });
    assert.equal(okH1.status, 'VERIFIED_COMPLETED', okH1.error ?? '');
    const priorH1 = priorFromResult('heldout-1', okH1);
    const okH2 = runConfirmatoryPhysicalBatch({
      batchId: 'heldout-2', units: h2, design,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-1', 'heldout-2', priorH1),
      priorBatchEvidence: priorH1, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t22-h2ok-06', isDryRunForTestOnly: true,
    });
    assert.equal(okH2.status, 'VERIFIED_COMPLETED', okH2.error ?? '');
    assert.equal(okH1.planIdentityHash, okH2.planIdentityHash);
    assert.notEqual(okH1.admissionHash, okH2.admissionHash);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('23. Blocker 2 fix: altered metric/error with recomputed recordHash, missing storeRecordsHash, and bad predecessor rejected', () => {
  const off = buildConfirmatoryOfflinePlan(design);
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('8'.repeat(64));
  const priorH3 = { batchId: 'heldout-3', attemptSha256: '9'.repeat(64), transcriptSha256: 'a'.repeat(64) };

  function setupSlot1(withError = false) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t23-'));
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
    const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-23' });
    const clock = makeFakeClock();
    let idx = 0;
    const res1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: () => {
        idx++;
        clock.advance(120000);
        if (withError && idx === 1) return { status: 'ERROR', errorCode: 'ENGINE_TIMEOUT' };
        return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) };
      },
      clock, invocationId: 'inv-t23-slot1-01', isDryRunForTestOnly: true,
    });
    assert.equal(res1.processedCount, 2);
    return { dir, store, res1, prior1: priorFromResult('offline-1', res1) };
  }

  // a) Exact Blocker 2 reproduction: metrics.p95Ms -> 99 + recomputed recordHash
  {
    const { dir, store, prior1 } = setupSlot1(false);
    try {
      const f = fs.readdirSync(path.join(dir, 'records')).sort()[0];
      const full = path.join(dir, 'records', f);
      const { recordHash: _rh, ...body } = JSON.parse(fs.readFileSync(full, 'utf8'));
      body.metrics = { ...body.metrics, p95Ms: 99 };
      fs.writeFileSync(full, JSON.stringify({ ...body, recordHash: hash(body) }), 'utf8');
      let calls = 0;
      const res2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off,
        packetSha256: packetSha, receipt, continuationReceipt: makeCont('offline-1', 'offline-2', prior1),
        priorBatchEvidence: prior1, store,
        enginePredict: () => { calls++; throw new Error('MUST_NOT_DISPATCH'); },
        clock: { nowMs: () => 0, advance: () => {}, isoNow: () => new Date(1798280000000).toISOString() },
        invocationId: 'inv-t23-p95-02', isDryRunForTestOnly: true,
      });
      assert.equal(res2.status, 'REJECTED_PREFLIGHT');
      assert.equal(res2.attemptConsumed, false);
      assert.equal(calls, 0);
      assert.match(res2.error, /PRIOR_STORE_RECORDS_HASH_MISMATCH/);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.offline-2.json')), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Altered ERROR errorCode + recomputed recordHash
  {
    const { dir, store, prior1 } = setupSlot1(true);
    try {
      const recDir = path.join(dir, 'records');
      const errFile = fs.readdirSync(recDir).find(fn => JSON.parse(fs.readFileSync(path.join(recDir, fn), 'utf8')).status === 'ERROR');
      const full = path.join(recDir, errFile);
      const { recordHash: _rh, ...body } = JSON.parse(fs.readFileSync(full, 'utf8'));
      body.errorCode = 'ENGINE_WALL_EXCEEDED';
      fs.writeFileSync(full, JSON.stringify({ ...body, recordHash: hash(body) }), 'utf8');
      const res2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off,
        packetSha256: packetSha, receipt, continuationReceipt: makeCont('offline-1', 'offline-2', prior1),
        priorBatchEvidence: prior1, store,
        enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
        clock: makeFakeClock(), invocationId: 'inv-t23-err-03', isDryRunForTestOnly: true,
      });
      assert.equal(res2.status, 'REJECTED_PREFLIGHT');
      assert.equal(res2.attemptConsumed, false);
      assert.match(res2.error, /PRIOR_STORE_RECORDS_HASH_MISMATCH/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Missing / malformed predecessor storeRecordsHash (no count-only fallback) & failed predecessor status
  for (const [label, mutateTx, expectedRe] of [
    ['MISSING_HASH', (tx) => { delete tx.storeRecordsHash; }, /PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID/],
    ['MALFORMED_HASH', (tx) => { tx.storeRecordsHash = 'not-a-hash'; }, /PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID/],
    ['FAILED_STATUS', (tx) => { tx.status = 'FAILED'; tx.error = 'BOOM'; }, /PREDECESSOR_TRANSCRIPT_NOT_VERIFIED_COMPLETED/],
  ]) {
    const { dir, store } = setupSlot1(false);
    try {
      const txPath = path.join(dir, 'process-evidence/offline-1.process-transcript.json');
      const finPath = path.join(dir, 'process-evidence/offline-1.finalization.json');
      const obsPath = path.join(dir, 'process-evidence/offline-1.observer-ack.json');
      const grantPath = path.join(dir, 'process-evidence/offline-1.continuation-grant.json');
      const tx = JSON.parse(fs.readFileSync(txPath, 'utf8'));
      mutateTx(tx);
      fs.writeFileSync(txPath, JSON.stringify(canonical(tx)) + '\n', 'utf8');
      const newTxSha = sha256File(txPath);
      // Note (AGENTS.md): In P6/P11, re-bind the synthetic fixture's provisional finalization, observer-ack
      // & continuation-grant records to the mutated transcript so MISSING_HASH/MALFORMED_HASH verify
      // PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID independently of predecessor hash guards.
      if (label !== 'FAILED_STATUS' && fs.existsSync(finPath) && fs.existsSync(obsPath) && fs.existsSync(grantPath)) {
        const { finalizationHash: _fh, ...finBody } = JSON.parse(fs.readFileSync(finPath, 'utf8'));
        finBody.transcriptSha256 = newTxSha;
        fs.writeFileSync(finPath, JSON.stringify(canonical({ ...finBody, finalizationHash: hash(finBody) })) + '\n', 'utf8');
        const newFinSha = sha256File(finPath);
        const { ackHash: _ah, ...obsBody } = JSON.parse(fs.readFileSync(obsPath, 'utf8'));
        obsBody.transcriptSha256 = newTxSha;
        obsBody.finalizationSha256 = newFinSha;
        fs.writeFileSync(obsPath, JSON.stringify(canonical({ ...obsBody, ackHash: hash(obsBody) })) + '\n', 'utf8');
        const newObsSha = sha256File(obsPath);
        const { grantHash: _gh, ...grantBody } = JSON.parse(fs.readFileSync(grantPath, 'utf8'));
        grantBody.transcriptSha256 = newTxSha;
        grantBody.finalizationSha256 = newFinSha;
        grantBody.observerAckSha256 = newObsSha;
        fs.writeFileSync(grantPath, JSON.stringify(canonical({ ...grantBody, grantHash: hash(grantBody) })) + '\n', 'utf8');
      }
      const newPrior = {
        batchId: 'offline-1',
        attemptSha256: sha256File(path.join(dir, 'attempts/attempt.offline-1.json')),
        transcriptSha256: newTxSha,
        finalizationSha256: sha256File(finPath),
        observerAckSha256: sha256File(obsPath),
        continuationGrantSha256: sha256File(grantPath),
        observedPostAckMs: 0,
      };
      const res2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off,
        packetSha256: packetSha, receipt, continuationReceipt: makeCont('offline-1', 'offline-2', newPrior),
        priorBatchEvidence: newPrior, store,
        enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
        clock: makeFakeClock(), invocationId: `inv-t23-${label.slice(0, 6)}`, isDryRunForTestOnly: true,
      });
      assert.equal(res2.status, 'REJECTED_PREFLIGHT', label);
      assert.equal(res2.attemptConsumed, false, label);
      assert.match(res2.error, expectedRe, label);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.offline-2.json')), false, label);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('24. Exclusive study lock contention and mid-invocation retained-subset tampering fail closed', () => {
  const off = buildConfirmatoryOfflinePlan(design);
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('c'.repeat(64));
  const priorH3 = { batchId: 'heldout-3', attemptSha256: 'd'.repeat(64), transcriptSha256: 'e'.repeat(64) };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p4-t24-'));
  try {
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
    const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-24' });
    // a) Concurrent exclusive lock contention rejects preflight without releasing existing lock
    const heldLock = store.acquireStudyLock({ unitId: 'offline-1', invocationId: 'inv-owner-lock-01', packetSha256: packetSha });
    const rContend = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
      clock: makeFakeClock(), invocationId: 'inv-contender-02', isDryRunForTestOnly: true,
    });
    assert.equal(rContend.status, 'REJECTED_PREFLIGHT');
    assert.equal(rContend.attemptConsumed, false);
    assert.match(rContend.error, /STUDY_LOCK_HELD/);
    assert.equal(fs.existsSync(heldLock.lockPath), true);
    heldLock.release();

    // b) Run valid offline-1 persisting 2 records, then tamper one during offline-2 execution
    const clock1 = makeFakeClock();
    const res1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3),
      priorBatchEvidence: priorH3, store,
      enginePredict: () => { clock1.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
      clock: clock1, invocationId: 'inv-t24-slot1-03', isDryRunForTestOnly: true,
    });
    assert.equal(res1.processedCount, 2);
    const prior1 = priorFromResult('offline-1', res1);
    const clock2 = makeFakeClock();
    let tamperedOnce = false;
    const res2 = runConfirmatoryOfflineSlot({
      slotId: 'offline-2', offlinePlan: off,
      packetSha256: packetSha, receipt, continuationReceipt: makeCont('offline-1', 'offline-2', prior1),
      priorBatchEvidence: prior1, store,
      enginePredict: () => {
        if (!tamperedOnce) {
          tamperedOnce = true;
          const recDir = path.join(dir, 'records');
          const firstFn = fs.readdirSync(recDir).sort()[0];
          const full = path.join(recDir, firstFn);
          const { recordHash: _rh, ...body } = JSON.parse(fs.readFileSync(full, 'utf8'));
          body.metrics = { ...body.metrics, p95Ms: 123 };
          fs.writeFileSync(full, JSON.stringify({ ...body, recordHash: hash(body) }), 'utf8');
        }
        clock2.advance(120000);
        return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) };
      },
      clock: clock2, invocationId: 'inv-t24-slot2-04', isDryRunForTestOnly: true,
    });
    assert.equal(res2.status, 'FAILED');
    assert.equal(res2.attemptConsumed, true);
    assert.equal(res2.all252OutcomesRetained, false);
    assert.equal(res2.studyCompletionState, 'INCOMPLETE_RETAINED_SUBSET_TAMPERED');
    assert.match(res2.error, /RETAINED_SUBSET_MUTATED_MID_INVOCATION/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('25. Blocker A physical (fit-1->fit-2) & fit reconstruction finalization guard + exact boundary timing (4999/5000/5001 ms)', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('1'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  // a) Exact boundary timing on transcript write: 4999 PASS, 5000 PASS, 5001 FAIL
  for (const [delayMs, expectPass] of [[4999, true], [5000, true], [5001, false]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t25-bnd-'));
    try {
      const clock = makeFakeClock();
      let finWriteAttempts = 0;
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('fit-1.process-transcript.json')) clock.advance(delayMs);
          if (absPath.endsWith('fit-1.finalization.json')) finWriteAttempts++;
        },
      });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
        invocationId: `inv-t25-bnd-${delayMs}`, isDryRunForTestOnly: true,
      });
      const tx = JSON.parse(fs.readFileSync(path.join(dir, 'process-evidence/fit-1.process-transcript.json'), 'utf8'));
      assert.equal(tx.eligibleForContinuation, false, `tx must never self-certify (${delayMs})`);
      assert.equal(tx.format, TRANSCRIPT_FORMAT);
      if (expectPass) {
        assert.equal(finWriteAttempts, 1, `${delayMs} ms must write finalization once`);
        assert.equal(r1.status, 'VERIFIED_COMPLETED', `${delayMs} ms must pass`);
        assert.equal(r1.eligibleForContinuation, true);
        assert.ok(r1.finalizationSha256);
        assert.equal(r1.transcriptWriteElapsedMs, delayMs);
      } else {
        assert.equal(finWriteAttempts, 1, 'transcript overrun must short-circuit directly to FAILED without attempting FINALIZED_VERIFIED');
        assert.equal(r1.status, 'FAILED', `${delayMs} ms must fail`);
        assert.equal(r1.eligibleForContinuation, false);
        assert.equal(r1.finalizationSha256, null);
        assert.match(r1.error, /POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/);
        // Exact Blocker A physical repro: fit-2 MUST reject even with matching continuation receipt!
        let fit2WorkerCalls = 0;
        const prior1 = {
          batchId: 'fit-1',
          attemptSha256: r1.attemptSha256,
          transcriptSha256: r1.transcriptSha256,
          finalizationSha256: '0'.repeat(64),
          observerAckSha256: '0'.repeat(64),
          continuationGrantSha256: '0'.repeat(64),
          observedPostAckMs: 0,
        };
        const r2 = runConfirmatoryPhysicalBatch({
          batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
          continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
          store, hostProbe: makeGoodHost,
          workerLauncher: (u) => { fit2WorkerCalls++; return makeGoodOutcome(u); },
          clock: makeFakeClock(), invocationId: 'inv-t25-fit2-rej', isDryRunForTestOnly: true,
        });
        assert.equal(r2.status, 'REJECTED_PREFLIGHT');
        assert.equal(r2.attemptConsumed, false);
        assert.equal(fit2WorkerCalls, 0);
        assert.match(r2.error, /PREDECESSOR_FINALIZATION_DISK_HASH_MISMATCH:fit-1|PREDECESSOR_FINALIZATION_NOT_VERIFIED:fit-1:FAILED/);
        assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.fit-2.json')), false);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Combined fault: 5001 ms transcript write PLUS IO_ERROR on finalization.json write
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t25-comb-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('fit-1.process-transcript.json')) clock.advance(5001);
          if (absPath.endsWith('fit-1.finalization.json')) throw new Error('INJECTED_FIN_IO_ERROR');
        },
      });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
        invocationId: 'inv-t25-comb-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'FAILED');
      assert.equal(r1.eligibleForContinuation, false);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization.json')), false);
      const prior1 = {
        batchId: 'fit-1',
        attemptSha256: r1.attemptSha256,
        transcriptSha256: r1.transcriptSha256,
        finalizationSha256: '0'.repeat(64),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      const r2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store, hostProbe: makeGoodHost, workerLauncher: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t25-comb-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2.attemptConsumed, false);
      assert.match(r2.error, /PREDECESSOR_FINALIZATION_MISSING_ON_DISK:fit-1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Slow finalization.json write (5001 ms beforeRenameHook) -> preCommitDeadlineCheck blocks rename; .tmp removed
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t25-fin-slow-'));
    try {
      const clock = makeFakeClock();
      let finHookCount = 0;
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('fit-1.finalization.json')) {
            finHookCount++;
            if (finHookCount === 1) clock.advance(5001);
            else throw new Error('INJECTED_FAIL_FIN_WRITE_ERROR');
          }
        },
      });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
        invocationId: 'inv-t25-finslow-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'FAILED');
      assert.equal(r1.finalizationSha256, null);
      assert.match(r1.error, /POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization.json')), false);
      assert.equal(fs.readdirSync(path.join(dir, 'process-evidence')).filter(f => f.includes('.tmp.')).length, 0);
      const prior1 = {
        batchId: 'fit-1',
        attemptSha256: r1.attemptSha256,
        transcriptSha256: r1.transcriptSha256,
        finalizationSha256: '0'.repeat(64),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      const r2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store, hostProbe: makeGoodHost, workerLauncher: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t25-finslow-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2.attemptConsumed, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Slow finalization.json renameSync itself (5001 ms after rename) -> conflict record revokes continuation
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t25-rename-'));
    try {
      const clock = makeFakeClock();
      const slowFs = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.finalization.json')) clock.advance(5001);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: slowFs });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
        invocationId: 'inv-t25-rename-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'FAILED');
      assert.equal(r1.eligibleForContinuation, false);
      assert.equal(r1.finalizationSha256, null);
      assert.match(r1.error, /FINALIZATION_RENAME_WALL_ALLOWANCE_EXCEEDED:5001/);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json')), true);
      const prior1 = {
        batchId: 'fit-1',
        attemptSha256: r1.attemptSha256,
        transcriptSha256: r1.transcriptSha256,
        finalizationSha256: '0'.repeat(64),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      const r2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store, hostProbe: makeGoodHost, workerLauncher: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t25-rename-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2.attemptConsumed, false);
      assert.match(r2.error, /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/);
      // Outer post-exit verifier also rejects even independently of conflict file
      assert.throws(
        () => verifyCompletedUnitForContinuation({
          store, unitId: 'fit-1', packetSha256: packetSha,
          invocationResult: r1, outerObservedPostAckElapsedMs: 5001, isDryRunForTestOnly: true,
        }),
        /INVOCATION_RESULT_NOT_VERIFIED_COMPLETED/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // e) Fit reconstruction (loadAndVerifyPersistedFitSegments) rejects unfinalized/failed/conflicting fit batch
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t25-fitrec-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const fC = makeSyntheticLockedFitWithMean('C', 25.0);
      const fV = makeSyntheticLockedFitWithMean('V', 25.0);
      persistSyntheticFitPhase(store, { segsC: fC.segs, segsV: fV.segs, packetSha256: packetSha, receipt, makeCont });
      const finPath = path.join(dir, 'process-evidence/fit-2.finalization.json');
      const savedFin = fs.readFileSync(finPath, 'utf8');
      fs.unlinkSync(finPath);
      assert.throws(
        () => verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_FINALIZATION_MISSING_ON_DISK:fit-2/
      );
      fs.writeFileSync(finPath, savedFin, 'utf8');
      // Conflict file blocks fit reconstruction even when finalization.json is intact
      store.writeFinalizationConflict('fit-1', 'inv-fit1-pers-01', { status: 'REVOKED_OVER_BUDGET', packetSha256: packetSha });
      assert.throws(
        () => verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('26. Blocker A offline (offline-1->offline-2), combined BYTE_CAP fault, live continuation binding & positive control', () => {
  const off = buildConfirmatoryOfflinePlan(design);
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('2'.repeat(64));

  // a) Exact Blocker A offline repro: 5001 ms transcript write -> offline-2 rejected with zero engine calls
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t26-off-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('offline-1.process-transcript.json')) clock.advance(5001);
        },
      });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-26a' });
      const r1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { clock.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock, invocationId: 'inv-t26-off1-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'FAILED');
      assert.equal(r1.eligibleForContinuation, false);
      assert.equal(r1.finalizationSha256, null);
      assert.match(r1.error, /POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/);
      let calls2 = 0;
      const prior1 = {
        batchId: 'offline-1',
        attemptSha256: r1.attemptSha256,
        transcriptSha256: r1.transcriptSha256,
        finalizationSha256: sha256File(path.join(dir, 'process-evidence/offline-1.finalization.json')),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      const r2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store, enginePredict: () => { calls2++; throw new Error('MUST_NOT_DISPATCH'); },
        clock: makeFakeClock(), invocationId: 'inv-t26-off2-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2.attemptConsumed, false);
      assert.equal(calls2, 0);
      assert.match(r2.error, /PREDECESSOR_FINALIZATION_NOT_VERIFIED:offline-1:FAILED/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Combined fault: 5001 ms transcript write PLUS BYTE_CAP/ENOSPC error on failure finalization write
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t26-enospc-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('offline-1.process-transcript.json')) clock.advance(5001);
          if (absPath.endsWith('offline-1.finalization.json')) throw new Error('ENOSPC: no space left on device');
        },
      });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-26b' });
      const r1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { clock.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock, invocationId: 'inv-t26-enospc-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'FAILED');
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/offline-1.finalization.json')), false);
      const prior1 = {
        batchId: 'offline-1',
        attemptSha256: r1.attemptSha256,
        transcriptSha256: r1.transcriptSha256,
        finalizationSha256: '0'.repeat(64),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      const r2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store, enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
        clock: makeFakeClock(), invocationId: 'inv-t26-enospc-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2.attemptConsumed, false);
      assert.match(r2.error, /PREDECESSOR_FINALIZATION_MISSING_ON_DISK:offline-1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Valid offline-1 -> outer verifier -> live-mode continuation receipt checks -> conflicting finalization rejected
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t26-pos-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-26c' });
      const r1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { clock.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock, invocationId: 'inv-t26-pos-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'VERIFIED_COMPLETED');
      assert.equal(r1.eligibleForContinuation, true);
      const proposal = verifyCompletedUnitForContinuation({
        store, unitId: 'offline-1', packetSha256: packetSha,
        invocationResult: r1, outerObservedPostAckElapsedMs: r1.observedPostAckElapsedMs, isDryRunForTestOnly: true,
      });
      assert.equal(proposal.priorFinalizationSha256, r1.finalizationSha256);
      assert.equal(proposal.priorObserverAckSha256, r1.observerAckSha256);
      assert.throws(
        () => verifyCompletedUnitForContinuation({
          store, unitId: 'offline-1', packetSha256: packetSha,
          invocationResult: r1, outerObservedPostAckElapsedMs: 5001, isDryRunForTestOnly: true,
        }),
        /OUTER_POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/
      );
      // Live-mode continuation receipt MUST include priorFinalizationSha256, priorObserverAckSha256 & priorObservedPostAckMs <= 5000
      assert.throws(
        () => verifyContinuationApproval({
          format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
          packetSha256: packetSha, fromBatch: 'offline-1', toBatch: 'offline-2',
          priorAttemptSha256: r1.attemptSha256, priorTranscriptSha256: r1.transcriptSha256,
        }, {
          expectedPacketSha256: packetSha, expectedFromBatch: 'offline-1', expectedToBatch: 'offline-2',
          expectedPriorAttemptSha256: r1.attemptSha256, expectedPriorTranscriptSha256: r1.transcriptSha256,
          expectedPriorFinalizationSha256: r1.finalizationSha256, expectedPriorObserverAckSha256: r1.observerAckSha256,
          isDryRunForTestOnly: false,
        }),
        /CONTINUATION_FINALIZATION_HASH_REQUIRED/
      );
      const liveVerified = verifyContinuationApproval({
        format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
        packetSha256: packetSha, fromBatch: 'offline-1', toBatch: 'offline-2',
        priorAttemptSha256: r1.attemptSha256, priorTranscriptSha256: r1.transcriptSha256,
        priorFinalizationSha256: r1.finalizationSha256, priorObserverAckSha256: r1.observerAckSha256,
        priorContinuationGrantSha256: r1.continuationGrantSha256,
        priorObservedPostAckMs: r1.observedPostAckElapsedMs,
      }, {
        expectedPacketSha256: packetSha, expectedFromBatch: 'offline-1', expectedToBatch: 'offline-2',
        expectedPriorAttemptSha256: r1.attemptSha256, expectedPriorTranscriptSha256: r1.transcriptSha256,
        expectedPriorFinalizationSha256: r1.finalizationSha256, expectedPriorObserverAckSha256: r1.observerAckSha256,
        expectedPriorContinuationGrantSha256: r1.continuationGrantSha256,
        expectedPriorObservedPostAckMs: r1.observedPostAckElapsedMs,
        isDryRunForTestOnly: false,
      });
      assert.equal(liveVerified.priorFinalizationSha256, r1.finalizationSha256);
      assert.equal(liveVerified.priorObserverAckSha256, r1.observerAckSha256);

      // Tampering transcript.json without re-sealing finalization.json fails offline-2
      const txPath = path.join(dir, 'process-evidence/offline-1.process-transcript.json');
      fs.appendFileSync(txPath, ' ', 'utf8');
      const newTxSha = sha256File(txPath);
      const prior1Bad = { ...priorFromResult('offline-1', r1), transcriptSha256: newTxSha };
      const r2Bad = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1Bad), priorBatchEvidence: prior1Bad,
        store, enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
        clock: makeFakeClock(), invocationId: 'inv-t26-tamptx-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2Bad.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2Bad.attemptConsumed, false);
      assert.match(r2Bad.error, /PREDECESSOR_FINALIZATION_TRANSCRIPT_HASH_MISMATCH:offline-1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('27. Blocker B single-copy stdout disposal blocks empty/missing/extra/altered/reordered/duplicate/wrong-unit/symlink/short-write faults', () => {
  const mkRow = (id, endMs = 26) => ({
    id, scheduledMs: 1 + id * 10, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1 + id * 10, serviceStartMs: 1 + id * 10, serviceEndMs: 21 + id * 10,
    stubStartMs: 21 + id * 10, stubEndMs: endMs + id * 10, appReleaseMs: endMs + id * 10, terminalMs: endMs + id * 10,
    outcome: 'SUCCESS',
  });
  const r0 = mkRow(0);
  const r1 = mkRow(1);

  const cases = [
    ['EMPTY_COLLECTION', [r0], [], 'fit/C/1', /COLLECTION_ROW_COUNT_MISMATCH_FOR_STDOUT_DISPOSE/],
    ['MISSING_ROW', [r0, r1], [r0], 'fit/C/1', /COLLECTION_ROW_COUNT_MISMATCH_FOR_STDOUT_DISPOSE/],
    ['EXTRA_ROW', [r0], [r0, r1], 'fit/C/1', /COLLECTION_ROW_COUNT_MISMATCH_FOR_STDOUT_DISPOSE/],
    ['ALTERED_ROW_WITH_GENUINE_HASH', [r0, r1], [r0, mkRow(1, 27)], 'fit/C/1', /COLLECTION_ROWS_DIGEST_MISMATCH_FOR_STDOUT_DISPOSE/],
    ['REORDERED_ROWS', [r0, r1], [r1, r0], 'fit/C/1', /COLLECTION_ROWS_DIGEST_MISMATCH_FOR_STDOUT_DISPOSE/],
    ['DUPLICATED_ROW', [r0, r1], [r0, r0], 'fit/C/1', /COLLECTION_ROWS_DIGEST_MISMATCH_FOR_STDOUT_DISPOSE/],
    ['WRONG_UNIT_PATH', [r0], [r0], 'fit/V/1', /COLLECTION_PATH_NOT_CANONICAL_UNIT/],
  ];

  for (const [label, writtenRows, committedRows, colUnitId, expectedRe] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t27-'));
    try {
      // Note (AGENTS.md): P7 mandates trusted pin protection for disposal; use synthetic pin fixture to reach each verification guard.
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      for (const r of writtenRows) writer.writeRow(r);
      writer.close();
      const colWritten = store.writePhysicalCollection(colUnitId, { unitId: colUnitId, rows: committedRows });
      assert.throws(
        () => writer.disposeAfterVerifiedCommit({ collectionPath: colWritten.absPath, expectedCollectionSha256: colWritten.sha256, allowSyntheticPinForTestOnly: true }),
        expectedRe,
        label
      );
      assert.equal(fs.existsSync(writer.absPath), true, `${label}: raw stdout must be preserved`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Wrong unitId inside canonical file + symlink rejection + raw file tampering + interrupted commit + short write
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t27-extra-'));
    try {
      let spoofSymlink = false;
      let forceShortWriteZero = false;
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const customFs = {
        ...pinFx.fsOps,
        lstatSync: (p, opts) => {
          const st = pinFx.fsOps.lstatSync(p, opts);
          if (spoofSymlink && String(p).endsWith('fit_C_1.collection.json')) {
            return { ...st, isSymbolicLink: () => true, isFile: () => false };
          }
          return st;
        },
        writeSync: (fd, buf, offset, length) => {
          if (forceShortWriteZero) return 0;
          if (offset !== undefined && length !== undefined && length > 10) {
            return pinFx.fsOps.writeSync(fd, buf, offset, 10);
          }
          return offset !== undefined ? pinFx.fsOps.writeSync(fd, buf, offset, length) : pinFx.fsOps.writeSync(fd, buf);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: customFs, collectionPinProvider: pinFx.collectionPinProvider });
      const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      // Partial-chunk writes succeed cleanly via loop
      writer.writeRow(r0);
      assert.equal(writer.getStats().linesWritten, 1);
      // Zero-byte short write fails closed and does NOT advance linesWritten
      forceShortWriteZero = true;
      assert.throws(() => writer.writeRow(r1), /STDOUT_SHORT_WRITE/);
      assert.equal(writer.getStats().linesWritten, 1);
      forceShortWriteZero = false;
      writer.writeRow(r1);
      writer.close();

      // Note (AGENTS.md): P6 collections are write-once immutable; test wrong unitId inside canonical file in its own sub-store.
      const wrongDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t27-wrong-'));
      try {
        const wrongPinFx = createSyntheticProtectedPinFixture({ studyDir: wrongDir });
        const wrongStore = createConfirmatoryStore({ studyDir: wrongDir, allowCreate: true, fsOps: wrongPinFx.fsOps, collectionPinProvider: wrongPinFx.collectionPinProvider });
        const wrongWriter = wrongStore.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
        wrongWriter.writeRow(r0);
        wrongWriter.writeRow(r1);
        wrongWriter.close();
        const wrongIdCol = wrongStore.writePhysicalCollection('fit/C/1', { unitId: 'fit/V/1', rows: [r0, r1] });
        assert.throws(
          () => wrongWriter.disposeAfterVerifiedCommit({ collectionPath: wrongIdCol.absPath, expectedCollectionSha256: wrongIdCol.sha256, allowSyntheticPinForTestOnly: true }),
          /COLLECTION_UNIT_ID_MISMATCH_FOR_STDOUT_DISPOSE/
        );
        assert.equal(fs.existsSync(wrongWriter.absPath), true);
      } finally {
        fs.rmSync(wrongDir, { recursive: true, force: true });
      }

      // Valid canonical file, but symlinked -> rejected
      const okCol = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0, r1] });
      spoofSymlink = true;
      assert.throws(
        () => writer.disposeAfterVerifiedCommit({ collectionPath: okCol.absPath, expectedCollectionSha256: okCol.sha256, allowSyntheticPinForTestOnly: true }),
        /COLLECTION_UNSAFE_FOR_STDOUT_DISPOSE/
      );
      spoofSymlink = false;
      assert.equal(fs.existsSync(writer.absPath), true);

      // Positive control: actual count 2 < expectedRootCount 5 disposes cleanly under protected synthetic pin!
      const disp = writer.disposeAfterVerifiedCommit({ collectionPath: okCol.absPath, expectedCollectionSha256: okCol.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(disp.disposed, true);
      assert.equal(disp.verifiedRowCount, 2);
      assert.equal(disp.maxExpectedRootCount, 5);
      assert.equal(fs.existsSync(writer.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Tampered closed raw stdout file & runner integration failure preserves raw stdout & blocks finalization
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t27-raw-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      writer.writeRow(r0);
      writer.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      fs.appendFileSync(writer.absPath, ' ', 'utf8');
      assert.throws(
        () => writer.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /STDOUT_RAW_TAMPERED_OR_TRUNCATED/
      );
      assert.equal(fs.existsSync(writer.absPath), true);

      // Positive control: 0 rows written, 0 rows committed disposes cleanly under protected synthetic pin
      const w0 = store.createBoundedStdoutWriter('fit/C/2', { expectedRootCount: 5 });
      w0.close();
      const c0 = store.writePhysicalCollection('fit/C/2', { unitId: 'fit/C/2', rows: [] });
      assert.equal(w0.disposeAfterVerifiedCommit({ collectionPath: c0.absPath, expectedCollectionSha256: c0.sha256, allowSyntheticPinForTestOnly: true }).disposed, true);
      assert.equal(fs.existsSync(w0.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // Runner integration: mismatched stdoutWriter fails fit-1, preserves raw stdout, never writes FINALIZED_VERIFIED
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t27-run-'));
    try {
      const { packetSha, receipt } = makeOfflineTestFixtures('9'.repeat(64));
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
      let badWriter = null;
      const res = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost,
        workerLauncher: (u) => {
          if (u.unitId === 'fit/C/1') {
            badWriter = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 5 });
            badWriter.writeRow(r0);
            badWriter.close();
            return { ...makeGoodOutcome(u), stdoutWriter: badWriter, collection: { unitId: u.unitId, phase: u.phase, family: u.family, rows: [] } };
          }
          return makeGoodOutcome(u);
        },
        clock: makeFakeClock(), invocationId: 'inv-t27-run-01', isDryRunForTestOnly: true,
      });
      assert.equal(res.status, 'FAILED');
      assert.equal(res.eligibleForContinuation, false);
      assert.match(res.error, /COLLECTION_ROW_COUNT_MISMATCH_FOR_STDOUT_DISPOSE/);
      assert.equal(fs.existsSync(badWriter.absPath), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('28. P5 metadata cap sums attempt+transcript+finalization+conflict and preserves exact P4 storage peaks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p5-t28-'));
  try {
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
    const { packetSha, receipt } = makeOfflineTestFixtures('5'.repeat(64));
    const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
    const fit1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
      packetSha256: packetSha, receipt, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t28-meta-01', isDryRunForTestOnly: true,
    });
    assert.equal(fit1.status, 'VERIFIED_COMPLETED');
    const usedMeta = store.getInvocationMetadataBytes('fit-1', 'inv-t28-meta-01');
    // Note (AGENTS.md): P11 adds continuation-grant.json (~1 KB) -> total ~4.4 KB, well inside 65,536 B cap.
    assert.ok(usedMeta > 0 && usedMeta < 8192, `usedMeta=${usedMeta}`);
    assert.throws(
      () => store.writeFinalizationConflict('fit-1', 'inv-t28-meta-01', { dump: 'x'.repeat(OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation) }),
      /INVOCATION_METADATA_CAP_EXCEEDED/
    );
    // Exact execution-order feasibility numbers match P4 (0-byte delta; unchanged 64 MiB cap)
    const feas = getDesignFeasibility();
    assert.equal(feas.exactExecutionOrderScenarios['25/25'].peakBytes, 47984191);
    assert.equal(feas.exactExecutionOrderScenarios['22/22'].peakBytes, 52968931);
    assert.equal(feas.exactExecutionOrderScenarios['20/20'].peakBytes, 57139807);
    assert.equal(feas.exactExecutionOrderScenarios['20/25'].peakBytes, 52475936);
    assert.equal(feas.exactExecutionOrderScenarios['25/20'].peakBytes, 52648062);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].peakBytes, 72551561);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].admitted, false);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].shortfallBytes, 5442697);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('29. Blocker A exact combined fault (renameSync +5001 ms + ENOSPC conflict write) fails closed after reopen across physical, fit reconstruction & offline', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('a'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  // a) Physical fit-1 -> reopen -> fit-2 rejected with sentinel dispatch === 0
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t29-phys-'));
    try {
      const clock = makeFakeClock();
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit-1.finalization-conflict.json')) throw new Error('ENOSPC: no space left on device');
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.finalization.json')) clock.advance(5001);
        },
      };
      const store1 = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store: store1, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
        invocationId: 'inv-t29-fit1-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.finalizationSha256, null);
      assert.equal(fit1.observerAckSha256, null);
      assert.match(fit1.error, /FINALIZATION_RENAME_WALL_ALLOWANCE_EXCEEDED:5001/);
      const finPath = path.join(dir, 'process-evidence/fit-1.finalization.json');
      const finOnDisk = JSON.parse(fs.readFileSync(finPath, 'utf8'));
      assert.equal(finOnDisk.status, 'PROVISIONAL_AWAITING_OBSERVER');
      assert.equal(finOnDisk.eligibleForContinuation, false);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json')), false);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/
      );
      const prior1 = {
        batchId: 'fit-1',
        attemptSha256: fit1.attemptSha256,
        transcriptSha256: fit1.transcriptSha256,
        finalizationSha256: sha256File(finPath),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      let sentinelCalls = 0;
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_WORKER_REACHED'); },
        clock: makeFakeClock(), invocationId: 'inv-t29-fit2-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
      assert.match(fit2.error, /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.fit-2.json')), false);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.fit-1.json')), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Offline offline-1 -> reopen -> offline-2 rejected with sentinel dispatch === 0
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t29-off-'));
    try {
      const off = buildConfirmatoryOfflinePlan(design);
      const clock = makeFakeClock();
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          if (String(to).endsWith('offline-1.finalization-conflict.json')) throw new Error('ENOSPC: no space left on device');
          fs.renameSync(from, to);
          if (String(to).endsWith('offline-1.finalization.json')) clock.advance(5001);
        },
      };
      const store1 = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const priorH3 = seedObservedPredecessor(store1, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-seed-h3-29' });
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store: store1, enginePredict: () => { clock.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock, invocationId: 'inv-t29-off1-01', isDryRunForTestOnly: true,
      });
      assert.equal(off1.status, 'FAILED');
      assert.equal(off1.eligibleForContinuation, false);
      assert.equal(off1.observerAckSha256, null);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const prior1 = {
        batchId: 'offline-1',
        attemptSha256: off1.attemptSha256,
        transcriptSha256: off1.transcriptSha256,
        finalizationSha256: sha256File(path.join(dir, 'process-evidence/offline-1.finalization.json')),
        observerAckSha256: '0'.repeat(64),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      let sentinelEngineCalls = 0;
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store: reopened, enginePredict: () => { sentinelEngineCalls++; throw new Error('SENTINEL_ENGINE_REACHED'); },
        clock: makeFakeClock(), invocationId: 'inv-t29-off2-02', isDryRunForTestOnly: true,
      });
      assert.equal(off2.status, 'REJECTED_PREFLIGHT');
      assert.equal(off2.attemptConsumed, false);
      assert.equal(sentinelEngineCalls, 0);
      assert.match(off2.error, /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:offline-1/);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.offline-2.json')), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Fit reconstruction rejects fit-1 lacking observer-ack.json
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t29-fr-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const fC = makeSyntheticLockedFitWithMean('C', 25.0);
      const fV = makeSyntheticLockedFitWithMean('V', 25.0);
      persistSyntheticFitPhase(store, { segsC: fC.segs, segsV: fV.segs, packetSha256: packetSha, receipt, makeCont });
      fs.unlinkSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json'));
      assert.throws(
        () => store.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/
      );
      assert.throws(
        () => verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('30. Blocker A observer boundaries (4999/5000/5001 ms), missing/failed/stale/mismatched/self-certified acks & live-mode gate', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('b'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  // a) Exact observer boundary timing: 4999 PASS, 5000 PASS, 5001 FAIL
  for (const [delayMs, expectPass] of [[4999, true], [5000, true], [5001, false]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t30-bnd-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const obs = (ctx) => {
        clock.advance(delayMs);
        return createSyntheticTestObserver(clock)(ctx);
      };
      obs.isSyntheticTestOnly = true;
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock,
        invocationId: `inv-t30-ob-${delayMs}`, completionObserver: obs, isDryRunForTestOnly: true,
      });
      if (expectPass) {
        assert.equal(r1.status, 'VERIFIED_COMPLETED');
        assert.equal(r1.eligibleForContinuation, true);
        assert.equal(r1.observedPostAckElapsedMs, delayMs);
        assert.ok(r1.observerAckSha256);
      } else {
        assert.equal(r1.status, 'FAILED');
        assert.equal(r1.eligibleForContinuation, false);
        assert.equal(r1.observerAckSha256, null);
        assert.match(r1.error, /OBSERVER_POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/);
        assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Missing observer (false -> AWAITING_OBSERVER_ACK) & failed observer write (ENOSPC) both block continuation
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t30-miss-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock: makeFakeClock(),
        invocationId: 'inv-t30-await-01', completionObserver: false, isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'AWAITING_OBSERVER_ACK');
      assert.equal(r1.eligibleForContinuation, false);
      assert.equal(r1.observerAckSha256, null);
      const prior1 = { ...priorFromResult('fit-1', r1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const r2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store, hostProbe: makeGoodHost, workerLauncher: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t30-await-02', isDryRunForTestOnly: true,
      });
      assert.equal(r2.status, 'REJECTED_PREFLIGHT');
      assert.equal(r2.attemptConsumed, false);
      assert.match(r2.error, /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Live mode rejects missing/synthetic observer BEFORE attempt consumption
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t30-live-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const liveReceipt = { ...receipt, syntheticTestOnly: false };
      const rMiss = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt: liveReceipt,
        store, hostProbe: makeGoodHost, workerLauncher: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t30-live-miss', isDryRunForTestOnly: false,
      });
      assert.equal(rMiss.status, 'REJECTED_PREFLIGHT');
      assert.equal(rMiss.attemptConsumed, false);
      assert.match(rMiss.error, /INDEPENDENT_OBSERVER_REQUIRED_IN_LIVE_MODE/);

      const rSyn = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt: liveReceipt,
        store, hostProbe: makeGoodHost, workerLauncher: () => { throw new Error('MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t30-live-syn',
        completionObserver: createSyntheticTestObserver(makeFakeClock()), isDryRunForTestOnly: false,
      });
      assert.equal(rSyn.status, 'REJECTED_PREFLIGHT');
      assert.equal(rSyn.attemptConsumed, false);
      assert.match(rSyn.error, /SYNTHETIC_OBSERVER_FORBIDDEN_IN_LIVE_MODE/);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.fit-1.json')), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Tampered/self-certified finalization, stale invocation ack, wrong digest, and missing continuation ack hash all fail
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t30-tamp-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome, clock: makeFakeClock(),
        invocationId: 'inv-t30-good-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'VERIFIED_COMPLETED');

      // Continuation receipt missing observerAckSha256 rejected
      assert.throws(
        () => verifyContinuationApproval(
          { ...makeCont('fit-1', 'fit-2', priorFromResult('fit-1', r1)), priorObserverAckSha256: null },
          {
            expectedPacketSha256: packetSha, expectedFromBatch: 'fit-1', expectedToBatch: 'fit-2',
            expectedPriorAttemptSha256: r1.attemptSha256, expectedPriorTranscriptSha256: r1.transcriptSha256,
            expectedPriorFinalizationSha256: r1.finalizationSha256, expectedPriorObserverAckSha256: r1.observerAckSha256,
            isDryRunForTestOnly: true,
          }
        ),
        /CONTINUATION_OBSERVER_ACK_HASH_REQUIRED/
      );

      // Mismatched observer-ack digest in disk verifier rejected
      const obsPath = path.join(dir, 'process-evidence/fit-1.observer-ack.json');
      const savedObs = fs.readFileSync(obsPath, 'utf8');
      const { ackHash: _a, ...obsBody } = JSON.parse(savedObs);
      const staleObs = { ...obsBody, invocationId: 'inv-other-0000' };
      fs.writeFileSync(obsPath, JSON.stringify(canonical({ ...staleObs, ackHash: hash(staleObs) })) + '\n', 'utf8');
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_INVOCATION_MISMATCH:fit-1/
      );

      // Wrong finalizationSha256 in observer ack (even with valid ackHash) rejected
      const badFinObs = { ...obsBody, finalizationSha256: 'f'.repeat(64) };
      fs.writeFileSync(obsPath, JSON.stringify(canonical({ ...badFinObs, ackHash: hash(badFinObs) })) + '\n', 'utf8');
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_FINALIZATION_HASH_MISMATCH:fit-1/
      );
      fs.writeFileSync(obsPath, savedObs, 'utf8');

      // Self-certified finalization.json (eligibleForContinuation: true) rejected even when observer-ack.json exists
      const finPath = path.join(dir, 'process-evidence/fit-1.finalization.json');
      const savedFin = fs.readFileSync(finPath, 'utf8');
      const { finalizationHash: _f, ...finBody } = JSON.parse(savedFin);
      const selfCert = { ...finBody, eligibleForContinuation: true };
      fs.writeFileSync(finPath, JSON.stringify(canonical({ ...selfCert, finalizationHash: hash(selfCert) })) + '\n', 'utf8');
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_FINALIZATION_SELF_CERTIFIED_FORBIDDEN:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('31. Blocker B fd-pinned immutable disposal blocks post-read replacement, pre-unlink same-size swap, missing live pin & spoofed writers', () => {
  const mkRow = (id, endMs = 26) => ({
    id, scheduledMs: 1 + id * 10, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1 + id * 10, serviceStartMs: 1 + id * 10, serviceEndMs: 21 + id * 10,
    stubStartMs: 21 + id * 10, stubEndMs: endMs + id * 10, appReleaseMs: endMs + id * 10, terminalMs: endMs + id * 10,
    outcome: 'SUCCESS',
  });
  const r0 = mkRow(0);

  // a) Exact Blocker B repro: arming readFileSync to replace collection does NOT affect fd-based disposal read!
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t31-repro-'));
    try {
      let readFileSyncCalledForCol = false;
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const faultFs = {
        ...pinFx.fsOps,
        readFileSync: (p, enc) => {
          if (String(p).endsWith('fit_C_1.collection.json')) {
            readFileSyncCalledForCol = true;
            throw new Error('READFILESYNC_MUST_NOT_BE_USED_FOR_DISPOSAL');
          }
          return enc !== undefined ? pinFx.fsOps.readFileSync(p, enc) : pinFx.fsOps.readFileSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      writer.writeRow(r0);
      writer.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      // Write-once immutability rejects overwrite attempt
      assert.throws(
        () => store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [] }),
        /COLLECTION_ALREADY_EXISTS:fit\/C\/1/
      );
      // OS read-only (0o444) blocks in-place writeFileSync
      assert.throws(() => fs.writeFileSync(col.absPath, JSON.stringify({ unitId: 'fit/C/1', rows: [] })), /EPERM|EACCES/);
      // Valid disposal reads strictly via colFd (never readFileSync) and leaves 1 persisted row
      const disp = writer.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(readFileSyncCalledForCol, false);
      assert.equal(disp.disposed, true);
      assert.equal(fs.existsSync(writer.absPath), false);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Same-size substitution immediately before unlinkSync preserves raw stdout with original bytes!
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t31-swap-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      writer.writeRow(r0);
      writer.close();
      const rawBytesBefore = fs.readFileSync(writer.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => writer.disposeAfterVerifiedCommit({
          collectionPath: col.absPath,
          expectedCollectionSha256: col.sha256,
          allowSyntheticPinForTestOnly: true,
          beforeUnlinkHook: ({ canonicalColPath }) => {
            fs.chmodSync(canonicalColPath, 0o666);
            const orig = fs.readFileSync(canonicalColPath, 'utf8');
            // Exact same byte length substitution ('SUCCESS' -> 'TIMEOUT' is 7 chars each!)
            const swapped = orig.replace('SUCCESS', 'TIMEOUT');
            assert.equal(Buffer.byteLength(swapped), Buffer.byteLength(orig));
            fs.writeFileSync(canonicalColPath, swapped, 'utf8');
          },
        }),
        /COLLECTION_PIN_INTACT_CHECK_FAILED|COLLECTION_MODIFIED_BEFORE_STDOUT_UNLINK/
      );
      assert.equal(fs.existsSync(writer.absPath), true);
      assert.equal(Buffer.compare(fs.readFileSync(writer.absPath), rawBytesBefore), 0);
      assert.equal(writer.getStats().disposed, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Live non-deletable pin gate fails closed without pin provider; rejects untrusted plain object; succeeds with trusted synthetic pin fixture
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t31-pin-'));
    try {
      const noPinStore = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const w = noPinStore.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      const rawBytes = fs.readFileSync(w.absPath);
      const col = noPinStore.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, requireNonDeletablePin: true }),
        /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:fit\/C\/1/
      );
      assert.equal(fs.existsSync(w.absPath), true);
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBytes), 0);

      // With trusted synthetic non-deletable pin fixture (allowed ONLY with allowSyntheticPinForTestOnly: true)
      const pinDir = path.join(dir, 'pinned');
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: pinDir });
      const pinStore = createConfirmatoryStore({
        studyDir: pinDir,
        allowCreate: true,
        fsOps: pinFx.fsOps,
        collectionPinProvider: pinFx.collectionPinProvider,
      });
      const wp = pinStore.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      wp.writeRow(r0);
      wp.close();
      const colp = pinStore.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      const disp = wp.disposeAfterVerifiedCommit({
        collectionPath: colp.absPath, expectedCollectionSha256: colp.sha256,
        requireNonDeletablePin: true, allowSyntheticPinForTestOnly: true,
      });
      assert.equal(disp.disposed, true);
      assert.equal(disp.pinMode, 'SYNTHETIC_TEST_PIN');
      assert.equal(pinFx.isPathPinned(colp.absPath), false);
      assert.equal(fs.existsSync(wp.absPath), false);
      const events = pinFx.getPinEvents();
      const unlinkIdx = events.findIndex(e => e.op === 'unlinkSync' && !e.blocked);
      const relIdx = events.findIndex(e => e.op === 'release');
      assert.ok(unlinkIdx >= 0 && relIdx > unlinkIdx, 'pin must be released strictly AFTER unlinkSync');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Runner ownership check rejects spoofed stdoutWriter & preserves raw file on unlink EIO
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t31-own-'));
    try {
      const { packetSha, receipt } = makeOfflineTestFixtures('c'.repeat(64));
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
      const spoofed = { absPath: 'x', writeRow: () => 0, close: () => ({}), disposeAfterVerifiedCommit: () => ({ disposed: true }), getStats: () => ({ closed: true, disposed: true }) };
      const res = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost,
        workerLauncher: u => ({ ...makeGoodOutcome(u), stdoutWriter: spoofed }),
        clock: makeFakeClock(), invocationId: 'inv-t31-spoof-01', isDryRunForTestOnly: true,
      });
      assert.equal(res.status, 'FAILED');
      assert.equal(res.eligibleForContinuation, false);
      assert.match(res.error, /STDOUT_WRITER_NOT_STORE_OWNED:fit\/C\/1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('32. P6 metadata cap includes observer-ack.json, exact-cap/+1B admission & 0-byte storage delta vs P5', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p6-t32-'));
  try {
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
    const { packetSha, receipt } = makeOfflineTestFixtures('d'.repeat(64));
    const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
    const fit1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
      packetSha256: packetSha, receipt, store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
      clock: makeFakeClock(), invocationId: 'inv-t32-meta-01', isDryRunForTestOnly: true,
    });
    assert.equal(fit1.status, 'VERIFIED_COMPLETED');
    const usedMeta = store.getInvocationMetadataBytes('fit-1', 'inv-t32-meta-01');
    const obsBytes = fs.statSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')).size;
    assert.ok(usedMeta > obsBytes && usedMeta < 8192, `usedMeta=${usedMeta} obsBytes=${obsBytes}`);
    assert.throws(
      () => store.writeFinalizationConflict('fit-1', 'inv-t32-meta-01', { dump: 'x'.repeat(OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation) }),
      /INVOCATION_METADATA_CAP_EXCEEDED/
    );
    const feas = getDesignFeasibility();
    assert.equal(feas.exactExecutionOrderScenarios['25/25'].peakBytes, 47984191);
    assert.equal(feas.exactExecutionOrderScenarios['22/22'].peakBytes, 52968931);
    assert.equal(feas.exactExecutionOrderScenarios['20/20'].peakBytes, 57139807);
    assert.equal(feas.exactExecutionOrderScenarios['20/25'].peakBytes, 52475936);
    assert.equal(feas.exactExecutionOrderScenarios['25/20'].peakBytes, 52648062);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].peakBytes, 72551561);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].admitted, false);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].shortfallBytes, 5442697);
    // Dual-copy fallback consequence stays infeasible inside 64 MiB
    assert.equal(feas.feasibleUnderSchemaDualCopyAt22Ms, false);
    assert.ok(feas.at22MsFloor.dualCopyPersistentBytes > CONFIRMATORY_LIMITS.maxCumulativeStudyBytes);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('33. P7 Fix A reconciles post-rename observer ack IO error identically across fit-1->fit-2, fit reconstruction & offline-1->offline-2', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('e'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  const makeFitOutcome = (u) => {
    const segNum = Number(u.unitId.split('/')[2]);
    return { ...makeGoodOutcome(u), collection: makeSyntheticFitSegment(u.family, segNum, 1005) };
  };

  // a) Physical fit-1 post-rename SIMULATED_IO_AFTER_ACK_RENAME -> reconciled VERIFIED_COMPLETED agreeing with reopened disk & fit-2
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t33-phys-'));
    try {
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) {
            throw new Error('SIMULATED_IO_AFTER_ACK_RENAME');
          }
        },
      };
      const storeFault = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store: storeFault, hostProbe: makeGoodHost, workerLauncher: makeFitOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t33-fit1-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED');
      assert.equal(fit1.eligibleForContinuation, true);
      assert.equal(fit1.error, null);
      assert.equal(fit1.postPublishDiagnostic, 'SIMULATED_IO_AFTER_ACK_RENAME');
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR');
      assert.equal(fit1.observerReconciliation.authoritativeCommitPoint, AUTHORITATIVE_COMMIT_POINT);
      assert.equal(fit1.observerReconciliation.publicationFailed, false);
      assert.equal(fit1.observerReconciliation.reconciledFromDisk, true);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const v1 = reopened.verifyAuthoritativeUnitCompletion('fit-1', {
        expectedPacketSha256: packetSha, expectedInvocationId: 'inv-t33-fit1-01',
        isDryRunForTestOnly: true, requiredOnDisk: true,
      });
      assert.equal(v1.observerAckSha256, fit1.observerAckSha256);
      assert.equal(v1.finalizationSha256, fit1.finalizationSha256);
      assert.equal(v1.observedPostAckElapsedMs, fit1.observedPostAckElapsedMs);
      assert.equal(v1.authoritativeCommitPoint, AUTHORITATIVE_COMMIT_POINT);

      // Positive control: valid reconciled fit-1 allows fit-2 continuation AND clean fit reconstruction
      const prior1 = priorFromResult('fit-1', fit1);
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost, workerLauncher: makeFitOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t33-fit2-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'VERIFIED_COMPLETED');
      const recon = reopened.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: packetSha, isDryRunForTestOnly: true });
      assert.equal(recon.reconstructedFitC.sampleCount, 4020);
      assert.equal(recon.reconstructedFitV.sampleCount, 4020);

      // Fit reconstruction rejects when fit-1 observer-ack.json is removed (proves RM_51!)
      fs.unlinkSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json'));
      assert.throws(
        () => reopened.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Offline offline-1 post-rename SIMULATED_IO_AFTER_ACK_RENAME -> reconciled VERIFIED_COMPLETED agreeing with reopened disk & offline-2
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t33-off-'));
    try {
      const off = buildConfirmatoryOfflinePlan(design);
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('offline-1.observer-ack.json')) {
            throw new Error('SIMULATED_IO_AFTER_ACK_RENAME');
          }
        },
      };
      const storeFault = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const priorH3 = seedObservedPredecessor(storeFault, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-t33-h3' });
      const clock1 = makeFakeClock();
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store: storeFault, enginePredict: () => { clock1.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock: clock1, invocationId: 'inv-t33-off1-01', isDryRunForTestOnly: true,
      });
      assert.equal(off1.status, 'VERIFIED_COMPLETED');
      assert.equal(off1.eligibleForContinuation, true);
      assert.equal(off1.error, null);
      assert.equal(off1.postPublishDiagnostic, 'SIMULATED_IO_AFTER_ACK_RENAME');
      assert.equal(off1.observerReconciliation.outcome, 'RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR');

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const prior1 = priorFromResult('offline-1', off1);
      const clock2 = makeFakeClock();
      let calls2 = 0;
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store: reopened, enginePredict: () => { calls2++; clock2.advance(300000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock: clock2, invocationId: 'inv-t33-off2-02', isDryRunForTestOnly: true,
      });
      assert.equal(off2.status, 'VERIFIED_COMPLETED');
      assert.equal(calls2, 1);
      assert.equal(off2.skippedCount, 2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('34. P7 Fix A pre-rename/callback/readback/triple-fault reconciliation, 4999/5000/5001 ms pre-commit deadline, digest & monotonic timing checks', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('f'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  // a) Pre-rename failure leaves no ack on disk, returns FAILED, and blocks fit-2 with 0 sentinel calls
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t34-pre-'));
    try {
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit-1.observer-ack.json')) throw new Error('PRE_RENAME_ENOSPC');
          return fs.renameSync(from, to);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t34-pre-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerAckSha256, null);
      assert.equal(fit1.observerReconciliation.outcome, 'PUBLICATION_FAILED_NO_ACK');
      assert.match(fit1.error, /PRE_RENAME_ENOSPC/);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);

      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: createConfirmatoryStore({ studyDir: dir, allowCreate: false }),
        hostProbe: makeGoodHost, workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL'); },
        clock: makeFakeClock(), invocationId: 'inv-t34-pre-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
      assert.equal(fs.existsSync(path.join(dir, 'attempts/attempt.fit-2.json')), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Callback throws AFTER observer-ack published -> reconciles to identical VERIFIED_COMPLETED with diagnostic
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t34-cb-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const throwingAfterPublish = (ctx) => {
        createSyntheticTestObserver(clock)(ctx);
        throw new Error('CALLBACK_CRASHED_AFTER_PUBLISH');
      };
      throwingAfterPublish.isSyntheticTestOnly = true;
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock, invocationId: 'inv-t34-cb-01', completionObserver: throwingAfterPublish, isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED');
      assert.equal(fit1.eligibleForContinuation, true);
      assert.equal(fit1.postPublishDiagnostic, 'CALLBACK_CRASHED_AFTER_PUBLISH');
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Combined fault: post-rename error + reconciliation read-back EIO -> ack removed -> reopened & fit-2 reject with 0 sentinel calls
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t34-eio-'));
    try {
      let ackRenamed = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) {
            ackRenamed = true;
            throw new Error('SIMULATED_IO_AFTER_ACK_RENAME');
          }
        },
        readFileSync: (p, enc) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) {
            throw new Error('EIO_ACK_READBACK');
          }
          return enc !== undefined ? fs.readFileSync(p, enc) : fs.readFileSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t34-eio-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILIATION_FAILED_ACK_REMOVED');
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);

      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost, workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL'); },
        clock: makeFakeClock(), invocationId: 'inv-t34-eio-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Observer preCommitDeadlineCheck exact boundaries: 4999 PASS, 5000 PASS, 5001 FAIL (no ack written)
  for (const [delayMs, expectPass] of [[4999, true], [5000, true], [5001, false]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t34-bnd-'));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('fit-1.observer-ack.json')) clock.advance(delayMs);
        },
      });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock, invocationId: `inv-t34-ob-${delayMs}`, isDryRunForTestOnly: true,
      });
      if (expectPass) {
        assert.equal(fit1.status, 'VERIFIED_COMPLETED', `${delayMs} ms must pass`);
        assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), true);
      } else {
        assert.equal(fit1.status, 'FAILED', `${delayMs} ms must fail`);
        assert.equal(fit1.eligibleForContinuation, false);
        assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);
        assert.match(fit1.error, /OBSERVER_POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // e) Invocation mismatch, attemptSha256 mismatch & backward observer clock regression all rejected
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t34-bind-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t34-bind-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED');

      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', {
          expectedPacketSha256: packetSha, expectedInvocationId: 'inv-wrong-9999',
          isDryRunForTestOnly: true, requiredOnDisk: true,
        }),
        /PREDECESSOR_ATTEMPT_INVOCATION_MISMATCH|PREDECESSOR_OBSERVER_ACK_EXPECTED_INVOCATION_MISMATCH/
      );

      const obsPath = path.join(dir, 'process-evidence/fit-1.observer-ack.json');
      const savedObs = fs.readFileSync(obsPath, 'utf8');
      const { ackHash: _a, ...obsBody } = JSON.parse(savedObs);

      const badAtt = { ...obsBody, attemptSha256: '1'.repeat(64) };
      fs.writeFileSync(obsPath, JSON.stringify(canonical({ ...badAtt, ackHash: hash(badAtt) })) + '\n', 'utf8');
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_ATTEMPT_HASH_MISMATCH:fit-1/
      );

      const backClock = { ...obsBody, workerPostAckElapsedMs: 100, observedPostAckElapsedMs: 50 };
      fs.writeFileSync(obsPath, JSON.stringify(canonical({ ...backClock, ackHash: hash(backClock) })) + '\n', 'utf8');
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_CLOCK_REGRESSION:fit-1/
      );
      fs.writeFileSync(obsPath, savedObs, 'utf8');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('35. P7 Fix B mandates trusted non-deletable/non-writable pin through unlink, blocks default/false/untrusted/failed/premature-release & unlink swaps', () => {
  const r0 = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };

  // a) Default omitted flag AND explicit requireNonDeletablePin=false both fail closed retaining original raw bytes
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t35-def-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      const rawBefore = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256 }),
        /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:fit\/C\/1/
      );
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, requireNonDeletablePin: false }),
        /UNPINNED_DISPOSAL_FORBIDDEN:fit\/C\/1/
      );
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBefore), 0);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Untrusted plain-object provider (both false and true assertPinIntact) rejected before unlink
  for (const retVal of [false, true]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t35-untrust-'));
    try {
      let unlinkCalled = false;
      const spyFs = {
        ...fs,
        unlinkSync: (p) => { unlinkCalled = true; return fs.unlinkSync(p); },
      };
      const fakeProvider = {
        contractVersion: COLLECTION_PIN_CONTRACT_VERSION,
        guaranteesNonDeletableReadLock: true,
        guaranteesNonWritableReadLock: true,
        syntheticTestOnly: true,
        acquireReadPin: (p) => {
          const fd = fs.openSync(p, 'r');
          return {
            pinId: 'fake', fd, canonicalPath: p, nonDeletable: true, nonWritable: true,
            assertPinIntact: () => retVal,
            release: () => fs.closeSync(fd),
          };
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: spyFs, collectionPinProvider: fakeProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      const rawBefore = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /COLLECTION_PIN_PROVIDER_UNTRUSTED:fit\/C\/1/
      );
      assert.equal(unlinkCalled, false);
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBefore), 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Trusted synthetic pin with faultOptions: false, throw, premature release -> ALL rejected before unlink preserving raw bytes
  for (const [faultKey, faultOpts, expectedRe] of [
    ['FALSE', { forcePinCheckReturnFalse: true }, /COLLECTION_PIN_INTACT_CHECK_FAILED/],
    ['THROW', { forcePinCheckThrow: 'PIN_LOST_KERNEL' }, /COLLECTION_PIN_INTACT_CHECK_THREW/],
    ['PREMATURE_RELEASE', { forcePrematureRelease: true }, /COLLECTION_PIN_INTACT_CHECK_FAILED/],
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t35-flt-'));
    try {
      let unlinkCalled = false;
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir, faultOptions: faultOpts });
      const spyFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => { unlinkCalled = true; return pinFx.fsOps.unlinkSync(p); },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: spyFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      const rawBefore = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        expectedRe,
        faultKey
      );
      assert.equal(unlinkCalled, false, `${faultKey}: unlinkSync must NOT run`);
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBefore), 0);
      assert.equal(pinFx.isPathPinned(col.absPath), false, `${faultKey}: pin released in finally`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Exact Blocker B unlink-time replacement inside protected fsOps is blocked with EBUSY; raw & 1-row collection stay intact
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t35-unlk-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let colTarget = null;
      let attemptMade = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            attemptMade = true;
            assert.equal(pinFx.isPathPinned(colTarget), true, 'collection MUST still be pinned inside unlinkSync');
            pinFx.fsOps.chmodSync(colTarget, 0o666);
          }
          return pinFx.fsOps.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const rawBefore = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      colTarget = col.absPath;
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /EBUSY:COLLECTION_PINNED_NON_DELETABLE_NON_WRITABLE:chmodSync/
      );
      assert.equal(attemptMade, true);
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBefore), 0);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
      assert.equal(pinFx.isPathPinned(col.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // e) Synthetic pin rejected on live path (allowSyntheticPinForTestOnly=false)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t35-live-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      assert.equal(store.hasVerifiedNonDeletablePinProvider(), false);
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      const rawBefore = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: false }),
        /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE/
      );
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBefore), 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('36. P7 runner disposal failure propagation, unlink EIO raw preservation, pre-unlink non-delete guard, metadata/+1B & storage parity', () => {
  const r0 = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };

  // a) Runner propagates pin failure as FAILED, preserves original raw bytes & 1-row collection, and blocks fit-2
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t36-run-'));
    try {
      const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('1'.repeat(64));
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir, faultOptions: { forcePinCheckReturnFalse: true } });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      let savedWriter = null;
      let savedRaw = null;
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
        packetSha256: packetSha, receipt, store, hostProbe: makeGoodHost,
        workerLauncher: (u) => {
          if (u.unitId === 'fit/C/1') {
            savedWriter = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 5 });
            savedWriter.writeRow(r0);
            savedWriter.close();
            savedRaw = fs.readFileSync(savedWriter.absPath);
            return { ...makeGoodOutcome(u), stdoutWriter: savedWriter, collection: { unitId: u.unitId, phase: u.phase, family: u.family, rows: [r0] } };
          }
          return makeGoodOutcome(u);
        },
        clock: makeFakeClock(), invocationId: 'inv-t36-run-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.match(fit1.error, /COLLECTION_PIN_INTACT_CHECK_FAILED/);
      assert.equal(Buffer.compare(fs.readFileSync(savedWriter.absPath), savedRaw), 0);
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'captures/fit_C_1.collection.json'), 'utf8')).rows.length, 1);

      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'),
        packetSha256: packetSha, receipt, continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store, hostProbe: makeGoodHost, workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL'); },
        clock: makeFakeClock(), invocationId: 'inv-t36-run-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Pre-unlink content mismatch preserves raw stdout (targets RM_60!)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p7-t36-preunlk-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      const rawBefore = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({
          collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true,
          beforeUnlinkHook: ({ canonicalColPath }) => {
            fs.chmodSync(canonicalColPath, 0o666);
            const orig = fs.readFileSync(canonicalColPath, 'utf8');
            fs.writeFileSync(canonicalColPath, orig.replace('SUCCESS', 'TIMEOUT'), 'utf8');
          },
        }),
        /COLLECTION_MODIFIED_BEFORE_STDOUT_UNLINK:fit\/C\/1/
      );
      assert.equal(fs.existsSync(w.absPath), true);
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), rawBefore), 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Exact storage & metadata caps unchanged (0 B delta vs P6) + exact-cap / +1B checks
  {
    const feas = getDesignFeasibility();
    assert.equal(feas.exactExecutionOrderScenarios['25/25'].peakBytes, 47984191);
    assert.equal(feas.exactExecutionOrderScenarios['22/22'].peakBytes, 52968931);
    assert.equal(feas.exactExecutionOrderScenarios['20/20'].peakBytes, 57139807);
    assert.equal(feas.exactExecutionOrderScenarios['20/25'].peakBytes, 52475936);
    assert.equal(feas.exactExecutionOrderScenarios['25/20'].peakBytes, 52648062);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].peakBytes, 72551561);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].admitted, false);
    assert.equal(feas.feasibleUnderSchemaDualCopyAt22Ms, false);
    assert.equal(OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation, 65536);
    assert.equal(CONFIRMATORY_LIMITS.maxCumulativeStudyBytes, 67108864);
  }
});

test('37. P8 Fix 1 reconciles wrong callback digest, mismatched elapsed time, transient existsSync false, lstat ENOENT & uncertain lookup conflict', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('7'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  const makeFitOutcome = (u) => {
    const segNum = Number(u.unitId.split('/')[2]);
    return { ...makeGoodOutcome(u), collection: makeSyntheticFitSegment(u.family, segNum, 1005) };
  };

  // a) Wrong callback digest AND mismatched callback elapsed time both reconcile to exact durable disk evidence
  for (const [label, patchFn] of [
    ['wrong-digest', (res) => ({ ...res, observerAckSha256: 'f'.repeat(64) })],
    ['mismatched-timing', (res) => ({ ...res, observedPostAckElapsedMs: 123 })],
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-conf-p8-t37-${label}-`));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const baseObs = createSyntheticTestObserver(clock);
      const obs = (ctx) => patchFn(baseObs(ctx));
      obs.isSyntheticTestOnly = true;

      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeFitOutcome,
        clock, invocationId: `inv-t37-${label.slice(0, 8)}`, completionObserver: obs, isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED', label);
      assert.equal(fit1.eligibleForContinuation, true, label);
      assert.equal(fit1.error, null, label);
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILED_PUBLISHED_AFTER_CALLBACK_RETURN_MISMATCH', label);
      assert.equal(fit1.observerReconciliation.callbackMismatch, true, label);
      assert.match(fit1.postPublishDiagnostic, /OBSERVER_CALLBACK_RETURN_MISMATCH_DISK/, label);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const v1 = reopened.verifyAuthoritativeUnitCompletion('fit-1', {
        expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true,
      });
      assert.equal(fit1.observerAckSha256, v1.observerAckSha256, label);
      assert.equal(fit1.observedPostAckElapsedMs, v1.observedPostAckElapsedMs, label);
      assert.notEqual(fit1.observerAckSha256, 'f'.repeat(64), label);
      assert.equal(fit1.observedPostAckElapsedMs, 0, label);

      // Fit-2 continues cleanly with reconciled disk evidence and fit reconstruction passes
      const prior1 = priorFromResult('fit-1', fit1);
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost, workerLauncher: makeFitOutcome,
        clock: makeFakeClock(), invocationId: `inv-t37-f2-${label.slice(0, 5)}`, isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'VERIFIED_COMPLETED', label);
      const recon = reopened.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: packetSha, isDryRunForTestOnly: true });
      assert.equal(recon.reconstructedFitC.sampleCount, 4020, label);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Temporary existsSync returning false once AFTER rename does NOT fool statIfPresent/lstatSync
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t37-exists-'));
    try {
      let ackRenamed = false;
      let existsFalseTriggered = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          const res = fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) ackRenamed = true;
          return res;
        },
        existsSync: (p) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) {
            existsFalseTriggered = true;
            return false;
          }
          return fs.existsSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t37-exists-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED');
      assert.equal(fit1.eligibleForContinuation, true);
      assert.equal(existsFalseTriggered, false, 'verifyAuthoritativeUnitCompletion must use lstatSync, never existsSync');
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const v1 = reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true });
      assert.equal(v1.observerAckSha256, fit1.observerAckSha256);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Transient lstat ENOENT once + existsSync=false ALWAYS removes hidden ack unconditionally -> FAILED agrees with reopened store
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t37-lstat-'));
    try {
      let ackRenamed = false;
      let lstatEnoentOnce = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          const res = fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) ackRenamed = true;
          return res;
        },
        existsSync: (p) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) return false;
          return fs.existsSync(p);
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && !lstatEnoentOnce && String(p).endsWith('fit-1.observer-ack.json')) {
            lstatEnoentOnce = true;
            const err = new Error('ENOENT: transient lookup');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t37-lstat-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILIATION_FAILED_ACK_REMOVED');
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);

      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost, workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL'); },
        clock: makeFakeClock(), invocationId: 'inv-t37-lstat-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Contradictory ENOENT (observer returned success, both lstat and unlink report ENOENT) records conflict -> reopened rejects
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t37-conf-'));
    try {
      let ackRenamed = false;
      let lstatHideOnce = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          const res = fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) ackRenamed = true;
          return res;
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && !lstatHideOnce && String(p).endsWith('fit-1.observer-ack.json')) {
            lstatHideOnce = true;
            const err = new Error('ENOENT: transient lookup');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
        unlinkSync: (p) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) {
            const err = new Error('ENOENT: transient unlink');
            err.code = 'ENOENT';
            throw err;
          }
          return fs.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t37-conf-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILIATION_FAILED_CONFLICT_RECORDED');
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json')), true);

      let sentinelCalls = 0;
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/
      );
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost, workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL'); },
        clock: makeFakeClock(), invocationId: 'inv-t37-conf-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('38. P8 Fix 2 recovers cleanly from post-unlink read EIO while preserving raw-bypass failure & runner diagnostics', () => {
  const r0 = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };

  // a) Transient post-unlink read EIO (fresh postUnlinkFd fails once; pinned colFd recovery read verifies hash)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t38-trans-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let unlinked = false;
      let rawTarget = null;
      let eioFired = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          const res = pinFx.fsOps.unlinkSync(p);
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) unlinked = true;
          return res;
        },
        readSync: (fd, buf, offset, len, pos) => {
          if (unlinked && !eioFired) {
            eioFired = true;
            const err = new Error('TRANSIENT_EIO_AFTER_UNLINK');
            err.code = 'EIO';
            throw err;
          }
          return pinFx.fsOps.readSync(fd, buf, offset, len, pos);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      const disp = w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(disp.disposed, true);
      assert.equal(disp.rawDeleted, true);
      assert.equal(disp.cleanupOutcome, 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_READ_ERROR');
      assert.equal(disp.verificationBasis, 'POST_UNLINK_RECOVERY_HASH_VERIFIED');
      assert.match(disp.postUnlinkDiagnostic, /TRANSIENT_EIO_AFTER_UNLINK/);
      assert.equal(fs.existsSync(w.absPath), false);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Persistent post-unlink read EIO (both postUnlinkFd and colFd fail while continuous pin & identity remain intact)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t38-pers-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let unlinked = false;
      let rawTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          const res = pinFx.fsOps.unlinkSync(p);
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) unlinked = true;
          return res;
        },
        readSync: (fd, buf, offset, len, pos) => {
          if (unlinked) {
            const err = new Error('PERSISTENT_EIO_AFTER_UNLINK');
            err.code = 'EIO';
            throw err;
          }
          return pinFx.fsOps.readSync(fd, buf, offset, len, pos);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      const disp = w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(disp.disposed, true);
      assert.equal(disp.rawDeleted, true);
      assert.equal(disp.cleanupOutcome, 'DISPOSED_PIN_CONFIRMED_POST_UNLINK_READ_ERROR');
      assert.equal(disp.verificationBasis, 'PRE_UNLINK_HASH_PLUS_CONTINUOUS_PIN_CONFIRMED');
      assert.match(disp.postUnlinkDiagnostic, /PERSISTENT_EIO_AFTER_UNLINK/);
      assert.equal(fs.existsSync(w.absPath), false);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Negative control: raw fs bypass inside unlinkSync (outside synthetic wrapper) MUST fail closed & never report disposed=true
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t38-bypass-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let colTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            fs.chmodSync(colTarget, 0o666);
            fs.writeFileSync(colTarget, JSON.stringify({ unitId: 'fit/C/1', rows: [] }) + '\n', 'utf8');
          }
          return pinFx.fsOps.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      colTarget = col.absPath;
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK|COLLECTION_MODIFIED_DURING_STDOUT_UNLINK/
      );
      assert.equal(w.getStats().disposed, false);
      assert.equal(w.getStats().rawDeleted, true);
      assert.equal(w.getStats().cleanupOutcome, 'POST_UNLINK_PIN_BREACHED_RAW_DELETED');
      assert.equal(fs.existsSync(w.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Runner records cleanupOutcome & postUnlinkDiagnostic when post-unlink read EIO recovers cleanly
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p8-t38-run-'));
    try {
      const { packetSha, receipt } = makeOfflineTestFixtures('8'.repeat(64));
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let unlinked = false;
      let rawTarget = null;
      let eioFired = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          const res = pinFx.fsOps.unlinkSync(p);
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) unlinked = true;
          return res;
        },
        readSync: (fd, buf, offset, len, pos) => {
          if (unlinked && !eioFired) {
            eioFired = true;
            const err = new Error('RUNNER_TRANSIENT_EIO');
            err.code = 'EIO';
            throw err;
          }
          return pinFx.fsOps.readSync(fd, buf, offset, len, pos);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
        packetSha256: packetSha, receipt, store, hostProbe: makeGoodHost,
        workerLauncher: (u) => {
          if (u.unitId === 'fit/C/1') {
            const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 5 });
            rawTarget = w.absPath;
            w.writeRow(r0);
            w.close();
            return { ...makeGoodOutcome(u), stdoutWriter: w, collection: { unitId: u.unitId, phase: u.phase, family: u.family, rows: [r0] } };
          }
          return makeGoodOutcome(u);
        },
        clock: makeFakeClock(), invocationId: 'inv-t38-run-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED');
      assert.equal(fit1.completedUnits[0].cleanupOutcome, 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_READ_ERROR');
      assert.match(fit1.completedUnits[0].postUnlinkDiagnostic, /RUNNER_TRANSIENT_EIO/);
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'captures/fit_C_1.collection.json'), 'utf8')).rows.length, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('39. P9 Fix 1 prevents failed batch from authorizing successor on transient missing transcript, finalization, or attempt lookup', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('9'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  function runMissingLookupPhysCase(tag, targetSuffix) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-conf-p9-t39-${tag}-`));
    try {
      let ackRenamed = false;
      let hiddenOnce = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          const res = fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) ackRenamed = true;
          return res;
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && !hiddenOnce && String(p).endsWith(targetSuffix)) {
            hiddenOnce = true;
            const err = new Error(`ENOENT: transient lookup for ${targetSuffix}`);
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: `inv-t39-${tag}-01`, isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILIATION_FAILED_ACK_REMOVED');
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), false);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1/
      );
      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: `inv-t39-${tag}-02`, isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // a) Exact B1-transcript transient ENOENT after observer-ack rename
  runMissingLookupPhysCase('tx', 'fit-1.process-transcript.json');
  // b) Exact B1-finalization transient ENOENT after observer-ack rename
  runMissingLookupPhysCase('fin', 'fit-1.finalization.json');
  // c) Same for attempt file + offline-1 transcript
  runMissingLookupPhysCase('att', 'attempt.fit-1.json');
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t39-offtx-'));
    try {
      const off = buildConfirmatoryOfflinePlan(design);
      let ackRenamed = false;
      let hiddenOnce = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          const res = fs.renameSync(from, to);
          if (String(to).endsWith('offline-1.observer-ack.json')) ackRenamed = true;
          return res;
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && !hiddenOnce && String(p).endsWith('offline-1.process-transcript.json')) {
            hiddenOnce = true;
            const err = new Error('ENOENT: transient lookup for offline-1.process-transcript.json');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-t39-h3' });
      const clock1 = makeFakeClock();
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { clock1.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock: clock1, invocationId: 'inv-t39-off1-01', isDryRunForTestOnly: true,
      });
      assert.equal(off1.status, 'FAILED');
      assert.equal(off1.eligibleForContinuation, false);
      assert.equal(off1.observerReconciliation.outcome, 'RECONCILIATION_FAILED_ACK_REMOVED');

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('offline-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:offline-1/
      );
      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('offline-1', off1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store: reopened, enginePredict: () => { sentinelCalls++; throw new Error('SENTINEL_MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t39-off2-02', isDryRunForTestOnly: true,
      });
      assert.equal(off2.status, 'REJECTED_PREFLIGHT');
      assert.equal(off2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Combined fault: transcript transiently ENOENT AND observer-ack unlink reports ENOENT -> conflict recorded, reopened rejects
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t39-comb-'));
    try {
      let ackRenamed = false;
      let hiddenOnce = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          const res = fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.observer-ack.json')) ackRenamed = true;
          return res;
        },
        lstatSync: (p, opts) => {
          if (ackRenamed && !hiddenOnce && String(p).endsWith('fit-1.process-transcript.json')) {
            hiddenOnce = true;
            const err = new Error('ENOENT: transient transcript');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
        unlinkSync: (p) => {
          if (ackRenamed && String(p).endsWith('fit-1.observer-ack.json')) {
            const err = new Error('ENOENT: transient ack unlink');
            err.code = 'ENOENT';
            throw err;
          }
          return fs.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t39-comb-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerReconciliation.outcome, 'RECONCILIATION_FAILED_CONFLICT_RECORDED');
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json')), true);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/
      );
      let sentinelCalls = 0;
      const prior1 = { ...priorFromResult('fit-1', fit1), observerAckSha256: '0'.repeat(64), continuationGrantSha256: '0'.repeat(64), observedPostAckMs: 0 };
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t39-comb-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('40. P9 Fix 2 reconciles post-unlink throw while collection pinned, preserves genuine unlink failure & records uncertain probe state', () => {
  const r0 = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };

  // a) Exact B2 repro: unlinkSync deletes raw file then throws -> reconciled cleanly with rawDeleted=true & runner metadata
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t40-postthrow-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          const res = pinFx.fsOps.unlinkSync(p);
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            throw new Error('SIMULATED_IO_AFTER_RAW_UNLINK');
          }
          return res;
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      const disp = w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(disp.disposed, true);
      assert.equal(disp.rawDeleted, true);
      assert.equal(disp.rawState, 'RAW_DELETED_DESPITE_UNLINK_ERROR');
      assert.equal(disp.rawDeletionUncertain, false);
      assert.equal(disp.cleanupOutcome, 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW');
      assert.match(disp.postUnlinkDiagnostic, /SIMULATED_IO_AFTER_RAW_UNLINK/);
      assert.equal(w.getStats().rawDeleted, true);
      assert.equal(w.getStats().rawState, 'RAW_DELETED_DESPITE_UNLINK_ERROR');
      assert.equal(fs.existsSync(w.absPath), false);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
      assert.equal(pinFx.isPathPinned(col.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t40-run-'));
    try {
      const { packetSha, receipt } = makeOfflineTestFixtures('a'.repeat(64));
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          const res = pinFx.fsOps.unlinkSync(p);
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            throw new Error('RUNNER_POST_UNLINK_THROW');
          }
          return res;
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
        packetSha256: packetSha, receipt, store, hostProbe: makeGoodHost,
        workerLauncher: (u) => {
          if (u.unitId === 'fit/C/1') {
            const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 5 });
            rawTarget = w.absPath;
            w.writeRow(r0);
            w.close();
            return { ...makeGoodOutcome(u), stdoutWriter: w, collection: { unitId: u.unitId, phase: u.phase, family: u.family, rows: [r0] } };
          }
          return makeGoodOutcome(u);
        },
        clock: makeFakeClock(), invocationId: 'inv-t40-run-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'VERIFIED_COMPLETED');
      assert.equal(fit1.completedUnits[0].cleanupOutcome, 'DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW');
      assert.equal(fit1.completedUnits[0].rawState, 'RAW_DELETED_DESPITE_UNLINK_ERROR');
      assert.equal(fit1.completedUnits[0].rawDeletionUncertain, false);
      assert.match(fit1.completedUnits[0].postUnlinkDiagnostic, /RUNNER_POST_UNLINK_THROW/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Genuine pre-deletion unlinkSync failure (raw file still present with intact bytes)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t40-prethrow-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            throw new Error('PRE_UNLINK_EPERM');
          }
          return pinFx.fsOps.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const origRaw = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /PRE_UNLINK_EPERM/
      );
      const st = w.getStats();
      assert.equal(st.disposed, false);
      assert.equal(st.rawDeleted, false);
      assert.equal(st.rawState, 'RAW_STILL_PRESENT');
      assert.equal(st.rawDeletionUncertain, false);
      assert.equal(st.cleanupOutcome, 'UNLINK_FAILED_RAW_RETAINED');
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), origRaw), 0);
      assert.equal(pinFx.isPathPinned(col.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Uncertain state: unlinkSync throws AND raw probe lstatSync throws EIO -> rawDeleted=null, rawDeletionUncertain=true
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t40-uncertain-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let unlinkAttempted = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            unlinkAttempted = true;
            throw new Error('SIMULATED_UNLINK_IO');
          }
          return pinFx.fsOps.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (unlinkAttempted && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            const err = new Error('EIO_RAW_PROBE');
            err.code = 'EIO';
            throw err;
          }
          return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /STDOUT_UNLINK_UNCERTAIN:fit\/C\/1/
      );
      const st = w.getStats();
      assert.equal(st.disposed, false);
      assert.equal(st.rawDeleted, null);
      assert.equal(st.rawDeletionUncertain, true);
      assert.equal(st.rawState, 'RAW_DELETION_UNCERTAIN');
      assert.equal(st.cleanupOutcome, 'UNLINK_ERROR_RAW_STATE_UNCERTAIN');
      assert.equal(pinFx.isPathPinned(col.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Negative control: raw fs bypass tampers collection + deletes raw + throws -> MUST still fail closed (disposed=false, rawDeleted=true)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p9-t40-bypass-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let colTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            fs.chmodSync(colTarget, 0o666);
            fs.writeFileSync(colTarget, JSON.stringify({ unitId: 'fit/C/1', rows: [] }) + '\n', 'utf8');
            pinFx.fsOps.unlinkSync(p);
            throw new Error('SIMULATED_IO_AFTER_RAW_UNLINK');
          }
          return pinFx.fsOps.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      colTarget = col.absPath;
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK|COLLECTION_MODIFIED_DURING_STDOUT_UNLINK/
      );
      assert.equal(w.getStats().disposed, false);
      assert.equal(w.getStats().rawDeleted, true);
      assert.equal(w.getStats().cleanupOutcome, 'POST_UNLINK_PIN_BREACHED_RAW_DELETED');
      assert.equal(pinFx.isPathPinned(col.absPath), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('41. P10 Failure A fix: durable conflict or retained study.lock.json blocks restart, fit reconstruction & successors on post-rename ENOENT', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('c'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  function makePostRenameAllEnoentFs(targetFile, extra = {}) {
    let ackRenamed = false;
    return {
      ...fs,
      renameSync: (from, to) => {
        if (extra.failConflictRename && String(to).endsWith(`${extra.failConflictRename}.finalization-conflict.json`)) {
          const err = new Error('CONFLICT_ENOSPC');
          err.code = 'ENOSPC';
          throw err;
        }
        fs.renameSync(from, to);
        if (String(to).endsWith(targetFile)) {
          ackRenamed = true;
          const err = new Error('SIMULATED_IO_AFTER_ACK_RENAME');
          err.code = 'EIO';
          throw err;
        }
      },
      lstatSync: (p, opts) => {
        if (ackRenamed && String(p).endsWith(targetFile)) {
          const err = new Error(`ENOENT: ${targetFile}`);
          err.code = 'ENOENT';
          throw err;
        }
        return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
      },
      unlinkSync: (p) => {
        if (ackRenamed && String(p).endsWith(targetFile)) {
          const err = new Error(`ENOENT: unlink ${targetFile}`);
          err.code = 'ENOENT';
          throw err;
        }
        return fs.unlinkSync(p);
      },
      readFileSync: (p, enc) => {
        if (extra.failConflictRead && ackRenamed && String(p).endsWith(`${extra.failConflictRead}.finalization-conflict.json`)) {
          const err = new Error('CONFLICT_READ_EIO');
          err.code = 'EIO';
          throw err;
        }
        return enc !== undefined ? fs.readFileSync(p, enc) : fs.readFileSync(p);
      },
    };
  }

  // a) Exact P9 Failure A on fit-1 -> fit-2 (genuine ack on disk + durable verified conflict blocks reopen & successor)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t41-a-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: makePostRenameAllEnoentFs('fit-1.observer-ack.json') });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t41-a-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.equal(fit1.observerReconciliation.durableDecision, 'FAILED_CONFLICT_RECORDED');
      assert.equal(fit1.observerReconciliation.conflictRecorded, true);
      assert.equal(fit1.observerReconciliation.ackAbsenceProven, false);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), true);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json')), true);

      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/
      );
      const obsSha = sha256File(path.join(dir, 'process-evidence/fit-1.observer-ack.json'));
      const finSha = sha256File(path.join(dir, 'process-evidence/fit-1.finalization.json'));
      const prior1 = { ...priorFromResult('fit-1', fit1), finalizationSha256: finSha, observerAckSha256: obsSha, observedPostAckMs: 0 };
      let sentinelCalls = 0;
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_STOP'); },
        clock: makeFakeClock(), invocationId: 'inv-t41-a-02', isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Exact P9 Failure A on fit reconstruction (fit-1 conflict blocks loadAndVerifyPersistedFitSegments)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t41-fitrec-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: makePostRenameAllEnoentFs('fit-1.observer-ack.json') });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost,
        workerLauncher: (u) => ({ ...makeGoodOutcome(u), collection: makeSyntheticFitSegment(u.family, Number(u.unitId.split('/')[2]), 1005) }),
        clock: makeFakeClock(), invocationId: 'inv-t41-fr-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Exact P9 Failure A on offline-1 -> offline-2 (0 sentinel calls, 0 attempt consumed)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t41-off-'));
    try {
      const off = buildConfirmatoryOfflinePlan(design);
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: makePostRenameAllEnoentFs('offline-1.observer-ack.json') });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-t41-h3' });
      const c1 = makeFakeClock();
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { c1.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock: c1, invocationId: 'inv-t41-off1-01', isDryRunForTestOnly: true,
      });
      assert.equal(off1.status, 'FAILED');
      assert.equal(off1.observerReconciliation.conflictRecorded, true);
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('offline-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:offline-1/
      );
      const obsSha = sha256File(path.join(dir, 'process-evidence/offline-1.observer-ack.json'));
      const finSha = sha256File(path.join(dir, 'process-evidence/offline-1.finalization.json'));
      const prior1 = { ...priorFromResult('offline-1', off1), finalizationSha256: finSha, observerAckSha256: obsSha, observedPostAckMs: 0 };
      let sentinelCalls = 0;
      const c2 = makeFakeClock();
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store: reopened, enginePredict: () => { sentinelCalls++; c2.advance(300000); throw new Error('SENTINEL_STOP'); },
        clock: c2, invocationId: 'inv-t41-off2-02', isDryRunForTestOnly: true,
      });
      assert.equal(off2.status, 'REJECTED_PREFLIGHT');
      assert.equal(off2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Conflict write ENOSPC OR read-back verify EIO retains study.lock.json so reopen & successor fail closed!
  for (const [tag, extra] of [['enospc', { failConflictRename: 'fit-1' }], ['readback-eio', { failConflictRead: 'fit-1' }]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-conf-p10-t41-lk-${tag}-`));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: makePostRenameAllEnoentFs('fit-1.observer-ack.json', extra) });
      assert.throws(
        () => runConfirmatoryPhysicalBatch({
          batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
          store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
          clock: makeFakeClock(), invocationId: `inv-t41-lk-${tag}`, isDryRunForTestOnly: true,
        }),
        /UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE:fit-1/
      );
      assert.equal(fs.existsSync(path.join(dir, 'study.lock.json')), true);
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_STUDY_LOCK_UNRESOLVED:fit-1/
      );
      let sentinelCalls = 0;
      const prior1 = {
        batchId: 'fit-1',
        attemptSha256: sha256File(path.join(dir, 'attempts/attempt.fit-1.json')),
        transcriptSha256: sha256File(path.join(dir, 'process-evidence/fit-1.process-transcript.json')),
        finalizationSha256: sha256File(path.join(dir, 'process-evidence/fit-1.finalization.json')),
        observerAckSha256: sha256File(path.join(dir, 'process-evidence/fit-1.observer-ack.json')),
        observedPostAckMs: 0,
      };
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_STOP'); },
        clock: makeFakeClock(), invocationId: `inv-t41-lk2-${tag}`, isDryRunForTestOnly: true,
      });
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.match(fit2.error, /STUDY_LOCK_HELD:fit-2/);
      assert.equal(sentinelCalls, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // e) Lying unlinkSync leaving observer-ack.json intact despite REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH still rejected
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t41-lying-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const prior = seedObservedPredecessor(store, 'fit-1', { packetSha256: packetSha, receipt, invocationId: 'inv-t41-ly-01' });
      store.writeAndVerifyFinalizationConflict('fit-1', 'inv-t41-ly-01', {
        status: 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH', packetSha256: packetSha,
      });
      assert.equal(prior.observerAckSha256.length, 64);
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_FINALIZATION_CONFLICT:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('42. P10 Failure B fix: 4-probe corroborated deletion rejects misleading ENOENT, silent no-op unlink, reserves uncertain raw bytes & logs failedUnitCleanup', () => {
  const r0 = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };

  // a) Exact P9 Failure B: pre-unlink EIO + single misleading lstatSync ENOENT -> MUST fail closed, preserve raw bytes, reserve uncertain raw
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t42-b-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let unlinkErrored = false;
      let misledOnce = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            unlinkErrored = true;
            const err = new Error('PRE_UNLINK_EIO');
            err.code = 'EIO';
            throw err;
          }
          return pinFx.fsOps.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (unlinkErrored && !misledOnce && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            misledOnce = true;
            const err = new Error('ENOENT: misleading single probe');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const origRaw = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE:fit\/C\/1/
      );
      const st = w.getStats();
      assert.equal(st.disposed, false);
      assert.equal(st.rawDeleted, false);
      assert.equal(st.rawDeletionUncertain, true);
      assert.equal(st.rawState, 'RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE');
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), origRaw), 0);
      assert.equal(JSON.parse(fs.readFileSync(col.absPath, 'utf8')).rows.length, 1);
      assert.equal(pinFx.isPathPinned(col.absPath), false);
      assert.ok(store.getUncertainRawReservedBytes() >= st.maxTotalBytes);
      assert.ok(store.getEffectiveChargedBytes() >= origRaw.length + fs.statSync(col.absPath).size);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Runner records failedUnitCleanup & chargedStudyBytes in both return object AND process-transcript.json!
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t42-run-'));
    try {
      const { packetSha, receipt } = makeOfflineTestFixtures('d'.repeat(64));
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let unlinkErrored = false;
      let misledOnce = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            unlinkErrored = true;
            const err = new Error('PRE_UNLINK_EIO');
            err.code = 'EIO';
            throw err;
          }
          return pinFx.fsOps.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (unlinkErrored && !misledOnce && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            misledOnce = true;
            const err = new Error('ENOENT: misleading single probe');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
        packetSha256: packetSha, receipt, store, hostProbe: makeGoodHost,
        workerLauncher: (u) => {
          if (u.unitId === 'fit/C/1') {
            const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 5 });
            rawTarget = w.absPath;
            w.writeRow(r0);
            w.close();
            return { ...makeGoodOutcome(u), stdoutWriter: w, collection: { unitId: u.unitId, phase: u.phase, family: u.family, rows: [r0] } };
          }
          return makeGoodOutcome(u);
        },
        clock: makeFakeClock(), invocationId: 'inv-t42-run-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.eligibleForContinuation, false);
      assert.ok(fit1.failedUnitCleanup != null);
      assert.equal(fit1.failedUnitCleanup.unitId, 'fit/C/1');
      assert.equal(fit1.failedUnitCleanup.rawDeleted, false);
      assert.equal(fit1.failedUnitCleanup.rawDeletionUncertain, true);
      const tx = JSON.parse(fs.readFileSync(path.join(dir, 'process-evidence/fit-1.process-transcript.json'), 'utf8'));
      assert.equal(tx.failedUnitCleanup.unitId, 'fit/C/1');
      assert.equal(tx.failedUnitCleanup.rawState, 'RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE');
      assert.equal(tx.chargedStudyBytes, fit1.chargedStudyBytes);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Silent no-op unlinkSync (returns ok while raw file still exists) fails closed!
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t42-noop-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) return;
          return pinFx.fsOps.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const origRaw = fs.readFileSync(w.absPath);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /STDOUT_UNLINK_SILENT_NOOP_RAW_PRESENT:fit\/C\/1/
      );
      assert.equal(w.getStats().disposed, false);
      assert.equal(w.getStats().rawDeleted, false);
      assert.equal(Buffer.compare(fs.readFileSync(w.absPath), origRaw), 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Missing raw file from readdirSync still charges full maxTotalBytes via uncertainRawReservations
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p10-t42-res-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let errored = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            errored = true;
            const err = new Error('UNLINK_EIO');
            err.code = 'EIO';
            throw err;
          }
          return pinFx.fsOps.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (errored && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            const err = new Error('EIO');
            err.code = 'EIO';
            throw err;
          }
          return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 10 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /STDOUT_UNLINK_UNCERTAIN:fit\/C\/1/
      );
      assert.equal(store.getUncertainRawReservedBytes(), 10 * OPTION_C_SCHEMA_BOUNDS.maxRowBytesCompact);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('43. P10 failure-path storage peaks fit inside 64 MiB for all 5 admitted scenarios & exact cap/+1B enforced with lock retained', () => {
  const feas = getDesignFeasibility();
  assert.ok(feas.failurePathPeaksByScenario != null);
  for (const k of ['25/25', '22/22', '20/20', '20/25', '25/20']) {
    const fp = feas.failurePathPeaksByScenario[k];
    assert.equal(fp.admitted, true, `Failure path peak for ${k} must fit inside 64 MiB: ${fp.worstFailurePeakBytes}`);
    assert.ok(fp.worstFailurePeakBytes >= feas.exactExecutionOrderScenarios[k].peakBytes);
  }
  assert.equal(feas.failurePathPeaksByScenario['15/15'].admitted, false);
  // Zero-byte delta on standard execution-order peaks vs P9
  assert.equal(feas.exactExecutionOrderScenarios['25/25'].peakBytes, 47984191);
  assert.equal(feas.exactExecutionOrderScenarios['22/22'].peakBytes, 52968931);
  assert.equal(feas.exactExecutionOrderScenarios['20/20'].peakBytes, 57139807);
  assert.equal(feas.exactExecutionOrderScenarios['20/25'].peakBytes, 52475936);
  assert.equal(feas.exactExecutionOrderScenarios['25/20'].peakBytes, 52648062);
  assert.equal(feas.exactExecutionOrderScenarios['15/15'].peakBytes, 72551561);
});

test('44. P11 parameterized offline fault matrix passes with zero state disagreements across all operation families, restart faults & combined faults', async () => {
  const modPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/fault-matrix.mjs');
  const { runOfflineFaultMatrix } = await import(pathToFileURL(modPath).href);
  const report = runOfflineFaultMatrix({ rootDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..') });
  assert.equal(report.disagreements, 0, `Fault matrix disagreements: ${JSON.stringify(report.cases.filter(c => !c.agreed))}`);
  assert.equal(report.agreedCases, report.totalCases);
  assert.ok(report.totalCases >= 50);
  assert.ok(report.byOperation.attempt_create >= 5);
  assert.ok(report.byOperation.provisional_transcript >= 5);
  assert.ok(report.byOperation.provisional_finalization >= 6);
  assert.ok(report.byOperation.observer_ack >= 9);
  assert.ok(report.byOperation.continuation_grant >= 6);
  assert.ok(report.byOperation.conflict_publication >= 3);
  assert.ok(report.byOperation.raw_deletion_cleanup >= 10);
  assert.ok(report.byKind.combined >= 10);
  assert.ok(report.excludedCases.length >= 3);
});

test('45. P11 positive-only continuation grant blocks conflict-ENOENT/deleted-conflict, enforces grant deadlines, digest binding & ambiguous-grant lock retention', () => {
  const { packetSha, receipt, makeCont } = makeOfflineTestFixtures('5'.repeat(64));
  const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
  const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
  const fit2Units = phys.fitUnits.filter(u => u.batchId === 'fit-2');

  function makePostRenameAllEnoentFs(targetFile) {
    let ackRenamed = false;
    return {
      ...fs,
      renameSync: (from, to) => {
        fs.renameSync(from, to);
        if (String(to).endsWith(targetFile)) {
          ackRenamed = true;
          const err = new Error('SIMULATED_IO_AFTER_ACK_RENAME');
          err.code = 'EIO';
          throw err;
        }
      },
      lstatSync: (p, opts) => {
        if (ackRenamed && String(p).endsWith(targetFile)) {
          const err = new Error(`ENOENT: ${targetFile}`);
          err.code = 'ENOENT';
          throw err;
        }
        return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
      },
      unlinkSync: (p) => {
        if (ackRenamed && String(p).endsWith(targetFile)) {
          const err = new Error(`ENOENT: unlink ${targetFile}`);
          err.code = 'ENOENT';
          throw err;
        }
        return fs.unlinkSync(p);
      },
    };
  }

  // a) Exact P10 Blocker 1 repro: conflict saved + ONE ENOENT lookup on fit-1.finalization-conflict.json during fit-2 preflight
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t45-b1-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: makePostRenameAllEnoentFs('fit-1.observer-ack.json') });
      const fit1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost,
        workerLauncher: (u) => ({ ...makeGoodOutcome(u), collection: makeSyntheticFitSegment(u.family, Number(u.unitId.split('/')[2]), 1005) }),
        clock: makeFakeClock(), invocationId: 'inv-t45-b1-01', isDryRunForTestOnly: true,
      });
      assert.equal(fit1.status, 'FAILED');
      assert.equal(fit1.continuationGrantSha256, null);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.continuation-grant.json')), false);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.observer-ack.json')), true);
      assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json')), true);

      let conflictHiddenOnce = false;
      const hideConflictFs = {
        ...fs,
        lstatSync: (p, opts) => {
          if (!conflictHiddenOnce && String(p).endsWith('fit-1.finalization-conflict.json')) {
            conflictHiddenOnce = true;
            const err = new Error('ENOENT: transient conflict');
            err.code = 'ENOENT';
            throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: hideConflictFs });
      const prior1 = {
        batchId: 'fit-1',
        attemptSha256: sha256File(path.join(dir, 'attempts/attempt.fit-1.json')),
        transcriptSha256: sha256File(path.join(dir, 'process-evidence/fit-1.process-transcript.json')),
        finalizationSha256: sha256File(path.join(dir, 'process-evidence/fit-1.finalization.json')),
        observerAckSha256: sha256File(path.join(dir, 'process-evidence/fit-1.observer-ack.json')),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      let sentinelCalls = 0;
      const fit2 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('fit-1', 'fit-2', prior1), priorBatchEvidence: prior1,
        store: reopened, hostProbe: makeGoodHost,
        workerLauncher: () => { sentinelCalls++; throw new Error('SENTINEL_MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t45-b1-02', isDryRunForTestOnly: true,
      });
      assert.equal(conflictHiddenOnce, true);
      assert.equal(fit2.status, 'REJECTED_PREFLIGHT');
      assert.equal(fit2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
      assert.match(fit2.error, /PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:fit-1/);

      // Even if finalization-conflict.json is completely deleted, absence of continuation-grant.json STILL blocks reopen & fit reconstruction!
      fs.unlinkSync(path.join(dir, 'process-evidence/fit-1.finalization-conflict.json'));
      const cleanReopen = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => cleanReopen.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:fit-1/
      );
      assert.throws(
        () => cleanReopen.loadAndVerifyPersistedFitSegments({ expectedPacketSha256: packetSha, isDryRunForTestOnly: true }),
        /PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Offline-1 -> offline-2 with transient ENOENT on offline-1.finalization-conflict.json rejects cleanly
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t45-off-'));
    try {
      const off = buildConfirmatoryOfflinePlan(design);
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: makePostRenameAllEnoentFs('offline-1.observer-ack.json') });
      const priorH3 = seedObservedPredecessor(store, 'heldout-3', { packetSha256: packetSha, receipt, invocationId: 'inv-t45-h3' });
      const c1 = makeFakeClock();
      const off1 = runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', priorH3), priorBatchEvidence: priorH3,
        store, enginePredict: () => { c1.advance(120000); return { status: 'SUCCESS', inputHash: '4'.repeat(64), metrics: makeValidMetrics(25, 50, 8, 0) }; },
        clock: c1, invocationId: 'inv-t45-off1-01', isDryRunForTestOnly: true,
      });
      assert.equal(off1.status, 'FAILED');
      assert.equal(off1.continuationGrantSha256, null);
      let hiddenOnce = false;
      const hideConflictFs = {
        ...fs,
        lstatSync: (p, opts) => {
          if (!hiddenOnce && String(p).endsWith('offline-1.finalization-conflict.json')) {
            hiddenOnce = true;
            const err = new Error('ENOENT'); err.code = 'ENOENT'; throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const prior1 = {
        batchId: 'offline-1',
        attemptSha256: sha256File(path.join(dir, 'attempts/attempt.offline-1.json')),
        transcriptSha256: sha256File(path.join(dir, 'process-evidence/offline-1.process-transcript.json')),
        finalizationSha256: sha256File(path.join(dir, 'process-evidence/offline-1.finalization.json')),
        observerAckSha256: sha256File(path.join(dir, 'process-evidence/offline-1.observer-ack.json')),
        continuationGrantSha256: '0'.repeat(64),
        observedPostAckMs: 0,
      };
      let sentinelCalls = 0;
      const off2 = runConfirmatoryOfflineSlot({
        slotId: 'offline-2', offlinePlan: off, packetSha256: packetSha, receipt,
        continuationReceipt: makeCont('offline-1', 'offline-2', prior1), priorBatchEvidence: prior1,
        store: createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: hideConflictFs }),
        enginePredict: () => { sentinelCalls++; throw new Error('SENTINEL_MUST_NOT_RUN'); },
        clock: makeFakeClock(), invocationId: 'inv-t45-off2-02', isDryRunForTestOnly: true,
      });
      assert.equal(off2.status, 'REJECTED_PREFLIGHT');
      assert.equal(off2.attemptConsumed, false);
      assert.equal(sentinelCalls, 0);
      assert.match(off2.error, /PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:offline-1/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Continuation grant deadline boundaries (4999/5000 PASS, 5001 FAIL no grant) & tampered observer-ack self-cert rejection
  for (const [delayMs, expectPass] of [[4999, true], [5000, true], [5001, false]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-conf-p11-t45-g-${delayMs}-`));
    try {
      const clock = makeFakeClock();
      const store = createConfirmatoryStore({
        studyDir: dir, allowCreate: true,
        beforeRenameHook: (absPath) => {
          if (absPath.endsWith('fit-1.continuation-grant.json')) clock.advance(delayMs);
        },
      });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock, invocationId: `inv-t45-g-${delayMs}`, isDryRunForTestOnly: true,
      });
      if (expectPass) {
        assert.equal(r1.status, 'VERIFIED_COMPLETED');
        assert.ok(r1.continuationGrantSha256);
      } else {
        assert.equal(r1.status, 'FAILED');
        assert.equal(r1.continuationGrantSha256, null);
        assert.equal(fs.existsSync(path.join(dir, 'process-evidence/fit-1.continuation-grant.json')), false);
        assert.match(r1.error, /CONTINUATION_GRANT_POST_ACK_WALL_ALLOWANCE_EXCEEDED:5001/);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // d) Tampered observer-ack (eligibleForContinuation: true) and missing/wrong priorContinuationGrantSha256 rejected
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t45-tamp-'));
    try {
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t45-tamp-01', isDryRunForTestOnly: true,
      });
      assert.throws(
        () => verifyContinuationApproval(
          { ...makeCont('fit-1', 'fit-2', priorFromResult('fit-1', r1)), priorContinuationGrantSha256: null },
          {
            expectedPacketSha256: packetSha, expectedFromBatch: 'fit-1', expectedToBatch: 'fit-2',
            expectedPriorAttemptSha256: r1.attemptSha256, expectedPriorTranscriptSha256: r1.transcriptSha256,
            expectedPriorFinalizationSha256: r1.finalizationSha256, expectedPriorObserverAckSha256: r1.observerAckSha256,
            expectedPriorContinuationGrantSha256: r1.continuationGrantSha256,
            isDryRunForTestOnly: true,
          }
        ),
        /CONTINUATION_GRANT_HASH_REQUIRED/
      );
      const obsPath = path.join(dir, 'process-evidence/fit-1.observer-ack.json');
      const { ackHash: _a, ...obsBody } = JSON.parse(fs.readFileSync(obsPath, 'utf8'));
      const badObs = { ...obsBody, eligibleForContinuation: true };
      fs.writeFileSync(obsPath, JSON.stringify(canonical({ ...badObs, ackHash: hash(badObs) })) + '\n', 'utf8');
      assert.throws(
        () => store.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_OBSERVER_ACK_SELF_CERTIFIED_FORBIDDEN:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // e) Post-grant-rename EIO reconciles cleanly when grant exists, and retains study.lock.json when grant lookup is ambiguous
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t45-grec-'));
    try {
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.continuation-grant.json')) {
            const err = new Error('SIMULATED_IO_AFTER_GRANT_RENAME'); err.code = 'EIO'; throw err;
          }
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      const r1 = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
        store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
        clock: makeFakeClock(), invocationId: 'inv-t45-gr-01', isDryRunForTestOnly: true,
      });
      assert.equal(r1.status, 'VERIFIED_COMPLETED');
      assert.equal(r1.eligibleForContinuation, true);
      assert.ok(r1.continuationGrantSha256);
      assert.equal(r1.observerReconciliation.outcome, 'RECONCILED_GRANT_PUBLISHED_AFTER_POST_PUBLISH_ERROR');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t45-glk-'));
    try {
      let grantRenamed = false;
      const faultFs = {
        ...fs,
        renameSync: (from, to) => {
          fs.renameSync(from, to);
          if (String(to).endsWith('fit-1.continuation-grant.json')) {
            grantRenamed = true;
            const err = new Error('SIMULATED_IO_AFTER_GRANT_RENAME'); err.code = 'EIO'; throw err;
          }
        },
        lstatSync: (p, opts) => {
          if (grantRenamed && String(p).endsWith('fit-1.continuation-grant.json')) {
            const err = new Error('ENOENT: ambiguous grant'); err.code = 'ENOENT'; throw err;
          }
          return opts !== undefined ? fs.lstatSync(p, opts) : fs.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs });
      assert.throws(
        () => runConfirmatoryPhysicalBatch({
          batchId: 'fit-1', units: fit1Units, packetSha256: packetSha, receipt,
          store, hostProbe: makeGoodHost, workerLauncher: makeGoodOutcome,
          clock: makeFakeClock(), invocationId: 'inv-t45-glk-01', isDryRunForTestOnly: true,
        }),
        /UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE:fit-1/
      );
      assert.equal(fs.existsSync(path.join(dir, 'study.lock.json')), true);
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.throws(
        () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: packetSha, isDryRunForTestOnly: true, requiredOnDisk: true }),
        /PREDECESSOR_STUDY_LOCK_UNRESOLVED:fit-1/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('46. P11 durable write-ahead raw reservations survive restart, directory omission & ENOSPC, fail closed on corrupt/EIO & clear cleanly on dispose', () => {
  const r0 = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };
  const { packetSha, receipt } = makeOfflineTestFixtures('6'.repeat(64));

  // a) Exact P10 Blocker 2 repro: reservation (2,025 B) survives restart and blocks cap+1B even when readdirSync omits raw file!
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t46-b2-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let unlinkErrored = false;
      let misledOnce = false;
      const faultFs = {
        ...pinFx.fsOps,
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            unlinkErrored = true;
            const err = new Error('PRE_UNLINK_EIO'); err.code = 'EIO'; throw err;
          }
          return pinFx.fsOps.unlinkSync(p);
        },
        lstatSync: (p, opts) => {
          if (unlinkErrored && !misledOnce && rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            misledOnce = true;
            const err = new Error('ENOENT: misleading'); err.code = 'ENOENT'; throw err;
          }
          return opts !== undefined ? pinFx.fsOps.lstatSync(p, opts) : pinFx.fsOps.lstatSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE/
      );
      assert.equal(fs.statSync(w.absPath).size, 194);
      assert.equal(store.getUncertainRawReservedBytes(), 2025);

      const reopenedClean = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.equal(reopenedClean.getUncertainRawReservedBytes(), 2025);
      const actualDiskBytes = reopenedClean.getTotalBytesUsed();
      const cap = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes;

      const omitRawFs = {
        ...fs,
        readdirSync: (p, opts) => {
          const list = opts !== undefined ? fs.readdirSync(p, opts) : fs.readdirSync(p);
          if (path.resolve(String(p)) === path.dirname(w.absPath)) {
            return list.filter(ent => (typeof ent === 'string' ? ent : ent.name) !== path.basename(w.absPath));
          }
          return list;
        },
      };
      const reopenedOmitRaw = createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: omitRawFs });
      assert.ok(reopenedOmitRaw.getEffectiveChargedBytes() >= actualDiskBytes);
      assert.throws(
        () => reopenedOmitRaw.reserveBytes(cap - actualDiskBytes + 1, 'OVER_CAP_BY_1B'),
        /STORAGE_CAP_EXCEEDED:OVER_CAP_BY_1B/
      );

      // Direct-probe fallback recovers 2,025 B even if readdirSync omits storage-reservations/ entry while captures/ exists!
      const omitResDirFs = {
        ...omitRawFs,
        readdirSync: (p, opts) => {
          const list = opts !== undefined ? omitRawFs.readdirSync(p, opts) : omitRawFs.readdirSync(p);
          if (path.resolve(String(p)) === path.join(dir, 'storage-reservations')) {
            return [];
          }
          return list;
        },
      };
      const reopenedOmitRes = createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: omitResDirFs });
      assert.equal(reopenedOmitRes.getUncertainRawReservedBytes(), 2025);
      assert.throws(
        () => reopenedOmitRes.reserveBytes(cap - actualDiskBytes + 1, 'OVER_CAP_OMIT_RES_DIR'),
        /STORAGE_CAP_EXCEEDED:OVER_CAP_OMIT_RES_DIR/
      );

      // admitFittingPhaseStorage uses getEffectiveChargedBytes() after restart
      const phys = buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily: { C: 25, V: 25 } });
      const adm = admitFittingPhaseStorage({
        store: reopenedOmitRaw, design,
        remainingFitUnits: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
        remainingFitBatches: 1,
      });
      assert.equal(adm.currentBytes, reopenedOmitRaw.getEffectiveChargedBytes());
      assert.ok(adm.currentBytes > reopenedOmitRaw.getTotalBytesUsed());

      // EIO on storage-reservations directory fails closed
      const eioResFs = {
        ...fs,
        readdirSync: (p, opts) => {
          if (path.resolve(String(p)) === path.join(dir, 'storage-reservations')) {
            const err = new Error('RES_DIR_EIO'); err.code = 'EIO'; throw err;
          }
          return opts !== undefined ? fs.readdirSync(p, opts) : fs.readdirSync(p);
        },
      };
      assert.throws(
        () => createConfirmatoryStore({ studyDir: dir, allowCreate: false, fsOps: eioResFs }).getUncertainRawReservedBytes(),
        /RES_DIR_EIO/
      );

      // Tampered reservation hash fails closed
      const resPath = path.join(dir, 'storage-reservations/fit_C_1.raw-reservation.json');
      const resObj = JSON.parse(fs.readFileSync(resPath, 'utf8'));
      fs.writeFileSync(resPath, JSON.stringify({ ...resObj, maxTotalBytes: 0 }) + '\n', 'utf8');
      assert.throws(
        () => createConfirmatoryStore({ studyDir: dir, allowCreate: false }).getUncertainRawReservedBytes(),
        /RAW_RESERVATION_HASH_MISMATCH/
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // b) Write-ahead reservation exists immediately after createBoundedStdoutWriter and survives close()+post-fault update ENOSPC
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t46-enospc-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      let rawTarget = null;
      let allowResWrites = true;
      const faultFs = {
        ...pinFx.fsOps,
        renameSync: (from, to) => {
          if (String(to).endsWith('fit_C_1.raw-reservation.json') && !allowResWrites) {
            const err = new Error('RES_UPDATE_ENOSPC'); err.code = 'ENOSPC'; throw err;
          }
          return pinFx.fsOps.renameSync(from, to);
        },
        unlinkSync: (p) => {
          if (rawTarget && path.resolve(String(p)) === path.resolve(rawTarget)) {
            const err = new Error('PRE_UNLINK_EIO'); err.code = 'EIO'; throw err;
          }
          return pinFx.fsOps.unlinkSync(p);
        },
      };
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: faultFs, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      const resPath = path.join(dir, 'storage-reservations/fit_C_1.raw-reservation.json');
      assert.equal(fs.existsSync(resPath), true, 'write-ahead reservation must exist before writeRow/close');
      assert.equal(JSON.parse(fs.readFileSync(resPath, 'utf8')).state, 'RAW_ACTIVE');
      allowResWrites = false;
      rawTarget = w.absPath;
      w.writeRow(r0);
      w.close();
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      assert.throws(
        () => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }),
        /PRE_UNLINK_EIO/
      );
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.equal(reopened.getUncertainRawReservedBytes(), 2025);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // c) Clean disposal removes reservation file -> reopened store reports 0 uncertain bytes
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-p11-t46-clean-'));
    try {
      const pinFx = createSyntheticProtectedPinFixture({ studyDir: dir });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pinFx.fsOps, collectionPinProvider: pinFx.collectionPinProvider });
      const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 5 });
      w.writeRow(r0);
      w.close();
      assert.equal(fs.existsSync(path.join(dir, 'storage-reservations/fit_C_1.raw-reservation.json')), true);
      const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [r0] });
      const disp = w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(disp.disposed, true);
      assert.equal(fs.existsSync(path.join(dir, 'storage-reservations/fit_C_1.raw-reservation.json')), false);
      const reopened = createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      assert.equal(reopened.getUncertainRawReservedBytes(), 0);
      assert.equal(reopened.getEffectiveChargedBytes(), reopened.getTotalBytesUsed());
      assert.equal(packetSha.length, 64);
      assert.equal(receipt.authorized, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

// P12: a direct probe recovers both the reserved raw floor and its metadata.
test('47. Restart charges raw and reservation bytes exactly once at both cap boundaries', () => {
  const row = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };
  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-p12-'));
  try {
    const pin = createSyntheticProtectedPinFixture({ studyDir });
    let failedUnlink = false;
    let falseAbsence = false;
    const fsOps = {
      ...pin.fsOps,
      unlinkSync(file) {
        if (file.endsWith('.stdout.ndjson')) {
          failedUnlink = true;
          throw Object.assign(new Error('pre-unlink'), { code: 'EIO' });
        }
        return pin.fsOps.unlinkSync(file);
      },
      lstatSync(file, opts) {
        if (failedUnlink && !falseAbsence && file.endsWith('.stdout.ndjson')) {
          falseAbsence = true;
          throw Object.assign(new Error('misleading probe'), { code: 'ENOENT' });
        }
        return pin.fsOps.lstatSync(file, opts);
      },
    };
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps, collectionPinProvider: pin.collectionPinProvider });
    const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
    writer.writeRow(row);
    writer.close();
    const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [row] });
    assert.throws(() => writer.disposeAfterVerifiedCommit({
      collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true,
    }), /STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE/);
    const metadataDir = path.join(studyDir, 'storage-reservations');
    const metadata = path.join(metadataDir, 'fit_C_1.raw-reservation.json');
    const disk = [metadata, col.absPath, writer.absPath].reduce((total, file) => total + fs.statSync(file).size, 0);
    const charged = disk - fs.statSync(writer.absPath).size + 405;
    const cap = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes;
    for (const missing of [[], [metadata], [writer.absPath], [metadata, writer.absPath]]) {
      // Each admission gets a fresh process-local map and just one stale listing per omitted entry.
      const reopen = () => {
        const hidden = new Set(missing);
        const reopened = createConfirmatoryStore({
          studyDir, allowCreate: false,
          fsOps: { ...fs, readdirSync(folder, ...args) {
            return fs.readdirSync(folder, ...args).filter(ent => !hidden.delete(path.join(folder, ent.name ?? ent)));
          } },
        });
        return reopened;
      };
      assert.equal(reopen().getUncertainRawReservedBytes(), 405);
      assert.equal(reopen().getEffectiveChargedBytes(), charged);
      assert.equal(reopen().reserveBytes(cap - charged, 'EXACT').projectedBytes, cap);
      assert.throws(() => reopen().reserveBytes(cap - charged + 1, 'FLOOR_PLUS_ONE'), /STORAGE_CAP_EXCEEDED:FLOOR_PLUS_ONE/);
      assert.throws(() => reopen().reserveBytes(cap - disk + 1, 'DISK_PLUS_ONE'), /STORAGE_CAP_EXCEEDED:DISK_PLUS_ONE/);
    }
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});
