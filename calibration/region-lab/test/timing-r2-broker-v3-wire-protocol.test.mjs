import test from 'node:test';
import assert from 'node:assert/strict';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import { Win32JobBrokerClientV3 } from '../lib/timing-r2-win32-broker-client-v3.mjs';
import { OwnedHostSamplerR2, isVerifiedExitProofR2 } from '../lib/timing-r2-host-sampler.mjs';

const deferredReceipt = JSON.parse(
  fs.readFileSync(new URL('../approval.timing-feasibility-r2.json', import.meta.url), 'utf8'),
);
const brokerCsSource = fs.readFileSync(
  new URL('../native/timing-r2-win32-job-broker-v3.cs', import.meta.url),
  'utf8',
);
const HELPER_SHA = 'a'.repeat(64);
const ORIGIN = 1_000_000;

/**
 * Exact golden wire lines derived directly from calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs:
 * - hello-ack: lines 915-920
 * - launch suspended: lines 1483-1488
 * - resume running: lines 1595-1597
 * - job-exited event: lines 1638-1645
 * - terminate replies: lines 1712, 1731, 1734
 * - verify replies: lines 1797, 1803, 1814, 1827, 1842-1849 (NO inBudget key on success!)
 * - shutdown replies: lines 1924-1929
 * - fatal oversize frame: line 614
 */
const GOLDEN_CS_LINES = Object.freeze({
  helloAck: (reqId, sessionId) =>
    `{"reqId":${reqId},"ok":true,"type":"hello-ack","protocolVersion":4,"brokerVersion":3,"pinnedHelperSha256":"${HELPER_SHA}","sessionId":"${sessionId}","brokerPid":4321,"mode":"power-status-v2","brokerHelloTick":500000,"brokerTickFrequency":10000000}\n`,
  launchSuspended: (reqId, jobId, scopeId, pid, sessionId) =>
    `{"reqId":${reqId},"ok":true,"state":"suspended","jobId":"${jobId}","scopeId":"${scopeId}","pid":${pid},"identityToken":"${sessionId}:${jobId}:${pid}","preExecutionBound":true,"survivesWorkerTermination":true}\n`,
  resumeRunning: (reqId, jobId, pid) =>
    `{"reqId":${reqId},"ok":true,"state":"running","jobId":"${jobId}","pid":${pid}}\n`,
  jobExitedEvent: (jobId, scopeId, pid, exitCode = 0, stdout = 'Online\\n', stderr = '', outputBytes = 7, outputBudgetExceeded = false) =>
    `{"type":"job-exited","jobId":"${jobId}","scopeId":"${scopeId}","pid":${pid},"exitCode":${exitCode},"stdout":"${stdout}","stderr":"${stderr}","outputBytes":${outputBytes},"outputBudgetExceeded":${outputBudgetExceeded}}\n`,
  verifySuccess: (reqId, jobId) =>
    `{"reqId":${reqId},"ok":true,"jobId":"${jobId}","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"remainingPids":[],"reason":null}\n`,
  verifyTreeRemains: (reqId, jobId, pid) =>
    `{"reqId":${reqId},"ok":true,"jobId":"${jobId}","exited":false,"verified":true,"descendantsChecked":true,"rootExited":false,"assignedCount":1,"remainingPids":[${pid}],"reason":"OWNED_TREE_REMAINS"}\n`,
  verifyQueryFailed: (reqId, jobId, pid) =>
    `{"reqId":${reqId},"ok":true,"jobId":"${jobId}","exited":false,"verified":false,"descendantsChecked":false,"rootExited":false,"remainingPids":[${pid}],"reason":"JOB_QUERY_FAILED"}\n`,
  verifyExpiredBefore: (reqId) =>
    `{"reqId":${reqId},"ok":false,"exited":false,"verified":false,"descendantsChecked":false,"rootExited":false,"remainingPids":[],"reason":"CLEANUP_ALREADY_EXPIRED"}\n`,
  verifyLateAfterCutoff: (reqId, jobId, pid) =>
    `{"reqId":${reqId},"ok":false,"jobId":"${jobId}","exited":false,"verified":false,"descendantsChecked":false,"rootExited":false,"lateAfterCutoff":true,"remainingPids":[${pid}],"reason":"CLEANUP_ALREADY_EXPIRED"}\n`,
  verifyUnknownJob: (reqId) =>
    `{"reqId":${reqId},"ok":false,"exited":false,"verified":false,"descendantsChecked":false,"rootExited":false,"remainingPids":[],"reason":"UNKNOWN_OR_CLOSED_JOB"}\n`,
  terminateSuccess: (reqId, jobId) =>
    `{"reqId":${reqId},"ok":true,"jobId":"${jobId}","terminated":true,"inBudget":true}\n`,
  terminateAlreadyClosed: (reqId, jobId) =>
    `{"reqId":${reqId},"ok":true,"jobId":"${jobId}","alreadyClosed":true}\n`,
  terminateExpired: (reqId, jobId) =>
    `{"reqId":${reqId},"ok":false,"jobId":"${jobId}","terminated":true,"inBudget":false,"reason":"CLEANUP_ALREADY_EXPIRED"}\n`,
  setCutoffOk: (reqId) =>
    `{"reqId":${reqId},"ok":true,"expiredBeforeReceipt":false,"brokerCutoffTicks":55000000,"brokerNowTicks":500100}\n`,
  shutdownClean: (reqId) =>
    `{"reqId":${reqId},"ok":true,"shutdown":true,"expiredBeforeOrDuringShutdown":false,"inBudgetVerified":true,"allVerifiedEmpty":true,"unresolvedCount":0}\n`,
  shutdownExpired: (reqId) =>
    `{"reqId":${reqId},"ok":true,"shutdown":true,"expiredBeforeOrDuringShutdown":true,"inBudgetVerified":false,"allVerifiedEmpty":false,"unresolvedCount":1}\n`,
  fatalOversize: () => `{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}\n`,
});

