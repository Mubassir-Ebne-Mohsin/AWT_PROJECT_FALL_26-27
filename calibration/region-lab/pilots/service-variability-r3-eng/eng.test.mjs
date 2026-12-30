import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  VERSION, R2_VERSION, R2_RULES_SHA256, RULES, ENG_BOUNDS,
  hash, validateEngPlan, validateHandshake,
} from './eng-contract.mjs';
import { ENG_CASE_ORDER, ENG_SEED_TABLE, makeEngPlan, verifyGeneratedEngPlan } from './eng-plan.mjs';
import { createWorkerCore, replaySyntheticEng, buildHandshakeReply } from './fixture-worker.mjs';
import {
  collectEngCase, decodeRows, syntheticEngMonitoring,
  syntheticHandshake, syntheticCleanupProof,
} from './collector.mjs';
import { runEngineeringScreen } from './driver.mjs';
import {
  verifyProtectedBaseline, verifyPacketStructure, verifyPacketAndReceipt,
  verifyEngineeringBundle, verifyCampaignBundle,
} from './verifier.mjs';
import { CELL_ORDER, PREDICTION_SEEDS, makePlan } from '../service-variability-r2/plan.mjs';
import { collectSynthetic, syntheticMonitoring } from '../service-variability-r2/collector.mjs';
import { replaySynthetic } from '../service-variability-r2/reference.mjs';
import { fitService } from '../service-variability-r2/analysis.mjs';
import { predict } from '../service-variability-r2/adapter.mjs';
import { createBinding } from '../service-variability-r2/binding.mjs';
import { RULES as R2_RULES } from '../service-variability-r2/contract.mjs';

const copy = v => structuredClone(v);
const reseal = (obj, key) => { const c = copy(obj); delete c[key]; return { ...c, [key]: hash(c) }; };

const engPlans = Object.fromEntries(ENG_CASE_ORDER.map(id => [id, makeEngPlan(id)]));
const baselineInfo = verifyProtectedBaseline();

function miniPlan(arrivals) {
  const { planHash, ...body } = copy(engPlans['eng/V/low']);
  void planHash;
  const roots = arrivals.map((r, id) => ({ id, scheduledMs: r[0], targetMs: r[1], stubTargetMs: r[2] ?? 5 }));
  return validateEngPlan({ ...body, arrivals: roots, planHash: hash({ ...body, arrivals: roots }) });
}

function makeEngCapture(caseId, opts = {}) {
  const plan = engPlans[caseId];
  const raw = replaySyntheticEng(plan, { dispatchLagMs: opts.dispatchLagMs ?? 0 });
  const mon = opts.monitoring ?? syntheticEngMonitoring(plan);
  const hs = opts.handshake ?? syntheticHandshake();
  const cleanup = opts.cleanupProof ?? syntheticCleanupProof();
  return collectEngCase(plan, raw, mon, { handshake: hs, cleanupProof: cleanup, allowedMode: 'SYNTHETIC' });
}

function makeValidEngBundle(runId = 'eng-run-1', packetSha256 = 'a'.repeat(64)) {
  const cases = ENG_CASE_ORDER.map(caseId => ({
    caseId,
    runId,
    packetSha256,
    capture: makeEngCapture(caseId),
  }));
  return {
    format: 'RL_SV_ENG_BUNDLE_R3',
    version: VERSION,
    rulesSha256: R2_RULES_SHA256,
    runId,
    packetSha256,
    status: {
      engineeringValid: true,
      numericalAccepted: false,
      releaseAccepted: false,
      productionCalibrated: false,
    },
    cases,
  };
}

