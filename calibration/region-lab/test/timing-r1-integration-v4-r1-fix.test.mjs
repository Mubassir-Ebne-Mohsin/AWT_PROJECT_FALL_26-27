import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { MessageChannel } from 'node:worker_threads';
import { TimingBrokerSessionV4, ResourceBrokerProxyV4 } from '../lib/timing-r1-integration-v4.mjs';
import { Win32JobBrokerClientV2 } from '../lib/timing-r1-win32-broker-adapter-v2.mjs';
import { createOwnedChildScopeV3 } from '../lib/timing-r1-native-v3.mjs';
import { powerQuerySpec } from '../lib/timing-r1-host-sampler.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const receipt = read('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt = read('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');
const proof = { ok: true, exited: true, verified: true, descendantsChecked: true, rootExited: true, remainingPids: [] };
const spec = () => powerQuerySpec(process.env.SystemRoot ?? 'C:/Windows');

function fixture(overrides = {}) {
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
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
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
    generation: 'r1-fix',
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

test('R1 worker-vs-parent duplicate scope is rejected before broker launch and preserves live parent job', async () => {
  let resolveParentWait;
  const parentWait = new Promise((r) => {
    resolveParentWait = r;
  });
  const { session, calls } = fixture({
    async waitJobExit(jobId) {
      if (jobId === 'job-1') return parentWait;
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
    },
  });
  const proxy = await openProxy(session);
  try {
    const liveParent = await parentLaunch(session, 'parent-q1');
    assert.equal(session.coordinator.unresolvedCount(), 1);
    assert.deepEqual(calls, ['launch:parent-q1:job-1', 'resume:job-1']);

    await assert.rejects(proxy.launchContained(spec(), null, { scopeId: 'parent-q1' }), /RESOURCE_SCOPE/);
    assert.deepEqual(calls, ['launch:parent-q1:job-1', 'resume:job-1'], 'no broker launch attempted on live coordinator scope');

    const stored = session.coordinator.containers.get('parent-q1');
    assert.ok(stored, 'live parent registration must remain');
    assert.equal(stored.containerId, liveParent.containerId);
    assert.equal(stored.pid, liveParent.pid);
    assert.equal(session.coordinator.unresolvedCount(), 1);

    // Worker's own non-colliding scope remains usable because slot was not wedged.
    const common = await proxy.launchContained(spec(), null, { scopeId: 'common-q1' });
    await common.completion;
    assert.equal((await proxy.verifyContainerExited(common, {})).verified, true);
    assert.equal(session.coordinator.unresolvedCount(), 1);

    // Closing while live parent job-1 is still unverified must fail closed.
    proxy.close();
    const closed = await session.close();
    assert.equal(closed.cleanupComplete, false);
    assert.equal(closed.unresolvedContainers, 1);

    resolveParentWait({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
    await liveParent.completion;
  } finally {
    proxy.close();
    await session.close();
  }
});

test('R1 worker-vs-parent TOCTOU duplicate-scope rollback preserves live parent job via identity guard', async () => {
  let seq = 0;
  let resolveParentWait;
  const parentWait = new Promise((r) => {
    resolveParentWait = r;
  });
  let liveParent = null;
  let sessionRef = null;
  const { session, calls } = fixture({
    async launch(args) {
      const id = `job-${++seq}`;
      calls.push(`launch:${args?.scopeId}:${id}`);
      // Simulate TOCTOU: while worker's broker.launch('shared-q1') (job-1) is in flight,
      // parent registers 'shared-q1' (job-2) into coordinator.containers before worker's onPreResume runs.
      if (seq === 1) {
        liveParent = await parentLaunch(sessionRef, 'shared-q1');
      }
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
    async waitJobExit(jobId) {
      if (jobId === 'job-2') return parentWait;
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
    },
  });
  sessionRef = session;
  const proxy = await openProxy(session);
  try {
    await assert.rejects(proxy.launchContained(spec(), null, { scopeId: 'shared-q1' }), /PARENT_REGISTRATION_REFUSED/);
    assert.ok(liveParent, 'parent container registered during in-flight worker launch');
    assert.equal(liveParent.containerId, 'job-2');

    // Rejected job-1 was rolled back, but live parent job-2 MUST remain registered and untouched.
    assert.ok(calls.includes('terminate:job-1'));
    assert.ok(calls.includes('verify:job-1'));
    assert.equal(calls.includes('terminate:job-2'), false);
    assert.equal(calls.includes('verify:job-2'), false);

    const stored = session.coordinator.containers.get('shared-q1');
    assert.ok(stored, 'live parent job-2 must not be deleted by job-1 rollback');
    assert.equal(stored.containerId, 'job-2');
    assert.equal(stored.pid, liveParent.pid);
    assert.equal(session.coordinator.unresolvedCount(), 1);

    proxy.close();
    const closed = await session.close();
    assert.equal(closed.cleanupComplete, false);
    assert.equal(closed.unresolvedContainers, 1);

    resolveParentWait({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
    await liveParent.completion;
  } finally {
    proxy.close();
    await session.close();
  }
});

test('R1 parent-vs-parent duplicate-scope rollback preserves live job-1 until job-1 itself is verified exited', async () => {
  let resolveFirst;
  const firstWait = new Promise((r) => {
    resolveFirst = r;
  });
  const { session, calls } = fixture({
    async waitJobExit(jobId) {
      if (jobId === 'job-1') return firstWait;
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
    },
  });
  await session.start();
  const liveFirst = await parentLaunch(session, 'parent-q1');
  assert.equal(session.coordinator.unresolvedCount(), 1);

  await assert.rejects(parentLaunch(session, 'parent-q1'), /INVALID_OR_DUPLICATE_CONTAINER/);
  assert.ok(calls.includes('terminate:job-2'));
  assert.ok(calls.includes('verify:job-2'));
  assert.equal(calls.includes('terminate:job-1'), false);
  assert.equal(calls.includes('verify:job-1'), false);

  const stored = session.coordinator.containers.get('parent-q1');
  assert.ok(stored, 'live parent job-1 must remain registered after duplicate job-2 rollback');
  assert.equal(stored.containerId, 'job-1');
  assert.equal(stored.pid, liveFirst.pid);
  assert.equal(session.coordinator.unresolvedCount(), 1);

  // Only verifying job-1 itself may clear coordinator ownership and allow clean session close.
  resolveFirst({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
  await liveFirst.completion;
  const verified = await liveFirst.verifyExited({});
  assert.equal(verified.verified, true);
  assert.equal(calls.includes('verify:job-1'), true);
  assert.equal(session.coordinator.unresolvedCount(), 0);
  assert.equal((await session.close()).cleanupComplete, true);
});

test('R1 pre-onPreResume non-suspended rollback on colliding scope preserves live parent job-1', async () => {
  let seq = 0;
  let resolveFirst;
  const firstWait = new Promise((r) => {
    resolveFirst = r;
  });
  const { session, calls } = fixture({
    async launch(args) {
      const id = `job-${++seq}`;
      calls.push(`launch:${args?.scopeId}:${id}`);
      return {
        ok: true,
        state: seq === 1 ? 'suspended' : 'running',
        jobId: id,
        pid: 12000 + seq,
        identityToken: `tok-${seq}`,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      };
    },
    async waitJobExit(jobId) {
      if (jobId === 'job-1') return firstWait;
      return { exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false };
    },
  });
  await session.start();
  const liveFirst = await parentLaunch(session, 'parent-q1');

  await assert.rejects(parentLaunch(session, 'parent-q1'), /BROKER_NOT_SUSPENDED_BEFORE_REGISTER/);
  assert.equal(calls.includes('terminate:job-1'), false);
  assert.equal(calls.includes('verify:job-1'), false);
  const stored = session.coordinator.containers.get('parent-q1');
  assert.ok(stored);
  assert.equal(stored.containerId, 'job-1');
  assert.equal(session.coordinator.unresolvedCount(), 1);
  assert.equal((await session.close()).cleanupComplete, false);

  resolveFirst({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
  await liveFirst.completion;
});

test('R1 identity guard still unregisters legitimate own resume rollback and retains negative rollback proof', async () => {
  for (const role of ['worker', 'parent']) {
    const { session } = fixture({
      async resume() {
        return { ok: false, reason: 'RESUME_REJECTED' };
      },
    });
    let proxy;
    try {
      if (role === 'worker') {
        proxy = await openProxy(session);
        await assert.rejects(proxy.launchContained(spec(), null, { scopeId: 'own-q1' }), /RESUME_REJECTED/);
      } else {
        await session.start();
        await assert.rejects(parentLaunch(session, 'own-parent-q1'), /RESUME_REJECTED/);
      }
      assert.equal(session.coordinator.unresolvedCount(), 0, `${role} verified own rollback clears ghost`);
      assert.equal((await session.close()).cleanupComplete, true, `${role} clean close after own verified rollback`);
    } finally {
      proxy?.close();
    }
  }

  // Negative proof on own resume rollback must still retain ownership and fail closed.
  const { session } = fixture({
    async resume() {
      return { ok: false, reason: 'RESUME_REJECTED' };
    },
    async verify() {
      return { ok: false, exited: false, verified: false, remainingPids: [12001] };
    },
  });
  await session.start();
  await assert.rejects(parentLaunch(session, 'own-neg-q1'), /RESUME_REJECTED/);
  assert.equal(session.coordinator.unresolvedCount(), 1);
  assert.equal((await session.close()).cleanupComplete, false);
});
