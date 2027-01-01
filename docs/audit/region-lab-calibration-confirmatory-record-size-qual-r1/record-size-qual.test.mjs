import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  RULES,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/planner.mjs';
import {
  assessConfirmatoryStorageFeasibility,
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  serializeCompactCanonical,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs';
import { compareMetrics } from '../../../calibration/region-lab/pilots/service-variability-r2/analysis.mjs';
import {
  LEGACY_MAX_ERROR_CODE_ASCII,
  MAX_INVOCATION_ID_LEN,
  REPO_ROOT,
  buildShapeAnalysis,
  computeIndependentRecordBytes,
  makeConfirmatoryRecordFromEntry,
  makeRealisticExtremeMetrics,
  makeTypicalMetrics,
  makeWorstFiniteMetrics,
} from './byte-model.mjs';

const CAP_16K = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes; // 16384
const CAP_64M = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes; // 67108864
const PACKET_SHA = 'a'.repeat(64);
const META_MAX = OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation; // 65536
const ADM_MAX = 512;

function makeClock(start = 1000) {
  let now = start;
  return {
    nowMs: () => now,
    advance: ms => { now += ms; },
    isoNow: () => new Date(1798329600000 + now).toISOString(),
  };
}

function makeSyntheticReceipt(batches) {
  return {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetSha256: PACKET_SHA,
    authorized: true,
    authorizedBatches: batches,
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
  };
}

function makeContReceipt(fromBatch, toBatch, prior) {
  return {
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    templateOnly: false,
    authorized: true,
    ownerApproved: true,
    packetSha256: PACKET_SHA,
    fromBatch,
    toBatch,
    priorAttemptSha256: prior.attemptSha256,
    priorTranscriptSha256: prior.transcriptSha256,
    priorFinalizationSha256: prior.finalizationSha256,
    priorObserverAckSha256: prior.observerAckSha256,
    priorContinuationGrantSha256: prior.continuationGrantSha256,
    priorObservedPostAckMs: prior.observedPostAckElapsedMs,
    syntheticTestOnly: true,
  };
}

function priorEv(batchId, res) {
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

function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id,
    scheduledMs: baseMs,
    targetMs: appMs,
    stubTargetMs: stubMs,
    dispatchMs: baseMs,
    serviceStartMs: baseMs,
    serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs,
    stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs,
    terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}

function makeSyntheticFitSeg(family, seg, meanMs = 25) {
  const unitId = `fit/${family}/${seg}`;
  const appMs = meanMs - 5;
  const stubMs = 5;
  const rows = Array.from({ length: 1000 }, (_, i) => makeRow(i, 20000 + i * 200, appMs, stubMs));
  const hexTag = family === 'C' ? 'c' : 'e';
  return {
    unitId,
    cellId: unitId,
    phase: 'fit',
    family,
    segment: seg,
    warmupMs: 20000,
    measurementMs: 240000,
    engineeringValid: true,
    failures: [],
    captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64),
    rows,
  };
}

function makeGoodPhysicalOutcome(unit, store, segById = null) {
  const seg = segById?.get(unit.unitId);
  const rows = seg ? seg.rows : [makeRow(0)];
  const w = store.createBoundedStdoutWriter(unit.unitId, { expectedRootCount: rows.length });
  for (const r of rows) w.writeRow(r);
  w.close();
  const collection = seg
    ? { ...seg, packetSha256: PACKET_SHA }
    : {
        unitId: unit.unitId,
        cellId: unit.unitId,
        phase: unit.phase,
        family: unit.family,
        packetSha256: PACKET_SHA,
        rows,
      };
  return {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    minDuringAvailableMiB: 3000,
    maxMonitorGapMs: 500,
    exitCode: 0,
    signal: null,
    workDurationMs: 1000,
    cleanupDurationMs: 100,
    activeAfter: 0,
    pidsAfter: 0,
    tempRemoved: true,
    collection,
    stdoutWriter: w,
  };
}