function makeDriverDeps(overrides = {}) {
  const packetSha256 = 'b'.repeat(64);
  const packet = {
    format: 'RL_SV_ENG_PACKET_R3',
    version: VERSION,
    rulesSha256: R2_RULES_SHA256,
    rules: RULES,
    baselineHash: baselineInfo.baselineHash,
    caseOrder: [...ENG_CASE_ORDER],
    cases: ENG_CASE_ORDER.map(caseId => ({ caseId, planHash: engPlans[caseId].planHash })),
  };
  const receipt = {
    format: 'RL_SV_ENG_RECEIPT_R3',
    version: VERSION,
    packetId: 'eng-pkt-test',
    packetSha256,
    baselineHash: baselineInfo.baselineHash,
    rulesSha256: R2_RULES_SHA256,
    authorized: true,
    physicalExecutionAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    authorizedAt: '2026-12-25T00:00:00.000Z',
    authorizedBy: 'test-owner',
  };
  let consumed = false;
  let ledgerRecord = null;
  const savedCases = new Map();
  let savedSummary = null;
  return {
    packet,
    packetSha256,
    receipt,
    baselineHash: baselineInfo.baselineHash,
    runId: 'eng-test-run-01',
    mode: 'SYNTHETIC',
    prelaunchProbe: async () => ({ availableMiB: 4096, logicalCpus: 12, acOnline: true }),
    ledgerStore: {
      exists: () => consumed,
      createExclusive: async rec => { if (consumed) throw new Error('ATTEMPT_ALREADY_CONSUMED'); consumed = true; ledgerRecord = rec; },
      get: () => ledgerRecord,
    },
    caseExecutor: async plan => ({
      capture: replaySyntheticEng(plan),
      monitoring: syntheticEngMonitoring(plan),
      handshake: syntheticHandshake(),
      cleanupProof: syntheticCleanupProof(),
    }),
    artifactStore: {
      saveCase: async (id, data) => { savedCases.set(id, data); },
      saveSummary: async s => { savedSummary = s; },
      savedCases,
      getSummary: () => savedSummary,
    },
    clock: { nowMs: () => 0, isoNow: () => '2026-12-25T00:00:00.000Z' },
    ...overrides,
  };
}

let cachedCampaignBundle = null;
function getValidCampaignBundle() {
  if (cachedCampaignBundle) return copy(cachedCampaignBundle);
  const binding = createBinding();
  const fits = {};
  for (const family of ['C', 'V']) {
    const plan = makePlan(`fit/${family}`);
    const capture = collectSynthetic(plan, replaySynthetic(plan), syntheticMonitoring(plan));
    const fit = fitService(plan, capture);
    fits[family] = { plan, capture, fit };
  }
  const runId = 'campaign-offline-r3-1';
  const cells = [];
  for (const cellId of CELL_ORDER.slice(2)) {
    const family = cellId.split('/')[1];
    const fit = fits[family].fit;
    const plan = makePlan(cellId, fit);
    const capture = collectSynthetic(plan, replaySynthetic(plan), syntheticMonitoring(plan));
    const predictions = { M: [], D: [] };
    for (const candidate of ['M', 'D']) {
      for (const seed of PREDICTION_SEEDS) {
        predictions[candidate].push(predict(binding, plan, fit, candidate, seed));
      }
    }
    cells.push({ cellId, runId, plan, capture, predictions });
  }
  cachedCampaignBundle = {
    format: 'RL_SV_CAMPAIGN_BUNDLE_R3',
    version: R2_VERSION,
    rulesSha256: R2_RULES_SHA256,
    baselineHash: binding.identity.baselineHash,
    provenance: 'SYNTHETIC_OFFLINE',
    runId,
    engineeringValid: true,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
    fits,
    cells,
  };
  return copy(cachedCampaignBundle);
}

// ---------------------------------------------------------------------------
// 1. Preservation, rules, plans, and stream isolation
// ---------------------------------------------------------------------------

test('protects all 172 baseline files and both frozen Win32 helpers with zero drift', () => {
  assert.equal(baselineInfo.verified, true);
  assert.equal(baselineInfo.files, 172);
  assert.equal(baselineInfo.nativeHelpers, 2);
});

test('all 27 R3 rule values match frozen R2 rules verbatim', () => {
  assert.equal(Object.keys(RULES).length, 27);
  assert.equal(hash(RULES), R2_RULES_SHA256);
  assert.equal(hash(RULES), hash(R2_RULES));
  assert.equal(RULES.minAvailableBeforeMiB, 2048);
  assert.equal(RULES.minAvailableDuringMiB, 1536);
});

test('4 fixed-order engineering plans have disjoint streams and zero production RNG imports', () => {
  assert.deepEqual(ENG_CASE_ORDER, ['eng/C/low', 'eng/V/low', 'eng/V/stress', 'eng/V/deadline']);
  assert.equal(new Set(Object.values(ENG_SEED_TABLE)).size, 4);
  for (const id of ENG_CASE_ORDER) {
    assert.equal(verifyGeneratedEngPlan(engPlans[id]).planHash, engPlans[id].planHash);
  }
  const tampered = copy(engPlans['eng/C/low']);
  tampered.arrivals[0].scheduledMs += 0.05;
  assert.throws(() => verifyGeneratedEngPlan(reseal(tampered, 'planHash')), /PLAN_STREAM_CHANGED/);
  for (const f of ['eng-plan.mjs', 'fixture-worker.mjs']) {
    assert(!fs.readFileSync(new URL(f, import.meta.url), 'utf8').includes('@/modules/'));
  }
});

