// Synthetic protocol regression tests for Windows Integration Design R3.
// Imports pure in-memory models only: zero real OS calls, processes, Job Objects, or disk writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runUnifiedWatchdogLifecycle, runPinSurvivalModel } from './design-r3-protocol-model.mjs';

function makeFakeClock(initial = 1000) {
  let now = initial;
  return {
    nowMs: () => now,
    set: v => { now = v; },
    end: initial + 300000,
  };
}

function makeFakeScheduler() {
  const entries = [];
  return {
    entries,
    at(deadline, cb) {
      const entry = { deadline, cb, cancelled: false };
      entries.push(entry);
      return () => { entry.cancelled = true; };
    },
    active() {
      return entries.filter(e => !e.cancelled);
    },
  };
}

function makeCleanJob(token, overrides = {}) {
  const state = {
    receive: null,
    snapshotCalls: 0,
    releaseCalls: 0,
    terminateCalls: 0,
  };
  const job = {
    assignedBeforeResume: true,
    killOnClose: true,
    token,
    state,
    async resume(receive) {
      state.receive = receive;
      if (overrides.onResume) await overrides.onResume(receive);
      return true;
    },
    terminateTree() {
      state.terminateCalls += 1;
      return true;
    },
    async snapshot() {
      state.snapshotCalls += 1;
      return {
        hasExited: true,
        stdioClosed: true,
        nativeHandlesClosed: true,
        active: 0,
        pids: [],
        jobEmptyVerified: true,
        tempRemoved: true,
        ...overrides.snapshot,
      };
    },
    async release() {
      state.releaseCalls += 1;
      if (overrides.onRelease) return overrides.onRelease();
      return {
        released: true,
        closedNativeHandles: false,
        deletedTempDir: false,
      };
    },
  };
  return job;
}

const flush = () => new Promise(r => setImmediate(r));

// ===========================================================================
// Test 1 — W-Q9 (GAP-10): Pre-armed startup deadline kills stalled broker
// ===========================================================================
test('W-Q9: pre-armed workEnd timer kills broker that never sends suspended_ready', async () => {
  const clock = makeFakeClock(1000);
  const scheduler = makeFakeScheduler();
  let killed = 0;

  const stalledPort = {
    verify: async () => true,
    openSuspended: () => new Promise(() => { /* stalls forever */ }),
    killBroker: () => { killed += 1; },
  };

  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock,
    scheduler,
    port: stalledPort,
    request: { token: 'tok-wq9' },
  });
  await flush();
  assert.equal(scheduler.active().length, 1);
  assert.equal(scheduler.active()[0].deadline, 1000 + 45000);

  clock.set(1000 + 45000);
  scheduler.active()[0].cb();
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.clean, false);
  assert.equal(res.reason, 'STARTUP_DEADLINE_EXCEEDED');
  assert.equal(res.brokerKilled, true);
  assert.equal(killed, 1);
  assert.equal(res.studyLockRetained, true);
  assert.equal(res.eligibleForContinuation, false);

  // Contrast: late-arm leaves no timer covering stalled openSuspended
  const lateSched = makeFakeScheduler();
  void runUnifiedWatchdogLifecycle({
    armBeforeBlocking: false,
    clock: makeFakeClock(1000),
    scheduler: lateSched,
    port: stalledPort,
    request: { token: 'tok-wq9-late' },
  });
  await flush();
  assert.equal(lateSched.active().length, 0);
});

