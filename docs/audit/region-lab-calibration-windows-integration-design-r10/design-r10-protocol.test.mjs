// Synthetic protocol regression tests for Windows Integration Design R10.
// Imports pure in-memory models only: zero real OS calls, processes, Job Objects, or disk writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_LIMITS,
  runUnifiedWatchdogLifecycle,
  runPinSurvivalModel,
} from './design-r10-protocol-model.mjs';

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
      if (overrides.onTerminateTree) return overrides.onTerminateTree();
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
// Tests 1-9 — W-Q9..W-Q16 carried forward
// ===========================================================================
test('W-Q9: pre-armed workEnd timer kills broker that never sends suspended_ready', async () => {
  const clock = makeFakeClock(1000);
  const scheduler = makeFakeScheduler();
  const broker = makeBrokerHarness({ openSuspended: () => new Promise(() => {}) });
  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock, scheduler, port: broker.port, request: { token: 'tok-wq9' },
  });
  await flush();
  assert.equal(scheduler.active().length, 1);
  clock.set(1000 + 45000);
  scheduler.active()[0].cb();
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'STARTUP_DEADLINE_EXCEEDED');
  assert.equal(res.brokerKillRequested, true);
  assert.equal(res.brokerStatusAtSettle, 'EXITED');
  assert.equal(res.brokerTerminationVerified, true);
  assert.equal(res.studyLockRetained, true);

  const lateSched = makeFakeScheduler();
  const lateBroker = makeBrokerHarness({ openSuspended: () => new Promise(() => {}) });
  void runUnifiedWatchdogLifecycle({
    armBeforeBlocking: false, clock: makeFakeClock(1000), scheduler: lateSched, port: lateBroker.port, request: { token: 'tok-wq9-late' },
  });
  await flush();
  assert.equal(lateSched.active().length, 0);
});

test('W-Q11a: resumed job that never exits stays pending until workEnd and fails', async () => {
  const clock = makeFakeClock(1000);
  const scheduler = makeFakeScheduler();
  const token = 'tok-wq11a';
  const job = makeCleanJob(token);
  let settled = false;
  const broker = makeBrokerHarness({ openSuspended: async () => { clock.set(3500); return job; } });
  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock, scheduler, port: broker.port, request: { token },
  }).then(r => { settled = true; return r; });
  await flush();
  assert.equal(settled, false);
  assert.equal(scheduler.active()[0].deadline, 1000 + 45000);
  clock.set(40000);
  job.state.receive({ token, kind: 'progress' });
  job.state.receive(VALID_EXIT('wrong-token'));
  await flush();
  assert.equal(settled, false);
  clock.set(1000 + 45000);
  scheduler.active()[0].cb();
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'ENGINE_WALL_EXCEEDED');
  assert.equal(broker.getKillCalls(), 1);
  assert.equal(res.brokerTerminationVerified, true);
  assert.equal(res.studyLockRetained, true);
});

test('W-Q11b: async verify() timely passes full lifecycle; late verify/open skip next step; F1 fails closed', async () => {
  const clockA = makeFakeClock(1000);
  const tokenA = 'tok-wq11b-ok';
  let verifyCallsA = 0;
  let jobA;
  const brokerA = makeBrokerHarness({
    verify: async () => { verifyCallsA += 1; clockA.set(verifyCallsA === 1 ? 2000 : 12000); return true; },
    openSuspended: async () => { clockA.set(3000); jobA = makeCleanJob(tokenA, { onCleanRelease: () => brokerA.markExited() }); return jobA; },
  });
  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockA, scheduler: makeFakeScheduler(), port: brokerA.port, request: { token: tokenA },
  });
  await flush();
  clockA.set(10000);
  jobA.state.receive(VALID_EXIT(tokenA));
  const resA = await pA;
  assert.equal(resA.ok, true);
  assert.equal(resA.brokerStatusAtSettle, 'EXITED');
  assert.equal(resA.brokerTerminationVerified, true);
  assert.equal(resA.studyLockRetained, false);
  assert.equal(verifyCallsA, 2);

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
  assert.equal(resB.reason, 'STARTUP_DEADLINE_EXCEEDED');

  const clockC = makeFakeClock(1000);
  const schedC = makeFakeScheduler();
  let resumeCallsC = 0;
  const jobC = makeCleanJob('tok-wq11b-late-open', { onResume: () => { resumeCallsC += 1; return true; } });
  const brokerC = makeBrokerHarness({ openSuspended: async () => { clockC.set(1000 + 45000); return jobC; } });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockC, scheduler: schedC, port: brokerC.port, request: { token: 'tok-wq11b-late-open' },
  });
  await flush();
  if (schedC.active().length > 0) schedC.active()[0].cb();
  const resC = await pC;
  assert.equal(resumeCallsC, 0);
  assert.equal(resC.reason, 'STARTUP_DEADLINE_EXCEEDED');

  const tokenD = 'tok-wq11b-f1';
  let verifyCallsD = 0;
  const jobD = makeCleanJob(tokenD);
  const brokerD = makeBrokerHarness({
    verify: async () => { verifyCallsD += 1; return verifyCallsD === 1; },
    openSuspended: async () => jobD,
  });
  const pD = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerD.port, request: { token: tokenD },
  });
  await flush();
  jobD.state.receive(VALID_EXIT(tokenD));
  const resD = await pD;
  assert.equal(resD.ok, false);
  assert.equal(resD.reason, 'FINAL_BINDING_FAILED');
});

test('W-Q10: unified cleanup rejects C4-before-C3, bad release contract, and all disconnects', async () => {
  async function runWithOverrides(overrides) {
    const token = 'tok-wq10';
    const job = makeCleanJob(token, overrides);
    const broker = makeBrokerHarness({ openSuspended: async () => job });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: broker.port, request: { token },
    });
    await flush();
    job.state.receive(VALID_EXIT(token));
    return p;
  }
  assert.equal((await runWithOverrides({ snapshot: { nativeHandlesClosed: false, tempRemoved: true } })).reason, 'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3');
  assert.equal((await runWithOverrides({ onRelease: () => ({ released: true, closedNativeHandles: true, deletedTempDir: false }) })).reason, 'JOB_RELEASE_CONTRACT_INVALID');
  for (const stage of ['BEFORE_C3', 'BETWEEN_C3_AND_C4', 'BETWEEN_C4_AND_C5']) {
    const res = await runWithOverrides({ snapshot: { disconnectAt: stage } });
    assert.equal(res.reason, `CLEANUP_DISCONNECT_${stage}`, stage);
    assert.equal(res.studyLockRetained, true, stage);
  }
});