function makeRawWireHarness(onRequest) {
  const child = new EventEmitter();
  child.pid = 4321;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  let closed = false;
  const emitRaw = (rawText, { splitAt = null } = {}) => {
    const buf = Buffer.from(rawText, 'utf8');
    queueMicrotask(() => {
      if (closed) return;
      if (typeof splitAt === 'number' && splitAt > 0 && splitAt < buf.length) {
        child.stdout.emit('data', buf.subarray(0, splitAt));
        child.stdout.emit('data', buf.subarray(splitAt));
      } else {
        child.stdout.emit('data', buf);
      }
    });
  };
  const closeChild = (code = 0) => {
    queueMicrotask(() => {
      if (!closed) {
        closed = true;
        child.emit('close', code, null);
      }
    });
  };
  child.stdin = {
    write(chunk) {
      if (closed) return;
      const msg = JSON.parse(String(chunk).trim());
      onRequest(msg, { emitRaw, closeChild, child });
    },
    end() {
      closeChild(0);
    },
    destroy() {
      closeChild(0);
    },
  };
  return child;
}

test('Golden wire fixtures match literal emissions in pinned timing-r2-win32-job-broker-v3.cs', () => {
  assert.ok(brokerCsSource.includes('"{\\"type\\":\\"job-exited\\",\\"jobId\\":"'));
  assert.equal(brokerCsSource.includes('"{\\"type\\":\\"job-exit\\"'), false);
  assert.equal(brokerCsSource.includes('\\"type\\":\\"job-exit\\"'), false);
  assert.ok(brokerCsSource.includes(',\\"assignedCount\\":'));
  assert.ok(brokerCsSource.includes(',\\"lateAfterCutoff\\":true'));
  assert.ok(brokerCsSource.includes(',\\"expiredBeforeOrDuringShutdown\\":'));
  assert.ok(brokerCsSource.includes(',\\"inBudgetVerified\\":'));
  assert.ok(brokerCsSource.includes(',\\"allVerifiedEmpty\\":'));
  assert.ok(brokerCsSource.includes(',\\"unresolvedCount\\":'));
  assert.ok(brokerCsSource.includes('"{\\"ok\\":false,\\"reason\\":\\"CONTROL_LINE_TOO_LARGE\\",\\"fatal\\":true}"'));

  // Confirm HandleVerify in pinned C# broker V3 never emits an inBudget key on success.
  const verifyStart = brokerCsSource.indexOf('private static void HandleVerify(');
  const shutdownStart = brokerCsSource.indexOf('private static void HandleShutdown(');
  assert.ok(verifyStart > 0 && shutdownStart > verifyStart);
  const handleVerifyBody = brokerCsSource.slice(verifyStart, shutdownStart);
  assert.equal(handleVerifyBody.includes('inBudget'), false);
  assert.ok(handleVerifyBody.includes('assignedCount'));
  assert.ok(handleVerifyBody.includes('lateAfterCutoff'));
});

