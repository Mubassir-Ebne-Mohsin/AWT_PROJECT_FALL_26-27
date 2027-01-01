// Synthetic protocol regression tests for Windows Integration Design R5.
// Imports pure in-memory models only: zero real OS calls, processes, Job Objects, or disk writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_LIMITS,
  runUnifiedWatchdogLifecycle,
  runPinSurvivalModel,
} from './design-r5-protocol-model.mjs';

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

function makeBrokerHarness({
  initialAlive = true,
  unkillable = false,
  keepAliveAfterRelease = false,
  verify = async () => true,
  openSuspended,
} = {}) {
  let alive = initialAlive;
  let killCalls = 0;
  const port = {
    verify,
    openSuspended,
    isBrokerAlive: () => alive,
    killBroker: () => {
      killCalls += 1;
      if (!unkillable) alive = false;
    },
  };
  return {
    port,
    getKillCalls: () => killCalls,
    isAlive: () => alive,
    markExited: () => {
      if (!keepAliveAfterRelease) alive = false;
    },
  };
}

function makeCleanJob(token, overrides = {}) {
  const state = {
    receive: null,
    snapshotCalls: 0,
    releaseCalls: 0,
    terminateCalls: 0,
    resumeCalls: 0,
  };
  const job = {
    assignedBeforeResume: true,
    killOnClose: true,
    token,
    dllSha256: QUALIFIED_V6_DLL_SHA256,
    limits: { ...EXPECTED_V6_LIMITS },
    state,
    ...overrides.jobFields,
    async resume(receive) {
      state.resumeCalls += 1;
      state.receive = receive;
      if (overrides.onResume) return overrides.onResume(receive);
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
      const out = overrides.onRelease
        ? await overrides.onRelease()
        : { released: true, closedNativeHandles: false, deletedTempDir: false };
      if (out?.released === true && overrides.onCleanRelease) {
        overrides.onCleanRelease();
      }
      return out;
    },
  };
  return job;
}

const VALID_EXIT = (token, status = 'SUCCESS') => ({
  token,
  kind: 'exit',
  exitCode: 0,
  signal: null,
  timedOut: false,
  terminationError: 0,
  frame: JSON.stringify({ status }),
});

const flush = () => new Promise(r => setImmediate(r));

// ===========================================================================
// Test 1 — W-Q9 (GAP-10): Pre-armed startup deadline kills stalled broker
// ===========================================================================
test('W-Q9: pre-armed workEnd timer kills broker that never sends suspended_ready', async () => {
  const clock = makeFakeClock(1000);
  const scheduler = makeFakeScheduler();
  const broker = makeBrokerHarness({
    openSuspended: () => new Promise(() => { /* stalls forever */ }),
  });

  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock,
    scheduler,
    port: broker.port,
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
  assert.equal(broker.getKillCalls(), 1);
  assert.equal(res.brokerTerminationVerified, true);
  assert.equal(res.studyLockRetained, true);
  assert.equal(res.eligibleForContinuation, false);

  const lateSched = makeFakeScheduler();
  const lateBroker = makeBrokerHarness({
    openSuspended: () => new Promise(() => { /* stalls forever */ }),
  });
  void runUnifiedWatchdogLifecycle({
    armBeforeBlocking: false,
    clock: makeFakeClock(1000),
    scheduler: lateSched,
    port: lateBroker.port,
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
  const broker = makeBrokerHarness({
    openSuspended: async () => {
      clock.set(3500);
      return job;
    },
  });

  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock,
    scheduler,
    port: broker.port,
    request: { token },
  }).then(r => { settled = true; return r; });

  await flush();
  assert.equal(settled, false);
  assert.equal(scheduler.active().length, 1);
  assert.equal(scheduler.active()[0].deadline, 1000 + 45000);

  clock.set(40000);
  job.state.receive({ token, kind: 'progress' });
  job.state.receive(VALID_EXIT('wrong-token'));
  await flush();
  assert.equal(settled, false);
  assert.equal(scheduler.active()[0].deadline, 1000 + 45000);

  clock.set(1000 + 45000);
  scheduler.active()[0].cb();
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'ENGINE_WALL_EXCEEDED');
  assert.equal(res.terminationRequested, true);
  assert.equal(job.state.terminateCalls, 1);
  assert.equal(broker.getKillCalls(), 1);
  assert.equal(res.brokerTerminationVerified, true);
  assert.equal(res.eligibleForContinuation, false);
  assert.equal(res.studyLockRetained, true);
});

