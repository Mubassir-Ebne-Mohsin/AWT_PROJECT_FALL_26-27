import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_ALLOWED_ERROR_CODES,
  CONFIRMATORY_VERSION,
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  RULES,
  hash,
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
  serializeCompactCanonical,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs';
import {
  CONFIRMATORY_ENGINE_ADAPTER_VERSION,
  REQUIRED_TIER_FAMILY_KEYS,
  buildConfirmatoryScenario,
  computeCanonicalInputHash,
  createConfirmatoryEnginePredict,
  extractConfirmatoryMetricsFromRaw,
  mapConfirmatoryAdapterErrorCode,
  validateConfirmatoryAdapterRole,
  validateConfirmatoryTierFit,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const PACKET_SHA = 'a'.repeat(64);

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
function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}
function makeFitSeg(family, seg, appBase = 20, stubBase = 5) {
  const unitId = `fit/${family}/${seg}`;
  const hexTag = family === 'C' ? 'c' : 'e';
  const rows = Array.from({ length: 1000 }, (_, i) => {
    const jitter = family === 'V' ? ((i % 7) - 3) * (seg === 1 ? 1.5 : 0.4) : 0;
    const appMs = appBase + jitter;
    const stubMs = stubBase + (i % 5 === 0 && family === 'V' ? 0.5 : 0);
    return makeRow(i, 20000 + i * 200, appMs, stubMs);
  });
  return { unitId, cellId: unitId, phase: 'fit', family, segment: seg, warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [], captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64), rows };
}
function makeRawSummary({ offered = 1500, successes = 1500, failures = 0, unresolved = 0, p50Ms = 25, p95Ms = 50, errorRateRatio = 0, inputHash = 'd'.repeat(64) } = {}) {
  return {
    engineVersion: 'region-lab-regions-v2',
    stage: 'uncalibrated-regional-v2',
    inputHash,
    warmupOfferedRequests: 100,
    summary: {
      offeredRequests: offered,
      successfulRequests: successes,
      failedRequests: failures,
      unresolvedRequests: unresolved,
      attempts: offered,
      failures: { QUEUE_FULL: failures, RATE_LIMITED: 0, DEADLINE: 0, UNAVAILABLE: 0, POOL_QUEUE_FULL: 0, POOL_TIMEOUT: 0, CIRCUIT_OPEN: 0 },
      errorRateRatio,
      latency: { count: successes, meanMs: p50Ms, p50Ms, p95Ms, p99Ms: null },
      verdict: p95Ms === null ? 'indeterminate' : 'pass',
    },
    origins: {},
    operations: {},
    nodes: [],
    extensions: {},
    diagnostics: {},
  };
}
function makeFakeBinding({ adaptFn, estimateFn, simulateFn, verifyFn } = {}) {
  const verify = verifyFn ?? (() => ({ verified: true }));
  const load = rel => {
    if (rel === 'v2/scenario-v2.ts') {
      return {
        adaptRegionalScenarioV2: adaptFn ?? (scenario => ({ input: { seed: scenario.runOptions.seed, baselineRps: scenario.workload.baselineRps, durationSeconds: scenario.workload.durationSeconds, profiles: scenario.profiles } })),
        estimateRegionalEventsV2: estimateFn ?? (() => ({ estimatedEvents: 25000 })),
      };
    }
    if (rel === 'v2/regional-engine-v2.ts') {
      return { simulateRegionalV2: simulateFn ?? (() => makeRawSummary()) };
    }
    throw new Error(`UNEXPECTED_LOAD:${rel}`);
  };
  return { verify, load };
}

let SHARED_ROOT = null;
let TEMPLATE_DIR = null;
let DESIGN = null;
let OFFLINE_PLAN = null;
let EXPECTED_ROLES = null;
let RECEIPT = null;
let H3_RES = null;
let FITS_MAP = null;
let FIT_HASH_MAP = null;
let ABLATION_FIT_HASHES = null;
let ALT_FITS_MAP = null;
let SEGS_C = null;
let SEGS_V = null;

