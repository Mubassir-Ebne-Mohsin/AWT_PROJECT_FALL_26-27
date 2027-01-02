// Parent-side watchdog protocols (Stage 2A, Design R10 d84e6ad1...).
// Keeps R1.2.3 synthetic observeOwnedRole() intact and adds Design R10 observeWindowsBrokerRole()
// covering GAP-5, GAP-10, GAP-11, GAP-13, GAP-15, GAP-16, and GAP-18..GAP-29.
// Zero real process launches, Job Objects, or native calls in Stage 2A.
import { CONFIRMATORY_LIMITS as L, RULES, check } from './contract.mjs';
import { validateV6LimitReadback, QUALIFIED_V6_DLL_SHA256, EXPECTED_V6_JOB_LIMITS } from './v6-host-adapter.mjs';
import { validateLiveBrokerQualificationProof } from './stage4-qualification-pins.mjs';

const EXPECTED_V6_LIMITS_FULL = Object.freeze({
  flags: EXPECTED_V6_JOB_LIMITS.flags,
  killOnJobClose: true,
  jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
  processCommitBytes: EXPECTED_V6_JOB_LIMITS.processCommitBytes,
  activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
});

// Module-private registry of broker ports (GAP-5).
// Stage 4 allows liveWin32Qualified: true ONLY with verified Stage 2B qualification proof.
const TRUSTED_WATCHDOG_PORTS = new WeakMap();

export function registerWindowsBrokerPort(port, { syntheticTestOnly = true, liveQualificationProof = null } = {}) {
  check(port != null && typeof port === 'object', 'WATCHDOG_PORT_OBJECT_REQUIRED');
  if (syntheticTestOnly === true) {
    TRUSTED_WATCHDOG_PORTS.set(port, Object.freeze({
      liveWin32Qualified: false,
      syntheticTestOnly: true,
    }));
    return;
  }
  if (syntheticTestOnly !== false) {
    throw new Error('LIVE_WATCHDOG_PORT_MODE_INVALID');
  }
  const existing = TRUSTED_WATCHDOG_PORTS.get(port);
  if (existing && existing.syntheticTestOnly === true) {
    throw new Error('WATCHDOG_PORT_ALREADY_REGISTERED_SYNTHETIC');
  }
  if (port.syntheticOnly !== false) {
    throw new Error('SYNTHETIC_WATCHDOG_PORT_CANNOT_REGISTER_LIVE');
  }
  let verifiedProof;
  try {
    verifiedProof = validateLiveBrokerQualificationProof(liveQualificationProof);
  } catch {
    throw new Error('LIVE_WATCHDOG_QUALIFICATION_PROOF_INVALID');
  }
  TRUSTED_WATCHDOG_PORTS.set(port, Object.freeze({
    liveWin32Qualified: true,
    syntheticTestOnly: false,
    stage2bVerificationSha256: verifiedProof.stage2bVerificationSha256,
  }));
}

export function isWatchdogPortLiveQualified(port) {
  const meta = port != null ? TRUSTED_WATCHDOG_PORTS.get(port) : null;
  return meta?.liveWin32Qualified === true && meta?.syntheticTestOnly === false && port.syntheticOnly === false;
}

export function makeSlotClock(source) {
  let last = -Infinity;
  let fault = null;
  function nowMs() {
    if (fault) throw fault;
    try {
      const value = source.nowMs();
      check(Number.isFinite(value) && value >= 0 && value >= last, 'SLOT_CLOCK_INVALID');
      last = value;
      return value;
    } catch {
      fault = new Error('SLOT_CLOCK_INVALID');
      throw fault;
    }
  }
  const origin = nowMs();
  const end = origin + L.maxOfflineInvocationWallMs;
  check(Number.isFinite(end) && end > origin, 'SLOT_CLOCK_RANGE');
  return {
    nowMs, isoNow: () => source.isoNow(), end,
    assertOpen() {
      const now = nowMs();
      check(now <= end, 'OFFLINE_SLOT_DEADLINE');
      return now;
    },
  };
}

function complete(proof) {
  return proof?.rootExited === true && proof.active === 0 &&
    Array.isArray(proof.pids) && proof.pids.length === 0 &&
    proof.jobEmptyVerified === true && proof.tempRemoved === true;
}