test('W-Q12: final verify keeps independent deadline active; stalled and late verify fail closed', async () => {
  const clockA = makeFakeClock(1000);
  const schedA = makeFakeScheduler();
  const tokenA = 'tok-wq12-stall';
  const jobA = makeCleanJob(tokenA);
  let verifyCallsA = 0;
  const brokerA = makeBrokerHarness({
    verify: () => { verifyCallsA += 1; return verifyCallsA === 1 ? Promise.resolve(true) : new Promise(() => {}); },
    openSuspended: async () => jobA,
  });
  const pA = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockA, scheduler: schedA, port: brokerA.port, request: { token: tokenA },
  });
  await flush();
  clockA.set(10000);
  jobA.state.receive(VALID_EXIT(tokenA));
  await flush();
  assert.equal(schedA.active().length, 1);
  clockA.set(10000 + 30000);
  schedA.active()[0].cb();
  const resA = await pA;
  assert.equal(resA.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');

  const clockB = makeFakeClock(1000);
  const tokenB = 'tok-wq12-late-cleanup';
  const jobB = makeCleanJob(tokenB);
  let verifyCallsB = 0;
  const brokerB = makeBrokerHarness({
    verify: async () => { verifyCallsB += 1; if (verifyCallsB > 1) clockB.set(10000 + 30001); return true; },
    openSuspended: async () => jobB,
  });
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockB, scheduler: makeFakeScheduler(), port: brokerB.port, request: { token: tokenB },
  });
  await flush();
  clockB.set(10000);
  jobB.state.receive(VALID_EXIT(tokenB));
  assert.equal((await pB).reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');

  const clockC = makeFakeClock(1000);
  const tokenC = 'tok-wq12-late-slot';
  const jobC = makeCleanJob(tokenC);
  let verifyCallsC = 0;
  const brokerC = makeBrokerHarness({
    verify: async () => { verifyCallsC += 1; if (verifyCallsC > 1) clockC.set(clockC.end + 1); return true; },
    openSuspended: async () => jobC,
  });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockC, scheduler: makeFakeScheduler(), port: brokerC.port, request: { token: tokenC },
  });
  await flush();
  clockC.set(10000);
  jobC.state.receive(VALID_EXIT(tokenC));
  assert.equal((await pC).reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');
});

test('W-Q13: early valid exit requires timely true resume() ack and kills broker on failure', async () => {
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
  assert.equal(resA.reason, 'RESUME_ACK_TIMEOUT');
  assert.equal(brokerA.getKillCalls(), 1);
  assert.equal(resA.brokerTerminationVerified, true);

  const tokenB = 'tok-wq13-false';
  let resolveB;
  const jobB = makeCleanJob(tokenB, { onResume: () => new Promise(r => { resolveB = r; }) });
  const brokerB = makeBrokerHarness({ openSuspended: async () => jobB });
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerB.port, request: { token: tokenB },
  });
  await flush();
  jobB.state.receive(VALID_EXIT(tokenB));
  await flush();
  resolveB(false);
  const resB = await pB;
  assert.equal(resB.reason, 'RESUME_FAILED');
  assert.equal(brokerB.getKillCalls(), 1);
  assert.equal(resB.brokerTerminationVerified, true);

  const clockD = makeFakeClock(1000);
  const tokenD = 'tok-wq13-late';
  let resolveD;
  const jobD = makeCleanJob(tokenD, { onResume: () => new Promise(r => { resolveD = r; }) });
  const brokerD = makeBrokerHarness({ openSuspended: async () => jobD });
  const pD = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockD, scheduler: makeFakeScheduler(), port: brokerD.port, request: { token: tokenD },
  });
  await flush();
  jobD.state.receive(VALID_EXIT(tokenD));
  await flush();
  clockD.set(1000 + 45001);
  resolveD(true);
  assert.equal((await pD).reason, 'RESUME_ACK_DEADLINE_EXCEEDED');

  const clockE = makeFakeClock(1000);
  const tokenE = 'tok-wq13-ok';
  let resolveE;
  let jobE;
  const brokerE = makeBrokerHarness({
    openSuspended: async () => {
      jobE = makeCleanJob(tokenE, { onResume: () => new Promise(r => { resolveE = r; }), onCleanRelease: () => brokerE.markExited() });
      return jobE;
    },
  });
  const pE = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: clockE, scheduler: makeFakeScheduler(), port: brokerE.port, request: { token: tokenE },
  });
  await flush();
  jobE.state.receive(VALID_EXIT(tokenE));
  await flush();
  resolveE(true);
  const resE = await pE;
  assert.equal(resE.ok, true);
  assert.equal(resE.brokerTerminationVerified, true);
});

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
      armBeforeBlocking: true, clock, scheduler: sched, port: broker.port, request: { token },
    });
    await flush();
    if (sched.active().length > 0) {
      clock.set(sched.active()[0].deadline);
      sched.active()[0].cb();
    }
    const res = await p;
    assert.equal(job.state.resumeCalls, 0, label);
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, expectedReason, label);
    assert.equal(broker.getKillCalls(), 1, label);
    assert.equal(res.brokerTerminationVerified, true, label);
  }
});

test('W-Q15: duplicate matching exits (identical, conflicting, or during cleanup) fail closed', async () => {
  for (const [label, status2, early] of [['ident', 'SUCCESS', true], ['conflict', 'ERROR', true], ['cleanup', 'ERROR', false]]) {
    const token = `tok-wq15-${label}`;
    let resolveRes;
    const job = makeCleanJob(token, early ? { onResume: () => new Promise(r => { resolveRes = r; }) } : {});
    const broker = makeBrokerHarness({ openSuspended: async () => job });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: broker.port, request: { token },
    });
    await flush();
    job.state.receive(VALID_EXIT(token, 'SUCCESS'));
    job.state.receive(VALID_EXIT(token, status2));
    if (resolveRes) resolveRes(true);
    const res = await p;
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, 'DUPLICATE_WORKER_EXIT', label);
    assert.equal(res.result, null, label);
    assert.equal(res.exitCount, 2, label);
    assert.equal(res.studyLockRetained, true, label);
  }
});

