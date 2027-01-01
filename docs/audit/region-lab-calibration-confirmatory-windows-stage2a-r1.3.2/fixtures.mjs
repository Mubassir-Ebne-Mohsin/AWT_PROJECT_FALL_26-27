import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/planner.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/pooled-fit.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/runner.mjs';

export const PACKET_SHA = 'a'.repeat(64);

/**
 * Deterministic controllable fake monotonic clock (supports injected jumps,
 * backward steps, NaN, early wakeups, and sub-millisecond fractional readings).
 */
export function makeControllableClock(start = 0) {
  let current = start;
  const reads = [];
  return {
    nowMs() {
      reads.push(current);
      return current;
    },
    setMs(v) {
      current = v;
    },
    advance(ms) {
      current += ms;
    },
    nowNs() {
      return BigInt(Math.round((Number.isFinite(current) ? current : 0) * 1e6));
    },
    isoNow() {
      return new Date(1798329600000 + (Number.isFinite(current) ? Math.floor(current) : 0)).toISOString();
    },
    getReads() {
      return [...reads];
    },
  };
}

export function makeReceipt(batches) {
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

export function makeCont(fromBatch, toBatch, prior) {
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

export function priorEv(batchId, r) {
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

export function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}

export function makeFitSeg(family, seg, appBase = 20, stubBase = 5) {
  const unitId = `fit/${family}/${seg}`;
  const hexTag = family === 'C' ? 'c' : 'e';
  const rows = Array.from({ length: 1000 }, (_, i) => {
    const jitter = family === 'V' ? ((i % 7) - 3) * (seg === 1 ? 1.5 : 0.4) : 0;
    return makeRow(i, 20000 + i * 200, appBase + jitter, stubBase + (i % 5 === 0 && family === 'V' ? 0.5 : 0));
  });
  return {
    unitId, cellId: unitId, phase: 'fit', family, segment: seg,
    warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [],
    captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64), rows,
  };
}

export function makeRawSummary({ offered = 1500, successes = 1500, failures = 0, unresolved = 0, p50Ms = 25, p95Ms = 50, errorRateRatio = 0 } = {}) {
  return {
    engineVersion: 'region-lab-regions-v2',
    stage: 'uncalibrated-regional-v2',
    inputHash: 'd'.repeat(64),
    warmupOfferedRequests: 100,
    summary: {
      offeredRequests: offered, successfulRequests: successes, failedRequests: failures, unresolvedRequests: unresolved,
      attempts: offered,
      failures: { QUEUE_FULL: failures, RATE_LIMITED: 0, DEADLINE: 0, UNAVAILABLE: 0, POOL_QUEUE_FULL: 0, POOL_TIMEOUT: 0, CIRCUIT_OPEN: 0 },
      errorRateRatio,
      latency: { count: successes, meanMs: p50Ms, p50Ms, p95Ms, p99Ms: null },
      verdict: p95Ms === null ? 'indeterminate' : 'pass',
    },
    origins: {}, operations: {}, nodes: [], extensions: {}, diagnostics: {},
  };
}

export function makeFakeBinding({ simulateFn, verifyFn, adaptFn, estimateFn } = {}) {
  return {
    verify: verifyFn ?? (() => ({ verified: true })),
    load: rel => {
      if (rel === 'v2/scenario-v2.ts') {
        return {
          adaptRegionalScenarioV2: adaptFn ?? (s => ({ input: { seed: s.runOptions.seed, baselineRps: s.workload.baselineRps, durationSeconds: s.workload.durationSeconds, profiles: s.profiles } })),
          estimateRegionalEventsV2: estimateFn ?? (() => ({ estimatedEvents: 25000 })),
        };
      }
      if (rel === 'v2/regional-engine-v2.ts') {
        return { simulateRegionalV2: simulateFn ?? (() => makeRawSummary()) };
      }
      throw new Error(`UNEXPECTED_LOAD:${rel}`);
    },
  };
}

export function createTemplateFixture(repoRoot) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ow-tpl-'));
  const studyDir = path.join(root, 'phys');
  const design = loadAndVerifyConfirmatoryDesign(repoRoot).design;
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
  const pin = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({
    studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider,
  });
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const clock = makeControllableClock(1000);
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
      workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0, rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
      collection: seg ? { ...seg, packetSha256: PACKET_SHA } : { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows },
      stdoutWriter: w,
    };
  };
  const f1 = runConfirmatoryPhysicalBatch({ batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design, packetSha256: PACKET_SHA, receipt, store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-ow-fit1-00001', completionObserver: obs, isDryRunForTestOnly: true });
  const f2 = runConfirmatoryPhysicalBatch({ batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-1', 'fit-2', f1), priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-ow-fit2-00002', completionObserver: obs, isDryRunForTestOnly: true });
  const admit = verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
  const ho = admit.heldoutPlans.physicalPlan.heldoutUnits;
  const h1 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-1', units: ho.filter(u => u.batchId === 'heldout-1'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', f2), priorBatchEvidence: priorEv('fit-2', f2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-ow-ho1-000003', completionObserver: obs, isDryRunForTestOnly: true });
  const h2 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-2', units: ho.filter(u => u.batchId === 'heldout-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-1', 'heldout-2', h1), priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-ow-ho2-000004', completionObserver: obs, isDryRunForTestOnly: true });
  const h3 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-3', units: ho.filter(u => u.batchId === 'heldout-3'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-2', 'heldout-3', h2), priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-ow-ho3-000005', completionObserver: obs, isDryRunForTestOnly: true });
  return {
    root, studyDir, design, offlinePlan, phys, receipt, ablC, ablV, fitsMap, ablationFitHashes, segById, h3,
    clone(name) {
      const dst = path.join(root, `${name}-${Math.random().toString(16).slice(2, 10)}`);
      fs.cpSync(studyDir, dst, { recursive: true });
      return dst;
    },
    dispose() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

export { createSyntheticProtectedPinFixture, createConfirmatoryStore, createSyntheticTestObserver };
