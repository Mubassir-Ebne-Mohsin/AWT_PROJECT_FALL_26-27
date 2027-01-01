import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R1Contract from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs';
import * as R1Planner from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/planner.mjs';
import * as R1Pool from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/pooled-fit.mjs';
import * as R1Store from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs';
import * as R1Runner from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/runner.mjs';
import * as R1Adapter from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/engine-adapter.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const PACKET_SHA = 'a'.repeat(64);

function makeClock(start = 1000) {
  let now = start;
  return { nowMs: () => now, advance: ms => { now += ms; }, isoNow: () => new Date(1798329600000 + now).toISOString() };
}
function makeReceipt(batches) {
  return { format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: PACKET_SHA, authorized: true, authorizedBatches: batches, automaticRetry: false, releasePromotionAuthorized: false, productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true };
}
function makeCont(fromBatch, toBatch, prior) {
  return { format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1', templateOnly: false, authorized: true, ownerApproved: true, packetSha256: PACKET_SHA, fromBatch, toBatch, priorAttemptSha256: prior.attemptSha256, priorTranscriptSha256: prior.transcriptSha256, priorFinalizationSha256: prior.finalizationSha256, priorObserverAckSha256: prior.observerAckSha256, priorContinuationGrantSha256: prior.continuationGrantSha256, priorObservedPostAckMs: prior.observedPostAckElapsedMs, syntheticTestOnly: true };
}
function priorEv(batchId, r) {
  return { batchId, attemptSha256: r.attemptSha256, transcriptSha256: r.transcriptSha256, finalizationSha256: r.finalizationSha256, observerAckSha256: r.observerAckSha256, continuationGrantSha256: r.continuationGrantSha256, observedPostAckMs: r.observedPostAckElapsedMs };
}
function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return { id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs, dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs, stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs, appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs, outcome: 'SUCCESS' };
}
function makeFitSeg(family, seg, appBase = 20, stubBase = 5) {
  const unitId = `fit/${family}/${seg}`;
  const hexTag = family === 'C' ? 'c' : 'e';
  const rows = Array.from({ length: 1000 }, (_, i) => makeRow(i, 20000 + i * 200, appBase + (family === 'V' ? ((i % 7) - 3) * 0.4 : 0), stubBase));
  return { unitId, cellId: unitId, phase: 'fit', family, segment: seg, warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [], captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64), rows };
}
function makeRaw(overrides = {}) {
  return {
    engineVersion: 'region-lab-regions-v2', stage: 'uncalibrated-regional-v2', inputHash: 'd'.repeat(64), warmupOfferedRequests: 100,
    summary: { offeredRequests: 1500, successfulRequests: 1500, failedRequests: 0, unresolvedRequests: 0, attempts: 1500, failures: { QUEUE_FULL: 0, RATE_LIMITED: 0, DEADLINE: 0, UNAVAILABLE: 0, POOL_QUEUE_FULL: 0, POOL_TIMEOUT: 0, CIRCUIT_OPEN: 0 }, errorRateRatio: 0, latency: { count: 1500, meanMs: 25, p50Ms: 25, p95Ms: 50, p99Ms: null }, verdict: 'pass' },
    origins: {}, operations: {}, nodes: [], extensions: {}, diagnostics: {}, ...overrides,
  };
}
function makeFakeBinding({ simulateFn, verifyFn }) {
  return {
    verify: verifyFn ?? (() => ({ verified: true })),
    load: rel => rel === 'v2/scenario-v2.ts'
      ? { adaptRegionalScenarioV2: s => ({ input: { seed: s.runOptions.seed, baselineRps: s.workload.baselineRps } }), estimateRegionalEventsV2: () => ({ estimatedEvents: 25000 }) }
      : { simulateRegionalV2: simulateFn },
  };
}