test('W-Q16: explicit broker liveness enforces termination or confirmed exit on every path', async () => {
  const tokenA = 'tok-wq16-exited';
  const jobA = makeCleanJob(tokenA, { onResume: async () => false });
  const brokerA = makeBrokerHarness({ initialAlive: false, openSuspended: async () => jobA });
  const resA = await runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerA.port, request: { token: tokenA },
  });
  assert.equal(brokerA.getKillCalls(), 0);
  assert.equal(resA.brokerStatusAtSettle, 'EXITED');
  assert.equal(resA.brokerTerminationVerified, true);

  const tokenB = 'tok-wq16-unkillable';
  const jobB = makeCleanJob(tokenB, { onResume: async () => false });
  const brokerB = makeBrokerHarness({ unkillable: true, openSuspended: async () => jobB });
  const resB = await runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerB.port, request: { token: tokenB },
  });
  assert.equal(brokerB.getKillCalls(), 1);
  assert.equal(resB.brokerStatusAtSettle, 'ALIVE');
  assert.equal(resB.brokerTerminationVerified, false);
  assert.equal(resB.studyLockRetained, true);

  const tokenC = 'tok-wq16-still-alive';
  const jobC = makeCleanJob(tokenC);
  const brokerC = makeBrokerHarness({ keepAliveAfterRelease: true, openSuspended: async () => jobC });
  const pC = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: brokerC.port, request: { token: tokenC },
  });
  await flush();
  jobC.state.receive(VALID_EXIT(tokenC));
  const resC = await pC;
  assert.equal(resC.reason, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
  assert.equal(brokerC.getKillCalls(), 1);
  assert.equal(resC.brokerTerminationVerified, true);
});

// ===========================================================================
// Test 10 — W-Q17 (GAP-21): Strict 3-valued broker liveness & kill separation
// ===========================================================================
test('W-Q17: unknown/invalid/missing/throwing broker liveness never counts as confirmed exit', async () => {
  const badLivenessModes = [
    ['undefined', () => undefined],
    ['number_1', () => 1],
    ['string_false', () => 'false'],
    ['throws', () => { throw new Error('EIO'); }],
  ];
  for (const [label, fn] of badLivenessModes) {
    const token = `tok-wq17-${label}`;
    let killCalls = 0;
    const job = makeCleanJob(token);
    const port = {
      verify: async () => true,
      openSuspended: async () => job,
      isBrokerAlive: fn,
      killBroker: () => { killCalls += 1; },
    };
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port, request: { token },
    });
    await flush();
    job.state.receive(VALID_EXIT(token));
    const res = await p;
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, 'BROKER_LIVENESS_UNVERIFIED', label);
    assert.equal(res.brokerKillRequested, true, label);
    assert.equal(killCalls, 1, label);
    assert.equal(res.brokerStatusAtSettle, 'UNKNOWN', label);
    assert.equal(res.brokerAliveAtSettle, null, label);
    assert.equal(res.brokerTerminationVerified, false, label);
    assert.equal(res.studyLockRetained, true, label);
    assert.equal(res.eligibleForContinuation, false, label);
  }

  const tokenB = 'tok-wq17-missing-obs';
  let killCallsB = 0;
  const jobB = makeCleanJob(tokenB);
  const pB = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: makeFakeClock(1000),
    scheduler: makeFakeScheduler(),
    port: { verify: async () => true, openSuspended: async () => jobB, killBroker: () => { killCallsB += 1; } },
    request: { token: tokenB },
  });
  await flush();
  jobB.state.receive(VALID_EXIT(tokenB));
  const resB = await pB;
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, 'BROKER_LIVENESS_UNVERIFIED');
  assert.equal(resB.brokerKillRequested, true);
  assert.equal(killCallsB, 1);
  assert.equal(resB.brokerStatusAtSettle, 'UNKNOWN');
  assert.equal(resB.brokerTerminationVerified, false);
  assert.equal(resB.studyLockRetained, true);

  const tokenC = 'tok-wq17-missing-both';
  const jobC = makeCleanJob(tokenC, { onResume: async () => false });
  const resC = await runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true,
    clock: makeFakeClock(1000),
    scheduler: makeFakeScheduler(),
    port: { verify: async () => true, openSuspended: async () => jobC },
    request: { token: tokenC },
  });
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, 'RESUME_FAILED');
  assert.equal(resC.brokerKillRequested, false);
  assert.equal(resC.brokerKillFailed, true);
  assert.equal(resC.brokerStatusAtSettle, 'UNKNOWN');
  assert.equal(resC.brokerAliveAtSettle, null);
  assert.equal(resC.brokerTerminationVerified, false);
  assert.equal(resC.studyLockRetained, true);
  assert.equal(resC.eligibleForContinuation, false);
});

// ===========================================================================
// Test 11 — W-Q18 (GAP-22): Non-empty string token validated & captured once
// ===========================================================================
test('W-Q18: missing/empty/non-string tokens fail upfront with 0 launches; request mutation ignored', async () => {
  const invalidRequests = [
    ['undefined_request', undefined],
    ['missing_token', {}],
    ['empty_string', { token: '' }],
    ['whitespace', { token: '   ' }],
    ['null_token', { token: null }],
    ['number_token', { token: 123 }],
    ['object_token', { token: {} }],
  ];

  for (const [label, req] of invalidRequests) {
    let verifyCalls = 0;
    let openCalls = 0;
    let resumeCalls = 0;
    const job = makeCleanJob(req?.token, { onResume: () => { resumeCalls += 1; return true; } });
    assert.throws(
      () => runUnifiedWatchdogLifecycle({
        armBeforeBlocking: true,
        clock: makeFakeClock(1000),
        scheduler: makeFakeScheduler(),
        port: {
          verify: async () => { verifyCalls += 1; return true; },
          openSuspended: async () => { openCalls += 1; return job; },
          isBrokerAlive: () => true,
          killBroker: () => {},
        },
        request: req,
      }),
      /OBSERVER_TOKEN_REQUIRED/,
      label
    );
    assert.equal(verifyCalls, 0, label);
    assert.equal(openCalls, 0, label);
    assert.equal(resumeCalls, 0, label);
  }

  const req = { token: 'tok-immutable-original' };
  const clock = makeFakeClock(1000);
  const sched = makeFakeScheduler();
  let job;
  const broker = makeBrokerHarness({
    openSuspended: async ({ token }) => {
      assert.equal(token, 'tok-immutable-original');
      job = makeCleanJob('tok-immutable-original', { onCleanRelease: () => broker.markExited() });
      return job;
    },
  });
  const p = runUnifiedWatchdogLifecycle({
    armBeforeBlocking: true, clock, scheduler: sched, port: broker.port, request: req,
  });
  await flush();
  req.token = 'mutated-token';
  job.state.receive(VALID_EXIT('mutated-token', 'ERROR'));
  job.state.receive(VALID_EXIT('tok-immutable-original', 'SUCCESS'));
  await flush();
  if (sched.active().length > 0) {
    clock.set(sched.active()[0].deadline);
    sched.active()[0].cb();
  }
  const res = await p;
  assert.equal(res.ok, true);
  assert.equal(res.exitCount, 1);
  assert.deepEqual(res.result, { status: 'SUCCESS' });
  assert.equal(res.brokerTerminationVerified, true);
});

