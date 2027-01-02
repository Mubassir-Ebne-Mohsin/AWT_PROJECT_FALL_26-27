import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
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
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs';
import { createConfirmatoryEnginePredict } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs';
import { runV6ContainedCase } from '../../../calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const PACKET_SHA = 'a'.repeat(64);

function makeClock(start = 1000) {
  let now = start;
  return {
    nowMs: () => now,
    setMs: v => { now = v; },
    advance: ms => { now += ms; },
    isoNow: () => new Date(1798329600000 + (Number.isFinite(now) ? now : 0)).toISOString(),
  };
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
    return makeRow(i, 20000 + i * 200, appBase + jitter, stubBase + (i % 5 === 0 && family === 'V' ? 0.5 : 0));
  });
  return {
    unitId, cellId: unitId, phase: 'fit', family, segment: seg,
    warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [],
    captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64), rows,
  };
}

function makeRawSummary() {
  return {
    engineVersion: 'region-lab-regions-v2',
    stage: 'uncalibrated-regional-v2',
    inputHash: 'd'.repeat(64),
    warmupOfferedRequests: 100,
    summary: {
      offeredRequests: 1500, successfulRequests: 1500, failedRequests: 0, unresolvedRequests: 0,
      attempts: 1500,
      failures: { QUEUE_FULL: 0, RATE_LIMITED: 0, DEADLINE: 0, UNAVAILABLE: 0, POOL_QUEUE_FULL: 0, POOL_TIMEOUT: 0, CIRCUIT_OPEN: 0 },
      errorRateRatio: 0,
      latency: { count: 1500, meanMs: 25, p50Ms: 25, p95Ms: 50, p99Ms: null },
      verdict: 'pass',
    },
    origins: {}, operations: {}, nodes: [], extensions: {}, diagnostics: {},
  };
}

function buildPreparedPhysicalStudy(tmpRoot, { workerOverride = null } = {}) {
  const design = loadAndVerifyConfirmatoryDesign(REPO_ROOT).design;
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const phys = buildConfirmatoryPhysicalPlan(design);
  const receipt = makeReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
  const segsC = [1, 2, 3, 4].map(s => makeFitSeg('C', s, 20, 5));
  const segsV = [1, 2, 3, 4].map(s => makeFitSeg('V', s, 20, 5));
  const ablC = buildAblationFits(segsC, 'C');
  const ablV = buildAblationFits(segsV, 'V');
  const segById = new Map([...segsC, ...segsV].map(s => [s.unitId, s]));
  const studyDir = path.join(tmpRoot, 'study');
  const pin = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({
    studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider,
  });
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const clock = makeClock(1000);
  const obs = createSyntheticTestObserver(clock);
  const defaultWorker = u => {
    const seg = segById.get(u.unitId);
    const rows = seg ? seg.rows : [makeRow(0)];
    const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: rows.length });
    for (const r of rows) w.writeRow(r);
    w.close();
    const base = {
      v6DllSha256: QUALIFIED_V6_DLL_SHA256,
      limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
      jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
      activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
      minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
      workDurationMs: 1000, cleanupDurationMs: 100, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
      collection: seg ? { ...seg, packetSha256: PACKET_SHA } : { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows },
      stdoutWriter: w,
    };
    return workerOverride ? workerOverride(u, base) : base;
  };
  return { design, offlinePlan, phys, receipt, ablC, ablV, studyDir, pin, store, hostProbe, clock, obs, defaultWorker };
}