function runAll5PhysicalBatches(studyDir, design, store, clock, receipt) {
  const phys = buildConfirmatoryPhysicalPlan(design);
  const segsC = [1, 2, 3, 4].map(s => makeSyntheticFitSeg('C', s, 25));
  const segsV = [1, 2, 3, 4].map(s => makeSyntheticFitSeg('V', s, 25));
  const segById = new Map([...segsC, ...segsV].map(s => [s.unitId, s]));
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const obs = createSyntheticTestObserver(clock);

  const f1 = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design,
    packetSha256: PACKET_SHA, receipt, store, hostProbe,
    workerLauncher: u => makeGoodPhysicalOutcome(u, store, segById),
    clock, invocationId: 'inv-phys-fit1-0001', completionObserver: obs, isDryRunForTestOnly: true,
  });
  assert.equal(f1.status, 'VERIFIED_COMPLETED');

  const f2 = runConfirmatoryPhysicalBatch({
    batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design,
    packetSha256: PACKET_SHA, receipt, continuationReceipt: makeContReceipt('fit-1', 'fit-2', f1),
    priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe,
    workerLauncher: u => makeGoodPhysicalOutcome(u, store, segById),
    clock, invocationId: 'inv-phys-fit2-0002', completionObserver: obs, isDryRunForTestOnly: true,
  });
  assert.equal(f2.status, 'VERIFIED_COMPLETED');

  const admit = verifyAndAdmitRemainingStudyStorage({
    store, design, packetSha256: PACKET_SHA, isDryRunForTestOnly: true,
  });
  const hoAll = admit.heldoutPlans.physicalPlan.heldoutUnits;

  const h1 = runConfirmatoryPhysicalBatch({
    batchId: 'heldout-1', units: hoAll.filter(u => u.batchId === 'heldout-1'), design,
    packetSha256: PACKET_SHA, receipt, continuationReceipt: makeContReceipt('fit-2', 'heldout-1', f2),
    priorBatchEvidence: priorEv('fit-2', f2), store, hostProbe,
    workerLauncher: u => makeGoodPhysicalOutcome(u, store),
    clock, invocationId: 'inv-phys-ho1-00003', completionObserver: obs, isDryRunForTestOnly: true,
  });
  assert.equal(h1.status, 'VERIFIED_COMPLETED');

  const h2 = runConfirmatoryPhysicalBatch({
    batchId: 'heldout-2', units: hoAll.filter(u => u.batchId === 'heldout-2'), design,
    packetSha256: PACKET_SHA, receipt, continuationReceipt: makeContReceipt('heldout-1', 'heldout-2', h1),
    priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe,
    workerLauncher: u => makeGoodPhysicalOutcome(u, store),
    clock, invocationId: 'inv-phys-ho2-00004', completionObserver: obs, isDryRunForTestOnly: true,
  });
  assert.equal(h2.status, 'VERIFIED_COMPLETED');

  const h3 = runConfirmatoryPhysicalBatch({
    batchId: 'heldout-3', units: hoAll.filter(u => u.batchId === 'heldout-3'), design,
    packetSha256: PACKET_SHA, receipt, continuationReceipt: makeContReceipt('heldout-2', 'heldout-3', h2),
    priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe,
    workerLauncher: u => makeGoodPhysicalOutcome(u, store),
    clock, invocationId: 'inv-phys-ho3-00005', completionObserver: obs, isDryRunForTestOnly: true,
  });
  assert.equal(h3.status, 'VERIFIED_COMPLETED');

  return { f1, f2, h1, h2, h3, admit };
}

/**
 * Builds a synthetic writer-boundary fixture whose serialized UTF-8 byte size
 * (INCLUDING recordHash and trailing '\n') equals targetBytes exactly.
 * Uses ASCII or specified multibyte/escape padding unit.
 * Explicitly NOT a schema-valid producer record (tests writer boundary enforcement).
 */
function buildExactByteRecord(entry, targetBytes, {
  status = 'ERROR',
  padChar = 'x',
  fixedExtra = '',
  slotId = 'offline-2',
} = {}) {
  const makeRec = pad => makeConfirmatoryRecordFromEntry(entry, {
    slotId,
    invocationId: 'inv-boundary-test-01',
    packetSha256: PACKET_SHA,
    fitHash: 'a'.repeat(64),
    status,
    inputHash: 'b'.repeat(64),
    metrics: status === 'SUCCESS' ? { ...makeTypicalMetrics(), pad } : null,
    errorCode: status === 'ERROR' ? pad : null,
  });
  const baseBytes = serializeCompactCanonical(makeRec(fixedExtra)).length;
  const charBytes = serializeCompactCanonical(makeRec(fixedExtra + padChar)).length - baseBytes;
  assert.ok(charBytes > 0, 'PAD_CHAR_BYTES_MUST_BE_POSITIVE');
  const needed = targetBytes - baseBytes;
  assert.ok(needed >= 0, `TARGET_BELOW_BASE:${targetBytes}:${baseBytes}`);
  const count = Math.floor(needed / charBytes);
  const rem = needed - count * charBytes;
  const pad = fixedExtra + padChar.repeat(count) + 'a'.repeat(rem);
  const rec = makeRec(pad);
  const actual = serializeCompactCanonical(rec).length;
  assert.equal(actual, targetBytes, `EXACT_BYTE_FIXTURE_FAILED:actual=${actual}:target=${targetBytes}`);
  return rec;
}

function buildExpectedRolesMap(offlinePlan) {
  return new Map(offlinePlan.batches.flatMap(b => b.records.map(r => [r.roleKey, r])));
}

