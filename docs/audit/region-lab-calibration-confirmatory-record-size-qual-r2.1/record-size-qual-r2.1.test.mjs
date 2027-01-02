import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import {
  ADMITTED_MARKER_MAX_BYTES,
  CONFIRMATORY_ALLOWED_ERROR_CODES,
  CONFIRMATORY_ERROR_CODE_RE,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_METRICS_KEYS,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  OFFLINE_RECORD_FORMAT,
  OFFLINE_RECORD_PERSISTED_KEYS,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  RAW_RESERVATION_MAX_BYTES,
  RULES,
  adaptConfirmatoryProducerOutcome,
  hash,
  loadAndVerifyConfirmatoryDesign,
  normalizeConfirmatoryErrorCode,
  validateConfirmatoryOfflineMetrics,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/planner.mjs';
import { evaluateConfirmatoryPrimary } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/evaluator.mjs';
import {
  assessConfirmatoryStorageFeasibility,
  assertOfflineRecordBufferWithinCaps,
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  serializeCompactCanonical,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/runner.mjs';
import {
  MAX_ALLOWED_ERROR_CODE,
  MAX_INVOCATION_ID_LEN,
  REGISTERED_ALLOWED_ERROR_CODES,
  REGISTERED_ERROR_CODE_RE_SOURCE,
  REPO_ROOT,
  buildShapeAnalysis,
  computeIndependentRecordBytes,
  makeRealisticExtremeMetrics,
  makeTypicalMetrics,
} from './byte-model.mjs';

const CAP_16K = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;
const CAP_64M = CONFIRMATORY_LIMITS.maxCumulativeStudyBytes;
const META_MAX = OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation;
const PACKET_SHA = 'a'.repeat(64);
const INPUT_HASH = 'b'.repeat(64);
const FIT_HASH = 'c'.repeat(64);

function makeClock(start = 1000) {
  let now = start;
  return { nowMs: () => now, advance: ms => { now += ms; }, isoNow: () => new Date(1798329600000 + now).toISOString() };
}
function makeReceipt(batches) {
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
function makeCont(fromBatch, toBatch, prior) {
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
function priorEv(batchId, r) {
  return {
    batchId,
    attemptSha256: r.attemptSha256,
    transcriptSha256: r.transcriptSha256,
    finalizationSha256: r.finalizationSha256,
    observerAckSha256: r.observerAckSha256,
    continuationGrantSha256: r.continuationGrantSha256,
    observedPostAckMs: r.observedPostAckElapsedMs,
  };
}
function makeValidMetrics(p50 = 25, p95 = 50, throughput = 8, errorRate = 0) {
  return { errorRate, failures: 0, offered: 1500, p50Ms: p50, p95Ms: p95, successes: 1500, throughputRps: throughput, unresolved: 0 };
}
function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}
function makeFitSeg(family, seg) {
  const unitId = `fit/${family}/${seg}`;
  const hexTag = family === 'C' ? 'c' : 'e';
  const rows = Array.from({ length: 1000 }, (_, i) => makeRow(i, 20000 + i * 200, 20, 5));
  return { unitId, cellId: unitId, phase: 'fit', family, segment: seg, warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [], captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64), rows };
}

function makeValidBody(entry, overrides = {}) {
  return {
    format: OFFLINE_RECORD_FORMAT,
    version: CONFIRMATORY_VERSION,
    packetSha256: PACKET_SHA,
    slotId: 'offline-1',
    invocationId: 'inv-qual-r2-0001',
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
    fitHash: FIT_HASH,
    status: 'SUCCESS',
    inputHash: INPUT_HASH,
    metrics: makeTypicalMetrics(),
    errorCode: null,
    ...overrides,
  };
}

let SHARED_ROOT = null;
let TEMPLATE_DIR = null;
let DESIGN = null;
let OFFLINE_PLAN = null;
let EXPECTED_ROLES = null;
let RECEIPT = null;
let H3_RES = null;
let F2_RES = null;

before(() => {
  DESIGN = loadAndVerifyConfirmatoryDesign(REPO_ROOT).design;
  OFFLINE_PLAN = buildConfirmatoryOfflinePlan(DESIGN);
  EXPECTED_ROLES = new Map(OFFLINE_PLAN.batches.flatMap(b => b.records.map(r => [r.roleKey, r])));
  RECEIPT = makeReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
  SHARED_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r21-tpl-'));
  TEMPLATE_DIR = path.join(SHARED_ROOT, 'phys');
  const pin = createSyntheticProtectedPinFixture({ studyDir: TEMPLATE_DIR });
  const store = createConfirmatoryStore({ studyDir: TEMPLATE_DIR, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
  const phys = buildConfirmatoryPhysicalPlan(DESIGN);
  const segById = new Map([...[1, 2, 3, 4].map(s => makeFitSeg('C', s)), ...[1, 2, 3, 4].map(s => makeFitSeg('V', s))].map(s => [s.unitId, s]));
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const clock = makeClock();
  const obs = createSyntheticTestObserver(clock);
  const worker = u => {
    const seg = segById.get(u.unitId);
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
  const f1 = runConfirmatoryPhysicalBatch({ batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-tpl-fit1-0001', completionObserver: obs, isDryRunForTestOnly: true });
  assert.equal(f1.status, 'VERIFIED_COMPLETED');
  F2_RES = runConfirmatoryPhysicalBatch({ batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('fit-1', 'fit-2', f1), priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-tpl-fit2-0002', completionObserver: obs, isDryRunForTestOnly: true });
  assert.equal(F2_RES.status, 'VERIFIED_COMPLETED');
  const admit = verifyAndAdmitRemainingStudyStorage({ store, design: DESIGN, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
  const ho = admit.heldoutPlans.physicalPlan.heldoutUnits;
  const h1 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-1', units: ho.filter(u => u.batchId === 'heldout-1'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('fit-2', 'heldout-1', F2_RES), priorBatchEvidence: priorEv('fit-2', F2_RES), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-tpl-ho1-00003', completionObserver: obs, isDryRunForTestOnly: true });
  assert.equal(h1.status, 'VERIFIED_COMPLETED');
  const h2 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-2', units: ho.filter(u => u.batchId === 'heldout-2'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('heldout-1', 'heldout-2', h1), priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-tpl-ho2-00004', completionObserver: obs, isDryRunForTestOnly: true });
  assert.equal(h2.status, 'VERIFIED_COMPLETED');
  H3_RES = runConfirmatoryPhysicalBatch({ batchId: 'heldout-3', units: ho.filter(u => u.batchId === 'heldout-3'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('heldout-2', 'heldout-3', h2), priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-tpl-ho3-00005', completionObserver: obs, isDryRunForTestOnly: true });
  assert.equal(H3_RES.status, 'VERIFIED_COMPLETED');
});

after(() => {
  if (SHARED_ROOT) fs.rmSync(SHARED_ROOT, { recursive: true, force: true });
});

function cloneTemplate(name) {
  const dst = path.join(SHARED_ROOT, `${name}-${crypto.randomBytes(4).toString('hex')}`);
  fs.cpSync(TEMPLATE_DIR, dst, { recursive: true });
  return dst;
}

test('1. Independent P13 byte model matches serializer, .tmp & disk across all 16 strata / 252 roles with enforced upper bounds', () => {
  const analysis = buildShapeAnalysis(OFFLINE_PLAN);
  assert.equal(analysis.totalUniquePlannedRecords, 252);
  assert.equal(analysis.distinctShapeStrata, 16);
  assert.equal(analysis.roleTierTotals.primaryFit4x, 36);
  assert.equal(analysis.roleTierTotals.panel15DiagOnlyFit4x, 144);
  assert.equal(analysis.roleTierTotals.ablation1x, 36);
  assert.equal(analysis.roleTierTotals.ablation2x, 36);
  assert.equal(analysis.persistedKeyCount, 21);
  assert.equal(OFFLINE_RECORD_PERSISTED_KEYS.length, 21);
  assert.deepEqual([...CONFIRMATORY_METRICS_KEYS], ['errorRate', 'failures', 'offered', 'p50Ms', 'p95Ms', 'successes', 'throughputRps', 'unresolved']);
  assert.equal(analysis.provenMaxSuccessBytes, 1074);
  assert.equal(analysis.maxMeasuredValidSuccessBytes, 1018);
  assert.equal(analysis.provenMaxErrorBytes, 748);
  assert.ok(analysis.worstCaseMarginUnder16384 >= 15310);

  const studyDir = fs.mkdtempSync(path.join(SHARED_ROOT, 't1-'));
  const tmpSizes = [];
  const store = createConfirmatoryStore({
    studyDir, allowCreate: true,
    beforeRenameHook: (_a, tmp) => tmpSizes.push(fs.lstatSync(tmp).size),
  });
  const entries = OFFLINE_PLAN.batches.flatMap(b => b.records);
  for (const s of analysis.shapes) {
    const entry = entries.find(e => e.roleKey.length === s.maxRoleKeyBytes && e.fitTier === s.shapeId.split('/')[0]);
    for (const body of [
      adaptConfirmatoryProducerOutcome({ entry, rawOutcome: { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeTypicalMetrics() }, packetSha256: PACKET_SHA, slotId: 'offline-1', invocationId: 'inv-offline-1', fitHash: FIT_HASH }),
      adaptConfirmatoryProducerOutcome({ entry, rawOutcome: { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeRealisticExtremeMetrics() }, packetSha256: PACKET_SHA, slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), fitHash: null }),
      adaptConfirmatoryProducerOutcome({ entry, rawOutcome: { status: 'ERROR', errorCode: MAX_ALLOWED_ERROR_CODE }, packetSha256: PACKET_SHA, slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), fitHash: FIT_HASH }),
    ]) {
      const full = { ...body, recordHash: hash(body) };
      const ser = serializeCompactCanonical(full).length;
      assert.equal(computeIndependentRecordBytes(body, { includeRecordHashSlot: true }), ser);
      const written = store.writeOfflineRecord(entry.roleKey, body);
      assert.equal(tmpSizes[tmpSizes.length - 1], ser);
      assert.equal(fs.lstatSync(written.absPath).size, ser);
      assert.ok(ser <= CAP_16K);
    }
  }
});

test('2. Strict 8-key metrics & exact 21-key envelope enforced in producer, writer, restart scanner & evaluator', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];
  const validM = makeValidMetrics();
  const studyDir = fs.mkdtempSync(path.join(SHARED_ROOT, 't2-'));
  const store = createConfirmatoryStore({ studyDir, allowCreate: true });

  // Missing key, extra key, array, nested object, string, boolean, null, NaN, Infinity, conservation, p95<p50
  const { unresolved: _u, ...missingKey } = validM;
  for (const bad of [
    missingKey,
    { ...validM, extraDiag: 1 },
    [],
    { ...validM, p50Ms: { nested: 25 } },
    { ...validM, p50Ms: '25' },
    { ...validM, p50Ms: true },
    { ...validM, p50Ms: null },
    { ...validM, p50Ms: NaN },
    { ...validM, p95Ms: Infinity },
    { ...validM, p95Ms: -Infinity },
    { ...validM, successes: 1499 },
    { ...validM, p50Ms: 60, p95Ms: 50 },
    { ...validM, errorRate: 0.5 },
  ]) {
    assert.throws(() => validateConfirmatoryOfflineMetrics(bad), /OFFLINE_METRICS_/);
    assert.throws(
      () => store.writeOfflineRecord(entry.roleKey, makeValidBody(entry, { metrics: bad })),
      /OFFLINE_METRICS_/
    );
  }

  // Unexpected top-level key rejected at writer AND restart scanner (even with freshly recomputed valid recordHash!)
  const baseBody = makeValidBody(entry);
  assert.throws(
    () => store.writeOfflineRecord(entry.roleKey, { ...baseBody, unexpectedExtra: 'x' }),
    /OFFLINE_RECORD_KEYS_INVALID/
  );
  // Missing top-level key rejected
  const { diagnosticOnly: _d, ...missingTop } = baseBody;
  assert.throws(
    () => store.writeOfflineRecord(entry.roleKey, missingTop),
    /OFFLINE_RECORD_KEYS_INVALID/
  );
  // Plant extra top-level key with matching valid recordHash directly on disk -> restart scanner MUST reject!
  const recPath = path.join(studyDir, 'records', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`);
  fs.mkdirSync(path.dirname(recPath), { recursive: true });
  const badTop = { ...baseBody, unexpectedExtra: 'forged-under-16k' };
  fs.writeFileSync(recPath, serializeCompactCanonical({ ...badTop, recordHash: hash(badTop) }));
  assert.throws(
    () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap: EXPECTED_ROLES, expectedPacketSha256: PACKET_SHA }),
    /OFFLINE_RECORD_KEYS_INVALID/
  );
  // Plant valid envelope except bad metrics (extra key) with matching valid recordHash -> restart scanner MUST reject!
  const badMet = { ...baseBody, metrics: { ...validM, extraDiag: 42 } };
  fs.writeFileSync(recPath, serializeCompactCanonical({ ...badMet, recordHash: hash(badMet) }));
  assert.throws(
    () => store.scanAndVerifyPersistedOfflineStore({ expectedRolesMap: EXPECTED_ROLES, expectedPacketSha256: PACKET_SHA }),
    /OFFLINE_METRICS_KEYS_INVALID/
  );

  // Envelope validation also rejects invalid invocationId / slotId / status / ERROR with metrics
  assert.throws(() => validateConfirmatoryOfflineRecordEnvelope(makeValidBody(entry, { invocationId: 'bad!' })), /RECORD_INVOCATION_ID_INVALID/);
  assert.throws(() => validateConfirmatoryOfflineRecordEnvelope(makeValidBody(entry, { slotId: 'offline-3' })), /RECORD_SLOT_ID_INVALID/);
  assert.throws(() => validateConfirmatoryOfflineRecordEnvelope(makeValidBody(entry, { status: 'ERROR', inputHash: null, metrics: validM, errorCode: 'ENGINE_ERROR' })), /RECORD_ERROR_HAS_METRICS/);

  // Evaluator rejects extra metrics key before scoring (both with empty captures and with a held-out capture)
  const primarySeeds = DESIGN.seedPolicy.confirmPredictionSeeds.map(e => e.seed);
  const badPreds = new Map();
  for (const fam of ['C', 'V']) for (const rho of ['0.20', '0.50', '0.80']) for (const cand of ['M', 'D']) for (const seed of primarySeeds) {
    const rk = `fit-4x-pooled|${fam}|${rho}|${cand}|${seed}`;
    badPreds.set(rk, { status: 'SUCCESS', metrics: { ...validM, rogue: 1 } });
  }
  for (const physicalCaptures of [
    [],
    [{ cellId: 'heldout/C/0.20/1', engineeringValid: true, failures: [], measured: makeValidMetrics() }],
  ]) {
    assert.throws(
      () => evaluateConfirmatoryPrimary({
        physicalCaptures,
        lockedFitC: { isPrimaryFit: true, lockedBeforeHeldout: true, fitHash: FIT_HASH },
        lockedFitV: { isPrimaryFit: true, lockedBeforeHeldout: true, fitHash: FIT_HASH },
        primaryPredictionSeeds: primarySeeds,
        primaryPredictionsByRoleKey: badPreds,
      }),
      /OFFLINE_METRICS_KEYS_INVALID/
    );
  }
});

test('3. Exact byte-guard boundaries (16383/16384/16385, recordHash +80 B, UTF-8 multibyte, escapes, 2 MiB) & write safety', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];
  // Pure byte-guard boundary tests separated from strict producer schema (without weakening writeOfflineRecord!)
  assert.equal(assertOfflineRecordBufferWithinCaps(Buffer.alloc(16383, 0x61), entry.roleKey), 16383);
  assert.equal(assertOfflineRecordBufferWithinCaps(Buffer.alloc(16384, 0x61), entry.roleKey), 16384);
  assert.throws(() => assertOfflineRecordBufferWithinCaps(Buffer.alloc(16385, 0x61), entry.roleKey), /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/);
  assert.equal(assertOfflineRecordBufferWithinCaps(Buffer.alloc(RULES.maxResultBytes, 0x61), entry.roleKey, RULES.maxResultBytes), RULES.maxResultBytes);
  assert.throws(() => assertOfflineRecordBufferWithinCaps(Buffer.alloc(RULES.maxResultBytes + 1, 0x61), entry.roleKey, RULES.maxResultBytes), /OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP/);

  // Test writeOfflineRecord with maxOfflineRecordBytes = body+hash-1 to prove recordHash (+80 B) & UTF-8 bytes & escapes
  const studyDir = fs.mkdtempSync(path.join(SHARED_ROOT, 't3-'));
  const store = createConfirmatoryStore({ studyDir, allowCreate: true });
  const body = makeValidBody(entry, { status: 'ERROR', inputHash: null, metrics: null, errorCode: MAX_ALLOWED_ERROR_CODE });
  const bodyNoHashBytes = serializeCompactCanonical(body).length;
  const fullWithHashBytes = serializeCompactCanonical({ ...body, recordHash: hash(body) }).length;
  assert.equal(fullWithHashBytes - bodyNoHashBytes, 80);
  // Passing maxOfflineRecordBytes = fullWithHashBytes - 1 MUST reject (even though bodyNoHashBytes is 79 B below it!)
  assert.throws(
    () => store.writeOfflineRecord(entry.roleKey, body, { maxOfflineRecordBytes: fullWithHashBytes - 1 }),
    /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
  );
  // Exact maxOfflineRecordBytes = fullWithHashBytes MUST succeed
  const wOk = store.writeOfflineRecord(entry.roleKey, body, { maxOfflineRecordBytes: fullWithHashBytes });
  assert.equal(wOk.byteLength, fullWithHashBytes);
  const origSha = crypto.createHash('sha256').update(fs.readFileSync(wOk.absPath)).digest('hex');
  const chargedBefore = store.getEffectiveChargedBytes();

  // Oversized overwrite leaves original intact, zero .tmp, zero lost charge
  assert.throws(
    () => store.writeOfflineRecord(entry.roleKey, body, { maxOfflineRecordBytes: fullWithHashBytes - 1 }),
    /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/
  );
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(wOk.absPath)).digest('hex'), origSha);
  assert.equal(fs.readdirSync(path.join(studyDir, 'records')).some(f => f.includes('.tmp')), false);
  assert.equal(store.getEffectiveChargedBytes(), chargedBefore);

  // Multibyte UTF-8 & JSON-escape buffer sizing (JS char length < 16384 while UTF-8 Buffer.length === 16385)
  for (const ch of ['€', '😀', '\u0000', '"', '\\']) {
    const unit = Buffer.byteLength(JSON.stringify(ch)) - 2;
    const count = Math.floor(16383 / unit);
    const rem = 16385 - (count * unit);
    const s = JSON.stringify(ch.repeat(count)).slice(1, -1) + 'a'.repeat(rem);
    const buf = Buffer.from(s, 'utf8');
    if (ch === '€' || ch === '😀') assert.ok(ch.repeat(count).length < 16384);
    assert.equal(buf.length, 16385);
    assert.throws(() => assertOfflineRecordBufferWithinCaps(buf, entry.roleKey), /OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED/);
  }

  // Reopen rejects externally planted 16,385 B file with RECORD_EXCEEDS_SCHEMA_CAP
  fs.writeFileSync(wOk.absPath, Buffer.alloc(16385, 0x20));
  assert.throws(
    () => createConfirmatoryStore({ studyDir, allowCreate: false }).scanAndVerifyPersistedOfflineStore({ expectedRolesMap: EXPECTED_ROLES, expectedPacketSha256: PACKET_SHA }),
    /RECORD_EXCEEDS_SCHEMA_CAP/
  );
  // Reopen rejects 2 MiB + 1 file with RECORD_EXCEEDS_ENGINE_RESULT_CAP
  fs.writeFileSync(wOk.absPath, Buffer.alloc(RULES.maxResultBytes + 1, 0x20));
  assert.throws(
    () => createConfirmatoryStore({ studyDir, allowCreate: false }).scanAndVerifyPersistedOfflineStore({ expectedRolesMap: EXPECTED_ROLES, expectedPacketSha256: PACKET_SHA }),
    /RECORD_EXCEEDS_ENGINE_RESULT_CAP/
  );
});

test('4. Bounded error normalization (17k exception, throwing toString, invalid producer output) & verified marker clearing', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];
  // Defensive normalization
  assert.equal(normalizeConfirmatoryErrorCode(new Error('SECRET_KEY=abc C:\\path\\x ' + 'E'.repeat(17000)), { fromException: true }), 'ENGINE_EXCEPTION_THROWN');
  assert.equal(normalizeConfirmatoryErrorCode(Object.assign(new Error('secret'), { code: 'ENGINE_TIMEOUT' }), { fromException: true }), 'ENGINE_TIMEOUT');
  assert.equal(normalizeConfirmatoryErrorCode(Object.assign(new Error('secret'), { code: 'ARBITRARY_USER_CODE' }), { fromException: true }), 'ENGINE_EXCEPTION_THROWN');
  assert.equal(normalizeConfirmatoryErrorCode({ get code() { throw new Error('boom'); }, toString() { throw new Error('boom'); } }, { fromException: true }), 'ENGINE_EXCEPTION_THROWN');
  assert.equal(normalizeConfirmatoryErrorCode('😀'.repeat(200), { fromException: false }), 'ENGINE_ERROR');
  assert.equal(normalizeConfirmatoryErrorCode('', { fromException: false }), 'ENGINE_ERROR');
  assert.equal(normalizeConfirmatoryErrorCode(Symbol('x'), { fromException: false }), 'ENGINE_ERROR');
  assert.equal(normalizeConfirmatoryErrorCode('ENGINE_WALL_EXCEEDED', { fromException: false }), 'ENGINE_WALL_EXCEEDED');

  // Pure adapter never throws or fabricates metrics on invalid producer outcome
  let badAdapted;
  assert.doesNotThrow(() => {
    badAdapted = adaptConfirmatoryProducerOutcome({
      entry, rawOutcome: { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: { ok: true } },
      packetSha256: PACKET_SHA, slotId: 'offline-1', invocationId: 'inv-adapt-test-01', fitHash: FIT_HASH,
    });
  });
  assert.equal(badAdapted.status, 'ERROR');
  assert.equal(badAdapted.metrics, null);
  assert.equal(badAdapted.errorCode, 'PRODUCER_METRICS_INVALID');

  const noHashAdapted = adaptConfirmatoryProducerOutcome({
    entry, rawOutcome: { status: 'SUCCESS', metrics: makeValidMetrics() },
    packetSha256: PACKET_SHA, slotId: 'offline-1', invocationId: 'inv-adapt-test-02', fitHash: FIT_HASH,
  });
  assert.equal(noHashAdapted.status, 'ERROR');
  assert.equal(noHashAdapted.errorCode, 'PRODUCER_INPUT_HASH_INVALID');

  // End-to-end inside offline-1: 17,000-char thrown exception persists bounded ERROR & clears marker cleanly
  const studyDir = cloneTemplate('t4');
  const st = createConfirmatoryStore({ studyDir, allowCreate: false });
  const clk = makeClock();
  let n = 0;
  const off1 = runConfirmatoryOfflineSlot({
    slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
    store: st,
    enginePredict: () => {
      n++;
      if (n === 1) throw new Error('SECRET_TOKEN ' + 'E'.repeat(17000));
      if (n === 2) return { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: { extra: 'bad' } };
      clk.advance(250000);
      return { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeValidMetrics() };
    },
    clock: clk, invocationId: 'inv-t4-off1-0001', completionObserver: createSyntheticTestObserver(clk), isDryRunForTestOnly: true,
  });
  assert.equal(off1.status, 'VERIFIED_COMPLETED');
  assert.equal(off1.persistedTotalCount, 3);
  assert.equal(off1.persistedSuccessCount, 1);
  assert.equal(off1.persistedErrorCount, 2);
  assert.equal(off1.unresolvedInterruptedCount, 0);
  const rec0 = JSON.parse(fs.readFileSync(path.join(studyDir, 'records', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`), 'utf8'));
  assert.equal(rec0.errorCode, 'ENGINE_EXCEPTION_THROWN');
  assert.equal(JSON.stringify(rec0).includes('SECRET_TOKEN'), false);
  const rec1 = JSON.parse(fs.readFileSync(path.join(studyDir, 'records', `${hash({ roleKey: OFFLINE_PLAN.batches[0].records[1].roleKey }).slice(0, 24)}.json`), 'utf8'));
  assert.equal(rec1.errorCode, 'PRODUCER_METRICS_INVALID');

  // Premature clearAdmittedRoleMarker MUST fail closed when record is missing or hash mismatches
  const dirM = fs.mkdtempSync(path.join(SHARED_ROOT, 't4m-'));
  const stM = createConfirmatoryStore({ studyDir: dirM, allowCreate: true });
  stM.writeAdmittedRoleMarker(entry.roleKey, { slotId: 'offline-1', invocationId: 'inv-t4m-0001', packetSha256: PACKET_SHA });
  assert.throws(() => stM.clearAdmittedRoleMarker(entry.roleKey), /CANNOT_CLEAR_ADMITTED_WITHOUT_DURABLE_RECORD/);
  const wM = stM.writeOfflineRecord(entry.roleKey, makeValidBody(entry));
  assert.throws(() => stM.clearAdmittedRoleMarker(entry.roleKey, { expectedRecordHash: '0'.repeat(64) }), /CANNOT_CLEAR_ADMITTED_HASH_MISMATCH/);
  assert.equal(stM.clearAdmittedRoleMarker(entry.roleKey, { expectedRecordHash: wM.recordHash, expectedSha256: wM.sha256 }), true);
  assert.equal(fs.existsSync(path.join(dirM, 'admitted', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.admitted.json`)), false);
});

test('5. Final-write +512 B marker peak, offline-2 record-252 EIO exact cap/+1 B, zero double-charge at 0 remaining, and 6 P12 deltas', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];
  // (a) writeOfflineRecord temp-write overhead (buf.length * 2) exact vs -1
  const dirA = fs.mkdtempSync(path.join(SHARED_ROOT, 't5a-'));
  const bodyA = makeValidBody(entry);
  const recBytes = serializeCompactCanonical({ ...bodyA, recordHash: hash(bodyA) }).length;
  createConfirmatoryStore({ studyDir: dirA, allowCreate: true, maxNewStudyBytes: recBytes * 2 }).writeOfflineRecord(entry.roleKey, bodyA);
  const dirA2 = fs.mkdtempSync(path.join(SHARED_ROOT, 't5a2-'));
  assert.throws(
    () => createConfirmatoryStore({ studyDir: dirA2, allowCreate: true, maxNewStudyBytes: recBytes * 2 - 1 }).writeOfflineRecord(entry.roleKey, bodyA),
    /STORAGE_CAP_EXCEEDED:OFFLINE_WRITE/
  );

  // (b) reserveForOfflineUnit (16384 * 2 + 65536 = 98304) exact vs -1
  const dirB = fs.mkdtempSync(path.join(SHARED_ROOT, 't5b-'));
  const reqUnit = CAP_16K * 2 + META_MAX;
  assert.equal(reqUnit, 98304);
  assert.equal(createConfirmatoryStore({ studyDir: dirB, allowCreate: true, maxNewStudyBytes: reqUnit }).reserveForOfflineUnit(entry.roleKey).projectedBytes, reqUnit);
  assert.throws(
    () => createConfirmatoryStore({ studyDir: dirB, allowCreate: false, maxNewStudyBytes: reqUnit - 1 }).reserveForOfflineUnit(entry.roleKey),
    /STORAGE_CAP_EXCEEDED:OFFLINE/
  );

  // (c) offline-2 record 252 committed with clearAdmittedRoleMarker EIO:
  // exact 67,108,864 B admits & finishes inside 64 MiB; 67,108,865 B rejects preflight BEFORE attempt!
  const studyDir = cloneTemplate('t5c');
  const stSetup = createConfirmatoryStore({ studyDir, allowCreate: false });
  const c1 = makeClock();
  let cnt = 0;
  const off1 = runConfirmatoryOfflineSlot({
    slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
    store: stSetup,
    enginePredict: () => { cnt++; if (cnt === 251) c1.advance(250000); return { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeValidMetrics() }; },
    clock: c1, invocationId: 'inv-t5c-off1-001', completionObserver: createSyntheticTestObserver(c1), isDryRunForTestOnly: true,
  });
  assert.equal(off1.persistedTotalCount, 251);

  const inv2Over = 'inv-t5c-off2-ov1';
  const inv2Exact = 'inv-t5c-off2-ex1';
  const lockLen = Buffer.byteLength(JSON.stringify({ format: 'RL_SV_CONFIRMATORY_STUDY_LOCK_R1', invocationId: inv2Exact, packetSha256: PACKET_SHA, pid: process.pid, unitId: 'offline-2' }) + '\n');
  const curBytes = createConfirmatoryStore({ studyDir, allowCreate: false }).getEffectiveChargedBytes();
  const overheadWithMarker = CAP_16K + ADMITTED_MARKER_MAX_BYTES + META_MAX * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
  const exactPad = CAP_64M - (curBytes + lockLen + overheadWithMarker);
  const padFile = path.join(studyDir, 'pad', 'filler.bin');
  fs.mkdirSync(path.dirname(padFile), { recursive: true });

  // +1 B over -> MUST reject preflight BEFORE attempt consumption or engine call
  fs.writeFileSync(padFile, Buffer.alloc(exactPad + 1, 0x41));
  let callsOver = 0;
  const resOver = runConfirmatoryOfflineSlot({
    slotId: 'offline-2', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('offline-1', 'offline-2', off1), priorBatchEvidence: priorEv('offline-1', off1),
    store: createConfirmatoryStore({ studyDir, allowCreate: false }),
    enginePredict: () => { callsOver++; return { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeValidMetrics() }; },
    clock: makeClock(500000), invocationId: inv2Over, completionObserver: createSyntheticTestObserver(makeClock(500000)), isDryRunForTestOnly: true,
  });
  assert.equal(resOver.status, 'REJECTED_PREFLIGHT');
  assert.equal(resOver.attemptConsumed, false);
  assert.equal(callsOver, 0);
  assert.match(resOver.error, /STORAGE_REMAINING_STUDY_CAP_EXCEEDED:offline-2:peak=67108865:cap=67108864:shortfall=1/);

  // Re-pad after rejected transcript, then exact 64 MiB with EIO on final marker unlink -> commits record 252, retains marker, stays <= 64 MiB!
  const afterRej = createConfirmatoryStore({ studyDir, allowCreate: false }).getEffectiveChargedBytes();
  const exactPad2 = CAP_64M - (afterRej - fs.statSync(padFile).size + lockLen + overheadWithMarker);
  fs.writeFileSync(padFile, Buffer.alloc(exactPad2, 0x41));
  const stExact = createConfirmatoryStore({
    studyDir, allowCreate: false,
    fsOps: { ...fs, unlinkSync: f => { if (String(f).endsWith('.admitted.json')) throw Object.assign(new Error('MARKER_EIO'), { code: 'EIO' }); return fs.unlinkSync(f); } },
  });
  const c2 = makeClock(500000);
  const resExact = runConfirmatoryOfflineSlot({
    slotId: 'offline-2', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('offline-1', 'offline-2', off1), priorBatchEvidence: priorEv('offline-1', off1),
    store: stExact,
    enginePredict: () => ({ status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeValidMetrics() }),
    clock: c2, invocationId: inv2Exact, completionObserver: createSyntheticTestObserver(c2), isDryRunForTestOnly: true,
  });
  assert.equal(resExact.attemptConsumed, true);
  assert.equal(resExact.persistedTotalCount, 252);
  assert.equal(resExact.stopReason, 'ERROR');
  assert.match(resExact.error, /MARKER_EIO/);
  assert.equal(fs.existsSync(path.join(studyDir, 'admitted', `${hash({ roleKey: OFFLINE_PLAN.batches[5].records[41].roleKey }).slice(0, 24)}.admitted.json`)), true);
  assert.ok(createConfirmatoryStore({ studyDir, allowCreate: false }).getEffectiveChargedBytes() <= CAP_64M);

  // (d) verifyAndAdmitRemainingStudyStorage with remainingOfflineRecords === 0 MUST NOT double-charge final marker
  const dirZ = cloneTemplate('t5z');
  const stZ = createConfirmatoryStore({ studyDir: dirZ, allowCreate: false });
  const adm0 = verifyAndAdmitRemainingStudyStorage({
    store: stZ, design: DESIGN, packetSha256: PACKET_SHA,
    remainingPhysicalBatchIds: [], remainingOfflineSlots: 1, verifiedPersistedOfflineCount: 252, isDryRunForTestOnly: true,
  });
  const adm1 = verifyAndAdmitRemainingStudyStorage({
    store: stZ, design: DESIGN, packetSha256: PACKET_SHA,
    remainingPhysicalBatchIds: [], remainingOfflineSlots: 1, verifiedPersistedOfflineCount: 251, isDryRunForTestOnly: true,
  });
  // adm0 peak = current + LOCK(512) + META*2 + FAIL; adm1 peak = current + LOCK(512) + 16384 + ADM(512) + META*2 + FAIL
  assert.equal(adm1.projectedPeakBytes - adm0.projectedPeakBytes, CAP_16K + ADMITTED_MARKER_MAX_BYTES);

  // (e) Compare all 6 scenarios against frozen P12 (+512 B on 5 admitted, 0 B on rejected 15/15)
  const feas = assessConfirmatoryStorageFeasibility(DESIGN);
  const p12Pkt = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json'), 'utf8'));
  for (const k of ['25/25', '22/22', '20/20', '20/25', '25/20']) {
    assert.equal(feas.exactExecutionOrderScenarios[k].peakBytes - p12Pkt.storageFeasibility.exactExecutionOrderScenarios[k].peakBytes, 512);
    assert.equal(feas.exactExecutionOrderScenarios[k].admitted, true);
    assert.equal(feas.failurePathPeaksByScenario[k].worstFailurePeakBytes - p12Pkt.storageFeasibility.failurePathPeaksByScenario[k].worstFailurePeakBytes, 512);
  }
  assert.equal(feas.exactExecutionOrderScenarios['15/15'].peakBytes, 72551561);
  assert.equal(feas.exactExecutionOrderScenarios['15/15'].admitted, false);
});

test('6. P11 restart accounting, path-length pressure (52/121 chars), continuation grant protection & 2-slot 252/252 lifecycle', () => {
  // (a) P11 restart accounting on P13 store across clean + omitted metadata/raw
  const p11Dir = fs.mkdtempSync(path.join(SHARED_ROOT, 't6-p11-'));
  const pin = createSyntheticProtectedPinFixture({ studyDir: p11Dir });
  let fU = false, fA = false;
  const stSetup = createConfirmatoryStore({
    studyDir: p11Dir, allowCreate: true, collectionPinProvider: pin.collectionPinProvider,
    fsOps: {
      ...pin.fsOps,
      unlinkSync: f => { if (f.endsWith('.stdout.ndjson')) { fU = true; throw Object.assign(new Error('pre'), { code: 'EIO' }); } return pin.fsOps.unlinkSync(f); },
      lstatSync: (f, o) => { if (fU && !fA && f.endsWith('.stdout.ndjson')) { fA = true; throw Object.assign(new Error('probe'), { code: 'ENOENT' }); } return pin.fsOps.lstatSync(f, o); },
    },
  });
  const w = stSetup.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
  w.writeRow(makeRow(0)); w.close();
  const col = stSetup.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [makeRow(0)] });
  assert.throws(() => w.disposeAfterVerifiedCommit({ collectionPath: col.absPath, expectedCollectionSha256: col.sha256, allowSyntheticPinForTestOnly: true }), /STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE/);
  const metaPath = path.join(p11Dir, 'storage-reservations', 'fit_C_1.raw-reservation.json');
  const disk = [metaPath, col.absPath, w.absPath].reduce((s, p) => s + fs.statSync(p).size, 0);
  const expectedEff = disk - fs.statSync(w.absPath).size + 405;
  for (const hidden of [[], [metaPath], [w.absPath], [metaPath, w.absPath]]) {
    const hSet = new Set(hidden.map(p => path.resolve(p)));
    const re = createConfirmatoryStore({
      studyDir: p11Dir, allowCreate: false,
      fsOps: { ...fs, readdirSync: (d, ...a) => fs.readdirSync(d, ...a).filter(e => !hSet.delete(path.resolve(d, typeof e === 'string' ? e : e.name))) },
    });
    assert.equal(re.getUncertainRawReservedBytes(), 405);
    assert.equal(re.getEffectiveChargedBytes(), expectedEff);
    assert.throws(() => re.reserveBytes(CAP_64M - disk + 1, 'DISK_PLUS_1'), /STORAGE_CAP_EXCEEDED/);
  }

  // (b) Path-length pressure (52 & 121 chars) with 7 roots @ 4096 and 8 roots @ 4608
  for (const targetLen of [52, 121]) {
    let base = path.join(SHARED_ROOT, `pl-${targetLen}-`);
    if (base.length < targetLen) base += 'x'.repeat(targetLen - base.length);
    fs.mkdirSync(base, { recursive: true });
    for (const [roots, cap] of [[7, 4096], [8, 4096 + RAW_RESERVATION_MAX_BYTES]]) {
      const d = fs.mkdtempSync(path.join(base, 's-'));
      const p2 = createSyntheticProtectedPinFixture({ studyDir: d });
      let errored = false;
      const stP = createConfirmatoryStore({
        studyDir: d, allowCreate: true, maxNewStudyBytes: cap, collectionPinProvider: p2.collectionPinProvider,
        fsOps: {
          ...p2.fsOps,
          unlinkSync: f => {
            if (String(f).endsWith('.stdout.ndjson')) {
              errored = true;
              throw Object.assign(new Error('U_EIO'), { code: 'EIO' });
            }
            return p2.fsOps.unlinkSync(f);
          },
          lstatSync: (f, opts) => {
            if (errored && String(f).endsWith('.stdout.ndjson')) {
              throw Object.assign(new Error('PROBE_EIO'), { code: 'EIO' });
            }
            return opts !== undefined ? p2.fsOps.lstatSync(f, opts) : p2.fsOps.lstatSync(f);
          },
        },
      });
      const row0 = makeRow(0);
      const wr = stP.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: roots });
      wr.writeRow(row0);
      wr.close();
      const cl = stP.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', rows: [row0] });
      assert.throws(() => wr.disposeAfterVerifiedCommit({ collectionPath: cl.absPath, expectedCollectionSha256: cl.sha256, allowSyntheticPinForTestOnly: true }), /STDOUT_UNLINK_UNCERTAIN/);
      assert.equal(stP.getUncertainRawReservedBytes(), roots * 405);
      assert.throws(() => stP.reserveBytes(cap, 'OVER_CAP'), /STORAGE_CAP_EXCEEDED:OVER_CAP/);
    }
  }

  // (c) Full two-slot synthetic offline lifecycle (120 -> restart -> 132 -> 252/252, zero redispatch)
  const lcDir = cloneTemplate('t6-lc');
  const stLc = createConfirmatoryStore({ studyDir: lcDir, allowCreate: false });
  const dispatched = [];
  const c1 = makeClock();
  let cnt = 0;
  const off1 = runConfirmatoryOfflineSlot({
    slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
    store: stLc,
    enginePredict: e => {
      dispatched.push(e.roleKey); cnt++;
      if (cnt === 120) c1.advance(230000);
      if (cnt % 30 === 0) return { status: 'ERROR', errorCode: 'ENGINE_TIMEOUT' };
      return { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeValidMetrics() };
    },
    clock: c1, invocationId: 'inv-t6-off1-0001', completionObserver: createSyntheticTestObserver(c1), isDryRunForTestOnly: true,
  });
  assert.equal(off1.persistedTotalCount, 120);
  assert.equal(off1.persistedErrorCount, 4);
  assert.equal(off1.studyCompletionState, 'PARTIAL_RETAINED');

  const c2 = makeClock(500000);
  const off2 = runConfirmatoryOfflineSlot({
    slotId: 'offline-2', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('offline-1', 'offline-2', off1), priorBatchEvidence: priorEv('offline-1', off1),
    store: createConfirmatoryStore({ studyDir: lcDir, allowCreate: false }),
    enginePredict: e => { dispatched.push(e.roleKey); return { status: 'SUCCESS', inputHash: INPUT_HASH, metrics: makeValidMetrics() }; },
    clock: c2, invocationId: 'inv-t6-off2-0002', completionObserver: createSyntheticTestObserver(c2), isDryRunForTestOnly: true,
  });
  assert.equal(off2.status, 'VERIFIED_COMPLETED');
  assert.equal(off2.skippedCount, 120);
  assert.equal(off2.processedCount, 132);
  assert.equal(off2.persistedTotalCount, 252);
  assert.equal(off2.all252OutcomesRetained, true);
  assert.equal(new Set(dispatched).size, 252);
  assert.equal(fs.existsSync(path.join(lcDir, 'study.lock.json')), false);
});

test('7. Immutable error-code allowlist prevents runtime mutation, preserves 748 B error bound & keeps adapter/writer/restart aligned', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];
  const long120 = 'A'.repeat(120);

  // 1) Direct mutation attempts MUST fail with TypeError AND MUST NOT affect validation
  let addErr = null;
  try { CONFIRMATORY_ALLOWED_ERROR_CODES.add(long120); } catch (e) { addErr = e; }
  assert.equal(normalizeConfirmatoryErrorCode(long120), 'ENGINE_ERROR');
  assert.ok(addErr instanceof TypeError, 'expected .add() to throw TypeError');

  const validEngineErrBody = makeValidBody(entry, { slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), status: 'ERROR', inputHash: null, metrics: null, errorCode: 'ENGINE_ERROR' });
  let delErr = null;
  try { CONFIRMATORY_ALLOWED_ERROR_CODES.delete('ENGINE_ERROR'); } catch (e) { delErr = e; }
  assert.doesNotThrow(() => validateConfirmatoryOfflineRecordEnvelope(validEngineErrBody));
  assert.ok(delErr instanceof TypeError, 'expected .delete() to throw TypeError');

  let clearErr = null;
  try { CONFIRMATORY_ALLOWED_ERROR_CODES.clear(); } catch (e) { clearErr = e; }
  assert.ok(clearErr instanceof TypeError, 'expected .clear() to throw TypeError');
  assert.equal(CONFIRMATORY_ALLOWED_ERROR_CODES.has('ENGINE_ERROR'), true);

  // 2) Set.prototype methods invoked via .call() MUST throw TypeError
  assert.throws(() => Set.prototype.add.call(CONFIRMATORY_ALLOWED_ERROR_CODES, long120), TypeError);
  assert.throws(() => Set.prototype.delete.call(CONFIRMATORY_ALLOWED_ERROR_CODES, 'ENGINE_ERROR'), TypeError);
  assert.throws(() => Set.prototype.clear.call(CONFIRMATORY_ALLOWED_ERROR_CODES), TypeError);

  // 3) Property replacement, defineProperty, setPrototypeOf, and regex mutation MUST throw TypeError
  assert.ok(Object.isFrozen(CONFIRMATORY_ALLOWED_ERROR_CODES));
  assert.ok(Object.isFrozen(CONFIRMATORY_ERROR_CODE_RE));
  assert.equal(Object.getPrototypeOf(CONFIRMATORY_ALLOWED_ERROR_CODES), null);
  assert.throws(() => { CONFIRMATORY_ALLOWED_ERROR_CODES.has = () => true; }, TypeError);
  assert.throws(() => { CONFIRMATORY_ALLOWED_ERROR_CODES.size = 999; }, TypeError);
  assert.throws(() => Object.defineProperty(CONFIRMATORY_ALLOWED_ERROR_CODES, 'add', { value: () => {} }), TypeError);
  assert.throws(() => Object.setPrototypeOf(CONFIRMATORY_ALLOWED_ERROR_CODES, Set.prototype), TypeError);
  assert.throws(() => { CONFIRMATORY_ERROR_CODE_RE.lastIndex = 5; }, TypeError);

  // 4) Iterators and forEach callbacks MUST NOT expose the private Set
  let seenCount = 0;
  CONFIRMATORY_ALLOWED_ERROR_CODES.forEach((v, k, self) => {
    seenCount++;
    assert.equal(v, k);
    assert.equal(self, CONFIRMATORY_ALLOWED_ERROR_CODES);
    assert.throws(() => Set.prototype.add.call(self, long120), TypeError);
  });
  assert.equal(seenCount, REGISTERED_ALLOWED_ERROR_CODES.length);
  assert.deepEqual([...CONFIRMATORY_ALLOWED_ERROR_CODES], [...REGISTERED_ALLOWED_ERROR_CODES]);
  assert.deepEqual([...CONFIRMATORY_ALLOWED_ERROR_CODES.values()], [...REGISTERED_ALLOWED_ERROR_CODES]);
  assert.deepEqual([...CONFIRMATORY_ALLOWED_ERROR_CODES.keys()], [...REGISTERED_ALLOWED_ERROR_CODES]);
  assert.deepEqual([...CONFIRMATORY_ALLOWED_ERROR_CODES.entries()].map(([k, v]) => (k === v ? k : null)), [...REGISTERED_ALLOWED_ERROR_CODES]);
  assert.equal(CONFIRMATORY_ALLOWED_ERROR_CODES.size, REGISTERED_ALLOWED_ERROR_CODES.length);
  assert.equal(CONFIRMATORY_ERROR_CODE_RE.source, REGISTERED_ERROR_CODE_RE_SOURCE);

  // 5) Adapter, writer, and restart scanner agree on valid ENGINE_ERROR vs unregistered 120-char code
  const adaptedLong = adaptConfirmatoryProducerOutcome({
    entry, rawOutcome: { status: 'ERROR', errorCode: long120 },
    packetSha256: PACKET_SHA, slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), fitHash: FIT_HASH,
  });
  assert.equal(adaptedLong.errorCode, 'ENGINE_ERROR');
  assert.ok(serializeCompactCanonical({ ...adaptedLong, recordHash: hash(adaptedLong) }).length <= 748);

  const badErrBody = { ...validEngineErrBody, errorCode: long120 };
  assert.throws(() => validateConfirmatoryOfflineRecordEnvelope(badErrBody), /RECORD_ERROR_CODE_INVALID/);

  const studyDir = fs.mkdtempSync(path.join(SHARED_ROOT, 't7-'));
  const st7 = createConfirmatoryStore({ studyDir, allowCreate: true });
  assert.throws(() => st7.writeOfflineRecord(entry.roleKey, badErrBody), /RECORD_ERROR_CODE_INVALID/);
  const wValid = st7.writeOfflineRecord(entry.roleKey, validEngineErrBody);
  assert.ok(wValid.byteLength <= 748);
  // Matching-hash persisted record with unregistered 120-char code MUST be rejected on restart
  const recPath = path.join(studyDir, 'records', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`);
  fs.writeFileSync(recPath, serializeCompactCanonical({ ...badErrBody, recordHash: hash(badErrBody) }));
  assert.throws(
    () => createConfirmatoryStore({ studyDir, allowCreate: false }).scanAndVerifyPersistedOfflineStore({ expectedRolesMap: EXPECTED_ROLES, expectedPacketSha256: PACKET_SHA }),
    /RECORD_ERROR_CODE_INVALID/
  );

  // 6) Independent byte model reference is frozen and reproduces exact 748 B ERROR / 1074 B SUCCESS maxima
  assert.ok(Object.isFrozen(REGISTERED_ALLOWED_ERROR_CODES));
  const analysis = buildShapeAnalysis(OFFLINE_PLAN);
  assert.equal(analysis.maxAllowedErrorCode, 'PRODUCER_INPUT_HASH_INVALID');
  assert.equal(analysis.maxAllowedErrorCodeBytes, 27);
  assert.equal(analysis.provenMaxErrorBytes, 748);
  assert.equal(analysis.provenMaxSuccessBytes, 1074);
  assert.ok(analysis.worstCaseMarginUnder16384 >= 15310);
});