// ===========================================================================
// Test 2 — W-Q11a (GAP-13): Resumed job that never exits must NOT succeed
// ===========================================================================
test('W-Q11a: resumed job that never exits stays pending until workEnd and fails', async () => {
  const clock = makeFakeClock(1000);
  const scheduler = makeFakeScheduler();
  const token = 'tok-wq11a';
  const job = makeCleanJob(token);
  let settled = false;

  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock,
    scheduler,
    port: {
      verify: async () => true,
      openSuspended: async () => {
        clock.set(3500);
        return job;
      },
      killBroker: () => {},
    },
    request: { token },
  }).then(r => { settled = true; return r; });

  await flush();
  assert.equal(settled, false, 'MUST NOT return ok: true immediately after resume()');
  assert.equal(scheduler.active().length, 1, 'original workEnd timer MUST stay armed');
  assert.equal(scheduler.active()[0].deadline, 1000 + 45000, 'workEnd MUST remain anchored to S1');

  // Progress events and stale tokens must not extend or complete the job.
  clock.set(40000);
  job.state.receive({ token, kind: 'progress' });
  job.state.receive({ token: 'wrong-token', kind: 'exit', exitCode: 0, signal: null, timedOut: false, terminationError: 0, frame: '{"status":"SUCCESS"}' });
  await flush();
  assert.equal(settled, false);
  assert.equal(scheduler.active()[0].deadline, 1000 + 45000);

  // Fire workEnd expiry -> ENGINE_WALL_EXCEEDED + terminateTree() + cleanup
  clock.set(1000 + 45000);
  scheduler.active()[0].cb();
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'ENGINE_WALL_EXCEEDED');
  assert.equal(res.terminationRequested, true);
  assert.equal(job.state.terminateCalls, 1);
  assert.equal(res.eligibleForContinuation, false);
  assert.equal(res.studyLockRetained, true);
});

// ===========================================================================
// Test 3 — W-Q11b (GAP-13): Async verify(), deadline re-checks, and F1 gate
// ===========================================================================
test('W-Q11b: async verify() timely passes full lifecycle; late verify/open skip next step; F1 fails closed', async () => {
  // 3a: Timely async port.verify() -> full continuous S1..S6 -> W1..W3 -> C1..C5 -> F1
  const clockA = makeFakeClock(1000);
  const schedA = makeFakeScheduler();
  const tokenA = 'tok-wq11b-ok';
  const jobA = makeCleanJob(tokenA);
  let verifyCallsA = 0;

  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: clockA,
    scheduler: schedA,
    port: {
      verify: async () => {
        verifyCallsA += 1;
        clockA.set(verifyCallsA === 1 ? 2000 : 12000);
        return true;
      },
      openSuspended: async () => {
        clockA.set(3000);
        return jobA;
      },
      killBroker: () => {},
    },
    request: { token: tokenA },
  });
  await flush();
  clockA.set(10000);
  jobA.state.receive({
    token: tokenA,
    kind: 'exit',
    exitCode: 0,
    signal: null,
    timedOut: false,
    terminationError: 0,
    frame: '{"status":"SUCCESS"}',
  });
  const resA = await pA;
  assert.equal(resA.ok, true);
  assert.equal(resA.clean, true);
  assert.equal(resA.eligibleForContinuation, true);
  assert.equal(resA.studyLockRetained, false);
  assert.equal(verifyCallsA, 2);
  assert.deepEqual(resA.result, { status: 'SUCCESS' });
  assert.deepEqual(resA.trace, [
    'S1_BUDGET_OK',
    'S2_TIMER_ARMED',
    'S3_VERIFY_START',
    'S3_VERIFY_OK',
    'S4_OPEN_SUSPENDED_START',
    'S5_JOB_VERIFIED',
    'S6_WORK_RESUMED',
    'W3_VALID_EXIT',
    'C1_EXITED',
    'C2_STDIO_CLOSED',
    'C3_CLOSE_VERIFIED',
    'C4_TEMP_REMOVED',
    'C5_SESSION_RELEASED',
    'F1_FINAL_VERIFY',
  ]);

  // 3b: Async port.verify() finishing AFTER workEnd MUST NOT call openSuspended()
  const clockB = makeFakeClock(1000);
  const schedB = makeFakeScheduler();
  let openCallsB = 0;
  const resB = await runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: clockB,
    scheduler: schedB,
    port: {
      verify: async () => {
        clockB.set(1000 + 45000);
        return true;
      },
      openSuspended: async () => {
        openCallsB += 1;
        return makeCleanJob('tok-wq11b-late-verify');
      },
      killBroker: () => {},
    },
    request: { token: 'tok-wq11b-late-verify' },
  });
  assert.equal(openCallsB, 0, 'openSuspended MUST NOT be called when verify() finishes at/after workEnd');
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, 'STARTUP_DEADLINE_EXCEEDED');
  assert.equal(resB.studyLockRetained, true);

  // 3c: openSuspended() finishing AFTER workEnd MUST NOT call resume()
  const clockC = makeFakeClock(1000);
  const schedC = makeFakeScheduler();
  let resumeCallsC = 0;
  const jobC = makeCleanJob('tok-wq11b-late-open', { onResume: () => { resumeCallsC += 1; } });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: clockC,
    scheduler: schedC,
    port: {
      verify: async () => true,
      openSuspended: async () => {
        clockC.set(1000 + 45000);
        return jobC;
      },
      killBroker: () => {},
    },
    request: { token: 'tok-wq11b-late-open' },
  });
  await flush();
  if (schedC.active().length > 0) schedC.active()[0].cb();
  const resC = await pC;
  assert.equal(resumeCallsC, 0, 'resume() MUST NOT be called when openSuspended() finishes at/after workEnd');
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'STARTUP_DEADLINE_EXCEEDED');
  assert.equal(resC.studyLockRetained, true);

  // 3d: Failing final F1 port.verify() overrides clean exit to FINAL_BINDING_FAILED
  const clockD = makeFakeClock(1000);
  const schedD = makeFakeScheduler();
  const tokenD = 'tok-wq11b-f1';
  const jobD = makeCleanJob(tokenD);
  let verifyCallsD = 0;
  const pD = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: clockD,
    scheduler: schedD,
    port: {
      verify: async () => {
        verifyCallsD += 1;
        return verifyCallsD === 1;
      },
      openSuspended: async () => jobD,
      killBroker: () => {},
    },
    request: { token: tokenD },
  });
  await flush();
  jobD.state.receive({
    token: tokenD,
    kind: 'exit',
    exitCode: 0,
    signal: null,
    timedOut: false,
    terminationError: 0,
    frame: '{"status":"SUCCESS"}',
  });
  const resD = await pD;
  assert.equal(resD.ok, false);
  assert.equal(resD.reason, 'FINAL_BINDING_FAILED');
  assert.equal(resD.result, null);
  assert.equal(resD.studyLockRetained, true);
  assert.equal(resD.eligibleForContinuation, false);
});

