import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import test from 'node:test';
import { TIMING_R2_SHA } from '../lib/timing-r2-core.mjs';
import {
  BROKER_V4_SOURCE_SHA,
  MAX_CONTROL_LINE_BYTES_V4,
  Win32JobBrokerClientV4,
  convertMsToStopwatchTicksConservativeR2,
  createBrokerV4EmergencyExitVerifierR2,
} from '../lib/timing-r2-win32-broker-client-v4.mjs';

const RECEIPT_STAGE_A = {
  proposalSha256: TIMING_R2_SHA,
  stageAEngineeringAuthorized: true,
  stageBCompilationAndNativeAuthorized: false,
  stageCPhysicalMeasurementAuthorized: false,
};

const HELPER_SHA = 'a'.repeat(64);
const TIME_ORIGIN = 1_700_000_000_000;

function createManualClock(startMs = 1000) {
  let t = startMs;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => t,
    advance: (dt) => {
      t += dt;
    },
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { id, fn, at: t + Math.max(0, ms) });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    get activeTimers() {
      return timers.size;
    },
  };
}

/**
 * Raw-Buffer mock broker pipe that lets tests emit exact C# Broker V4 wire bytes
 * (including fragmented chunks, post-fatal frames, duplicate frames, malformed schemas).
 */
function createRawV4PipeClient({
  mode = 'controlled-self-test-v2',
  clock = createManualClock(1000),
} = {}) {
  const child = new EventEmitter();
  child.pid = 77700;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const sentLines = [];
  let rx = '';
  let onMessage = null;

  child.stdin = {
    write: (data) => {
      rx += Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
      let nl;
      while ((nl = rx.indexOf('\n')) !== -1) {
        const line = rx.slice(0, nl).replace(/\r$/, '');
        rx = rx.slice(nl + 1);
        sentLines.push(line);
        if (onMessage) onMessage(line);
      }
    },
    end: () => {},
    destroy: () => {},
  };

  const emitRaw = (bufOrStr) => {
    const buf = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr), 'utf8');
    child.stdout.emit('data', buf);
  };
  const emitJson = (obj) => emitRaw(`${JSON.stringify(obj)}\n`);
  const emitClose = (code = 0, signal = null) => child.emit('close', code, signal);

  const client = new Win32JobBrokerClientV4({
    receipt: RECEIPT_STAGE_A,
    mode,
    expectedHelperBinarySha256: HELPER_SHA,
    now: clock.now,
    timeOrigin: TIME_ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    syntheticTransport: true,
    transportFactory: () => child,
  });

  client.start();
  return {
    client,
    child,
    clock,
    sentLines,
    emitRaw,
    emitJson,
    emitClose,
    setHandler: (fn) => {
      onMessage = fn;
    },
  };
}

