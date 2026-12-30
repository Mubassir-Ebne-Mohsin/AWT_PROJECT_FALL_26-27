import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verifySavedTimingRunV3 } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const p = (rel) => path.join(root, rel);
const shaFile = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

const runRel = 'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1';
const ledgerRel = 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json';
const outputPath = path.join(__dirname, 'diagnosis-evidence.json');
assert.equal(fs.existsSync(outputPath), false, `Exclusive output already exists: ${outputPath}`);

// 1. Verify saved byte hashes of all 13 run artifacts & read ledger/run files read-only
const verifiedRun = verifySavedTimingRunV3(p(runRel));
assert.equal(verifiedRun.verified, true);
assert.equal(verifiedRun.files, 13);

const ledger = readJson(ledgerRel);
const registration = readJson(`${runRel}/registration.json`);
const report = readJson(`${runRel}/report.json`);
const summaries = readJson(`${runRel}/summaries.json`);
const manifest = readJson(`${runRel}/manifest.json`);
const raw = readJson(`${runRel}/raw/timer-r1-baseline-40-seed9103.json`);

// 2. Recompute exact preflight + Cell 1 monitoring sample durations, IPC delays, and headroom
const pre = registration.preflightHost;
const preflightDurationMs = pre.callEnd - pre.callStart;

const anchorW = raw.resourceWorkerAnchorAt;
const sampleRows = raw.commonResources.map((s) => {
  const durationMs = s.sampleEndParentOrWorker - s.sampleStartParentOrWorker;
  const workerSendOverheadMs = s.workerSentAt - s.sampleEndParentOrWorker;
  const ipcDeliveryMs = s.parentReceivedAt - s.workerSentAt;
  const plannedTargetWorker = s.plannedTickOffsetMs === 0 ? null : anchorW + s.plannedTickOffsetMs;
  const startDelayAfterTargetMs = plannedTargetWorker === null ? null : s.sampleStartParentOrWorker - plannedTargetWorker;
  const nextTickTargetWorker = s.plannedTickOffsetMs === 0 ? null : anchorW + s.plannedTickOffsetMs + 1000;
  const headroomBeforeNextTickMs = nextTickTargetWorker === null ? null : nextTickTargetWorker - s.sampleEndParentOrWorker;
  return {
    plannedTickOffsetMs: s.plannedTickOffsetMs,
    satisfiedByPreAnchor: s.satisfiedByPreAnchor,
    startMs: s.sampleStartParentOrWorker,
    endMs: s.sampleEndParentOrWorker,
    durationMs,
    workerSendOverheadMs,
    ipcDeliveryMs,
    startDelayAfterTargetMs,
    headroomBeforeNextTickMs,
    availableMiB: s.availableMiB,
    acPower: s.acPower,
    valid: s.valid,
    cleanupComplete: s.cleanupComplete,
  };
});

const allCompletedQueryDurationsMs = [preflightDurationMs, ...sampleRows.map((x) => x.durationMs)];
const meanQueryDurationMs =
  allCompletedQueryDurationsMs.reduce((a, b) => a + b, 0) / allCompletedQueryDurationsMs.length;

const skipped = raw.skippedTicks[0];
assert.ok(skipped, 'expected skipped tick at offset 5000');
const tick4000TargetWorker = anchorW + 4000;
const tick5000TargetWorker = anchorW + 5000;
const tick5000FireDelayMs = skipped.atWorker - tick5000TargetWorker;
const skippedIpcDeliveryMs = skipped.atParent - skipped.atWorker;
const minTick4000ElapsedAtOverlapMs = skipped.atWorker - Math.max(tick4000TargetWorker, sampleRows.at(-1).endMs);

// 3. Recompute Cell 1 abort / cleanup / freshness timeline
const lastCompletedCaptureMs = sampleRows.at(-1).startMs;
const lastCompletedCaptureExact = raw.commonResources.at(-1).memoryCapturedAt;
const finalCaptureGapMs = raw.endParent - lastCompletedCaptureExact;
const abortElapsedFromAnchorMs = raw.endParent - raw.anchorParent;