before(() => {
  DESIGN = loadAndVerifyConfirmatoryDesign(REPO_ROOT).design;
  OFFLINE_PLAN = buildConfirmatoryOfflinePlan(DESIGN);
  EXPECTED_ROLES = new Map(OFFLINE_PLAN.batches.flatMap(b => b.records.map(r => [r.roleKey, r])));
  RECEIPT = makeReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
  SEGS_C = [1, 2, 3, 4].map(s => makeFitSeg('C', s, 20, 5));
  SEGS_V = [1, 2, 3, 4].map(s => makeFitSeg('V', s, 20, 5));
  const ablC = buildAblationFits(SEGS_C, 'C');
  const ablV = buildAblationFits(SEGS_V, 'V');
  FITS_MAP = new Map([
    ['fit-1x-seg1|C', ablC.fit1x],
    ['fit-2x-seg1-2|C', ablC.fit2x],
    ['fit-4x-pooled|C', ablC.fit4x],
    ['fit-1x-seg1|V', ablV.fit1x],
    ['fit-2x-seg1-2|V', ablV.fit2x],
    ['fit-4x-pooled|V', ablV.fit4x],
  ]);
  FIT_HASH_MAP = Object.fromEntries([...FITS_MAP.entries()].map(([k, v]) => [k, v.fitHash]));
  ABLATION_FIT_HASHES = {
    'fit-1x-seg1|C': ablC.fit1x.fitHash,
    'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
    'fit-1x-seg1|V': ablV.fit1x.fitHash,
    'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
  };
  const altC = buildAblationFits([1, 2, 3, 4].map(s => makeFitSeg('C', s, 24, 5)), 'C');
  const altV = buildAblationFits([1, 2, 3, 4].map(s => makeFitSeg('V', s, 24, 5)), 'V');
  ALT_FITS_MAP = new Map([
    ['fit-1x-seg1|C', altC.fit1x],
    ['fit-2x-seg1-2|C', altC.fit2x],
    ['fit-4x-pooled|C', altC.fit4x],
    ['fit-1x-seg1|V', altV.fit1x],
    ['fit-2x-seg1-2|V', altV.fit2x],
    ['fit-4x-pooled|V', altV.fit4x],
  ]);

  // Shared 5-batch physical template using disposable test doubles
  SHARED_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r11-tpl-'));
  TEMPLATE_DIR = path.join(SHARED_ROOT, 'phys');
  const pin = createSyntheticProtectedPinFixture({ studyDir: TEMPLATE_DIR });
  const store = createConfirmatoryStore({ studyDir: TEMPLATE_DIR, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
  const phys = buildConfirmatoryPhysicalPlan(DESIGN);
  const segById = new Map([...SEGS_C, ...SEGS_V].map(s => [s.unitId, s]));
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
  const f1 = runConfirmatoryPhysicalBatch({ batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-adp-fit1-0001', completionObserver: obs, isDryRunForTestOnly: true });
  const f2 = runConfirmatoryPhysicalBatch({ batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('fit-1', 'fit-2', f1), priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-adp-fit2-0002', completionObserver: obs, isDryRunForTestOnly: true });
  const admit = verifyAndAdmitRemainingStudyStorage({ store, design: DESIGN, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
  const ho = admit.heldoutPlans.physicalPlan.heldoutUnits;
  const h1 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-1', units: ho.filter(u => u.batchId === 'heldout-1'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('fit-2', 'heldout-1', f2), priorBatchEvidence: priorEv('fit-2', f2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-adp-ho1-00003', completionObserver: obs, isDryRunForTestOnly: true });
  const h2 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-2', units: ho.filter(u => u.batchId === 'heldout-2'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('heldout-1', 'heldout-2', h1), priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-adp-ho2-00004', completionObserver: obs, isDryRunForTestOnly: true });
  H3_RES = runConfirmatoryPhysicalBatch({ batchId: 'heldout-3', units: ho.filter(u => u.batchId === 'heldout-3'), design: DESIGN, packetSha256: PACKET_SHA, receipt: RECEIPT, continuationReceipt: makeCont('heldout-2', 'heldout-3', h2), priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-adp-ho3-00005', completionObserver: obs, isDryRunForTestOnly: true });
});

after(() => {
  if (SHARED_ROOT) fs.rmSync(SHARED_ROOT, { recursive: true, force: true });
});

function cloneTemplate(name) {
  const dst = path.join(SHARED_ROOT, `${name}-${Math.random().toString(16).slice(2, 10)}`);
  fs.cpSync(TEMPLATE_DIR, dst, { recursive: true });
  return dst;
}

test('1. Exact 252-role seed coverage, fit-4x rate anchor, M/D & paired stub parity, and invalid-role rejection', () => {
  assert.equal(CONFIRMATORY_ENGINE_ADAPTER_VERSION, 'RL-SV-CONFIRMATORY-ENGINE-ADAPTER-R1.1');
  const allEntries = OFFLINE_PLAN.batches.flatMap(b => b.records);
  assert.equal(allEntries.length, 252);

  let count4x = 0, countAbl = 0;
  for (const entry of allEntries) {
    const built = buildConfirmatoryScenario({
      entry,
      profileFit: FITS_MAP.get(`${entry.fitTier}|${entry.family}`),
      rateAnchorFit4x: FITS_MAP.get(`fit-4x-pooled|${entry.family}`),
    });
    const anchor = FITS_MAP.get(`fit-4x-pooled|${entry.family}`);
    const expectedRps = (Number(entry.rho) * 1000) / anchor.totalMeanMs;
    assert.equal(built.baselineRps, expectedRps);
    assert.equal(built.scenario.workload.baselineRps, expectedRps);
    assert.equal(built.scenario.workload.durationSeconds, entry.family === 'C' ? 189 : 190);
    assert.equal(built.scenario.workload.warmupSeconds, 20);
    assert.equal(built.scenario.workload.drainSeconds, 5);
    assert.ok(built.scenarioBytes <= RULES.maxInputBytes);
    if (entry.fitTier === 'fit-4x-pooled') count4x++;
    else countAbl++;
  }
  assert.equal(count4x, 180);
  assert.equal(countAbl, 72);

  // Constant-control parity (C/M === C/D) & V/M vs V/D paired stub parity
  const cM = allEntries.find(e => e.fitTier === 'fit-4x-pooled' && e.family === 'C' && e.rho === '0.50' && e.candidate === 'M');
  const cD = allEntries.find(e => e.fitTier === 'fit-4x-pooled' && e.family === 'C' && e.rho === '0.50' && e.candidate === 'D' && e.seed === cM.seed);
  const sCM = buildConfirmatoryScenario({ entry: cM, profileFit: FITS_MAP.get('fit-4x-pooled|C'), rateAnchorFit4x: FITS_MAP.get('fit-4x-pooled|C') });
  const sCD = buildConfirmatoryScenario({ entry: cD, profileFit: FITS_MAP.get('fit-4x-pooled|C'), rateAnchorFit4x: FITS_MAP.get('fit-4x-pooled|C') });
  assert.deepEqual(sCM.scenario.profiles[0].properties.serviceTime, sCD.scenario.profiles[0].properties.serviceTime);
  assert.deepEqual(sCM.scenario.profiles[1].properties, sCD.scenario.profiles[1].properties);

  const vM = allEntries.find(e => e.fitTier === 'fit-4x-pooled' && e.family === 'V' && e.rho === '0.80' && e.candidate === 'M');
  const vD = allEntries.find(e => e.fitTier === 'fit-4x-pooled' && e.family === 'V' && e.rho === '0.80' && e.candidate === 'D' && e.seed === vM.seed);
  const sVM = buildConfirmatoryScenario({ entry: vM, profileFit: FITS_MAP.get('fit-4x-pooled|V'), rateAnchorFit4x: FITS_MAP.get('fit-4x-pooled|V') });
  const sVD = buildConfirmatoryScenario({ entry: vD, profileFit: FITS_MAP.get('fit-4x-pooled|V'), rateAnchorFit4x: FITS_MAP.get('fit-4x-pooled|V') });
  assert.equal(sVM.scenario.profiles[0].properties.serviceTime.kind, 'constant');
  assert.equal(sVD.scenario.profiles[0].properties.serviceTime.kind, 'lognormal');
  assert.deepEqual(sVM.scenario.profiles[1].properties, sVD.scenario.profiles[1].properties);

  // 1x/2x ablation varies ONLY profile serviceTime; arrival rate remains anchored to fit-4x-pooled
  const v1x = allEntries.find(e => e.fitTier === 'fit-1x-seg1' && e.family === 'V' && e.rho === '0.80' && e.candidate === 'D');
  const shifted1x = buildAblationFits([makeFitSeg('V', 1, 25, 5), ...SEGS_V.slice(1)], 'V').fit1x;
  const built1x = buildConfirmatoryScenario({ entry: v1x, profileFit: shifted1x, rateAnchorFit4x: FITS_MAP.get('fit-4x-pooled|V') });
  assert.equal(built1x.baselineRps, (0.8 * 1000) / FITS_MAP.get('fit-4x-pooled|V').totalMeanMs);
  assert.notEqual(built1x.baselineRps, (0.8 * 1000) / shifted1x.totalMeanMs);
  assert.equal(built1x.scenario.profiles[0].properties.serviceTime.meanMs, shifted1x.meanMs);

  // Diagnostic seed rejected on 1x and 2x tiers; unregistered seed rejected on 4x tier
  const diagSeed = REGISTERED_DIAGNOSTIC_SEEDS[0];
  assert.throws(() => validateConfirmatoryAdapterRole({
    fitTier: 'fit-1x-seg1', family: 'V', rho: '0.50', candidate: 'D', seed: diagSeed,
    roleKey: `fit-1x-seg1|V|0.50|D|${diagSeed}`,
    isPrimaryConfirmatory: false, isIn15SeedPanel: false, isAblationExtra: true, diagnosticOnly: true,
  }), /ABLATION_SEED_NOT_PRIMARY/);
  assert.throws(() => validateConfirmatoryAdapterRole({
    fitTier: 'fit-2x-seg1-2', family: 'C', rho: '0.20', candidate: 'M', seed: diagSeed,
    roleKey: `fit-2x-seg1-2|C|0.20|M|${diagSeed}`,
    isPrimaryConfirmatory: false, isIn15SeedPanel: false, isAblationExtra: true, diagnosticOnly: true,
  }), /ABLATION_SEED_NOT_PRIMARY/);
  assert.throws(() => validateConfirmatoryAdapterRole({
    fitTier: 'fit-4x-pooled', family: 'V', rho: '0.50', candidate: 'D', seed: 1234567,
    roleKey: 'fit-4x-pooled|V|0.50|D|1234567',
    isPrimaryConfirmatory: false, isIn15SeedPanel: true, isAblationExtra: false, diagnosticOnly: true,
  }), /SEED_NOT_IN_15_PANEL/);

  // Tampered fitHash, cross-family fit, and wrong tier fit rejected
  const goodFitV = FITS_MAP.get('fit-4x-pooled|V');
  assert.throws(() => validateConfirmatoryTierFit({ ...goodFitV, observedHoldMeanMs: goodFitV.observedHoldMeanMs + 1 }, { expectedFamily: 'V', expectedFitTier: 'fit-4x-pooled' }), /FIT_HASH_MISMATCH/);
  assert.throws(() => validateConfirmatoryTierFit({ ...goodFitV, meanMs: goodFitV.meanMs + 1 }, { expectedFamily: 'V', expectedFitTier: 'fit-4x-pooled' }), /FIT_CV_MISMATCH/);
  assert.throws(() => validateConfirmatoryTierFit(goodFitV, { expectedFamily: 'C', expectedFitTier: 'fit-4x-pooled' }), /FIT_FAMILY_MISMATCH/);
  assert.throws(() => validateConfirmatoryTierFit(FITS_MAP.get('fit-1x-seg1|V'), { expectedFamily: 'V', expectedFitTier: 'fit-4x-pooled' }), /FIT_TIER_MISMATCH/);
});

test('2. Canonical inputHash is key-order invariant, value-sensitive, and overrides non-canonical raw.inputHash', () => {
  const a = { z: 1, nested: { b: 'two', a: [3, 4] }, a: true };
  const b = { a: true, nested: { a: [3, 4], b: 'two' }, z: 1 };
  const c = { a: true, nested: { a: [3, 5], b: 'two' }, z: 1 };
  assert.equal(computeCanonicalInputHash(a), computeCanonicalInputHash(b));
  assert.notEqual(computeCanonicalInputHash(a), computeCanonicalInputHash(c));
  assert.throws(() => computeCanonicalInputHash(null), /ADAPTED_INPUT_NOT_OBJECT/);

  const entry = OFFLINE_PLAN.batches[0].records[0];
  let orderFlip = false;
  const nonCanonicalEngineHash = 'f'.repeat(64);
  const predict = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({
      adaptFn: scenario => {
        orderFlip = !orderFlip;
        return {
          input: orderFlip
            ? { seed: scenario.runOptions.seed, alpha: 1, nested: { y: 2, x: 1 } }
            : { nested: { x: 1, y: 2 }, alpha: 1, seed: scenario.runOptions.seed },
        };
      },
      simulateFn: () => makeRawSummary({ inputHash: nonCanonicalEngineHash }),
    }),
    fitsByTierFamily: FITS_MAP,
    clock: makeClock(),
  });
  const r1 = predict(entry);
  const r2 = predict(entry);
  assert.equal(r1.status, 'SUCCESS');
  assert.equal(r2.status, 'SUCCESS');
  assert.equal(r1.inputHash, r2.inputHash);
  assert.notEqual(r1.inputHash, nonCanonicalEngineHash);
  assert.equal(r1.inputHash, hash({ alpha: 1, nested: { x: 1, y: 2 }, seed: entry.seed }));
});

test('3. Missing latency values (p95Ms: null / 0 offered) keep PRODUCER_METRICS_INVALID and retain bounded failed records', () => {
  const rawLowSucc = makeRawSummary({ offered: 1500, successes: 500, failures: 1000, p50Ms: 30, p95Ms: null, errorRateRatio: 1000 / 1500 });
  const rawLowSuccZeroP50 = makeRawSummary({ offered: 1500, successes: 500, failures: 1000, p50Ms: 0, p95Ms: null, errorRateRatio: 1000 / 1500 });
  const rawZeroOff = makeRawSummary({ offered: 0, successes: 0, failures: 0, p50Ms: null, p95Ms: null, errorRateRatio: null });
  assert.throws(() => extractConfirmatoryMetricsFromRaw(rawLowSucc, 190000, 'low'), /PRODUCER_METRICS_INVALID/);
  assert.throws(() => extractConfirmatoryMetricsFromRaw(rawLowSuccZeroP50, 190000, 'low-zero-p50'), /PRODUCER_METRICS_INVALID/);
  assert.throws(() => extractConfirmatoryMetricsFromRaw(rawZeroOff, 190000, 'zero'), /PRODUCER_METRICS_INVALID/);

  const predict = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({
      simulateFn: input => (input.seed === REGISTERED_PRIMARY_SEEDS[0] ? rawLowSucc : rawZeroOff),
    }),
    fitsByTierFamily: FITS_MAP,
    clock: makeClock(),
  });
  const studyDir = cloneTemplate('t3-null');
  const st = createConfirmatoryStore({ studyDir, allowCreate: false });
  const clk = makeClock();
  let n = 0;
  const wrappedPredict = entry => {
    n++;
    if (n === 3) clk.advance(250000);
    return predict(entry);
  };
  const off1 = runConfirmatoryOfflineSlot({
    slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
    store: st, enginePredict: wrappedPredict,
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'),
    lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    clock: clk, invocationId: 'inv-adp-t3-0001', completionObserver: createSyntheticTestObserver(clk), isDryRunForTestOnly: true,
  });
  assert.equal(off1.status, 'VERIFIED_COMPLETED');
  assert.equal(off1.persistedTotalCount, 3);
  assert.equal(off1.persistedErrorCount, 3);
  assert.equal(off1.unresolvedInterruptedCount, 0);
  for (let i = 0; i < 3; i++) {
    const rk = OFFLINE_PLAN.batches[0].records[i].roleKey;
    const fp = path.join(studyDir, 'records', `${hash({ roleKey: rk }).slice(0, 24)}.json`);
    const bytes = fs.statSync(fp).size;
    const rec = JSON.parse(fs.readFileSync(fp, 'utf8'));
    assert.equal(rec.status, 'ERROR');
    assert.equal(rec.metrics, null);
    assert.equal(rec.errorCode, 'PRODUCER_METRICS_INVALID');
    assert.ok(bytes <= 748);
  }
});

test('4. Engine limits, pre/post binding.verify(), root conservation, and bounded FoundationError mapping', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];

  // Pre- and post-binding.verify() failures
  const preFail = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ verifyFn: () => { throw Object.assign(new Error('PROTECTED_SOURCE_CHANGED'), { code: 'PROTECTED_SOURCE_CHANGED' }); } }),
    fitsByTierFamily: FITS_MAP,
  })(entry);
  assert.deepEqual(preFail, { status: 'ERROR', errorCode: 'ENGINE_EXCEPTION_THROWN' });

  let vCount = 0;
  const postFail = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ verifyFn: () => { vCount++; if (vCount === 2) throw new Error('MID_RUN_TAMPER'); } }),
    fitsByTierFamily: FITS_MAP,
  })(entry);
  assert.equal(vCount, 2);
  assert.deepEqual(postFail, { status: 'ERROR', errorCode: 'ENGINE_EXCEPTION_THROWN' });

  // SCENARIO_BYTES > maxInputBytes rejected before load()
  let loadCalls = 0;
  const overInput = createConfirmatoryEnginePredict({
    binding: { verify: () => {}, load: () => { loadCalls++; throw new Error('SHOULD_NOT_LOAD'); } },
    fitsByTierFamily: FITS_MAP,
    maxInputBytes: 100,
  })(entry);
  assert.equal(loadCalls, 0);
  assert.deepEqual(overInput, { status: 'ERROR', errorCode: 'SCENARIO_BUILD_ERROR' });

  // estimateRegionalEventsV2 > maxEngineEvents rejects with 0 simulateRegionalV2 calls
  let simCalls = 0;
  const overEvents = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({
      estimateFn: () => ({ estimatedEvents: RULES.maxEngineEvents + 1 }),
      simulateFn: () => { simCalls++; return makeRawSummary(); },
    }),
    fitsByTierFamily: FITS_MAP,
  })(entry);
  assert.equal(simCalls, 0);
  assert.deepEqual(overEvents, { status: 'ERROR', errorCode: 'ENGINE_EVENT_LIMIT' });

  // Wall deadline exceeded & backward clock
  const clkWall = makeClock(1000);
  const overWall = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => { clkWall.advance(RULES.maxEngineWallMs + 1); return makeRawSummary(); } }),
    fitsByTierFamily: FITS_MAP,
    clock: clkWall,
  })(entry);
  assert.deepEqual(overWall, { status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' });

  const clkBack = makeClock(10000);
  const backClock = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => { clkBack.advance(-1); return makeRawSummary(); } }),
    fitsByTierFamily: FITS_MAP,
    clock: clkBack,
  })(entry);
  assert.deepEqual(backClock, { status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' });

  // rawBytes > maxResultBytes
  const overResult = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => ({ ...makeRawSummary(), pad: 'x'.repeat(RULES.maxResultBytes + 1) }) }),
    fitsByTierFamily: FITS_MAP,
  })(entry);
  assert.deepEqual(overResult, { status: 'ERROR', errorCode: 'ENGINE_RESULT_BYTES' });

  // Root conservation violated
  const badCons = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => makeRawSummary({ offered: 1500, successes: 1499, failures: 0, unresolved: 0 }) }),
    fitsByTierFamily: FITS_MAP,
  })(entry);
  assert.deepEqual(badCons, { status: 'ERROR', errorCode: 'PRODUCER_METRICS_INVALID' });

  // All 6 FoundationError codes + 17,000-char secret exception map onto immutable 13-code allowlist
  const expectedMap = {
    DEADLINE_EXCEEDED: 'ENGINE_WALL_EXCEEDED',
    CANCELLED: 'ENGINE_TIMEOUT',
    BUDGET_EXCEEDED: 'ENGINE_EVENT_LIMIT',
    INVALID_INPUT: 'ADAPTATION_ERROR',
    UNSUPPORTED_CAPABILITY: 'ADAPTATION_ERROR',
    NUMERICAL_ERROR: 'ENGINE_ERROR',
  };
  for (const [fCode, mapped] of Object.entries(expectedMap)) {
    const out = mapConfirmatoryAdapterErrorCode(Object.assign(new Error('SECRET=' + 'E'.repeat(17000)), { code: fCode }));
    assert.equal(out, mapped);
    assert.equal(CONFIRMATORY_ALLOWED_ERROR_CODES.has(out), true);
  }
  const secretErr = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => { throw new Error('SECRET_KEY=abc ' + 'E'.repeat(17000)); } }),
    fitsByTierFamily: FITS_MAP,
  })(entry);
  assert.deepEqual(secretErr, { status: 'ERROR', errorCode: 'ENGINE_EXCEPTION_THROWN' });
});