// ---------------------------------------------------------------------------
// 2. Clocks, handshake, early/late timers, and slot/deadline semantics
// ---------------------------------------------------------------------------

test('handshake clock mapping validates monotonicity, RTT cap, and offset arithmetic', () => {
  const hs = syntheticHandshake();
  assert.equal(validateHandshake(hs).rttNs, 2_000_000);
  const reply = buildHandshakeReply(5_000_000_000n, 5_011_000_000n, { parentOriginNs: '1000000000', handshakeStartParentNs: '1010000000' });
  assert.equal(reply.type, 'handshake_ack');
  assert.throws(() => validateHandshake({ ...hs, handshakeEndParentNs: '1009999999', rttNs: 0 }), /HANDSHAKE_CLOCK_REGRESSION/);
  assert.throws(() => validateHandshake({ ...hs, handshakeEndParentNs: '1065000000', rttNs: 55_000_000 }), /HANDSHAKE_RTT_BOUNDS|too_big|50000000/);
  assert.throws(() => validateHandshake({ ...hs, clockOffsetNs: '123' }), /HANDSHAKE_OFFSET_MISMATCH/);
});

test('early wakeup rearms instead of dispatching early; backward clock throws CLOCK_REGRESSION', () => {
  let now = 0;
  const q = [];
  const core = createWorkerCore(miniPlan([[100, 20]]), { now: () => now, schedule: (at, priority, fn) => q.push({ at, priority, fn }) });
  now = 99;
  q[0].fn();
  assert.equal(q.length, 2);
  now = 100;
  q[1].fn();
  assert(q.some(e => e.at === 120));
  assert.throws(() => core.stop(), /EARLY_CAPTURE_STOP/);

  let backNow = 100;
  const q2 = [];
  createWorkerCore(miniPlan([[100, 20]]), { now: () => backNow, schedule: (at, priority, fn) => q2.push({ at, priority, fn }) });
  q2[0].fn();
  backNow = 99;
  assert.throws(() => q2.find(e => e.at === 120).fn(), /CLOCK_REGRESSION/);
});

test('timeout occupancy preserves both app and stub processing slots without duplicate terminals', () => {
  // App timeout while processing retains app slot until serviceEndMs.
  const p = miniPlan([...Array.from({ length: 13 }, (_, i) => [i / 10, 200]), [2100, 20]]);
  const r = replaySyntheticEng(p);
  const timedApp = r.rows.find(x => x.outcome === 'DEADLINE' && x.serviceStartMs !== null);
  assert(timedApp && timedApp.serviceEndMs > timedApp.terminalMs);
  assert(r.rows.some(x => x.outcome === 'DEADLINE' && x.serviceStartMs === null));
  assert(r.rows.at(-1).serviceStartMs >= timedApp.serviceEndMs);
  assert.equal(r.remainingBusy, false);

  // Stub timeout while stub processing (all targets within [1, 200] ms):
  // Roots 0..8 each take 200 app + 5 stub = 205 ms (finishing at 1845 ms).
  // Root 9 (scheduled 10 ms, deadline 2010 ms) starts app at 1845 ms (100 ms -> 1945 ms),
  // starts stub at 1945 ms (150 ms -> 2095 ms). At 2010 ms deadline, app releases while stub stays busy.
  // Root 10 (scheduled 2011 ms) starts app at 2011 ms (10 ms -> 2021 ms), waits on stub until 2095 ms, finishes 2100 ms.
  const ps = miniPlan([...Array.from({ length: 9 }, (_, i) => [i * 0.001, 200, 5]), [10, 100, 150], [2011, 10, 5]]);
  const rs = replaySyntheticEng(ps);
  const r9 = rs.rows[9];
  const r10 = rs.rows[10];
  assert.equal(r9.outcome, 'DEADLINE');
  assert.equal(r9.appReleaseMs, 2010);
  assert.equal(r9.stubEndMs, 2095);
  assert.equal(r10.outcome, 'SUCCESS');
  assert.equal(r10.serviceStartMs, 2011);
  assert.equal(r10.stubStartMs, 2095);
  assert.equal(r10.terminalMs, 2100);
  assert.equal(rs.remainingBusy, false);
});

test('stress and deadline engineering cases exercise queueing and deadline contention cleanly', () => {
  const deadlineCap = makeEngCapture('eng/V/deadline');
  assert.equal(deadlineCap.metrics.unresolved, 0);
  assert.equal(deadlineCap.closure.remainingBusy, false);
  assert.equal(deadlineCap.closure.remainingQueued, 0);
  assert(deadlineCap.metrics.queueFull + deadlineCap.metrics.deadlines > 0);
});