// ===========================================================================
// Test 3 — W-Q11b (GAP-13): Async verify(), deadline re-checks, and F1 gate
// ===========================================================================
test('W-Q11b: async verify() timely passes full lifecycle; late verify/open skip next step; F1 fails closed', async () => {
  const clockA = makeFakeClock(1000);
  const schedA = makeFakeScheduler();
  const tokenA = 'tok-wq11b-ok';
  let verifyCallsA = 0;
  let jobA;
  const brokerA = makeBrokerHarness({
    verify: async () => {
      verifyCallsA += 1;
      clockA.set(verifyCallsA === 1 ? 2000 : 12000);
      return true;
    },
    openSuspended: async () => {
      clockA.set(3000);
      jobA = makeCleanJob(tokenA, { onCleanRelease: () => brokerA.markExited() });
      return jobA;
    },
  });

  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: clockA,
    scheduler: schedA,
    port: brokerA.port,
    request: { token: tokenA },
  });
  await flush();
  clockA.set(10000);
  jobA.state.receive(VALID_EXIT(tokenA));
  const resA = await pA;
  assert.equal(resA.ok, true);
  assert.equal(resA.clean, true);
  assert.equal(resA.resumeStatus, 'CONFIRMED');
  assert.equal(resA.validExitReceived, true);
  assert.equal(resA.exitCount, 1);
  assert.equal(resA.brokerAliveAtSettle, false);
  assert.equal(resA.brokerTerminationVerified, true);
  assert.equal(resA.eligibleForContinuation, true);
  assert.equal(resA.studyLockRetained, false);
  assert.equal(verifyCallsA, 2);
  assert.deepEqual(resA.result, { status: 'SUCCESS' });

  const clockB = makeFakeClock(1000);
  const schedB = makeFakeScheduler();
  let openCallsB = 0;
  const brokerB = makeBrokerHarness({
    verify: async () => { clockB.set(1000 + 45000); return true; },
    openSuspended: async () => { openCallsB += 1; return makeCleanJob('tok-wq11b-late-verify'); },
  });
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockB, scheduler: schedB, port: brokerB.port, request: { token: 'tok-wq11b-late-verify' },
  });
  await flush();
  if (schedB.active().length > 0) schedB.active()[0].cb();
  const resB = await pB;
  assert.equal(openCallsB, 0);
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, 'STARTUP_DEADLINE_EXCEEDED');

  const clockC = makeFakeClock(1000);
  const schedC = makeFakeScheduler();
  let resumeCallsC = 0;
  const jobC = makeCleanJob('tok-wq11b-late-open', { onResume: () => { resumeCallsC += 1; return true; } });
  const brokerC = makeBrokerHarness({
    openSuspended: async () => { clockC.set(1000 + 45000); return jobC; },
  });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockC, scheduler: schedC, port: brokerC.port, request: { token: 'tok-wq11b-late-open' },
  });
  await flush();
  if (schedC.active().length > 0) schedC.active()[0].cb();
  const resC = await pC;
  assert.equal(resumeCallsC, 0);
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'STARTUP_DEADLINE_EXCEEDED');

  const clockD = makeFakeClock(1000);
  const schedD = makeFakeScheduler();
  const tokenD = 'tok-wq11b-f1';
  let verifyCallsD = 0;
  const jobD = makeCleanJob(tokenD);
  const brokerD = makeBrokerHarness({
    verify: async () => { verifyCallsD += 1; return verifyCallsD === 1; },
    openSuspended: async () => jobD,
  });
  const pD = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockD, scheduler: schedD, port: brokerD.port, request: { token: tokenD },
  });
  await flush();
  jobD.state.receive(VALID_EXIT(tokenD));
  const resD = await pD;
  assert.equal(resD.ok, false);
  assert.equal(resD.reason, 'FINAL_BINDING_FAILED');
  assert.equal(resD.result, null);
  assert.equal(resD.brokerTerminationVerified, true);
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
    const broker = makeBrokerHarness({ openSuspended: async () => job });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock, scheduler: sched, port: broker.port, request: { token },
    });
    await flush();
    job.state.receive(VALID_EXIT(token));
    return p;
  }

  const ooo = await runWithOverrides({ snapshot: { nativeHandlesClosed: false, tempRemoved: true } });
  assert.equal(ooo.ok, false);
  assert.equal(ooo.reason, 'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3');
  assert.equal(ooo.brokerTerminationVerified, true);

  const badRel = await runWithOverrides({ onRelease: () => ({ released: true, closedNativeHandles: true, deletedTempDir: false }) });
  assert.equal(badRel.ok, false);
  assert.equal(badRel.reason, 'JOB_RELEASE_CONTRACT_INVALID');
  assert.equal(badRel.brokerTerminationVerified, true);

  for (const stage of ['BEFORE_C3', 'BETWEEN_C3_AND_C4', 'BETWEEN_C4_AND_C5']) {
    const res = await runWithOverrides({ snapshot: { disconnectAt: stage } });
    assert.equal(res.ok, false, stage);
    assert.equal(res.reason, `CLEANUP_DISCONNECT_${stage}`, stage);
    assert.equal(res.brokerTerminationVerified, true, stage);
    assert.equal(res.studyLockRetained, true, stage);
    assert.equal(res.eligibleForContinuation, false, stage);
  }
});