test('5. End-to-end 2-slot synthetic P13 offline lifecycle with adapter double reaches 252/252 within schema bounds', () => {
  const studyDir = cloneTemplate('t5-e2e');
  const clk1 = makeClock();
  let callNum = 0;
  const makeAdapter = clk => {
    const inner = createConfirmatoryEnginePredict({
      binding: makeFakeBinding({
        simulateFn: () => {
          callNum++;
          if (callNum === 10) return makeRawSummary({ offered: 1500, successes: 500, failures: 1000, p50Ms: 25, p95Ms: null, errorRateRatio: 1000 / 1500 });
          if (callNum === 20) throw Object.assign(new Error('SECRET_DEADLINE'), { code: 'DEADLINE_EXCEEDED' });
          if (callNum === 30) throw Object.assign(new Error('SECRET_BUDGET'), { code: 'BUDGET_EXCEEDED' });
          return makeRawSummary({ offered: 1500, successes: 1500, failures: 0, p50Ms: 25, p95Ms: 50, errorRateRatio: 0 });
        },
      }),
      fitsByTierFamily: FITS_MAP,
      clock: clk,
    });
    return entry => {
      const out = inner(entry);
      if (callNum === 120) clk.advance(230000);
      return out;
    };
  };

  const off1 = runConfirmatoryOfflineSlot({
    slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
    store: createConfirmatoryStore({ studyDir, allowCreate: false }),
    enginePredict: makeAdapter(clk1),
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'),
    lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    clock: clk1, invocationId: 'inv-adp-t5-off1', completionObserver: createSyntheticTestObserver(clk1), isDryRunForTestOnly: true,
  });
  assert.equal(off1.status, 'VERIFIED_COMPLETED');
  assert.equal(off1.persistedTotalCount, 120);
  assert.equal(off1.persistedErrorCount, 3);

  const clk2 = makeClock(500000);
  const off2 = runConfirmatoryOfflineSlot({
    slotId: 'offline-2', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    continuationReceipt: makeCont('offline-1', 'offline-2', off1), priorBatchEvidence: priorEv('offline-1', off1),
    store: createConfirmatoryStore({ studyDir, allowCreate: false }),
    enginePredict: makeAdapter(clk2),
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'),
    lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    clock: clk2, invocationId: 'inv-adp-t5-off2', completionObserver: createSyntheticTestObserver(clk2), isDryRunForTestOnly: true,
  });
  assert.equal(off2.status, 'VERIFIED_COMPLETED');
  assert.equal(off2.persistedTotalCount, 252);
  assert.equal(off2.persistedSuccessCount, 249);
  assert.equal(off2.persistedErrorCount, 3);
  assert.equal(off2.all252OutcomesRetained, true);
  assert.equal(fs.existsSync(path.join(studyDir, 'study.lock.json')), false);

  const reopened = createConfirmatoryStore({ studyDir, allowCreate: false }).scanAndVerifyPersistedOfflineStore({
    expectedRolesMap: EXPECTED_ROLES, expectedPacketSha256: PACKET_SHA, expectedFitHashByTierFamily: FIT_HASH_MAP, allowedSlotIds: ['offline-1', 'offline-2'],
  });
  assert.equal(reopened.persistedTotalCount, 252);
  for (const [, rec] of reopened.retainedByRoleKey.entries()) {
    const fp = path.join(studyDir, 'records', rec.filename);
    const sz = fs.statSync(fp).size;
    assert.ok(rec.status === 'SUCCESS' ? sz <= 1074 : sz <= 748);
    assert.equal(rec.fitHash, FIT_HASH_MAP[`${rec.fitTier}|${rec.family}`]);
  }
});

