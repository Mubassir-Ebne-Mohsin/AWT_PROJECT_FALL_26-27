import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { authorizationR2, ensureR2, finiteR2, hashR2 } from './timing-r2-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import { DeadlineTimers } from './timing-r1-timers.mjs';
import {
  OwnedHostSamplerR2,
  STAGE_B_PHASE1_TICK_OFFSETS_MS,
  checkSubPhaseMonotonicityR2,
} from './timing-r2-host-sampler.mjs';
import {
  BROKER_V3_SOURCE_SHA,
  POWER_HELPER_SOURCE_SHA,
  Win32JobBrokerClientV3,
} from './timing-r2-win32-broker-client-v3.mjs';

const SHA64 = /^[a-f0-9]{64}$/;
export const PINNED_CSC_SHA256 = '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00';
export const STAGE_B_PHASE2_TICK_OFFSETS_MS = Object.freeze(
  Array.from({ length: 15 }, (_, i) => i * 1000),
);

function nearestRank(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.ceil(p * sorted.length) - 1];
}

/**
 * Small-sample summary helper (explicitly omits p99 for n<=30 because nearest-rank p99 === max).
 */
export function summarizeStageBSamplesR2(durationsMs) {
  ensureR2(Array.isArray(durationsMs) && durationsMs.every(finiteR2), 'STAGE_B_DURATION_ARRAY');
  if (!durationsMs.length) {
    return {
      count: 0,
      minMs: null,
      p50NearestRankMs: null,
      p90NearestRankMs: null,
      p95NearestRankMs: null,
      maxMs: null,
      exceedances: { gt250ms: 0, gt400ms: 0, gt500ms: 0, gt800ms: 0 },
      smallSampleP99Omitted: true,
    };
  }
  const sorted = [...durationsMs].sort((a, b) => a - b);
  return {
    count: sorted.length,
    minMs: sorted[0],
    p50NearestRankMs: nearestRank(sorted, 0.5),
    p90NearestRankMs: nearestRank(sorted, 0.9),
    p95NearestRankMs: nearestRank(sorted, 0.95),
    maxMs: sorted.at(-1),
    exceedances: {
      gt250ms: sorted.filter((x) => x > 250).length,
      gt400ms: sorted.filter((x) => x > 400).length,
      gt500ms: sorted.filter((x) => x > 500).length,
      gt800ms: sorted.filter((x) => x > 800).length,
    },
    smallSampleP99Omitted: true,
  };
}

export function compareThresholdR2(value, operator, limit) {
  ensureR2(finiteR2(value) && finiteR2(limit), 'THRESHOLD_FINITE');
  if (operator === '<=') return value <= limit;
  if (operator === '<') return value < limit;
  ensureR2(false, 'UNSUPPORTED_COMPARATOR_' + operator);
}

/**
 * Pure executable Stage B decision & margin evaluator with explicit comparators.
 * Distinguishes HOST_GATE_BLOCKED, FAILED_NO_GO, MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE,
 * and STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN.
 */
export function evaluateStageBMarginR2({ phase1, phase2, phase3, criteria }) {
  ensureR2(criteria && typeof criteria === 'object', 'MARGIN_CRITERIA_REQUIRED');
  if (phase1?.hostGateBlocked || phase2?.hostGateBlocked || phase3?.hostGateBlocked) {
    return {
      classification: 'HOST_GATE_BLOCKED',
      passed: false,
      reasons: ['host_gate_blocked'],
      checks: {},
    };
  }

  const operationalReasons = [];
  const totalOverlaps = (phase1?.overlaps ?? 0) + (phase2?.overlaps ?? 0);
  const totalOperationalFailures =
    (phase1?.operationalFailures ?? 0) + (phase2?.operationalFailures ?? 0) + (phase3?.operationalAbort ? 1 : 0);
  const totalUnresolved =
    (phase1?.unresolvedContainers ?? 0) +
    (phase2?.unresolvedContainers ?? 0) +
    (phase3?.unresolvedContainers ?? 0);

  if (totalOverlaps > 0) operationalReasons.push(`overlaps=${totalOverlaps}`);
  if (totalOperationalFailures > 0) operationalReasons.push(`operationalFailures=${totalOperationalFailures}`);
  if (totalUnresolved > 0) operationalReasons.push(`unresolvedContainers=${totalUnresolved}`);
  if (
    !phase3 ||
    phase3.passedCount !== criteria.requiredPhase3PassCount ||
    phase3.totalCount !== criteria.requiredPhase3TotalCount ||
    phase3.countsVerified === false
  ) {
    operationalReasons.push(
      phase3?.countsVerified === false
        ? `phase3CountsMismatch:${phase3.totalActualChildLaunches}/${phase3.totalExpectedChildLaunches}`
        : `phase3=${phase3?.passedCount ?? 0}/${phase3?.totalCount ?? 0}`,
    );
  }
  if (!phase1 || phase1.completedCount !== 30) {
    operationalReasons.push(`phase1Completed=${phase1?.completedCount ?? 0}/30`);
  }
  if (!phase2 || phase2.completedCount !== 30) {
    operationalReasons.push(`phase2Completed=${phase2?.completedCount ?? 0}/30`);
  }
  if (operationalReasons.length > 0) {
    return {
      classification: 'FAILED_NO_GO',
      passed: false,
      reasons: operationalReasons,
      checks: {},
    };
  }

  const coldMs = phase1.sessionFirstSample0?.completeLifecycleMs;
  const warmMaxMs = phase1.sessionSubsequentWarmStats?.maxMs;
  const warmP95Ms = phase1.sessionSubsequentWarmStats?.p95NearestRankMs;
  const dualMaxMs = phase2.combinedStats?.maxMs;

  const checks = {
    phase1SessionFirstSample0: {
      actualMs: coldMs,
      operator: criteria.phase1SessionFirstSample0.operator,
      limitMs: criteria.phase1SessionFirstSample0.limitMs,
      passed: compareThresholdR2(
        coldMs,
        criteria.phase1SessionFirstSample0.operator,
        criteria.phase1SessionFirstSample0.limitMs,
      ),
    },
    phase1SessionSubsequentWarmMax: {
      actualMs: warmMaxMs,
      operator: criteria.phase1SessionSubsequentWarmMax.operator,
      limitMs: criteria.phase1SessionSubsequentWarmMax.limitMs,
      passed: compareThresholdR2(
        warmMaxMs,
        criteria.phase1SessionSubsequentWarmMax.operator,
        criteria.phase1SessionSubsequentWarmMax.limitMs,
      ),
    },
    phase1SessionSubsequentWarmP95: {
      actualMs: warmP95Ms,
      operator: criteria.phase1SessionSubsequentWarmP95.operator,
      limitMs: criteria.phase1SessionSubsequentWarmP95.limitMs,
      passed: compareThresholdR2(
        warmP95Ms,
        criteria.phase1SessionSubsequentWarmP95.operator,
        criteria.phase1SessionSubsequentWarmP95.limitMs,
      ),
    },
    phase2DualSamplerMax: {
      actualMs: dualMaxMs,
      operator: criteria.phase2DualSamplerMax.operator,
      limitMs: criteria.phase2DualSamplerMax.limitMs,
      passed: compareThresholdR2(
        dualMaxMs,
        criteria.phase2DualSamplerMax.operator,
        criteria.phase2DualSamplerMax.limitMs,
      ),
    },
  };

  const marginReasons = Object.entries(checks)
    .filter(([, c]) => !c.passed)
    .map(([k, c]) => `${k}:${c.actualMs}${c.operator}${c.limitMs}`);

  if (marginReasons.length > 0) {
    return {
      classification: criteria.failMarginClassification,
      passed: false,
      reasons: marginReasons,
      checks,
    };
  }

  return {
    classification: criteria.passClassification,
    passed: true,
    reasons: [],
    checks,
  };
}

/**
 * One-build & freeze wrapper for Stage B. Enforces exact Stage B authorization, pinned csc.exe
 * SHA-256, forbidden /deterministic flag, absent target binaries before build, pinned .cs source
 * hashes, zero warnings/stderr, exclusive build provenance writes, and preserved frozen V1/V2 binaries.
 */