// ===========================================================================
// Test 5 — W-Q12 (GAP-15): Independent deadline active through FINAL_VERIFY
// ===========================================================================
test('W-Q12: final verify keeps independent deadline active; stalled and late verify fail closed', async () => {
  const clockA = makeFakeClock(1000);
  const schedA = makeFakeScheduler();
  const tokenA = 'tok-wq12-stall';
  const jobA = makeCleanJob(tokenA);
  let verifyCallsA = 0;
  const brokerA = makeBrokerHarness({
    verify: () => {
      verifyCallsA += 1;
      if (verifyCallsA === 1) return Promise.resolve(true);
      return new Promise(() => { /* stalls forever */ });
    },
    openSuspended: async () => jobA,
  });

  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockA, scheduler: schedA, port: brokerA.port, request: { token: tokenA },
  });
  await flush();
  clockA.set(10000);
  jobA.state.receive(VALID_EXIT(tokenA));
  await flush();
  assert.equal(verifyCallsA, 2);
  assert.equal(schedA.active().length, 1);
  assert.equal(schedA.active()[0].deadline, 10000 + 30000);
  clockA.set(10000 + 30000);
  schedA.active()[0].cb();
  const resA = await pA;
  assert.equal(resA.ok, false);
  assert.equal(resA.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');
  assert.equal(brokerA.getKillCalls(), 1);
  assert.equal(resA.brokerTerminationVerified, true);

  const clockB = makeFakeClock(1000);
  const schedB = makeFakeScheduler();
  const tokenB = 'tok-wq12-late-cleanup';
  const jobB = makeCleanJob(tokenB);
  let verifyCallsB = 0;
  const brokerB = makeBrokerHarness({
    verify: async () => {
      verifyCallsB += 1;
      if (verifyCallsB === 1) return true;
      clockB.set(10000 + 30001);
      return true;
    },
    openSuspended: async () => jobB,
  });
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockB, scheduler: schedB, port: brokerB.port, request: { token: tokenB },
  });
  await flush();
  clockB.set(10000);
  jobB.state.receive(VALID_EXIT(tokenB));
  const resB = await pB;
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');

  const clockC = makeFakeClock(1000);
  const schedC = makeFakeScheduler();
  const tokenC = 'tok-wq12-late-slot';
  const jobC = makeCleanJob(tokenC);
  let verifyCallsC = 0;
  const brokerC = makeBrokerHarness({
    verify: async () => {
      verifyCallsC += 1;
      if (verifyCallsC === 1) return true;
      clockC.set(clockC.end + 1);
      return true;
    },
    openSuspended: async () => jobC,
  });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockC, scheduler: schedC, port: brokerC.port, request: { token: tokenC },
  });
  await flush();
  clockC.set(10000);
  jobC.state.receive(VALID_EXIT(tokenC));
  const resC = await pC;
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');
});