async function setupLaunchedJobAndBoundCutoff({
  clock = createManualClock(1000),
  sessionId = 'sess-v4-test',
  jobId = 'job-1',
  pid = 81234,
  brokerHelloTick = 100000,
  brokerTickFrequency = 10_000_000,
  bindCutoff = true,
  cutoffAckOverride = null,
} = {}) {
  const h = createRawV4PipeClient({ clock });
  const identityToken = `${sessionId}:${jobId}:${pid}`;
  let expectedBrokerCutoffTicks = null;

  h.setHandler((line) => {
    const msg = JSON.parse(line);
    if (msg.type === 'hello') {
      h.emitJson({
        reqId: msg.reqId,
        ok: true,
        type: 'hello-ack',
        protocolVersion: 5,
        brokerVersion: 4,
        emergencyCleanupProofSupported: true,
        pinnedHelperSha256: HELPER_SHA,
        sessionId: msg.sessionId,
        brokerPid: 77700,
        mode: 'controlled-self-test-v2',
        brokerHelloTick,
        brokerTickFrequency,
      });
    } else if (msg.type === 'launch') {
      h.emitJson({
        reqId: msg.reqId,
        ok: true,
        state: 'suspended',
        jobId,
        scopeId: msg.scopeId,
        pid,
        identityToken,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      });
    } else if (msg.type === 'resume') {
      h.emitJson({ reqId: msg.reqId, ok: true, state: 'running', jobId, pid });
    } else if (msg.type === 'set-cleanup-cutoff') {
      const conv = convertMsToStopwatchTicksConservativeR2(msg.cutoffDeltaFromHelloRecvMs, brokerTickFrequency);
      expectedBrokerCutoffTicks = brokerHelloTick + conv.ticks;
      const defaultReply = {
        reqId: msg.reqId,
        ok: true,
        expiredBeforeReceipt: false,
        cutoffBoundByParent: true,
        brokerCutoffTicks: expectedBrokerCutoffTicks,
        brokerNowTicks: brokerHelloTick + 100,
      };
      h.emitJson(cutoffAckOverride ? { reqId: msg.reqId, ...cutoffAckOverride } : defaultReply);
    }
  });

  await h.client.hello(sessionId);
  const handle = await h.client.launchContainedQuery({
    scopeId: 'c10-test',
    profile: 'test_slow_exit_for_cutoff',
    role: 'phase3-fixture',
    generation: 'stageb-v5',
    deadlineAt: clock.now() + 30_000,
  });

  const cleanupDeadlineEpochMs = TIME_ORIGIN + clock.now() + 5000;
  let cutoffReply = null;
  if (bindCutoff) {
    cutoffReply = await h.client.setCleanupCutoff({ cleanupDeadlineEpochMs });
  }

  return {
    ...h,
    sessionId,
    jobId,
    pid,
    identityToken,
    handle,
    cleanupDeadlineEpochMs,
    cleanupDeadlineParentMs: clock.now() + 5000,
    expectedBrokerCutoffTicks,
    cutoffReply,
  };
}

function makeValidEmergencyProof({
  trigger = 'CONTROL_LINE_TOO_LARGE',
  sessionId = 'sess-v4-test',
  brokerCutoffTicks,
  jobId = 'job-1',
  scopeId = 'c10-test',
  pid = 81234,
  identityToken = 'sess-v4-test:job-1:81234',
  overrides = {},
  jobOverrides = {},
}) {
  return {
    type: 'emergency-cleanup-proof',
    trigger,
    sessionId,
    cutoffBoundByParent: true,
    brokerCutoffTicks,
    expiredBeforeOrDuringCleanup: false,
    inBudgetVerified: true,
    allVerifiedEmpty: true,
    unresolvedCount: 0,
    jobs: [
      {
        jobId,
        scopeId,
        pid,
        identityToken,
        exited: true,
        verified: true,
        rootExited: true,
        descendantsChecked: true,
        assignedCount: 0,
        remainingPids: [],
        lateAfterCutoff: false,
        reason: null,
        ...jobOverrides,
      },
    ],
    ...overrides,
  };
}

test('V4-1: convertMsToStopwatchTicksConservativeR2 enforces exact floor((ms * frequency) / 1000.0) with boundary and overflow guards', () => {
  // Exact 5000ms at 10 MHz (standard Windows QPC frequency): MUST be 50,000,000 (NOT 50,000,000,000!)
  const fiveSec = convertMsToStopwatchTicksConservativeR2(5000, 10_000_000);
  assert.equal(fiveSec.ok, true);
  assert.equal(fiveSec.ticks, 50_000_000);
  assert.notEqual(fiveSec.ticks, 50_000_000_000, 'Must divide by 1000.0 (5000ms != 5000s)');

  // Zero ms -> 0 ticks
  assert.deepEqual(convertMsToStopwatchTicksConservativeR2(0, 10_000_000), { ok: true, ticks: 0, reason: null });

  // Conservative floor on fractional ticks: 1.9ms @ 1000Hz -> floor(1.9) = 1 (never 2!)
  assert.deepEqual(convertMsToStopwatchTicksConservativeR2(1.9, 1000), { ok: true, ticks: 1, reason: null });
  // 1ms @ 3333Hz -> floor(3.333) = 3
  assert.deepEqual(convertMsToStopwatchTicksConservativeR2(1, 3333), { ok: true, ticks: 3, reason: null });
  // Negative delta conservative floor: -0.1ms @ 1000Hz -> floor(-0.1) = -1
  assert.deepEqual(convertMsToStopwatchTicksConservativeR2(-0.1, 1000), { ok: true, ticks: -1, reason: null });

  // Reject NaN, Infinity, non-positive/non-integer frequency, and overflow (> 1e15 ticks)
  for (const [ms, freq] of [
    [Number.NaN, 10_000_000],
    [Number.POSITIVE_INFINITY, 10_000_000],
    [Number.NEGATIVE_INFINITY, 10_000_000],
    [5000, 0],
    [5000, -10_000_000],
    [5000, 1000.5],
    [1e13, 10_000_000],
    [-1e13, 10_000_000],
  ]) {
    const r = convertMsToStopwatchTicksConservativeR2(ms, freq);
    assert.equal(r.ok, false, `Expected failure for ms=${ms}, freq=${freq}`);
    assert.equal(r.ticks, null);
    assert.equal(r.reason, 'ARITHMETIC_UNREPRESENTABLE');
  }
});

