// Pure in-memory synthetic reference models for Windows Integration Design R10.
// Zero real OS calls, processes, Job Objects, Win32 APIs, or filesystem writes.
import assert from 'node:assert/strict';

const MAX_RESULT_BYTES = 2097152;
const ENGINE_WALL_MS = 45000;
const CLEANUP_MAX_MS = 30000;
const RESERVE_OFFLINE_WALL_MS = 75000;

export const QUALIFIED_V6_DLL_SHA256 = 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a';
export const EXPECTED_V6_LIMITS = Object.freeze({
  flags: 0x2308,
  killOnJobClose: true,
  jobCommitBytes: 268435456,
  processCommitBytes: 268435456,
  activeProcessLimit: 2,
});

// ---------------------------------------------------------------------------
// Contract 1: Continuous unified lifecycle (S1..S6 -> W1..W4 -> C1..C6 -> F1)
// - Bounded independent deadline stays armed through FINAL_VERIFY (GAP-15)
// - Explicit resumeStatus gate requires true ack + valid exit (GAP-16)
// - Exact DLL hash + all 5 V6 limits verified before resume() (GAP-18)
// - Duplicate matching exit rejected fail-closed (GAP-19)
// - Strict 3-valued broker liveness; kill request != confirmed exit (GAP-20, GAP-21)
// - Non-empty string session token validated & captured once upfront (GAP-22)
// - Upfront & latched monotonic finite clock + immutable slotEnd (GAP-23)
// - Non-deadlocking FINAL_VERIFY wrapped in outer try/catch (GAP-24)
// - Best-effort terminateTree() before killBroker() on startup/S5 rejection (GAP-25)
// - Full enterCleanup() wrapped in try/catch + immediate cancel-handle validation (GAP-26)
// - Protected single lookup & call for isBrokerAlive/killBroker/terminateTree/clock (GAP-27)
// - Guarded err.message lookup/stringify with fixed fallback before inspection (GAP-28)
// - Skip killBroker() on confirmed EXITED; request at most once for ALIVE/UNKNOWN (GAP-29)
// ---------------------------------------------------------------------------
export function runUnifiedWatchdogLifecycle({
  armBeforeBlocking = true,
  clock,
  scheduler,
  port,
  request,
}) {
  // S1 (GAP-22): Protect lookup, validate & capture non-empty string session token BEFORE any port call.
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

  const workEnd = Math.min(slotEnd, start + ENGINE_WALL_MS);
  assert.ok(slotEnd - start >= RESERVE_OFFLINE_WALL_MS, 'RESERVE_REQUIRED');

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
  let brokerKillAttempted = false;
  let brokerKillRequested = false;
  let brokerKillFailed = false;
  let studyLockRetained = true;
  let nativeHandlesClosed = false;
  let tempRemoved = false;
  let sessionReleased = false;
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
      const stop = cancel;
      cancel = null;
      if (typeof stop === 'function') stop();
    }

    // Strict 3-valued broker liveness observation with protected single lookup (GAP-21, GAP-27):
    // 'EXITED' ONLY on explicit === false; 'ALIVE' on === true; 'UNKNOWN' otherwise.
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

    // Separate kill request / failure from confirmed termination, with protected single lookup (GAP-21, GAP-27, GAP-29).
    // Skip kill request on confirmed 'EXITED'; request at most once for 'ALIVE' or 'UNKNOWN'.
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

    // Best-effort tree termination with protected single lookup (GAP-25, GAP-27).
    function requestTerminateTree() {
      if (terminationAttempted || !job) return;
      terminationAttempted = true;
      try {
        const fn = job.terminateTree;
        if (typeof fn !== 'function') return;
        terminationRequested = true;
        if (fn.call(job) !== true) {
          reason ??= 'TREE_TERMINATION_FAILED';
        }
      } catch {
        reason ??= 'TREE_TERMINATION_FAILED';
      }
    }

    function settle(clean, finalReason = null) {
      if (done) return;
      done = true;
      state = 'DONE';
      if (finalReason != null) reason ??= finalReason;
      try { disarm(); } catch { clean = false; }

      // Defense-in-depth: latched invalid/backward/throwing clock always fails closed (GAP-23).
      if (clockFault) {
        clean = false;
        reason = 'OBSERVER_CLOCK_INVALID';
        result = null;
      }

      // Defense-in-depth: reject duplicate matching exit (GAP-19).
      if (duplicateExitDetected || exitCount > 1) {
        clean = false;
        reason = 'DUPLICATE_WORKER_EXIT';
        result = null;
      }

      // Defense-in-depth: clean success requires confirmed resume ack AND exactly one valid exit.
      if (clean === true && (resumeStatus !== 'CONFIRMED' || validExitReceived !== true || exitCount !== 1)) {
        clean = false;
        reason ??= 'RESUME_OR_EXIT_UNCONFIRMED';
      }

      // Strict 3-valued broker liveness check on every settlement path (GAP-20, GAP-21).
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

    // F1: Mandatory post-cleanup port.verify() covered by an independent active deadline.
    // Wrapped in outer try/catch so no exception inside FINAL_VERIFY can deadlock (GAP-24).
    async function runFinalVerify(cleanBeforeF1, entryReason = null) {
      if (done || state === 'FINAL_VERIFY') return;
      state = 'FINAL_VERIFY';
      try {
        if (entryReason != null) reason ??= entryReason;

        finalVerifyEnd = Math.min(slotEnd, cleanupEnd ?? (workEnd + CLEANUP_MAX_MS));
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
          finalVerifyOk = (await port.verify()) === true;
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
            trace.push('F1_FINAL_VERIFY_DEADLINE_EXPIRED');
            reason ??= 'FINAL_BINDING_DEADLINE_EXCEEDED';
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

    async function enterCleanup(entryReason) {
      if (done || state === 'CLEANUP' || state === 'FINAL_VERIFY') return;
      state = 'CLEANUP';
      reason = entryReason;
      try {
        const now = readClock();
        if (now === null) {
          cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + CLEANUP_MAX_MS);
          reason ??= 'OBSERVER_CLOCK_INVALID';
          requestTerminateTree();
          killBrokerOnce();
          await runFinalVerify(false, reason);
          return;
        }
        cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + CLEANUP_MAX_MS);
        arm(cleanupEnd);

        if (entryReason != null) {
          requestTerminateTree();
        }
        if (!job) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'JOB_MISSING');
          return;
        }

        const proof = await job.snapshot();
        if (done) return;
        const afterSnap = readClock();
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

    function receive(event) {
      if (done) return;
      try {
        // Use captured immutable sessionToken throughout session (GAP-22).
        if (event?.token !== sessionToken) return;

        // GAP-19: Reject any second matching exit (identical or conflicting, in WORK or CLEANUP).
        if (event.kind === 'exit') {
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
        if (event.kind === 'progress') return;
        if (
          event.kind !== 'exit' ||
          event.exitCode !== 0 ||
          event.signal !== null ||
          event.timedOut !== false ||
          event.terminationError !== 0
        ) {
          void enterCleanup('WORKER_EXIT_UNVERIFIED');
          return;
        }
        if (typeof event.frame !== 'string' || Buffer.byteLength(event.frame, 'utf8') > MAX_RESULT_BYTES) {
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
        if (armBeforeBlocking) {
          arm(workEnd);
          trace.push('S2_TIMER_ARMED');
        }

        trace.push('S3_VERIFY_START');
        const verified = await port.verify();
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
        job = await port.openSuspended({ token: sessionToken, workEnd });
        if (done) return;

        // S5: Validate identity against captured sessionToken, pinned DLL hash, and all 5 V6 limits (GAP-18, GAP-22).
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
          lim.flags !== EXPECTED_V6_LIMITS.flags ||
          lim.killOnJobClose !== EXPECTED_V6_LIMITS.killOnJobClose ||
          lim.jobCommitBytes !== EXPECTED_V6_LIMITS.jobCommitBytes ||
          lim.processCommitBytes !== EXPECTED_V6_LIMITS.processCommitBytes ||
          lim.activeProcessLimit !== EXPECTED_V6_LIMITS.activeProcessLimit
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
        if (!armBeforeBlocking) {
          arm(workEnd);
          trace.push('S2_LATE_TIMER_ARMED');
        }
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

// ---------------------------------------------------------------------------
// Contract 2: Parent-owned DuplicateHandle survival & observable-only outcome
// ---------------------------------------------------------------------------
export function createSyntheticKernelLockTable() {
  const handles = new Map();
  let nextId = 1;
  return {
    openShareReadOnly(owner) {
      const id = nextId++;
      handles.set(id, { id, owner, shareReadOnly: true });
      return id;
    },
    duplicateToParent(sourceHandleId) {
      const src = handles.get(sourceHandleId);
      if (!src) throw new Error('SOURCE_HANDLE_INVALID');
      const id = nextId++;
      handles.set(id, { id, owner: 'PARENT', shareReadOnly: src.shareReadOnly });
      return id;
    },
    closeOwner(owner) {
      for (const [id, h] of handles.entries()) {
        if (h.owner === owner) handles.delete(id);
      }
    },
    closeHandle(id) {
      handles.delete(id);
    },
    countShareReadOnlyLocks() {
      let count = 0;
      for (const h of handles.values()) {
        if (h.shareReadOnly) count += 1;
      }
      return count;
    },
    attemptConcurrentTamper(op) {
      if (this.countShareReadOnlyLocks() > 0) {
        return { allowed: false, code: 'EBUSY', op };
      }
      return { allowed: true, code: null, op };
    },
  };
}

export function runPinSurvivalModel({
  faultPhase = null,
  releaseMode = 'OK',
  duplicateHandleToParent = true,
  rehashBeforeFinalCheck = true,
  tamperOpsDuringUnlink = [],
  failDuplicateHandle = false,
} = {}) {
  const kernel = createSyntheticKernelLockTable();
  const hPin = kernel.openShareReadOnly('HELPER');
  let hParentPin = null;
  let helperAlive = true;
  let rawExists = true;
  let rawDeleted = false;
  let reservationRetained = true;
  let studyLockRetained = true;
  let disposed = false;
  let pinHelperKilled = false;
  let pinReleaseFailed = false;
  let cleanupOutcome = null;
  let batchOutcome = 'FAILED';
  let eligibleForContinuation = false;
  let continuationGrantIssued = false;
  let manualAuditRequired = false;
  let failureThrown = null;
  let collectionProtectedAcrossUnlink = true;
  const tamperResults = [];
  const steps = [];

  function killHelper() {
    helperAlive = false;
    pinHelperKilled = true;
    kernel.closeOwner('HELPER');
  }

  function checkHelper(stage) {
    steps.push(`CHECK_${stage}`);
    if (!helperAlive) {
      throw new Error(`HELPER_DEAD_AT_${stage}`);
    }
  }

  try {
    if (duplicateHandleToParent) {
      if (failDuplicateHandle) {
        throw new Error('DUPLICATE_HANDLE_FAILED');
      }
      hParentPin = kernel.duplicateToParent(hPin);
      steps.push('DUPLICATE_HANDLE_OK');
    }

    if (faultPhase === 'PHASE1A_AFTER_OPEN_CRASH') killHelper();
    checkHelper('AFTER_OPEN');

    if (rehashBeforeFinalCheck) {
      steps.push('REHASH_COLLECTION');
      if (faultPhase === 'PHASE1A_DURING_REHASH_CRASH') killHelper();
      checkHelper('IMMEDIATELY_BEFORE_UNLINK');
    } else {
      checkHelper('BEFORE_UNLINK_EARLY');
      steps.push('REHASH_COLLECTION');
      if (faultPhase === 'PHASE1A_DURING_REHASH_CRASH') killHelper();
    }

    if (faultPhase === 'PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH') {
      killHelper();
      steps.push('HELPER_DIED_AFTER_FINAL_CHECK');
    }

    for (const op of tamperOpsDuringUnlink) {
      const tr = kernel.attemptConcurrentTamper(op);
      tamperResults.push(tr);
      if (tr.allowed) collectionProtectedAcrossUnlink = false;
    }

    rawExists = false;
    steps.push('UNLINK_RAW_STDOUT');

    if (faultPhase === 'PHASE2_AFTER_UNLINK_CRASH') {
      killHelper();
    }
    if (faultPhase === 'PHASE2_UNCERTAIN_UNLINK_TIMEOUT') {
      killHelper();
      rawDeleted = null;
      cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED';
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = true;
      throw new Error(faultPhase);
    }

    try {
      checkHelper('AFTER_UNLINK');
    } catch {
      rawDeleted = true; // NEVER claim raw stdout is preserved after unlinkSync!
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = true;
      cleanupOutcome = 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED';
      throw new Error(cleanupOutcome);
    }

    rawDeleted = true;
    reservationRetained = false;
    disposed = true;
    cleanupOutcome = 'DISPOSED_VERIFIED_CLEAN';
    studyLockRetained = false;
    batchOutcome = 'OK';
    eligibleForContinuation = true;
  } catch (err) {
    failureThrown = String(err.message);
    if (rawExists === true) {
      rawDeleted = false;
      cleanupOutcome = 'RAW_STILL_PRESENT';
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = false;
    }
  } finally {
    if (releaseMode === 'THROW' || releaseMode === 'TIMEOUT') {
      pinReleaseFailed = true;
      killHelper();
      studyLockRetained = true;
      batchOutcome = 'FAILED';
      eligibleForContinuation = false;
      continuationGrantIssued = false;
      manualAuditRequired = true;
      if (cleanupOutcome === 'DISPOSED_VERIFIED_CLEAN') {
        cleanupOutcome = 'PIN_RELEASE_FAILED';
      }
      failureThrown = failureThrown ?? `PIN_RELEASE_${releaseMode}`;
    } else if (batchOutcome === 'OK') {
      kernel.closeHandle(hPin);
      if (hParentPin != null) {
        kernel.closeHandle(hParentPin);
        hParentPin = null;
      }
    }
  }

  return Object.freeze({
    rawExists,
    rawDeleted,
    reservationRetained,
    studyLockRetained,
    disposed,
    pinHelperKilled,
    pinReleaseFailed,
    cleanupOutcome,
    batchOutcome,
    eligibleForContinuation,
    continuationGrantIssued,
    manualAuditRequired,
    failureThrown,
    collectionProtectedAcrossUnlink,
    parentHandleHeld: hParentPin != null,
    remainingLocks: kernel.countShareReadOnlyLocks(),
    tamperResults: Object.freeze(tamperResults),
    steps: Object.freeze(steps),
  });
}
