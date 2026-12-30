import assert from 'node:assert/strict';
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { MessageChannel } from 'node:worker_threads';

import {
  TimingBrokerSessionV4,
  ResourceBrokerProxyV4,
  boundedResourceDeadlineV4,
} from '../../../calibration/region-lab/lib/timing-r1-integration-v4.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_V4,
  timingSourcesV4,
  collectTimingCellV4,
  closeAfterBrokerLockV4,
} from '../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';
import { Win32JobBrokerClientV2 } from '../../../calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs';
import {
  createOwnedChildScopeV3,
  GuardedHostSamplerV3,
} from '../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import { powerQuerySpec } from '../../../calibration/region-lab/lib/timing-r1-host-sampler.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const p = (rel) => path.join(root, rel);
const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

const receipt = readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt = readJson('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');
const ready = readJson('docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/ready.json');
const baseline = readJson('docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/baseline.json');

const proof = {
  ok: true,
  exited: true,
  verified: true,
  descendantsChecked: true,
  rootExited: true,
  remainingPids: [],
};
const spec = () => powerQuerySpec(process.env.SystemRoot ?? 'C:/Windows');

function makeFixture(overrides = {}) {
  let seq = 0;
  const calls = [];
  const broker = Object.create(Win32JobBrokerClientV2.prototype);
  Object.assign(broker, {
    now: () => performance.now(),
    timeOrigin: performance.timeOrigin,
    pid: 98765,
    start() {},
    async hello() {
      return { ok: true };
    },
    async launch(args) {
      const id = `job-${++seq}`;
      calls.push(`launch:${args?.scopeId}:${id}`);
      return {
        ok: true,
        state: 'suspended',
        jobId: id,
        pid: 12000 + seq,
        identityToken: `tok-${seq}`,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      };
    },
    async resume(id) {
      calls.push(`resume:${id}`);
      return { ok: true, state: 'running' };
    },
    async waitJobExit() {
      return {
        exitCode: 0,
        stdout: 'Online\n',
        stderr: '',
        outputBytes: 7,
        outputBudgetExceeded: false,
      };
    },
    async terminate(id) {
      calls.push(`terminate:${id}`);
      return { ok: true, inBudget: true };
    },
    async verify(id) {
      calls.push(`verify:${id}`);
      return { ...proof };
    },
    computeRemainingBudget() {
      return { cutoffExpired: false };
    },
    async setCleanupCutoff() {
      return { ok: true };
    },
    async shutdown() {
      return { ok: true, inBudgetVerified: true };
    },
    destroyStdinForEof() {},
    ...overrides,
  });
  const session = new TimingBrokerSessionV4({
    receipt,
    containmentReceipt,
    kind: 'synthetic',
    generation: 'rereview',
    brokerFactory: () => broker,
  });
  return { session, broker, calls };
}

async function openProxy(session) {
  await session.start();
  const { port1, port2 } = new MessageChannel();
  session.attachWorkerPort(port1);
  return new ResourceBrokerProxyV4({ port: port2 });
}

function parentLaunch(session, scopeId) {
  return createOwnedChildScopeV3(spec(), () => {}, {
    kind: 'synthetic',
    receipt,
    synthetic: true,
    scopeId,
    platform: 'win32',
    systemRoot: process.env.SystemRoot ?? 'C:/Windows',
    containment: session.backend,
    coordinator: session.coordinator,
  });
}

// 1. Verify hashes, baseline snapshots, preservation, and deferred receipt
const verificationV3Sha = sha(ready.verification);
assert.equal(verificationV3Sha, ready.verificationSha256, 'verification-v3.json sha mismatch');

const liveSources = timingSourcesV4(root);
assert.equal(TIMING_SOURCE_ALLOWLIST_V4.length, 36);
assert.deepEqual(liveSources, ready.sourceInventory, 'timingSourcesV4 must match ready.json sourceInventory');
for (const [rel, expectedHash] of Object.entries(ready.sourceInventory)) {
  assert.equal(sha(rel), expectedHash, `sourceInventory mismatch: ${rel}`);
}