// ===========================================================================
// Tests 12-15 — Contract 2 Pin Survival (P-Q7, P-Q10, P-Q8, P-Q9)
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
  }
  assert.equal(runPinSurvivalModel({ failDuplicateHandle: true }).cleanupOutcome, 'RAW_STILL_PRESENT');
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
    assert.equal(r.rawDeleted, true);
    assert.equal(r.reservationRetained, true);
    assert.equal(r.disposed, false);
    assert.equal(r.studyLockRetained, true);
    assert.equal(r.manualAuditRequired, true);
    assert.equal(r.batchOutcome, 'FAILED');
    assert.equal(r.continuationGrantIssued, false);
  }
  assert.deepEqual(preUnlink.tamperResults.map(t => t.code), ['EBUSY', 'EBUSY', 'EBUSY']);
});

test('P-Q8: uncertain unlink error reports rawDeleted: null and retains reservation and lock', () => {
  const r = runPinSurvivalModel({ faultPhase: 'PHASE2_UNCERTAIN_UNLINK_TIMEOUT' });
  assert.equal(r.rawDeleted, null);
  assert.equal(r.cleanupOutcome, 'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED');
  assert.equal(r.reservationRetained, true);
  assert.equal(r.studyLockRetained, true);
});

test('P-Q9: pin.release() throw/timeout force-kills helper and fails; clean release drops all locks', () => {
  for (const releaseMode of ['THROW', 'TIMEOUT']) {
    const r = runPinSurvivalModel({ faultPhase: null, releaseMode });
    assert.equal(r.pinReleaseFailed, true, releaseMode);
    assert.equal(r.studyLockRetained, true, releaseMode);
    assert.equal(r.batchOutcome, 'FAILED', releaseMode);
    assert.equal(r.eligibleForContinuation, false, releaseMode);
  }
  const ok = runPinSurvivalModel({ faultPhase: null, releaseMode: 'OK' });
  assert.equal(ok.batchOutcome, 'OK');
  assert.equal(ok.remainingLocks, 0);
});

// ===========================================================================
// Test 16 — W-Q19 (GAP-23): Upfront & latched monotonic finite clock + slotEnd
// ===========================================================================
test('W-Q19: invalid/non-finite/backward/throwing clocks and mutable slotEnd fail closed', async () => {
  const invalidUpfront = [
    ['missing_clock', undefined],
    ['missing_nowMs', { end: 301000 }],
    ['start_nan', { nowMs: () => Number.NaN, end: 301000 }],
    ['start_inf', { nowMs: () => Number.POSITIVE_INFINITY, end: 301000 }],
    ['start_null', { nowMs: () => null, end: 301000 }],
    ['start_string', { nowMs: () => '1000', end: 301000 }],
    ['start_throws', { nowMs: () => { throw new Error('START_BOOM'); }, end: 301000 }],
    ['end_nan', { nowMs: () => 1000, end: Number.NaN }],
    ['end_inf', { nowMs: () => 1000, end: Number.POSITIVE_INFINITY }],
    ['end_string', { nowMs: () => 1000, end: '301000' }],
  ];
  for (const [label, clk] of invalidUpfront) {
    let verifyCalls = 0;
    let openCalls = 0;
    let resumeCalls = 0;
    assert.throws(
      () => runUnifiedWatchdogLifecycle({
        armBeforeBlocking: true,
        clock: clk,
        scheduler: makeFakeScheduler(),
        port: {
          verify: async () => { verifyCalls += 1; return true; },
          openSuspended: async () => { openCalls += 1; return makeCleanJob('tok-wq19', { onResume: () => { resumeCalls += 1; return true; } }); },
          isBrokerAlive: () => true,
          killBroker: () => {},
        },
        request: { token: 'tok-wq19' },
      }),
      /OBSERVER_CLOCK_INVALID/,
      label
    );
    assert.equal(verifyCalls, 0, label);
    assert.equal(openCalls, 0, label);
    assert.equal(resumeCalls, 0, label);
  }

  // Mid-session invalid readings (NaN, null, -Infinity, throwing) after start
  const badMidValues = [
    ['nan', () => Number.NaN],
    ['null', () => null],
    ['neg_inf', () => Number.NEGATIVE_INFINITY],
    ['throws', () => { throw new Error('CLOCK_MID_BOOM'); }],
  ];
  for (const [label, badFn] of badMidValues) {
    let t = 1000;
    let useBad = false;
    const token = `tok-wq19-mid-${label}`;
    let job;
    const sched = makeFakeScheduler();
    const broker = makeBrokerHarness({
      verify: async () => { useBad = true; return true; },
      openSuspended: async () => { job = makeCleanJob(token); return job; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: { nowMs: () => (useBad ? badFn() : t), end: 301000 },
      scheduler: sched,
      port: broker.port,
      request: { token },
    });
    await flush();
    if (job?.state?.receive) {
      job.state.receive(VALID_EXIT(token));
      await flush();
    }
    if (sched.active().length > 0) {
      sched.active()[0].cb();
    }
    const res = await p;
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, 'OBSERVER_CLOCK_INVALID', label);
    assert.equal(res.clockInvalid, true, label);
    assert.equal(res.studyLockRetained, true, label);
    assert.equal(res.eligibleForContinuation, false, label);
    assert.equal(res.cleanupEnd === null || Number.isFinite(res.cleanupEnd), true, label);
    assert.equal(res.finalVerifyEnd === null || Number.isFinite(res.finalVerifyEnd), true, label);
  }

  // Backward clock step during WORK and during FINAL_VERIFY
  {
    let t = 1000;
    const token = 'tok-wq19-back-work';
    let job;
    const broker = makeBrokerHarness({
      openSuspended: async () => { t = 40000; job = makeCleanJob(token); return job; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: { nowMs: () => t, end: 301000 },
      scheduler: makeFakeScheduler(),
      port: broker.port,
      request: { token },
    });
    await flush();
    t = 500;
    job.state.receive(VALID_EXIT(token));
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'OBSERVER_CLOCK_INVALID');
    assert.equal(res.clockInvalid, true);
    assert.equal(res.studyLockRetained, true);
  }
  {
    let t = 1000;
    let vCalls = 0;
    const token = 'tok-wq19-back-f1';
    let job;
    const broker = makeBrokerHarness({
      verify: async () => { vCalls += 1; if (vCalls === 2) t = 500; return true; },
      openSuspended: async () => { t = 40000; job = makeCleanJob(token); return job; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: { nowMs: () => t, end: 301000 },
      scheduler: makeFakeScheduler(),
      port: broker.port,
      request: { token },
    });
    await flush();
    t = 45000;
    job.state.receive(VALID_EXIT(token));
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'OBSERVER_CLOCK_INVALID');
    assert.equal(res.clockInvalid, true);
    assert.equal(res.studyLockRetained, true);
  }

  // Mid-session mutation of clock.end = Infinity must be ignored
  {
    const clock = makeFakeClock(1000);
    const originalEnd = clock.end;
    let vCalls = 0;
    const token = 'tok-wq19-mut-end';
    let job;
    const broker = makeBrokerHarness({
      verify: async () => {
        vCalls += 1;
        if (vCalls === 2) {
          clock.end = Number.POSITIVE_INFINITY;
          clock.set(originalEnd + 1);
        }
        return true;
      },
      openSuspended: async () => { job = makeCleanJob(token); return job; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock,
      scheduler: makeFakeScheduler(),
      port: broker.port,
      request: { token },
    });
    await flush();
    clock.set(1000 + 10000);
    job.state.receive(VALID_EXIT(token));
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');
    assert.equal(res.studyLockRetained, true);
  }

  // Mid-session downward mutation of clock.end must be ignored (immutable slotEnd captured in S1)
  {
    const clock = makeFakeClock(1000);
    let vCalls = 0;
    const token = 'tok-wq19-mut-end-down';
    let job;
    const broker = makeBrokerHarness({
      verify: async () => {
        vCalls += 1;
        if (vCalls === 2) {
          clock.end = 1500;
          clock.set(12000);
        }
        return true;
      },
      openSuspended: async () => {
        job = makeCleanJob(token, { onCleanRelease: () => broker.markExited() });
        return job;
      },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock,
      scheduler: makeFakeScheduler(),
      port: broker.port,
      request: { token },
    });
    await flush();
    clock.set(10000);
    job.state.receive(VALID_EXIT(token));
    const res = await p;
    assert.equal(res.ok, true);
    assert.equal(res.finalVerifyEnd, 10000 + 30000);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, false);
  }
});