// ---------------------------------------------------------------------------
// 3. Collector bounds, monitoring gaps, slow persistence, and anti-relabeling
// ---------------------------------------------------------------------------

test('missing roots, duplicate terminals, pending work, and slow/gapped monitoring are rejected', () => {
  const plan = engPlans['eng/C/low'];
  const raw = replaySyntheticEng(plan);
  const mon = syntheticEngMonitoring(plan);
  const hs = syntheticHandshake();
  const cleanup = syntheticCleanupProof();

  assert.throws(() => collectEngCase(plan, { ...raw, rows: raw.rows.slice(1) }, mon, { handshake: hs, cleanupProof: cleanup }), /ROOT_COUNT/);
  const dup = copy(raw);
  dup.rows[1] = dup.rows[0];
  assert.throws(() => collectEngCase(plan, dup, mon, { handshake: hs, cleanupProof: cleanup }), /ROOT_IDENTITY/);

  const pending = collectEngCase(plan, { ...raw, remainingBusy: true }, mon, { handshake: hs, cleanupProof: cleanup });
  assert(pending.failures.includes('MISSING_OBSERVATIONS'));
  assert.equal(pending.engineeringValid, false);

  const gapped = mon.filter(m => m.atMs < 2000 || m.atMs > 4000);
  const gapCap = collectEngCase(plan, raw, gapped, { handshake: hs, cleanupProof: cleanup });
  assert(gapCap.failures.includes('MONITOR_COVERAGE'));

  const noPersist = mon.filter(m => m.phase !== 'persisting');
  assert(collectEngCase(plan, raw, noPersist, { handshake: hs, cleanupProof: cleanup }).failures.includes('MONITOR_COVERAGE'));

  const stalledPersist = syntheticEngMonitoring(plan, { persistMs: 70_000, cleanupMs: 100 });
  assert(collectEngCase(plan, raw, stalledPersist, { handshake: hs, cleanupProof: cleanup }).failures.includes('CASE_STALL_TIMEOUT'));

  const lagCap = makeEngCapture('eng/C/low', { dispatchLagMs: 6 });
  assert(lagCap.failures.includes('GENERATOR_LAG'));
});

test('row decoder rejects oversized rows, unknown fields, and synthetic-as-physical relabeling', () => {
  const row = makeEngCapture('eng/C/low').rows[0];
  assert.throws(() => decodeRows([JSON.stringify({ ...row, secret: 'nope' })]));
  assert.throws(() => decodeRows(['x'.repeat(RULES.maxRowBytes + 1)]), /ROW_BYTES/);

  const plan = engPlans['eng/C/low'];
  const raw = replaySyntheticEng(plan);
  const mon = syntheticEngMonitoring(plan);
  const hs = syntheticHandshake();
  const cleanup = syntheticCleanupProof();

  assert.throws(
    () => collectEngCase(plan, { ...raw, captureMode: 'PHYSICAL', physicalExecuted: true }, mon, { handshake: hs, cleanupProof: cleanup, allowedMode: 'SYNTHETIC' }),
    /SYNTHETIC_PHYSICAL_RELABEL_REJECTED/,
  );
  assert.throws(
    () => collectEngCase(plan, { ...raw, captureMode: 'SYNTHETIC', physicalExecuted: true }, mon, { handshake: hs, cleanupProof: cleanup, allowedMode: 'SYNTHETIC' }),
    /SYNTHETIC_CANNOT_CLAIM_PHYSICAL/,
  );
});

// ---------------------------------------------------------------------------
// 4. Driver lifecycle: prelaunch vs consumed, crashes, stalls, leaks, cleanup
// ---------------------------------------------------------------------------

test('driver succeeds cleanly in synthetic mode with separated statuses', async () => {
  const deps = makeDriverDeps();
  const summary = await runEngineeringScreen(deps);
  assert.equal(summary.engineeringValid, true);
  assert.equal(summary.numericalAccepted, false);
  assert.equal(summary.releaseAccepted, false);
  assert.equal(summary.productionCalibrated, false);
  assert.equal(summary.casesCompleted, 4);
  assert.equal(deps.ledgerStore.exists(), true);
  assert.equal(deps.artifactStore.savedCases.size, 4);
});