test('Real JS decoder + OwnedHostSamplerR2 complete cleanly on exact C# job-exited & HandleVerify (no inBudget key) + fragmented chunks', async () => {
  let nowMs = 100;
  const client = new Win32JobBrokerClientV3({
    receipt: deferredReceipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: HELPER_SHA,
    now: () => (nowMs += 1),
    timeOrigin: ORIGIN,
    setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimer: clearTimeout,
    syntheticTransport: true,
    transportFactory: () =>
      makeRawWireHarness((msg, { emitRaw, closeChild }) => {
        if (msg.type === 'hello') {
          emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId), { splitAt: 25 });
        } else if (msg.type === 'launch') {
          emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, 'job-1', msg.scopeId, 8101, 's-wire-1'), { splitAt: 33 });
        } else if (msg.type === 'resume') {
          emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8101));
          // Emit exact C# "job-exited" event split across two raw Buffer chunks
          emitRaw(GOLDEN_CS_LINES.jobExitedEvent('job-1', 'wire-s1', 8101, 0, 'Online\\n', '', 7, false), { splitAt: 41 });
        } else if (msg.type === 'terminate') {
          emitRaw(GOLDEN_CS_LINES.terminateSuccess(msg.reqId, msg.jobId));
        } else if (msg.type === 'verify') {
          // Exact C# HandleVerify success line: NO inBudget field!
          emitRaw(GOLDEN_CS_LINES.verifySuccess(msg.reqId, msg.jobId), { splitAt: 29 });
        } else if (msg.type === 'set-cleanup-cutoff') {
          emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
        } else if (msg.type === 'shutdown') {
          emitRaw(GOLDEN_CS_LINES.shutdownClean(msg.reqId));
          closeChild(0);
        }
      }),
  });

  client.start();
  await client.hello('s-wire-1');

  const sampler = new OwnedHostSamplerR2({
    kind: 'synthetic',
    receipt: deferredReceipt,
    helperBinarySha256: HELPER_SHA,
    now: () => (nowMs += 1),
    timeOrigin: ORIGIN,
    setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimer: clearTimeout,
    role: 'common',
    generation: 'wire-gen-1',
    dependencies: {
      synthetic: true,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      startOwnedQuery: (spec, onChunk, launchOpts) =>
        client.launchContainedQuery({
          scopeId: 'wire-s1',
          profile: spec.profile,
          role: 'common',
          generation: 'wire-gen-1',
          onChunk,
          deadlineAt: launchOpts.deadlineAt,
          cleanupDeadlineEpochMs: launchOpts.cleanupDeadlineEpochMs,
        }),
    },
  });

  const sample = await Promise.race([
    sampler.sample({ tickOffsetMs: 0, preflight: true }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('WIRE_SAMPLE_TIMEOUT')), 250).unref()),
  ]);
  assert.equal(sample.valid, true, `Expected valid sample, got reasons: ${sample.reasons}`);
  assert.equal(sample.acPower, true);
  assert.equal(sample.cleanupComplete, true);
  assert.equal(client.activeJobIds.size, 0, 'activeJobIds cleared ONLY after verified HandleVerify');

  const cutoffEpoch = ORIGIN + nowMs + 5000;
  const closed = await sampler.close({ cleanupDeadlineEpochMs: cutoffEpoch });
  const shut = await client.shutdown({ cleanupDeadlineEpochMs: cutoffEpoch });
  assert.equal(closed.cleanupComplete, true);
  assert.equal(shut.inBudgetVerified, true);
  assert.equal(shut.cleanupComplete, true);
});

