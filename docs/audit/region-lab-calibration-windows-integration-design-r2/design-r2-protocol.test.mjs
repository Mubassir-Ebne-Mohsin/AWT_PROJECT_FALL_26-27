// Synthetic protocol reference tests for Windows Integration Design R2.
// Pure in-memory state machines only: zero real OS calls, processes, Job Objects, or disk writes.
import assert from 'node:assert/strict';
import test from 'node:test';

// ---------------------------------------------------------------------------
// Reference model for Contract 1 startup ordering (S1..S6) — GAP-10 / W-Q9
// ---------------------------------------------------------------------------
function runStartupModel({ armBeforeBlocking, clock, scheduler, port, request }) {
  const start = clock.nowMs();
  const workEnd = Math.min(clock.end, start + 45000);
  assert.ok(clock.end - start >= 75000, 'RESERVE_REQUIRED');

  return new Promise(resolve => {
    let state = 'LAUNCHING';
    let done = false;
    let cancel = null;
    let studyLockRetained = true;
    let brokerKilled = false;

    function finish(outcome) {
      if (done) return;
      done = true;
      if (cancel) { cancel(); cancel = null; }
      resolve(Object.freeze({
        ...outcome,
        workEnd,
        studyLockRetained,
        brokerKilled,
        eligibleForContinuation: outcome.ok === true && outcome.clean === true,
      }));
    }

    function armDeadline(deadline) {
      if (cancel) cancel();
      cancel = scheduler.at(deadline, () => {
        if (done) return;
        brokerKilled = port.killBroker() === true;
        studyLockRetained = true;
        if (state === 'LAUNCHING') {
          finish({ ok: false, clean: false, reason: 'STARTUP_DEADLINE_EXCEEDED', stateAtExpiry: state });
        } else {
          finish({ ok: false, clean: false, reason: 'ENGINE_WALL_EXCEEDED', stateAtExpiry: state });
        }
      });
    }

    // S2: Arm independent workEnd deadline BEFORE port.verify() / port.openSuspended()
    if (armBeforeBlocking) armDeadline(workEnd);

    Promise.resolve()
      .then(() => {
        // S3
        assert.equal(port.verify(), true);
        // S4
        return port.openSuspended({ token: request.token, workEnd });
      })
      .then(job => {
        if (done) return;
        // S5
        assert.equal(job.assignedBeforeResume, true);
        assert.equal(job.killOnClose, true);
        assert.ok(clock.nowMs() < workEnd, 'STARTUP_TIMEOUT');
        // S6: Transition LAUNCHING -> WORK keeping original workEnd (never reset)
        state = 'WORK';
        if (!armBeforeBlocking) armDeadline(workEnd);
        assert.equal(job.resume(), true);
        finish({ ok: true, clean: true, reason: null, stateAtExpiry: null, transitionedToWork: true });
      })
      .catch(err => {
        if (done) return;
        brokerKilled = port.killBroker() === true;
        studyLockRetained = true;
        finish({ ok: false, clean: false, reason: String(err.message), stateAtExpiry: state });
      });
  });
}