// ===========================================================================
// Test 6 — W-Q13 (GAP-16 / GAP-20): Resume ack gate + broker killed on failure
// ===========================================================================
test('W-Q13: early valid exit requires timely true resume() ack and kills broker on failure', async () => {
  // 6a: Pending resume() -> RESUME_ACK_TIMEOUT
  const clockA = makeFakeClock(1000);
  const schedA = makeFakeScheduler();
  const tokenA = 'tok-wq13-pending';
  let settledA = false;
  const jobA = makeCleanJob(tokenA, { onResume: () => new Promise(() => {}) });
  const brokerA = makeBrokerHarness({ openSuspended: async () => jobA });
  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockA, scheduler: schedA, port: brokerA.port, request: { token: tokenA },
  }).then(r => { settledA = true; return r; });
  await flush();
  jobA.state.receive(VALID_EXIT(tokenA));
  await flush();
  assert.equal(settledA, false);
  clockA.set(1000 + 45000);
  schedA.active()[0].cb();
  const resA = await pA;
  assert.equal(resA.ok, false);
  assert.equal(resA.reason, 'RESUME_ACK_TIMEOUT');
  assert.equal(brokerA.getKillCalls(), 1);
  assert.equal(resA.brokerKilled, true);
  assert.equal(resA.brokerAliveAtSettle, false);
  assert.equal(resA.brokerTerminationVerified, true);

  // 6b: False resume() ack
  const clockB = makeFakeClock(1000);
  const schedB = makeFakeScheduler();
  const tokenB = 'tok-wq13-false';
  let resolveB;
  const jobB = makeCleanJob(tokenB, { onResume: () => new Promise(r => { resolveB = r; }) });
  const brokerB = makeBrokerHarness({ openSuspended: async () => jobB });
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockB, scheduler: schedB, port: brokerB.port, request: { token: tokenB },
  });
  await flush();
  jobB.state.receive(VALID_EXIT(tokenB));
  await flush();
  resolveB(false);
  const resB = await pB;
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, 'RESUME_FAILED');
  assert.equal(brokerB.getKillCalls(), 1);
  assert.equal(resB.brokerKilled, true);
  assert.equal(resB.brokerAliveAtSettle, false);
  assert.equal(resB.brokerTerminationVerified, true);

  // 6c: Rejected resume() ack
  const clockC = makeFakeClock(1000);
  const schedC = makeFakeScheduler();
  const tokenC = 'tok-wq13-reject';
  let rejectC;
  const jobC = makeCleanJob(tokenC, { onResume: () => new Promise((_, rej) => { rejectC = rej; }) });
  const brokerC = makeBrokerHarness({ openSuspended: async () => jobC });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockC, scheduler: schedC, port: brokerC.port, request: { token: tokenC },
  });
  await flush();
  jobC.state.receive(VALID_EXIT(tokenC));
  await flush();
  rejectC(new Error('IPC_ERROR'));
  const resC = await pC;
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'RESUME_FAILED');
  assert.equal(brokerC.getKillCalls(), 1);
  assert.equal(resC.brokerTerminationVerified, true);

  // 6d: Late (> workEnd) resume() ack
  const clockD = makeFakeClock(1000);
  const schedD = makeFakeScheduler();
  const tokenD = 'tok-wq13-late';
  let resolveD;
  const jobD = makeCleanJob(tokenD, { onResume: () => new Promise(r => { resolveD = r; }) });
  const brokerD = makeBrokerHarness({ openSuspended: async () => jobD });
  const pD = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockD, scheduler: schedD, port: brokerD.port, request: { token: tokenD },
  });
  await flush();
  jobD.state.receive(VALID_EXIT(tokenD));
  await flush();
  clockD.set(1000 + 45001);
  resolveD(true);
  const resD = await pD;
  assert.equal(resD.ok, false);
  assert.equal(resD.reason, 'RESUME_ACK_DEADLINE_EXCEEDED');
  assert.equal(brokerD.getKillCalls(), 1);
  assert.equal(resD.brokerTerminationVerified, true);

  // 6e: Timely (<= workEnd) true resume() ack
  const clockE = makeFakeClock(1000);
  const schedE = makeFakeScheduler();
  const tokenE = 'tok-wq13-ok';
  let resolveE;
  let jobE;
  const brokerE = makeBrokerHarness({
    openSuspended: async () => {
      jobE = makeCleanJob(tokenE, {
        onResume: () => new Promise(r => { resolveE = r; }),
        onCleanRelease: () => brokerE.markExited(),
      });
      return jobE;
    },
  });
  const pE = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockE, scheduler: schedE, port: brokerE.port, request: { token: tokenE },
  });
  await flush();
  clockE.set(5000);
  jobE.state.receive(VALID_EXIT(tokenE));
  await flush();
  clockE.set(6000);
  resolveE(true);
  const resE = await pE;
  assert.equal(resE.ok, true);
  assert.equal(resE.clean, true);
  assert.equal(resE.resumeStatus, 'CONFIRMED');
  assert.equal(resE.validExitReceived, true);
  assert.equal(resE.brokerTerminationVerified, true);
  assert.equal(resE.eligibleForContinuation, true);
});

