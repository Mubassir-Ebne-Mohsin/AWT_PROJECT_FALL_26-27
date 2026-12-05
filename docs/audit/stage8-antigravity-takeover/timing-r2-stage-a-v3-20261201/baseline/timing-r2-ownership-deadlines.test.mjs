import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  OwnedHostSamplerR2,
  isVerifiedExitProofR2,
} from '../lib/timing-r2-host-sampler.mjs';

const stageAReceipt = JSON.parse(
  fs.readFileSync(new URL('../approval.timing-feasibility-r2.json', import.meta.url), 'utf8'),
);
const FAKE_HELPER_SHA = 'b'.repeat(64);
const BASE_ORIGIN = 1_000_000;

function makeControlledClock(initial = 100) {
  let nowMs = initial;
  const timers = new Map();
  let nextId = 0;
  return {
    now: () => nowMs,
    get current() {
      return nowMs;
    },
    get activeTimerCount() {
      return timers.size;
    },
    get activeTimers() {
      return [...timers.values()];
    },
    setTimer(fn, ms) {
      const id = ++nextId;
      timers.set(id, { id, fn, target: nowMs + Math.max(0, ms), delay: ms });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    advance(deltaMs) {
      nowMs += deltaMs;
      const due = [...timers.values()].filter((t) => t.target <= nowMs).sort((a, b) => a.target - b.target);
      for (const t of due) {
        if (timers.has(t.id)) {
          timers.delete(t.id);
          t.fn();
        }
      }
    },
    setTime(targetMs) {
      assert.ok(targetMs >= nowMs, 'fake clock cannot move backwards');
      this.advance(targetMs - nowMs);
    },
  };
}

const fullProof = (overrides = {}) => ({
  ok: true,
  exited: true,
  verified: true,
  rootExited: true,
  descendantsChecked: true,
  inBudget: true,
  remainingPids: [],
  ...overrides,
});

function createTestSampler(clock, startOwnedQuery, { role = 'common', generation = 'r2-test-1' } = {}) {
  return new OwnedHostSamplerR2({
    kind: 'synthetic',
    receipt: stageAReceipt,
    helperBinarySha256: FAKE_HELPER_SHA,
    now: clock.now,
    timeOrigin: BASE_ORIGIN,
    setTimer: (fn, ms) => clock.setTimer(fn, ms),
    clearTimer: (id) => clock.clearTimer(id),
    role,
    generation,
    dependencies: {
      synthetic: true,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      startOwnedQuery,
    },
  });
}

test('R1: strong exit-proof rejects Codex unverified counterexample and every individual missing/negative proof field', async () => {
  // Exact Codex counterexample: ok=false, verified=false, rootExited=false, descendantsChecked=false with exited=true/remainingPids=[]
  const codexBadProof = {
    ok: false,
    exited: true,
    verified: false,
    rootExited: false,
    descendantsChecked: false,
    inBudget: true,
    remainingPids: [],
  };
  assert.equal(isVerifiedExitProofR2(codexBadProof), false);

  // Every individual required affirmative field must fail closed when false or omitted
  for (const field of ['ok', 'exited', 'verified', 'rootExited', 'descendantsChecked', 'inBudget']) {
    assert.equal(isVerifiedExitProofR2(fullProof({ [field]: false })), false, `${field}=false must fail`);
    const omitted = fullProof();
    delete omitted[field];
    assert.equal(isVerifiedExitProofR2(omitted), false, `missing ${field} must fail`);
  }
  assert.equal(isVerifiedExitProofR2(fullProof({ remainingPids: [999] })), false);

  // End-to-end sample + close with Codex counterexample retains unresolved ownership & invalidates both
  const clock = makeControlledClock(100);
  const sampler = createTestSampler(clock, (spec, onChunk) => ({
    scopeId: 'r1-bad-proof-1',
    pid: 5101,
    treeBounded: true,
    preExecutionBound: true,
    survivesWorkerTermination: true,
    completion: Promise.resolve().then(() => {
      onChunk('stdout', 'Online\n');
      return { exitCode: 0 };
    }),
    terminateOwnedTree: async () => {},
    verifyExited: async () => codexBadProof,
  }));

  const sample = await sampler.sample({ tickOffsetMs: 0, preflight: true });
  assert.equal(sample.valid, false);
  assert.equal(sample.cleanupComplete, false);
  assert.ok(sample.reasons.includes('CLEANUP_INCOMPLETE'));

  const closed = await sampler.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + clock.current + 500 });
  assert.equal(closed.cleanupComplete, false);
  assert.deepEqual(closed.unresolvedScopeIds, ['r1-bad-proof-1']);
});