// ===========================================================================
// Test 4 — W-Q10 (GAP-11): Out-of-order C4-before-C3, release contract, disconnects
// ===========================================================================
test('W-Q10: unified cleanup rejects C4-before-C3, bad release contract, and all disconnects', async () => {
  async function runWithOverrides(overrides) {
    const clock = makeFakeClock(1000);
    const sched = makeFakeScheduler();
    const token = 'tok-wq10';
    const job = makeCleanJob(token, overrides);
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock,
      scheduler: sched,
      port: { verify: async () => true, openSuspended: async () => job, killBroker: () => {} },
      request: { token },
    });
    await flush();
    job.state.receive({
      token,
      kind: 'exit',
      exitCode: 0,
      signal: null,
      timedOut: false,
      terminationError: 0,
      frame: '{"status":"SUCCESS"}',
    });
    return p;
  }

  const ooo = await runWithOverrides({ snapshot: { nativeHandlesClosed: false, tempRemoved: true } });
  assert.equal(ooo.ok, false);
  assert.equal(ooo.reason, 'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3');
  assert.equal(ooo.studyLockRetained, true);
  assert.equal(ooo.eligibleForContinuation, false);

  const badRel = await runWithOverrides({ onRelease: () => ({ released: true, closedNativeHandles: true, deletedTempDir: false }) });
  assert.equal(badRel.ok, false);
  assert.equal(badRel.reason, 'JOB_RELEASE_CONTRACT_INVALID');
  assert.equal(badRel.studyLockRetained, true);
  assert.equal(badRel.eligibleForContinuation, false);

  for (const stage of ['BEFORE_C3', 'BETWEEN_C3_AND_C4', 'BETWEEN_C4_AND_C5']) {
    const res = await runWithOverrides({ snapshot: { disconnectAt: stage } });
    assert.equal(res.ok, false, stage);
    assert.equal(res.clean, false, stage);
    assert.equal(res.reason, `CLEANUP_DISCONNECT_${stage}`, stage);
    assert.equal(res.studyLockRetained, true, stage);
    assert.equal(res.eligibleForContinuation, false, stage);
    assert.equal(res.retryAllowed, false, stage);
  }
});