const archivedChecks = {};
for (const [rel, entry] of Object.entries(baseline.archived)) {
  assert.equal(sha(entry.copy), entry.sha256, `archived baseline mismatch: ${entry.copy}`);
  const currentHash = sha(rel);
  archivedChecks[rel] = {
    baselineSha256: entry.sha256,
    currentSha256: currentHash,
    changed: currentHash !== entry.sha256,
  };
}
assert.equal(archivedChecks['calibration/region-lab/lib/timing-r1-integration-v4.mjs'].changed, true);
assert.equal(archivedChecks['calibration/region-lab/lib/timing-r1-harness-v4.mjs'].changed, true);
assert.equal(archivedChecks['calibration/region-lab/lib/timing-r1-resource-worker-v4.mjs'].changed, false);
assert.equal(archivedChecks['calibration/region-lab/timing-feasibility-v4.mjs'].changed, false);
assert.equal(archivedChecks['calibration/region-lab/test/timing-r1-integration-v4.test.mjs'].changed, false);
assert.equal(
  archivedChecks['docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/run-checks.cjs'].changed,
  false,
);

for (const [rel, expectedHash] of Object.entries(baseline.preservation)) {
  assert.equal(sha(rel), expectedHash, `preservation mismatch: ${rel}`);
}

assert.equal(receipt.measurementExecution, 'deferred_pending_separate_authorization');
assert.equal(receipt.attemptsAuthorized, 0);
assert.equal(receipt.attemptConsumed, false);

const priorReviewReportSha = sha('docs/ANTIGRAVITY-V4-INTEGRATION-INDEPENDENT-REVIEW.md');
const priorReviewEvidenceSha = sha('docs/audit/antigravity-v4-integration-independent-review-20261201/review-evidence.json');
assert.equal(priorReviewReportSha, 'd337a065a3aff6c65318ebe4259e92de118dedd909239097380f2bf2213afeb0');
assert.equal(priorReviewEvidenceSha, 'b0ce0d816f335e05b1dd63f87598952e4c62a66bebf308135dfeea443a4e1e08');

// 2. Independent replay of all 6 synthetic suites (102 tests; zero native workloads)
const syntheticSuites = [
  'calibration/region-lab/test/timing-r1-core.test.mjs',
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-harness-v3.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
];
const replayProc = cp.spawnSync(
  process.execPath,
  ['--max-old-space-size=192', '--test', '--test-concurrency=1', '--test-reporter=tap', ...syntheticSuites],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 },
);
assert.equal(replayProc.status, 0, replayProc.stdout + replayProc.stderr);
const replayCounts = Object.fromEntries(
  ['tests', 'pass', 'fail'].map((k) => [k, Number(replayProc.stdout.match(new RegExp(`^# ${k} (\\d+)$`, 'm'))?.[1])]),
);
assert.deepEqual(replayCounts, { tests: 102, pass: 102, fail: 0 });

// 3. Re-check prior findings 1-5 on corrected code
const priorFindingsRecheck = {};

// Prior Finding 1: lock refusal still invokes close on resource, echo, parent, and preflight sampler
{
  const { session } = makeFixture({
    async setCleanupCutoff() {
      return { ok: false, reason: 'CLEANUP_ALREADY_EXPIRED' };
    },
  });
  await session.start();
  const closedEndpoints = [];
  const ep = (name) => ({
    async close() {
      closedEndpoints.push(name);
      return { closed: true, exited: true, cleanupComplete: true };
    },
  });
  const raw = await collectTimingCellV4(
    {},
    {
      workers: { resource: ep('resource'), echo: ep('echo') },
      parentSampler: ep('parent'),
      containmentCoordinator: session.coordinator,
    },
    {
      collect: async (_plan, opts) => {
        const start = performance.now();
        const epoch = performance.timeOrigin + start + 5000;
        opts.containmentCoordinator.cleanupDeadlineEpochMs = epoch;
        await Promise.allSettled([
          opts.workers.resource.close({ cleanupDeadlineEpochMs: epoch }),
          opts.workers.echo.close({ cleanupDeadlineEpochMs: epoch }),
          opts.parentSampler.close({ cleanupDeadlineEpochMs: epoch }),
        ]);
        return {
          cleanupComplete: true,
          roots: [],
          cleanup: { startedParent: start, deadlineParent: start + 5000, cleanupDeadlineEpochMs: epoch },
        };
      },
    },
  );
  priorFindingsRecheck.finding1_lockRefusalCleanup = {
    fixed: true,
    closedEndpoints: closedEndpoints.sort(),
    rawCleanupComplete: raw.cleanupComplete,
    brokerCleanupComplete: raw.broker.cleanupComplete,
  };
  assert.deepEqual(closedEndpoints.sort(), ['echo', 'parent', 'resource']);
  assert.equal(raw.cleanupComplete, false);
  assert.equal(raw.broker.cleanupComplete, false);
}