// ===========================================================================
// Test 17 — W-Q20 (GAP-24): Non-deadlocking FINAL_VERIFY on any throw
// ===========================================================================
test('W-Q20: throwing clock or scheduler inside FINAL_VERIFY settles fail-closed without deadlock', async () => {
  // 17a: clock.nowMs() throws inside FINAL_VERIFY after port.verify() resolves
  {
    let vCalls = 0;
    let throwClock = false;
    let settled = false;
    const token = 'tok-wq20-clock';
    let job;
    const broker = makeBrokerHarness({
      verify: async () => { vCalls += 1; if (vCalls === 2) throwClock = true; return true; },
      openSuspended: async () => { job = makeCleanJob(token); return job; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: { nowMs: () => { if (throwClock) throw new Error('CLOCK_F1_BOOM'); return 1000; }, end: 301000 },
      scheduler: makeFakeScheduler(),
      port: broker.port,
      request: { token },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT(token));
    await flush();
    await flush();
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'OBSERVER_CLOCK_INVALID');
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.brokerTerminationVerified, true);
  }

  // 17b: scheduler.at() throws specifically on the FINAL_VERIFY arm call
  {
    let armCount = 0;
    let settled = false;
    const token = 'tok-wq20-sched';
    let job;
    const scheduler = {
      at(deadline, cb) {
        armCount += 1;
        if (armCount === 3) throw new Error('SCHEDULER_F1_BOOM');
        const entry = { deadline, cb, cancelled: false };
        return () => { entry.cancelled = true; };
      },
    };
    const broker = makeBrokerHarness({
      openSuspended: async () => { job = makeCleanJob(token); return job; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: makeFakeClock(1000),
      scheduler,
      port: broker.port,
      request: { token },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT(token));
    await flush();
    await flush();
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'SCHEDULER_F1_BOOM');
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.brokerTerminationVerified, true);
  }
});

// ===========================================================================
// Test 18 — W-Q21 (GAP-25): S5 rejection terminates tree before killing broker
// ===========================================================================
test('W-Q21: S5/startup rejection of an opened job calls terminateTree() before killBroker()', async () => {
  const cases = [
    ['kill_on_job_close_false', { limits: { ...EXPECTED_V6_LIMITS, killOnJobClose: false } }, 'JOB_LIMITS_INVALID'],
    ['wrong_dll_hash', { dllSha256: '0'.repeat(64) }, 'JOB_DLL_HASH_INVALID'],
    ['assigned_before_resume_false', { assignedBeforeResume: false }, 'JOB_IDENTITY_INVALID'],
  ];

  for (const [label, jobFields, expectedReason] of cases) {
    const token = `tok-wq21-${label}`;
    const clock = makeFakeClock(1000);
    const sched = makeFakeScheduler();
    const job = makeCleanJob(token, { jobFields });
    const broker = makeBrokerHarness({ openSuspended: async () => job });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock, scheduler: sched, port: broker.port, request: { token },
    });
    await flush();
    if (sched.active().length > 0) {
      clock.set(sched.active()[0].deadline);
      sched.active()[0].cb();
    }
    const res = await p;
    assert.equal(job.state.resumeCalls, 0, label);
    assert.equal(job.state.terminateCalls, 1, label);
    assert.equal(res.terminationRequested, true, label);
    assert.equal(res.brokerKillRequested, true, label);
    assert.equal(res.brokerTerminationVerified, true, label);
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, expectedReason, label);
    assert.equal(res.studyLockRetained, true, label);
  }

  // Post-openSuspended deadline overrun also calls terminateTree() before killBroker()
  {
    const token = 'tok-wq21-post-open-late';
    const clock = makeFakeClock(1000);
    const sched = makeFakeScheduler();
    const job = makeCleanJob(token);
    const broker = makeBrokerHarness({ openSuspended: async () => { clock.set(1000 + 45000); return job; } });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock, scheduler: sched, port: broker.port, request: { token },
    });
    await flush();
    if (sched.active().length > 0) sched.active()[0].cb();
    const res = await p;
    assert.equal(job.state.resumeCalls, 0);
    assert.equal(job.state.terminateCalls, 1);
    assert.equal(res.terminationRequested, true);
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.reason, 'STARTUP_DEADLINE_EXCEEDED');
    assert.equal(res.studyLockRetained, true);
  }

  // Throwing terminateTree() during S5 rejection still kills broker and settles fail-closed
  {
    const token = 'tok-wq21-throw-term';
    const job = makeCleanJob(token, {
      jobFields: { limits: { ...EXPECTED_V6_LIMITS, killOnJobClose: false } },
      onTerminateTree: () => { throw new Error('TERM_BOOM'); },
    });
    const broker = makeBrokerHarness({ openSuspended: async () => job });
    const res = await runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: broker.port, request: { token },
    });
    assert.equal(job.state.terminateCalls, 1);
    assert.equal(res.terminationRequested, true);
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'JOB_LIMITS_INVALID');
    assert.equal(res.studyLockRetained, true);
  }
});

