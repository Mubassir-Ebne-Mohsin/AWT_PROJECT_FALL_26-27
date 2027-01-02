// Pure in-memory synthetic reference models for Windows Integration Design R4.
// Zero real OS calls, processes, Job Objects, Win32 APIs, or filesystem writes.
import assert from 'node:assert/strict';

const MAX_RESULT_BYTES = 2097152;
const ENGINE_WALL_MS = 45000;
const CLEANUP_MAX_MS = 30000;
const RESERVE_OFFLINE_WALL_MS = 75000;

// ---------------------------------------------------------------------------
// Contract 1: Continuous unified lifecycle (S1..S6 -> W1..W4 -> C1..C6 -> F1)
// - Bounded independent deadline stays armed through FINAL_VERIFY (GAP-15)
// - Explicit resumeStatus gate requires true ack + valid exit (GAP-16)
// ---------------------------------------------------------------------------
export function runUnifiedWatchdogLifecycle({
  armBeforeBlocking = true,
  clock,
  scheduler,
  port,
  request,
}) {
  const start = clock.nowMs();
  const workEnd = Math.min(clock.end, start + ENGINE_WALL_MS);
  assert.ok(clock.end - start >= RESERVE_OFFLINE_WALL_MS, 'RESERVE_REQUIRED');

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
  let bufferedEarlyExit = null;
  let terminationRequested = false;
  let brokerKilled = false;
  let studyLockRetained = true;
  let nativeHandlesClosed = false;
  let tempRemoved = false;
  let sessionReleased = false;
  let generation = 0;

  return new Promise(resolve => {
    function disarm() {
      generation += 1;
      const stop = cancel;
      cancel = null;
      if (stop) stop();
    }

    function killBrokerOnce() {
      if (brokerKilled) return;
      brokerKilled = true;
      if (typeof port.killBroker === 'function') port.killBroker();
    }

    function requestTerminateTree() {
      if (terminationRequested || !job || typeof job.terminateTree !== 'function') return;
      terminationRequested = true;
      if (job.terminateTree() !== true) {
        reason ??= 'TREE_TERMINATION_FAILED';
      }
    }

    function settle(clean, finalReason = null) {
      if (done) return;
      done = true;
      state = 'DONE';
      if (finalReason != null) reason ??= finalReason;
      try { disarm(); } catch { clean = false; }

      // Defense-in-depth invariant: clean success requires BOTH confirmed resume ack AND valid exit.
      if (clean === true && (resumeStatus !== 'CONFIRMED' || validExitReceived !== true)) {
        clean = false;
        reason ??= 'RESUME_OR_EXIT_UNCONFIRMED';
      }

      if (!clean) {
        reason ??= 'CLEANUP_UNCERTAIN';
        studyLockRetained = true;
        result = null;
      }
      const ok = reason === null && clean === true;
      if (ok) studyLockRetained = false;

      resolve(Object.freeze({
        ok,
        clean,
        reason,
        result: ok ? result : null,
        resumeStatus,
        validExitReceived,
        workEnd,
        cleanupEnd,
        finalVerifyEnd,
        trace: Object.freeze([...trace]),
        brokerKilled,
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
    async function runFinalVerify(cleanBeforeF1, entryReason = null) {
      if (done || state === 'FINAL_VERIFY') return;
      state = 'FINAL_VERIFY';
      if (entryReason != null) reason ??= entryReason;

      finalVerifyEnd = Math.min(clock.end, cleanupEnd ?? (workEnd + CLEANUP_MAX_MS));
      const nowStart = clock.nowMs();
      if (nowStart > finalVerifyEnd || nowStart > clock.end) {
        killBrokerOnce();
        settle(false, 'FINAL_BINDING_DEADLINE_EXCEEDED');
        return;
      }

      // Keep an independent deadline timer active throughout await port.verify().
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

      const nowEnd = clock.nowMs();
      if (nowEnd > finalVerifyEnd || nowEnd > clock.end) {
        killBrokerOnce();
        settle(false, 'FINAL_BINDING_DEADLINE_EXCEEDED');
        return;
      }
      if (!finalVerifyOk) {
        settle(false, 'FINAL_BINDING_FAILED');
        return;
      }
      settle(cleanBeforeF1, reason);
    }

    function arm(deadline) {
      disarm();
      const epoch = generation;
      cancel = scheduler.at(deadline, () => {
        if (done || epoch !== generation) return;
        try {
          const now = clock.nowMs();
          if (now < deadline) {
            arm(deadline);
            return;
          }
          if (state === 'LAUNCHING') {
            trace.push('STARTUP_DEADLINE_EXPIRED');
            killBrokerOnce();
            void runFinalVerify(false, 'STARTUP_DEADLINE_EXCEEDED');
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
            killBrokerOnce();
            void runFinalVerify(false, reason ?? 'CLEANUP_DEADLINE_EXCEEDED');
            return;
          }
          if (state === 'FINAL_VERIFY') {
            trace.push('F1_FINAL_VERIFY_DEADLINE_EXPIRED');
            killBrokerOnce();
            settle(false, 'FINAL_BINDING_DEADLINE_EXCEEDED');
          }
        } catch {
          killBrokerOnce();
          settle(false, 'OBSERVER_FAILURE');
        }
      });
    }

    async function enterCleanup(entryReason) {
      if (done || state === 'CLEANUP' || state === 'FINAL_VERIFY') return;
      state = 'CLEANUP';
      reason = entryReason;
      const now = clock.nowMs();
      cleanupEnd = Math.min(clock.end, Math.min(now, workEnd) + CLEANUP_MAX_MS);
      arm(cleanupEnd);

      try {
        if (entryReason != null) {
          requestTerminateTree();
        }
        if (!job) {
          killBrokerOnce();
          await runFinalVerify(false, reason ?? 'JOB_MISSING');
          return;
        }

        // C1..C4: Inspect snapshot proving ordered cleanup.
        const proof = await job.snapshot();
        if (done) return;
        if (clock.nowMs() > cleanupEnd) {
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

        // Reject out-of-order C4 (tempRemoved) before C3 (CloseVerified / nativeHandlesClosed).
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

        // C5: Parent await job.release() finalizes broker session correlation ONLY.
        const rel = await job.release();
        if (done) return;
        if (clock.nowMs() > cleanupEnd) {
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
          reason === null && resumeStatus === 'CONFIRMED' && validExitReceived === true,
          reason
        );
      } catch (err) {
        killBrokerOnce();
        await runFinalVerify(false, reason ?? String(err?.message ?? 'CLEANUP_ERROR'));
      }
    }

    function receive(event) {
      if (done || state !== 'WORK') return;
      try {
        const now = clock.nowMs();
        if (event?.token !== request.token) return;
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

        // W3: Never bypass resume() confirmation on a valid exit.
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
        // S2: Arm independent workEnd deadline BEFORE first blocking call.
        trace.push('S1_BUDGET_OK');
        if (armBeforeBlocking) {
          arm(workEnd);
          trace.push('S2_TIMER_ARMED');
        }

        // S3: Support sync or async port.verify(); recheck deadline BEFORE openSuspended().
        trace.push('S3_VERIFY_START');
        const verified = await port.verify();
        if (done) return;
        if (verified !== true) throw new Error('BINDING_UNVERIFIED');
        if (clock.nowMs() >= workEnd) {
          killBrokerOnce();
          await runFinalVerify(false, 'STARTUP_DEADLINE_EXCEEDED');
          return;
        }
        trace.push('S3_VERIFY_OK');

        // S4: Open suspended job covered by pre-armed workEnd timer.
        trace.push('S4_OPEN_SUSPENDED_START');
        job = await port.openSuspended({ token: request.token, workEnd });
        if (done) return;

        // S5: Validate identity and recheck deadline BEFORE resume().
        if (
          job?.assignedBeforeResume !== true ||
          job?.killOnClose !== true ||
          job?.token !== request.token
        ) {
          throw new Error('JOB_IDENTITY_INVALID');
        }
        if (clock.nowMs() >= workEnd) {
          killBrokerOnce();
          await runFinalVerify(false, 'STARTUP_DEADLINE_EXCEEDED');
          return;
        }
        trace.push('S5_JOB_VERIFIED');

        // S6: Transition LAUNCHING -> WORK with resumeStatus = 'PENDING' and original workEnd timer armed.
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

        // W4: Require timely true acknowledgment before confirming resume or releasing buffered early exit.
        if (resumed !== true) {
          resumeStatus = 'FAILED';
          await enterCleanup('RESUME_FAILED');
          return;
        }
        if (clock.nowMs() > workEnd) {
          resumeStatus = 'FAILED';
          await enterCleanup('RESUME_ACK_DEADLINE_EXCEEDED');
          return;
        }
        resumeStatus = 'CONFIRMED';
        trace.push('S6_RESUME_CONFIRMED');

        if (bufferedEarlyExit !== null) {
          await enterCleanup(null);
        }
        // W1: Otherwise remain in WORK waiting for exit event or workEnd expiry.
      } catch (err) {
        if (done) return;
        killBrokerOnce();
        await runFinalVerify(false, String(err?.message ?? 'STARTUP_ERROR'));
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
    kernel.closeOwner('HELPER'); // Helper death closes ONLY helper-owned hPin!
  }

  function checkHelper(stage) {
    steps.push(`CHECK_${stage}`);
    if (!helperAlive) {
      throw new Error(`HELPER_DEAD_AT_${stage}`);
    }
  }

  try {
    // acquireReadPin: DuplicateHandle into parent Node process
    if (duplicateHandleToParent) {
      if (failDuplicateHandle) {
        throw new Error('DUPLICATE_HANDLE_FAILED');
      }
      hParentPin = kernel.duplicateToParent(hPin);
      steps.push('DUPLICATE_HANDLE_OK');
    }

    // Phase 1A: AFTER_OPEN check
    if (faultPhase === 'PHASE1A_AFTER_OPEN_CRASH') killHelper();
    checkHelper('AFTER_OPEN');

    // Re-ordered re-hash (lstatSync + openSync + readAllFromFd + SHA-256)
    if (rehashBeforeFinalCheck) {
      steps.push('REHASH_COLLECTION');
      if (faultPhase === 'PHASE1A_DURING_REHASH_CRASH') killHelper();
      checkHelper('IMMEDIATELY_BEFORE_UNLINK');
    } else {
      checkHelper('BEFORE_UNLINK_EARLY');
      steps.push('REHASH_COLLECTION');
      if (faultPhase === 'PHASE1A_DURING_REHASH_CRASH') killHelper();
    }

    // Fault injection: helper dies immediately after final check succeeds, before/during unlinkSync
    if (faultPhase === 'PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH') {
      killHelper();
      steps.push('HELPER_DIED_AFTER_FINAL_CHECK');
    }

    // Concurrent tamper attempts right around unlinkSync(absPath)
    for (const op of tamperOpsDuringUnlink) {
      const tr = kernel.attemptConcurrentTamper(op);
      tamperResults.push(tr);
      if (tr.allowed) collectionProtectedAcrossUnlink = false;
    }

    // unlinkSync(absPath)
    rawExists = false;
    steps.push('UNLINK_RAW_STDOUT');

    // Fault injection: post-deletion crash / uncertain unlink error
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

    // Observable-only parent classification (GAP-17):
    // Does NOT branch on injected faultPhase or harness tamper telemetry.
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
      // Phase 1A: caught before unlinkSync -> raw stdout preserved!
      rawDeleted = false;
      cleanupOutcome = 'RAW_STILL_PRESENT';
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = false;
    }
  } finally {
    // Phase 3: pin.release() MUST NOT swallow exceptions or timeouts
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