// Legacy R1.2.3 synthetic protocol (preserved for W01..W24 regression compatibility).
export function observeOwnedRole({ port, scheduler, clock, request }) {
  check(port?.syntheticOnly === true && scheduler?.syntheticOnly === true, 'SYNTHETIC_PORT_REQUIRED');
  const start = clock.assertOpen();
  check(clock.end - start >= L.reserveOfflineWallMs, 'ROLE_RESERVE_EXHAUSTED');
  check(typeof request?.token === 'string' && request.token.length > 0, 'OBSERVER_TOKEN_REQUIRED');
  const workEnd = Math.min(clock.end, start + RULES.maxEngineWallMs);
  check(workEnd > start && workEnd - start <= RULES.maxEngineWallMs, 'WORK_CLOCK_RANGE');
  return new Promise(resolve => {
    let job, result, cancel, cleanupEnd, reason = null;
    let terminationRequested = false;
    function stopTree() {
      if (terminationRequested || !job) return;
      terminationRequested = true;
      check(job.terminateTree() === true, 'TREE_TERMINATION_FAILED');
    }

    let state = 'WORK';
    let generation = 0;
    const token = request.token;
    const deadlineByPhase = Object.freeze({
      roleMs: RULES.maxEngineWallMs, cleanupMs: L.cleanupMaxMs, jobKillOnClose: true,
    });

    function disarm() {
      ++generation;
      const stop = cancel;
      cancel = null;
      if (stop) stop();
    }

    function finish(clean) {
      if (state === 'DONE') return;
      state = 'DONE';
      try { disarm(); } catch { clean = false; }
      if (!clean) reason ??= 'CLEANUP_UNCERTAIN';
      resolve(Object.freeze({ ok: !reason && clean, reason, clean, result: !reason && clean ? result : null }));
    }

    function arm(deadline) {
      disarm();
      const epoch = generation;
      cancel = scheduler.at(deadline, () => {
        if (epoch !== generation || state === 'DONE') return;
        try {
          if (clock.nowMs() < deadline) return arm(deadline);
          if (state === 'WORK') return cleanup('ENGINE_WALL_EXCEEDED');
          inspect(true);
        } catch { emergency(); }
      });
      check(typeof cancel === 'function', 'OBSERVER_TIMER_MISSING');
    }

    function emergency() {
      if (state === 'DONE') return;
      reason ??= 'OBSERVER_FAILURE';
      state = 'CLEANUP';
      try { stopTree(); } catch { /* uncertain ownership retains the lock */ }
      finish(false);
    }

    function inspect(expired = false) {
      if (state !== 'CLEANUP') return;
      const proof = job.snapshot();
      if (clock.nowMs() > cleanupEnd) return finish(false);
      if (!complete(proof)) {
        if (expired) finish(false);
        return;
      }
      check(job.release() === true, 'JOB_RELEASE_UNVERIFIED');
      finish(clock.nowMs() <= cleanupEnd);
    }

    function cleanup(error) {
      if (state !== 'WORK') return;
      state = 'CLEANUP';
      reason = error;
      const now = clock.nowMs();
      cleanupEnd = Math.min(now, workEnd) + L.cleanupMaxMs;
      const exited = error == null && job.snapshot();
      if (error || !complete(exited)) {
        stopTree();
        reason ??= 'CLEANUP_INCOMPLETE';
      }
      arm(cleanupEnd);
      inspect(clock.nowMs() >= cleanupEnd);
    }

    function receive(event) {
      if (state === 'DONE') return;
      try {
        const now = clock.nowMs();
        if (event?.token !== token) return;
        if (state === 'CLEANUP') {
          if (event.kind === 'tree-change') inspect(now >= cleanupEnd);
          return;
        }
        if (now > workEnd) return cleanup('ENGINE_WALL_EXCEEDED');
        if (event.kind === 'progress') return;
        if (event.kind !== 'exit' || event.exitCode !== 0 || event.signal !== null ||
            event.timedOut !== false || event.terminationError !== 0) return cleanup('WORKER_EXIT_UNVERIFIED');
        if (typeof event.frame !== 'string' || Buffer.byteLength(event.frame, 'utf8') > RULES.maxResultBytes) {
          return cleanup('WORKER_FRAME_INVALID');
        }
        result = JSON.parse(event.frame);
        check(result?.status === 'SUCCESS' || result?.status === 'ERROR', 'WORKER_RESULT_INVALID');
        cleanup(null);
      } catch { emergency(); }
    }

    try {
      check(port.verify() === true, 'BINDING_UNVERIFIED');
      job = port.openSuspended(Object.freeze({ ...request, deadlineByPhase }));
      check(job.assignedBeforeResume === true && job.killOnClose === true &&
        job.dllSha256 === QUALIFIED_V6_DLL_SHA256 && job.token === token, 'JOB_IDENTITY_INVALID');
      validateV6LimitReadback(job.limits);
      check(clock.nowMs() < workEnd, 'STARTUP_TIMEOUT');
      arm(workEnd);
      check(state === 'WORK' && clock.nowMs() < workEnd, 'RESUME_TIMEOUT');
      check(job.resume(receive) === true, 'RESUME_FAILED');
    } catch { emergency(); }
  }).then(evidence => {
    try { check(port.verify() === true, 'BINDING_UNVERIFIED'); } catch {
      return Object.freeze({ ok: false, reason: 'FINAL_BINDING_FAILED', clean: evidence.clean, result: null });
    }
    return evidence;
  });
}