test('V4-2: Golden source-derived C# Broker V4 wire literals match timing-r2-win32-job-broker-v4.cs exactly', () => {
  const src = fs.readFileSync(new URL('../native/timing-r2-win32-job-broker-v4.cs', import.meta.url), 'utf8');
  assert.ok(src.includes('\\"protocolVersion\\":5,\\"brokerVersion\\":4,\\"emergencyCleanupProofSupported\\":true'));
  assert.ok(src.includes('\\"cutoffBoundByParent\\":true'));
  assert.ok(src.includes('\\"type\\":\\"emergency-cleanup-proof\\"'));
  assert.ok(src.includes('\\"expiredBeforeOrDuringCleanup\\":'));
  assert.ok(src.includes('\\"inBudgetVerified\\":'));
  assert.ok(src.includes('\\"allVerifiedEmpty\\":'));
  assert.ok(src.includes('\\"unresolvedCount\\":'));
  assert.ok(src.includes('\\"lateAfterCutoff\\":'));
  assert.ok(src.includes('\\"reason\\":\\"PROOF_FRAME_TOO_LARGE\\",\\"jobs\\":[]'));
  assert.equal(BROKER_V4_SOURCE_SHA.length, 64);
});

test('V4-3: Raw-Buffer positive controls for Check 10a (CONTROL_LINE_TOO_LARGE, proof before fatal:true, exit 1) and Check 10b (STDIN_EOF, exit 0) including fragmented chunks', async () => {
  const verifier = createBrokerV4EmergencyExitVerifierR2();

  // 10a: Fragmented raw UTF-8 buffer emitting emergency-cleanup-proof BEFORE fatal:true, exit code 1
  {
    const ctx = await setupLaunchedJobAndBoundCutoff();
    assert.equal(ctx.client.activeJobIds.has(ctx.jobId), true);
    assert.equal(ctx.client.cutoffAcknowledged, true);

    const proof = makeValidEmergencyProof({
      trigger: 'CONTROL_LINE_TOO_LARGE',
      sessionId: ctx.sessionId,
      brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
      jobId: ctx.jobId,
      pid: ctx.pid,
      identityToken: ctx.identityToken,
    });
    const combinedRaw = Buffer.from(
      `${JSON.stringify(proof)}\n{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}\n`,
      'utf8',
    );
    assert.ok(Buffer.byteLength(JSON.stringify(proof), 'utf8') <= MAX_CONTROL_LINE_BYTES_V4);

    // Deliver in fragmented raw chunks across the newline boundary!
    const mid = Math.floor(combinedRaw.length / 3);
    ctx.emitRaw(combinedRaw.subarray(0, mid));
    ctx.emitRaw(combinedRaw.subarray(mid, mid * 2));
    ctx.emitRaw(combinedRaw.subarray(mid * 2));
    ctx.emitClose(1, null);
    await ctx.client.exitPromise;

    assert.equal(ctx.client.protocolFault?.reason, 'CONTROL_LINE_TOO_LARGE');
    assert.equal(ctx.client.activeJobIds.has(ctx.jobId), true, 'activeJobIds MUST remain owned until verifier validates proof');

    const res = await verifier({
      handle: ctx.handle,
      broker: ctx.client,
      trigger: 'CONTROL_LINE_TOO_LARGE',
      expectedJobIds: [ctx.jobId],
      deadlineAt: ctx.cleanupDeadlineParentMs,
      cleanupDeadlineEpochMs: ctx.cleanupDeadlineEpochMs,
    });
    assert.equal(res.ok, true);
    assert.equal(res.verified, true);
    assert.equal(res.exited, true);
    assert.equal(res.rootExited, true);
    assert.equal(res.descendantsChecked, true);
    assert.equal(res.assignedCount, 0);
    assert.deepEqual(res.remainingPids, []);
    assert.equal(res.cutoffBoundByParent, true);
    assert.equal(ctx.client.activeJobIds.has(ctx.jobId), false, 'activeJobIds cleared ONLY after full proof verification');
  }

  // 10b: STDIN_EOF emitting emergency-cleanup-proof and exiting cleanly with code 0
  {
    const ctx = await setupLaunchedJobAndBoundCutoff({ sessionId: 'sess-v4-eof', jobId: 'job-2', pid: 82222 });
    const proof = makeValidEmergencyProof({
      trigger: 'STDIN_EOF',
      sessionId: ctx.sessionId,
      brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
      jobId: ctx.jobId,
      pid: ctx.pid,
      identityToken: ctx.identityToken,
    });
    ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
    ctx.emitClose(0, null);
    await ctx.client.exitPromise;

    const res = await verifier({
      handle: ctx.handle,
      broker: ctx.client,
      trigger: 'STDIN_EOF',
      expectedJobIds: [ctx.jobId],
      deadlineAt: ctx.cleanupDeadlineParentMs,
      cleanupDeadlineEpochMs: ctx.cleanupDeadlineEpochMs,
    });
    assert.equal(res.ok, true);
    assert.equal(res.verified, true);
    assert.equal(res.trigger, 'STDIN_EOF');
    assert.equal(ctx.client.activeJobIds.size, 0);
  }
});