test('prelaunch failure and unauthorized/mismatched/consumed receipts leave attempt unused or block retry', async () => {
  const lowRam = makeDriverDeps({ prelaunchProbe: async () => ({ availableMiB: 2047, logicalCpus: 12, acOnline: true }) });
  await assert.rejects(() => runEngineeringScreen(lowRam), /PRELAUNCH_RAM_BELOW_FLOOR/);
  assert.equal(lowRam.ledgerStore.exists(), false);

  const battery = makeDriverDeps({ prelaunchProbe: async () => ({ availableMiB: 4096, logicalCpus: 12, acOnline: false }) });
  await assert.rejects(() => runEngineeringScreen(battery), /PRELAUNCH_AC_REQUIRED/);
  assert.equal(battery.ledgerStore.exists(), false);

  const inactive = makeDriverDeps();
  inactive.receipt = { ...inactive.receipt, authorized: false, physicalExecutionAuthorized: false, attemptsAuthorized: 0 };
  await assert.rejects(() => runEngineeringScreen(inactive), /RECEIPT_NOT_AUTHORIZED/);
  assert.equal(inactive.ledgerStore.exists(), false);

  const mismatched = makeDriverDeps();
  mismatched.receipt = { ...mismatched.receipt, packetSha256: '0'.repeat(64) };
  await assert.rejects(() => runEngineeringScreen(mismatched), /RECEIPT_PACKET_MISMATCH/);

  const alreadyRun = makeDriverDeps();
  await runEngineeringScreen(alreadyRun);
  await assert.rejects(() => runEngineeringScreen(alreadyRun), /ATTEMPT_ALREADY_CONSUMED/);
});

test('driver records crash, handshake timeout, stall, descendant leak, and failed cleanup after consumption', async () => {
  for (const code of ['WORKER_CRASH', 'HANDSHAKE_TIMEOUT', 'CASE_STALL_TIMEOUT']) {
    const deps = makeDriverDeps({
      caseExecutor: async () => { throw new Error(code); },
    });
    const summary = await runEngineeringScreen(deps);
    assert.equal(deps.ledgerStore.exists(), true);
    assert.equal(summary.engineeringValid, false);
    assert.equal(summary.failureCode, code);
  }

  const leak = makeDriverDeps({
    caseExecutor: async plan => ({
      capture: replaySyntheticEng(plan),
      monitoring: syntheticEngMonitoring(plan),
      handshake: syntheticHandshake(),
      cleanupProof: { ...syntheticCleanupProof(), activeProcesses: 1, jobEmptyVerified: false },
    }),
  });
  const leakSum = await runEngineeringScreen(leak);
  assert.equal(leakSum.engineeringValid, false);
  assert.equal(leakSum.failureCode, 'DESCENDANT_LEAK');

  const dirtyCleanup = makeDriverDeps({
    caseExecutor: async plan => ({
      capture: replaySyntheticEng(plan),
      monitoring: syntheticEngMonitoring(plan),
      handshake: syntheticHandshake(),
      cleanupProof: { ...syntheticCleanupProof(), tempRemoved: false },
    }),
  });
  const dirtySum = await runEngineeringScreen(dirtyCleanup);
  assert.equal(dirtySum.engineeringValid, false);
  assert.equal(dirtySum.failureCode, 'INCOMPLETE_CLEANUP');
});

// ---------------------------------------------------------------------------
// 5. Engineering bundle & full 9-link campaign verifier
// ---------------------------------------------------------------------------

test('engineering bundle verifier rejects tampered, swapped, cross-run, truncated, and relabeled bundles', () => {
  const valid = makeValidEngBundle();
  const res = verifyEngineeringBundle(valid, { expectedMode: 'SYNTHETIC' });
  assert.equal(res.verified, true);
  assert.equal(res.engineeringValid, true);
  assert.equal(res.productionCalibrated, false);

  const tampered = copy(valid);
  tampered.cases[0].capture.metrics.successes += 1;
  assert.throws(() => verifyEngineeringBundle(tampered), /CAPTURE_HASH_TAMPERED/);

  const swapped = copy(valid);
  [swapped.cases[0], swapped.cases[1]] = [swapped.cases[1], swapped.cases[0]];
  assert.throws(() => verifyEngineeringBundle(swapped), /BUNDLE_CASE_ORDER_OR_DUPLICATE/);

  const crossRun = copy(valid);
  crossRun.cases[2].runId = 'other-run';
  assert.throws(() => verifyEngineeringBundle(crossRun), /CROSS_RUN_ARTIFACT/);

  const truncated = copy(valid);
  truncated.cases.pop();
  assert.throws(() => verifyEngineeringBundle(truncated), /BUNDLE_CASE_COUNT/);

  const promoted = copy(valid);
  promoted.status.productionCalibrated = true;
  assert.throws(() => verifyEngineeringBundle(promoted));

  assert.throws(() => verifyEngineeringBundle(valid, { expectedMode: 'PHYSICAL' }), /SYNTHETIC_PHYSICAL_RELABEL_REJECTED/);
});