export function buildStageBBinariesR2({
  packet,
  packetSha256,
  receipt,
  root,
  spawnCompiler = (exe, args, opts) => spawnSync(exe, args, opts),
  hashFn = (fullPath) => fileHash(fullPath),
  existsFn = (fullPath) => fs.existsSync(fullPath),
  writeExclusiveFn = (fullPath, text) => {
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, text, { flag: 'wx' });
  },
  nowIso = () => new Date().toISOString(),
} = {}) {
  authorizationR2(receipt, { stage: 'stageB' });
  ensureR2(
    typeof packetSha256 === 'string' && SHA64.test(packetSha256) && receipt.stageBPacketSha256 === packetSha256,
    'STAGE_B_PACKET_RECEIPT_MISMATCH',
  );

  const spec = packet.buildAndFreezeSpec;
  const compiler = spec.compiler;
  ensureR2(compiler.sha256 === PINNED_CSC_SHA256, 'COMPILER_PIN_MISMATCH');
  ensureR2(existsFn(compiler.executable), 'COMPILER_MISSING');
  ensureR2(hashFn(compiler.executable) === PINNED_CSC_SHA256, 'COMPILER_SHA256_MISMATCH');
  ensureR2(compiler.requiredFlags.includes('/warnaserror+'), 'COMPILER_WARNASERROR_REQUIRED');
  ensureR2(!compiler.requiredFlags.includes('/deterministic'), 'COMPILER_DETERMINISTIC_FORBIDDEN');

  const priorBinaries = packet.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries;
  const verifyPriorFrozen = () => {
    for (const ref of Object.values(priorBinaries)) {
      const full = path.resolve(root, ref.file);
      ensureR2(existsFn(full) && hashFn(full) === ref.sha256, 'PRIOR_FROZEN_BINARY_DRIFT');
    }
  };
  verifyPriorFrozen();

  const buildWatchdogMs = spec.oneBuildFreezePolicy.perTargetBuildWatchdogMs ?? 30000;
  const built = {};

  for (const target of spec.orderedBuildTargets) {
    ensureR2(!target.exactCommandArgs.includes('/deterministic'), 'TARGET_DETERMINISTIC_FORBIDDEN');
    ensureR2(target.exactCommandArgs.includes('/warnaserror+'), 'TARGET_WARNASERROR_REQUIRED');
    const srcFull = path.resolve(root, target.sourceFile);
    const outFull = path.resolve(root, target.outputBinaryFile);
    const provFull = path.resolve(root, target.exclusiveProvenanceFile);

    ensureR2(existsFn(srcFull), 'BUILD_SOURCE_MISSING_' + target.id);
    ensureR2(hashFn(srcFull) === target.sourceSha256, 'BUILD_SOURCE_SHA_MISMATCH_' + target.id);
    ensureR2(!existsFn(outFull), 'BUILD_TARGET_ALREADY_EXISTS_' + target.id);
    ensureR2(!existsFn(provFull), 'BUILD_PROVENANCE_ALREADY_EXISTS_' + target.id);

    const res = spawnCompiler(compiler.executable, target.exactCommandArgs, {
      cwd: root,
      encoding: 'utf8',
      timeout: buildWatchdogMs,
      windowsHide: true,
    });
    const stdout = res.stdout ?? '';
    const stderr = res.stderr ?? '';
    const statusOk = res.status === 0 && !res.error;
    const outputClean = stdout.length === 0 && stderr.length === 0;
    const binaryExistsAfter = existsFn(outFull);
    const sourceShaAfter = existsFn(srcFull) ? hashFn(srcFull) : null;
    const sourceStableAfter = sourceShaAfter === target.sourceSha256;
    const binarySha256 = binaryExistsAfter ? hashFn(outFull) : null;
    const failureCode = !statusOk
      ? 'BUILD_FAILED_' + target.id
      : !outputClean
        ? 'BUILD_OUTPUT_NOT_EMPTY_' + target.id
        : !binaryExistsAfter
          ? 'BUILD_OUTPUT_BINARY_MISSING_' + target.id
          : !sourceStableAfter
            ? 'BUILD_SOURCE_DRIFT_AFTER_COMPILE_' + target.id
            : null;

    const provenance = {
      kind: `timing-r2-stage-b-${target.id}-provenance`,
      builtAt: nowIso(),
      stageBPacketSha256: packetSha256,
      buildPassed: failureCode === null,
      failureReason: failureCode,
      compiler: { executable: compiler.executable, version: compiler.version, sha256: compiler.sha256 },
      commandArgs: target.exactCommandArgs,
      source: {
        file: target.sourceFile,
        sha256: target.sourceSha256,
        sha256AfterCompile: sourceShaAfter,
        sourceStableAfterCompile: sourceStableAfter,
      },
      frozenBinary: {
        file: target.outputBinaryFile,
        exists: binaryExistsAfter,
        sha256: binarySha256,
        deterministicBinaryRebuilds: false,
        reproducibleSourceAndCommandProvenance: true,
      },
      buildOutput: {
        exitCode: res.status ?? null,
        signal: res.signal ?? null,
        error: res.error ? res.error.message ?? String(res.error) : null,
        stdout,
        stderr,
      },
    };
    // R3: Persist build provenance BEFORE throwing on failure so compiler stdout/stderr/status/errors are never lost.
    writeExclusiveFn(provFull, `${JSON.stringify(provenance, null, 2)}\n`);

    ensureR2(statusOk, 'BUILD_FAILED_' + target.id);
    ensureR2(outputClean, 'BUILD_OUTPUT_NOT_EMPTY_' + target.id);
    ensureR2(binaryExistsAfter, 'BUILD_OUTPUT_BINARY_MISSING_' + target.id);
    ensureR2(sourceStableAfter, 'BUILD_SOURCE_DRIFT_AFTER_COMPILE_' + target.id);

    built[target.id] = { binaryFile: target.outputBinaryFile, binarySha256, provenanceFile: target.exclusiveProvenanceFile };
  }

  verifyPriorFrozen();
  return {
    helperBinarySha256: built.build_power_status_helper.binarySha256,
    brokerV3BinarySha256: built.build_job_broker_v3?.binarySha256 ?? null,
    brokerV4BinarySha256: built.build_job_broker_v4?.binarySha256 ?? null,
    targets: built,
  };
}

function defaultReadMemory() {
  return {
    availableMiB: os.freemem() / 1048576,
    logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
  };
}

function makeSamplerBridge(brokerClient, { role, generation }) {
  let seq = 0;
  return (spec, onChunk, launchOpts) =>
    brokerClient.launchContainedQuery({
      scopeId: `${generation}-q${++seq}`,
      profile: spec.profile,
      role,
      generation,
      onChunk,
      deadlineAt: launchOpts?.deadlineAt ?? null,
      cleanupDeadlineEpochMs: launchOpts?.cleanupDeadlineEpochMs ?? null,
    });
}

function toSampleRecord(sample, index, label) {
  const completeLifecycleMs =
    finiteR2(sample.callStart) && finiteR2(sample.callEnd) ? sample.callEnd - sample.callStart : null;
  return {
    sampleIndex: index,
    invocationClass: label,
    plannedTickOffsetMs: sample.tickOffsetMs,
    clockDomain: sample.clockDomain,
    callStart: sample.callStart,
    memoryCapturedAt: sample.memoryCapturedAt,
    queryLaunchRequestedAt: sample.queryLaunchRequestedAt,
    brokerResumeAckAt: sample.brokerResumeAckAt,
    queryCompletedAt: sample.queryCompletedAt,
    cleanupCompletedAt: sample.cleanupCompletedAt,
    callEnd: sample.callEnd,
    completeLifecycleMs,
    launchToResumeAckMs:
      finiteR2(sample.queryLaunchRequestedAt) && finiteR2(sample.brokerResumeAckAt)
        ? sample.brokerResumeAckAt - sample.queryLaunchRequestedAt
        : null,
    resumeAckToCompleteMs:
      finiteR2(sample.brokerResumeAckAt) && finiteR2(sample.queryCompletedAt)
        ? sample.queryCompletedAt - sample.brokerResumeAckAt
        : null,
    completeToCleanupMs:
      finiteR2(sample.queryCompletedAt) && finiteR2(sample.cleanupCompletedAt)
        ? sample.cleanupCompletedAt - sample.queryCompletedAt
        : null,
    monotonicSubPhases: checkSubPhaseMonotonicityR2(sample),
    availableMiB: sample.availableMiB,
    logicalCpus: sample.logicalCpus,
    acPower: sample.acPower,
    valid: sample.valid,
    cleanupComplete: sample.cleanupComplete,
    reasons: sample.reasons,
  };
}

function deferredR2() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Cancellable DeadlineTimers-backed watchdog enforcing both phase and total wall-clock deadlines.
 * Fires while awaited operations are pending, invokes abort listeners immediately, and enforces
 * post-receipt deadline checks so late synchronous/microtask resolutions cannot slip past limits.
 */