test('V4-4: Adversarial raw-Buffer matrix fails closed and ALWAYS retains activeJobIds ownership on every invalid/missing/stale/replayed proof', async () => {
  const verifier = createBrokerV4EmergencyExitVerifierR2();

  const cases = [
    {
      name: 'broker crash / exit with NO emergency-cleanup-proof frame',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        ctx.emitClose(1, null);
        return { ctx, trigger: 'CONTROL_LINE_TOO_LARGE', expectedReason: 'EMERGENCY_PROOF_FRAME_MISSING' };
      },
    },
    {
      name: 'proof emitted AFTER fatal:true (dropped by protocolFault)',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'CONTROL_LINE_TOO_LARGE',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(
          Buffer.from(`{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}\n${JSON.stringify(proof)}\n`, 'utf8'),
        );
        ctx.emitClose(1, null);
        return { ctx, trigger: 'CONTROL_LINE_TOO_LARGE', expectedReason: 'EMERGENCY_PROOF_FRAME_MISSING' };
      },
    },
    {
      name: 'duplicate / replayed emergency-cleanup-proof frame',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_REPLAY_DETECTED' };
      },
    },
    {
      name: 'unacknowledged / missing parent cutoff binding before emergency exit',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff({ bindCutoff: false });
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: 50_100_000,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          overrides: { cutoffBoundByParent: false },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_CUTOFF_NOT_ACKNOWLEDGED' };
      },
    },
    {
      name: 'broker fallback proof with cutoffBoundByParent:false despite earlier ack',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          overrides: { cutoffBoundByParent: false },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_CUTOFF_NOT_BOUND_BY_PARENT' };
      },
    },
    {
      name: 'brokerCutoffTicks mismatch against acknowledged cutoff',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks + 999999,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_CUTOFF_NOT_BOUND_BY_PARENT' };
      },
    },
    {
      name: 'wrong broker OS exitCode (0 instead of 1 on CONTROL_LINE_TOO_LARGE)',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'CONTROL_LINE_TOO_LARGE',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'CONTROL_LINE_TOO_LARGE', expectedReason: 'BROKER_UNEXPECTED_EXIT_CODE:0' };
      },
    },
    {
      name: 'wrong sessionId in emergency proof',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: 'different-session',
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_SESSION_MISMATCH' };
      },
    },
    {
      name: 'wrong trigger in emergency proof',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(1, null);
        return { ctx, trigger: 'CONTROL_LINE_TOO_LARGE', expectedReason: 'EMERGENCY_PROOF_TRIGGER_MISMATCH:STDIN_EOF' };
      },
    },
    {
      name: 'R1a schema check: missing remainingPids property on raw wire buffer',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        delete proof.jobs[0].remainingPids;
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA' };
      },
    },
    {
      name: 'R1a schema check: remainingPids: null',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          jobOverrides: { remainingPids: null },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA' };
      },
    },
    {
      name: 'R1a schema check: remainingPids: "invalid"',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          jobOverrides: { remainingPids: 'invalid' },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA' };
      },
    },
    {
      name: 'R1a schema check: remainingPids: {}',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          jobOverrides: { remainingPids: {} },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA' };
      },
    },
    {
      name: 'non-empty remainingPids [999]',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          jobOverrides: { remainingPids: [999] },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_JOB_NOT_VERIFIED' };
      },
    },
    {
      name: 'negative assignedCount (-1)',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
          jobOverrides: { assignedCount: -1 },
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_INVALID_ASSIGNED_COUNT' };
      },
    },
    {
      name: 'compact PROOF_FRAME_TOO_LARGE negative frame',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        ctx.emitJson({
          type: 'emergency-cleanup-proof',
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          cutoffBoundByParent: true,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          expiredBeforeOrDuringCleanup: true,
          inBudgetVerified: false,
          allVerifiedEmpty: false,
          unresolvedCount: 1,
          reason: 'PROOF_FRAME_TOO_LARGE',
          jobs: [],
        });
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'PROOF_FRAME_TOO_LARGE' };
      },
    },
    {
      name: 'duplicate jobId entry in jobs[]',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        proof.jobs.push({ ...proof.jobs[0] });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_DUPLICATE_JOB_ID:job-1' };
      },
    },
    {
      name: 'unseen / extra jobId entry in jobs[]',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        proof.jobs.push({ ...proof.jobs[0], jobId: 'job-stray' });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_UNSEEN_JOB_ID:job-stray' };
      },
    },
    {
      name: 'missing owned jobId from jobs[] when second job is tracked in activeJobIds',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        ctx.client.activeJobIds.add('job-missing-2');
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_PROOF_MISSING_OWNED_JOB:job-missing-2' };
      },
    },
    {
      name: 'mismatched identityToken / pid',
      run: async () => {
        const ctx = await setupLaunchedJobAndBoundCutoff();
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: 'wrong-identity',
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'EMERGENCY_CLEANUP_PROOF_IDENTITY_MISMATCH' };
      },
    },
    {
      name: 'parent monotonic clock expired at proof receipt even though broker claims inBudgetVerified:true',
      run: async () => {
        const clock = createManualClock(1000);
        const ctx = await setupLaunchedJobAndBoundCutoff({ clock });
        clock.advance(5000); // now === cleanupDeadlineParentMs (at cutoff -> expired!)
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'STALE_EMERGENCY_EXIT_PROOF' };
      },
    },
    {
      name: 'parent monotonic clock expired before verify call even though proof arrived in-budget',
      run: async () => {
        const clock = createManualClock(1000);
        const ctx = await setupLaunchedJobAndBoundCutoff({ clock });
        const proof = makeValidEmergencyProof({
          trigger: 'STDIN_EOF',
          sessionId: ctx.sessionId,
          brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
          jobId: ctx.jobId,
          pid: ctx.pid,
          identityToken: ctx.identityToken,
        });
        ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
        ctx.emitClose(0, null);
        clock.advance(5001); // past cutoff before verifier runs
        return { ctx, trigger: 'STDIN_EOF', expectedReason: 'STALE_EMERGENCY_EXIT_PROOF' };
      },
    },
  ];

  for (const c of cases) {
    const { ctx, trigger, expectedReason } = await c.run();
    await ctx.client.exitPromise;
    const res = await verifier({
      handle: ctx.handle,
      broker: ctx.client,
      trigger,
      expectedJobIds: [ctx.jobId],
      deadlineAt: ctx.cleanupDeadlineParentMs,
      cleanupDeadlineEpochMs: ctx.cleanupDeadlineEpochMs,
    });
    assert.equal(res.ok, false, `[${c.name}] expected ok=false`);
    assert.equal(res.verified, false, `[${c.name}] expected verified=false`);
    assert.equal(res.reason, expectedReason, `[${c.name}] expected reason ${expectedReason}, got ${res.reason}`);
    assert.equal(ctx.client.activeJobIds.has(ctx.jobId), true, `[${c.name}] MUST retain activeJobIds ownership`);
  }
});