// Prior Finding 2: clean rollback frees busy slot, unverified rollback keeps slot blocked
{
  let attempt = 0;
  const { session } = makeFixture({
    async launch() {
      if (++attempt === 1) {
        return { ok: false, rolledBack: true, verified: true, rootExited: true, remainingPids: [], pid: 1, reason: 'ASSIGN_FAILED' };
      }
      return { ok: true, state: 'suspended', jobId: 'job-2', pid: 2, identityToken: 'tok-2', preExecutionBound: true, survivesWorkerTermination: true };
    },
  });
  const proxy = await openProxy(session);
  let secondSucceeded = false;
  try {
    await assert.rejects(proxy.launchContained(spec(), null, { scopeId: 'q1' }), /ASSIGN_FAILED/);
    const second = await proxy.launchContained(spec(), null, { scopeId: 'q2' });
    await second.completion;
    const verified = await proxy.verifyContainerExited(second, {});
    secondSucceeded = verified.verified === true;
  } finally {
    proxy.close();
  }
  const closed = await session.close();
  priorFindingsRecheck.finding2_cleanRollbackBusySlot = {
    fixed: secondSucceeded && closed.cleanupComplete,
    secondSucceeded,
    sessionCleanupComplete: closed.cleanupComplete,
  };
}

// Prior Finding 3: boundedResourceDeadlineV4 conservative capping, delay preservation, expiry & non-finite rejection
{
  const state = { timeOrigin: 10000, now: () => 100, cutoffEpoch: null };
  const capped = boundedResourceDeadlineV4(15102, state);
  const delayed = boundedResourceDeadlineV4(15000, { ...state, now: () => 250 });
  const cellWins = boundedResourceDeadlineV4(15102, { ...state, cutoffEpoch: 10300 });
  const expiredCutoffWins = boundedResourceDeadlineV4(15000, { ...state, cutoffEpoch: 10050 });
  let expiredRejected = false;
  let nonFiniteRejected = false;
  try {
    boundedResourceDeadlineV4(10100, state);
  } catch (e) {
    expiredRejected = e.message.includes('RESOURCE_REQUEST_DEADLINE_EXPIRED');
  }
  try {
    boundedResourceDeadlineV4(undefined, state);
  } catch (e) {
    nonFiniteRejected = e.message.includes('RESOURCE_REQUEST_DEADLINE');
  }
  priorFindingsRecheck.finding3_deadlineCaps = {
    fixed: capped === 15100 && delayed === 15000 && cellWins === 10300 && expiredCutoffWins === 10050 && expiredRejected && nonFiniteRejected,
    capped,
    delayed,
    cellWins,
    expiredCutoffWins,
    expiredRejected,
    nonFiniteRejected,
  };
}

// Prior Finding 4 (happy rollback case): resume rollback cleans up its own entry, negative proof retains it
{
  const workerRes = {};
  for (const role of ['worker', 'parent']) {
    const { session } = makeFixture({
      async resume() {
        return { ok: false, reason: 'RESUME_REJECTED' };
      },
    });
    let proxy;
    try {
      if (role === 'worker') {
        proxy = await openProxy(session);
        await assert.rejects(proxy.launchContained(spec(), null, { scopeId: 'q1' }), /RESUME_REJECTED/);
      } else {
        await session.start();
        await assert.rejects(parentLaunch(session, 'parent-q1'), /RESUME_REJECTED/);
      }
      const unresolved = session.coordinator.unresolvedCount();
      const closed = await session.close();
      workerRes[role] = { unresolved, cleanupComplete: closed.cleanupComplete };
    } finally {
      proxy?.close();
    }
  }
  priorFindingsRecheck.finding4_ownResumeRollback = {
    fixedForOwnScope: workerRes.worker.unresolved === 0 && workerRes.parent.unresolved === 0,
    ...workerRes,
  };
}