test('Fictional "job-exit" event is ignored (does NOT resolve completion); activeJobIds stays tracked until HandleVerify confirms exit', async () => {
  let nowMs = 100;
  let emitControl;
  const client = new Win32JobBrokerClientV3({
    receipt: deferredReceipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: HELPER_SHA,
    now: () => (nowMs += 1),
    timeOrigin: ORIGIN,
    setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimer: clearTimeout,
    syntheticTransport: true,
    transportFactory: () =>
      makeRawWireHarness((msg, { emitRaw, closeChild }) => {
        emitControl = { emitRaw, closeChild };
        if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
        else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, 'job-1', msg.scopeId, 8201, 's-ev'));
        else if (msg.type === 'resume') emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8201));
        else if (msg.type === 'verify') emitRaw(GOLDEN_CS_LINES.verifySuccess(msg.reqId, msg.jobId));
        else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
        else if (msg.type === 'shutdown') {
          emitRaw(GOLDEN_CS_LINES.shutdownClean(msg.reqId));
          closeChild(0);
        }
      }),
  });

  client.start();
  await client.hello('s-ev');
  const handle = await client.launchContainedQuery({
    scopeId: 'ev-s1',
    profile: 'power_status_v2_exact',
    role: 'common',
    generation: 'g-ev',
  });

  let resolved = false;
  handle.completion.then(() => (resolved = true));

  // Send legacy fictional "job-exit" -> MUST be ignored!
  emitControl.emitRaw(`{"type":"job-exit","jobId":"job-1","pid":8201,"exitCode":0,"stdout":"Online\\n","stderr":""}\n`);
  await new Promise((r) => setImmediate(r));
  assert.equal(resolved, false, 'Fictional "job-exit" must NOT satisfy completion waiter');
  assert.equal(client.activeJobIds.has('job-1'), true);

  // Send real C# "job-exited" -> resolves completion, while job-1 STILL remains tracked until verifyJob!
  emitControl.emitRaw(GOLDEN_CS_LINES.jobExitedEvent('job-1', 'ev-s1', 8201, 0, 'Online\\n', '', 7, false));
  const comp = await Promise.race([
    handle.completion,
    new Promise((_, rej) => setTimeout(() => rej(new Error('WIRE_COMPLETION_TIMEOUT')), 150).unref()),
  ]);
  assert.equal(comp.exitCode, 0);
  assert.equal(client.activeJobIds.has('job-1'), true, 'job-1 must stay tracked until HandleVerify confirms empty tree');

  const proof = await handle.verifyExited({ deadlineAt: nowMs + 1000 });
  assert.equal(isVerifiedExitProofR2(proof), true);
  assert.equal(client.activeJobIds.has('job-1'), false, 'job-1 removed once HandleVerify succeeds');
  await client.shutdown();
});