test('V4-5: Win32JobBrokerClientV4 locks setCleanupCutoff write-once without extending on repeat calls and rejects V3 hello-ack', async () => {
  // 1. Repeat setCleanupCutoff keeps original cutoff & brokerCutoffTicks immutable (never renews!)
  {
    const clock = createManualClock(2000);
    const ctx = await setupLaunchedJobAndBoundCutoff({ clock });
    const origParentDeadline = ctx.client.lockedCleanupDeadlineParentMs;
    const origTicks = ctx.client.brokerCutoffTicks;

    clock.advance(2500);
    const repeat = await ctx.client.setCleanupCutoff({ cleanupDeadlineEpochMs: TIME_ORIGIN + clock.now() + 5000 });
    assert.equal(repeat.alreadyLocked, true);
    assert.equal(repeat.ok, true);
    assert.equal(repeat.cutoffAcknowledged, true);
    assert.equal(repeat.brokerCutoffTicks, origTicks);
    assert.equal(ctx.client.lockedCleanupDeadlineParentMs, origParentDeadline);
  }

  // 2. V3 hello-ack (protocolVersion:4, brokerVersion:3) is rejected by Win32JobBrokerClientV4
  {
    const h = createRawV4PipeClient();
    h.setHandler((line) => {
      const msg = JSON.parse(line);
      h.emitJson({
        reqId: msg.reqId,
        ok: true,
        type: 'hello-ack',
        protocolVersion: 4,
        brokerVersion: 3,
        pinnedHelperSha256: HELPER_SHA,
        sessionId: msg.sessionId,
        brokerPid: 77700,
        mode: 'controlled-self-test-v2',
        brokerHelloTick: 100000,
        brokerTickFrequency: 10_000_000,
      });
    });
    await assert.rejects(() => h.client.hello('v3-reject-test'), /TIMING_R2_BROKER_HELLO_INVALID/);
  }
});