// ---------------------------------------------------------------------------
// Reference model for Contract 1 cleanup ordering (C1..C6) — GAP-11 / W-Q10
// ---------------------------------------------------------------------------
function runCleanupModel({ broker, disconnectAt = null, removeBeforeClose = false }) {
  const events = [];
  let studyLockRetained = true;
  let nativeHandlesClosed = false;
  let tempRemoved = false;
  let sessionReleased = false;

  function failClosed(stage) {
    return Object.freeze({
      ok: false,
      clean: false,
      reason: `CLEANUP_DISCONNECT_${stage}`,
      events,
      nativeHandlesClosed,
      tempRemoved,
      sessionReleased,
      studyLockRetained: true,
      continuationAllowed: false,
      retryAllowed: false,
    });
  }

  // C1: Confirm HasExited === true
  assert.equal(broker.hasExited(), true);
  events.push('C1_EXITED');

  // C2: Bounded stdout read & stdio close
  const frame = broker.readBoundedFrameAndCloseStdio();
  assert.ok(Buffer.byteLength(frame, 'utf8') <= 2097152);
  events.push('C2_STDIO_CLOSED');

  if (disconnectAt === 'BEFORE_C3') return failClosed('BEFORE_C3');

  if (removeBeforeClose) {
    // Deliberate out-of-order attempt MUST be rejected
    assert.throws(() => broker.removeOwnedDirectory(nativeHandlesClosed), /CLOSE_VERIFIED_REQUIRED_BEFORE_TEMP_REMOVE/);
    return failClosed('OUT_OF_ORDER_C4_BEFORE_C3');
  }

  // C3: Broker calls OwnedTree.CloseVerified() closing hJob/hProcess/hThread
  const c3 = broker.closeVerified();
  assert.equal(c3.nativeHandlesClosed, true);
  assert.equal(c3.active, 0);
  assert.deepEqual(c3.pids, []);
  nativeHandlesClosed = true;
  events.push('C3_CLOSE_VERIFIED');

  if (disconnectAt === 'BETWEEN_C3_AND_C4') return failClosed('BETWEEN_C3_AND_C4');

  // C4: Broker removes exclusive ownedDirectory only after C3 and corroborates via stat + readdir
  const c4 = broker.removeOwnedDirectory(nativeHandlesClosed);
  assert.equal(c4.statExists, false);
  assert.equal(c4.inReaddir, false);
  tempRemoved = true;
  events.push('C4_TEMP_REMOVED');

  // Parent complete(proof) only becomes true after C1+C2+C3+C4
  const proofComplete = nativeHandlesClosed && tempRemoved && c3.active === 0 && c3.pids.length === 0;
  assert.equal(proofComplete, true);

  if (disconnectAt === 'BETWEEN_C4_AND_C5') return failClosed('BETWEEN_C4_AND_C5');

  // C5: Parent job.release() finalizes broker session correlation ONLY (no handle close, no temp delete)
  const c5 = broker.releaseSessionOnly();
  assert.equal(c5.released, true);
  assert.equal(c5.closedNativeHandles, false);
  assert.equal(c5.deletedTempDir, false);
  sessionReleased = true;
  studyLockRetained = false;
  events.push('C5_SESSION_RELEASED');

  return Object.freeze({
    ok: true,
    clean: true,
    reason: null,
    events,
    nativeHandlesClosed,
    tempRemoved,
    sessionReleased,
    studyLockRetained,
    continuationAllowed: true,
    retryAllowed: false,
  });
}