test('HandleVerify negative/late/malformed C# responses & local cutoff expiry all fail closed and retain activeJobIds', async () => {
  const negativeCases = [
    { name: 'OWNED_TREE_REMAINS (assignedCount=1)', line: (id) => GOLDEN_CS_LINES.verifyTreeRemains(id, 'job-1', 8301), expectedReason: 'OWNED_TREE_REMAINS' },
    { name: 'JOB_QUERY_FAILED', line: (id) => GOLDEN_CS_LINES.verifyQueryFailed(id, 'job-1', 8301), expectedReason: 'JOB_QUERY_FAILED' },
    { name: 'CLEANUP_ALREADY_EXPIRED before verify', line: (id) => GOLDEN_CS_LINES.verifyExpiredBefore(id), expectedReason: 'CLEANUP_ALREADY_EXPIRED' },
    { name: 'lateAfterCutoff=true', line: (id) => GOLDEN_CS_LINES.verifyLateAfterCutoff(id, 'job-1', 8301), expectedReason: 'CLEANUP_ALREADY_EXPIRED' },
    { name: 'UNKNOWN_OR_CLOSED_JOB', line: (id) => GOLDEN_CS_LINES.verifyUnknownJob(id), expectedReason: 'UNKNOWN_OR_CLOSED_JOB' },
    {
      name: 'missing assignedCount even if exited=true (anti-weakening check)',
      line: (id) => `{"reqId":${id},"ok":true,"jobId":"job-1","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"remainingPids":[],"reason":null}\n`,
      expectedReason: 'VERIFY_CONTRACT_INCOMPLETE',
    },
    {
      name: 'assignedCount=1 despite exited=true',
      line: (id) => `{"reqId":${id},"ok":true,"jobId":"job-1","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":1,"remainingPids":[],"reason":null}\n`,
      expectedReason: 'VERIFY_CONTRACT_INCOMPLETE',
    },
    {
      name: 'mismatched jobId in verify reply',
      line: (id) => GOLDEN_CS_LINES.verifySuccess(id, 'job-OTHER'),
      expectedReason: 'VERIFY_CONTRACT_INCOMPLETE',
    },
  ];

  for (const tc of negativeCases) {
    let nowMs = 100;
    const client = new Win32JobBrokerClientV3({
      receipt: deferredReceipt,
      mode: 'power-status-v2',
      expectedHelperBinarySha256: HELPER_SHA,
      now: () => (nowMs += 1),
      timeOrigin: ORIGIN,
      syntheticTransport: true,
      transportFactory: () =>
        makeRawWireHarness((msg, { emitRaw, closeChild }) => {
          if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
          else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, 'job-1', msg.scopeId, 8301, 's-neg'));
          else if (msg.type === 'resume') emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8301));
          else if (msg.type === 'verify') emitRaw(tc.line(msg.reqId));
          else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
          else if (msg.type === 'shutdown') {
            emitRaw(GOLDEN_CS_LINES.shutdownExpired(msg.reqId));
            closeChild(0);
          }
        }),
    });

    client.start();
    await client.hello('s-neg');
    const handle = await client.launchContainedQuery({
      scopeId: 'neg-s1',
      profile: 'power_status_v2_exact',
      role: 'common',
      generation: 'g-neg',
    });

    const proof = await handle.verifyExited({ deadlineAt: nowMs + 1000 });
    assert.equal(proof.ok, false, tc.name);
    assert.equal(proof.verified, false, tc.name);
    assert.equal(isVerifiedExitProofR2(proof), false, tc.name);
    assert.equal(proof.reason, tc.expectedReason, tc.name);
    assert.equal(client.activeJobIds.has('job-1'), true, `${tc.name}: activeJobIds must retain unverified job`);

    const shut = await client.shutdown();
    assert.equal(shut.inBudgetVerified, false, `${tc.name}: expired/unresolved shutdown must fail closed`);
    assert.equal(shut.cleanupComplete, false, tc.name);
  }

  // Local cutoff expired BEFORE sending verify & AFTER receiving broker ok=true verify both fail closed
  let nowLate = 1000;
  const clientLate = new Win32JobBrokerClientV3({
    receipt: deferredReceipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: HELPER_SHA,
    now: () => nowLate,
    timeOrigin: ORIGIN,
    syntheticTransport: true,
    transportFactory: () =>
      makeRawWireHarness((msg, { emitRaw, closeChild }) => {
        if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
        else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, 'job-1', msg.scopeId, 8401, 's-late'));
        else if (msg.type === 'resume') emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8401));
        else if (msg.type === 'verify') {
          nowLate = 1505; // crosses local deadline 1500 BEFORE reply arrives!
          emitRaw(GOLDEN_CS_LINES.verifySuccess(msg.reqId, msg.jobId));
        } else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
        else if (msg.type === 'shutdown') {
          emitRaw(GOLDEN_CS_LINES.shutdownClean(msg.reqId));
          closeChild(0);
        }
      }),
  });
  clientLate.start();
  await clientLate.hello('s-late');
  const hLate = await clientLate.launchContainedQuery({
    scopeId: 'late-s1',
    profile: 'power_status_v2_exact',
    role: 'common',
    generation: 'g-late',
  });

  // Already expired before verify
  const preExpired = await hLate.verifyExited({ deadlineAt: 999 });
  assert.equal(preExpired.ok, false);
  assert.equal(preExpired.inBudget, false);
  assert.equal(preExpired.reason, 'CLEANUP_ALREADY_EXPIRED');

  // Arrives after local cutoff 1500 despite broker emitting ok:true
  const postExpired = await hLate.verifyExited({ deadlineAt: 1500 });
  assert.equal(postExpired.ok, false);
  assert.equal(postExpired.inBudget, false);
  assert.equal(postExpired.verified, false);
  assert.equal(postExpired.reason, 'STALE_EXIT_PROOF');
  assert.equal(clientLate.activeJobIds.has('job-1'), true);
});

