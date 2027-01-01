// Parent-side protocol. Only deterministic doubles are admitted in this revision.
// The port represents a separately scheduled, job-owned child. No process APIs here.
import { CONFIRMATORY_LIMITS as L, RULES, check } from './contract.mjs';
import { validateV6LimitReadback, QUALIFIED_V6_DLL_SHA256 } from './v6-host-adapter.mjs';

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

// All port operations except event delivery must be bounded and nonblocking.
// The port owns the job handle before resume. Its callbacks carry no trusted time.
// Only parent receipt time counts. Result at exactly the limit is timely if
// received before expiration wins. No progress event can extend the deadline.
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
      // Delayed wakeups do not buy a new full cleanup interval.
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
        // The transport delivers a single bounded result frame on exit, no paths or commands.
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
    // Verify protected sources even if the child never returned a result.
    try { check(port.verify() === true, 'BINDING_UNVERIFIED'); } catch {
      return Object.freeze({ ok: false, reason: 'FINAL_BINDING_FAILED', clean: evidence.clean, result: null });
    }
    return evidence;
  });
}
