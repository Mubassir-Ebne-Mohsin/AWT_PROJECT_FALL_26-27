import assert from 'node:assert/strict';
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
  REGISTERED_PRIMARY_SEEDS,
  canonical,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from './contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from './planner.mjs';
import {
  assessConfirmatoryStorageFeasibility,
  computeDeterministicConfirmatoryRootCounts,
  createConfirmatoryStore,
  validateCompactMonitorBound,
  validateCompactRowBound,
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
  estimateStandaloneWorkflow,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
  validateOfflinePlanBeforeAttempt,
} from './runner.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const { design, designSha256 } = loadAndVerifyConfirmatoryDesign(ROOT);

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
    cleanupDurationMs: 120,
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
  const report = assessConfirmatoryStorageFeasibility(design);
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
      syntheticTestOnly: true,
    };
    const failClean = runConfirmatoryPhysicalBatch({
      batchId: 'fit-2', units: fit2Units, packetSha256: packetSha, receipt: liveReceipt, continuationReceipt: cont12,
      priorBatchEvidence: { batchId: 'fit-1', attemptSha256: ok1.attemptSha256, transcriptSha256: ok1.transcriptSha256 },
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

test('7. Offline slot skips retained records, stops on time/byte reserve, and enforces post-ack allowance', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-off-'));
  try {
    const store = createConfirmatoryStore({ studyDir: tmpDir, maxNewStudyBytes: 20 * 1024 * 1024, allowCreate: true });
    const off = buildConfirmatoryOfflinePlan(design);
    const clock = makeFakeClock();
    const packetSha = 'b'.repeat(64);
    const receipt = {
      format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: packetSha, authorized: true,
      authorizedBatches: ['offline-1'], automaticRetry: false, releasePromotionAuthorized: false,
      productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
    };
    const priorHeldout3 = { batchId: 'heldout-3', attemptSha256: 'c'.repeat(64), transcriptSha256: 'd'.repeat(64) };
    const contH3ToOff1 = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'heldout-3', toBatch: 'offline-1',
      priorAttemptSha256: priorHeldout3.attemptSha256, priorTranscriptSha256: priorHeldout3.transcriptSha256,
      syntheticTestOnly: true,
    };
    const retained = new Set([off.batches[0].records[0].roleKey]);
    const res = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: off, retainedRoleKeys: retained,
      packetSha256: packetSha, receipt, continuationReceipt: contH3ToOff1, priorBatchEvidence: priorHeldout3,
      store,
      enginePredict: () => { clock.advance(60000); return { status: 'SUCCESS' }; },
      clock, invocationId: 'inv-off-01', isDryRunForTestOnly: true,
    });
    assert.equal(res.status, 'VERIFIED_COMPLETED');
    assert.equal(res.skippedCount, 1);
    assert.equal(res.processedCount, 4); // 4*60s=240s > 225s effective window
    assert.equal(res.stopReason, 'INSUFFICIENT_TIME_RESERVE');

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
    const prior = { batchId: 'heldout-3', attemptSha256: '1'.repeat(64), transcriptSha256: '2'.repeat(64) };
    const cont = {
      format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true,
      packetSha256: packetSha, fromBatch: 'heldout-3', toBatch: 'offline-1',
      priorAttemptSha256: prior.attemptSha256, priorTranscriptSha256: prior.transcriptSha256, syntheticTestOnly: true,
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
    const priorH3 = { batchId: 'heldout-3', attemptSha256: '3'.repeat(64), transcriptSha256: '4'.repeat(64) };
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
      priorAttemptSha256: priorH3.attemptSha256, priorTranscriptSha256: priorH3.transcriptSha256, syntheticTestOnly: true,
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
      priorAttemptSha256: priorH3.attemptSha256, priorTranscriptSha256: priorH3.transcriptSha256, syntheticTestOnly: true,
    };
    const liveReceipt = { ...receipt, syntheticTestOnly: false };
    const rLiveSyn = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: valid, packetSha256: packetSha, receipt: liveReceipt,
      continuationReceipt: validH3Cont, priorBatchEvidence: priorH3, store, enginePredict: () => ({ status: 'SUCCESS' }),
      clock, invocationId: 'inv-offcont-live-03', isDryRunForTestOnly: false,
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

    // c) Oversized offline record (> 16,384 B) rejected strictly
    assert.throws(
      () => store.writeOfflineRecord('oversized-role', { payload: 'x'.repeat(OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes) }),
      /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
    );

    // d) Over-cap extra reservation still rejected
    const headroom = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes - store.getTotalBytesUsed();
    assert.throws(() => store.reserveBytes(headroom + 1, 'OVER_CAP'), /STORAGE_CAP_EXCEEDED/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