function createWatchdogControllerR2({
  now,
  setTimer,
  clearTimer,
  phaseDeadlineAt,
  totalDeadlineAt = null,
  phaseReason,
  totalReason = 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED',
  abortSignal = null,
}) {
  ensureR2(finiteR2(phaseDeadlineAt), 'WATCHDOG_PHASE_DEADLINE');
  const hasTotal = finiteR2(totalDeadlineAt);
  const effectiveDeadlineAt = hasTotal ? Math.min(phaseDeadlineAt, totalDeadlineAt) : phaseDeadlineAt;
  const pickReason = (at) => (hasTotal && at >= totalDeadlineAt ? totalReason : phaseReason);

  const abortDef = deferredR2();
  const abortListeners = new Set();
  let triggered = false;
  let triggeredReason = null;
  let triggeredAt = null;
  let closed = false;
  let timers = null;
  let detachExternalAbort = null;

  const trigger = (reason, at = now()) => {
    if (triggered) return;
    triggered = true;
    triggeredReason = reason;
    triggeredAt = at;
    if (detachExternalAbort) {
      detachExternalAbort();
      detachExternalAbort = null;
    }
    if (timers) {
      timers.close();
      timers = null;
    }
    for (const fn of [...abortListeners]) {
      try {
        fn({ reason, at });
      } catch {
        // isolate listener errors during abort
      }
    }
    abortListeners.clear();
    abortDef.resolve({ expired: true, reason, at });
  };

  if (abortSignal) {
    const onExternalAbort = () => {
      const at = now();
      trigger(hasTotal ? totalReason : phaseReason, at);
    };
    if (abortSignal.aborted) {
      onExternalAbort();
    } else if (typeof abortSignal.addEventListener === 'function') {
      abortSignal.addEventListener('abort', onExternalAbort, { once: true });
      detachExternalAbort = () => abortSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const initialAt = now();
  if (!triggered && initialAt >= effectiveDeadlineAt) {
    trigger(pickReason(initialAt), initialAt);
  } else if (!triggered) {
    timers = new DeadlineTimers({
      now,
      setTimer,
      clearTimer,
      onError: (err) => trigger(err?.message || phaseReason),
    });
    timers.arm('stageb-watchdog', 'expiry', effectiveDeadlineAt, ({ entryParent }) => {
      trigger(pickReason(entryParent), entryParent);
    });
  }

  const checkExpired = ({ inclusive = true } = {}) => {
    if (triggered) return { expired: true, reason: triggeredReason, at: triggeredAt };
    const at = now();
    const over = inclusive ? at >= effectiveDeadlineAt : at > effectiveDeadlineAt;
    if (over) {
      trigger(pickReason(at), at);
      return { expired: true, reason: triggeredReason, at: triggeredAt };
    }
    return { expired: false, reason: null, at };
  };

  return {
    effectiveDeadlineAt,
    get triggered() {
      return triggered;
    },
    get triggeredReason() {
      return triggeredReason;
    },
    get triggeredAt() {
      return triggeredAt;
    },
    checkExpired,
    onAbort(fn) {
      if (typeof fn !== 'function') return () => {};
      if (triggered) {
        try {
          fn({ reason: triggeredReason, at: triggeredAt });
        } catch {
          // ignore listener error
        }
        return () => {};
      }
      abortListeners.add(fn);
      return () => abortListeners.delete(fn);
    },
    async race(promise, { postCheckInclusive = false } = {}) {
      const pre = checkExpired({ inclusive: true });
      if (pre.expired) {
        const err = new Error(`TIMING_R2_${pre.reason}`);
        err.watchdogReason = pre.reason;
        throw err;
      }
      let settled = false;
      const value = await Promise.race([
        Promise.resolve(promise).then((v) => {
          settled = true;
          return v;
        }),
        abortDef.promise.then(({ reason }) => {
          if (!settled) {
            const err = new Error(`TIMING_R2_${reason}`);
            err.watchdogReason = reason;
            throw err;
          }
          return undefined;
        }),
      ]);
      const post = checkExpired({ inclusive: postCheckInclusive });
      if (post.expired) {
        const err = new Error(`TIMING_R2_${post.reason}`);
        err.watchdogReason = post.reason;
        throw err;
      }
      return value;
    },
    close() {
      if (closed) return;
      closed = true;
      abortListeners.clear();
      if (detachExternalAbort) {
        detachExternalAbort();
        detachExternalAbort = null;
      }
      if (timers) {
        timers.close();
        timers = null;
      }
    },
  };
}

/**
 * Bounds owned cleanup / shutdown operations under one immutable DeadlineTimers cutoff so no
 * hung close() or shutdown() promise can stall Stage B teardown or extend an existing shared cutoff.
 */
async function runBoundedCleanupR2({
  now,
  timeOrigin,
  setTimer,
  clearTimer,
  budgetMs = 5000,
  cleanupDeadlineAt: sharedCleanupDeadlineAt = null,
  label = 'CLEANUP_WATCHDOG_EXCEEDED',
  onTimeout = null,
  fn,
}) {
  const startMs = now();
  const cleanupDeadlineAt = finiteR2(sharedCleanupDeadlineAt)
    ? Math.min(startMs + budgetMs, sharedCleanupDeadlineAt)
    : startMs + budgetMs;
  const cleanupDeadlineEpochMs = timeOrigin + cleanupDeadlineAt;
  const wd = createWatchdogControllerR2({
    now,
    setTimer,
    clearTimer,
    phaseDeadlineAt: cleanupDeadlineAt,
    phaseReason: label,
  });
  const unsub = wd.onAbort(() => {
    try {
      onTimeout?.();
    } catch {
      // ignore timeout hook error
    }
  });
  try {
    const result = await wd.race(fn({ cleanupDeadlineAt, cleanupDeadlineEpochMs }), {
      postCheckInclusive: true,
    });
    return {
      timedOut: false,
      expiredReason: null,
      result,
      cleanupDeadlineAt,
      cleanupDeadlineEpochMs,
      completedAt: now(),
    };
  } catch (err) {
    return {
      timedOut: true,
      expiredReason: err?.watchdogReason ?? err?.message ?? label,
      result: null,
      cleanupDeadlineAt,
      cleanupDeadlineEpochMs,
      completedAt: now(),
    };
  } finally {
    unsub();
    wd.close();
  }
}

/**
 * Anchored DeadlineTimers tick dispatcher:
 * - Arms tick i+1 at anchor + tickOffsetsMs[i+1] immediately when tick i dispatches, independent
 *   of previous sample completion.
 * - Preserves DeadlineTimers early-wake/rearm behavior (never dispatches before target).
 * - Detects BOTH live in-flight overlap when the next tick arrives AND fixed-schedule boundary
 *   overrun when a sample completes at or past the next tick's anchored target, aborting
 *   immediately with zero catch-up and zero schedule shifting.
 */
async function runAnchoredTickScheduleR2({
  tickOffsetsMs,
  anchor,
  now,
  setTimer,
  clearTimer,
  watchdog,
  isOverlap,
  onOverlap,
  onTick,
  onAbortCleanup = null,
}) {
  const doneDef = deferredR2();
  const tickLog = [];
  let aborted = false;
  let abortedReason = null;
  let inFlightCount = 0;

  const tickTimers = new DeadlineTimers({
    now,
    setTimer,
    clearTimer,
    onError: (err) => abort(err?.message || 'SCHEDULER_TIMER_ERROR'),
  });

  const abort = (reason) => {
    if (aborted) return;
    aborted = true;
    abortedReason = reason;
    tickTimers.close();
    try {
      onAbortCleanup?.(reason);
    } catch {
      // isolate abort cleanup error
    }
    doneDef.resolve({ aborted: true, reason, tickLog });
  };

  const unsubWatchdog = watchdog.onAbort(({ reason }) => abort(reason));

  const armTick = (i) => {
    if (aborted || i >= tickOffsetsMs.length) return;
    const tickOffsetMs = tickOffsetsMs[i];
    const targetMs = anchor + tickOffsetMs;
    tickTimers.arm(`stageb-tick-${i}`, 'dispatch', targetMs, ({ entryParent, rearmCount }) => {
      if (aborted) return;
      const exp = watchdog.checkExpired({ inclusive: true });
      if (exp.expired) {
        abort(exp.reason);
        return;
      }
      if (inFlightCount > 0 || isOverlap()) {
        tickLog.push({
          tickIndex: i,
          tickOffsetMs,
          plannedTargetMs: targetMs,
          dispatchedAtMs: entryParent,
          rearmCount,
          overlapDetected: true,
        });
        onOverlap({
          tickIndex: i,
          tickOffsetMs,
          targetMs,
          atMs: entryParent,
          inFlightCount,
          boundaryOverrunFromTick: null,
        });
        abort('SAMPLER_OVERLAP');
        return;
      }

      // Arm next anchored tick BEFORE current sample finishes so slow work cannot hide overlap.
      if (i + 1 < tickOffsetsMs.length) {
        armTick(i + 1);
      }

      tickLog.push({
        tickIndex: i,
        tickOffsetMs,
        plannedTargetMs: targetMs,
        dispatchedAtMs: entryParent,
        rearmCount,
        overlapDetected: false,
      });

      inFlightCount++;
      let tickPromise;
      try {
        tickPromise = Promise.resolve(
          onTick({
            tickIndex: i,
            tickOffsetMs,
            plannedTargetMs: targetMs,
            dispatchedAtMs: entryParent,
            rearmCount,
          }),
        );
      } catch (syncErr) {
        inFlightCount--;
        abort(syncErr?.message || 'TICK_DISPATCH_THROW');
        return;
      }

      tickPromise.then(
        (outcome) => {
          inFlightCount--;
          if (aborted) return;
          const postExp = watchdog.checkExpired({ inclusive: false });
          if (postExp.expired) {
            abort(postExp.reason);
            return;
          }
          if (outcome?.abortReason) {
            abort(outcome.abortReason);
            return;
          }
          // Fixed-schedule boundary overrun check: even if a synchronous-advance fake clock
          // finished sample i before the next timer callback ran, spanning across anchor + nextTick
          // is a fixed-cadence overlap and must abort without shifting or catching up.
          if (
            i + 1 < tickOffsetsMs.length &&
            finiteR2(outcome?.completedAtMs) &&
            outcome.completedAtMs >= anchor + tickOffsetsMs[i + 1]
          ) {
            onOverlap({
              tickIndex: i + 1,
              tickOffsetMs: tickOffsetsMs[i + 1],
              targetMs: anchor + tickOffsetsMs[i + 1],
              atMs: outcome.completedAtMs,
              inFlightCount: 0,
              boundaryOverrunFromTick: i,
            });
            abort('SAMPLER_OVERLAP');
            return;
          }
          if (i === tickOffsetsMs.length - 1 && inFlightCount === 0) {
            tickTimers.close();
            doneDef.resolve({ aborted: false, reason: null, tickLog });
          }
        },
        (err) => {
          inFlightCount--;
          if (!aborted) {
            abort(err?.watchdogReason ?? err?.message ?? 'TICK_EXECUTION_ERROR');
          }
        },
      );
    });
  };

  try {
    const pre = watchdog.checkExpired({ inclusive: true });
    if (pre.expired) {
      abort(pre.reason);
    } else {
      armTick(0);
    }
    return await doneDef.promise;
  } finally {
    unsubWatchdog();
    tickTimers.close();
  }
}

/**
 * Phase 1: Real helper sequential cadence (30 samples on anchored 1000ms ticks 0..29000ms) in 1 broker V3 session.
 * Uses anchored DeadlineTimers scheduling independent of previous completion, cancellable phase/total
 * watchdogs that trigger owned cleanup while awaited operations are pending, and bounded teardown.
 */
export async function runStageBPhase1SequentialR2({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  readMemory = defaultReadMemory,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  samplerKind = 'stageB',
  phaseWatchdogMs = 60000,
  totalDeadlineAt = null,
  abortSignal = null,
  sharedCleanupDeadlineAt = null,
  maxRawBytes = 16777216,
} = {}) {
  const preMem = readMemory();
  if (!finiteR2(preMem?.availableMiB) || preMem.availableMiB < 2048 || !Number.isSafeInteger(preMem?.logicalCpus) || preMem.logicalCpus < 4) {
    return {
      phase: 1,
      id: 'phase1_real_helper_sequential_cadence',
      hostGateBlocked: true,
      preMemory: preMem,
      completedCount: 0,
      overlaps: 0,
      operationalFailures: 0,
      unresolvedContainers: 0,
      samples: [],
    };
  }

  const broker = createBrokerClient({ mode: 'power-status-v2', receipt, expectedHelperBinarySha256: helperBinarySha256 });
  const sampler = new OwnedHostSamplerR2({
    kind: samplerKind,
    receipt,
    helperBinarySha256,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    role: 'common',
    generation: 'stageb-p1-seq',
    stageBScheduleOffsetsMs: STAGE_B_PHASE1_TICK_OFFSETS_MS,
    dependencies: {
      synthetic: samplerKind === 'synthetic',
      readMemory,
      startOwnedQuery: makeSamplerBridge(broker, { role: 'common', generation: 'stageb-p1-seq' }),
    },
  });

  const samples = [];
  let overlaps = 0;
  let operationalFailures = 0;
  let abortedReason = null;
  let inFlightSnapshotOnAbort = null;
  let tickScheduleLog = [];
  const phaseStart = now();
  const phaseDeadlineAt = phaseStart + phaseWatchdogMs;
  const watchdog = createWatchdogControllerR2({
    now,
    setTimer,
    clearTimer,
    phaseDeadlineAt,
    totalDeadlineAt,
    phaseReason: 'PHASE1_WATCHDOG_EXCEEDED',
    abortSignal,
  });
  let unsubHelloAbort = () => {};
  let brokerStarted = false;
  try {
    const pre = watchdog.checkExpired({ inclusive: true });
    if (pre.expired) {
      abortedReason = pre.reason;
      operationalFailures++;
    } else {
      broker.start();
      brokerStarted = true;
      unsubHelloAbort = watchdog.onAbort(() => {
        try {
          broker.destroyStdinForEof?.();
        } catch {
          // ignore abort EOF error during hung hello
        }
      });
      await watchdog.race(broker.hello('stageb-p1-session'), { postCheckInclusive: true });
      unsubHelloAbort();
      unsubHelloAbort = () => {};
      const anchor = now();

      const sched = await runAnchoredTickScheduleR2({
        tickOffsetsMs: STAGE_B_PHASE1_TICK_OFFSETS_MS,
        anchor,
        now,
        setTimer,
        clearTimer,
        watchdog,
        isOverlap: () => sampler.getInFlightSnapshot() !== null,
        onOverlap: (info) => {
          overlaps++;
          operationalFailures++;
          inFlightSnapshotOnAbort = sampler.getInFlightSnapshot() ?? info;
        },
        onAbortCleanup: () => {
          inFlightSnapshotOnAbort ??= sampler.getInFlightSnapshot();
        },
        onTick: async ({ tickIndex, tickOffsetMs, plannedTargetMs, dispatchedAtMs, rearmCount }) => {
          const rawSample = await sampler.sample({ tickOffsetMs, preflight: tickIndex === 0 });
          const rec = {
            ...toSampleRecord(rawSample, tickIndex, tickIndex === 0 ? 'session_first' : 'session_subsequent'),
            plannedTargetMs,
            dispatchedAtMs,
            rearmCount,
          };
          samples.push(rec);

          if (!rawSample.valid || !rawSample.cleanupComplete) {
            operationalFailures++;
            if (rawSample.reasons.includes('memory') || rawSample.reasons.includes('cpu') || rawSample.reasons.includes('power')) {
              return { abortReason: `HOST_OR_POWER_GATE_FAILED:${rawSample.reasons.join(',')}`, completedAtMs: rawSample.callEnd };
            }
            return { abortReason: `SAMPLE_INVALID:${rawSample.reasons.join(',')}`, completedAtMs: rawSample.callEnd };
          }
          if (Buffer.byteLength(JSON.stringify(samples), 'utf8') > maxRawBytes) {
            operationalFailures++;
            return { abortReason: 'RAW_BYTE_BUDGET_EXCEEDED', completedAtMs: rawSample.callEnd };
          }
          return { abortReason: null, completedAtMs: rawSample.callEnd };
        },
      });
      tickScheduleLog = sched.tickLog;
      if (sched.aborted) {
        abortedReason ??= sched.reason;
        if (
          sched.reason !== 'SAMPLER_OVERLAP' &&
          !String(sched.reason || '').startsWith('SAMPLE_INVALID:') &&
          !String(sched.reason || '').startsWith('HOST_OR_POWER_GATE_FAILED:') &&
          sched.reason !== 'RAW_BYTE_BUDGET_EXCEEDED'
        ) {
          operationalFailures++;
        }
      }
    }
  } catch (error) {
    abortedReason ??= error?.watchdogReason ?? error.message;
    inFlightSnapshotOnAbort ??= sampler.getInFlightSnapshot();
    operationalFailures++;
  } finally {
    unsubHelloAbort();
    watchdog.close();
    const resolvedCleanupCutoffAt =
      typeof sharedCleanupDeadlineAt === 'function'
        ? sharedCleanupDeadlineAt()
        : finiteR2(sharedCleanupDeadlineAt)
          ? sharedCleanupDeadlineAt
          : finiteR2(totalDeadlineAt) && watchdog.triggeredReason === 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED'
            ? totalDeadlineAt + 5000
            : null;
    const boundedTeardown = await runBoundedCleanupR2({
      now,
      timeOrigin,
      setTimer,
      clearTimer,
      budgetMs: 5000,
      cleanupDeadlineAt: resolvedCleanupCutoffAt,
      label: 'PHASE1_CLEANUP_WATCHDOG_EXCEEDED',
      onTimeout: () => broker.destroyStdinForEof?.(),
      fn: async ({ cleanupDeadlineEpochMs }) => {
        const closed = await sampler.close({ cleanupDeadlineEpochMs });
        const brokerShutdown = brokerStarted
          ? await broker.shutdown({ cleanupDeadlineEpochMs })
          : { exited: true, exitCode: 0, inBudgetVerified: true, cleanupComplete: true, unresolvedJobIds: [] };
        return { closed, brokerShutdown };
      },
    });
    const closed = boundedTeardown.result?.closed ?? {
      cleanupComplete: false,
      unresolvedScopeIds: ['CLEANUP_WATCHDOG_EXCEEDED'],
      reason: boundedTeardown.expiredReason,
    };
    const brokerShutdown = boundedTeardown.result?.brokerShutdown ?? {
      exited: false,
      exitCode: null,
      inBudgetVerified: false,
      cleanupComplete: false,
      unresolvedJobIds: brokerStarted ? [...(broker.activeJobIds ?? [])] : [],
      timedOut: true,
      reason: boundedTeardown.expiredReason,
    };
    const unresolvedContainers =
      (closed.unresolvedScopeIds?.length ?? 0) + (brokerShutdown.unresolvedJobIds?.length ?? 0);
    const cleanupComplete = Boolean(
      !boundedTeardown.timedOut && closed.cleanupComplete && brokerShutdown.cleanupComplete && unresolvedContainers === 0,
    );
    if (!cleanupComplete) {
      abortedReason ??= boundedTeardown.expiredReason ?? 'CLEANUP_INCOMPLETE';
      operationalFailures++;
    }
    const cleanupProof = {
      cleanupComplete,
      timedOut: boundedTeardown.timedOut,
      cleanupDeadlineAt: boundedTeardown.cleanupDeadlineAt,
      cleanupCompletedAt: boundedTeardown.completedAt,
      unresolvedContainers,
      reason: boundedTeardown.timedOut
        ? boundedTeardown.expiredReason
        : cleanupComplete
          ? null
          : 'CLEANUP_INCOMPLETE',
    };
    const warmDurations = samples.slice(1).map((s) => s.completeLifecycleMs).filter(finiteR2);
    const allDurations = samples.map((s) => s.completeLifecycleMs).filter(finiteR2);
    return {
      phase: 1,
      id: 'phase1_real_helper_sequential_cadence',
      brokerMode: '--mode=power-status-v2',
      fixturesUsed: false,
      hostGateBlocked: false,
      completedCount: samples.length,
      expectedCount: 30,
      overlaps,
      operationalFailures,
      abortedReason,
      inFlightSnapshotOnAbort,
      unresolvedContainers,
      cleanupProof,
      sessionFirstSample0: samples[0] ?? null,
      sessionSubsequentWarmStats: summarizeStageBSamplesR2(warmDurations),
      combinedStats: summarizeStageBSamplesR2(allDurations),
      tickScheduleLog,
      samplerClose: closed,
      brokerShutdown,
      samples,
    };
  }
}

/**
 * Phase 2: Real helper dual-sampler concurrency (common + parent sharing 1 broker V3 across
 * 15 anchored synchronized 1000ms ticks 0..14000ms = 30 total real samples).
 */
export async function runStageBPhase2DualSamplerR2({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  readMemory = defaultReadMemory,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  samplerKind = 'stageB',
  phaseWatchdogMs = 60000,
  totalDeadlineAt = null,
  abortSignal = null,
  sharedCleanupDeadlineAt = null,
  maxRawBytes = 16777216,
} = {}) {
  const preMem = readMemory();
  if (!finiteR2(preMem?.availableMiB) || preMem.availableMiB < 2048 || !Number.isSafeInteger(preMem?.logicalCpus) || preMem.logicalCpus < 4) {
    return {
      phase: 2,
      id: 'phase2_real_helper_dual_sampler_concurrent',
      hostGateBlocked: true,
      preMemory: preMem,
      completedCount: 0,
      overlaps: 0,
      operationalFailures: 0,
      unresolvedContainers: 0,
      samples: [],
    };
  }

  const broker = createBrokerClient({ mode: 'power-status-v2', receipt, expectedHelperBinarySha256: helperBinarySha256 });
  const commonSampler = new OwnedHostSamplerR2({
    kind: samplerKind,
    receipt,
    helperBinarySha256,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    role: 'common',
    generation: 'stageb-p2-common',
    dependencies: {
      synthetic: samplerKind === 'synthetic',
      readMemory,
      startOwnedQuery: makeSamplerBridge(broker, { role: 'common', generation: 'stageb-p2-common' }),
    },
  });
  const parentSampler = new OwnedHostSamplerR2({
    kind: samplerKind,
    receipt,
    helperBinarySha256,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    role: 'parent',
    generation: 'stageb-p2-parent',
    dependencies: {
      synthetic: samplerKind === 'synthetic',
      readMemory,
      startOwnedQuery: makeSamplerBridge(broker, { role: 'parent', generation: 'stageb-p2-parent' }),
    },
  });

  const samples = [];
  let overlaps = 0;
  let operationalFailures = 0;
  let identityCollisions = 0;
  let abortedReason = null;
  let inFlightSnapshotOnAbort = null;
  let tickScheduleLog = [];
  const seenScopeIds = new Set();
  const phaseStart = now();
  const phaseDeadlineAt = phaseStart + phaseWatchdogMs;
  const watchdog = createWatchdogControllerR2({
    now,
    setTimer,
    clearTimer,
    phaseDeadlineAt,
    totalDeadlineAt,
    phaseReason: 'PHASE2_WATCHDOG_EXCEEDED',
    abortSignal,
  });
  const captureDualInFlight = () => {
    const c = commonSampler.getInFlightSnapshot();
    const p = parentSampler.getInFlightSnapshot();
    return c || p ? { common: c, parent: p } : null;
  };
  let unsubHelloAbort = () => {};
  let brokerStarted = false;
  try {
    const pre = watchdog.checkExpired({ inclusive: true });
    if (pre.expired) {
      abortedReason = pre.reason;
      operationalFailures++;
    } else {
      broker.start();
      brokerStarted = true;
      unsubHelloAbort = watchdog.onAbort(() => {
        try {
          broker.destroyStdinForEof?.();
        } catch {
          // ignore abort EOF error during hung hello
        }
      });
      await watchdog.race(broker.hello('stageb-p2-session'), { postCheckInclusive: true });
      unsubHelloAbort();
      unsubHelloAbort = () => {};
      const anchor = now();

      const sched = await runAnchoredTickScheduleR2({
        tickOffsetsMs: STAGE_B_PHASE2_TICK_OFFSETS_MS,
        anchor,
        now,
        setTimer,
        clearTimer,
        watchdog,
        isOverlap: () => Boolean(commonSampler.getInFlightSnapshot() || parentSampler.getInFlightSnapshot()),
        onOverlap: (info) => {
          overlaps++;
          operationalFailures++;
          inFlightSnapshotOnAbort = captureDualInFlight() ?? info;
        },
        onAbortCleanup: () => {
          inFlightSnapshotOnAbort ??= captureDualInFlight();
        },
        onTick: async ({ tickIndex, tickOffsetMs, plannedTargetMs, dispatchedAtMs, rearmCount }) => {
          const [cSample, pSample] = await Promise.all([
            commonSampler.sample({ tickOffsetMs, preflight: tickIndex === 0 }),
            parentSampler.sample({ tickOffsetMs, preflight: tickIndex === 0 }),
          ]);

          let tickAbortReason = null;
          for (const s of [cSample, pSample]) {
            if (s.scopeId) {
              if (seenScopeIds.has(s.scopeId)) identityCollisions++;
              seenScopeIds.add(s.scopeId);
            }
            samples.push({
              role: s.role,
              ...toSampleRecord(s, samples.length, tickIndex === 0 ? 'session_first' : 'session_subsequent'),
              plannedTargetMs,
              dispatchedAtMs,
              rearmCount,
            });
            if (!s.valid || !s.cleanupComplete) {
              tickAbortReason ??= `DUAL_SAMPLE_INVALID:${s.role}:${s.reasons.join(',')}`;
              operationalFailures++;
            }
          }
          const completedAtMs = Math.max(
            finiteR2(cSample.callEnd) ? cSample.callEnd : -Infinity,
            finiteR2(pSample.callEnd) ? pSample.callEnd : -Infinity,
          );
          if (identityCollisions > 0) {
            operationalFailures++;
            return { abortReason: 'CROSS_SAMPLER_IDENTITY_COLLISION', completedAtMs };
          }
          if (tickAbortReason) {
            return { abortReason: tickAbortReason, completedAtMs };
          }
          if (Buffer.byteLength(JSON.stringify(samples), 'utf8') > maxRawBytes) {
            operationalFailures++;
            return { abortReason: 'RAW_BYTE_BUDGET_EXCEEDED', completedAtMs };
          }
          return { abortReason: null, completedAtMs: Number.isFinite(completedAtMs) ? completedAtMs : now() };
        },
      });
      tickScheduleLog = sched.tickLog;
      if (sched.aborted) {
        abortedReason ??= sched.reason;
        if (
          sched.reason !== 'SAMPLER_OVERLAP' &&
          sched.reason !== 'CROSS_SAMPLER_IDENTITY_COLLISION' &&
          !String(sched.reason || '').startsWith('DUAL_SAMPLE_INVALID:') &&
          sched.reason !== 'RAW_BYTE_BUDGET_EXCEEDED'
        ) {
          operationalFailures++;
        }
      }
    }
  } catch (error) {
    abortedReason ??= error?.watchdogReason ?? error.message;
    inFlightSnapshotOnAbort ??= captureDualInFlight();
    operationalFailures++;
  } finally {
    unsubHelloAbort();
    watchdog.close();
    const resolvedCleanupCutoffAt =
      typeof sharedCleanupDeadlineAt === 'function'
        ? sharedCleanupDeadlineAt()
        : finiteR2(sharedCleanupDeadlineAt)
          ? sharedCleanupDeadlineAt
          : finiteR2(totalDeadlineAt) && watchdog.triggeredReason === 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED'
            ? totalDeadlineAt + 5000
            : null;
    const boundedTeardown = await runBoundedCleanupR2({
      now,
      timeOrigin,
      setTimer,
      clearTimer,
      budgetMs: 5000,
      cleanupDeadlineAt: resolvedCleanupCutoffAt,
      label: 'PHASE2_CLEANUP_WATCHDOG_EXCEEDED',
      onTimeout: () => broker.destroyStdinForEof?.(),
      fn: async ({ cleanupDeadlineEpochMs }) => {
        const [closedCommon, closedParent] = await Promise.all([
          commonSampler.close({ cleanupDeadlineEpochMs }),
          parentSampler.close({ cleanupDeadlineEpochMs }),
        ]);
        const brokerShutdown = brokerStarted
          ? await broker.shutdown({ cleanupDeadlineEpochMs })
          : { exited: true, exitCode: 0, inBudgetVerified: true, cleanupComplete: true, unresolvedJobIds: [] };
        return { closedCommon, closedParent, brokerShutdown };
      },
    });
    const closedCommon = boundedTeardown.result?.closedCommon ?? {
      cleanupComplete: false,
      unresolvedScopeIds: ['CLEANUP_WATCHDOG_EXCEEDED'],
      reason: boundedTeardown.expiredReason,
    };
    const closedParent = boundedTeardown.result?.closedParent ?? {
      cleanupComplete: false,
      unresolvedScopeIds: ['CLEANUP_WATCHDOG_EXCEEDED'],
      reason: boundedTeardown.expiredReason,
    };
    const brokerShutdown = boundedTeardown.result?.brokerShutdown ?? {
      exited: false,
      exitCode: null,
      inBudgetVerified: false,
      cleanupComplete: false,
      unresolvedJobIds: brokerStarted ? [...(broker.activeJobIds ?? [])] : [],
      timedOut: true,
      reason: boundedTeardown.expiredReason,
    };
    const unresolvedContainers =
      (closedCommon.unresolvedScopeIds?.length ?? 0) +
      (closedParent.unresolvedScopeIds?.length ?? 0) +
      (brokerShutdown.unresolvedJobIds?.length ?? 0);
    const cleanupComplete = Boolean(
      !boundedTeardown.timedOut &&
        closedCommon.cleanupComplete &&
        closedParent.cleanupComplete &&
        brokerShutdown.cleanupComplete &&
        unresolvedContainers === 0,
    );
    if (!cleanupComplete) {
      abortedReason ??= boundedTeardown.expiredReason ?? 'CLEANUP_INCOMPLETE';
      operationalFailures++;
    }
    const cleanupProof = {
      cleanupComplete,
      timedOut: boundedTeardown.timedOut,
      cleanupDeadlineAt: boundedTeardown.cleanupDeadlineAt,
      cleanupCompletedAt: boundedTeardown.completedAt,
      unresolvedContainers,
      reason: boundedTeardown.timedOut
        ? boundedTeardown.expiredReason
        : cleanupComplete
          ? null
          : 'CLEANUP_INCOMPLETE',
    };
    const allDurations = samples.map((s) => s.completeLifecycleMs).filter(finiteR2);
    return {
      phase: 2,
      id: 'phase2_real_helper_dual_sampler_concurrent',
      brokerMode: '--mode=power-status-v2',
      fixturesUsed: false,
      hostGateBlocked: false,
      completedCount: samples.length,
      expectedCount: 30,
      overlaps,
      identityCollisions,
      operationalFailures,
      abortedReason,
      inFlightSnapshotOnAbort,
      unresolvedContainers,
      cleanupProof,
      combinedStats: summarizeStageBSamplesR2(allDurations),
      tickScheduleLog,
      commonClose: closedCommon,
      parentClose: closedParent,
      brokerShutdown,
      samples,
    };
  }
}

/**
 * Validates a single Phase 3 abort-cleanup hook return value against the affirmative proof contract.
 * Settling, returning void/undefined, or returning malformed/contradictory objects fails closed.
 */
export function evaluateCleanupHookOutcomeR2(rawOutcome, { hookName, threw = false, errorMessage = null } = {}) {
  if (threw) {
    return {
      hookName,
      valid: false,
      affirmative: false,
      cleanupComplete: false,
      noOwnedResources: false,
      unresolvedContainers: 1,
      unresolvedIds: [],
      reason: typeof errorMessage === 'string' && errorMessage.length > 0 ? errorMessage : 'CLEANUP_HOOK_THREW',
      rawOutcome: null,
      rawType: 'error',
    };
  }
  if (rawOutcome === undefined) {
    return {
      hookName,
      valid: false,
      affirmative: false,
      cleanupComplete: false,
      noOwnedResources: false,
      unresolvedContainers: 1,
      unresolvedIds: [],
      reason: 'CLEANUP_HOOK_PROOF_VOID_OR_MISSING',
      rawOutcome: undefined,
      rawType: 'undefined',
    };
  }
  if (!rawOutcome || typeof rawOutcome !== 'object' || Array.isArray(rawOutcome)) {
    const rawType = rawOutcome === null ? 'null' : Array.isArray(rawOutcome) ? 'array' : typeof rawOutcome;
    return {
      hookName,
      valid: false,
      affirmative: false,
      cleanupComplete: false,
      noOwnedResources: false,
      unresolvedContainers: 1,
      unresolvedIds: [],
      reason: 'CLEANUP_HOOK_PROOF_MALFORMED',
      rawOutcome,
      rawType,
    };
  }

  const hasCleanupComplete =
    Object.prototype.hasOwnProperty.call(rawOutcome, 'cleanupComplete') && typeof rawOutcome.cleanupComplete === 'boolean';
  const noOwnedResources = rawOutcome.noOwnedResources === true;
  const hasUnresolvedContainersProp = Object.prototype.hasOwnProperty.call(rawOutcome, 'unresolvedContainers');
  const unresolvedContainersValid =
    Number.isSafeInteger(rawOutcome.unresolvedContainers) && rawOutcome.unresolvedContainers >= 0;

  let idsMalformed = false;
  const collectedIds = new Set();
  for (const idField of ['unresolvedIds', 'unresolvedScopeIds', 'unresolvedJobIds']) {
    if (!Object.prototype.hasOwnProperty.call(rawOutcome, idField) || rawOutcome[idField] === undefined) continue;
    const val = rawOutcome[idField];
    if (!Array.isArray(val)) {
      idsMalformed = true;
      continue;
    }
    for (const item of val) {
      if (typeof item === 'string' && item.length > 0) collectedIds.add(item);
      else idsMalformed = true;
    }
  }
  const unresolvedIds = [...collectedIds];

  const reasonOkForPositive =
    rawOutcome.reason === undefined ||
    rawOutcome.reason === null ||
    (noOwnedResources && rawOutcome.reason === 'NO_OWNED_RESOURCES');

  const zeroDebtConfirmed = noOwnedResources
    ? !hasUnresolvedContainersProp || (unresolvedContainersValid && rawOutcome.unresolvedContainers === 0)
    : hasUnresolvedContainersProp && unresolvedContainersValid && rawOutcome.unresolvedContainers === 0;

  if (
    hasCleanupComplete &&
    rawOutcome.cleanupComplete === true &&
    !idsMalformed &&
    unresolvedIds.length === 0 &&
    zeroDebtConfirmed &&
    reasonOkForPositive
  ) {
    return {
      hookName,
      valid: true,
      affirmative: true,
      cleanupComplete: true,
      noOwnedResources,
      unresolvedContainers: 0,
      unresolvedIds: [],
      reason: null,
      rawOutcome,
      rawType: 'object',
    };
  }

  if (hasCleanupComplete && rawOutcome.cleanupComplete === false) {
    const explicitCount = unresolvedContainersValid ? rawOutcome.unresolvedContainers : 0;
    const count = Math.max(explicitCount, unresolvedIds.length, 1);
    const negReason =
      typeof rawOutcome.reason === 'string' && rawOutcome.reason.length > 0
        ? rawOutcome.reason
        : 'CLEANUP_HOOK_REPORTED_INCOMPLETE';
    return {
      hookName,
      valid: !idsMalformed,
      affirmative: false,
      cleanupComplete: false,
      noOwnedResources: false,
      unresolvedContainers: count,
      unresolvedIds,
      reason: negReason,
      rawOutcome,
      rawType: 'object',
    };
  }

  const reportedCount = unresolvedContainersValid ? rawOutcome.unresolvedContainers : 0;
  const count = Math.max(reportedCount, unresolvedIds.length, 1);
  const malReason =
    typeof rawOutcome.reason === 'string' && rawOutcome.reason.length > 0
      ? rawOutcome.reason
      : 'CLEANUP_HOOK_PROOF_MALFORMED';
  return {
    hookName,
    valid: false,
    affirmative: false,
    cleanupComplete: false,
    noOwnedResources: false,
    unresolvedContainers: count,
    unresolvedIds,
    reason: malReason,
    rawOutcome,
    rawType: 'object',
  };
}

/**
 * Merges check-level onAbort and global onAbortCleanup proofs without double-counting identical
 * known unresolved IDs, while conservatively retaining unknown/anonymous debt and failing closed
 * when required hooks are absent, void, malformed, negative, or timed out.
 */
function mergePhase3AbortCleanupProofR2({
  check,
  cleanupRun,
  checkHookProvided,
  globalHookProvided,
  checkHookResult,
  globalHookResult,
}) {
  const evaluatedHooks = [checkHookResult, globalHookResult].filter(Boolean);
  const knownIds = new Set();
  let anonymousDebt = 0;
  for (const h of evaluatedHooks) {
    for (const id of h.unresolvedIds ?? []) knownIds.add(id);
    if (!h.affirmative || h.unresolvedContainers > 0) {
      anonymousDebt += Math.max(0, (h.unresolvedContainers ?? 0) - (h.unresolvedIds?.length ?? 0));
    }
  }
  const hookFailureReasons = evaluatedHooks
    .filter((h) => !(h.valid === true && h.affirmative === true && h.cleanupComplete === true))
    .map((h) => h.reason)
    .filter(Boolean);

  if (cleanupRun.timedOut) {
    const unsettledHooks =
      (checkHookProvided && !checkHookResult ? 1 : 0) + (globalHookProvided && !globalHookResult ? 1 : 0);
    const mergedUnresolved = Math.max(1, knownIds.size + anonymousDebt + unsettledHooks);
    const reasons = [...new Set([cleanupRun.expiredReason, ...hookFailureReasons].filter(Boolean))];
    return {
      cleanupComplete: false,
      verifiedNoOwnedResources: false,
      timedOut: true,
      cleanupDeadlineAt: cleanupRun.cleanupDeadlineAt,
      cleanupCompletedAt: cleanupRun.completedAt,
      unresolvedContainers: mergedUnresolved,
      unresolvedIds: [...knownIds],
      reason: reasons.join(';') || 'PHASE3_ABORT_CLEANUP_WATCHDOG_EXCEEDED',
      hookOutcomes: {
        checkOnAbort: checkHookResult,
        globalOnAbortCleanup: globalHookResult,
      },
    };
  }

  if (!checkHookProvided && !globalHookProvided) {
    if (check.expectedChildLaunches === 0 && check.noOwnedResources === true) {
      return {
        cleanupComplete: true,
        verifiedNoOwnedResources: true,
        timedOut: false,
        cleanupDeadlineAt: cleanupRun.cleanupDeadlineAt,
        cleanupCompletedAt: cleanupRun.completedAt,
        unresolvedContainers: 0,
        unresolvedIds: [],
        reason: null,
        hookOutcomes: {
          checkOnAbort: null,
          globalOnAbortCleanup: null,
        },
      };
    }
    const conservativeDebt =
      Number.isSafeInteger(check.expectedChildLaunches) && check.expectedChildLaunches > 0
        ? check.expectedChildLaunches
        : 1;
    return {
      cleanupComplete: false,
      verifiedNoOwnedResources: false,
      timedOut: false,
      cleanupDeadlineAt: cleanupRun.cleanupDeadlineAt,
      cleanupCompletedAt: cleanupRun.completedAt,
      unresolvedContainers: conservativeDebt,
      unresolvedIds: [],
      reason: 'CLEANUP_HOOK_ABSENT_NO_AFFIRMATIVE_PROOF',
      hookOutcomes: {
        checkOnAbort: null,
        globalOnAbortCleanup: null,
      },
    };
  }

  const allAffirmative =
    evaluatedHooks.length > 0 &&
    evaluatedHooks.every(
      (h) => h.valid === true && h.affirmative === true && h.cleanupComplete === true && h.unresolvedContainers === 0,
    );
  const verifiedNoOwnedResources = allAffirmative && evaluatedHooks.every((h) => h.noOwnedResources === true);
  const mergedUnresolved = allAffirmative ? 0 : Math.max(1, knownIds.size + anonymousDebt);
  const uniqueReasons = [...new Set(hookFailureReasons)];
  return {
    cleanupComplete: allAffirmative && mergedUnresolved === 0,
    verifiedNoOwnedResources,
    timedOut: false,
    cleanupDeadlineAt: cleanupRun.cleanupDeadlineAt,
    cleanupCompletedAt: cleanupRun.completedAt,
    unresolvedContainers: mergedUnresolved,
    unresolvedIds: [...knownIds],
    reason: allAffirmative ? null : uniqueReasons.join(';') || 'CLEANUP_HOOK_PROOF_FAILED',
    hookOutcomes: {
      checkOnAbort: checkHookResult,
      globalOnAbortCleanup: globalHookResult,
    },
  };
}

/**
 * Phase 3: Controlled fixture & containment suite (10 ordered checks, strictly separated from
 * Phases 1-2). Enforces cancellable phase/total watchdogs while awaited fixture callbacks are
 * pending, triggers bounded abort cleanup on expiry, and enforces post-receipt deadline checks.
 */
export async function runStageBPhase3ControlledSuiteR2({
  checks,
  expectedOrderedChecks = null,
  expectedTotalChildLaunches = null,
  expectedTotalPreLaunchRejectedRpcs = null,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  phaseWatchdogMs = 60000,
  totalDeadlineAt = null,
  abortSignal = null,
  sharedCleanupDeadlineAt = null,
  onAbortCleanup = null,
} = {}) {
  ensureR2(Array.isArray(checks) && checks.length === 10, 'PHASE3_TEN_ORDERED_CHECKS_REQUIRED');
  if (expectedOrderedChecks !== null) {
    ensureR2(
      Array.isArray(expectedOrderedChecks) && expectedOrderedChecks.length === 10,
      'PHASE3_EXPECTED_ORDERED_CHECKS_INVALID',
    );
  }
  for (let i = 0; i < checks.length; i++) {
    const c = checks[i];
    ensureR2(
      c &&
        c.order === i + 1 &&
        typeof c.id === 'string' &&
        c.id.length > 0 &&
        Number.isSafeInteger(c.expectedChildLaunches) &&
        c.expectedChildLaunches >= 0 &&
        typeof c.run === 'function',
      'PHASE3_CHECK_CONTRACT_INVALID_' + (i + 1),
    );
    if (expectedOrderedChecks !== null) {
      const exp = expectedOrderedChecks[i];
      const cExpRej = Number.isSafeInteger(c.expectedPreLaunchRejectedRpcs) ? c.expectedPreLaunchRejectedRpcs : 0;
      const eExpRej = Number.isSafeInteger(exp.expectedPreLaunchRejectedRpcs) ? exp.expectedPreLaunchRejectedRpcs : 0;
      ensureR2(
        c.order === exp.order &&
          c.id === exp.id &&
          c.expectedChildLaunches === exp.expectedChildLaunches &&
          cExpRej === eExpRej,
        'PHASE3_CHECK_ORDER_OR_IDENTITY_MISMATCH_' + (i + 1),
      );
    }
  }

  const results = [];
  let unresolvedContainers = 0;
  let operationalAbort = false;
  let abortedReason = null;
  let cleanupProof = null;
  let totalExpectedChildLaunches = checks.reduce((acc, c) => acc + c.expectedChildLaunches, 0);
  let totalExpectedPreLaunchRejectedRpcs = checks.reduce(
    (acc, c) => acc + (Number.isSafeInteger(c.expectedPreLaunchRejectedRpcs) ? c.expectedPreLaunchRejectedRpcs : 0),
    0,
  );
  let totalActualChildLaunches = 0;
  let totalActualPreLaunchRejectedRpcs = 0;
  let anyCountMissingOrMismatch = false;
  const start = now();
  const phaseDeadlineAt = start + phaseWatchdogMs;
  const watchdog = createWatchdogControllerR2({
    now,
    setTimer,
    clearTimer,
    phaseDeadlineAt,
    totalDeadlineAt,
    phaseReason: 'PHASE3_WATCHDOG_EXCEEDED',
    abortSignal,
  });

  try {
    for (const check of checks) {
      const pre = watchdog.checkExpired({ inclusive: true });
      if (pre.expired) {
        operationalAbort = true;
        abortedReason ??= pre.reason;
        results.push({ order: check.order, id: check.id, passed: false, observedReason: pre.reason, reason: pre.reason });
        break;
      }
      let checkAbortedByWatchdog = false;
      const checkAbortController = new AbortController();
      const unsubCheckAbort = watchdog.onAbort(() => {
        checkAbortedByWatchdog = true;
        if (!checkAbortController.signal.aborted) checkAbortController.abort();
      });
      try {
        const outcome = await watchdog.race(
          check.run({
            deadlineAt: watchdog.effectiveDeadlineAt,
            abortSignal: checkAbortController.signal,
            sharedCleanupDeadlineAt,
          }),
          { postCheckInclusive: false },
        );
        const unresolved =
          Number.isSafeInteger(outcome?.unresolvedContainers) && outcome.unresolvedContainers >= 0
            ? outcome.unresolvedContainers
            : 1;
        unresolvedContainers += unresolved;
        const expectedRejected = Number.isSafeInteger(check.expectedPreLaunchRejectedRpcs)
          ? check.expectedPreLaunchRejectedRpcs
          : 0;
        // R4: NEVER substitute expected counts for missing observations.
        const hasActualLaunches =
          Number.isSafeInteger(outcome?.actualChildLaunches) && outcome.actualChildLaunches >= 0;
        const actualChildLaunches = hasActualLaunches ? outcome.actualChildLaunches : null;
        const hasActualRejected =
          Number.isSafeInteger(outcome?.actualPreLaunchRejectedRpcs) && outcome.actualPreLaunchRejectedRpcs >= 0;
        const actualPreLaunchRejectedRpcs = hasActualRejected ? outcome.actualPreLaunchRejectedRpcs : null;
        const launchCountMatches = hasActualLaunches && actualChildLaunches === check.expectedChildLaunches;
        const rejectedCountMatches = hasActualRejected && actualPreLaunchRejectedRpcs === expectedRejected;
        const checkCleanupComplete =
          outcome?.cleanupComplete !== undefined ? outcome.cleanupComplete === true : unresolved === 0;

        if (hasActualLaunches) totalActualChildLaunches += actualChildLaunches;
        if (hasActualRejected) totalActualPreLaunchRejectedRpcs += actualPreLaunchRejectedRpcs;
        if (!launchCountMatches || !rejectedCountMatches) anyCountMissingOrMismatch = true;

        const passed = Boolean(
          outcome?.passed === true &&
            unresolved === 0 &&
            checkCleanupComplete &&
            launchCountMatches &&
            rejectedCountMatches,
        );
        const failureReason = passed
          ? null
          : !launchCountMatches
            ? `ACTUAL_CHILD_LAUNCH_COUNT_MISMATCH:expected=${check.expectedChildLaunches},actual=${actualChildLaunches}`
            : !rejectedCountMatches
              ? `ACTUAL_REJECTED_RPC_COUNT_MISMATCH:expected=${expectedRejected},actual=${actualPreLaunchRejectedRpcs}`
              : unresolved > 0 || !checkCleanupComplete
                ? `UNRESOLVED_CONTAINERS:${unresolved}`
                : outcome?.observedReason ?? 'CHECK_FAILED';

        results.push({
          order: check.order,
          id: check.id,
          expectedFailClosedOutcome: Boolean(check.expectedFailClosedOutcome),
          expectedChildLaunches: check.expectedChildLaunches,
          actualChildLaunches,
          expectedPreLaunchRejectedRpcs: expectedRejected,
          actualPreLaunchRejectedRpcs,
          passed,
          observedReason: failureReason ?? outcome?.observedReason ?? null,
          unresolvedContainers: unresolved,
          cleanupComplete: checkCleanupComplete,
          evidence: outcome?.evidence ?? null,
        });
        if (!passed) {
          operationalAbort = true;
          abortedReason ??= failureReason;
          // R4: STOP immediately on the first unexpected failure, leak, or count mismatch!
          break;
        }
      } catch (error) {
        operationalAbort = true;
        const reason = error?.watchdogReason ?? error.message;
        abortedReason ??= reason;
        let abortCleanupUnresolved = 0;
        let checkCleanupProof = null;
        if (checkAbortedByWatchdog || error?.watchdogReason) {
          const resolvedCleanupCutoffAt =
            typeof sharedCleanupDeadlineAt === 'function'
              ? sharedCleanupDeadlineAt()
              : finiteR2(sharedCleanupDeadlineAt)
                ? sharedCleanupDeadlineAt
                : finiteR2(totalDeadlineAt) && reason === 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED'
                  ? totalDeadlineAt + 5000
                  : null;
          const checkHookProvided = typeof check.onAbort === 'function';
          const globalHookProvided = typeof onAbortCleanup === 'function';
          let checkHookResult = null;
          let globalHookResult = null;
          const cleanupRun = await runBoundedCleanupR2({
            now,
            timeOrigin,
            setTimer,
            clearTimer,
            budgetMs: 5000,
            cleanupDeadlineAt: resolvedCleanupCutoffAt,
            label: 'PHASE3_ABORT_CLEANUP_WATCHDOG_EXCEEDED',
            fn: async (ctx) => {
              if (checkHookProvided) {
                try {
                  const rawCheck = await check.onAbort(ctx);
                  checkHookResult = evaluateCleanupHookOutcomeR2(rawCheck, { hookName: 'checkOnAbort' });
                } catch (hookErr) {
                  checkHookResult = evaluateCleanupHookOutcomeR2(null, {
                    hookName: 'checkOnAbort',
                    threw: true,
                    errorMessage: hookErr?.message ?? String(hookErr),
                  });
                }
              }
              if (globalHookProvided) {
                try {
                  const rawGlobal = await onAbortCleanup({ check, reason, ...ctx });
                  globalHookResult = evaluateCleanupHookOutcomeR2(rawGlobal, { hookName: 'globalOnAbortCleanup' });
                } catch (hookErr) {
                  globalHookResult = evaluateCleanupHookOutcomeR2(null, {
                    hookName: 'globalOnAbortCleanup',
                    threw: true,
                    errorMessage: hookErr?.message ?? String(hookErr),
                  });
                }
              }
              return { checkHookResult, globalHookResult };
            },
          });
          checkCleanupProof = mergePhase3AbortCleanupProofR2({
            check,
            cleanupRun,
            checkHookProvided,
            globalHookProvided,
            checkHookResult,
            globalHookResult,
          });
          abortCleanupUnresolved = checkCleanupProof.unresolvedContainers;
          unresolvedContainers += abortCleanupUnresolved;
          cleanupProof = checkCleanupProof;
        }
        results.push({
          order: check.order,
          id: check.id,
          expectedFailClosedOutcome: Boolean(check.expectedFailClosedOutcome),
          expectedChildLaunches: check.expectedChildLaunches,
          actualChildLaunches: null,
          expectedPreLaunchRejectedRpcs: Number.isSafeInteger(check.expectedPreLaunchRejectedRpcs)
            ? check.expectedPreLaunchRejectedRpcs
            : 0,
          actualPreLaunchRejectedRpcs: null,
          passed: false,
          observedReason: reason,
          unresolvedContainers: abortCleanupUnresolved,
          cleanupProof: checkCleanupProof,
        });
        // R4: Stop immediately on any check throw or watchdog abort.
        break;
      } finally {
        unsubCheckAbort();
      }
    }
    const postLoop = watchdog.checkExpired({ inclusive: false });
    if (postLoop.expired) {
      operationalAbort = true;
      abortedReason ??= postLoop.reason;
    }
  } finally {
    watchdog.close();
  }

  const targetLaunchTotal =
    Number.isSafeInteger(expectedTotalChildLaunches) ? expectedTotalChildLaunches : totalExpectedChildLaunches;
  const targetRejectedTotal = Number.isSafeInteger(expectedTotalPreLaunchRejectedRpcs)
    ? expectedTotalPreLaunchRejectedRpcs
    : totalExpectedPreLaunchRejectedRpcs;
  const totalsMatch =
    !anyCountMissingOrMismatch &&
    results.length === checks.length &&
    totalActualChildLaunches === targetLaunchTotal &&
    totalActualPreLaunchRejectedRpcs === targetRejectedTotal;

  if (!operationalAbort && !totalsMatch) {
    operationalAbort = true;
    abortedReason ??= `PHASE3_TOTAL_INVOCATION_COUNT_MISMATCH:launches=${totalActualChildLaunches}/${targetLaunchTotal},rejected=${totalActualPreLaunchRejectedRpcs}/${targetRejectedTotal}`;
  }

  cleanupProof ??= {
    cleanupComplete: unresolvedContainers === 0,
    timedOut: false,
    cleanupDeadlineAt: null,
    cleanupCompletedAt: now(),
    unresolvedContainers,
    reason: unresolvedContainers > 0 ? 'UNRESOLVED_CONTAINERS' : null,
  };

  const passedCount = results.filter((r) => r.passed).length;
  return {
    phase: 3,
    id: 'phase3_controlled_fixtures_and_containment_suite',
    fixturesUsed: true,
    strictlySeparatedFromLatencyBenchmarks: true,
    totalCount: checks.length,
    executedCount: results.length,
    passedCount,
    totalExpectedChildLaunches: targetLaunchTotal,
    totalActualChildLaunches,
    totalExpectedPreLaunchRejectedRpcs: targetRejectedTotal,
    totalActualPreLaunchRejectedRpcs,
    countsVerified: totalsMatch,
    unresolvedContainers,
    operationalAbort,
    abortedReason,
    cleanupProof,
    results,
  };
}

/**
 * Full Stage B orchestrator enforcing:
 * - Builds #1 & #2 first (with dedicated per-target 30s build watchdogs)
 * - 180,000ms total native validation wall-clock budget starting strictly AFTER builds freeze
 * - Separated expiry/abort -> immutable shared 5000ms cleanup join -> finalization:
 *   on total expiry, signals the active owned phase to abort, joins its teardown under ONE
 *   immutable shared 5000ms cleanup cutoff before writing or returning the final summary,
 *   preserves partial phase & affirmative/unresolved cleanup proof (never silent null), and
 *   clears all orchestrator timers prior to finalization.
 * - Phase 1 -> Phase 2 -> Phase 3 in exact order, stopping cleanly on host gate / failure / expiry
 * - R2 consumption ledger MUST remain absent throughout Stage B
 */
export async function runStageBValidationR2({
  packet,
  packetSha256,
  receipt,
  root,
  runBuild,
  runPhase1,
  runPhase2,
  runPhase3,
  now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  cleanupBudgetMs = 5000,
  existsFn = (p) => fs.existsSync(p),
  writeExclusiveFn = (p, text) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text, { flag: 'wx' });
  },
} = {}) {
  authorizationR2(receipt, { stage: 'stageB' });
  const r2LedgerPath = path.resolve(
    root,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  );
  ensureR2(!existsFn(r2LedgerPath), 'STAGE_B_R2_LEDGER_MUST_BE_ABSENT');

  const persistPhaseEvidence = (phaseIdx, phaseResult) => {
    if (!phaseResult || typeof writeExclusiveFn !== 'function') return;
    const rel = packet.isolatedNativeValidationPlan?.orderedPhases?.[phaseIdx]?.exclusiveResultFile;
    if (!rel) return;
    const outFull = path.resolve(root, rel);
    writeExclusiveFn(outFull, `${JSON.stringify(phaseResult, null, 2)}\n`);
  };

  let buildResult = null;
  let buildError = null;
  try {
    buildResult = await runBuild();
  } catch (err) {
    buildError = err;
    if (typeof writeExclusiveFn === 'function' && packet.hostGatesAndResourceBudgets.exclusiveSummaryFile) {
      const failedBuildSummary = {
        kind: 'timing-r2-stage-b-validation-summary',
        stageBPacketSha256: packetSha256,
        nativeValidationElapsedMs: 0,
        nativeValidationBudgetStartsAfterBuildFreeze: true,
        totalBudgetMs: packet.hostGatesAndResourceBudgets.maxStageBWallClockBudgetMs,
        totalWatchdogExceeded: false,
        buildFailed: true,
        buildError: err?.message ?? String(err),
        r2LedgerAbsentVerified: !existsFn(r2LedgerPath),
        buildResult: null,
        phase1: null,
        phase2: null,
        phase3: null,
        decision: {
          classification: 'FAILED_NO_GO',
          passed: false,
          reasons: [`STAGE_B_BUILD_FAILED:${err?.message ?? String(err)}`],
          checks: {},
        },
        stageCAuthorized: false,
        stage8Complete: false,
      };
      const outFull = path.resolve(root, packet.hostGatesAndResourceBudgets.exclusiveSummaryFile);
      writeExclusiveFn(outFull, `${JSON.stringify(failedBuildSummary, null, 2)}\n`);
      err.partialSummary = failedBuildSummary;
    }
    throw err;
  }

  const nativeValidationStartMs = now();
  const totalBudgetMs = packet.hostGatesAndResourceBudgets.maxStageBWallClockBudgetMs;
  const totalDeadlineAt = nativeValidationStartMs + totalBudgetMs;

  const totalWatchdog = createWatchdogControllerR2({
    now,
    setTimer,
    clearTimer,
    phaseDeadlineAt: totalDeadlineAt,
    totalDeadlineAt,
    phaseReason: 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED',
  });
  const totalAbortController = new AbortController();
  let sharedCleanupDeadlineAt = null;
  const lockSharedCleanupDeadlineAt = (at = now()) => {
    if (sharedCleanupDeadlineAt === null) {
      sharedCleanupDeadlineAt = Math.min(at + cleanupBudgetMs, totalDeadlineAt + cleanupBudgetMs);
    }
    return sharedCleanupDeadlineAt;
  };
  const unsubTotalAbort = totalWatchdog.onAbort(({ at }) => {
    lockSharedCleanupDeadlineAt(at);
    if (!totalAbortController.signal.aborted) {
      totalAbortController.abort();
    }
  });

  let phase1 = null;
  let phase2 = null;
  let phase3 = null;
  let totalWatchdogExceeded = false;
  let timedOutPhaseNumber = null;
  let unexpectedPhaseError = null;

  const runBoundedPhase = async (phaseNumber, phaseId, phaseFn) => {
    const pre = totalWatchdog.checkExpired({ inclusive: true });
    if (pre.expired) {
      totalWatchdogExceeded = true;
      return null;
    }

    const remainingTotalBudgetMs = Math.max(0, totalDeadlineAt - now());
    const phasePromise = Promise.resolve().then(() =>
      phaseFn({
        buildResult,
        totalDeadlineAt,
        remainingTotalBudgetMs,
        abortSignal: totalAbortController.signal,
        sharedCleanupDeadlineAt: () => sharedCleanupDeadlineAt,
      }),
    );

    let phaseSettled = false;
    let phaseValue = null;
    let phaseError = null;
    const phaseDone = phasePromise.then(
      (val) => {
        phaseSettled = true;
        phaseValue = val;
      },
      (err) => {
        phaseSettled = true;
        phaseError = err;
      },
    );

    // Stage 1: await either normal completion OR total-budget expiry
    const triggerOutcome = await Promise.race([
      phaseDone.then(() => ({ kind: 'settled' })),
      new Promise((resolve) => {
        const unsub = totalWatchdog.onAbort((info) => {
          resolve({ kind: 'expired', info });
        });
        phaseDone.finally(() => unsub());
      }),
    ]);

    if (triggerOutcome.kind === 'settled') {
      if (now() - nativeValidationStartMs >= totalBudgetMs || totalWatchdog.triggered) {
        totalWatchdogExceeded = true;
      }
      if (phaseError) throw phaseError;
      return phaseValue;
    }

    // Stage 2: total watchdog expired while phase is active -> signal abort and JOIN teardown
    // under ONE immutable shared cleanup cutoff BEFORE finalizing summary!
    totalWatchdogExceeded = true;
    timedOutPhaseNumber = phaseNumber;
    const joinCutoffAt = lockSharedCleanupDeadlineAt(triggerOutcome.info?.at ?? now());

    if (!phaseSettled) {
      const joinWatchdog = createWatchdogControllerR2({
        now,
        setTimer,
        clearTimer,
        phaseDeadlineAt: joinCutoffAt,
        phaseReason: 'STAGE_B_CLEANUP_JOIN_CUTOFF_EXCEEDED',
      });
      try {
        await Promise.race([
          phaseDone,
          new Promise((resolve) => {
            const unsub = joinWatchdog.onAbort(() => {
              // Yield microtasks so a nested phase's own same-tick cleanup cutoff can settle and
              // deliver its structured partial result before declaring an unjoined phase timeout.
              let q = Promise.resolve();
              for (let k = 0; k < 12; k++) q = q.then(() => {});
              q.then(() => resolve());
            });
            phaseDone.finally(() => unsub());
          }),
        ]);
      } finally {
        joinWatchdog.close();
      }
    }

    if (phaseSettled) {
      if (phaseError) {
        return {
          phase: phaseNumber,
          id: phaseId,
          abortedReason: 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED',
          operationalFailures: 1,
          operationalAbort: true,
          unresolvedContainers: 1,
          phaseError: phaseError?.message ?? String(phaseError),
          cleanupProof: {
            cleanupComplete: false,
            timedOut: false,
            cleanupDeadlineAt: joinCutoffAt,
            cleanupCompletedAt: now(),
            unresolvedContainers: 1,
            reason: phaseError?.message ?? 'PHASE_THREW_DURING_ABORT',
          },
        };
      }
      if (phaseValue && typeof phaseValue === 'object') {
        return phaseValue;
      }
    }

    // Forever-pending phase did not settle by immutable shared cleanup cutoff -> explicit debt, NEVER null.
    return {
      phase: phaseNumber,
      id: phaseId,
      abortedReason: 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED',
      operationalFailures: 1,
      operationalAbort: true,
      unresolvedContainers: 1,
      phaseJoinTimedOut: true,
      detachedPhaseStillPending: true,
      cleanupProof: {
        cleanupComplete: false,
        timedOut: true,
        cleanupDeadlineAt: joinCutoffAt,
        cleanupCompletedAt: now(),
        unresolvedContainers: 1,
        reason: 'STAGE_B_CLEANUP_JOIN_CUTOFF_EXCEEDED',
      },
    };
  };

  try {
    phase1 = await runBoundedPhase(1, 'phase1_real_helper_sequential_cadence', runPhase1);
    persistPhaseEvidence(0, phase1);

    if (!totalWatchdogExceeded && phase1 && !phase1.hostGateBlocked && phase1.operationalFailures === 0) {
      phase2 = await runBoundedPhase(2, 'phase2_real_helper_dual_sampler_concurrent', runPhase2);
      persistPhaseEvidence(1, phase2);
    }

    if (!totalWatchdogExceeded && phase2 && !phase2.hostGateBlocked && phase2.operationalFailures === 0) {
      phase3 = await runBoundedPhase(3, 'phase3_controlled_fixtures_and_containment_suite', runPhase3);
      persistPhaseEvidence(2, phase3);
    }

    // Final post-receipt total budget check after the last phase completes
    if (now() - nativeValidationStartMs >= totalBudgetMs || totalWatchdog.triggered) {
      totalWatchdogExceeded = true;
    }
  } catch (err) {
    unexpectedPhaseError = err;
  } finally {
    unsubTotalAbort();
    totalWatchdog.close();
  }

  ensureR2(!existsFn(r2LedgerPath), 'STAGE_B_CREATED_R2_LEDGER_FORBIDDEN');

  const nativeValidationElapsedMs = now() - nativeValidationStartMs;
  if (nativeValidationElapsedMs >= totalBudgetMs) {
    totalWatchdogExceeded = true;
  }

  const executedPhases = [
    phase1 ? { num: 1, ph: phase1 } : null,
    phase2 ? { num: 2, ph: phase2 } : null,
    phase3 ? { num: 3, ph: phase3 } : null,
  ].filter(Boolean);
  const totalUnresolvedContainers = executedPhases.reduce((acc, { ph }) => acc + (ph.unresolvedContainers ?? 0), 0);
  const anyPhaseJoinTimedOut = executedPhases.some(({ ph }) => ph.phaseJoinTimedOut === true);
  const allExecutedCleanupComplete = executedPhases.every(({ num, ph }) => {
    if (ph.cleanupProof) return ph.cleanupProof.cleanupComplete === true && (ph.unresolvedContainers ?? 0) === 0;
    if (num === timedOutPhaseNumber) return false;
    return (ph.unresolvedContainers ?? 0) === 0;
  });
  const cleanupReasons = [
    ...new Set(
      executedPhases
        .map(({ ph }) => ph.cleanupProof?.reason)
        .filter((r) => typeof r === 'string' && r.length > 0),
    ),
  ];
  const cleanupCoordination = {
    sharedCleanupDeadlineAt,
    cleanupComplete: allExecutedCleanupComplete && totalUnresolvedContainers === 0 && !anyPhaseJoinTimedOut,
    unresolvedContainers: totalUnresolvedContainers,
    anyPhaseJoinTimedOut,
    cleanupReasons,
    phaseCleanupProofs: {
      phase1: phase1?.cleanupProof ?? null,
      phase2: phase2?.cleanupProof ?? null,
      phase3: phase3?.cleanupProof ?? null,
    },
  };

  let decision;
  if (unexpectedPhaseError) {
    const reasons = [`STAGE_B_UNEXPECTED_PHASE_ERROR:${unexpectedPhaseError?.message ?? String(unexpectedPhaseError)}`];
    if (totalUnresolvedContainers > 0) reasons.push(`UNRESOLVED_CLEANUP_DEBT:${totalUnresolvedContainers}`);
    decision = { classification: 'FAILED_NO_GO', passed: false, reasons, checks: {} };
  } else if (totalWatchdogExceeded) {
    const reasons = ['STAGE_B_TOTAL_WATCHDOG_EXCEEDED'];
    if (totalUnresolvedContainers > 0) reasons.push(`UNRESOLVED_CLEANUP_DEBT:${totalUnresolvedContainers}`);
    else if (!cleanupCoordination.cleanupComplete) reasons.push('CLEANUP_UNVERIFIED');
    decision = { classification: 'FAILED_NO_GO', passed: false, reasons, checks: {} };
  } else {
    decision = evaluateStageBMarginR2({
      phase1,
      phase2,
      phase3,
      criteria: packet.decisionAndStoppingRules.numericalSufficientMarginCriterion,
    });
  }

  const summary = {
    kind: 'timing-r2-stage-b-validation-summary',
    stageBPacketSha256: packetSha256,
    nativeValidationElapsedMs,
    nativeValidationBudgetStartsAfterBuildFreeze: true,
    totalBudgetMs,
    totalWatchdogExceeded,
    unexpectedPhaseError: unexpectedPhaseError ? unexpectedPhaseError.message ?? String(unexpectedPhaseError) : null,
    cleanupCoordination,
    r2LedgerAbsentVerified: !existsFn(r2LedgerPath),
    buildResult,
    phase1,
    phase2,
    phase3,
    decision,
    stageCAuthorized: false,
    stage8Complete: false,
  };

  if (typeof writeExclusiveFn === 'function' && packet.hostGatesAndResourceBudgets.exclusiveSummaryFile) {
    const outFull = path.resolve(root, packet.hostGatesAndResourceBudgets.exclusiveSummaryFile);
    writeExclusiveFn(outFull, `${JSON.stringify(summary, null, 2)}\n`);
  }
  if (unexpectedPhaseError) {
    unexpectedPhaseError.partialSummary = summary;
    throw unexpectedPhaseError;
  }
  return summary;
}

export { BROKER_V3_SOURCE_SHA, POWER_HELPER_SOURCE_SHA, Win32JobBrokerClientV3 };