// ===========================================================================
// Test 19 — W-Q22 (GAP-26): Cleanup timer/cancel failure & handle validation
// ===========================================================================
test('W-Q22: cleanup scheduler throw, cancel throw, and non-function cancel handle settle fail-closed with zero unhandled rejections', async () => {
  async function withUnhandledGuard(fn) {
    const unhandled = [];
    const onUnhandled = err => unhandled.push(String(err?.message ?? err));
    process.on('unhandledRejection', onUnhandled);
    try {
      await fn(unhandled);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  }

  // 19a: scheduler.at() throws on CLEANUP arm (call #2) via void enterCleanup(null)
  await withUnhandledGuard(async unhandled => {
    let armCalls = 0;
    let settled = false;
    let job;
    const broker = makeBrokerHarness({ openSuspended: async () => { job = makeCleanJob('tok-wq22-a'); return job; } });
    const scheduler = {
      at(deadline, cb) {
        armCalls += 1;
        if (armCalls === 2) throw new Error('SCHED_CLEANUP_BOOM');
        const entry = { deadline, cb, cancelled: false };
        return () => { entry.cancelled = true; };
      },
    };
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler, port: broker.port, request: { token: 'tok-wq22-a' },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT('tok-wq22-a'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'SCHED_CLEANUP_BOOM');
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });

  // 19b: cancel() returned by scheduler.at() throws during disarm() in CLEANUP
  await withUnhandledGuard(async unhandled => {
    let settled = false;
    let job;
    const broker = makeBrokerHarness({ openSuspended: async () => { job = makeCleanJob('tok-wq22-b'); return job; } });
    const scheduler = {
      at() {
        return () => { throw new Error('CANCEL_BOOM'); };
      },
    };
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler, port: broker.port, request: { token: 'tok-wq22-b' },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT('tok-wq22-b'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'CANCEL_BOOM');
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });

  // 19c: scheduler.at() returns non-function 123 at S2 (call #1) and at CLEANUP (call #2)
  await withUnhandledGuard(async unhandled => {
    let settled = false;
    const broker = makeBrokerHarness({ openSuspended: async () => makeCleanJob('tok-wq22-c1') });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: { at() { return 123; } }, port: broker.port, request: { token: 'tok-wq22-c1' },
    }).then(r => { settled = true; return r; });
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'SCHEDULER_CANCEL_INVALID');
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });

  await withUnhandledGuard(async unhandled => {
    let armCalls = 0;
    let settled = false;
    let job;
    const broker = makeBrokerHarness({ unkillable: true, openSuspended: async () => { job = makeCleanJob('tok-wq22-c2'); return job; } });
    const scheduler = {
      at() {
        armCalls += 1;
        return armCalls === 2 ? 123 : () => {};
      },
    };
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler, port: broker.port, request: { token: 'tok-wq22-c2' },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT('tok-wq22-c2'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'SCHEDULER_CANCEL_INVALID');
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, false);
    assert.equal(res.brokerStatusAtSettle, 'ALIVE');
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });
});

