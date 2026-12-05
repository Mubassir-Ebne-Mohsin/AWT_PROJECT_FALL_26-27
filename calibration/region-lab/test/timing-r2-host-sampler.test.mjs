import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  OwnedHostSamplerR2,
  SUBPHASE_SEMANTICS_R2,
  checkSubPhaseMonotonicityR2,
  powerStatusQuerySpecR2,
} from '../lib/timing-r2-host-sampler.mjs';

const stageAReceipt = JSON.parse(
  fs.readFileSync(new URL('../approval.timing-feasibility-r2.json', import.meta.url), 'utf8'),
);
const FAKE_HELPER_SHA = 'a'.repeat(64);
const VERIFIED_EXIT_PROOF = Object.freeze({
  ok: true,
  exited: true,
  verified: true,
  rootExited: true,
  descendantsChecked: true,
  inBudget: true,
  remainingPids: [],
});

function makeFakeTimers() {
  const timers = new Map();
  let seq = 0;
  return {
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    fireAll() {
      for (const [id, entry] of [...timers.entries()]) {
        timers.delete(id);
        entry.fn();
      }
    },
  };
}

function makeSampler({
  availableMiB = 3072,
  logicalCpus = 12,
  queryBehavior,
  stepClockMs = 2,
} = {}) {
  let t = 100;
  const now = () => {
    t += stepClockMs;
    return t;
  };
  let scopeSeq = 0;
  const fakeTimers = makeFakeTimers();
  const seenSpecs = [];
  const sampler = new OwnedHostSamplerR2({
    kind: 'synthetic',
    receipt: stageAReceipt,
    helperBinarySha256: FAKE_HELPER_SHA,
    now,
    setTimer: fakeTimers.setTimer,
    clearTimer: fakeTimers.clearTimer,
    dependencies: {
      synthetic: true,
      readMemory: () => ({ availableMiB, logicalCpus }),
      startOwnedQuery: (spec, onChunk) => {
        seenSpecs.push(spec);
        const scopeId = `r2-scope-${++scopeSeq}`;
        return queryBehavior({ scopeId, pid: 4000 + scopeSeq, spec, onChunk, fakeTimers, advanceClock: (ms) => (t += ms) });
      },
    },
  });
  return { sampler, seenSpecs, fakeTimers };
}

test('powerStatusQuerySpecR2 uses fixed zero-arg profile and never invokes PowerShell', () => {
  const spec = powerStatusQuerySpecR2({ helperBinarySha256: FAKE_HELPER_SHA });
  assert.equal(spec.profile, 'power_status_v2_exact');
  assert.deepEqual(spec.args, []);
  assert.equal(spec.helperBinarySha256, FAKE_HELPER_SHA);
  assert.equal(spec.maxOutputBytes, 1024);
  assert.equal(spec.timeoutMs, 5000);
  assert.equal(JSON.stringify(spec).toLowerCase().includes('powershell'), false);
  assert.throws(() => powerStatusQuerySpecR2({ helperBinarySha256: 'bad' }), /TIMING_R2_HELPER_SHA256_REQUIRED/);
});

test('OwnedHostSamplerR2 clean Online lifecycle records strictly monotonic sub-phase timestamps', async () => {
  const { sampler, seenSpecs } = makeSampler({
    queryBehavior: ({ scopeId, pid, onChunk }) => ({
      scopeId,
      pid,
      treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
      completion: Promise.resolve().then(() => {
        onChunk('stdout', 'Online\n');
        return { exitCode: 0 };
      }),
      terminateOwnedTree: async () => {},
      verifyExited: async () => ({ ...VERIFIED_EXIT_PROOF }),
    }),
  });

  const pre = await sampler.sample({ tickOffsetMs: 0, preflight: true });
  assert.equal(pre.valid, true);
  assert.equal(pre.acPower, true);
  assert.equal(pre.cleanupComplete, true);
  assert.equal(pre.powerUnverified, false);
  assert.equal(pre.clockDomain, 'worker_monotonic_ms');
  assert.ok(SUBPHASE_SEMANTICS_R2.brokerResumeAckAt.includes('NOT a child API-start timestamp'));
  assert.equal(checkSubPhaseMonotonicityR2(pre), true);
  assert.ok(pre.callStart <= pre.memoryCapturedAt);
  assert.ok(pre.memoryCapturedAt <= pre.queryLaunchRequestedAt);
  assert.ok(pre.queryLaunchRequestedAt <= pre.brokerResumeAckAt);
  assert.ok(pre.brokerResumeAckAt <= pre.queryCompletedAt);
  assert.ok(pre.queryCompletedAt <= pre.cleanupCompletedAt);
  assert.ok(pre.cleanupCompletedAt <= pre.callEnd);
  assert.equal(seenSpecs[0].profile, 'power_status_v2_exact');

  const tick1 = await sampler.sample({ tickOffsetMs: 1000, preflight: false });
  assert.equal(tick1.valid, true);
  assert.equal(tick1.acPower, true);
  assert.equal(checkSubPhaseMonotonicityR2(tick1), true);

  const closed = await sampler.close();
  assert.equal(closed.cleanupComplete, true);
  assert.deepEqual(closed.unresolvedScopeIds, []);
});