test('9-link campaign verifier passes valid 18-cell/108-prediction bundle and rejects every semantic tamper', () => {
  const valid = getValidCampaignBundle();
  const res = verifyCampaignBundle(valid, { expectedProvenance: 'SYNTHETIC_OFFLINE' });
  assert.equal(res.verified, true);
  assert.equal(res.linksVerified, 9);
  assert.equal(res.cellsVerified, 18);
  assert.equal(res.predictionsVerified, 108);
  assert.equal(res.productionCalibrated, false);
  assert.equal(res.numericalAccepted, false);
  assert.equal(res.releaseAccepted, false);

  // Changed rules / version / productionCalibrated
  const badRules = copy(valid); badRules.rulesSha256 = '0'.repeat(64);
  assert.throws(() => verifyCampaignBundle(badRules), /CAMPAIGN_RULES_DRIFT/);
  const badVer = copy(valid); badVer.version = 'RL-SV-P1-R1-OLD';
  assert.throws(() => verifyCampaignBundle(badVer), /CAMPAIGN_VERSION_MISMATCH/);
  const badCal = copy(valid); badCal.productionCalibrated = true;
  assert.throws(() => verifyCampaignBundle(badCal), /PRODUCTION_CALIBRATED_FORBIDDEN/);

  // Relabel synthetic as physical
  assert.throws(() => verifyCampaignBundle(valid, { expectedProvenance: 'PHYSICAL' }), /SYNTHETIC_PHYSICAL_RELABEL_REJECTED/);

  // Held-out fitting attempt
  const heldoutFit = copy(valid);
  heldoutFit.fits.C.plan = copy(valid.cells[0].plan);
  assert.throws(() => verifyCampaignBundle(heldoutFit), /FIT_PLAN_IDENTITY/);

  // Tampered fit artifact (stub mean altered, even if rehashed)
  const badFit = copy(valid);
  badFit.fits.C.fit.stubMeanMs = 1;
  badFit.fits.C.fit = reseal(badFit.fits.C.fit, 'fitHash');
  assert.throws(() => verifyCampaignBundle(badFit), /FIT_HASH_OR_UNITS|STUB_FIT_UNITS|FIT_RECOMPUTE_MISMATCH/);

  // Cross-run held-out cell
  const crossCell = copy(valid);
  crossCell.cells[0].runId = 'foreign-run';
  assert.throws(() => verifyCampaignBundle(crossCell), /CROSS_RUN_ARTIFACT/);

  // Prediction provenance mismatch (wrong inputHash)
  const badInput = copy(valid);
  badInput.cells[0].predictions.M[0].inputHash = 'f'.repeat(64);
  assert.throws(() => verifyCampaignBundle(badInput), /ADAPTED_INPUT_HASH_MISMATCH/);

  // Prediction metric tampering
  const badMetric = copy(valid);
  badMetric.cells[0].predictions.D[0].metrics.p95Ms += 1;
  assert.throws(() => verifyCampaignBundle(badMetric), /PREDICTION_METRICS_TAMPERED/);

  // App-only load denominator
  const appOnly = copy(valid);
  appOnly.cells[0].plan.rateRps = appOnly.cells[0].plan.rho * 1000 / appOnly.fits.C.fit.meanMs;
  appOnly.cells[0].plan = reseal(appOnly.cells[0].plan, 'planHash');
  assert.throws(() => verifyCampaignBundle(appOnly), /HELDOUT_PLAN_MISMATCH|APP_ONLY_OR_WRONG_LOAD_DENOMINATOR/);
});

// ---------------------------------------------------------------------------
// 6. 16 Baseline-gated deliberate faults on disposable in-memory copies
// ---------------------------------------------------------------------------

async function mutatedModule(file, before, after) {
  const url = new URL(file, import.meta.url);
  let source = fs.readFileSync(url, 'utf8');
  assert(source.includes(before), `MUTATION_TARGET_MISSING:${file}`);
  source = source
    .replace(before, after)
    .replace(/from '(\.[^']+)'/g, (_, name) => `from '${new URL(name, url).href}'`)
    .replaceAll('import.meta.url', JSON.stringify(url.href));
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