test('R2: rejects post-spawn-only handles (preExecutionBound=false / survivesWorkerTermination=false / identity mismatch) and runs quarantined rollback', async () => {
  const cases = [
    {
      name: 'Codex counterexample: preExecutionBound=false & survivesWorkerTermination=false',
      handlePatch: { preExecutionBound: false, survivesWorkerTermination: false },
      expectedReason: 'OWNED_QUERY_NOT_PRE_EXECUTION_BOUND',
    },
    {
      name: 'survivesWorkerTermination=false only',
      handlePatch: { preExecutionBound: true, survivesWorkerTermination: false },
      expectedReason: 'OWNED_QUERY_NOT_WORKER_SURVIVING',
    },
    {
      name: 'identity role mismatch',
      handlePatch: { preExecutionBound: true, survivesWorkerTermination: true, role: 'parent' },
      expectedReason: 'OWNED_QUERY_IDENTITY_MISMATCH',
    },
  ];

  for (const tc of cases) {
    const clock = makeControlledClock(100);
    const receivedTerminateOpts = [];
    const receivedVerifyOpts = [];
    const sampler = createTestSampler(clock, (spec, onChunk) => ({
      scopeId: 'r2-bad-handle',
      pid: 5201,
      treeBounded: true,
      ...tc.handlePatch,
      completion: Promise.resolve().then(() => {
        onChunk('stdout', 'Online\n');
        return { exitCode: 0 };
      }),
      terminateOwnedTree: async (opts) => {
        receivedTerminateOpts.push(opts);
      },
      verifyExited: async (opts) => {
        receivedVerifyOpts.push(opts);
        return fullProof();
      },
    }));

    const sample = await sampler.sample({ tickOffsetMs: 0, preflight: true });
    assert.equal(sample.valid, false, tc.name);
    assert.ok(sample.reasons.includes(tc.expectedReason), `${tc.name}: got ${sample.reasons}`);
    assert.equal(receivedTerminateOpts.length, 1, `${tc.name}: quarantined handle must undergo forced rollback`);
    assert.equal(receivedVerifyOpts.length, 1, `${tc.name}: quarantined handle must undergo exit verification`);
    assert.ok(receivedTerminateOpts[0] && typeof receivedTerminateOpts[0].deadlineAt === 'number');
    assert.ok(receivedVerifyOpts[0] && typeof receivedVerifyOpts[0].cleanupDeadlineEpochMs === 'number');

    const closed = await sampler.close();
    assert.equal(closed.cleanupComplete, false, `${tc.name}: quarantined contract fault must keep close non-clean`);
    assert.ok(closed.faults.includes('OWNED_QUERY_CONTRACT_QUARANTINED'));
  }

  // Invalid handle whose rollback fails remains permanently unresolved in close()
  const clock2 = makeControlledClock(100);
  const sampler2 = createTestSampler(clock2, () => ({
    scopeId: 'r2-unverified-quarantine',
    pid: 5209,
    treeBounded: true,
    preExecutionBound: false,
    survivesWorkerTermination: false,
    completion: new Promise(() => {}),
    terminateOwnedTree: async () => {},
    verifyExited: async () => fullProof({ verified: false, exited: false, remainingPids: [5209] }),
  }));
  const sample2 = await sampler2.sample({ tickOffsetMs: 0, preflight: true });
  assert.equal(sample2.valid, false);
  assert.equal(sample2.cleanupComplete, false);
  const closed2 = await sampler2.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + clock2.current + 100 });
  assert.equal(closed2.cleanupComplete, false);
  assert.ok(closed2.unresolvedScopeIds.some((id) => id.startsWith('r2-unverified-quarantine#quarantine-')));
});