test('HandleTerminate & fatal C# framing wire responses behave fail-closed', async () => {
  let nowMs = 100;
  let faultSeen = null;
  let rawCtrl;
  const client = new Win32JobBrokerClientV3({
    receipt: deferredReceipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: HELPER_SHA,
    now: () => (nowMs += 1),
    timeOrigin: ORIGIN,
    setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimer: clearTimeout,
    syntheticTransport: true,
    onProtocolFault: (f) => (faultSeen = f),
    transportFactory: () =>
      makeRawWireHarness((msg, { emitRaw, closeChild }) => {
        rawCtrl = { emitRaw, closeChild };
        if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
        else if (msg.type === 'terminate' && msg.jobId === 'job-ok') emitRaw(GOLDEN_CS_LINES.terminateSuccess(msg.reqId, 'job-ok'));
        else if (msg.type === 'terminate' && msg.jobId === 'job-closed') emitRaw(GOLDEN_CS_LINES.terminateAlreadyClosed(msg.reqId, 'job-closed'));
        else if (msg.type === 'terminate' && msg.jobId === 'job-exp') emitRaw(GOLDEN_CS_LINES.terminateExpired(msg.reqId, 'job-exp'));
      }),
  });
  client.start();
  await client.hello('s-term');

  const tOk = await client.terminateJob('job-ok', { deadlineAt: nowMs + 1000 });
  assert.equal(tOk.ok, true);
  assert.equal(tOk.inBudget, true);

  const tClosed = await client.terminateJob('job-closed', { deadlineAt: nowMs + 1000 });
  assert.equal(tClosed.ok, true);
  assert.equal(tClosed.alreadyClosed, true);

  const tExp = await client.terminateJob('job-exp', { deadlineAt: nowMs + 1000 });
  assert.equal(tExp.ok, false);
  assert.equal(tExp.inBudget, false);
  assert.equal(tExp.reason, 'CLEANUP_ALREADY_EXPIRED');

  // Exact C# fatal oversize wire line triggers immediate protocolFault
  rawCtrl.emitRaw(GOLDEN_CS_LINES.fatalOversize());
  await new Promise((r) => setImmediate(r));
  assert.equal(faultSeen?.reason, 'CONTROL_LINE_TOO_LARGE');
});

test('HandleShutdown expired/unresolved/inBudgetVerified=false C# responses fail closed and preserve activeJobIds', async () => {
  const shutdownNegativeCases = [
    {
      name: 'exact C# shutdownExpired (unresolvedCount=1)',
      line: (id) => GOLDEN_CS_LINES.shutdownExpired(id),
    },
    {
      name: 'expiredBeforeOrDuringShutdown=true even when unresolvedCount=0 and allVerifiedEmpty=true',
      line: (id) =>
        `{"reqId":${id},"ok":true,"shutdown":true,"expiredBeforeOrDuringShutdown":true,"inBudgetVerified":false,"allVerifiedEmpty":true,"unresolvedCount":0}\n`,
    },
  ];

  for (const sc of shutdownNegativeCases) {
    let nowMs = 100;
    const client = new Win32JobBrokerClientV3({
      receipt: deferredReceipt,
      mode: 'power-status-v2',
      expectedHelperBinarySha256: HELPER_SHA,
      now: () => (nowMs += 1),
      timeOrigin: ORIGIN,
      setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
      clearTimer: clearTimeout,
      syntheticTransport: true,
      transportFactory: () =>
        makeRawWireHarness((msg, { emitRaw, closeChild }) => {
          if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
          else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, 'job-shut', msg.scopeId, 8501, 's-shut'));
          else if (msg.type === 'resume') emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8501));
          else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
          else if (msg.type === 'shutdown') {
            emitRaw(sc.line(msg.reqId));
            closeChild(0);
          }
        }),
    });
    client.start();
    await client.hello('s-shut');
    await client.launchContainedQuery({
      scopeId: 'shut-s1',
      profile: 'power_status_v2_exact',
      role: 'common',
      generation: 'g-shut',
    });
    const shut = await client.shutdown({ cleanupDeadlineEpochMs: ORIGIN + nowMs + 5000 });
    assert.equal(shut.inBudgetVerified, false, `${sc.name}: must fail closed inBudgetVerified`);
    assert.equal(shut.cleanupComplete, false, `${sc.name}: must fail closed cleanupComplete`);
    assert.ok(shut.unresolvedJobIds.includes('job-shut'), `${sc.name}: must preserve unresolved jobId`);
  }
});