// ===========================================================================
// Test 20 — W-Q23 (GAP-27): Throwing property lookups & single-lookup semantics
// ===========================================================================
test('W-Q23: throwing property lookups on isBrokerAlive, killBroker, and terminateTree settle fail-closed with single lookup', async () => {
  async function withUnhandledGuard(fn) {
    const unhandled = [];
    const onUnhandled = err => unhandled.push(String(err?.message ?? err));
    process.on('unhandledRejection', onUnhandled);
    try {
      await fn(unhandled);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  }

  // 20a: throwing isBrokerAlive getter on otherwise clean run
  await withUnhandledGuard(async unhandled => {
    let killCalls = 0;
    let settled = false;
    const job = makeCleanJob('tok-wq23-a');
    const port = {
      verify: async () => true,
      openSuspended: async () => job,
      killBroker: () => { killCalls += 1; },
    };
    Object.defineProperty(port, 'isBrokerAlive', {
      get() { throw new Error('GET_ALIVE_BOOM'); },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port, request: { token: 'tok-wq23-a' },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT('tok-wq23-a'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'BROKER_LIVENESS_UNVERIFIED');
    assert.equal(res.brokerKillRequested, true);
    assert.equal(killCalls, 1);
    assert.equal(res.brokerStatusAtSettle, 'UNKNOWN');
    assert.equal(res.brokerAliveAtSettle, null);
    assert.equal(res.brokerTerminationVerified, false);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });

  // 20b: throwing killBroker getter on failed resume while broker remains alive
  await withUnhandledGuard(async unhandled => {
    let settled = false;
    const job = makeCleanJob('tok-wq23-b', { onResume: async () => false });
    const port = {
      verify: async () => true,
      openSuspended: async () => job,
      isBrokerAlive: () => true,
    };
    Object.defineProperty(port, 'killBroker', {
      get() { throw new Error('GET_KILL_BOOM'); },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port, request: { token: 'tok-wq23-b' },
    }).then(r => { settled = true; return r; });
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'RESUME_FAILED');
    assert.equal(res.brokerKillRequested, false);
    assert.equal(res.brokerKillFailed, true);
    assert.equal(res.brokerStatusAtSettle, 'ALIVE');
    assert.equal(res.brokerTerminationVerified, false);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });

  // 20c: throwing terminateTree getter on S5 rejection and on enterCleanup failure
  for (const [label, overrides, expectedReason] of [
    ['s5_reject', { jobFields: { limits: { ...EXPECTED_V6_LIMITS, killOnJobClose: false } } }, 'JOB_LIMITS_INVALID'],
    ['cleanup_fail', { onResume: async () => false }, 'RESUME_FAILED'],
  ]) {
    await withUnhandledGuard(async unhandled => {
      let settled = false;
      const token = `tok-wq23-c-${label}`;
      const job = makeCleanJob(token, overrides);
      Object.defineProperty(job, 'terminateTree', {
        get() { throw new Error('GET_TERM_BOOM'); },
      });
      const broker = makeBrokerHarness({ openSuspended: async () => job });
      const p = runUnifiedWatchdogLifecycle({
        armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port: broker.port, request: { token },
      }).then(r => { settled = true; return r; });
      await flush();
      await flush();
      assert.equal(unhandled.length, 0, label);
      assert.equal(settled, true, label);
      const res = await p;
      assert.equal(res.ok, false, label);
      assert.equal(res.reason, expectedReason, label);
      assert.equal(res.terminationRequested, false, label);
      assert.equal(res.brokerKillRequested, true, label);
      assert.equal(res.brokerTerminationVerified, true, label);
      assert.equal(res.studyLockRetained, true, label);
      assert.equal(res.eligibleForContinuation, false, label);
    });
  }

  // 20d: single-lookup proof (getter works on read #1 and throws on read #2)
  await withUnhandledGuard(async unhandled => {
    let reads = 0;
    let settled = false;
    const job = makeCleanJob('tok-wq23-d1');
    const port = {
      verify: async () => true,
      openSuspended: async () => job,
      killBroker: () => {},
    };
    Object.defineProperty(port, 'isBrokerAlive', {
      get() {
        reads += 1;
        if (reads === 1) return () => false;
        throw new Error('SECOND_ALIVE_READ');
      },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port, request: { token: 'tok-wq23-d1' },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT('tok-wq23-d1'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, true);
    assert.equal(reads, 1);
    assert.equal(res.brokerTerminationVerified, true);
  });

  await withUnhandledGuard(async unhandled => {
    let alive = true;
    let killReads = 0;
    let settled = false;
    const job = makeCleanJob('tok-wq23-d2', { onResume: async () => false });
    const port = {
      verify: async () => true,
      openSuspended: async () => job,
      isBrokerAlive: () => alive,
    };
    Object.defineProperty(port, 'killBroker', {
      get() {
        killReads += 1;
        if (killReads === 1) return () => { alive = false; };
        throw new Error('SECOND_KILL_READ');
      },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true, clock: makeFakeClock(1000), scheduler: makeFakeScheduler(), port, request: { token: 'tok-wq23-d2' },
    }).then(r => { settled = true; return r; });
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(killReads, 1);
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, true);
  });
});

// ===========================================================================
// Test 21 — W-Q24 (GAP-28): Hostile exception message lookup & conversion
// ===========================================================================
test('W-Q24: throwing message getter and unconvertible message settle safely across startup, cleanup, and final verify', async () => {
  async function withUnhandledGuard(fn) {
    const unhandled = [];
    const onUnhandled = err => unhandled.push(String(err?.message ?? err));
    process.on('unhandledRejection', onUnhandled);
    try {
      await fn(unhandled);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  }

  function makeHostileErrors() {
    const throwingGetter = {};
    Object.defineProperty(throwingGetter, 'message', {
      get() { throw new Error('MSG_GET_BOOM'); },
    });
    const nullProtoMsg = { message: Object.create(null) };
    const throwingToStringMsg = {
      message: {
        toString() { throw new Error('TOSTR_BOOM'); },
        valueOf() { throw new Error('VAL_BOOM'); },
      },
    };
    return [
      ['throwing_getter', throwingGetter],
      ['null_proto_msg', nullProtoMsg],
      ['throwing_toString_msg', throwingToStringMsg],
    ];
  }

  // 21a: Startup phase
  for (const [label, hostileErr] of makeHostileErrors()) {
    await withUnhandledGuard(async unhandled => {
      let settled = false;
      const broker = makeBrokerHarness({
        openSuspended: async () => { throw hostileErr; },
      });
      const p = runUnifiedWatchdogLifecycle({
        armBeforeBlocking: true,
        clock: makeFakeClock(1000),
        scheduler: makeFakeScheduler(),
        port: broker.port,
        request: { token: `tok-wq24-start-${label}` },
      }).then(r => { settled = true; return r; });
      await flush();
      await flush();
      assert.equal(unhandled.length, 0, label);
      assert.equal(settled, true, label);
      const res = await p;
      assert.equal(res.ok, false, label);
      assert.equal(res.reason, 'STARTUP_ERROR', label);
      assert.equal(res.brokerKillRequested, true, label);
      assert.equal(res.brokerTerminationVerified, true, label);
      assert.equal(res.studyLockRetained, true, label);
      assert.equal(res.eligibleForContinuation, false, label);
    });
  }

  // 21a unkillable broker reports brokerTerminationVerified: false
  await withUnhandledGuard(async unhandled => {
    const hostileErr = {};
    Object.defineProperty(hostileErr, 'message', { get() { throw new Error('MSG_GET_BOOM'); } });
    let settled = false;
    const broker = makeBrokerHarness({
      unkillable: true,
      openSuspended: async () => { throw hostileErr; },
    });
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: makeFakeClock(1000),
      scheduler: makeFakeScheduler(),
      port: broker.port,
      request: { token: 'tok-wq24-start-unkillable' },
    }).then(r => { settled = true; return r; });
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'STARTUP_ERROR');
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerTerminationVerified, false);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  });

  // 21b: Cleanup phase
  for (const [label, hostileErr] of makeHostileErrors()) {
    await withUnhandledGuard(async unhandled => {
      let settled = false;
      const token = `tok-wq24-clean-${label}`;
      const job = makeCleanJob(token);
      job.snapshot = async () => { throw hostileErr; };
      const broker = makeBrokerHarness({ openSuspended: async () => job });
      const p = runUnifiedWatchdogLifecycle({
        armBeforeBlocking: true,
        clock: makeFakeClock(1000),
        scheduler: makeFakeScheduler(),
        port: broker.port,
        request: { token },
      }).then(r => { settled = true; return r; });
      await flush();
      job.state.receive(VALID_EXIT(token));
      await flush();
      await flush();
      assert.equal(unhandled.length, 0, label);
      assert.equal(settled, true, label);
      const res = await p;
      assert.equal(res.ok, false, label);
      assert.equal(res.reason, 'CLEANUP_ERROR', label);
      assert.equal(res.terminationRequested, true, label);
      assert.equal(res.brokerKillRequested, true, label);
      assert.equal(res.brokerTerminationVerified, true, label);
      assert.equal(res.studyLockRetained, true, label);
      assert.equal(res.eligibleForContinuation, false, label);
    });
  }

  // 21c: Final verification phase (both broker already exited and broker still alive)
  for (const [label, hostileErr] of makeHostileErrors()) {
    for (const brokerAlreadyExited of [true, false]) {
      await withUnhandledGuard(async unhandled => {
        let armCalls = 0;
        let settled = false;
        const token = `tok-wq24-f1-${label}-${brokerAlreadyExited ? 'exited' : 'alive'}`;
        let job;
        const broker = makeBrokerHarness({
          openSuspended: async () => {
            job = makeCleanJob(token, brokerAlreadyExited ? { onCleanRelease: () => broker.markExited() } : {});
            return job;
          },
        });
        const scheduler = {
          at() {
            armCalls += 1;
            if (armCalls === 3) throw hostileErr;
            return () => {};
          },
        };
        const p = runUnifiedWatchdogLifecycle({
          armBeforeBlocking: true,
          clock: makeFakeClock(1000),
          scheduler,
          port: broker.port,
          request: { token },
        }).then(r => { settled = true; return r; });
        await flush();
        job.state.receive(VALID_EXIT(token));
        await flush();
        await flush();
        assert.equal(unhandled.length, 0, token);
        assert.equal(settled, true, token);
        const res = await p;
        assert.equal(res.ok, false, token);
        assert.equal(res.reason, 'FINAL_VERIFY_ERROR', token);
        assert.equal(res.brokerKillRequested, !brokerAlreadyExited, token);
        assert.equal(broker.getKillCalls(), brokerAlreadyExited ? 0 : 1, token);
        assert.equal(res.brokerTerminationVerified, true, token);
        assert.equal(res.studyLockRetained, true, token);
        assert.equal(res.eligibleForContinuation, false, token);
      });
    }
  }
});