test('1. Independent byte-count model matches serializer, .tmp files & disk across all 16 role shapes (252 planned records)', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const analysis = buildShapeAnalysis(offlinePlan);

  assert.equal(analysis.totalUniquePlannedRecords, 252);
  assert.equal(analysis.roleTierTotals.primaryFit4x, 36);
  assert.equal(analysis.roleTierTotals.panel15DiagOnlyFit4x, 144);
  assert.equal(analysis.roleTierTotals.panel15TotalIncludingPrimary, 180);
  assert.equal(analysis.roleTierTotals.ablation1x, 36);
  assert.equal(analysis.roleTierTotals.ablation2x, 36);
  assert.equal(analysis.roleTierTotals.ablationExtraTotal, 72);
  assert.equal(analysis.distinctShapeStrata, 16);

  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t1-'));
  try {
    const tmpSizes = [];
    const store = createConfirmatoryStore({
      studyDir,
      allowCreate: true,
      beforeRenameHook: (_abs, tmp) => {
        tmpSizes.push(fs.lstatSync(tmp).size);
      },
    });
    const allEntries = offlinePlan.batches.flatMap(b => b.records);
    for (const s of analysis.shapes) {
      const entry = allEntries.find(e => e.roleKey === s.longestRoleKey);
      assert.ok(entry);
      for (const variant of [
        { slotId: 'offline-1', invocationId: 'inv-offline-1', status: 'SUCCESS', fitHash: 'a'.repeat(64), metrics: makeTypicalMetrics() },
        { slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), status: 'SUCCESS', fitHash: 'a'.repeat(64), metrics: makeRealisticExtremeMetrics() },
        { slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), status: 'SUCCESS', fitHash: null, metrics: makeWorstFiniteMetrics() },
        { slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), status: 'ERROR', fitHash: 'a'.repeat(64), errorCode: 'E'.repeat(LEGACY_MAX_ERROR_CODE_ASCII) },
      ]) {
        const rec = makeConfirmatoryRecordFromEntry(entry, variant);
        const { recordHash: _rh, ...body } = rec;
        const indWithSlot = computeIndependentRecordBytes(body, { includeRecordHashSlot: true });
        const indFull = computeIndependentRecordBytes(rec);
        const serBytes = serializeCompactCanonical(rec).length;
        assert.equal(indWithSlot, serBytes);
        assert.equal(indFull, serBytes);
        assert.ok(serBytes <= CAP_16K);
        // Write through production writer and verify .tmp and committed file match exactly.
        const beforeCount = tmpSizes.length;
        const written = store.writeOfflineRecord(entry.roleKey, body);
        assert.equal(tmpSizes.length, beforeCount + 1);
        assert.equal(tmpSizes[tmpSizes.length - 1], serBytes);
        assert.equal(fs.lstatSync(written.absPath).size, serBytes);
        assert.equal(written.byteLength, serBytes);
      }
    }
    assert.equal(analysis.maxConditionalSuccessBytes8Key, 1074);
    assert.equal(analysis.maxRealisticExtremeSuccessBytes8Key, 1018);
    assert.equal(analysis.maxConditionalErrorBytes120Ascii, 841);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('2. Exact writer-boundary fixtures at 16383, 16384, 16385 bytes (recordHash, UTF-8 multibyte, escapes, numeric extremes)', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const entry = offlinePlan.batches[0].records[0];

  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t2-'));
  try {
    const store = createConfirmatoryStore({ studyDir, allowCreate: true });

    // (a) ASCII SUCCESS and ERROR at 16383, 16384 (PASS) and 16385 (REJECT)
    for (const status of ['SUCCESS', 'ERROR']) {
      for (const size of [16383, 16384]) {
        const rec = buildExactByteRecord(entry, size, { status });
        const { recordHash: _rh, ...body } = rec;
        const w = store.writeOfflineRecord(entry.roleKey, body);
        assert.equal(w.byteLength, size);
        assert.equal(fs.lstatSync(w.absPath).size, size);
      }
      const over = buildExactByteRecord(entry, 16385, { status });
      const { recordHash: _rh2, ...overBody } = over;
      assert.throws(
        () => store.writeOfflineRecord(entry.roleKey, overBody),
        /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
      );
    }

    // (b) recordHash overhead boundary: body WITHOUT recordHash is 16305 B (<= 16384),
    // but adding ,"recordHash":"<64 hex>" (+80 B) yields 16385 B -> MUST reject!
    const overByHash = buildExactByteRecord(entry, 16385, { status: 'ERROR' });
    const { recordHash: _ignored, ...bodyNoHash } = overByHash;
    const bodyNoHashBytes = serializeCompactCanonical(bodyNoHash).length;
    assert.equal(bodyNoHashBytes, 16305);
    assert.ok(bodyNoHashBytes <= CAP_16K);
    assert.throws(
      () => store.writeOfflineRecord(entry.roleKey, bodyNoHash),
      new RegExp(`OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:.*:16385:${CAP_16K}`)
    );

    // (c) Multibyte UTF-8 boundary: 4-byte emoji '😀' (2 UTF-16 code units, 4 UTF-8 bytes)
    // and 3-byte '€' (1 UTF-16 code unit, 3 UTF-8 bytes): JS string .length < 16384 yet UTF-8 = 16385 -> MUST reject!
    for (const mbChar of ['€', '😀']) {
      const mbOver = buildExactByteRecord(entry, 16385, { status: 'ERROR', padChar: mbChar });
      const mbStrLen = JSON.stringify(mbOver).length + 1;
      assert.ok(mbStrLen < CAP_16K, `Expected JS char length < 16384 for ${mbChar}, got ${mbStrLen}`);
      assert.equal(Buffer.byteLength(JSON.stringify(mbOver) + '\n', 'utf8'), 16385);
      const { recordHash: _rh, ...mbBody } = mbOver;
      assert.throws(
        () => store.writeOfflineRecord(entry.roleKey, mbBody),
        /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
      );
      const mbExact = buildExactByteRecord(entry, 16384, { status: 'ERROR', padChar: mbChar });
      const { recordHash: _rhE, ...mbExactBody } = mbExact;
      assert.equal(store.writeOfflineRecord(entry.roleKey, mbExactBody).byteLength, 16384);
    }

    // (d) JSON-escaped string boundary: '\u0000' (6x expansion), '"', '\\'
    for (const escChar of ['\u0000', '"', '\\']) {
      const escOver = buildExactByteRecord(entry, 16385, { status: 'ERROR', padChar: escChar });
      const { recordHash: _rh, ...escBody } = escOver;
      assert.throws(
        () => store.writeOfflineRecord(entry.roleKey, escBody),
        /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
      );
      const escExact = buildExactByteRecord(entry, 16384, { status: 'ERROR', padChar: escChar });
      const { recordHash: _rhE, ...escExactBody } = escExact;
      assert.equal(store.writeOfflineRecord(entry.roleKey, escExactBody).byteLength, 16384);
    }

    // (e) Numeric extremes and NaN/Infinity serialization behavior
    const extremeMetrics = {
      errorRate: 1e-308,
      failures: Number.MIN_VALUE,
      offered: Number.MAX_SAFE_INTEGER,
      p50Ms: Number.MAX_VALUE,
      p95Ms: -Number.MAX_VALUE,
      successes: NaN,
      throughputRps: Infinity,
      unresolved: -Infinity,
    };
    const extRec = makeConfirmatoryRecordFromEntry(entry, { status: 'SUCCESS', metrics: extremeMetrics });
    const { recordHash: _rhX, ...extBody } = extRec;
    assert.equal(computeIndependentRecordBytes(extBody, { includeRecordHashSlot: true }), serializeCompactCanonical(extRec).length);
    const wExt = store.writeOfflineRecord(entry.roleKey, extBody);
    const parsedExt = JSON.parse(fs.readFileSync(wExt.absPath, 'utf8'));
    assert.equal(parsedExt.metrics.successes, null);
    assert.equal(parsedExt.metrics.throughputRps, null);
    assert.equal(parsedExt.metrics.unresolved, null);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('3. Producer contract-gap counterexamples: unbounded metrics, unbounded errorCode leaving orphaned admitted marker, extra top-level keys', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const expectedRolesMap = buildExpectedRolesMap(offlinePlan);

  // (a) compareMetrics (evaluator consumer) ignores arbitrary extra diagnostic properties on metrics.
  const measured = { offered: 1000, successes: 1000, failures: 0, unresolved: 0, throughputRps: 5, errorRate: 0, p50Ms: 25, p95Ms: 40 };
  const bloatedMetrics = { ...measured, diagnostics: { nestedBlob: 'D'.repeat(20000) } };
  const cmp = compareMetrics(measured, bloatedMetrics);
  assert.equal(cmp.status, 'PASS');

  // (b) Inside runConfirmatoryOfflineSlot, throwing an oversized error message causes writeOfflineRecord to throw
  // OUTSIDE the enginePredict catch (runner.mjs:1554-1558 vs :1612), leaving an orphaned admitted marker!
  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t3-'));
  try {
    const pin = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
    const clock = makeClock();
    const receipt = makeSyntheticReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
    const physRes = runAll5PhysicalBatches(studyDir, design, store, clock, receipt);

    const off1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1',
      offlinePlan,
      packetSha256: PACKET_SHA,
      receipt,
      continuationReceipt: makeContReceipt('heldout-3', 'offline-1', physRes.h3),
      priorBatchEvidence: priorEv('heldout-3', physRes.h3),
      store,
      enginePredict: () => { throw new Error('E'.repeat(17000)); },
      clock,
      invocationId: 'inv-off1-err-overflow',
      completionObserver: createSyntheticTestObserver(clock),
      isDryRunForTestOnly: true,
    });
    assert.equal(off1.attemptConsumed, true);
    assert.equal(off1.stopReason, 'ERROR');
    assert.match(off1.error, /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/);
    assert.equal(off1.persistedTotalCount, 0);
    assert.equal(off1.unresolvedInterruptedCount, 1);
    assert.equal(off1.studyCompletionState, 'INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED');
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }

  // (c) Extra top-level key <= 16384 B with valid recordHash is accepted by scanAndVerifyPersistedOfflineStore
  // (minor contract nuance), while malformed JSON, bad format, bad recordHash, and missing metrics/errorCode are rejected.
  const scanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t3c-'));
  try {
    const store = createConfirmatoryStore({ studyDir: scanDir, allowCreate: true });
    const entry = offlinePlan.batches[0].records[0];
    const rec = makeConfirmatoryRecordFromEntry(entry, { slotId: 'offline-1', packetSha256: PACKET_SHA, status: 'SUCCESS' });
    const { recordHash: _rh, ...body } = rec;
    store.writeOfflineRecord(entry.roleKey, { ...body, unexpectedExtraKey: 'allowed-under-16k' });
    const scanOk = store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA });
    assert.equal(scanOk.persistedTotalCount, 1);

    // Malformed JSON rejected
    const recPath = path.join(scanDir, 'records', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`);
    fs.writeFileSync(recPath, '{broken', 'utf8');
    assert.throws(
      () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_MALFORMED_JSON/
    );

    // Wrong format rejected
    const badFmt = { ...body, format: 'WRONG' };
    fs.writeFileSync(recPath, serializeCompactCanonical({ ...badFmt, recordHash: hash(badFmt) }));
    assert.throws(
      () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_FORMAT_INVALID/
    );

    // Bad recordHash rejected
    fs.writeFileSync(recPath, serializeCompactCanonical({ ...body, recordHash: '0'.repeat(64) }));
    assert.throws(
      () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_HASH_MISMATCH/
    );

    // Missing metrics on SUCCESS rejected
    const noMetrics = { ...body, metrics: null };
    fs.writeFileSync(recPath, serializeCompactCanonical({ ...noMetrics, recordHash: hash(noMetrics) }));
    assert.throws(
      () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_SUCCESS_METRICS_MISSING/
    );

    // Missing errorCode on ERROR rejected
    const noErr = { ...body, status: 'ERROR', inputHash: null, metrics: null, errorCode: '' };
    fs.writeFileSync(recPath, serializeCompactCanonical({ ...noErr, recordHash: hash(noErr) }));
    assert.throws(
      () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_ERROR_CODE_MISSING/
    );
  } finally {
    fs.rmSync(scanDir, { recursive: true, force: true });
  }
});

test('4. Oversized write leaves no partial/tmp/overwrite/lost charge; oversized persisted record rejected on reopen and preflight', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const expectedRolesMap = buildExpectedRolesMap(offlinePlan);
  const entry = offlinePlan.batches[0].records[0];
  const entry2 = offlinePlan.batches[0].records[1];

  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t4-'));
  try {
    const store = createConfirmatoryStore({ studyDir, allowCreate: true });
    // Commit a valid record first
    const validRec = makeConfirmatoryRecordFromEntry(entry, { slotId: 'offline-1', packetSha256: PACKET_SHA, status: 'SUCCESS' });
    const { recordHash: _rh, ...validBody } = validRec;
    const written = store.writeOfflineRecord(entry.roleKey, validBody);
    const origBytes = fs.readFileSync(written.absPath);
    const origSha = crypto.createHash('sha256').update(origBytes).digest('hex');
    const chargedBefore = store.getEffectiveChargedBytes();

    // Attempt oversized overwrite of existing record (16385 B)
    const overExisting = buildExactByteRecord(entry, 16385, { status: 'ERROR' });
    const { recordHash: _rhO, ...overExistingBody } = overExisting;
    assert.throws(
      () => store.writeOfflineRecord(entry.roleKey, overExistingBody),
      /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
    );
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(written.absPath)).digest('hex'), origSha);
    assert.equal(store.getEffectiveChargedBytes(), chargedBefore);

    // Attempt oversized write for a brand-new role (16385 B) -> no file created, no .tmp left
    const overNew = buildExactByteRecord(entry2, 16385, { status: 'ERROR' });
    const { recordHash: _rhN, ...overNewBody } = overNew;
    assert.throws(
      () => store.writeOfflineRecord(entry2.roleKey, overNewBody),
      /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
    );
    const recDirFiles = fs.readdirSync(path.join(studyDir, 'records'));
    assert.equal(recDirFiles.length, 1);
    assert.equal(recDirFiles.some(f => f.includes('.tmp')), false);
    assert.equal(store.getEffectiveChargedBytes(), chargedBefore);

    // Attempt > 2 MiB write -> hits RULES.maxResultBytes ceiling first
    const over2M = buildExactByteRecord(entry2, RULES.maxResultBytes + 1, { status: 'ERROR' });
    const { recordHash: _rh2M, ...over2MBody } = over2M;
    assert.throws(
      () => store.writeOfflineRecord(entry2.roleKey, over2MBody),
      /OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP/
    );

    // Externally plant a valid-JSON, valid-recordHash 16385-byte file -> reopen must reject RECORD_EXCEEDS_SCHEMA_CAP
    fs.writeFileSync(written.absPath, serializeCompactCanonical(overExisting));
    const reopened = createConfirmatoryStore({ studyDir, allowCreate: false });
    assert.throws(
      () => reopened.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_EXCEEDS_SCHEMA_CAP/
    );

    // Externally plant a 2 MiB + 1 file (unlink the 16385 B file first so scan reaches over2MPath) -> reopen must reject RECORD_EXCEEDS_ENGINE_RESULT_CAP
    fs.unlinkSync(written.absPath);
    const over2MPath = path.join(studyDir, 'records', `${hash({ roleKey: entry2.roleKey }).slice(0, 24)}.json`);
    fs.writeFileSync(over2MPath, serializeCompactCanonical(over2M));
    assert.throws(
      () => reopened.scanAndVerifyPersistedOfflineStore({ expectedRolesMap, expectedPacketSha256: PACKET_SHA }),
      /RECORD_EXCEEDS_ENGINE_RESULT_CAP/
    );
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }

  // Preflight rejection on reopened store with oversized persisted record: zero attempt consumed, zero engine calls
  const preDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t4p-'));
  try {
    const pin = createSyntheticProtectedPinFixture({ studyDir: preDir });
    const store = createConfirmatoryStore({ studyDir: preDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
    const clock = makeClock();
    const receipt = makeSyntheticReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1']);
    const physRes = runAll5PhysicalBatches(preDir, design, store, clock, receipt);

    const planted = buildExactByteRecord(entry, 16385, { status: 'ERROR', slotId: 'offline-1' });
    const plantedPath = path.join(preDir, 'records', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`);
    fs.mkdirSync(path.dirname(plantedPath), { recursive: true });
    fs.writeFileSync(plantedPath, serializeCompactCanonical(planted));

    const reopenedPre = createConfirmatoryStore({ studyDir: preDir, allowCreate: false });
    let engineCalls = 0;
    const res = runConfirmatoryOfflineSlot({
      slotId: 'offline-1',
      offlinePlan,
      packetSha256: PACKET_SHA,
      receipt,
      continuationReceipt: makeContReceipt('heldout-3', 'offline-1', physRes.h3),
      priorBatchEvidence: priorEv('heldout-3', physRes.h3),
      store: reopenedPre,
      enginePredict: () => { engineCalls++; return { status: 'SUCCESS', metrics: makeTypicalMetrics() }; },
      clock,
      invocationId: 'inv-off1-oversize-pre',
      completionObserver: createSyntheticTestObserver(clock),
      isDryRunForTestOnly: true,
    });
    assert.equal(res.status, 'REJECTED_PREFLIGHT');
    assert.equal(res.attemptConsumed, false);
    assert.match(res.error, /RECORD_EXCEEDS_SCHEMA_CAP/);
    assert.equal(engineCalls, 0);
    assert.equal(fs.existsSync(path.join(preDir, 'attempts', 'attempt.offline-1.json')), false);
  } finally {
    fs.rmSync(preDir, { recursive: true, force: true });
  }
});