// ===========================================================================
// Test 7 — W-Q14 (GAP-18): Pinned DLL hash & all 5 V6 limits verified before resume()
// ===========================================================================
test('W-Q14: missing or incorrect dllSha256 or V6 limits reject before resume()', async () => {
  const badCases = [
    ['missing_dll_hash', { dllSha256: undefined }, 'JOB_DLL_HASH_INVALID'],
    ['wrong_dll_hash', { dllSha256: '0'.repeat(64) }, 'JOB_DLL_HASH_INVALID'],
    ['missing_limits', { limits: undefined }, 'JOB_LIMITS_INVALID'],
    ['wrong_flags', { limits: { ...EXPECTED_V6_LIMITS, flags: 0x2300 } }, 'JOB_LIMITS_INVALID'],
    ['kill_on_close_false', { limits: { ...EXPECTED_V6_LIMITS, killOnJobClose: false } }, 'JOB_LIMITS_INVALID'],
    ['wrong_job_commit', { limits: { ...EXPECTED_V6_LIMITS, jobCommitBytes: 536870912 } }, 'JOB_LIMITS_INVALID'],
    ['wrong_proc_commit', { limits: { ...EXPECTED_V6_LIMITS, processCommitBytes: 134217728 } }, 'JOB_LIMITS_INVALID'],
    ['missing_active_limit', { limits: { ...EXPECTED_V6_LIMITS, activeProcessLimit: undefined } }, 'JOB_LIMITS_INVALID'],
    ['wrong_active_limit_40', { limits: { ...EXPECTED_V6_LIMITS, activeProcessLimit: 40 } }, 'JOB_LIMITS_INVALID'],
  ];

  for (const [label, jobFields, expectedReason] of badCases) {
    const token = `tok-wq14-${label}`;
    const clock = makeFakeClock(1000);
    const sched = makeFakeScheduler();
    const job = makeCleanJob(token, { jobFields });
    const broker = makeBrokerHarness({ openSuspended: async () => job });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock,
      scheduler: sched,
      port: broker.port,
      request: { token },
    });
    await flush();
    if (sched.active().length > 0) {
      clock.set(sched.active()[0].deadline);
      sched.active()[0].cb();
    }
    const res = await p;
    assert.equal(job.state.resumeCalls, 0, `${label}: resume() MUST NOT be called`);
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, expectedReason, label);
    assert.equal(broker.getKillCalls(), 1, label);
    assert.equal(res.brokerTerminationVerified, true, label);
    assert.equal(res.studyLockRetained, true, label);
    assert.equal(res.eligibleForContinuation, false, label);
  }
});