const faultCases = [
  {
    id: 'R3_F01_RULES_DRIFT_GUARD', file: 'eng-contract.mjs',
    before: 'hash(RULES) === R2_RULES_SHA256', after: 'true',
    verify: m => assert.equal(m.hash(m.RULES), R2_RULES_SHA256),
    extraBefore: 'minAvailableBeforeMiB: 2048', extraAfter: 'minAvailableBeforeMiB: 1024',
  },
  {
    id: 'R3_F02_HANDSHAKE_RTT_BYPASS', file: 'eng-contract.mjs',
    before: 'rttNs: z.number().int().min(0).max(ENG_BOUNDS.maxClockRttNs),', after: 'rttNs: z.number().int().min(0).max(1_000_000_000),',
    extraBefore: 'rtt <= BigInt(ENG_BOUNDS.maxClockRttNs)', extraAfter: 'rtt >= 0n',
    verify: m => assert.throws(() => m.validateHandshake({ ...syntheticHandshake(), handshakeEndParentNs: '1065000000', rttNs: 55_000_000 }), /HANDSHAKE_RTT_BOUNDS|too_big|50000000/),
  },
  {
    id: 'R3_F03_HANDSHAKE_OFFSET_BYPASS', file: 'eng-contract.mjs',
    before: 'BigInt(h.clockOffsetNs) === expectedOffset', after: 'true',
    verify: m => assert.throws(() => m.validateHandshake({ ...syntheticHandshake(), clockOffsetNs: '999' }), /HANDSHAKE_OFFSET_MISMATCH/),
  },
  {
    id: 'R3_F04_CLOCK_REGRESSION_BYPASS', file: 'fixture-worker.mjs',
    before: 'Number.isFinite(t) && t >= lastNow', after: 'Number.isFinite(t)',
    verify: m => {
      let t = 100; const q = [];
      m.createWorkerCore(miniPlan([[100, 20]]), { now: () => t, schedule: (at, p, fn) => q.push({ at, p, fn }) });
      q[0].fn(); t = 99;
      assert.throws(() => q.find(e => e.at === 120).fn(), /CLOCK_REGRESSION/);
    },
  },
  {
    id: 'R3_F05_PREMATURE_APP_RELEASE', file: 'fixture-worker.mjs',
    before: "appState[r.id] = 'children';", after: "releaseApp(r, finishedAt); appState[r.id] = 'children';",
    verify: m => assert.equal(m.replaySyntheticEng(miniPlan([[0, 20]])).rows[0].appReleaseMs, 25),
  },
  {
    id: 'R3_F06_ROOT_OMISSION', file: 'collector.mjs',
    before: 'capture.rows.length === plan.arrivals.length', after: 'capture.rows.length <= plan.arrivals.length',
    verify: m => {
      const p = engPlans['eng/C/low'];
      assert.throws(() => m.collectEngCase(p, { ...replaySyntheticEng(p), rows: replaySyntheticEng(p).rows.slice(1) }, syntheticEngMonitoring(p), { handshake: syntheticHandshake(), cleanupProof: syntheticCleanupProof() }), /ROOT_COUNT/);
    },
  },
  {
    id: 'R3_F07_SYNTHETIC_AS_PHYSICAL', file: 'collector.mjs',
    before: "check(capture.captureMode === allowedMode, 'SYNTHETIC_PHYSICAL_RELABEL_REJECTED');", after: '/* disabled relabel check */',
    verify: m => {
      const p = engPlans['eng/C/low'];
      assert.throws(() => m.collectEngCase(p, { ...replaySyntheticEng(p), captureMode: 'PHYSICAL', physicalExecuted: true }, syntheticEngMonitoring(p), { handshake: syntheticHandshake(), cleanupProof: syntheticCleanupProof(), allowedMode: 'SYNTHETIC' }), /SYNTHETIC_PHYSICAL_RELABEL_REJECTED/);
    },
  },
  {
    id: 'R3_F08_MONITOR_PHASE_OMISSION', file: 'collector.mjs',
    before: 'missingPhases.length > 0 ||', after: 'false ||',
    verify: m => {
      const p = engPlans['eng/C/low'];
      const noPersist = syntheticEngMonitoring(p).filter(x => x.phase !== 'persisting');
      assert(m.collectEngCase(p, replaySyntheticEng(p), noPersist, { handshake: syntheticHandshake(), cleanupProof: syntheticCleanupProof() }).failures.includes('MONITOR_COVERAGE'));
    },
  },
  {
    id: 'R3_F09_DESCENDANT_LEAK_BYPASS', file: 'collector.mjs',
    before: 'cleanup.activeProcesses !== 0', after: 'false',
    verify: m => {
      const p = engPlans['eng/C/low'];
      assert(m.collectEngCase(p, replaySyntheticEng(p), syntheticEngMonitoring(p), { handshake: syntheticHandshake(), cleanupProof: { ...syntheticCleanupProof(), activeProcesses: 2 } }).failures.includes('DESCENDANT_LEAK'));
    },
  },
  {
    id: 'R3_F10_PRELAUNCH_RAM_LOWERED', file: 'driver.mjs',
    before: 'pre.availableMiB >= RULES.minAvailableBeforeMiB', after: 'pre.availableMiB >= 768',
    verify: async m => {
      const deps = makeDriverDeps({ prelaunchProbe: async () => ({ availableMiB: 2047, logicalCpus: 12, acOnline: true }) });
      await assert.rejects(() => m.runEngineeringScreen(deps), /PRELAUNCH_RAM_BELOW_FLOOR/);
    },
  },
  {
    id: 'R3_F11_ATTEMPT_REUSE_ALLOWED', file: 'driver.mjs',
    before: "check(!ledgerStore.exists(), 'ATTEMPT_ALREADY_CONSUMED');", after: '/* disabled consumed check */',
    verify: async m => {
      let exists = false;
      const deps = makeDriverDeps({
        ledgerStore: { exists: () => exists, createExclusive: async () => { exists = true; } },
      });
      await m.runEngineeringScreen(deps);
      await assert.rejects(() => m.runEngineeringScreen(deps), /ATTEMPT_ALREADY_CONSUMED/);
    },
  },
  {
    id: 'R3_F12_RECEIPT_AUTH_BYPASS', file: 'driver.mjs',
    before: 'r.authorized === true && r.physicalExecutionAuthorized === true && r.attemptsAuthorized === 1', after: 'true',
    verify: async m => {
      const deps = makeDriverDeps();
      deps.receipt = { ...deps.receipt, authorized: false, physicalExecutionAuthorized: false, attemptsAuthorized: 0 };
      await assert.rejects(() => m.runEngineeringScreen(deps), /RECEIPT_NOT_AUTHORIZED/);
    },
  },
  {
    id: 'R3_F13_CAPTURE_HASH_BYPASS', file: 'verifier.mjs',
    before: "check(hash(captureBody) === captureHash, 'CAPTURE_HASH_TAMPERED');", after: '/* bypassed hash */',
    verify: m => {
      const b = copy(makeValidEngBundle());
      b.cases[0].capture.metrics.successes += 1;
      assert.throws(() => m.verifyEngineeringBundle(b), /CAPTURE_HASH_TAMPERED/);
    },
  },
  {
    id: 'R3_F14_CROSS_RUN_BYPASS', file: 'verifier.mjs',
    before: "check(item.runId === bundle.runId, 'CROSS_RUN_ARTIFACT');", after: '/* bypassed cross-run */',
    verify: m => {
      const b = makeValidEngBundle();
      b.cases[1].runId = 'foreign';
      assert.throws(() => m.verifyEngineeringBundle(b), /CROSS_RUN_ARTIFACT/);
    },
  },
  {
    id: 'R3_F15_INPUT_HASH_BYPASS', file: 'verifier.mjs',
    before: "check(hash(input) === pred.inputHash, 'ADAPTED_INPUT_HASH_MISMATCH');", after: '/* bypassed input hash */',
    verify: m => {
      const b = getValidCampaignBundle();
      b.cells[0].predictions.M[0].inputHash = 'f'.repeat(64);
      assert.throws(() => m.verifyCampaignBundle(b), /ADAPTED_INPUT_HASH_MISMATCH/);
    },
  },
  {
    id: 'R3_F16_PRODUCTION_CALIBRATED_BYPASS', file: 'verifier.mjs',
    before: "check(bundle.productionCalibrated === false, 'PRODUCTION_CALIBRATED_FORBIDDEN');", after: '/* bypassed status separation */',
    verify: m => {
      const b = getValidCampaignBundle();
      b.productionCalibrated = true;
      assert.throws(() => m.verifyCampaignBundle(b), /PRODUCTION_CALIBRATED_FORBIDDEN/);
    },
  },
];

for (const fault of faultCases) {
  test(`baseline-gated deliberate fault ${fault.id}`, async () => {
    const base = await import(new URL(fault.file, import.meta.url));
    await fault.verify(base);
    let url = new URL(fault.file, import.meta.url);
    let source = fs.readFileSync(url, 'utf8');
    assert(source.includes(fault.before), `MUTATION_TARGET_MISSING:${fault.id}`);
    source = source.replace(fault.before, fault.after);
    if (fault.extraBefore) {
      assert(source.includes(fault.extraBefore), `EXTRA_TARGET_MISSING:${fault.id}`);
      source = source.replace(fault.extraBefore, fault.extraAfter);
    }
    source = source
      .replace(/from '(\.[^']+)'/g, (_, name) => `from '${new URL(name, url).href}'`)
      .replaceAll('import.meta.url', JSON.stringify(url.href));
    const mutated = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    await assert.rejects(async () => fault.verify(mutated));
  });
}