export function runReproR1Defects() {
  const { design } = R1Contract.loadAndVerifyConfirmatoryDesign(ROOT);
  const offlinePlan = R1Planner.buildConfirmatoryOfflinePlan(design);
  const entry = offlinePlan.batches[0].records[0];
  const segsC = [1, 2, 3, 4].map(s => makeFitSeg('C', s, 20, 5));
  const segsV = [1, 2, 3, 4].map(s => makeFitSeg('V', s, 20, 5));
  const ablC = R1Pool.buildAblationFits(segsC, 'C');
  const ablV = R1Pool.buildAblationFits(segsV, 'V');
  const altC = R1Pool.buildAblationFits([1, 2, 3, 4].map(s => makeFitSeg('C', s, 24, 5)), 'C');
  const altV = R1Pool.buildAblationFits([1, 2, 3, 4].map(s => makeFitSeg('V', s, 24, 5)), 'V');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r11-repro-'));
  try {
    const studyDir = path.join(tmpRoot, 'phys');
    const pin = R1Store.createSyntheticProtectedPinFixture({ studyDir });
    const store = R1Store.createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
    const phys = R1Planner.buildConfirmatoryPhysicalPlan(design);
    const segById = new Map([...segsC, ...segsV].map(s => [s.unitId, s]));
    const receipt = makeReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
    const clk = makeClock();
    const obs = R1Runner.createSyntheticTestObserver(clk);
    const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
    const worker = u => {
      const seg = segById.get(u.unitId);
      const rows = seg ? seg.rows : [makeRow(0)];
      const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: rows.length });
      for (const r of rows) w.writeRow(r);
      w.close();
      return {
        v6DllSha256: R1Contract.QUALIFIED_V6_DLL_SHA256, limitsFlags: '0x' + R1Contract.EXPECTED_V6_JOB_LIMITS.flags.toString(16),
        jobCommitBytes: R1Contract.EXPECTED_V6_JOB_LIMITS.jobCommitBytes, activeProcessLimit: R1Contract.EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
        minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null, workDurationMs: 1000, cleanupDurationMs: 100,
        activeAfter: 0, pidsAfter: 0, tempRemoved: true,
        collection: seg ? { ...seg, packetSha256: PACKET_SHA } : { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows },
        stdoutWriter: w,
      };
    };
    const f1 = R1Runner.runConfirmatoryPhysicalBatch({ batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design, packetSha256: PACKET_SHA, receipt, store, hostProbe, workerLauncher: worker, clock: clk, invocationId: 'inv-r1r-fit1-001', completionObserver: obs, isDryRunForTestOnly: true });
    const f2 = R1Runner.runConfirmatoryPhysicalBatch({ batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-1', 'fit-2', f1), priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe, workerLauncher: worker, clock: clk, invocationId: 'inv-r1r-fit2-002', completionObserver: obs, isDryRunForTestOnly: true });
    const admit = R1Store.verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
    const ho = admit.heldoutPlans.physicalPlan.heldoutUnits;
    const h1 = R1Runner.runConfirmatoryPhysicalBatch({ batchId: 'heldout-1', units: ho.filter(u => u.batchId === 'heldout-1'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', f2), priorBatchEvidence: priorEv('fit-2', f2), store, hostProbe, workerLauncher: worker, clock: clk, invocationId: 'inv-r1r-ho1-0003', completionObserver: obs, isDryRunForTestOnly: true });
    const h2 = R1Runner.runConfirmatoryPhysicalBatch({ batchId: 'heldout-2', units: ho.filter(u => u.batchId === 'heldout-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-1', 'heldout-2', h1), priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe, workerLauncher: worker, clock: clk, invocationId: 'inv-r1r-ho2-0004', completionObserver: obs, isDryRunForTestOnly: true });
    const h3 = R1Runner.runConfirmatoryPhysicalBatch({ batchId: 'heldout-3', units: ho.filter(u => u.batchId === 'heldout-3'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-2', 'heldout-3', h2), priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe, workerLauncher: worker, clock: clk, invocationId: 'inv-r1r-ho3-0005', completionObserver: obs, isDryRunForTestOnly: true });

    // (1a) Pooled-key override in ablationFitHashes accepted by R1 runner
    const dir1a = path.join(tmpRoot, 'd1a');
    fs.cpSync(studyDir, dir1a, { recursive: true });
    const clk1a = makeClock();
    let n1a = 0;
    const r1a = R1Runner.runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
      lockedFitC: ablC.fit4x, lockedFitV: ablV.fit4x,
      ablationFitHashes: { 'fit-4x-pooled|C': altC.fit4x.fitHash },
      continuationReceipt: makeCont('heldout-3', 'offline-1', h3), priorBatchEvidence: priorEv('heldout-3', h3),
      store: R1Store.createConfirmatoryStore({ studyDir: dir1a, allowCreate: false }),
      enginePredict: () => { n1a++; if (n1a === 2) clk1a.advance(250000); return { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: { errorRate: 0, failures: 0, offered: 1500, p50Ms: 25, p95Ms: 50, successes: 1500, throughputRps: 8, unresolved: 0 } }; },
      clock: clk1a, invocationId: 'inv-r1r-1a-0001', completionObserver: R1Runner.createSyntheticTestObserver(clk1a), isDryRunForTestOnly: true,
    });
    const rec1a = JSON.parse(fs.readFileSync(path.join(dir1a, 'records', `${R1Contract.hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`), 'utf8'));

    // (1b) Valid-but-different adapter fits accepted by R1 runner, consuming attempt & stamping runner's fitHash
    const dir1b = path.join(tmpRoot, 'd1b');
    fs.cpSync(studyDir, dir1b, { recursive: true });
    const clk1b = makeClock();
    let sim1b = 0;
    const wrongAdapter = R1Adapter.createConfirmatoryEnginePredict({
      binding: makeFakeBinding({ simulateFn: () => { sim1b++; return makeRaw(); } }),
      fitsByTierFamily: new Map([['fit-1x-seg1|C', altC.fit1x], ['fit-2x-seg1-2|C', altC.fit2x], ['fit-4x-pooled|C', altC.fit4x], ['fit-1x-seg1|V', altV.fit1x], ['fit-2x-seg1-2|V', altV.fit2x], ['fit-4x-pooled|V', altV.fit4x]]),
      clock: clk1b,
    });
    const r1b = R1Runner.runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
      lockedFitC: ablC.fit4x, lockedFitV: ablV.fit4x,
      ablationFitHashes: { 'fit-1x-seg1|C': ablC.fit1x.fitHash, 'fit-2x-seg1-2|C': ablC.fit2x.fitHash, 'fit-1x-seg1|V': ablV.fit1x.fitHash, 'fit-2x-seg1-2|V': ablV.fit2x.fitHash },
      continuationReceipt: makeCont('heldout-3', 'offline-1', h3), priorBatchEvidence: priorEv('heldout-3', h3),
      store: R1Store.createConfirmatoryStore({ studyDir: dir1b, allowCreate: false }),
      enginePredict: e => { const out = wrongAdapter(e); if (sim1b === 1) clk1b.advance(250000); return out; },
      clock: clk1b, invocationId: 'inv-r1r-1b-0001', completionObserver: R1Runner.createSyntheticTestObserver(clk1b), isDryRunForTestOnly: true,
    });
    const rec1b = JSON.parse(fs.readFileSync(path.join(dir1b, 'records', `${R1Contract.hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`), 'utf8'));

    // (2a) Final binding.verify() skipped on throw, deadline overrun, oversized result & serialization throw
    const r1Fits = new Map([['fit-4x-pooled|C', ablC.fit4x]]);
    const probeVerify = (label, simFn, clkFn = makeClock) => {
      let vc = 0;
      const clkP = clkFn();
      R1Adapter.createConfirmatoryEnginePredict({
        binding: makeFakeBinding({ verifyFn: () => { vc++; }, simulateFn: () => simFn(clkP) }),
        fitsByTierFamily: r1Fits,
        clock: clkP,
      })(entry);
      return { label, verifyCalls: vc };
    };
    const finalVerifySkipped = [
      probeVerify('engine_throw', () => { throw new Error('BOOM'); }),
      probeVerify('deadline_overrun', clkP => { clkP.advance(R1Contract.RULES.maxEngineWallMs + 1); return makeRaw(); }),
      probeVerify('oversized_result', () => ({ ...makeRaw(), pad: 'x'.repeat(R1Contract.RULES.maxResultBytes + 1) })),
      probeVerify('serialization_throw_bigint', () => ({ ...makeRaw(), bad: 1n })),
    ];

    // (2b) Invalid limit overrides accepted by R1
    const acceptsLimit = (name, val) => {
      try {
        R1Adapter.createConfirmatoryEnginePredict({ binding: makeFakeBinding({ simulateFn: () => makeRaw() }), fitsByTierFamily: r1Fits, [name]: val });
        return true;
      } catch {
        return false;
      }
    };
    const invalidLimitsAccepted = {
      maxInputBytes_aboveCeiling: acceptsLimit('maxInputBytes', R1Contract.RULES.maxInputBytes + 1),
      maxEngineEvents_NaN: acceptsLimit('maxEngineEvents', NaN),
      maxEngineWallMs_negative: acceptsLimit('maxEngineWallMs', -5),
      maxResultBytes_Infinity: acceptsLimit('maxResultBytes', Infinity),
    };

    const report = {
      format: 'RL_SV_CONFIRMATORY_ADAPTER_R1_DEFECT_REPRO_R1_1',
      generatedAt: new Date().toISOString(),
      defect1a_pooledKeyOverride: { attemptConsumed: r1a.attemptConsumed, status: r1a.status, recordedFitHash: rec1a.fitHash, overriddenToAltHash: rec1a.fitHash === altC.fit4x.fitHash },
      defect1b_adapterRunnerFitMismatch: { attemptConsumed: r1b.attemptConsumed, status: r1b.status, engineCalls: sim1b, recordedFitHash: rec1b.fitHash, adapterUsedAltFitHash: altC.fit4x.fitHash, stampedRunnerFitHashDespiteMismatch: rec1b.fitHash === ablC.fit4x.fitHash && rec1b.fitHash !== altC.fit4x.fitHash },
      defect2a_finalVerifySkipped: finalVerifySkipped,
      defect2b_invalidLimitsAccepted: invalidLimitsAccepted,
      allReproduced:
        rec1a.fitHash === altC.fit4x.fitHash &&
        sim1b >= 1 &&
        rec1b.fitHash === ablC.fit4x.fitHash &&
        finalVerifySkipped.every(x => x.verifyCalls === 1) &&
        Object.values(invalidLimitsAccepted).every(v => v === true),
    };
    fs.writeFileSync(path.join(HERE, 'repro-r1-defects.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = runReproR1Defects();
  console.log(JSON.stringify(r, null, 2));
  if (!r.allReproduced) process.exit(1);
}