// 4. Recompute dispatch timing on the 211 roots dispatched BEFORE overlap vs 308 cancelled after abort
const sentRoots = raw.roots.filter((r) => r.sentParent !== null);
const unsentRoots = raw.roots.filter((r) => r.sentParent === null);
const delays = sentRoots.map((r) => r.sentParent - r.scheduledParent);
const sortedDelays = [...delays].sort((a, b) => a - b);
const q = (arr, f) => arr[Math.ceil(f * arr.length) - 1];
const cbToSend = sentRoots.map((r) => r.callbackToSendMs).sort((a, b) => a - b);
const cbEntries = sentRoots.map((r) => r.callbacks.at(-1).entryParent);
const consecutiveCbGaps = [];
for (let i = 1; i < cbEntries.length; i++) consecutiveCbGaps.push(cbEntries[i] - cbEntries[i - 1]);

// Group callbacks into ~2ms bursts to check Windows ~15.625ms tick quantization
const bursts = [];
for (const t of cbEntries) {
  if (!bursts.length || t - bursts.at(-1).last > 2) bursts.push({ first: t, last: t, count: 1 });
  else {
    bursts.at(-1).last = t;
    bursts.at(-1).count++;
  }
}
const burstSpacings = [];
for (let i = 1; i < bursts.length; i++) burstSpacings.push(bursts[i].first - bursts[i - 1].first);
const singleTickSpacings = burstSpacings.filter((d) => d >= 14 && d <= 17.5);