test('R3: hung launch arms deadline timer immediately, times out at 5000ms, and quarantines late launch without clearing debt', async () => {
  const clock = makeControlledClock(1000);
  let resolveLaunch;
  let capturedLaunchOpts = null;
  const lateTerminateOpts = [];
  const lateVerifyOpts = [];

  const sampler = createTestSampler(clock, (spec, onChunk, launchOpts) => {
    capturedLaunchOpts = launchOpts;
    return new Promise((resolve) => {
      resolveLaunch = resolve;
    });
  });

  const samplePromise = sampler.sample({ tickOffsetMs: 0, preflight: true });
  await Promise.resolve();
  await Promise.resolve();

  // Launch MUST have an armed deadline timer BEFORE startOwnedQuery resolves!
  assert.ok(clock.activeTimerCount >= 1, 'Hung launch must arm a deadline timer immediately');
  assert.equal(sampler.unverifiedQueries, 1);
  assert.ok(capturedLaunchOpts && capturedLaunchOpts.deadlineAt === 6000);

  // Advance past 5000ms host-call deadline -> sample times out with HOST_LAUNCH_TIMEOUT
  clock.advance(5000);
  const sample = await samplePromise;
  assert.equal(sample.valid, false);
  assert.equal(sample.cleanupComplete, false);
  assert.ok(sample.reasons.includes('HOST_LAUNCH_TIMEOUT'));
  assert.equal(sampler.unverifiedQueries, 1);

  // Lock shared cleanup cutoff via close() with 400ms remaining
  const sharedCutoffEpoch = BASE_ORIGIN + clock.current + 400;
  const closed1 = await sampler.close({ cleanupDeadlineEpochMs: sharedCutoffEpoch });
  assert.equal(closed1.cleanupComplete, false);
  assert.equal(closed1.unverifiedQueries, 1);

  // Now hung launch resolves LATE (within the 400ms shared cutoff): must be quarantined & verified using shared cutoff
  resolveLaunch({
    scopeId: 'late-launched-scope',
    pid: 5301,
    treeBounded: true,
    preExecutionBound: true,
    survivesWorkerTermination: true,
    completion: new Promise(() => {}),
    terminateOwnedTree: async (opts) => lateTerminateOpts.push(opts),
    verifyExited: async (opts) => {
      lateVerifyOpts.push(opts);
      return fullProof();
    },
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(lateTerminateOpts.length, 1);
  assert.equal(lateVerifyOpts.length, 1);
  assert.equal(lateTerminateOpts[0].cleanupDeadlineEpochMs, sharedCutoffEpoch);
  assert.equal(lateVerifyOpts[0].cleanupDeadlineEpochMs, sharedCutoffEpoch);

  // Idempotent second close with a LATER deadline MUST NOT extend cutoff or clear LATE_LAUNCH_RESOLVED fault
  const closed2 = await sampler.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + clock.current + 50000 });
  assert.equal(closed2.effectiveDeadline, closed1.effectiveDeadline);
  assert.equal(closed2.cleanupDeadlineEpochMs, sharedCutoffEpoch);
  assert.equal(closed2.cleanupComplete, false);
  assert.ok(closed2.faults.includes('LATE_LAUNCH_RESOLVED'));
});

test('R3: single sample deadline does not reset after slow launch, and stop-during-launch aborts immediately', async () => {
  // Part A: Launch takes 4200ms -> completion timeout MUST fire at callStart + 5000ms (800ms later, NOT 5000ms later)
  const clockA = makeControlledClock(1000);
  let resolveLaunchA;
  const samplerA = createTestSampler(clockA, () => new Promise((r) => (resolveLaunchA = r)));
  const pA = samplerA.sample({ tickOffsetMs: 0, preflight: true });
  await Promise.resolve();
  clockA.advance(4200); // now = 5200
  resolveLaunchA({
    scopeId: 'slow-launch-scope',
    pid: 5401,
    treeBounded: true,
    preExecutionBound: true,
    survivesWorkerTermination: true,
    completion: new Promise(() => {}), // hangs
    terminateOwnedTree: async () => {},
    verifyExited: async () => fullProof(),
  });
  await new Promise((r) => setImmediate(r));
  // Advance 800ms to reach 6000ms (original callStart 1000 + 5000) -> MUST timeout now!
  clockA.advance(800);
  const sA = await pA;
  assert.equal(sA.valid, false);
  assert.ok(sA.reasons.includes('HOST_QUERY_TIMEOUT'));
  assert.equal(sA.queryCompletedAt, 6000);

  // Part B: close() during hung launch aborts launch immediately without waiting 5000ms
  const clockB = makeControlledClock(2000);
  const samplerB = createTestSampler(clockB, () => new Promise(() => {}));
  const pB = samplerB.sample({ tickOffsetMs: 0, preflight: true });
  await Promise.resolve();
  const closePromiseB = samplerB.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + 2500 });
  const [sB, cB] = await Promise.all([pB, closePromiseB]);
  assert.equal(sB.valid, false);
  assert.ok(sB.reasons.includes('SAMPLER_CLOSED'));
  assert.equal(cB.cleanupComplete, false);
  assert.equal(cB.unverifiedQueries, 1);
  assert.equal(cB.effectiveDeadline, 2500);
});