function runAllFivePhysicalBatches(ctx) {
  const { design, phys, receipt, store, hostProbe, defaultWorker, clock, obs } = ctx;
  const f1 = runConfirmatoryPhysicalBatch({ batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design, packetSha256: PACKET_SHA, receipt, store, hostProbe, workerLauncher: defaultWorker, clock, invocationId: 'inv-rep-fit1-0001', completionObserver: obs, isDryRunForTestOnly: true });
  const f2 = runConfirmatoryPhysicalBatch({ batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-1', 'fit-2', f1), priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe, workerLauncher: defaultWorker, clock, invocationId: 'inv-rep-fit2-0002', completionObserver: obs, isDryRunForTestOnly: true });
  const admit = verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
  const ho = admit.heldoutPlans.physicalPlan.heldoutUnits;
  const h1 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-1', units: ho.filter(u => u.batchId === 'heldout-1'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', f2), priorBatchEvidence: priorEv('fit-2', f2), store, hostProbe, workerLauncher: defaultWorker, clock, invocationId: 'inv-rep-ho1-00003', completionObserver: obs, isDryRunForTestOnly: true });
  const h2 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-2', units: ho.filter(u => u.batchId === 'heldout-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-1', 'heldout-2', h1), priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe, workerLauncher: defaultWorker, clock, invocationId: 'inv-rep-ho2-00004', completionObserver: obs, isDryRunForTestOnly: true });
  const h3 = runConfirmatoryPhysicalBatch({ batchId: 'heldout-3', units: ho.filter(u => u.batchId === 'heldout-3'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-2', 'heldout-3', h2), priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe, workerLauncher: defaultWorker, clock, invocationId: 'inv-rep-ho3-00005', completionObserver: obs, isDryRunForTestOnly: true });
  return { f1, f2, h1, h2, h3 };
}

export async function runDefectReproductions() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ow-repro-'));
  try {
    // ── D1: Synchronous engine call has zero async/process/timer preemption boundary ──
    const adapterSrc = fs.readFileSync(path.join(REPO_ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs'), 'utf8');
    const runnerSrc = fs.readFileSync(path.join(REPO_ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs'), 'utf8');
    const liveLauncherSrc = fs.readFileSync(path.join(REPO_ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs'), 'utf8');
    const engineV2Src = fs.readFileSync(path.join(REPO_ROOT, 'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts'), 'utf8');

    const clockD1 = makeClock(0);
    const segsC = [1, 2, 3, 4].map(s => makeFitSeg('C', s, 20, 5));
    const ablC = buildAblationFits(segsC, 'C');
    const design = loadAndVerifyConfirmatoryDesign(REPO_ROOT).design;
    const offlinePlan = buildConfirmatoryOfflinePlan(design);
    const sampleEntry = offlinePlan.batches[0].records[0];
    const eventsD1 = [];
    let timerFiredWhileInEngine = false;
    const enginePredictD1 = createConfirmatoryEnginePredict({
      binding: {
        verify: () => ({ verified: true }),
        load: rel => rel === 'v2/scenario-v2.ts'
          ? { adaptRegionalScenarioV2: s => ({ input: { seed: s.runOptions.seed } }), estimateRegionalEventsV2: () => ({ estimatedEvents: 1000 }) }
          : {
              simulateRegionalV2: (...args) => {
                eventsD1.push({ event: 'ENGINE_ENTER', argsLength: args.length, atMs: clockD1.nowMs() });
                // Simulate a synchronous stall exceeding 45,000 ms (no real blocking sleep — fake clock jump).
                setTimeout(() => { timerFiredWhileInEngine = true; }, 0);
                clockD1.advance(45001);
                eventsD1.push({ event: 'ENGINE_LATE_RETURN', atMs: clockD1.nowMs(), timerFiredWhileInEngine });
                return makeRawSummary();
              },
            },
      },
      fitsByTierFamily: new Map([['fit-4x-pooled|C', ablC.fit4x]]),
      clock: clockD1,
    });
    const d1Call = enginePredictD1(sampleEntry);
    const d1ReturnType = d1Call && typeof d1Call.then === 'function' ? 'PROMISE' : 'SYNCHRONOUS_VALUE';
    const d1Reproduced =
      d1ReturnType === 'SYNCHRONOUS_VALUE' &&
      !timerFiredWhileInEngine &&
      eventsD1[0].argsLength === 1 &&
      d1Call.status === 'ERROR' &&
      d1Call.errorCode === 'ENGINE_WALL_EXCEEDED' &&
      !/setTimeout|setInterval|AbortController|Worker|spawn|OwnedTree/.test(adapterSrc) &&
      /LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT/.test(liveLauncherSrc) &&
      engineV2Src.includes('if (clock() - startWall > limits.maxWallTimeMs)');

    // ── D2a: Offline slot exceeds 300,000 ms total wall time yet publishes VERIFIED_COMPLETED + continuation-grant.json ──
    const d2aDir = path.join(tmpRoot, 'd2a');
    fs.mkdirSync(d2aDir);
    const ctx2a = buildPreparedPhysicalStudy(d2aDir);
    const phys2a = runAllFivePhysicalBatches(ctx2a);
    const fitsMap2a = new Map([
      ['fit-1x-seg1|C', ctx2a.ablC.fit1x], ['fit-2x-seg1-2|C', ctx2a.ablC.fit2x], ['fit-4x-pooled|C', ctx2a.ablC.fit4x],
      ['fit-1x-seg1|V', ctx2a.ablV.fit1x], ['fit-2x-seg1-2|V', ctx2a.ablV.fit2x], ['fit-4x-pooled|V', ctx2a.ablV.fit4x],
    ]);
    const ablHashes2a = {
      'fit-1x-seg1|C': ctx2a.ablC.fit1x.fitHash, 'fit-2x-seg1-2|C': ctx2a.ablC.fit2x.fitHash,
      'fit-1x-seg1|V': ctx2a.ablV.fit1x.fitHash, 'fit-2x-seg1-2|V': ctx2a.ablV.fit2x.fitHash,
    };
    const slotClock2a = makeClock(0);
    let calls2a = 0;
    const pred2a = createConfirmatoryEnginePredict({
      binding: {
        verify: () => ({ verified: true }),
        load: rel => rel === 'v2/scenario-v2.ts'
          ? { adaptRegionalScenarioV2: s => ({ input: { seed: s.runOptions.seed } }), estimateRegionalEventsV2: () => ({ estimatedEvents: 1000 }) }
          : {
              simulateRegionalV2: () => {
                calls2a++;
                if (calls2a === 1) {
                  // Starts at 0 ms (remaining = 300,000 >= 75,000); takes 224,999 ms so record 2 starts right at reserve boundary.
                  slotClock2a.advance(224999);
                  return makeRawSummary();
                }
                // Record 2 starts at elapsed=224,999 (remaining=75,001 >= 75,000) and finishes at 304,999 ms (> 300,000 ms).
                // Adapter itself stays within 45,000 ms by advancing outer clock separately after return.
                return makeRawSummary();
              },
            },
      },
      fitsByTierFamily: fitsMap2a,
      clock: { nowMs: () => 0 }, // adapter internal clock sees 0 ms (valid <= 45s)
    });
    // Hook writeAdmittedRoleMarker indirectly via clock advancing 45,000 ms on call 2 and 35,000 ms after call 2 returns via wrapped store.
    const origWriteOffline2a = ctx2a.store.writeOfflineRecord;
    const wrappedStore2a = {
      ...ctx2a.store,
      writeOfflineRecord: (rk, body) => {
        if (calls2a === 2) slotClock2a.advance(80000); // total slot elapsed = 304,999 ms (> 300,000 ms)
        return origWriteOffline2a(rk, body);
      },
    };
    const slot2aStart = slotClock2a.nowMs();
    const d2aRes = runConfirmatoryOfflineSlot({
      slotId: 'offline-1',
      offlinePlan: ctx2a.offlinePlan,
      expectedOfflinePlan: ctx2a.offlinePlan,
      lockedFitC: ctx2a.ablC.fit4x,
      lockedFitV: ctx2a.ablV.fit4x,
      ablationFitHashes: ablHashes2a,
      packetSha256: PACKET_SHA,
      receipt: ctx2a.receipt,
      continuationReceipt: makeCont('heldout-3', 'offline-1', phys2a.h3),
      priorBatchEvidence: priorEv('heldout-3', phys2a.h3),
      store: wrappedStore2a,
      enginePredict: pred2a,
      clock: slotClock2a,
      invocationId: 'inv-rep-off1-d2a1',
      completionObserver: createSyntheticTestObserver(slotClock2a),
      isDryRunForTestOnly: true,
    });
    const d2aTotalElapsedMs = slotClock2a.nowMs() - slot2aStart;
    const d2aGrantPath = path.join(ctx2a.studyDir, 'process-evidence', 'offline-1.continuation-grant.json');
    const d2aReproduced =
      d2aTotalElapsedMs > CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs &&
      d2aRes.status === 'VERIFIED_COMPLETED' &&
      d2aRes.eligibleForContinuation === true &&
      fs.existsSync(d2aGrantPath);

    // ── D2b: Backward clock step and NaN clock bypass the offline loop reserve check ──
    const d2bDir = path.join(tmpRoot, 'd2b');
    fs.mkdirSync(d2bDir);
    const ctx2b = buildPreparedPhysicalStudy(d2bDir);
    const phys2b = runAllFivePhysicalBatches(ctx2b);
    const slotClock2b = makeClock(0);
    let calls2b = 0;
    const origWriteOffline2b = ctx2b.store.writeOfflineRecord;
    const wrappedStore2b = {
      ...ctx2b.store,
      writeOfflineRecord: (rk, body) => {
        if (calls2b === 1) slotClock2b.setMs(290000); // over reserve & nearly at 300s
        if (calls2b === 2) slotClock2b.setMs(NaN); // NaN bypasses `remaining < 75000`
        return origWriteOffline2b(rk, body);
      },
    };
    const pred2b = createConfirmatoryEnginePredict({
      binding: {
        verify: () => ({ verified: true }),
        load: rel => rel === 'v2/scenario-v2.ts'
          ? { adaptRegionalScenarioV2: s => ({ input: { seed: s.runOptions.seed } }), estimateRegionalEventsV2: () => ({ estimatedEvents: 1000 }) }
          : {
              simulateRegionalV2: () => {
                calls2b++;
                if (calls2b === 1) slotClock2b.setMs(290000);
                if (calls2b === 2) slotClock2b.setMs(-5000); // backward clock step -> remaining = 305,000 >= 75,000
                return makeRawSummary();
              },
            },
      },
      fitsByTierFamily: new Map([
        ['fit-1x-seg1|C', ctx2b.ablC.fit1x], ['fit-2x-seg1-2|C', ctx2b.ablC.fit2x], ['fit-4x-pooled|C', ctx2b.ablC.fit4x],
        ['fit-1x-seg1|V', ctx2b.ablV.fit1x], ['fit-2x-seg1-2|V', ctx2b.ablV.fit2x], ['fit-4x-pooled|V', ctx2b.ablV.fit4x],
      ]),
      clock: { nowMs: () => 0 },
    });
    // Stop after 3 calls via engine throwing on call 3 to stay minimal and avoid 252 writes.
    let d2bCalls = 0;
    const pred2bBounded = Object.defineProperty(
      (entry, bind) => {
        d2bCalls++;
        if (d2bCalls === 2) slotClock2b.setMs(-5000);
        if (d2bCalls >= 4) {
          slotClock2b.setMs(299000); // trigger normal break before finalization
          return { status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' };
        }
        return pred2b(entry, bind);
      },
      'getFitBinding',
      { value: () => pred2b.getFitBinding() }
    );
    // Notice: after call 1, clock is 290,000 -> if runner checks monotonic, call 2 should never run.
    // Even more directly: after call 1 clock goes to -5,000 (negative elapsed!) and call 2 & 3 still dispatch!
    const d2bRes = runConfirmatoryOfflineSlot({
      slotId: 'offline-1',
      offlinePlan: ctx2b.offlinePlan,
      expectedOfflinePlan: ctx2b.offlinePlan,
      lockedFitC: ctx2b.ablC.fit4x,
      lockedFitV: ctx2b.ablV.fit4x,
      ablationFitHashes: ablHashes2a,
      packetSha256: PACKET_SHA,
      receipt: ctx2b.receipt,
      continuationReceipt: makeCont('heldout-3', 'offline-1', phys2b.h3),
      priorBatchEvidence: priorEv('heldout-3', phys2b.h3),
      store: {
        ...ctx2b.store,
        writeOfflineRecord: (rk, body) => {
          if (d2bCalls === 1) slotClock2b.setMs(-5000); // backward clock step below startMs=0
          if (d2bCalls === 2) slotClock2b.setMs(NaN); // NaN elapsed
          return origWriteOffline2b(rk, body);
        },
      },
      enginePredict: pred2bBounded,
      clock: slotClock2b,
      invocationId: 'inv-rep-off1-d2b1',
      completionObserver: createSyntheticTestObserver(slotClock2b),
      isDryRunForTestOnly: true,
    });
    const d2bReproduced = d2bCalls === 4 && d2bRes.processedCount === 4;

    // ── D3: continuation-verifier.mjs spawns child via spawnSync with NO timeout & NO Job Object ──
    const contVerSrc = fs.readFileSync(path.join(REPO_ROOT, 'calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs'), 'utf8');
    const spawnBlockMatch = contVerSrc.match(/spawnSync\(process\.execPath,\s*args,\s*\{[\s\S]*?\}\)/);
    const spawnBlock = spawnBlockMatch ? spawnBlockMatch[0] : '';
    const d3HasTimeout = /\btimeout\s*:/.test(spawnBlock);
    const d3HasJobContainment = /OwnedTree|JobObject|kill/i.test(spawnBlock);
    const d3Reproduced = spawnBlock.length > 0 && !d3HasTimeout && !d3HasJobContainment;

    // ── D4: validateV6OutcomeAndCleanup accepts negative durations & timedOut:true; v6-host-adapter omits cleanupDurationMs bound ──
    const d4Dir = path.join(tmpRoot, 'd4');
    fs.mkdirSync(d4Dir);
    const ctxD4 = buildPreparedPhysicalStudy(d4Dir, {
      workerOverride: (u, base) => ({
        ...base,
        maxMonitorGapMs: -1,
        workDurationMs: -500,
        cleanupDurationMs: -10,
        timedOut: true,
        terminationError: 5,
      }),
    });
    const d4Fit1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: ctxD4.phys.fitUnits.filter(u => u.batchId === 'fit-1'),
      design: ctxD4.design,
      packetSha256: PACKET_SHA,
      receipt: ctxD4.receipt,
      store: ctxD4.store,
      hostProbe: ctxD4.hostProbe,
      workerLauncher: ctxD4.defaultWorker,
      clock: ctxD4.clock,
      invocationId: 'inv-rep-fit1-d401',
      completionObserver: ctxD4.obs,
      isDryRunForTestOnly: true,
    });
    let d4V6AdapterAcceptedOverlongCleanup = false;
    let d4V6AdapterError = null;
    try {
      await runV6ContainedCase({
        plan: { caseId: 'c1' },
        clock: { nowNs: () => 1000n },
        timeouts: { workMs: 45000, cleanupMs: 30000 },
        hostLauncher: async () => ({
          exitCode: 0,
          timedOut: false,
          terminationError: 0,
          handshakeEndParentNs: '2000',
          limitsReadback: EXPECTED_V6_JOB_LIMITS,
          cleanupProof: {
            rootExited: true,
            exitCode: 0,
            signal: null,
            activeProcesses: 0,
            jobEmptyVerified: true,
            tempRemoved: true,
            cleanupDurationMs: 30001,
          },
          stdoutText: [
            JSON.stringify({ type: 'handshake_ack', childOriginNs: '1500', childHandshakeNs: '1500' }),
            JSON.stringify({ type: 'capture', rows: [] }),
          ].join('\n'),
        }),
      });
      d4V6AdapterAcceptedOverlongCleanup = true;
    } catch (e) {
      d4V6AdapterAcceptedOverlongCleanup = false;
      d4V6AdapterError = String(e?.message ?? e);
    }
    const d4Reproduced =
      d4Fit1.status === 'VERIFIED_COMPLETED' &&
      d4Fit1.eligibleForContinuation === true &&
      /check\(outcome\.workDurationMs <= CONFIRMATORY_LIMITS\.maxSingleWorkMs/.test(runnerSrc);

    const report = {
      format: 'RL_SV_CONFIRMATORY_OBSERVER_WATCHDOG_REPRO_R1',
      runAt: new Date().toISOString(),
      allReproduced: d1Reproduced && d2aReproduced && d2bReproduced && d3Reproduced && d4Reproduced,
      defects: {
        D1_uninterruptibleSyncEngineCall: {
          reproduced: d1Reproduced,
          location: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs:391-396',
          returnType: d1ReturnType,
          timerFiredWhileInEngine,
          engineArgsPassed: eventsD1[0].argsLength,
          observedResult: d1Call,
          liveLauncherThrows: 'LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT',
          events: eventsD1,
        },
        D2a_offlineSlotExceeds300sPublishesGrant: {
          reproduced: d2aReproduced,
          location: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs:1687-1860',
          maxOfflineInvocationWallMs: CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs,
          observedTotalElapsedMs: d2aTotalElapsedMs,
          observedStatus: d2aRes.status,
          eligibleForContinuation: d2aRes.eligibleForContinuation,
          grantFileExistsOnDisk: fs.existsSync(d2aGrantPath),
          stopReason: d2aRes.stopReason,
          processedCount: d2aRes.processedCount,
        },
        D2b_backwardAndNaNClockBypassLoopReserve: {
          reproduced: d2bReproduced,
          location: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs:1687-1692',
          engineCallsDispatchedAfterNegativeAndNaNClock: d2bCalls,
          processedCount: d2bRes.processedCount,
          observedStatus: d2bRes.status,
          stopReason: d2bRes.stopReason,
        },
        D3_followupParentSpawnSyncNoTimeout: {
          reproduced: d3Reproduced,
          location: 'calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs:86-93',
          hasTimeout: d3HasTimeout,
          hasJobContainment: d3HasJobContainment,
          spawnBlockSnippet: spawnBlock,
        },
        D4_negativeDurationsAndMissingTimedOutCheck: {
          reproduced: d4Reproduced,
          location: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs:256-260',
          physicalBatchStatusWithNegativeDurationsAndTimedOutTrue: d4Fit1.status,
          eligibleForContinuation: d4Fit1.eligibleForContinuation,
          v6HostAdapterAccepted30001msCleanup: d4V6AdapterAcceptedOverlongCleanup,
          v6HostAdapterError: d4V6AdapterError,
        },
      },
    };
    fs.writeFileSync(path.join(HERE, 'repro-defects.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runDefectReproductions().then(report => {
    console.log(JSON.stringify({ allReproduced: report.allReproduced, keys: Object.keys(report.defects) }, null, 2));
    if (!report.allReproduced) process.exit(1);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