test('V4-6: Caller deadlines may shorten, NEVER extend, the acknowledged immutable cutoff (raw-Buffer client + real CLI verifier)', async () => {
  const verifier = createBrokerV4EmergencyExitVerifierR2();

  // Helper: starts at t=1000ms, locks acknowledged cutoff at t=6000ms (epoch = TIME_ORIGIN + 6000),
  // delivers exact valid raw-Buffer emergency-cleanup-proof at receiveAtMs, then advances clock to verifyAtMs.
  const prepareTimedProof = async ({ receiveAtMs, verifyAtMs, trigger = 'STDIN_EOF' }) => {
    const clock = createManualClock(1000);
    const ctx = await setupLaunchedJobAndBoundCutoff({ clock });
    assert.equal(ctx.client.lockedCleanupDeadlineParentMs, 6000);
    assert.equal(ctx.client.lockedCleanupDeadlineEpochMs, TIME_ORIGIN + 6000);

    clock.advance(receiveAtMs - clock.now());
    const proof = makeValidEmergencyProof({
      trigger,
      sessionId: ctx.sessionId,
      brokerCutoffTicks: ctx.expectedBrokerCutoffTicks,
      jobId: ctx.jobId,
      pid: ctx.pid,
      identityToken: ctx.identityToken,
    });
    ctx.emitRaw(Buffer.from(`${JSON.stringify(proof)}\n`, 'utf8'));
    ctx.emitClose(trigger === 'CONTROL_LINE_TOO_LARGE' ? 1 : 0, null);
    await ctx.client.exitPromise;

    if (verifyAtMs > clock.now()) {
      clock.advance(verifyAtMs - clock.now());
    }
    return { ctx, trigger };
  };

  const assertRejectedBothPaths = async ({ label, receiveAtMs, verifyAtMs, deadlineAt, cleanupDeadlineEpochMs, expectedReason = 'STALE_EMERGENCY_EXIT_PROOF', mutateClient = null }) => {
    // Path 1: Direct Win32JobBrokerClientV4.getVerifiedEmergencyJobProof
    {
      const { ctx, trigger } = await prepareTimedProof({ receiveAtMs, verifyAtMs });
      if (mutateClient) mutateClient(ctx.client);
      const res = ctx.client.getVerifiedEmergencyJobProof({
        jobId: ctx.jobId,
        expectedTrigger: trigger,
        expectedPid: ctx.pid,
        expectedIdentityToken: ctx.identityToken,
        expectedExitCode: 0,
        expectedJobIds: [ctx.jobId],
        deadlineAt,
        cleanupDeadlineEpochMs,
      });
      assert.equal(res.ok, false, `[client:${label}] must fail closed`);
      assert.equal(res.verified, false, `[client:${label}] must return verified=false`);
      assert.equal(res.reason, expectedReason, `[client:${label}] expected ${expectedReason}, got ${res.reason}`);
      assert.equal(ctx.client.activeJobIds.has(ctx.jobId), true, `[client:${label}] must retain activeJobIds`);
    }

    // Path 2: Real CLI verifier wrapper createBrokerV4EmergencyExitVerifierR2()
    {
      const { ctx, trigger } = await prepareTimedProof({ receiveAtMs, verifyAtMs });
      if (mutateClient) mutateClient(ctx.client);
      const res = await verifier({
        handle: ctx.handle,
        broker: ctx.client,
        trigger,
        expectedJobIds: [ctx.jobId],
        deadlineAt,
        cleanupDeadlineEpochMs,
      });
      assert.equal(res.ok, false, `[verifier:${label}] must fail closed`);
      assert.equal(res.verified, false, `[verifier:${label}] must return verified=false`);
      assert.equal(res.reason, expectedReason, `[verifier:${label}] expected ${expectedReason}, got ${res.reason}`);
      assert.equal(ctx.client.activeJobIds.has(ctx.jobId), true, `[verifier:${label}] must retain activeJobIds`);
    }
  };

  // 1. Codex exact counterexample: proof received at 7000ms & verified at 7000ms (> stored 6000ms),
  //    caller passes widened deadlineAt=12000 and cleanupDeadlineEpochMs=TIME_ORIGIN+12000 -> MUST REJECT!
  await assertRejectedBothPaths({
    label: 'received+verified late (7000ms) with widened caller bounds (12000ms)',
    receiveAtMs: 7000,
    verifyAtMs: 7000,
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 12000,
  });

  // 2. Proof received BEFORE cutoff (5500ms) but verified AFTER cutoff (7000ms) with widened caller bounds -> MUST REJECT!
  await assertRejectedBothPaths({
    label: 'received in-budget (5500ms) but verified late (7000ms) with widened caller bounds',
    receiveAtMs: 5500,
    verifyAtMs: 7000,
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 12000,
  });

  // 3a. Mixed-clock attempt widening ONLY deadlineAt (cleanupDeadlineEpochMs omitted) -> MUST REJECT!
  await assertRejectedBothPaths({
    label: 'mixed-clock widen deadlineAt only (7000ms)',
    receiveAtMs: 7000,
    verifyAtMs: 7000,
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: undefined,
  });

  // 3b. Mixed-clock attempt widening ONLY cleanupDeadlineEpochMs (deadlineAt omitted) -> MUST REJECT!
  await assertRejectedBothPaths({
    label: 'mixed-clock widen cleanupDeadlineEpochMs only (7000ms)',
    receiveAtMs: 7000,
    verifyAtMs: 7000,
    deadlineAt: undefined,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 12000,
  });

  // 3c. Mixed-clock: widen deadlineAt (12000) while shortening cleanupDeadlineEpochMs (4000) on 4500ms proof -> MUST REJECT!
  await assertRejectedBothPaths({
    label: 'mixed-clock widen deadlineAt + shorten epoch bound (4500ms >= 4000ms)',
    receiveAtMs: 4500,
    verifyAtMs: 4500,
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 4000,
  });

  // 4. Exact-cutoff rejection (6000ms === stored 6000ms) even with widened caller bounds -> MUST REJECT!
  await assertRejectedBothPaths({
    label: 'exact-cutoff receipt+verify (6000ms) with widened caller bounds',
    receiveAtMs: 6000,
    verifyAtMs: 6000,
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 12000,
  });
  await assertRejectedBothPaths({
    label: 'exact-cutoff verify only (received 5999ms, verified 6000ms) with widened caller bounds',
    receiveAtMs: 5999,
    verifyAtMs: 6000,
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 12000,
  });

  // 5. Earlier caller bounds shorten the window: proof at 4500ms (< stored 6000ms) rejected when caller passes 4000ms!
  await assertRejectedBothPaths({
    label: 'earlier caller deadlineAt (4000ms) shortens stored 6000ms cutoff',
    receiveAtMs: 4500,
    verifyAtMs: 4500,
    deadlineAt: 4000,
    cleanupDeadlineEpochMs: undefined,
  });
  await assertRejectedBothPaths({
    label: 'earlier caller cleanupDeadlineEpochMs (4000ms) shortens stored 6000ms cutoff',
    receiveAtMs: 4500,
    verifyAtMs: 4500,
    deadlineAt: undefined,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 4000,
  });

  // 6. Missing/invalid stored cutoff or non-finite caller bound fails closed and retains ownership
  await assertRejectedBothPaths({
    label: 'missing stored lockedCleanupDeadlineParentMs',
    receiveAtMs: 2000,
    verifyAtMs: 2000,
    deadlineAt: 5000,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 5000,
    expectedReason: 'EMERGENCY_CUTOFF_NOT_ACKNOWLEDGED',
    mutateClient: (client) => {
      client.lockedCleanupDeadlineParentMs = null;
    },
  });
  await assertRejectedBothPaths({
    label: 'non-finite caller deadlineAt (Infinity)',
    receiveAtMs: 2000,
    verifyAtMs: 2000,
    deadlineAt: Number.POSITIVE_INFINITY,
    cleanupDeadlineEpochMs: TIME_ORIGIN + 5000,
    expectedReason: 'EMERGENCY_CUTOFF_INVALID_CALLER_BOUND',
  });

  // 7. In-budget positive control (received 3000ms, verified 3500ms < earlier 5000ms < stored 6000ms) through real verifier
  {
    const { ctx, trigger } = await prepareTimedProof({ receiveAtMs: 3000, verifyAtMs: 3500 });
    const res = await verifier({
      handle: ctx.handle,
      broker: ctx.client,
      trigger,
      expectedJobIds: [ctx.jobId],
      deadlineAt: 5000,
      cleanupDeadlineEpochMs: TIME_ORIGIN + 5000,
    });
    assert.equal(res.ok, true);
    assert.equal(res.verified, true);
    assert.equal(res.inBudget, true);
    assert.equal(ctx.client.activeJobIds.size, 0, 'Ownership cleared ONLY on valid in-budget proof');
  }
});