test('R1a: raw-Buffer HandleVerify rejects missing/null/string/object remainingPids (retains activeJobIds) and accepts valid [] positive control', async () => {
  const invalidCases = [
    {
      name: 'missing remainingPids',
      expectedRawType: 'missing',
      rawLine: (id, jobId) =>
        `{"reqId":${id},"ok":true,"jobId":"${jobId}","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"reason":null}\n`,
    },
    {
      name: 'remainingPids: null',
      expectedRawType: 'null',
      rawLine: (id, jobId) =>
        `{"reqId":${id},"ok":true,"jobId":"${jobId}","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"remainingPids":null,"reason":null}\n`,
    },
    {
      name: 'remainingPids: "invalid"',
      expectedRawType: 'string',
      rawLine: (id, jobId) =>
        `{"reqId":${id},"ok":true,"jobId":"${jobId}","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"remainingPids":"invalid","reason":null}\n`,
    },
    {
      name: 'remainingPids: {}',
      expectedRawType: 'object',
      rawLine: (id, jobId) =>
        `{"reqId":${id},"ok":true,"jobId":"${jobId}","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"remainingPids":{},"reason":null}\n`,
    },
  ];

  for (const tc of invalidCases) {
    let nowMs = 100;
    const jobId = 'job-r1a-bad';
    const client = new Win32JobBrokerClientV3({
      receipt: deferredReceipt,
      mode: 'power-status-v2',
      expectedHelperBinarySha256: HELPER_SHA,
      now: () => (nowMs += 1),
      timeOrigin: ORIGIN,
      setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
      clearTimer: clearTimeout,
      syntheticTransport: true,
      transportFactory: () =>
        makeRawWireHarness((msg, { emitRaw, closeChild }) => {
          if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
          else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, jobId, msg.scopeId, 8601, 's-r1a'));
          else if (msg.type === 'resume') {
            emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8601));
            emitRaw(GOLDEN_CS_LINES.jobExitedEvent(jobId, msg.scopeId || 'r1a-s', 8601, 0, 'Online\\n', '', 7, false));
          } else if (msg.type === 'verify') {
            // Replay exact malformed JSON over raw Buffer chunks split mid-frame through onStdoutData
            emitRaw(tc.rawLine(msg.reqId, msg.jobId), { splitAt: 47 });
          } else if (msg.type === 'terminate') emitRaw(GOLDEN_CS_LINES.terminateSuccess(msg.reqId, msg.jobId));
          else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
          else if (msg.type === 'shutdown') {
            emitRaw(GOLDEN_CS_LINES.shutdownExpired(msg.reqId));
            closeChild(0);
          }
        }),
    });

    client.start();
    await client.hello('s-r1a');
    const handle = await client.launchContainedQuery({
      scopeId: 'r1a-bad-scope',
      profile: 'power_status_v2_exact',
      role: 'common',
      generation: 'g-r1a',
    });
    const comp = await Promise.race([
      handle.completion,
      new Promise((_, rej) => setTimeout(() => rej(new Error('R1A_COMPLETION_TIMEOUT')), 150).unref()),
    ]);
    assert.equal(comp.exitCode, 0);

    const proof = await handle.verifyExited({ deadlineAt: nowMs + 1000 });
    assert.equal(proof.ok, false, `${tc.name}: proof.ok must be false`);
    assert.equal(proof.verified, false, `${tc.name}: proof.verified must be false`);
    assert.equal(proof.exited, false, `${tc.name}: proof.exited must be false`);
    assert.equal(proof.remainingPidsValid, false, `${tc.name}: remainingPidsValid must be false`);
    assert.equal(proof.remainingPids, null, `${tc.name}: must NOT fabricate []`);
    assert.equal(proof.rawRemainingPidsType, tc.expectedRawType, `${tc.name}: rawRemainingPidsType mismatch`);
    assert.equal(proof.reason, 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA', `${tc.name}: explicit schema failure reason required`);
    assert.equal(isVerifiedExitProofR2(proof), false, `${tc.name}: isVerifiedExitProofR2 must reject`);
    assert.equal(client.activeJobIds.has(jobId), true, `${tc.name}: activeJobIds must retain unresolved job`);
  }

  // End-to-end sampler check: malformed remainingPids must also fail OwnedHostSamplerR2 cleanup & sample validity
  {
    let nowMs = 100;
    const jobId = 'job-r1a-sampler';
    const client = new Win32JobBrokerClientV3({
      receipt: deferredReceipt,
      mode: 'power-status-v2',
      expectedHelperBinarySha256: HELPER_SHA,
      now: () => (nowMs += 1),
      timeOrigin: ORIGIN,
      setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
      clearTimer: clearTimeout,
      syntheticTransport: true,
      transportFactory: () =>
        makeRawWireHarness((msg, { emitRaw, closeChild }) => {
          if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
          else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, jobId, msg.scopeId, 8602, 's-r1a-e2e'));
          else if (msg.type === 'resume') {
            emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8602));
            emitRaw(GOLDEN_CS_LINES.jobExitedEvent(jobId, 'r1a-e2e', 8602, 0, 'Online\\n', '', 7, false));
          } else if (msg.type === 'terminate') emitRaw(GOLDEN_CS_LINES.terminateSuccess(msg.reqId, msg.jobId));
          else if (msg.type === 'verify') {
            emitRaw(
              `{"reqId":${msg.reqId},"ok":true,"jobId":"${msg.jobId}","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"remainingPids":null,"reason":null}\n`,
              { splitAt: 39 },
            );
          } else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
          else if (msg.type === 'shutdown') {
            emitRaw(GOLDEN_CS_LINES.shutdownExpired(msg.reqId));
            closeChild(0);
          }
        }),
    });
    client.start();
    await client.hello('s-r1a-e2e');
    const sampler = new OwnedHostSamplerR2({
      kind: 'synthetic',
      receipt: deferredReceipt,
      helperBinarySha256: HELPER_SHA,
      now: () => (nowMs += 1),
      timeOrigin: ORIGIN,
      setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
      clearTimer: clearTimeout,
      role: 'common',
      generation: 'g-r1a-e2e',
      dependencies: {
        synthetic: true,
        readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
        startOwnedQuery: (spec, onChunk, launchOpts) =>
          client.launchContainedQuery({
            scopeId: 'r1a-e2e',
            profile: spec.profile,
            role: 'common',
            generation: 'g-r1a-e2e',
            onChunk,
            deadlineAt: launchOpts.deadlineAt,
            cleanupDeadlineEpochMs: launchOpts.cleanupDeadlineEpochMs,
          }),
      },
    });
    const sample = await sampler.sample({ tickOffsetMs: 0, preflight: true });
    assert.equal(sample.valid, false, 'Malformed remainingPids must prevent valid sample');
    assert.equal(sample.cleanupComplete, false, 'Malformed remainingPids must fail cleanup');
    assert.equal(client.activeJobIds.has(jobId), true, 'Malformed remainingPids must retain broker ownership');
  }

  // Positive control: exact valid C# HandleVerify reply with remainingPids: []
  {
    let nowMs = 100;
    const jobId = 'job-r1a-ok';
    const client = new Win32JobBrokerClientV3({
      receipt: deferredReceipt,
      mode: 'power-status-v2',
      expectedHelperBinarySha256: HELPER_SHA,
      now: () => (nowMs += 1),
      timeOrigin: ORIGIN,
      setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
      clearTimer: clearTimeout,
      syntheticTransport: true,
      transportFactory: () =>
        makeRawWireHarness((msg, { emitRaw, closeChild }) => {
          if (msg.type === 'hello') emitRaw(GOLDEN_CS_LINES.helloAck(msg.reqId, msg.sessionId));
          else if (msg.type === 'launch') emitRaw(GOLDEN_CS_LINES.launchSuspended(msg.reqId, jobId, msg.scopeId, 8603, 's-r1a-ok'));
          else if (msg.type === 'resume') {
            emitRaw(GOLDEN_CS_LINES.resumeRunning(msg.reqId, msg.jobId, 8603));
            emitRaw(GOLDEN_CS_LINES.jobExitedEvent(jobId, 'r1a-ok-scope', 8603, 0, 'Online\\n', '', 7, false));
          } else if (msg.type === 'verify') {
            emitRaw(GOLDEN_CS_LINES.verifySuccess(msg.reqId, msg.jobId), { splitAt: 43 });
          } else if (msg.type === 'set-cleanup-cutoff') emitRaw(GOLDEN_CS_LINES.setCutoffOk(msg.reqId));
          else if (msg.type === 'shutdown') {
            emitRaw(GOLDEN_CS_LINES.shutdownClean(msg.reqId));
            closeChild(0);
          }
        }),
    });
    client.start();
    await client.hello('s-r1a-ok');
    const handle = await client.launchContainedQuery({
      scopeId: 'r1a-ok-scope',
      profile: 'power_status_v2_exact',
      role: 'common',
      generation: 'g-r1a-ok',
    });
    await handle.completion;
    const proof = await handle.verifyExited({ deadlineAt: nowMs + 1000 });
    assert.equal(proof.ok, true);
    assert.equal(proof.verified, true);
    assert.equal(proof.exited, true);
    assert.equal(proof.inBudget, true);
    assert.equal(proof.remainingPidsValid, true);
    assert.equal(proof.rawRemainingPidsType, 'array');
    assert.deepEqual(proof.remainingPids, []);
    assert.equal(proof.reason, null);
    assert.equal(isVerifiedExitProofR2(proof), true);
    assert.equal(client.activeJobIds.has(jobId), false, 'Valid remainingPids: [] clears activeJobIds');
    const shut = await client.shutdown({ cleanupDeadlineEpochMs: ORIGIN + nowMs + 5000 });
    assert.equal(shut.inBudgetVerified, true);
    assert.equal(shut.cleanupComplete, true);
  }
});