// ===========================================================================
// Test 5 — P-Q7 (GAP-12 / GAP-14): Phase 1A pre-final-check & re-hash crashes
// ===========================================================================
test('P-Q7: Phase 1A crash (incl. during re-hash) and DuplicateHandle failure preserve raw stdout', () => {
  for (const faultPhase of ['PHASE1A_AFTER_OPEN_CRASH', 'PHASE1A_DURING_REHASH_CRASH']) {
    const r = runPinSurvivalModel({ faultPhase, rehashBeforeFinalCheck: true });
    assert.equal(r.rawExists, true, faultPhase);
    assert.equal(r.rawDeleted, false, faultPhase);
    assert.equal(r.cleanupOutcome, 'RAW_STILL_PRESENT', faultPhase);
    assert.equal(r.reservationRetained, true, faultPhase);
    assert.equal(r.disposed, false, faultPhase);
    assert.equal(r.studyLockRetained, true, faultPhase);
    assert.equal(r.batchOutcome, 'FAILED', faultPhase);
    assert.equal(r.continuationGrantIssued, false, faultPhase);
    assert.equal(r.manualAuditRequired, false, faultPhase);
  }

  const dupFail = runPinSurvivalModel({ failDuplicateHandle: true });
  assert.equal(dupFail.rawExists, true);
  assert.equal(dupFail.rawDeleted, false);
  assert.equal(dupFail.cleanupOutcome, 'RAW_STILL_PRESENT');
  assert.equal(dupFail.batchOutcome, 'FAILED');
  assert.equal(dupFail.studyLockRetained, true);
});