// ---------------------------------------------------------------------------
// Design R10 unified Windows broker lifecycle (S1..S6 -> W1..W4 -> C1..C6 -> F1)
// Covers GAP-5, GAP-10, GAP-11, GAP-13, GAP-15, GAP-16, and GAP-18..GAP-29.
// ---------------------------------------------------------------------------
export function observeWindowsBrokerRole({
  port,
  scheduler,
  clock,
  request,
  allowSyntheticForTestOnly = false,
}) {
  // GAP-5: Live path requires WeakMap-registered liveWin32Qualified broker port (always false in Stage 2A).
  if (!allowSyntheticForTestOnly) {
    check(isWatchdogPortLiveQualified(port), 'LIVE_WIN32_BROKER_UNQUALIFIED');
  } else {
    const meta = port != null ? TRUSTED_WATCHDOG_PORTS.get(port) : null;
    check(
      port?.syntheticOnly === true || meta?.syntheticTestOnly === true,
      'SYNTHETIC_PORT_REQUIRED'
    );
  }

  // S1 (GAP-22, GAP-28): Protect lookup, validate & capture non-empty string session token BEFORE any port call.
  let sessionToken;
  try {
    sessionToken = request?.token;
  } catch {
    throw new Error('OBSERVER_TOKEN_REQUIRED');
  }
  if (typeof sessionToken !== 'string' || sessionToken.trim().length === 0) {
    throw new Error('OBSERVER_TOKEN_REQUIRED');
  }

  // S1 (GAP-23, GAP-27): Protect lookup & validate finite clock/slotEnd BEFORE any port/scheduler call.
  let slotEnd;
  let start;
  try {
    const nowFn = clock?.nowMs;
    const endVal = clock?.end;
    if (typeof nowFn !== 'function' || typeof endVal !== 'number' || !Number.isFinite(endVal)) {
      throw new Error('OBSERVER_CLOCK_INVALID');
    }
    slotEnd = endVal;
    start = nowFn.call(clock);
  } catch {
    throw new Error('OBSERVER_CLOCK_INVALID');
  }
  if (typeof start !== 'number' || !Number.isFinite(start)) {
    throw new Error('OBSERVER_CLOCK_INVALID');
  }

  check(slotEnd - start >= L.reserveOfflineWallMs, 'ROLE_RESERVE_EXHAUSTED');
  const workEnd = Math.min(slotEnd, start + RULES.maxEngineWallMs);

  let lastNow = start;
  let clockFault = false;

  const trace = [];
  let state = 'LAUNCHING';
  let done = false;
  let cancel = null;
  let job = null;
  let cleanupEnd = null;
  let finalVerifyEnd = null;
  let reason = null;
  let result = null;
  let resumeStatus = 'PENDING'; // 'PENDING' | 'CONFIRMED' | 'FAILED'
  let validExitReceived = false;
  let exitCount = 0;
  let duplicateExitDetected = false;
  let bufferedEarlyExit = null;
  let terminationAttempted = false;
  let terminationRequested = false;
  let pendingTermination = null;
  let brokerKillAttempted = false;
  let brokerKillRequested = false;
  let brokerKillFailed = false;
  let studyLockRetained = true;
  let nativeHandlesClosed = false;
  let tempRemoved = false;
  let sessionReleased = false;
  let inShutdownWait = false;
  const cancelWaiters = [];
  let generation = 0;

  return new Promise(resolve => {
    // Guard both err.message lookup and string conversion; always fall back safely (GAP-28).
    function safeErrorReason(err, fallback) {
      let out = fallback;
      try {
        const msg = err?.message;
        if (msg != null) {
          const text = typeof msg === 'string' ? msg : String(msg);
          if (text.length > 0) out = text;
        }
      } catch {
        return fallback;
      }
      return out;
    }

    function readClock() {
      if (clockFault) return null;
      let v;
      try {
        const fn = clock?.nowMs;
        if (typeof fn !== 'function') {
          clockFault = true;
          return null;
        }
        v = fn.call(clock);
      } catch {
        clockFault = true;
        return null;
      }
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lastNow) {
        clockFault = true;
        return null;
      }
      lastNow = v;
      return v;
    }

    function disarm() {
      generation += 1;
      while (cancelWaiters.length > 0) {
        const fn = cancelWaiters.shift();
        try { fn(); } catch { /* best-effort cancel */ }
      }
      const stop = cancel;
      cancel = null;
      if (typeof stop === 'function') stop();
    }

    // Strict 3-valued broker liveness observation with protected single lookup (GAP-21, GAP-27).
    function observeBrokerLiveness() {
      try {
        const fn = port?.isBrokerAlive;
        if (typeof fn !== 'function') {
          return 'UNKNOWN';
        }
        const v = fn.call(port);
        if (v === false) return 'EXITED';
        if (v === true) return 'ALIVE';
        return 'UNKNOWN';
      } catch {
        return 'UNKNOWN';
      }
    }

    // Skip kill on confirmed 'EXITED'; request at most once for 'ALIVE' or 'UNKNOWN' (GAP-21, GAP-27, GAP-29).
    function killBrokerOnce() {
      if (brokerKillAttempted) return;
      if (observeBrokerLiveness() === 'EXITED') return;
      brokerKillAttempted = true;
      try {
        const fn = port?.killBroker;
        if (typeof fn !== 'function') {
          brokerKillFailed = true;
          return;
        }
        brokerKillRequested = true;
        const outcome = fn.call(port);
        if (outcome === false) brokerKillFailed = true;
      } catch {
        brokerKillFailed = true;
      }
    }

    // Best-effort tree termination with protected single lookup and async rejection handling (GAP-25, GAP-27).
    function requestTerminateTree() {
      if (terminationAttempted || !job) return;
      terminationAttempted = true;
      try {
        const fn = job.terminateTree;
        if (typeof fn !== 'function') return;
        terminationRequested = true;
        const out = fn.call(job);
        if (out != null && typeof out.then === 'function') {
          pendingTermination = out.then(
            val => {
              if (val !== true) reason ??= 'TREE_TERMINATION_FAILED';
              return val === true;
            },
            () => {
              reason ??= 'TREE_TERMINATION_FAILED';
              return false;
            }
          );
          return;
        }
        if (out !== true) {
          reason ??= 'TREE_TERMINATION_FAILED';
        }
      } catch {
        reason ??= 'TREE_TERMINATION_FAILED';
      }
    }

    function raceWithCancel(promise) {
      return new Promise(res => {
        let finished = false;
        const finish = val => {
          if (finished) return;
          finished = true;
          res(val);
        };
        cancelWaiters.push(() => finish(null));
        promise.then(finish, () => finish(null));
      });
    }

    function waitImmediateCancellable() {
      return new Promise(res => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearImmediate(imm);
          res();
        };
        const imm = setImmediate(finish);
        cancelWaiters.push(finish);
      });
    }

    async function pollCleanupSnapshot(shouldRetry) {
      let prevClock = null;
      let sameClockPolls = 0;
      let proof = null;
      let afterSnap = null;
      while (true) {
        proof = await job.snapshot();
        if (done) return { proof, afterSnap: null };
        afterSnap = readClock();
        if (afterSnap === null || afterSnap > cleanupEnd) {
          return { proof, afterSnap };
        }
        if (
          proof?.disconnectAt != null ||
          (proof?.tempRemoved === true && proof?.nativeHandlesClosed !== true)
        ) {
          return { proof, afterSnap };
        }
        const converged =
          proof?.hasExited === true &&
          proof?.stdioClosed === true &&
          proof?.nativeHandlesClosed === true &&
          proof?.active === 0 &&
          Array.isArray(proof?.pids) &&
          proof.pids.length === 0 &&
          proof?.jobEmptyVerified === true &&
          proof?.tempRemoved === true;
        if (converged || (!shouldRetry && proof?.cleanupInProgress !== true)) {
          return { proof, afterSnap };
        }
        if (prevClock !== null && afterSnap === prevClock) {
          sameClockPolls += 1;
          if (sameClockPolls >= 3) {
            return { proof, afterSnap };
          }
        } else {
          sameClockPolls = 0;
          prevClock = afterSnap;
        }
        await waitImmediateCancellable();
        if (done) return { proof, afterSnap: null };
      }
    }

    function settle(clean, finalReason = null) {
      if (done) return;
      done = true;
      state = 'DONE';
      if (finalReason != null) reason ??= finalReason;
      try { disarm(); } catch { clean = false; }

      if (clockFault) {
        clean = false;
        reason = 'OBSERVER_CLOCK_INVALID';
        result = null;
      }

      if (duplicateExitDetected || exitCount > 1) {
        clean = false;
        reason = 'DUPLICATE_WORKER_EXIT';
        result = null;
      }

      if (clean === true && (resumeStatus !== 'CONFIRMED' || validExitReceived !== true || exitCount !== 1)) {
        clean = false;
        reason ??= 'RESUME_OR_EXIT_UNCONFIRMED';
      }

      let liveness = observeBrokerLiveness();
      if (clean === true && reason === null) {
        if (liveness === 'ALIVE') {
          clean = false;
          reason = 'BROKER_STILL_ALIVE_AFTER_RELEASE';
          killBrokerOnce();
          liveness = observeBrokerLiveness();
        } else if (liveness !== 'EXITED') {
          clean = false;
          reason = 'BROKER_LIVENESS_UNVERIFIED';
          killBrokerOnce();
          liveness = observeBrokerLiveness();
        }
      } else if (liveness !== 'EXITED') {
        killBrokerOnce();
        liveness = observeBrokerLiveness();
      }

      const brokerStatusAtSettle = liveness;
      const brokerTerminationVerified = liveness === 'EXITED';
      const brokerAliveAtSettle = liveness === 'ALIVE' ? true : liveness === 'EXITED' ? false : null;
      if (!brokerTerminationVerified) {
        clean = false;
        reason ??= 'BROKER_TERMINATION_UNVERIFIED';
        studyLockRetained = true;
        result = null;
      }

      if (!clean) {
        reason ??= 'CLEANUP_UNCERTAIN';
        studyLockRetained = true;
        result = null;
      }
      const ok = reason === null && clean === true && brokerTerminationVerified;
      if (ok) studyLockRetained = false;

      resolve(Object.freeze({
        ok,
        clean,
        reason,
        result: ok ? result : null,
        resumeStatus,
        validExitReceived,
        exitCount,
        clockInvalid: clockFault,
        workEnd,
        cleanupEnd,
        finalVerifyEnd,
        trace: Object.freeze([...trace]),
        brokerKilled: brokerKillRequested,
        brokerKillRequested,
        brokerKillFailed,
        brokerStatusAtSettle,
        brokerAliveAtSettle,
        brokerTerminationVerified,
        terminationRequested,
        nativeHandlesClosed,
        tempRemoved,
        sessionReleased,
        studyLockRetained,
        eligibleForContinuation: ok,
        retryAllowed: false,
      }));
    }

    // F1: Mandatory post-cleanup port.verify() covered by bounded FINAL_VERIFY deadline (GAP-15, GAP-24).
    async function runFinalVerify(cleanBeforeF1, entryReason = null) {
      if (done || state === 'FINAL_VERIFY') return;
      state = 'FINAL_VERIFY';
      try {
        if (entryReason != null) reason ??= entryReason;

        finalVerifyEnd = Math.min(slotEnd, cleanupEnd ?? (workEnd + L.cleanupMaxMs));
        const nowStart = readClock();
        if (nowStart === null) {
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          settle(false, reason);
          return;
        }
        if (nowStart > finalVerifyEnd || nowStart > slotEnd) {
          reason ??= 'FINAL_BINDING_DEADLINE_EXCEEDED';
          requestTerminateTree();
          killBrokerOnce();
          settle(false, reason);
          return;
        }

        arm(finalVerifyEnd);
        trace.push('F1_TIMER_ARMED');

        let finalVerifyOk = false;
        try {
          trace.push('F1_FINAL_VERIFY');
          finalVerifyOk = (await port.verify({
            token: sessionToken,
            phase: cleanBeforeF1 ? 'POST_CLEANUP' : 'POST_FAILURE',
          })) === true;
        } catch {
          finalVerifyOk = false;
        }
        if (done) return;

        const nowEnd = readClock();
        if (nowEnd === null) {
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          settle(false, reason);
          return;
        }
        if (nowEnd > finalVerifyEnd || nowEnd > slotEnd) {
          reason ??= 'FINAL_BINDING_DEADLINE_EXCEEDED';
          requestTerminateTree();
          killBrokerOnce();
          settle(false, reason);
          return;
        }
        if (!finalVerifyOk) {
          settle(false, 'FINAL_BINDING_FAILED');
          return;
        }
        if (cleanBeforeF1 === true && reason === null && typeof port.shutdownBroker === 'function') {
          let shutRes = false;
          inShutdownWait = true;
          try {
            trace.push('F1_BROKER_SHUTDOWN');
            shutRes = await port.shutdownBroker({
              token: sessionToken,
              isCancelled: () => done,
              registerCancel: fn => {
                if (typeof fn === 'function') {
                  if (done) {
                    try { fn(); } catch { /* ignore */ }
                  } else {
                    cancelWaiters.push(fn);
                  }
                }
              },
            });
          } catch {
            shutRes = false;
          } finally {
            inShutdownWait = false;
          }
          if (done) return;
          const nowShut = readClock();
          if (nowShut === null) {
            reason ??= 'OBSERVER_CLOCK_INVALID';
            requestTerminateTree();
            killBrokerOnce();
            settle(false, reason);
            return;
          }
          if (nowShut > finalVerifyEnd || nowShut > slotEnd) {
            reason ??= 'FINAL_BINDING_DEADLINE_EXCEEDED';
            requestTerminateTree();
            killBrokerOnce();
            settle(false, reason);
            return;
          }
          if (shutRes === false || (shutRes && typeof shutRes === 'object' && shutRes.ackOk === false)) {
            killBrokerOnce();
            settle(false, 'BROKER_SHUTDOWN_FAILED');
            return;
          }
          if (shutRes && typeof shutRes === 'object' && shutRes.liveness === 'ALIVE') {
            killBrokerOnce();
            settle(false, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
            return;
          }
        }
        settle(cleanBeforeF1, reason);
      } catch (err) {
        const fallback = 'FINAL_VERIFY_ERROR';
        reason ??= safeErrorReason(err, fallback);
        requestTerminateTree();
        killBrokerOnce();
        settle(false, reason);
      }
    }

    function arm(deadline) {
      disarm();
      const epoch = generation;
      const scheduleFn = scheduler?.at;
      if (typeof scheduleFn !== 'function') {
        throw new Error('SCHEDULER_INVALID');
      }
      const stop = scheduleFn.call(scheduler, deadline, () => {
        if (done || epoch !== generation) return;
        try {
          const now = readClock();
          if (now === null) {
            reason ??= 'OBSERVER_CLOCK_INVALID';
            requestTerminateTree();
            killBrokerOnce();
            if (state === 'FINAL_VERIFY') {
              settle(false, reason);
            } else {
              void runFinalVerify(false, reason);
            }
            return;
          }
          if (now < deadline) {
            arm(deadline);
            return;
          }
          if (state === 'LAUNCHING') {
            trace.push('STARTUP_DEADLINE_EXPIRED');
            reason ??= 'STARTUP_DEADLINE_EXCEEDED';
            requestTerminateTree();
            killBrokerOnce();
            void runFinalVerify(false, reason);
            return;
          }
          if (state === 'WORK') {
            trace.push('W2_WORK_DEADLINE_EXPIRED');
            const timeoutReason = resumeStatus !== 'CONFIRMED'
              ? 'RESUME_ACK_TIMEOUT'
              : 'ENGINE_WALL_EXCEEDED';
            void enterCleanup(timeoutReason);
            return;
          }
          if (state === 'CLEANUP') {
            trace.push('CLEANUP_DEADLINE_EXPIRED');
            reason ??= 'CLEANUP_DEADLINE_EXCEEDED';
            requestTerminateTree();
            killBrokerOnce();
            void runFinalVerify(false, reason);
            return;
          }
          if (state === 'FINAL_VERIFY') {
            if (inShutdownWait) {
              trace.push('F1_SHUTDOWN_EXIT_DEADLINE_EXCEEDED');
              reason ??= 'BROKER_STILL_ALIVE_AFTER_RELEASE';
            } else {
              trace.push('F1_FINAL_VERIFY_DEADLINE_EXPIRED');
              reason ??= 'FINAL_BINDING_DEADLINE_EXCEEDED';
            }
            requestTerminateTree();
            killBrokerOnce();
            settle(false, reason);
          }
        } catch {
          reason ??= 'OBSERVER_FAILURE';
          requestTerminateTree();
          killBrokerOnce();
          settle(false, reason);
        }
      });
      if (typeof stop !== 'function') {
        throw new Error('SCHEDULER_CANCEL_INVALID');
      }
      cancel = stop;
    }

    // Full enterCleanup() wrapped in try/catch (GAP-11, GAP-26, GAP-28).
    async function enterCleanup(entryReason) {
      if (done || state === 'CLEANUP' || state === 'FINAL_VERIFY') return;
      state = 'CLEANUP';
      reason = entryReason;
      try {
        const now = readClock();
        if (now === null) {
          cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + L.cleanupMaxMs);
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + L.cleanupMaxMs);
        arm(cleanupEnd);

        if (entryReason != null) {
          requestTerminateTree();
        }
        if (!job) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'JOB_MISSING');
          return;
        }

        if (pendingTermination != null) {
          await raceWithCancel(pendingTermination);
          if (done) return;
        }

        const { proof, afterSnap } = await pollCleanupSnapshot(entryReason != null);
        if (done) return;
        if (afterSnap === null) {
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        if (afterSnap > cleanupEnd) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_DEADLINE_EXCEEDED');
          return;
        }
        if (proof?.disconnectAt === 'BEFORE_C3') {
          killBrokerOnce();
          await runFinalVerify(false, 'CLEANUP_DISCONNECT_BEFORE_C3');
          return;
        }
        if (proof?.hasExited !== true) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_EXIT_UNVERIFIED');
          return;
        }
        trace.push('C1_EXITED');

        if (proof?.stdioClosed !== true) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_STDIO_OPEN');
          return;
        }
        trace.push('C2_STDIO_CLOSED');

        if (proof?.tempRemoved === true && proof?.nativeHandlesClosed !== true) {
          killBrokerOnce();
          await runFinalVerify(false, 'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3');
          return;
        }
        if (proof?.disconnectAt === 'BETWEEN_C3_AND_C4') {
          nativeHandlesClosed = proof?.nativeHandlesClosed === true;
          killBrokerOnce();
          await runFinalVerify(false, 'CLEANUP_DISCONNECT_BETWEEN_C3_AND_C4');
          return;
        }
        if (
          proof?.nativeHandlesClosed !== true ||
          proof?.active !== 0 ||
          !Array.isArray(proof?.pids) ||
          proof.pids.length !== 0 ||
          proof?.jobEmptyVerified !== true
        ) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_HANDLES_OR_TREE_OPEN');
          return;
        }
        if (
          proof?.peakCommitOk !== true ||
          typeof proof?.peakJobCommitBytes !== 'number' ||
          !Number.isSafeInteger(proof.peakJobCommitBytes) ||
          proof.peakJobCommitBytes < 0 ||
          proof.peakJobCommitBytes > 201326592
        ) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_PEAK_COMMIT_INVALID');
          return;
        }
        nativeHandlesClosed = true;
        trace.push('C3_CLOSE_VERIFIED');

        if (proof?.tempRemoved !== true) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_TEMP_NOT_REMOVED');
          return;
        }
        tempRemoved = true;
        trace.push('C4_TEMP_REMOVED');

        if (proof?.disconnectAt === 'BETWEEN_C4_AND_C5') {
          killBrokerOnce();
          await runFinalVerify(false, 'CLEANUP_DISCONNECT_BETWEEN_C4_AND_C5');
          return;
        }

        const rel = await job.release();
        if (done) return;
        const afterRel = readClock();
        if (afterRel === null) {
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        if (afterRel > cleanupEnd) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'CLEANUP_DEADLINE_EXCEEDED');
          return;
        }
        if (
          rel?.released !== true ||
          rel?.closedNativeHandles !== false ||
          rel?.deletedTempDir !== false
        ) {
          killBrokerOnce();
          await runFinalVerify(false, 'JOB_RELEASE_CONTRACT_INVALID');
          return;
        }
        sessionReleased = true;
        trace.push('C5_SESSION_RELEASED');

        await runFinalVerify(
          reason === null &&
            resumeStatus === 'CONFIRMED' &&
            validExitReceived === true &&
            exitCount === 1 &&
            !duplicateExitDetected,
          reason
        );
      } catch (err) {
        const fallback = 'CLEANUP_ERROR';
        reason ??= safeErrorReason(err, fallback);
        requestTerminateTree();
        killBrokerOnce();
        await runFinalVerify(false, reason);
      }
    }

    function normalizeEventKind(ev) {
      const eventMap = {
        exit: 'exit',
        tree_change: 'tree-change',
        progress: 'progress',
        broker_error: 'broker-error',
      };
      const hasEvent = Object.prototype.hasOwnProperty.call(ev, 'event') && ev.event !== undefined;
      const hasKind = Object.prototype.hasOwnProperty.call(ev, 'kind') && ev.kind !== undefined;
      if (hasEvent) {
        const mapped = Object.prototype.hasOwnProperty.call(eventMap, ev.event) ? eventMap[ev.event] : null;
        if (!mapped) return null;
        if (hasKind && ev.kind !== mapped) return null;
        return mapped;
      }
      return hasKind ? ev.kind : null;
    }

    function receive(event) {
      if (done) return;
      try {
        if (event?.token !== sessionToken) return;
        const kind = normalizeEventKind(event);
        if (kind == null) {
          if (state === 'WORK') void enterCleanup('WORKER_EVENT_INVALID');
          return;
        }

        // GAP-19: Reject any second matching exit (identical or conflicting, in WORK or CLEANUP).
        if (kind === 'exit') {
          exitCount += 1;
          if (exitCount > 1) {
            duplicateExitDetected = true;
            result = null;
            bufferedEarlyExit = null;
            trace.push('W3_DUPLICATE_EXIT_REJECTED');
            if (state === 'WORK') {
              void enterCleanup('DUPLICATE_WORKER_EXIT');
            } else {
              reason = 'DUPLICATE_WORKER_EXIT';
            }
            return;
          }
        }

        if (state !== 'WORK') return;
        const now = readClock();
        if (now === null) {
          void enterCleanup('OBSERVER_CLOCK_INVALID');
          return;
        }
        if (now > workEnd) {
          trace.push('W2_WORK_DEADLINE_EXPIRED');
          const timeoutReason = resumeStatus !== 'CONFIRMED'
            ? 'RESUME_ACK_TIMEOUT'
            : 'ENGINE_WALL_EXCEEDED';
          void enterCleanup(timeoutReason);
          return;
        }
        if (kind === 'progress') return;
        if (
          kind !== 'exit' ||
          event.exitCode !== 0 ||
          event.signal !== null ||
          event.timedOut !== false ||
          event.terminationError !== 0
        ) {
          void enterCleanup('WORKER_EXIT_UNVERIFIED');
          return;
        }
        if (typeof event.frame !== 'string' || Buffer.byteLength(event.frame, 'utf8') > RULES.maxResultBytes) {
          void enterCleanup('WORKER_FRAME_INVALID');
          return;
        }
        const parsed = JSON.parse(event.frame);
        if (parsed?.status !== 'SUCCESS' && parsed?.status !== 'ERROR') {
          void enterCleanup('WORKER_RESULT_INVALID');
          return;
        }
        result = parsed;
        validExitReceived = true;
        trace.push('W3_VALID_EXIT');

        if (resumeStatus === 'CONFIRMED') {
          void enterCleanup(null);
        } else if (resumeStatus === 'PENDING') {
          bufferedEarlyExit = parsed;
          trace.push('W3_EARLY_EXIT_AWAITING_RESUME_ACK');
        }
      } catch {
        void enterCleanup('WORKER_EVENT_ERROR');
      }
    }

    (async () => {
      try {
        trace.push('S1_BUDGET_OK');
        arm(workEnd);
        trace.push('S2_TIMER_ARMED');

        trace.push('S3_VERIFY_START');
        const verified = await port.verify({ token: sessionToken, phase: 'PRE_LAUNCH' });
        if (done) return;
        if (verified !== true) throw new Error('BINDING_UNVERIFIED');
        const afterVerify = readClock();
        if (afterVerify === null) {
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        if (afterVerify >= workEnd) {
          reason ??= 'STARTUP_DEADLINE_EXCEEDED';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        trace.push('S3_VERIFY_OK');

        trace.push('S4_OPEN_SUSPENDED_START');
        job = await port.openSuspended({ token: sessionToken, workEnd, request });
        if (done) return;

        // S5: Validate identity, pinned V6 DLL hash, and all 5 V6 limits (GAP-18, GAP-22).
        if (
          job?.assignedBeforeResume !== true ||
          job?.killOnClose !== true ||
          job?.token !== sessionToken
        ) {
          throw new Error('JOB_IDENTITY_INVALID');
        }
        if (job?.dllSha256 !== QUALIFIED_V6_DLL_SHA256) {
          throw new Error('JOB_DLL_HASH_INVALID');
        }
        const lim = job?.limits;
        if (
          lim == null ||
          typeof lim !== 'object' ||
          lim.flags !== EXPECTED_V6_LIMITS_FULL.flags ||
          lim.killOnJobClose !== EXPECTED_V6_LIMITS_FULL.killOnJobClose ||
          lim.jobCommitBytes !== EXPECTED_V6_LIMITS_FULL.jobCommitBytes ||
          lim.processCommitBytes !== EXPECTED_V6_LIMITS_FULL.processCommitBytes ||
          lim.activeProcessLimit !== EXPECTED_V6_LIMITS_FULL.activeProcessLimit
        ) {
          throw new Error('JOB_LIMITS_INVALID');
        }
        const afterOpen = readClock();
        if (afterOpen === null) {
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        if (afterOpen >= workEnd) {
          reason ??= 'STARTUP_DEADLINE_EXCEEDED';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        trace.push('S5_JOB_VERIFIED');

        state = 'WORK';
        resumeStatus = 'PENDING';
        trace.push('S6_WORK_RESUMED');

        let resumed;
        try {
          resumed = await job.resume(receive);
        } catch {
          if (done) return;
          resumeStatus = 'FAILED';
          await enterCleanup('RESUME_FAILED');
          return;
        }
        if (done || state !== 'WORK') return;

        if (resumed !== true) {
          resumeStatus = 'FAILED';
          await enterCleanup('RESUME_FAILED');
          return;
        }
        const afterResume = readClock();
        if (afterResume === null) {
          resumeStatus = 'FAILED';
          await enterCleanup('OBSERVER_CLOCK_INVALID');
          return;
        }
        if (afterResume > workEnd) {
          resumeStatus = 'FAILED';
          await enterCleanup('RESUME_ACK_DEADLINE_EXCEEDED');
          return;
        }
        resumeStatus = 'CONFIRMED';
        trace.push('S6_RESUME_CONFIRMED');

        if (bufferedEarlyExit !== null) {
          await enterCleanup(null);
        }
      } catch (err) {
        if (done) return;
        const fallback = 'STARTUP_ERROR';
        reason ??= safeErrorReason(err, fallback);
        requestTerminateTree();
        killBrokerOnce();
        await runFinalVerify(false, reason);
      }
    })();
  });
}