test('6. Runner & adapter bind exact verified fits before attempt consumption and dispatch (zero engine calls on mismatch)', () => {
  const entry4xC = OFFLINE_PLAN.batches[0].records[0];
  const entry1xV = OFFLINE_PLAN.batches.flatMap(b => b.records).find(e => e.fitTier === 'fit-1x-seg1' && e.family === 'V');

  const makeGoodAdapter = (fitsMap, counterRef) => createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => { counterRef.calls++; return makeRawSummary(); } }),
    fitsByTierFamily: fitsMap,
    clock: makeClock(),
  });

  const runPreflightCase = (label, { lockedFitC, lockedFitV, ablationFitHashes, fitsMap, expectErr }) => {
    const studyDir = cloneTemplate(`t6-${label}`);
    const counter = { calls: 0 };
    const clk = makeClock();
    const res = runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
      lockedFitC, lockedFitV, ablationFitHashes,
      continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
      store: createConfirmatoryStore({ studyDir, allowCreate: false }),
      enginePredict: makeGoodAdapter(fitsMap, counter),
      clock: clk, invocationId: `inv-t6-${label.slice(0, 12)}`, completionObserver: createSyntheticTestObserver(clk), isDryRunForTestOnly: true,
    });
    assert.equal(res.status, 'REJECTED_PREFLIGHT', `${label}: expected REJECTED_PREFLIGHT`);
    assert.equal(res.attemptConsumed, false, `${label}: attempt must NOT be consumed`);
    assert.equal(counter.calls, 0, `${label}: engine must NOT be called`);
    assert.match(res.error, expectErr, `${label}: unexpected error ${res.error}`);
  };

  // 1) Pooled-key override in ablationFitHashes rejected before attempt
  runPreflightCase('pooled-override', {
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: { ...ABLATION_FIT_HASHES, 'fit-4x-pooled|C': ALT_FITS_MAP.get('fit-4x-pooled|C').fitHash },
    fitsMap: FITS_MAP, expectErr: /ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN/,
  });

  // 2) Unknown key in ablationFitHashes rejected
  runPreflightCase('unknown-key', {
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: { ...ABLATION_FIT_HASHES, 'fit-9x-bogus|C': 'a'.repeat(64) },
    fitsMap: FITS_MAP, expectErr: /ABLATION_FIT_KEY_UNKNOWN/,
  });

  // 3) Missing runner fit rejected
  runPreflightCase('missing-runner-fit', {
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: { 'fit-1x-seg1|C': ABLATION_FIT_HASHES['fit-1x-seg1|C'], 'fit-2x-seg1-2|C': ABLATION_FIT_HASHES['fit-2x-seg1-2|C'], 'fit-1x-seg1|V': ABLATION_FIT_HASHES['fit-1x-seg1|V'] },
    fitsMap: FITS_MAP, expectErr: /PREFLIGHT_RUNNER_FIT_MISSING:fit-2x-seg1-2\|V/,
  });

  // 4) Missing adapter fit rejected
  const missingAdapterMap = new Map(FITS_MAP);
  missingAdapterMap.delete('fit-1x-seg1|V');
  runPreflightCase('missing-adapter-fit', {
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    fitsMap: missingAdapterMap, expectErr: /PREFLIGHT_ADAPTER_FIT_MISSING:fit-1x-seg1\|V/,
  });

  // 5) Valid-but-different adapter profile fit rejected
  const altProfileMap = new Map(FITS_MAP);
  altProfileMap.set('fit-1x-seg1|V', ALT_FITS_MAP.get('fit-1x-seg1|V'));
  runPreflightCase('diff-adapter-profile', {
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    fitsMap: altProfileMap, expectErr: /PREFLIGHT_ADAPTER_FIT_MISMATCH:fit-1x-seg1\|V/,
  });

  // 6) Valid-but-different adapter pooled rate-anchor fit rejected
  const altAnchorMap = new Map(FITS_MAP);
  altAnchorMap.set('fit-4x-pooled|C', ALT_FITS_MAP.get('fit-4x-pooled|C'));
  runPreflightCase('diff-adapter-anchor', {
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    fitsMap: altAnchorMap, expectErr: /PREFLIGHT_ADAPTER_FIT_MISMATCH:fit-4x-pooled\|C/,
  });

  // 7) Valid-but-different runner fit vs disk rejected
  runPreflightCase('diff-runner-disk', {
    lockedFitC: ALT_FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'),
    ablationFitHashes: ABLATION_FIT_HASHES,
    fitsMap: FITS_MAP, expectErr: /PREFLIGHT_RUNNER_FIT_DISK_MISMATCH:fit-4x-pooled\|C/,
  });

  // 8) Direct per-dispatch mismatch checks (profile & rate anchor) AND caller Map mutation immunity
  const mutableFits = new Map(FITS_MAP);
  let directSimCalls = 0;
  const directAdapter = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({ simulateFn: () => { directSimCalls++; return makeRawSummary(); } }),
    fitsByTierFamily: mutableFits,
    clock: makeClock(),
  });
  // Mutating caller's Map after construction MUST have zero effect
  mutableFits.set('fit-4x-pooled|C', ALT_FITS_MAP.get('fit-4x-pooled|C'));
  assert.equal(directAdapter.getFitBinding().fitHashesByTierFamily['fit-4x-pooled|C'], FIT_HASH_MAP['fit-4x-pooled|C']);
  assert.deepEqual(directAdapter(entry1xV, { expectedProfileFitHash: ALT_FITS_MAP.get('fit-1x-seg1|V').fitHash, expectedRateAnchorFitHash: FIT_HASH_MAP['fit-4x-pooled|V'] }), { status: 'ERROR', errorCode: 'FIT_VALIDATION_ERROR' });
  assert.deepEqual(directAdapter(entry1xV, { expectedProfileFitHash: FIT_HASH_MAP['fit-1x-seg1|V'], expectedRateAnchorFitHash: ALT_FITS_MAP.get('fit-4x-pooled|V').fitHash }), { status: 'ERROR', errorCode: 'FIT_VALIDATION_ERROR' });
  assert.equal(directSimCalls, 0);
  const okDirect = directAdapter(entry4xC, { expectedProfileFitHash: FIT_HASH_MAP['fit-4x-pooled|C'], expectedRateAnchorFitHash: FIT_HASH_MAP['fit-4x-pooled|C'] });
  assert.equal(okDirect.status, 'SUCCESS');
  assert.equal(okDirect.profileFitHash, FIT_HASH_MAP['fit-4x-pooled|C']);
  assert.equal(okDirect.rateAnchorFitHash, FIT_HASH_MAP['fit-4x-pooled|C']);
  assert.equal(directSimCalls, 1);

  // 9) Post-outcome forged profileFitHash NEVER persists as SUCCESS
  const forgeDir = cloneTemplate('t6-forge');
  const clkF = makeClock();
  let fCalls = 0;
  const forgedPredict = () => {
    fCalls++;
    if (fCalls === 2) clkF.advance(250000);
    return { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: { errorRate: 0, failures: 0, offered: 1500, p50Ms: 25, p95Ms: 50, successes: 1500, throughputRps: 8, unresolved: 0 }, profileFitHash: ALT_FITS_MAP.get('fit-4x-pooled|C').fitHash, rateAnchorFitHash: FIT_HASH_MAP['fit-4x-pooled|C'] };
  };
  const forgeRes = runConfirmatoryOfflineSlot({
    slotId: 'offline-1', offlinePlan: OFFLINE_PLAN, packetSha256: PACKET_SHA, receipt: RECEIPT,
    lockedFitC: FITS_MAP.get('fit-4x-pooled|C'), lockedFitV: FITS_MAP.get('fit-4x-pooled|V'), ablationFitHashes: ABLATION_FIT_HASHES,
    continuationReceipt: makeCont('heldout-3', 'offline-1', H3_RES), priorBatchEvidence: priorEv('heldout-3', H3_RES),
    store: createConfirmatoryStore({ studyDir: forgeDir, allowCreate: false }),
    enginePredict: forgedPredict, clock: clkF, invocationId: 'inv-t6-forge-01', completionObserver: createSyntheticTestObserver(clkF), isDryRunForTestOnly: true,
  });
  assert.equal(forgeRes.persistedSuccessCount, 0);
  assert.equal(forgeRes.persistedErrorCount, forgeRes.persistedTotalCount);
});