test('OwnedHostSamplerR2 enforces strict fail-closed handling on stderr, malformed stdout, non-zero exit, and >1024B', async () => {
  const cases = [
    {
      name: 'non-empty stderr on exit 0',
      chunks: [
        ['stdout', 'Online\n'],
        ['stderr', 'unexpected warning\n'],
      ],
      exitCode: 0,
      expectedReason: 'HOST_QUERY_NONEMPTY_STDERR',
    },
    {
      name: 'malformed stdout token',
      chunks: [['stdout', 'online\n']],
      exitCode: 0,
      expectedReason: 'HOST_QUERY_OUTPUT_INVALID',
    },
    {
      name: 'non-zero exit code from Win32 API failure',
      chunks: [['stderr', 'ERROR:GET_SYSTEM_POWER_STATUS:5\n']],
      exitCode: 1,
      expectedReason: 'HOST_QUERY_FAILED',
    },
    {
      name: 'output exceeds 1024B budget',
      chunks: [['stdout', 'X'.repeat(1025)]],
      exitCode: 0,
      expectedReason: 'QUERY_OUTPUT_BUDGET',
    },
  ];

  for (const tc of cases) {
    let terminated = false;
    const { sampler } = makeSampler({
      queryBehavior: ({ scopeId, pid, onChunk }) => ({
        scopeId,
        pid,
        treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
        completion: Promise.resolve().then(() => {
          for (const [stream, data] of tc.chunks) onChunk(stream, data);
          return { exitCode: tc.exitCode };
        }),
        terminateOwnedTree: async () => {
          terminated = true;
        },
        verifyExited: async () => ({ ...VERIFIED_EXIT_PROOF }),
      }),
    });
    const sample = await sampler.sample({ tickOffsetMs: 0, preflight: true });
    assert.equal(sample.valid, false, tc.name);
    assert.ok(sample.reasons.includes(tc.expectedReason), `${tc.name}: got ${sample.reasons}`);
    assert.equal(terminated, true, `${tc.name}: forced termination expected on failed query`);
  }
});

test('OwnedHostSamplerR2 preserves R1 unknown-power policy and rejects Offline & unverified exit proof', async () => {
  // 1. Preflight Online -> Tick 1000 Unknown must fail
  let call = 0;
  const s1 = makeSampler({
    queryBehavior: ({ scopeId, pid, onChunk }) => ({
      scopeId,
      pid,
      treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
      completion: Promise.resolve().then(() => {
        onChunk('stdout', ++call === 1 ? 'Online\n' : 'Unknown\n');
        return { exitCode: 0 };
      }),
      terminateOwnedTree: async () => {},
      verifyExited: async () => ({ ...VERIFIED_EXIT_PROOF }),
    }),
  });
  assert.equal((await s1.sampler.sample({ tickOffsetMs: 0, preflight: true })).valid, true);
  const t1 = await s1.sampler.sample({ tickOffsetMs: 1000, preflight: false });
  assert.equal(t1.valid, false);
  assert.ok(t1.reasons.includes('power'));

  // 2. Preflight Unknown -> Tick 1000 Unknown allowed with powerUnverified=true; Tick 2000 Offline fails
  let c2 = 0;
  const s2 = makeSampler({
    queryBehavior: ({ scopeId, pid, onChunk }) => ({
      scopeId,
      pid,
      treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
      completion: Promise.resolve().then(() => {
        const tok = ++c2 <= 2 ? 'Unknown\n' : 'Offline\n';
        onChunk('stdout', tok);
        return { exitCode: 0 };
      }),
      terminateOwnedTree: async () => {},
      verifyExited: async () => ({ ...VERIFIED_EXIT_PROOF }),
    }),
  });
  const preU = await s2.sampler.sample({ tickOffsetMs: 0, preflight: true });
  assert.equal(preU.valid, true);
  assert.equal(preU.powerUnverified, true);
  const tickU = await s2.sampler.sample({ tickOffsetMs: 1000, preflight: false });
  assert.equal(tickU.valid, true);
  assert.equal(tickU.powerUnverified, true);
  const tickOff = await s2.sampler.sample({ tickOffsetMs: 2000, preflight: false });
  assert.equal(tickOff.valid, false);
  assert.ok(tickOff.reasons.includes('power'));

  // 3. Unverified exit proof (remainingPids non-empty) fails closed and retains unresolved scope
  const s3 = makeSampler({
    queryBehavior: ({ scopeId, pid, onChunk }) => ({
      scopeId,
      pid,
      treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
      completion: Promise.resolve().then(() => {
        onChunk('stdout', 'Online\n');
        return { exitCode: 0 };
      }),
      terminateOwnedTree: async () => {},
      verifyExited: async () => ({ exited: false, remainingPids: [pid], inBudget: true }),
    }),
  });
  const unverified = await s3.sampler.sample({ tickOffsetMs: 0, preflight: true });
  assert.equal(unverified.valid, false);
  assert.equal(unverified.cleanupComplete, false);
  assert.ok(unverified.reasons.includes('CLEANUP_INCOMPLETE'));
  const closed3 = await s3.sampler.close();
  assert.equal(closed3.cleanupComplete, false);
  assert.equal(closed3.unresolvedScopeIds.length, 1);
});