// ===========================================================================
// Test 22 — W-Q25 (GAP-29): Conditional kill policy across all 3 liveness states
// ===========================================================================
test('W-Q25: skip killBroker on confirmed EXITED, request once for ALIVE or UNKNOWN, and verify termination', async () => {
  async function runF1Throw(portConfig, token) {
    let armCalls = 0;
    let job;
    const scheduler = {
      at() {
        armCalls += 1;
        if (armCalls === 3) throw new Error('F1_THROW');
        return () => {};
      },
    };
    const port = {
      verify: async () => true,
      openSuspended: async () => {
        job = makeCleanJob(token, portConfig.jobOverrides ?? {});
        return job;
      },
      ...portConfig.port,
    };
    let settled = false;
    const p = runUnifiedWatchdogLifecycle({
      armBeforeBlocking: true,
      clock: makeFakeClock(1000),
      scheduler,
      port,
      request: { token },
    }).then(r => { settled = true; return r; });
    await flush();
    job.state.receive(VALID_EXIT(token));
    await flush();
    await flush();
    assert.equal(settled, true, token);
    return p;
  }

  // 22a: EXITED — skip kill request entirely (killCalls === 0) and confirm exit
  {
    let alive = true;
    let killCalls = 0;
    const res = await runF1Throw(
      {
        jobOverrides: { onCleanRelease: () => { alive = false; } },
        port: {
          isBrokerAlive: () => alive,
          killBroker: () => { killCalls += 1; alive = false; },
        },
      },
      'tok-wq25-exited'
    );
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'F1_THROW');
    assert.equal(killCalls, 0);
    assert.equal(res.brokerKillRequested, false);
    assert.equal(res.brokerStatusAtSettle, 'EXITED');
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  }

  // 22b: ALIVE (killable) — request kill once and verify EXITED
  {
    let alive = true;
    let killCalls = 0;
    const res = await runF1Throw(
      {
        port: {
          isBrokerAlive: () => alive,
          killBroker: () => { killCalls += 1; alive = false; },
        },
      },
      'tok-wq25-alive-killable'
    );
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'F1_THROW');
    assert.equal(killCalls, 1);
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerStatusAtSettle, 'EXITED');
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  }

  // 22c: ALIVE (unkillable) — request kill at most once and report termination unverified
  {
    let killCalls = 0;
    const res = await runF1Throw(
      {
        port: {
          isBrokerAlive: () => true,
          killBroker: () => { killCalls += 1; },
        },
      },
      'tok-wq25-alive-unkillable'
    );
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'F1_THROW');
    assert.equal(killCalls, 1);
    assert.equal(res.brokerKillRequested, true);
    assert.equal(res.brokerStatusAtSettle, 'ALIVE');
    assert.equal(res.brokerTerminationVerified, false);
    assert.equal(res.studyLockRetained, true);
    assert.equal(res.eligibleForContinuation, false);
  }

  // 22d: UNKNOWN (undefined & throwing) — request kill once and report termination unverified
  for (const [label, fn] of [
    ['undefined', () => undefined],
    ['throws', () => { throw new Error('ALIVE_BOOM'); }],
  ]) {
    let killCalls = 0;
    const res = await runF1Throw(
      {
        port: {
          isBrokerAlive: fn,
          killBroker: () => { killCalls += 1; },
        },
      },
      `tok-wq25-unknown-${label}`
    );
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, 'F1_THROW', label);
    assert.equal(killCalls, 1, label);
    assert.equal(res.brokerKillRequested, true, label);
    assert.equal(res.brokerStatusAtSettle, 'UNKNOWN', label);
    assert.equal(res.brokerAliveAtSettle, null, label);
    assert.equal(res.brokerTerminationVerified, false, label);
    assert.equal(res.studyLockRetained, true, label);
    assert.equal(res.eligibleForContinuation, false, label);
  }
});