test('7. Final binding.verify() runs on every engine exit, overrides SUCCESS on failure, and rejects invalid limit overrides', () => {
  const entry = OFFLINE_PLAN.batches[0].records[0];

  // Final binding.verify() MUST run on ALL 6 exits (verifyCalls === 2)
  const circular = makeRawSummary();
  circular.self = circular;
  const exitCases = [
    ['success', () => makeRawSummary(), 'SUCCESS', null],
    ['engine_throw', () => { throw Object.assign(new Error('SECRET'), { code: 'NUMERICAL_ERROR' }); }, 'ERROR', 'ENGINE_ERROR'],
    ['wall_overrun', clk => { clk.advance(RULES.maxEngineWallMs + 1); return makeRawSummary(); }, 'ERROR', 'ENGINE_WALL_EXCEEDED'],
    ['backward_clock', clk => { clk.advance(-1); return makeRawSummary(); }, 'ERROR', 'ENGINE_WALL_EXCEEDED'],
    ['oversized_result', () => ({ ...makeRawSummary(), pad: 'x'.repeat(RULES.maxResultBytes + 1) }), 'ERROR', 'ENGINE_RESULT_BYTES'],
    ['serialization_bigint', () => ({ ...makeRawSummary(), bad: 1n }), 'ERROR', 'ENGINE_EXCEPTION_THROWN'],
    ['serialization_circular', () => circular, 'ERROR', 'ENGINE_EXCEPTION_THROWN'],
    ['serialization_throwing_tojson', () => ({ toJSON() { throw new Error('TOJSON_BOOM'); } }), 'ERROR', 'ENGINE_EXCEPTION_THROWN'],
  ];
  for (const [label, simFn, expStatus, expCode] of exitCases) {
    let vc = 0;
    const clk = makeClock(10000);
    const out = createConfirmatoryEnginePredict({
      binding: makeFakeBinding({ verifyFn: () => { vc++; }, simulateFn: () => simFn(clk) }),
      fitsByTierFamily: FITS_MAP,
      clock: clk,
    })(entry);
    assert.equal(vc, 2, `${label}: expected final binding.verify() (verifyCalls=2), got ${vc}`);
    assert.equal(out.status, expStatus, `${label}: status mismatch`);
    if (expCode != null) assert.equal(out.errorCode, expCode, `${label}: errorCode mismatch`);
  }

  // Final binding.verify() failure MUST take precedence over a valid SUCCESS outcome
  let vcOver = 0;
  const verifyOverride = createConfirmatoryEnginePredict({
    binding: makeFakeBinding({
      verifyFn: () => { vcOver++; if (vcOver === 2) throw new Error('TAMPERED_DURING_RUN'); },
      simulateFn: () => makeRawSummary(),
    }),
    fitsByTierFamily: FITS_MAP,
    clock: makeClock(),
  })(entry);
  assert.equal(vcOver, 2);
  assert.deepEqual(verifyOverride, { status: 'ERROR', errorCode: 'ENGINE_EXCEPTION_THROWN' });

  // Invalid limit overrides rejected in BOTH buildConfirmatoryScenario and createConfirmatoryEnginePredict
  const ceilings = {
    maxInputBytes: RULES.maxInputBytes,
    maxEngineEvents: RULES.maxEngineEvents,
    maxEngineWallMs: RULES.maxEngineWallMs,
    maxResultBytes: RULES.maxResultBytes,
  };
  for (const [name, ceiling] of Object.entries(ceilings)) {
    for (const badVal of [NaN, Infinity, -Infinity, 0, -1, 1.5, ceiling + 1, String(ceiling)]) {
      assert.throws(
        () => createConfirmatoryEnginePredict({ binding: makeFakeBinding(), fitsByTierFamily: FITS_MAP, [name]: badVal }),
        /LIMIT_OVERRIDE_INVALID/,
        `${name}=${String(badVal)} must reject`
      );
    }
    // Stricter positive integer test limit MUST still pass
    assert.doesNotThrow(() => createConfirmatoryEnginePredict({ binding: makeFakeBinding(), fitsByTierFamily: FITS_MAP, [name]: 1 }));
  }
  for (const badVal of [NaN, Infinity, -Infinity, 0, -1, 1.5, RULES.maxInputBytes + 1]) {
    assert.throws(
      () => buildConfirmatoryScenario({ entry, profileFit: FITS_MAP.get('fit-4x-pooled|C'), rateAnchorFit4x: FITS_MAP.get('fit-4x-pooled|C'), maxInputBytes: badVal }),
      /LIMIT_OVERRIDE_INVALID/
    );
  }
});