// ---------------------------------------------------------------------------
// Reference model for Contract 2 three-phase pin-helper failure matrix — GAP-12 / P-Q7..P-Q9
// ---------------------------------------------------------------------------
function runThreePhasePinModel({ faultPhase = null, releaseMode = 'OK' }) {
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

  try {
    // Phase 1: pre-deletion pin checks (AFTER_OPEN, BEFORE_UNLINK)
    if (faultPhase === 'PHASE1_PRE_UNLINK_CRASH' || faultPhase === 'PHASE1_PRE_UNLINK_TIMEOUT') {
      cleanupOutcome = 'RAW_STILL_PRESENT';
      rawDeleted = false;
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = false;
      throw new Error(faultPhase);
    }

    // Perform unlinkSync(absPath)
    rawExists = false;

    // Phase 2: post-deletion pin checks (AFTER_UNLINK / AFTER_UNCERTAIN_UNLINK / AFTER_UNLINK_RECOVERY)
    if (faultPhase === 'PHASE2_AFTER_UNLINK_CRASH') {
      rawDeleted = true; // never claim raw stdout is preserved!
      cleanupOutcome = 'POST_UNLINK_PIN_BREACHED_RAW_DELETED';
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = true;
      throw new Error(faultPhase);
    }
    if (faultPhase === 'PHASE2_UNCERTAIN_UNLINK_TIMEOUT') {
      rawDeleted = null; // uncertain, never claim preserved
      cleanupOutcome = 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED';
      reservationRetained = true;
      disposed = false;
      studyLockRetained = true;
      manualAuditRequired = true;
      throw new Error(faultPhase);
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
  } finally {
    // Phase 3: pin.release() MUST NOT swallow exceptions or timeouts
    if (releaseMode === 'THROW' || releaseMode === 'TIMEOUT') {
      pinReleaseFailed = true;
      pinHelperKilled = true;
      studyLockRetained = true;
      batchOutcome = 'FAILED';
      eligibleForContinuation = false;
      continuationGrantIssued = false;
      manualAuditRequired = true;
      if (cleanupOutcome === 'DISPOSED_VERIFIED_CLEAN') {
        cleanupOutcome = 'PIN_RELEASE_FAILED';
      }
      failureThrown = failureThrown ?? `PIN_RELEASE_${releaseMode}`;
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
  });
}

// ===========================================================================
// Test 1 — W-Q9 (GAP-10): Pre-armed startup deadline
// ===========================================================================
test('W-Q9: pre-armed workEnd timer kills stalled broker before suspended_ready', async () => {
  let scheduled = [];
  let now = 1000;
  let killed = 0;

  const clock = { nowMs: () => now, end: 1000 + 300000 };
  const scheduler = {
    at(deadline, cb) {
      const entry = { deadline, cb, cancelled: false };
      scheduled.push(entry);
      return () => { entry.cancelled = true; };
    },
  };
  const stalledPort = {
    verify: () => true,
    openSuspended: () => new Promise(() => { /* broker never emits suspended_ready */ }),
    killBroker: () => { killed += 1; return true; },
  };

  // Correct R2 behavior: timer armed BEFORE port.verify()/openSuspended()
  const p = runStartupModel({
    armBeforeBlocking: true,
    clock,
    scheduler,
    port: stalledPort,
    request: { token: 'tok-wq9' },
  });
  // Flush microtasks so verify/openSuspended have been entered
  await new Promise(r => setImmediate(r));
  assert.equal(scheduled.length, 1, 'deadline MUST be armed before openSuspended resolves');
  assert.equal(scheduled[0].deadline, 1000 + 45000);

  // Fire workEnd expiry
  now = 1000 + 45000;
  scheduled[0].cb();
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.clean, false);
  assert.equal(res.reason, 'STARTUP_DEADLINE_EXCEEDED');
  assert.equal(res.stateAtExpiry, 'LAUNCHING');
  assert.equal(res.brokerKilled, true);
  assert.equal(killed, 1);
  assert.equal(res.studyLockRetained, true);
  assert.equal(res.eligibleForContinuation, false);

  // Contrast check: arming after openSuspended() leaves zero timers armed on stall
  scheduled = [];
  void runStartupModel({
    armBeforeBlocking: false,
    clock,
    scheduler,
    port: stalledPort,
    request: { token: 'tok-wq9-broken' },
  });
  await new Promise(r => setImmediate(r));
  assert.equal(scheduled.length, 0, 'broken late-arm leaves no timer covering stalled openSuspended');

  // Happy path S1..S6 preserves original workEnd deadline
  scheduled = [];
  now = 1000;
  const okRes = await runStartupModel({
    armBeforeBlocking: true,
    clock,
    scheduler,
    port: {
      verify: () => true,
      openSuspended: async () => {
        now = 4500; // 3.5 s startup spent
        return { assignedBeforeResume: true, killOnClose: true, resume: () => true };
      },
      killBroker: () => true,
    },
    request: { token: 'tok-wq9-ok' },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.clean, true);
  assert.equal(okRes.transitionedToWork, true);
  assert.equal(okRes.workEnd, 1000 + 45000, 'workEnd must stay anchored to S1 start');
  assert.equal(scheduled.length, 1, 'S6 must not arm a fresh 45000 ms window');
});

// ===========================================================================
// Test 2 — W-Q10 (GAP-11): Unambiguous C1..C6 cleanup ordering & disconnects
// ===========================================================================
test('W-Q10: clean C1->C2->C3->C4->C5 passes; out-of-order and disconnects fail closed', () => {
  function makeBroker() {
    let closed = false;
    return {
      hasExited: () => true,
      readBoundedFrameAndCloseStdio: () => '{"status":"SUCCESS"}',
      closeVerified: () => {
        closed = true;
        return { nativeHandlesClosed: true, active: 0, pids: [] };
      },
      removeOwnedDirectory: handlesClosed => {
        if (!closed || handlesClosed !== true) {
          throw new Error('CLOSE_VERIFIED_REQUIRED_BEFORE_TEMP_REMOVE');
        }
        return { statExists: false, inReaddir: false };
      },
      releaseSessionOnly: () => ({
        released: true,
        closedNativeHandles: false,
        deletedTempDir: false,
      }),
    };
  }

  const clean = runCleanupModel({ broker: makeBroker() });
  assert.equal(clean.ok, true);
  assert.equal(clean.clean, true);
  assert.deepEqual(clean.events, [
    'C1_EXITED',
    'C2_STDIO_CLOSED',
    'C3_CLOSE_VERIFIED',
    'C4_TEMP_REMOVED',
    'C5_SESSION_RELEASED',
  ]);
  assert.equal(clean.nativeHandlesClosed, true);
  assert.equal(clean.tempRemoved, true);
  assert.equal(clean.sessionReleased, true);
  assert.equal(clean.studyLockRetained, false);
  assert.equal(clean.continuationAllowed, true);
  assert.equal(clean.retryAllowed, false);

  // Out-of-order C4 before C3 rejected
  const ooo = runCleanupModel({ broker: makeBroker(), removeBeforeClose: true });
  assert.equal(ooo.ok, false);
  assert.equal(ooo.clean, false);
  assert.equal(ooo.studyLockRetained, true);
  assert.equal(ooo.continuationAllowed, false);

  // Disconnects at every boundary fail closed
  for (const point of ['BEFORE_C3', 'BETWEEN_C3_AND_C4', 'BETWEEN_C4_AND_C5']) {
    const res = runCleanupModel({ broker: makeBroker(), disconnectAt: point });
    assert.equal(res.ok, false, point);
    assert.equal(res.clean, false, point);
    assert.equal(res.reason, `CLEANUP_DISCONNECT_${point}`, point);
    assert.equal(res.studyLockRetained, true, point);
    assert.equal(res.continuationAllowed, false, point);
    assert.equal(res.retryAllowed, false, point);
  }
});

// ===========================================================================
// Test 3 — P-Q7..P-Q9 (GAP-12): Three-phase pin-helper failure matrix
// ===========================================================================
test('P-Q7..P-Q9: distinct rules for pre-deletion, post-deletion, and pin.release() failures', () => {
  // P-Q7: Phase 1 (before unlinkSync) preserves raw stdout
  for (const faultPhase of ['PHASE1_PRE_UNLINK_CRASH', 'PHASE1_PRE_UNLINK_TIMEOUT']) {
    const r = runThreePhasePinModel({ faultPhase });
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

  // P-Q8: Phase 2 (after unlinkSync) NEVER claims raw stdout is preserved
  const p2Crash = runThreePhasePinModel({ faultPhase: 'PHASE2_AFTER_UNLINK_CRASH' });
  assert.equal(p2Crash.rawExists, false);
  assert.equal(p2Crash.rawDeleted, true);
  assert.equal(p2Crash.cleanupOutcome, 'POST_UNLINK_PIN_BREACHED_RAW_DELETED');
  assert.equal(p2Crash.reservationRetained, true);
  assert.equal(p2Crash.disposed, false);
  assert.equal(p2Crash.studyLockRetained, true);
  assert.equal(p2Crash.batchOutcome, 'FAILED');
  assert.equal(p2Crash.continuationGrantIssued, false);
  assert.equal(p2Crash.manualAuditRequired, true);

  const p2Uncertain = runThreePhasePinModel({ faultPhase: 'PHASE2_UNCERTAIN_UNLINK_TIMEOUT' });
  assert.equal(p2Uncertain.rawDeleted, null);
  assert.equal(p2Uncertain.cleanupOutcome, 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED');
  assert.equal(p2Uncertain.reservationRetained, true);
  assert.equal(p2Uncertain.disposed, false);
  assert.equal(p2Uncertain.studyLockRetained, true);
  assert.equal(p2Uncertain.batchOutcome, 'FAILED');
  assert.equal(p2Uncertain.continuationGrantIssued, false);
  assert.equal(p2Uncertain.manualAuditRequired, true);

  // P-Q9: Phase 3 (during pin.release()) MUST NOT swallow errors/timeouts
  for (const releaseMode of ['THROW', 'TIMEOUT']) {
    const r = runThreePhasePinModel({ faultPhase: null, releaseMode });
    assert.equal(r.pinReleaseFailed, true, releaseMode);
    assert.equal(r.pinHelperKilled, true, releaseMode);
    assert.equal(r.studyLockRetained, true, releaseMode);
    assert.equal(r.batchOutcome, 'FAILED', releaseMode);
    assert.equal(r.eligibleForContinuation, false, releaseMode);
    assert.equal(r.continuationGrantIssued, false, releaseMode);
    assert.equal(r.manualAuditRequired, true, releaseMode);
    assert.equal(r.failureThrown, `PIN_RELEASE_${releaseMode}`, releaseMode);
  }

  // Happy path control
  const ok = runThreePhasePinModel({ faultPhase: null, releaseMode: 'OK' });
  assert.equal(ok.rawDeleted, true);
  assert.equal(ok.reservationRetained, false);
  assert.equal(ok.disposed, true);
  assert.equal(ok.studyLockRetained, false);
  assert.equal(ok.batchOutcome, 'OK');
  assert.equal(ok.eligibleForContinuation, true);
  assert.equal(ok.pinReleaseFailed, false);
});
