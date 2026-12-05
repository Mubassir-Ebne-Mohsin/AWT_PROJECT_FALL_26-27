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
const outputPath = path.join(__dirname, 'diagnosis-v2-evidence.json');
assert.equal(fs.existsSync(outputPath), false, `Exclusive output already exists: ${outputPath}`);

// 1. Verify all 13 saved run manifest files and preserved historical artifacts byte-for-byte
const verifiedRun = verifySavedTimingRunV3(p(runRel));
assert.equal(verifiedRun.verified, true, 'Saved run manifest verification failed');
assert.equal(verifiedRun.files, 13, 'Expected exactly 13 verified saved run files');

const expectedPreservedHashes = {
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json':
    '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
  'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1/report.json':
    '076ab7ea9deb1b8182b4b2217b5cb07328606b06a6a2d91fcaf832f847fcd483',
  'docs/REGION-LAB-TIMING-R1-SCREEN1-DIAGNOSIS-2026-12-01.md':
    '5256d25d13b3f840ca8ebc7b38032b70f9c3b7cdf8182ae7d658e6d6d2347899',
  'docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-20261201/analyze-screen1.mjs':
    '69ea7ff0a2c19c21761a9c1559097b6522e90368198c700ce16749bfbd7d9e23',
  'docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-20261201/diagnosis-evidence.json':
    '43b9af7700f66081e18f17fe52149248f262b32bd631cfdcfffd464156350c7f',
  'docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-20261201/HANDOFF.md':
    '513bc47ceb432551b4723bc05e0144794f988113facd3fc74e51b9127e305e8d',
  'docs/CODEX-SCREEN1-DIAGNOSIS-REVIEW-2026-12-01.md':
    '396fe1b04bd191c80100215a62fd448c510002786ab1107474dcd38f90f4a5e4',
  'calibration/region-lab/timing-feasibility-r1.proposed.json':
    'd8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a',
  'calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json':
    '4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3',
  'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs':
    '145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8',
  'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe':
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
};
const verifiedPreservedHashes = {};
for (const [rel, expected] of Object.entries(expectedPreservedHashes)) {
  const actual = shaFile(rel);
  assert.equal(actual, expected, `Preserved artifact hash mismatch for ${rel}`);
  verifiedPreservedHashes[rel] = actual;
}

const ledger = readJson(ledgerRel);
const registration = readJson(`${runRel}/registration.json`);
const report = readJson(`${runRel}/report.json`);
const summaries = readJson(`${runRel}/summaries.json`);
const manifest = readJson(`${runRel}/manifest.json`);
const raw = readJson(`${runRel}/raw/timer-r1-baseline-40-seed9103.json`);