// Prior Finding 5: truncated outputBudgetExceeded invalidates both worker and parent samples
{
  const outRes = {};
  for (const role of ['worker', 'parent']) {
    const { session } = makeFixture({
      async waitJobExit() {
        return {
          exitCode: 0,
          stdout: 'Online\n',
          stderr: 'e'.repeat(1017),
          outputBytes: 1024,
          outputBudgetExceeded: true,
        };
      },
    });
    let proxy;
    try {
      if (role === 'worker') proxy = await openProxy(session);
      else await session.start();
      const sampler = new GuardedHostSamplerV3({
        kind: 'synthetic',
        receipt,
        platform: 'win32',
        systemRoot: process.env.SystemRoot ?? 'C:/Windows',
        role: role === 'worker' ? 'common' : 'parent',
        generation: role,
        dependencies: {
          synthetic: true,
          readMemory: () => ({ availableMiB: 4096, logicalCpus: 8 }),
          startOwnedQuery: (s, onChunk) =>
            createOwnedChildScopeV3(s, onChunk, {
              kind: 'synthetic',
              receipt,
              synthetic: true,
              scopeId: `${role}-q1`,
              platform: 'win32',
              systemRoot: process.env.SystemRoot ?? 'C:/Windows',
              containment: proxy ?? session.backend,
              coordinator: role === 'parent' ? session.coordinator : null,
            }),
        },
      });
      const sample = await sampler.sample({ tickOffsetMs: 0, preflight: true });
      outRes[role] = {
        valid: sample.valid,
        reasons: sample.reasons,
        unresolved: session.coordinator.unresolvedCount(),
      };
    } finally {
      proxy?.close();
      await session.close();
    }
  }
  priorFindingsRecheck.finding5_truncatedOutput = {
    fixed:
      outRes.worker.valid === false &&
      outRes.parent.valid === false &&
      outRes.worker.reasons.some((r) => r.includes('QUERY_OUTPUT_BUDGET')) &&
      outRes.parent.reasons.some((r) => r.includes('QUERY_OUTPUT_BUDGET')),
    ...outRes,
  };
}

// 4. NEW REPRODUCTIONS: Unchecked container identity in onRollback deletes a LIVE foreign coordinator entry!
const newReproductions = {};