const evidence = {
  date: '2026-12-01',
  kind: 'checkpoint3-screen1-diagnosis-evidence',
  head: 'f22701d',
  readOnlyPreservation: {
    savedRunVerifiedFiles: verifiedRun.files,
    savedRunVerified: verifiedRun.verified,
    ledgerSha256: shaFile(ledgerRel),
    ledger,
    manifest,
    reportSha256: shaFile(`${runRel}/report.json`),
    summariesSha256: shaFile(`${runRel}/summaries.json`),
    rawCell1Sha256: shaFile(`${runRel}/raw/timer-r1-baseline-40-seed9103.json`),
    registrationSha256: shaFile(`${runRel}/registration.json`),
    sourceStable: report.sourceStable,
    classification: report.classification,
    abortReason: report.abortReason,
  },
  initiatingFailureTimeline: {
    clockOriginSkewMs: {
      parentVsResource: raw.parentTimeOrigin - raw.resourceWorkerTimeOrigin,
      parentVsEcho: raw.parentTimeOrigin - raw.echoWorkerTimeOrigin,
    },
    preflightQuery: {
      callStart: pre.callStart,
      callEnd: pre.callEnd,
      durationMs: preflightDurationMs,
      availableMiB: pre.availableMiB,
      acPower: pre.acPower,
      valid: pre.valid,
    },
    completedCell1Samples: sampleRows,
    completedPowerQueryStatsMs: {
      count: allCompletedQueryDurationsMs.length,
      min: Math.min(...allCompletedQueryDurationsMs),
      mean: meanQueryDurationMs,
      max: Math.max(...allCompletedQueryDurationsMs),
    },
    overlapEvent: {
      inFlightTickOffsetMs: 4000,
      inFlightTickTargetWorkerMs: tick4000TargetWorker,
      skippedTickOffsetMs: skipped.tickOffsetMs,
      skippedTickTargetWorkerMs: tick5000TargetWorker,
      skippedAtWorkerMs: skipped.atWorker,
      skippedFireDelayAfterTargetMs: tick5000FireDelayMs,
      skippedAtParentMs: skipped.atParent,
      skippedIpcDeliveryMs,
      minInFlightDurationAtOverlapMs: minTick4000ElapsedAtOverlapMs,
      brokerFinalShutdownReqId: raw.broker.shutdown.reply.reqId,
      brokerReqIdAccounting: '1:hello; 2-4:tick0(launch/resume/verify); 5-7:tick1000; 8-10:tick2000; 11-13:tick3000; 14-15:tick4000(launch/resume still running at overlap); 16:setCleanupCutoff; 17:terminate(tick4000); 18:verify(tick4000); 19:shutdown',
    },
    cleanupAndResourceHealth: {
      cleanupComplete: raw.cleanupComplete,
      cleanupDurationMs: raw.cleanup.durationMs,
      brokerExitCode: raw.broker.shutdown.exitCode,
      brokerInBudgetVerified: raw.broker.shutdown.inBudgetVerified,
      unresolvedContainers: raw.broker.unresolvedContainers,
      parentEluUtilization: raw.eluDelta.utilization,
      beginRoundTripMs: raw.beginRoundTripMs,
      minObservedAvailableMiB: Math.min(...sampleRows.map((x) => x.availableMiB)),
      allCompletedSamplesAcPowerTrue: sampleRows.every((x) => x.acPower === true),
    },
  },
  reasonClassification: {
    initiating: ['collector failure: COMMON_MONITOR_OVERLAP', 'skipped monitoring tick'],
    downstreamOfEarlyAbort: [
      'send chronology',
      'missing sends',
      'insufficient observation roots',
      'end deadline',
      'cell-end trace: missing due callback',
      'cell-end trace: unexpected cancel on due timer',
      'common: missing planned tick',
      'common: final capture freshness gap',
    ],
    downstreamMetrics: {
      abortElapsedFromAnchorMs,
      expectedCellDurationMs: 15000,
      sentRoots: sentRoots.length,
      unsentRootsCancelled: unsentRoots.length,
      firstUnsentRootId: unsentRoots[0]?.id ?? null,
      firstUnsentCancelAtParentMs: unsentRoots[0]?.cancels?.[0]?.atParent ?? null,
      cellEndCancelAtParentMs: raw.cellEndTrace.cancels[0]?.atParent ?? null,
      lastCompletedCaptureAtMs: lastCompletedCaptureExact,
      endParentMs: raw.endParent,
      finalCaptureGapMs,
      freshnessLimitMs: 2000,
      remainingCellsNotExecuted: report.artifacts.filter((a) => a.notExecuted).length,
    },
  },
  independentPreAbortDispatchObservation: {
    scope: '211 clean baseline-40 roots dispatched prior to COMMON_MONITOR_OVERLAP (zero parent monitoring, zero echo IPC, 0.92% parent ELU)',
    sentCount: sentRoots.length,
    earlySends: delays.filter((d) => d < 0).length,
    totalDispatchRearms: sentRoots.reduce((a, r) => a + r.rearmCounts.dispatch, 0),
    summaryFromRun: summaries[0].dispatch.full,
    observationFromRun: summaries[0].dispatch.observation,
    warmupFromRun: summaries[0].dispatch.warmup,
    recomputedFull: {
      min: sortedDelays[0],
      p50: q(sortedDelays, 0.5),
      p95: q(sortedDelays, 0.95),
      p99: q(sortedDelays, 0.99),
      max: sortedDelays.at(-1),
    },
    rootsOver5ms: delays.filter((d) => d > 5).length,
    rootsOver15ms: delays.filter((d) => d > 15).length,
    medianCallbackToSendMs: cbToSend[Math.floor(cbToSend.length / 2)],
    maxCallbackToSendMs: cbToSend.at(-1),
    distinctWakeupBursts: bursts.length,
    singleTickBurstSpacings14to17_5msCount: singleTickSpacings.length,
    medianSingleTickBurstSpacingMs:
      singleTickSpacings.length
        ? [...singleTickSpacings].sort((a, b) => a - b)[Math.floor(singleTickSpacings.length / 2)]
        : null,
  },
  physicalExecutionPerformedByDiagnosis: false,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      savedRunVerifiedFiles: verifiedRun.files,
      completedPowerQueryStatsMs: evidence.initiatingFailureTimeline.completedPowerQueryStatsMs,
      overlapEvent: evidence.initiatingFailureTimeline.overlapEvent,
      finalCaptureGapMs,
      independentPreAbortDispatch: {
        sentCount: evidence.independentPreAbortDispatchObservation.sentCount,
        p50: evidence.independentPreAbortDispatchObservation.recomputedFull.p50,
        p99: evidence.independentPreAbortDispatchObservation.recomputedFull.p99,
        max: evidence.independentPreAbortDispatchObservation.recomputedFull.max,
        medianSingleTickBurstSpacingMs:
          evidence.independentPreAbortDispatchObservation.medianSingleTickBurstSpacingMs,
      },
    },
    null,
    2,
  ),
);