// Helper quantiles
const nearestRank = (sorted, f) => sorted[Math.ceil(f * sorted.length) - 1];
const exactMedian = (sorted) => {
  assert.ok(sorted.length > 0, 'Cannot compute median of empty array');
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// 2. Complete host-sampler lifecycle durations (callEnd - callStart in timing-r1-native-v3.mjs:812-828)
// Measures: memory read + contained launch/registration + child execution/output + exit verification + cleanup.
// NOT isolated cold PowerShell startup or PowerShell API execution time.
const pre = registration.preflightHost;
const preflightLifecycleDurationMs = pre.callEnd - pre.callStart;

const anchorW = raw.resourceWorkerAnchorAt;
const completedCell1Samples = raw.commonResources.map((s) => {
  const lifecycleDurationMs = s.sampleEndParentOrWorker - s.sampleStartParentOrWorker;
  const workerSendOverheadMs = s.workerSentAt - s.sampleEndParentOrWorker;
  const ipcDeliveryMs = s.parentReceivedAt - s.workerSentAt;
  const plannedTargetWorker = s.plannedTickOffsetMs === 0 ? null : anchorW + s.plannedTickOffsetMs;
  const startDelayAfterTargetMs = plannedTargetWorker === null ? null : s.sampleStartParentOrWorker - plannedTargetWorker;
  const nextTickTargetWorker = s.plannedTickOffsetMs === 0 ? null : anchorW + s.plannedTickOffsetMs + 1000;
  const headroomBeforeNextTickTargetMs = nextTickTargetWorker === null ? null : nextTickTargetWorker - s.sampleEndParentOrWorker;
  return {
    plannedTickOffsetMs: s.plannedTickOffsetMs,
    satisfiedByPreAnchor: s.satisfiedByPreAnchor,
    startMs: s.sampleStartParentOrWorker,
    endMs: s.sampleEndParentOrWorker,
    lifecycleDurationMs,
    workerSendOverheadMs,
    ipcDeliveryMs,
    startDelayAfterTargetMs,
    headroomBeforeNextTickTargetMs,
    availableMiB: s.availableMiB,
    logicalCpus: s.logicalCpus,
    acPower: s.acPower,
    valid: s.valid,
    cleanupComplete: s.cleanupComplete,
  };
});

const allCompletedLifecycleDurationsMs = [
  preflightLifecycleDurationMs,
  ...completedCell1Samples.map((x) => x.lifecycleDurationMs),
];
const meanLifecycleDurationMs =
  allCompletedLifecycleDurationsMs.reduce((a, b) => a + b, 0) / allCompletedLifecycleDurationsMs.length;

// 3. Overlap event & synthetic duration-bound inference check (Codex R1)
const skipped = raw.skippedTicks[0];
assert.ok(skipped, 'Expected skipped tick record at offset 5000');
assert.equal(skipped.tickOffsetMs, 5000, 'Expected skipped tick offset 5000');

const tick4000TargetWorker = anchorW + 4000;
const tick5000TargetWorker = anchorW + 5000;
const tick5000FireDelayAfterTargetMs = skipped.atWorker - tick5000TargetWorker;
const skippedIpcDeliveryMs = skipped.atParent - skipped.atWorker;

// Correct bound: because actual tick 4000 start is NOT recorded and any deadline-respecting start satisfies
// actualStart >= plannedTarget, (skipped.atWorker - plannedTarget) is an UPPER BOUND on elapsed time since
// actualStart, NOT a lower bound on tick 4000 duration.
const elapsedSincePlannedTick4000TargetMs = skipped.atWorker - tick4000TargetWorker;
const elapsedSinceTick3000EndMs = skipped.atWorker - completedCell1Samples.at(-1).endMs;

function runDurationBoundInferenceAssertion(plannedTargetMs, skippedAtMs) {
  const upperBoundMs = skippedAtMs - plannedTargetMs;
  const hypotheticalStartDelayMs = 20;
  const hypotheticalActualStartMs = plannedTargetMs + hypotheticalStartDelayMs;
  const hypotheticalElapsedMs = skippedAtMs - hypotheticalActualStartMs;

  // For any actualStart >= plannedTarget, elapsed = skippedAt - actualStart <= skippedAt - plannedTarget.
  assert.ok(hypotheticalActualStartMs >= plannedTargetMs, 'Counterexample start must satisfy actualStart >= plannedTarget');
  assert.ok(hypotheticalElapsedMs <= upperBoundMs, 'Elapsed time since actualStart must not exceed upper bound');
  assert.ok(
    upperBoundMs > 1000 && hypotheticalElapsedMs < 1000,
    'Counterexample must demonstrate elapsed < 1000ms despite skippedAt - plannedTarget > 1000ms',
  );

  // Explicitly assert that treating upperBoundMs as a lower bound fails on the counterexample.
  let invalidLowerBoundCaught = false;
  try {
    assert.ok(
      hypotheticalElapsedMs >= upperBoundMs,
      'INVALID_LOWER_BOUND_INFERENCE: elapsed cannot be lower-bounded by skippedAt - plannedTarget',
    );
  } catch (err) {
    assert.ok(err instanceof assert.AssertionError);
    invalidLowerBoundCaught = true;
  }
  assert.equal(invalidLowerBoundCaught, true, 'Invalid lower-bound inference must fail assertion');

  return {
    passed: true,
    plannedTargetMs,
    skippedAtMs,
    elapsedSincePlannedTargetUpperBoundMs: upperBoundMs,
    logicalCounterexampleOnly: true,
    reconstructedActualStart: false,
    hypotheticalStartDelayMs,
    hypotheticalActualStartMs,
    hypotheticalElapsedMs,
    provesUpperBoundNotLowerBound: true,
    invalidLowerBoundCaught,
  };
}

const durationBoundInferenceAssertion = runDurationBoundInferenceAssertion(
  tick4000TargetWorker,
  skipped.atWorker,
);

// 4. Abort, cleanup, and freshness timeline
const lastCompletedCaptureExact = raw.commonResources.at(-1).memoryCapturedAt;
const finalCaptureGapMs = raw.endParent - lastCompletedCaptureExact;
const abortElapsedFromAnchorMs = raw.endParent - raw.anchorParent;

// 5. Partial pre-abort dispatch observations (211 sent roots; invalid early-aborted prefix, NOT full-cell result)
const sentRoots = raw.roots.filter((r) => r.sentParent !== null);
const unsentRoots = raw.roots.filter((r) => r.sentParent === null);
const delays = sentRoots.map((r) => r.sentParent - r.scheduledParent);
const sortedDelays = [...delays].sort((a, b) => a - b);
const cbToSend = sentRoots.map((r) => r.callbackToSendMs).sort((a, b) => a - b);
const cbEntries = sentRoots.map((r) => r.callbacks.at(-1).entryParent);

// Group callbacks separated by <= 2ms into bursts and compute FULL unfiltered inter-burst spacing distribution
const bursts = [];
for (const t of cbEntries) {
  if (!bursts.length || t - bursts.at(-1).last > 2) bursts.push({ first: t, last: t, count: 1 });
  else {
    bursts.at(-1).last = t;
    bursts.at(-1).count++;
  }
}
const allBurstSpacings = [];
for (let i = 1; i < bursts.length; i++) allBurstSpacings.push(bursts[i].first - bursts[i - 1].first);
const sortedAllBurstSpacings = [...allBurstSpacings].sort((a, b) => a - b);

const band14to17_5Spacings = allBurstSpacings.filter((d) => d >= 14 && d <= 17.5);
const sortedBand14to17_5Spacings = [...band14to17_5Spacings].sort((a, b) => a - b);

assert.equal(allBurstSpacings.length, 156, 'Expected 156 unfiltered inter-burst spacings');
assert.equal(band14to17_5Spacings.length, 75, 'Expected 75 spacings inside 14-17.5ms band');

const evidence = {
  date: '2026-12-01',
  kind: 'checkpoint3-screen1-diagnosis-v2-evidence',
  supersedesVersionForInterpretation: 'checkpoint3-diagnosis-20261201 (preserved untouched byte-for-byte)',
  codexReviewAddressed: 'docs/CODEX-SCREEN1-DIAGNOSIS-REVIEW-2026-12-01.md',
  head: 'f22701d',
  readOnlyPreservation: {
    savedRunVerifiedFiles: verifiedRun.files,
    savedRunVerified: verifiedRun.verified,
    preservedArtifactHashesVerified: verifiedPreservedHashes,
    ledger,
    manifest,
    sourceStable: report.sourceStable,
    classification: report.classification,
    abortReason: report.abortReason,
  },
  observedFacts: {
    clockOriginSkewMs: {
      parentVsResource: raw.parentTimeOrigin - raw.resourceWorkerTimeOrigin,
      parentVsEcho: raw.parentTimeOrigin - raw.echoWorkerTimeOrigin,
    },
    completeHostSamplerLifecycleNote:
      'callEnd - callStart in timing-r1-native-v3.mjs:812-828 measures the complete host-sampler lifecycle (memory read + contained launch/registration + child execution/output + exit verification + cleanup), NOT isolated cold PowerShell startup or PowerShell API execution time.',
    preflightCompleteLifecycle: {
      callStart: pre.callStart,
      callEnd: pre.callEnd,
      lifecycleDurationMs: preflightLifecycleDurationMs,
      availableMiB: pre.availableMiB,
      logicalCpus: pre.logicalCpus,
      acPower: pre.acPower,
      valid: pre.valid,
    },
    completedCell1SamplerLifecycles: completedCell1Samples,
    completedSamplerLifecycleStatsMs: {
      count: allCompletedLifecycleDurationsMs.length,
      min: Math.min(...allCompletedLifecycleDurationsMs),
      mean: meanLifecycleDurationMs,
      max: Math.max(...allCompletedLifecycleDurationsMs),
    },
    overlapTrigger: {
      mechanism:
        'At worker tick 5000 (atWorker=8434.0899ms), sampleInFlight remained true (covering the tick-4000 sampling promise and settlement in timing-r1-workers-v3.mjs:67-87). Worker emitted resource-skipped-tick (lines 72-75) and parent aborted with COMMON_MONITOR_OVERLAP (timing-r1-collector-v3.mjs:186-189).',
      inFlightTickOffsetMs: 4000,
      inFlightTickPlannedTargetWorkerMs: tick4000TargetWorker,
      actualTick4000StartRecorded: false,
      skippedTickOffsetMs: skipped.tickOffsetMs,
      skippedTickPlannedTargetWorkerMs: tick5000TargetWorker,
      skippedAtWorkerMs: skipped.atWorker,
      skippedFireDelayAfterTargetMs: tick5000FireDelayAfterTargetMs,
      skippedAtParentMs: skipped.atParent,
      skippedIpcDeliveryMs,
      elapsedSincePlannedTick4000TargetMs,
      elapsedSincePlannedTick4000TargetBoundType: 'upper_bound_only_not_lower_bound',
      elapsedSinceTick3000EndMs,
      brokerFinalShutdownReqId: raw.broker.shutdown.reply.reqId,
      brokerReqIdScopeNote:
        'reqId=19 is consistent with a broker query lifecycle across pre-anchor + ticks 1000..4000 + cleanup (hello, launch/resume/verify cycles, set-cleanup-cutoff, terminate, verify, shutdown), but is NOT a per-command timestamped start/exit trace proving exact child execution state at 8434.0899ms.',
    },
    durationBoundInferenceAssertion,
    cleanupAndCompletedResourceGates: {
      cleanupComplete: raw.cleanupComplete,
      cleanupDurationMs: raw.cleanup.durationMs,
      brokerExitCode: raw.broker.shutdown.exitCode,
      brokerInBudgetVerified: raw.broker.shutdown.inBudgetVerified,
      unresolvedContainers: raw.broker.unresolvedContainers,
      parentEventLoopUtilizationOnly: raw.eluDelta.utilization,
      parentEluScopeNote:
        'eluDelta.utilization measures parent Node event-loop activity only, NOT host/system CPU or process CPU utilization.',
      beginRoundTripMs: raw.beginRoundTripMs,
      logicalCpusCapacityCountOnly: pre.logicalCpus,
      completedSamplesRecordedGateFailures: 0,
      preflightAvailableMiB: pre.availableMiB,
      minCompletedCell1AvailableMiB: Math.min(...completedCell1Samples.map((x) => x.availableMiB)),
      allCompletedSamplesAcPowerTrue: completedCell1Samples.every((x) => x.acPower === true),
      causalScopeNote:
        'No recorded RAM, logical-CPU-count, or AC-power gate failure occurred in completed samples. This does NOT causally rule out transient host scheduling pressure, system CPU load, or unrecorded state during the unfinished tick-4000 sample.',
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
    partialPreAbortDispatchObservation: {
      scopeNote:
        'Partial prefix of 211 sent roots from early-aborted Cell 1 (timer-r1-baseline-40-seed9103). Not a valid full-cell acceptance result. Baseline mode still includes common resource-worker monitoring.',
      sentCount: sentRoots.length,
      earlySends: delays.filter((d) => d < 0).length,
      totalDispatchRearms: sentRoots.reduce((a, r) => a + r.rearmCounts.dispatch, 0),
      summaryFromRun: summaries[0].dispatch.full,
      observationFromRun: summaries[0].dispatch.observation,
      warmupFromRun: summaries[0].dispatch.warmup,
      recomputedFull: {
        min: sortedDelays[0],
        p50: nearestRank(sortedDelays, 0.5),
        p75: nearestRank(sortedDelays, 0.75),
        p90: nearestRank(sortedDelays, 0.9),
        p95: nearestRank(sortedDelays, 0.95),
        p99: nearestRank(sortedDelays, 0.99),
        max: sortedDelays.at(-1),
      },
      rootsOver5ms: delays.filter((d) => d > 5).length,
      rootsOver15ms: delays.filter((d) => d > 15).length,
      medianCallbackToSendMs: exactMedian(cbToSend),
      maxCallbackToSendMs: cbToSend.at(-1),
      distinctWakeupBursts: bursts.length,
      unfilteredBurstSpacings: {
        count: sortedAllBurstSpacings.length,
        min: sortedAllBurstSpacings[0],
        p25NearestRank: nearestRank(sortedAllBurstSpacings, 0.25),
        medianExact: exactMedian(sortedAllBurstSpacings),
        p50NearestRank: nearestRank(sortedAllBurstSpacings, 0.5),
        p75NearestRank: nearestRank(sortedAllBurstSpacings, 0.75),
        p90NearestRank: nearestRank(sortedAllBurstSpacings, 0.9),
        max: sortedAllBurstSpacings.at(-1),
      },
      selectedBand14to17_5msSubset: {
        count: sortedBand14to17_5Spacings.length,
        fractionOfAllBurstSpacings: sortedBand14to17_5Spacings.length / sortedAllBurstSpacings.length,
        conditionalMedianExact: exactMedian(sortedBand14to17_5Spacings),
        conditionalP50NearestRank: nearestRank(sortedBand14to17_5Spacings, 0.5),
        note: 'Conditional subset only; preselecting 14-17.5ms cannot independently establish OS timer resolution or prove the cause of dispatch lateness.',
      },
    },
  },
  missingEvidence: [
    'Actual tick-4000 sample start timestamp was never recorded in commonResources because tick 4000 did not complete before early abort.',
    'Sub-phase timing inside timing-r1-native-v3.mjs:812-828 (readMem, broker launch/resume IPC, child startup/CLR/API execution, exit verification, cleanupScope) was not separately timestamped.',
    'Per-command timestamped broker RPC start/exit trace was not retained, so child execution state at the exact overlap instant (8434.0899ms) is not directly proven.',
    'Host/system CPU utilization, process CPU utilization, and OS scheduler contention during ticks 0-4000 were not measured.',
    'OS timer resolution (e.g., NtQueryTimerResolution) was not measured, and no controlled comparison without common resource-worker monitoring was run.',
    'Unmeasured R2 candidate latency: no isolated controlled measurement exists yet for a lightweight Win32 GetSystemPowerStatus helper or broker lifecycle.',
  ],
  hypothesesNotProvenByScreen1: [
    {
      id: 'H1_POWER_QUERY_LIFECYCLE_DOMINANCE',
      statement:
        'A large portion of the 888.67-989.77ms complete host-sampler lifecycle may stem from launching WindowsPowerShell and loading System.Windows.Forms on each 1000ms tick, leaving narrow headroom (11.77-111.07ms on completed ticks 1000-3000) before the next 1000ms target.',
      status: 'plausible_unpartitioned_hypothesis_requires_isolated_subphase_or_candidate_measurement',
    },
    {
      id: 'H2_WINDOWS_TIMER_GRANULARITY_ON_PARTIAL_PREFIX',
      statement:
        'Default Windows system timer granularity (~15.625ms) and/or concurrent host activity from common resource-worker monitoring may contribute to the observed partial-prefix dispatch lateness (211-root p99=15.7271ms, 75/156 inter-burst spacings in 14-17.5ms, unfiltered median 30.8513ms).',
      status: 'unverified_hypothesis_does_not_prove_future_full_screen_outcome_and_does_not_justify_relaxing_5ms_50ms_gates',
    },
    {
      id: 'H3_LIGHTWEIGHT_NATIVE_POWER_HELPER_CANDIDATE',
      statement:
        'Replacing per-tick WindowsPowerShell + System.Windows.Forms with a tiny single-purpose Win32 GetSystemPowerStatus executable inside the existing Job Object containment model is a prospective R2 candidate to reduce host-sampler lifecycle duration while preserving the 1000ms cadence and all timing/resource/cleanup gates.',
      status: 'unmeasured_engineering_candidate_no_promised_latency_requires_owner_approval_and_isolated_controlled_native_validation',
    },
  ],
  physicalExecutionPerformedByDiagnosis: false,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      savedRunVerifiedFiles: verifiedRun.files,
      preservedArtifactsVerifiedCount: Object.keys(verifiedPreservedHashes).length,
      completedSamplerLifecycleStatsMs: evidence.observedFacts.completedSamplerLifecycleStatsMs,
      overlapTrigger: {
        inFlightTickPlannedTargetWorkerMs: evidence.observedFacts.overlapTrigger.inFlightTickPlannedTargetWorkerMs,
        skippedAtWorkerMs: evidence.observedFacts.overlapTrigger.skippedAtWorkerMs,
        actualTick4000StartRecorded: evidence.observedFacts.overlapTrigger.actualTick4000StartRecorded,
        elapsedSincePlannedTick4000TargetMs: evidence.observedFacts.overlapTrigger.elapsedSincePlannedTick4000TargetMs,
        elapsedSincePlannedTick4000TargetBoundType:
          evidence.observedFacts.overlapTrigger.elapsedSincePlannedTick4000TargetBoundType,
      },
      durationBoundInferenceAssertion: evidence.observedFacts.durationBoundInferenceAssertion,
      unfilteredBurstSpacings: evidence.observedFacts.partialPreAbortDispatchObservation.unfilteredBurstSpacings,
      selectedBand14to17_5msSubset: evidence.observedFacts.partialPreAbortDispatchObservation.selectedBand14to17_5msSubset,
    },
    null,
    2,
  ),
);