// New Repro A [P1 — Blocking]: Resource worker sends broker-launch with a LIVE parent scopeId.
// onPreResume fails (INVALID_OR_DUPLICATE_CONTAINER), rollbackJobStrict rolls back the NEW suspended job-2,
// and timing-r1-integration-v4.mjs:36-37 calls coordinator.unregisterVerified('parent-q1', job2Proof),
// DELETING the still-live parent container job-1 from coordinator.containers!
{
  let resolveParentWait;
  const parentWait = new Promise((r) => {
    resolveParentWait = r;
  });
  const { session, calls } = makeFixture({
    async waitJobExit(jobId) {
      if (jobId === 'job-1') return parentWait;
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
    },
  });
  const proxy = await openProxy(session);
  try {
    // 1) Parent launches live container job-1 under 'parent-q1'
    const liveParent = await parentLaunch(session, 'parent-q1');
    const parentRegisteredBefore = session.coordinator.containers.get('parent-q1');
    const unresolvedBefore = session.coordinator.unresolvedCount();

    // 2) Worker sends broker-launch colliding on 'parent-q1' (WITHOUT knowing job-1's containerId or token)
    let workerError = null;
    try {
      await proxy.launchContained(spec(), null, { scopeId: 'parent-q1' });
    } catch (error) {
      workerError = error.message;
    }

    const parentEntryAfterCollision = session.coordinator.containers.get('parent-q1') ?? null;
    const unresolvedAfterCollision = session.coordinator.unresolvedCount();
    const job1TerminatedOrVerified = calls.some((c) => c === 'terminate:job-1' || c === 'verify:job-1');

    // 3) Even though liveParent (job-1) is STILL RUNNING and was NEVER terminated/verified,
    //    session.close() reports cleanupComplete: true and unresolvedContainers: 0!
    //    AND worker can launch again (inFlight was cleared because coordinator.containers no longer has 'parent-q1')!
    const followUp = await proxy.launchContained(spec(), null, { scopeId: 'common-after' });
    await followUp.completion;
    await proxy.verifyContainerExited(followUp, {});

    proxy.close();
    const closed = await session.close();

    // Release pending promise so event loop exits cleanly
    resolveParentWait({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
    await liveParent.completion;

    newReproductions.reproA_workerDuplicateScopeDeletesLiveParentContainer = {
      reproduced:
        unresolvedBefore === 1 &&
        parentRegisteredBefore?.containerId === 'job-1' &&
        parentEntryAfterCollision === null &&
        unresolvedAfterCollision === 0 &&
        job1TerminatedOrVerified === false &&
        closed.cleanupComplete === true,
      liveParentContainerId: liveParent.containerId,
      liveParentPid: liveParent.pid,
      workerLaunchError: workerError,
      unresolvedBefore,
      unresolvedAfterCollision,
      parentEntryAfterCollision,
      job1TerminatedOrVerified,
      brokerCalls: calls,
      sessionCloseCleanupComplete: closed.cleanupComplete,
      sessionCloseUnresolvedContainers: closed.unresolvedContainers,
    };
  } finally {
    proxy.close();
  }
}

// New Repro B [P1 — Blocking]: Duplicate parent launch on same scopeId also deletes the live parent job-1!
{
  let resolveFirst;
  const firstWait = new Promise((r) => {
    resolveFirst = r;
  });
  const { session, calls } = makeFixture({
    async waitJobExit(jobId) {
      if (jobId === 'job-1') return firstWait;
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
    },
  });
  await session.start();
  const liveFirst = await parentLaunch(session, 'parent-q1');
  const unresolvedBefore = session.coordinator.unresolvedCount();
  let duplicateError = null;
  try {
    await parentLaunch(session, 'parent-q1');
  } catch (error) {
    duplicateError = error.message;
  }
  const unresolvedAfter = session.coordinator.unresolvedCount();
  const job1TerminatedOrVerified = calls.some((c) => c === 'terminate:job-1' || c === 'verify:job-1');
  const closed = await session.close();
  resolveFirst({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
  await liveFirst.completion;

  newReproductions.reproB_parentDuplicateScopeDeletesLiveParentContainer = {
    reproduced:
      unresolvedBefore === 1 &&
      unresolvedAfter === 0 &&
      job1TerminatedOrVerified === false &&
      closed.cleanupComplete === true,
    duplicateError,
    unresolvedBefore,
    unresolvedAfter,
    job1TerminatedOrVerified,
    brokerCalls: calls,
    sessionCloseCleanupComplete: closed.cleanupComplete,
    sessionCloseUnresolvedContainers: closed.unresolvedContainers,
  };
}

// New Repro C [P3 — Minor]: ResourceBrokerProxyV4.verifyContainerExited silently drops NaN cleanupDeadlineEpochMs to null
{
  const { session } = makeFixture();
  const proxy = await openProxy(session);
  try {
    const job = await proxy.launchContained(spec(), null, { scopeId: 'nan-check' });
    await job.completion;
    const res = await proxy.verifyContainerExited(job, { cleanupDeadlineEpochMs: Number.NaN });
    newReproductions.reproC_proxyDropsNonFiniteDeadlineToNull = {
      reproduced: res?.verified === true,
      returnedVerified: res?.verified === true,
    };
  } finally {
    proxy.close();
    await session.close();
  }
}

// Extra negative check: closeAfterBrokerLockV4 with throwing setCleanupCutoff
{
  const { session } = makeFixture({
    async setCleanupCutoff() {
      throw new Error('BROKER_EXITED');
    },
  });
  await session.start();
  let closedCount = 0;
  await closeAfterBrokerLockV4(
    session,
    {
      async close() {
        closedCount++;
        return { closed: true };
      },
    },
    { cleanupDeadlineEpochMs: performance.timeOrigin + performance.now() + 4500 },
  );
  const closed = await session.close();
  assert.equal(closedCount, 1);
  assert.equal(closed.cleanupComplete, false);
}

const evidence = {
  date: '2026-12-01',
  kind: 'antigravity-v4-correction-rereview',
  head: 'f22701d',
  nativeWorkloadsExecuted: false,
  physicalPreflightOrCampaignExecuted: false,
  stage8Complete: false,
  verifiedAudit: {
    verificationV3File: ready.verification,
    verificationV3Sha256: verificationV3Sha,
    sourcePinsVerified: Object.keys(ready.sourceInventory).length,
    priorPreservationHashesVerified: Object.keys(baseline.preservation).length,
    archivedReviewedBaselinesVerified: Object.keys(baseline.archived).length,
    archivedChanges: archivedChecks,
    priorReviewReportSha256: priorReviewReportSha,
    priorReviewEvidenceSha256: priorReviewEvidenceSha,
    timingReceiptDeferred: {
      measurementExecution: receipt.measurementExecution,
      attemptsAuthorized: receipt.attemptsAuthorized,
      attemptConsumed: receipt.attemptConsumed,
    },
  },
  independentReplay: {
    suites: syntheticSuites,
    status: replayProc.status,
    counts: replayCounts,
  },
  priorFindingsRecheck,
  newReproductions,
};

const outPath = path.join(__dirname, 'rereview-evidence.json');
fs.writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(evidence, null, 2));