// ===========================================================================
// Test 8 — W-Q15 (GAP-19): Second matching exit rejected fail-closed
// ===========================================================================
test('W-Q15: duplicate matching exits (identical, conflicting, or during cleanup) fail closed', async () => {
  // 8a: Identical exits before resume ack
  const clockA = makeFakeClock(1000);
  const tokenA = 'tok-wq15-ident';
  let resolveA;
  const jobA = makeCleanJob(tokenA, { onResume: () => new Promise(r => { resolveA = r; }) });
  const brokerA = makeBrokerHarness({ openSuspended: async () => jobA });
  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockA, scheduler: makeFakeScheduler(), port: brokerA.port, request: { token: tokenA },
  });
  await flush();
  jobA.state.receive(VALID_EXIT(tokenA, 'SUCCESS'));
  jobA.state.receive(VALID_EXIT(tokenA, 'SUCCESS'));
  resolveA(true);
  const resA = await pA;
  assert.equal(resA.ok, false);
  assert.equal(resA.reason, 'DUPLICATE_WORKER_EXIT');
  assert.equal(resA.result, null);
  assert.equal(resA.exitCount, 2);
  assert.equal(resA.studyLockRetained, true);
  assert.equal(resA.eligibleForContinuation, false);
  assert.equal(resA.brokerTerminationVerified, true);

  // 8b: Conflicting exits (SUCCESS then ERROR) before resume ack
  const clockB = makeFakeClock(1000);
  const tokenB = 'tok-wq15-conflict';
  let resolveB;
  const jobB = makeCleanJob(tokenB, { onResume: () => new Promise(r => { resolveB = r; }) });
  const brokerB = makeBrokerHarness({ openSuspended: async () => jobB });
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockB, scheduler: makeFakeScheduler(), port: brokerB.port, request: { token: tokenB },
  });
  await flush();
  jobB.state.receive(VALID_EXIT(tokenB, 'SUCCESS'));
  jobB.state.receive(VALID_EXIT(tokenB, 'ERROR'));
  resolveB(true);
  const resB = await pB;
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, 'DUPLICATE_WORKER_EXIT');
  assert.equal(resB.result, null);
  assert.equal(resB.exitCount, 2);
  assert.equal(resB.studyLockRetained, true);
  assert.equal(resB.eligibleForContinuation, false);
  assert.equal(resB.brokerTerminationVerified, true);

  // 8c: Second exit delivered during CLEANUP (after confirmed resume & first exit)
  const clockC = makeFakeClock(1000);
  const tokenC = 'tok-wq15-cleanup';
  const jobC = makeCleanJob(tokenC);
  const brokerC = makeBrokerHarness({ openSuspended: async () => jobC });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockC, scheduler: makeFakeScheduler(), port: brokerC.port, request: { token: tokenC },
  });
  await flush();
  jobC.state.receive(VALID_EXIT(tokenC, 'SUCCESS'));
  jobC.state.receive(VALID_EXIT(tokenC, 'ERROR'));
  const resC = await pC;
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'DUPLICATE_WORKER_EXIT');
  assert.equal(resC.result, null);
  assert.equal(resC.exitCount, 2);
  assert.equal(resC.studyLockRetained, true);
  assert.equal(resC.eligibleForContinuation, false);
  assert.equal(resC.brokerTerminationVerified, true);
});

// ===========================================================================
// Test 9 — W-Q16 (GAP-20): Explicit broker liveness on failure and clean release
// ===========================================================================
test('W-Q16: explicit broker liveness enforces termination or confirmed exit on every path', async () => {
  // 9a: Already-exited broker on failure does not call killBroker() needlessly
  const tokenA = 'tok-wq16-exited';
  const jobA = makeCleanJob(tokenA, { onResume: async () => false });
  const brokerA = makeBrokerHarness({ initialAlive: false, openSuspended: async () => jobA });
  const resA = await runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerA.port, request: { token: tokenA },
  });
  assert.equal(resA.ok, false);
  assert.equal(resA.reason, 'RESUME_FAILED');
  assert.equal(brokerA.getKillCalls(), 0);
  assert.equal(resA.brokerAliveAtSettle, false);
  assert.equal(resA.brokerTerminationVerified, true);
  assert.equal(resA.studyLockRetained, true);

  // 9b: Unkillable broker reports brokerTerminationVerified: false
  const tokenB = 'tok-wq16-unkillable';
  const jobB = makeCleanJob(tokenB, { onResume: async () => false });
  const brokerB = makeBrokerHarness({ unkillable: true, openSuspended: async () => jobB });
  const resB = await runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerB.port, request: { token: tokenB },
  });
  assert.equal(resB.ok, false);
  assert.equal(brokerB.getKillCalls(), 1);
  assert.equal(resB.brokerAliveAtSettle, true);
  assert.equal(resB.brokerTerminationVerified, false);
  assert.equal(resB.studyLockRetained, true);

  // 9c: Broker still alive after clean C5 release fails BROKER_STILL_ALIVE_AFTER_RELEASE
  const tokenC = 'tok-wq16-still-alive';
  const jobC = makeCleanJob(tokenC);
  const brokerC = makeBrokerHarness({ keepAliveAfterRelease: true, openSuspended: async () => jobC });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerC.port, request: { token: tokenC },
  });
  await flush();
  jobC.state.receive(VALID_EXIT(tokenC));
  const resC = await pC;
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
  assert.equal(brokerC.getKillCalls(), 1);
  assert.equal(resC.brokerAliveAtSettle, false);
  assert.equal(resC.brokerTerminationVerified, true);
  assert.equal(resC.studyLockRetained, true);
  assert.equal(resC.eligibleForContinuation, false);
});