test('OwnedHostSamplerR2 fails closed on stale memory (>2000ms) and rejects non-monotonic sub-phase check', async () => {
  const { sampler } = makeSampler({
    queryBehavior: ({ scopeId, pid, onChunk, advanceClock }) => ({
      scopeId,
      pid,
      treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
      completion: Promise.resolve().then(() => {
        advanceClock(2050);
        onChunk('stdout', 'Online\n');
        return { exitCode: 0 };
      }),
      terminateOwnedTree: async () => {},
      verifyExited: async () => ({ ...VERIFIED_EXIT_PROOF }),
    }),
  });
  const stale = await sampler.sample({ tickOffsetMs: 0, preflight: true });
  assert.equal(stale.valid, false);
  assert.ok(stale.reasons.includes('STALE_MEMORY'));

  // Direct sub-phase monotonicity checker catches inverted sub-phase timestamps
  assert.equal(
    checkSubPhaseMonotonicityR2({
      callStart: 10,
      memoryCapturedAt: 12,
      queryLaunchRequestedAt: 15,
      brokerResumeAckAt: 14,
      queryCompletedAt: 20,
      cleanupCompletedAt: 22,
      callEnd: 24,
    }),
    false,
  );
});

test('OwnedHostSamplerR2 preserves actual start/progress snapshot and ledger entry for in-flight overlap', async () => {
  let releasePending;
  const pending = new Promise((r) => (releasePending = r));
  let call = 0;
  const { sampler } = makeSampler({
    queryBehavior: ({ scopeId, pid, onChunk }) => {
      call++;
      return {
        scopeId,
        pid,
        treeBounded: true,
      preExecutionBound: true,
      survivesWorkerTermination: true,
      role: 'common',
      generation: 'r2-resource-1',
      containerId: `job-${scopeId}`,
      identityToken: `tok-${scopeId}`,
        completion:
          call === 1
            ? Promise.resolve().then(() => {
                onChunk('stdout', 'Online\n');
                return { exitCode: 0 };
              })
            : pending.then(() => {
                onChunk('stdout', 'Online\n');
                return { exitCode: 0 };
              }),
        terminateOwnedTree: async () => {
          releasePending();
        },
        verifyExited: async () => ({ ...VERIFIED_EXIT_PROOF }),
      };
    },
  });

  await sampler.sample({ tickOffsetMs: 0, preflight: true });
  const inFlightPromise = sampler.sample({ tickOffsetMs: 1000, preflight: false });
  await new Promise((r) => setImmediate(r));

  const snap = sampler.getInFlightSnapshot();
  assert.ok(snap, 'Expected live in-flight snapshot before overlap');
  assert.equal(snap.tickOffsetMs, 1000);
  assert.equal(snap.clockDomain, 'worker_monotonic_ms');
  assert.ok(typeof snap.callStart === 'number' && snap.callStart > 0);
  assert.ok(typeof snap.memoryCapturedAt === 'number' && snap.memoryCapturedAt >= snap.callStart);
  assert.ok(typeof snap.brokerResumeAckAt === 'number' && snap.brokerResumeAckAt >= snap.queryLaunchRequestedAt);

  // Overlapping tick 2000 fails with SAMPLER_OVERLAP and records inFlightSnapshot in trace ledger
  assert.throws(() => sampler.sample({ tickOffsetMs: 2000, preflight: false }), /TIMING_R2_SAMPLER_OVERLAP/);
  const skippedRecord = sampler.ledger.records.find((r) => r.type === 'skipped-tick');
  assert.ok(skippedRecord?.inFlightSnapshot, 'Skipped-tick ledger record must preserve in-flight start snapshot');
  assert.equal(skippedRecord.inFlightSnapshot.tickOffsetMs, 1000);
  assert.equal(skippedRecord.inFlightSnapshot.callStart, snap.callStart);

  releasePending();
  const completedAfterOverlap = await inFlightPromise;
  assert.equal(completedAfterOverlap.valid, false);
  assert.ok(completedAfterOverlap.reasons.includes('SAMPLER_OVERLAP'));
  assert.equal(sampler.getInFlightSnapshot(), null);
});