test('5. Exact 64 MiB admission & +1 B rejection across writer, unit reserve, offline-1/2 with recovered raw reservation, and 6 P12 scenarios', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const entry = offlinePlan.batches[0].records[0];

  // (a) Direct writeOfflineRecord temp-write overhead (buf.length * 2) exact cap vs +1 B
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t5a-'));
  try {
    const rec = makeConfirmatoryRecordFromEntry(entry, { slotId: 'offline-1', packetSha256: PACKET_SHA, status: 'SUCCESS' });
    const { recordHash: _rh, ...body } = rec;
    const recBytes = serializeCompactCanonical(rec).length;
    const storeExact = createConfirmatoryStore({ studyDir: dirA, allowCreate: true, maxNewStudyBytes: recBytes * 2 });
    const w = storeExact.writeOfflineRecord(entry.roleKey, body);
    assert.equal(w.byteLength, recBytes);

    const dirA2 = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t5a2-'));
    try {
      const storeMinus1 = createConfirmatoryStore({ studyDir: dirA2, allowCreate: true, maxNewStudyBytes: recBytes * 2 - 1 });
      assert.throws(
        () => storeMinus1.writeOfflineRecord(entry.roleKey, body),
        /STORAGE_CAP_EXCEEDED:OFFLINE_WRITE/
      );
      assert.equal(fs.existsSync(path.join(dirA2, 'records')), false);
    } finally {
      fs.rmSync(dirA2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
  }

  // (b) Direct reserveForOfflineUnit (16384 * 2 + 65536 = 98304) exact cap vs +1 B
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t5b-'));
  try {
    const required = CAP_16K * 2 + META_MAX;
    assert.equal(required, 98304);
    const storeExact = createConfirmatoryStore({ studyDir: dirB, allowCreate: true, maxNewStudyBytes: required });
    assert.equal(storeExact.reserveForOfflineUnit(entry.roleKey).projectedBytes, required);
    const storeMinus1 = createConfirmatoryStore({ studyDir: dirB, allowCreate: false, maxNewStudyBytes: required - 1 });
    assert.throws(
      () => storeMinus1.reserveForOfflineUnit(entry.roleKey),
      /STORAGE_CAP_EXCEEDED:OFFLINE/
    );
  } finally {
    fs.rmSync(dirB, { recursive: true, force: true });
  }

  // (c) runConfirmatoryOfflineSlot preflight exact 64 MiB & +1 B WITH recovered durable raw reservation
  // whose metadata file is omitted from readdirSync!
  const dirD = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t5d-'));
  try {
    const pin = createSyntheticProtectedPinFixture({ studyDir: dirD });
    const store = createConfirmatoryStore({ studyDir: dirD, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
    const clock = makeClock();
    const receipt = makeSyntheticReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
    const physRes = runAll5PhysicalBatches(dirD, design, store, clock, receipt);

    // Create an extra uncertain raw reservation (unit not colliding with 26 captures)
    let fU = false, fA = false;
    const stUnc = createConfirmatoryStore({
      studyDir: dirD, allowCreate: false, collectionPinProvider: pin.collectionPinProvider,
      fsOps: {
        ...pin.fsOps,
        unlinkSync(f) { if (f.endsWith('.stdout.ndjson')) { fU = true; throw Object.assign(new Error('pre-unlink'), { code: 'EIO' }); } return pin.fsOps.unlinkSync(f); },
        lstatSync(f, o) { if (fU && !fA && f.endsWith('.stdout.ndjson')) { fA = true; throw Object.assign(new Error('probe'), { code: 'ENOENT' }); } return pin.fsOps.lstatSync(f, o); },
      },
    });
    const uncW = stUnc.createBoundedStdoutWriter('extra/uncertain/1', { expectedRootCount: 1 });
    uncW.writeRow(makeRow(0));
    uncW.close();
    const uncCol = stUnc.writePhysicalCollection('extra/uncertain/1', { unitId: 'extra/uncertain/1', rows: [makeRow(0)] });
    assert.throws(() => uncW.disposeAfterVerifiedCommit({
      collectionPath: uncCol.absPath, expectedCollectionSha256: uncCol.sha256, allowSyntheticPinForTestOnly: true,
    }), /STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE/);
    const uncMetaPath = path.resolve(dirD, 'storage-reservations', 'extra_uncertain_1.raw-reservation.json');
    assert.equal(fs.existsSync(uncMetaPath), true);

    // Exact offline-1 peak formula from runner.mjs:1487-1507 (for 252 remaining records and 2 remaining slots):
    // running = current + 252 * 16384; final slot-2 meta peak = current + 252*16384 + META_MAX + META_MAX*2 + FAIL
    const invIdOver = 'inv-off1-cap-over1';
    const invIdExact = 'inv-off1-cap-exac1';
    const lockBytes = Buffer.byteLength(JSON.stringify({
      format: 'RL_SV_CONFIRMATORY_STUDY_LOCK_R1',
      invocationId: invIdExact,
      packetSha256: PACKET_SHA,
      pid: process.pid,
      unitId: 'offline-1',
    }) + '\n');
    const baseEffective = createConfirmatoryStore({ studyDir: dirD, allowCreate: false }).getEffectiveChargedBytes();
    const peakOverhead = 252 * CAP_16K + META_MAX + META_MAX * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
    const exactPadBytes = CAP_64M - (baseEffective + lockBytes + peakOverhead);
    assert.ok(exactPadBytes > 0);
    const padFile = path.join(dirD, 'pad', 'filler.bin');
    fs.mkdirSync(path.dirname(padFile), { recursive: true });

    const makeOmitMetaFs = () => ({
      ...fs,
      readdirSync(folder, ...args) {
        return fs.readdirSync(folder, ...args).filter(ent => {
          const p = path.resolve(folder, typeof ent === 'string' ? ent : ent.name);
          return p !== uncMetaPath;
        });
      },
    });

    // +1 B over 64 MiB MUST reject preflight without consuming attempt
    fs.writeFileSync(padFile, Buffer.alloc(exactPadBytes + 1, 0x41));
    let callsOver = 0;
    const overStore = createConfirmatoryStore({ studyDir: dirD, allowCreate: false, fsOps: makeOmitMetaFs() });
    const overRes = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
      continuationReceipt: makeContReceipt('heldout-3', 'offline-1', physRes.h3),
      priorBatchEvidence: priorEv('heldout-3', physRes.h3),
      store: overStore,
      enginePredict: () => { callsOver++; return { status: 'SUCCESS', metrics: makeTypicalMetrics() }; },
      clock, invocationId: invIdOver,
      completionObserver: createSyntheticTestObserver(clock), isDryRunForTestOnly: true,
    });
    assert.equal(overRes.status, 'REJECTED_PREFLIGHT');
    assert.equal(overRes.attemptConsumed, false);
    assert.match(overRes.error, /STORAGE_REMAINING_STUDY_CAP_EXCEEDED:offline-1:peak=67108865:cap=67108864:shortfall=1/);
    assert.equal(callsOver, 0);
    assert.equal(fs.existsSync(path.join(dirD, 'attempts', 'attempt.offline-1.json')), false);

    // Exact 64 MiB (0 B shortfall) MUST admit preflight (stop immediately on time reserve after 0 records).
    // Recompute pad to account for the rejected preflight transcript persisted by overRes above!
    const afterRejectEffective = createConfirmatoryStore({ studyDir: dirD, allowCreate: false }).getEffectiveChargedBytes();
    const curPadSize = fs.statSync(padFile).size;
    const exactPadAfterReject = CAP_64M - (afterRejectEffective - curPadSize + lockBytes + peakOverhead);
    assert.ok(exactPadAfterReject > 0);
    fs.writeFileSync(padFile, Buffer.alloc(exactPadAfterReject, 0x41));
    const exactStore = createConfirmatoryStore({ studyDir: dirD, allowCreate: false, fsOps: makeOmitMetaFs() });
    const exactRes = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
      continuationReceipt: makeContReceipt('heldout-3', 'offline-1', physRes.h3),
      priorBatchEvidence: priorEv('heldout-3', physRes.h3),
      store: exactStore,
      enginePredict: () => { clock.advance(250000); return { status: 'SUCCESS', metrics: makeTypicalMetrics() }; },
      clock, invocationId: invIdExact,
      completionObserver: createSyntheticTestObserver(clock), isDryRunForTestOnly: true,
    });
    assert.equal(exactRes.attemptConsumed, true);
    assert.equal(exactRes.status, 'VERIFIED_COMPLETED');
    assert.equal(exactRes.stopReason, 'INSUFFICIENT_TIME_RESERVE');

    // (d) Verify 6 P12 storage scenarios match 0-byte delta & 15/15 remains rejected
    const feas = assessConfirmatoryStorageFeasibility(design);
    const p12Pkt = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json'), 'utf8'));
    for (const k of ['25/25', '22/22', '20/20', '20/25', '25/20', '15/15']) {
      assert.equal(feas.exactExecutionOrderScenarios[k].peakBytes, p12Pkt.storageFeasibility.exactExecutionOrderScenarios[k].peakBytes);
      assert.equal(feas.exactExecutionOrderScenarios[k].admitted, p12Pkt.storageFeasibility.exactExecutionOrderScenarios[k].admitted);
      assert.equal(feas.failurePathPeaksByScenario[k].worstFailurePeakBytes, p12Pkt.storageFeasibility.failurePathPeaksByScenario[k].worstFailurePeakBytes);
    }
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].admitted, false);
    assert.equal(feas.exactExecutionOrderScenarios['15/15'].peakBytes, 72551561);
  } finally {
    fs.rmSync(dirD, { recursive: true, force: true });
  }
});