test('R3: shared cleanup cutoff propagation, expired-before-receipt close, late proof rejection, and near-cutoff multiple scopes', async () => {
  // 1. Expired-before-receipt close refuses to invoke terminate/verify and keeps scope unresolved
  const clock1 = makeControlledClock(5000);
  let termCalls1 = 0;
  let verifyCalls1 = 0;
  const sampler1 = createTestSampler(clock1, () => ({
    scopeId: 'expired-close-scope',
    pid: 5501,
    treeBounded: true,
    preExecutionBound: true,
    survivesWorkerTermination: true,
    completion: new Promise(() => {}),
    terminateOwnedTree: async () => {
      termCalls1++;
    },
    verifyExited: async () => {
      verifyCalls1++;
      return fullProof();
    },
  }));
  const p1 = sampler1.sample({ tickOffsetMs: 0, preflight: true });
  await new Promise((r) => setImmediate(r));
  const c1 = await sampler1.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + 4900 });
  await p1;
  assert.equal(c1.expiredBeforeReceipt, true);
  assert.equal(c1.timedOut, true);
  assert.equal(c1.cleanupComplete, false);
  assert.equal(termCalls1, 0, 'Expired-before-receipt close must not start new terminate calls');
  assert.equal(verifyCalls1, 0, 'Expired-before-receipt close must not start new verify calls');
  assert.deepEqual(c1.unresolvedScopeIds, ['expired-close-scope']);

  // 2. Late proof arriving at/after cutoff is rejected as STALE_EXIT_PROOF and retains ownership
  const clock2 = makeControlledClock(1000);
  const sampler2 = createTestSampler(clock2, () => ({
    scopeId: 'late-proof-scope',
    pid: 5502,
    treeBounded: true,
    preExecutionBound: true,
    survivesWorkerTermination: true,
    completion: new Promise(() => {}),
    terminateOwnedTree: async (opts) => {
      assert.equal(opts.deadlineAt, 1200);
    },
    verifyExited: async (opts) => {
      assert.equal(opts.deadlineAt, 1200);
      clock2.advance(250); // crosses cutoff 1200 -> 1250 before returning proof!
      return fullProof({ verifiedAt: 1250 });
    },
  }));
  const p2 = sampler2.sample({ tickOffsetMs: 0, preflight: true });
  await new Promise((r) => setImmediate(r));
  const c2 = await sampler2.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + 1200 });
  await p2;
  assert.equal(c2.cleanupComplete, false);
  assert.deepEqual(c2.unresolvedScopeIds, ['late-proof-scope']);
  assert.ok(c2.faults.includes('STALE_EXIT_PROOF'));

  // 3. Near-cutoff multiple scopes: scope 1 consumes shared budget, scope 2 cannot start after cutoff
  const clock3 = makeControlledClock(1000);
  const sampler3 = createTestSampler(clock3, () => ({
    scopeId: 'unused',
    pid: 5503,
    treeBounded: true,
    preExecutionBound: true,
    survivesWorkerTermination: true,
    completion: Promise.resolve({ exitCode: 0 }),
    terminateOwnedTree: async () => {},
    verifyExited: async () => fullProof(),
  }));
  const seenOptsScope1 = [];
  let scope2Touched = false;
  sampler3.scopes.set('multi-scope-1', {
    scopeId: 'multi-scope-1',
    pid: 5511,
    terminateOwnedTree: async (opts) => {
      seenOptsScope1.push(opts);
      clock3.advance(180);
    },
    verifyExited: async (opts) => {
      seenOptsScope1.push(opts);
      clock3.advance(40); // total 220ms > 200ms shared budget
      return fullProof();
    },
  });
  sampler3.scopes.set('multi-scope-2', {
    scopeId: 'multi-scope-2',
    pid: 5512,
    terminateOwnedTree: async () => {
      scope2Touched = true;
    },
    verifyExited: async () => {
      scope2Touched = true;
      return fullProof();
    },
  });
  const c3 = await sampler3.close({ cleanupDeadlineEpochMs: BASE_ORIGIN + 1200 });
  assert.equal(c3.cleanupComplete, false);
  assert.equal(c3.timedOut, true);
  assert.equal(scope2Touched, false, 'Second scope must not run after shared cutoff expires');
  assert.equal(seenOptsScope1[0].deadlineAt, 1200);
  assert.ok(c3.unresolvedScopeIds.includes('multi-scope-2'));
});
