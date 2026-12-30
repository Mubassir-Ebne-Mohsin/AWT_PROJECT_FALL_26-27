/** LP1 isolated native phase: frozen LP1 body, private binding-controlled native adapter. */
import os from 'node:os';
import {getLP1Context} from './timing-r2-lp1-native-binding.mjs';
import {LP1NativeObserver} from './timing-r2-lp1-native-observer.mjs';
import {persistLP1} from './timing-r2-lp1-native-persistence.mjs';
import {performance} from 'node:perf_hooks';
import {ensureR2,finiteR2} from './timing-r2-core.mjs';
import {DeadlineTimers} from './timing-r1-timers.mjs';
import {OwnedHostSamplerR2,STAGE_B_PHASE1_TICK_OFFSETS_MS,checkSubPhaseMonotonicityR2} from './timing-r2-host-sampler.mjs';
import {summarizeStageBSamplesR2} from './timing-r2-stage-b-runner.mjs';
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
async function runNativePhaseInternal({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  readMemory = defaultReadMemory,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  samplerKind = 'stageB',
  afterSampleHook = () => {},
  phaseWatchdogMs = 60000,
  totalDeadlineAt = null,
  abortSignal = null,
  sharedCleanupDeadlineAt = null,
  maxRawBytes = 16777216,
} = {}) {
  ensureR2(samplerKind === 'stageB', 'LP1_NATIVE_SAMPLER_MODE');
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
          let observation;
          try {
            observation = await watchdog.race((async () => {
              const value = broker.afterSampleObservation({ rawSample, record: rec });
              await afterSampleHook({ rawSample, record: rec, broker });
              return value;
            })(), { postCheckInclusive: true });
          } catch (error) {
            broker.fault(error.watchdogReason ?? error.message ?? "LP1_OBSERVATION_HOOK_ERROR");
            observation = { stopReason: broker.lpStop };
          }
          const observationCompletedAt = now();

          if (!rawSample.valid || !rawSample.cleanupComplete) {
            operationalFailures++;
            if (rawSample.reasons.includes('memory') || rawSample.reasons.includes('cpu') || rawSample.reasons.includes('power')) {
              return { abortReason: `HOST_OR_POWER_GATE_FAILED:${rawSample.reasons.join(',')}`, completedAtMs: observationCompletedAt };
            }
            return { abortReason: `SAMPLE_INVALID:${rawSample.reasons.join(',')}`, completedAtMs: observationCompletedAt };
          }
          if (observation?.stopReason || broker.lpStop) {
            operationalFailures++;
            return { abortReason: observation?.stopReason ?? broker.lpStop, completedAtMs: observationCompletedAt };
          }
          if (Buffer.byteLength(JSON.stringify(samples), 'utf8') > maxRawBytes) {
            operationalFailures++;
            return { abortReason: 'RAW_BYTE_BUDGET_EXCEEDED', completedAtMs: observationCompletedAt };
          }
          return { abortReason: null, completedAtMs: observationCompletedAt };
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
    brokerStarted ||= broker.lp1StartAttempted === true || broker.child !== null;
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
      observation: broker.finalizeObservation({ cleanupProof, samples, abortedReason }),
      tickScheduleLog,
      samplerClose: closed,
      brokerShutdown,
      samples,
    };
  }
}


export async function runLP1NativePhase1(binding){
 const c=getLP1Context(binding);let broker;
 const phase=await runNativePhaseInternal({receipt:c.adapterReceipt,helperBinarySha256:c.packet.binaries.powerStatusHelperExe.sha256,createBrokerClient:()=>{broker=new LP1NativeObserver(binding);return broker;},readMemory:c.readMemory,now:c.now,timeOrigin:c.timeOrigin,setTimer:c.setTimer,clearTimer:c.clearTimer,abortSignal:c.abortSignal,samplerKind:'stageB'});
 if(phase.hostGateBlocked)return {exitCode:2,status:'PREFLIGHT_BLOCKED_ATTEMPT_UNUSED',attemptConsumed:false,phase};
 // A start-boundary pin/host failure can leave a verified binding without a marker.
 let evidence;try{evidence=await persistLP1(binding,phase,broker);}catch(error){evidence={verified:false,error:error.message};}
 return {exitCode:evidence.verified?0:2,status:evidence.verified?'DIAGNOSTIC_SAVED':'EVIDENCE_INCOMPLETE',stage8Accepted:false,evidence,phase};
}