test('6. Full two-slot synthetic offline lifecycle (offline-1 partial SUCCESS+ERROR -> restart -> offline-2 resume -> 252/252 reconciled)', () => {
  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-t6-'));
  try {
    const pin = createSyntheticProtectedPinFixture({ studyDir });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
    const clock = makeClock();
    const receipt = makeSyntheticReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
    const physRes = runAll5PhysicalBatches(studyDir, design, store, clock, receipt);

    const dispatched = [];
    let count1 = 0;
    const off1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1',
      offlinePlan,
      packetSha256: PACKET_SHA,
      receipt,
      continuationReceipt: makeContReceipt('heldout-3', 'offline-1', physRes.h3),
      priorBatchEvidence: priorEv('heldout-3', physRes.h3),
      store,
      enginePredict: entry => {
        dispatched.push(entry.roleKey);
        count1++;
        if (count1 === 120) clock.advance(230000); // leave < 75s reserve so offline-1 exits cleanly at 120/252
        if (count1 % 25 === 0) return { status: 'ERROR', errorCode: 'SYNTHETIC_BOUNDED_ERR' };
        return {
          status: 'SUCCESS',
          inputHash: hash({ synthetic: true, roleKey: entry.roleKey }),
          metrics: makeTypicalMetrics(),
        };
      },
      clock,
      invocationId: 'inv-off1-lifecycle-01',
      completionObserver: createSyntheticTestObserver(clock),
      isDryRunForTestOnly: true,
    });
    assert.equal(off1.status, 'VERIFIED_COMPLETED');
    assert.equal(off1.processedCount, 120);
    assert.equal(off1.persistedTotalCount, 120);
    assert.equal(off1.persistedErrorCount, 4);
    assert.equal(off1.persistedSuccessCount, 116);
    assert.equal(off1.stopReason, 'INSUFFICIENT_TIME_RESERVE');
    assert.equal(off1.all252OutcomesRetained, false);
    assert.equal(off1.studyCompletionState, 'PARTIAL_RETAINED');
    assert.equal(fs.existsSync(path.join(studyDir, 'study.lock.json')), false);

    // Reopen fresh store for offline-2
    const reopened = createConfirmatoryStore({ studyDir, allowCreate: false });
    const clock2 = makeClock(500000);
    const off2 = runConfirmatoryOfflineSlot({
      slotId: 'offline-2',
      offlinePlan,
      packetSha256: PACKET_SHA,
      receipt,
      continuationReceipt: makeContReceipt('offline-1', 'offline-2', off1),
      priorBatchEvidence: priorEv('offline-1', off1),
      store: reopened,
      enginePredict: entry => {
        dispatched.push(entry.roleKey);
        return {
          status: 'SUCCESS',
          inputHash: hash({ synthetic: true, roleKey: entry.roleKey }),
          metrics: makeTypicalMetrics(),
        };
      },
      clock: clock2,
      invocationId: 'inv-off2-lifecycle-02',
      completionObserver: createSyntheticTestObserver(clock2),
      isDryRunForTestOnly: true,
    });
    assert.equal(off2.status, 'VERIFIED_COMPLETED');
    assert.equal(off2.skippedCount, 120);
    assert.equal(off2.processedCount, 132);
    assert.equal(off2.persistedTotalCount, 252);
    assert.equal(off2.persistedSuccessCount, 248);
    assert.equal(off2.persistedErrorCount, 4);
    assert.equal(off2.unresolvedInterruptedCount, 0);
    assert.equal(off2.all252OutcomesRetained, true);
    assert.equal(off2.all252Succeeded, false);
    assert.equal(off2.studyCompletionState, 'ALL_252_OUTCOMES_RETAINED_WITH_ERRORS');
    assert.equal(off2.stopReason, 'ALL_252_RECORDS_COMPLETE');
    assert.equal(dispatched.length, 252);
    assert.equal(new Set(dispatched).size, 252);
    assert.equal(fs.existsSync(path.join(studyDir, 'study.lock.json')), false);
    assert.ok(reopened.getEffectiveChargedBytes() <= CAP_64M);
    assert.equal(off2.confirmatoryNumericalAccepted, false);
    assert.equal(off2.releaseAccepted, false);
    assert.equal(off2.productionCalibrated, false);
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});