// ===========================================================================
// Test 6 — P-Q10 (GAP-14): Helper death immediately after final check before unlink
// ===========================================================================
test('P-Q10: Phase 1B helper death after final check stays OS-locked via hParentPin without claiming raw preserved', () => {
  const r = runPinSurvivalModel({
    faultPhase: 'PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH',
    duplicateHandleToParent: true,
    rehashBeforeFinalCheck: true,
    tamperOpsDuringUnlink: ['unlink', 'rename', 'write'],
  });
  assert.equal(r.pinHelperKilled, true);
  assert.equal(r.parentHandleHeld, true);
  assert.equal(r.collectionProtectedAcrossUnlink, true);
  assert.deepEqual(r.tamperResults.map(t => t.code), ['EBUSY', 'EBUSY', 'EBUSY']);
  assert.equal(r.rawExists, false);
  assert.equal(r.rawDeleted, true, 'must NOT falsely claim raw stdout preserved');
  assert.equal(r.cleanupOutcome, 'POST_UNLINK_PIN_HELPER_DEAD_PROTECTED_BY_PARENT_HANDLE');
  assert.equal(r.reservationRetained, true);
  assert.equal(r.disposed, false);
  assert.equal(r.studyLockRetained, true);
  assert.equal(r.manualAuditRequired, true);
  assert.equal(r.batchOutcome, 'FAILED');
  assert.equal(r.continuationGrantIssued, false);

  // Verify rehash ran BEFORE final pre-unlink check
  const rehashIdx = r.steps.indexOf('REHASH_COLLECTION');
  const finalCheckIdx = r.steps.indexOf('CHECK_IMMEDIATELY_BEFORE_UNLINK');
  assert.ok(rehashIdx >= 0 && finalCheckIdx > rehashIdx, 're-hash must precede final pre-unlink check');

  // Contrast without DuplicateHandle: helper death drops OS lock and allows concurrent tamper
  const unprotected = runPinSurvivalModel({
    faultPhase: 'PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH',
    duplicateHandleToParent: false,
    rehashBeforeFinalCheck: true,
    tamperOpsDuringUnlink: ['unlink', 'rename', 'write'],
  });
  assert.equal(unprotected.parentHandleHeld, false);
  assert.equal(unprotected.collectionProtectedAcrossUnlink, false);
  assert.equal(unprotected.cleanupOutcome, 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED');
});

// ===========================================================================
// Test 7 — P-Q8 (GAP-12): Phase 2 post-deletion crash/timeout
// ===========================================================================
test('P-Q8: Phase 2 post-deletion crash/timeout never claims raw stdout preserved', () => {
  const p2Crash = runPinSurvivalModel({ faultPhase: 'PHASE2_AFTER_UNLINK_CRASH' });
  assert.equal(p2Crash.rawExists, false);
  assert.equal(p2Crash.rawDeleted, true);
  assert.equal(p2Crash.cleanupOutcome, 'POST_UNLINK_PIN_BREACHED_RAW_DELETED');
  assert.equal(p2Crash.reservationRetained, true);
  assert.equal(p2Crash.disposed, false);
  assert.equal(p2Crash.studyLockRetained, true);
  assert.equal(p2Crash.manualAuditRequired, true);
  assert.equal(p2Crash.batchOutcome, 'FAILED');
  assert.equal(p2Crash.continuationGrantIssued, false);

  const p2Uncertain = runPinSurvivalModel({ faultPhase: 'PHASE2_UNCERTAIN_UNLINK_TIMEOUT' });
  assert.equal(p2Uncertain.rawDeleted, null);
  assert.equal(p2Uncertain.cleanupOutcome, 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED');
  assert.equal(p2Uncertain.reservationRetained, true);
  assert.equal(p2Uncertain.disposed, false);
  assert.equal(p2Uncertain.studyLockRetained, true);
  assert.equal(p2Uncertain.manualAuditRequired, true);
  assert.equal(p2Uncertain.batchOutcome, 'FAILED');
});

// ===========================================================================
// Test 8 — P-Q9 (GAP-12): Phase 3 pin.release() never swallowed + clean path
// ===========================================================================
test('P-Q9: pin.release() throw/timeout force-kills helper and fails; clean release drops all locks', () => {
  for (const releaseMode of ['THROW', 'TIMEOUT']) {
    const r = runPinSurvivalModel({ faultPhase: null, releaseMode });
    assert.equal(r.pinReleaseFailed, true, releaseMode);
    assert.equal(r.pinHelperKilled, true, releaseMode);
    assert.equal(r.studyLockRetained, true, releaseMode);
    assert.equal(r.batchOutcome, 'FAILED', releaseMode);
    assert.equal(r.eligibleForContinuation, false, releaseMode);
    assert.equal(r.continuationGrantIssued, false, releaseMode);
    assert.equal(r.manualAuditRequired, true, releaseMode);
    assert.equal(r.failureThrown, `PIN_RELEASE_${releaseMode}`, releaseMode);
  }

  const ok = runPinSurvivalModel({ faultPhase: null, releaseMode: 'OK' });
  assert.equal(ok.rawDeleted, true);
  assert.equal(ok.reservationRetained, false);
  assert.equal(ok.disposed, true);
  assert.equal(ok.studyLockRetained, false);
  assert.equal(ok.batchOutcome, 'OK');
  assert.equal(ok.eligibleForContinuation, true);
  assert.equal(ok.pinReleaseFailed, false);
  assert.equal(ok.parentHandleHeld, false);
  assert.equal(ok.remainingLocks, 0);
});