// ===========================================================================
// Tests 10-13 — Contract 2 Pin Survival (P-Q7, P-Q10, P-Q8, P-Q9)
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
});

test('P-Q10: helper death before vs after unlinkSync emits identical conservative outcome; hParentPin keeps EBUSY lock', () => {
  const preUnlink = runPinSurvivalModel({
    faultPhase: 'PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH',
    duplicateHandleToParent: true,
    rehashBeforeFinalCheck: true,
    tamperOpsDuringUnlink: ['unlink', 'rename', 'write'],
  });
  const postUnlink = runPinSurvivalModel({
    faultPhase: 'PHASE2_AFTER_UNLINK_CRASH',
    duplicateHandleToParent: true,
    rehashBeforeFinalCheck: true,
  });
  assert.equal(preUnlink.cleanupOutcome, 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED');
  assert.equal(postUnlink.cleanupOutcome, 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED');
  for (const r of [preUnlink, postUnlink]) {
    assert.equal(r.pinHelperKilled, true);
    assert.equal(r.rawExists, false);
    assert.equal(r.rawDeleted, true, 'must NOT falsely claim raw stdout preserved');
    assert.equal(r.reservationRetained, true);
    assert.equal(r.disposed, false);
    assert.equal(r.studyLockRetained, true);
    assert.equal(r.manualAuditRequired, true);
    assert.equal(r.batchOutcome, 'FAILED');
    assert.equal(r.continuationGrantIssued, false);
  }
  assert.equal(preUnlink.parentHandleHeld, true);
  assert.equal(preUnlink.collectionProtectedAcrossUnlink, true);
  assert.deepEqual(preUnlink.tamperResults.map(t => t.code), ['EBUSY', 'EBUSY', 'EBUSY']);
  const unprotected = runPinSurvivalModel({
    faultPhase: 'PHASE1B_AFTER_FINAL_CHECK_BEFORE_UNLINK_CRASH',
    duplicateHandleToParent: false,
    rehashBeforeFinalCheck: true,
    tamperOpsDuringUnlink: ['unlink', 'rename', 'write'],
  });
  assert.equal(unprotected.collectionProtectedAcrossUnlink, false);
  assert.equal(unprotected.cleanupOutcome, 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED');
});

test('P-Q8: uncertain unlink error reports rawDeleted: null and retains reservation and lock', () => {
  const r = runPinSurvivalModel({ faultPhase: 'PHASE2_UNCERTAIN_UNLINK_TIMEOUT' });
  assert.equal(r.rawDeleted, null);
  assert.equal(r.cleanupOutcome, 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED');
  assert.equal(r.reservationRetained, true);
  assert.equal(r.disposed, false);
  assert.equal(r.studyLockRetained, true);
  assert.equal(r.manualAuditRequired, true);
});

test('P-Q9: pin.release() throw/timeout force-kills helper and fails; clean release drops all locks', () => {
  for (const releaseMode of ['THROW', 'TIMEOUT']) {
    const r = runPinSurvivalModel({ faultPhase: null, releaseMode });
    assert.equal(r.pinReleaseFailed, true, releaseMode);
    assert.equal(r.pinHelperKilled, true, releaseMode);
    assert.equal(r.studyLockRetained, true, releaseMode);
    assert.equal(r.batchOutcome, 'FAILED', releaseMode);
    assert.equal(r.eligibleForContinuation, false, releaseMode);
    assert.equal(r.failureThrown, `PIN_RELEASE_${releaseMode}`, releaseMode);
  }
  const ok = runPinSurvivalModel({ faultPhase: null, releaseMode: 'OK' });
  assert.equal(ok.batchOutcome, 'OK');
  assert.equal(ok.parentHandleHeld, false);
  assert.equal(ok.remainingLocks, 0);
});
