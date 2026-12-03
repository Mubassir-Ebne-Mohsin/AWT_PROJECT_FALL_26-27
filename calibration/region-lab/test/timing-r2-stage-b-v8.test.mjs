import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import EventEmitter from 'node:events';
import { fileURLToPath } from 'node:url';
import { TIMING_R2_SHA, hashR2 } from '../lib/timing-r2-core.mjs';
import { fileHash } from '../lib/timing-r1-native-v3.mjs';
import {
  POWER_HELPER_V2_SOURCE_SHA,
  BROKER_V5_SOURCE_SHA,
  DEFAULT_POWER_HELPER_V2_SRC,
  DEFAULT_BROKER_V5_SRC,
  Win32JobBrokerClientV5,
  createBrokerV5EmergencyExitVerifierR2,
} from '../lib/timing-r2-win32-broker-client-v5.mjs';
import {
  PINNED_CSC_SHA256,
  buildStageBV8BinariesR2,
} from '../lib/timing-r2-stage-b-v8-runner.mjs';
import {
  STAGE_B_V8_PACKET_FORMAT,
  STAGE_B_V8_RECEIPT_REL,
  TIMING_SOURCE_ALLOWLIST_STAGE_B_V8_R2,
  executeStageBV8CliR2,
} from '../timing-feasibility-r2-stage-b-v8.mjs';
import {
  PHASE3_ORDERED_CHECK_SPECS_R2,
  PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2,
  PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2,
} from '../lib/timing-r2-stage-b-fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

function createVirtualClock(startMs = 0, { autoPump = true } = {}) {
  let nowMs = startMs;
  let nextId = 0;
  let pumping = false;
  const timers = new Map();

  const pump = () => {
    if (!autoPump || pumping) return;
    pumping = true;
    queueMicrotask(async () => {
      try {
        while (timers.size > 0) {
          await new Promise((r) => setImmediate(r));
          if (timers.size === 0) break;
          let earliest = null;
          for (const t of timers.values()) {
            if (!earliest || t.dueAt < earliest.dueAt || (t.dueAt === earliest.dueAt && t.id < earliest.id)) {
              earliest = t;
            }
          }
          if (!earliest) break;
          timers.delete(earliest.id);
          if (earliest.dueAt > nowMs) nowMs = earliest.dueAt;
          earliest.fn();
        }
      } finally {
        pumping = false;
        if (timers.size > 0) pump();
      }
    });
  };

  return {
    now: () => nowMs,
    advance: (ms) => {
      nowMs += ms;
    },
    setTimer: (fn, ms) => {
      const id = ++nextId;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      timers.set(id, { id, dueAt: nowMs + delay, fn });
      pump();
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
  };
}

function createFakeBrokerV5Transport({
  clock,
  mode = 'power-status-v2',
  helperSha = 'a'.repeat(64),
  helloOverrides = {},
  onVerify = null,
  emergencyTrigger = null,
} = {}) {
  const child = new EventEmitter();
  child.pid = 42000;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  let closed = false;
  let closing = false;
  const closeChild = (code) => {
    if (closed) return;
    closed = true;
    closing = true;
    child.emit('exit', code, null);
    child.emit('close', code, null);
  };
  child.kill = () => {
    if (closed || closing) return;
    closing = true;
    queueMicrotask(() => closeChild(1));
  };

  let sessionId = null;
  let helloTick = 10000000;
  const freq = 10000000;
  let brokerCutoffTicks = null;
  let jobSeq = 0;
  const jobs = new Map();
  let buf = '';

  const emit = (obj) => {
    if (closed) return;
    const raw = Buffer.from(`${JSON.stringify(obj)}\n`, 'utf8');
    queueMicrotask(() => {
      if (!closed) child.stdout.emit('data', raw);
    });
  };

  const emitEmergencyProofAndExit = (trigger, exitCode) => {
    if (closed || closing) return;
    closing = true;
    const proofJobs = [];
    for (const j of jobs.values()) {
      proofJobs.push({
        jobId: j.jobId,
        scopeId: j.scopeId,
        pid: j.pid,
        identityToken: j.identityToken,
        exited: true,
        verified: true,
        descendantsChecked: true,
        rootExited: true,
        lateAfterCutoff: false,
        assignedCount: 0,
        remainingPids: [],
        inBudget: true,
        reason: null,
      });
    }
    jobs.clear();
    const frames = [
      {
        type: 'emergency-cleanup-proof',
        sessionId,
        trigger,
        cutoffBoundByParent: brokerCutoffTicks !== null,
        brokerCutoffTicks,
        expiredBeforeOrDuringCleanup: false,
        inBudgetVerified: true,
        allVerifiedEmpty: true,
        unresolvedCount: 0,
        jobs: proofJobs,
      },
    ];
    if (trigger === 'CONTROL_LINE_TOO_LARGE') {
      frames.push({ ok: false, reason: 'CONTROL_LINE_TOO_LARGE', fatal: true });
    }
    queueMicrotask(() => {
      for (const f of frames) {
        child.stdout.emit('data', Buffer.from(`${JSON.stringify(f)}\n`, 'utf8'));
      }
      closeChild(exitCode);
    });
  };

  const processData = (chunk) => {
    if (closed) return;
    const str = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (Buffer.byteLength(buf + str, 'utf8') > 4096 && !str.includes('\n')) {
      emitEmergencyProofAndExit('CONTROL_LINE_TOO_LARGE', 1);
      return;
    }
    buf += str;
    while (true) {
      const nl = buf.indexOf('\n');
      if (nl < 0) break;
      const line = buf.slice(0, nl).replace(/\r$/, '');
      buf = buf.slice(nl + 1);
      if (Buffer.byteLength(line, 'utf8') > 4096) {
        emitEmergencyProofAndExit('CONTROL_LINE_TOO_LARGE', 1);
        return;
      }
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const reqId = msg.reqId;
      if (msg.type === 'hello') {
        sessionId = msg.sessionId;
        emit({
          reqId,
          ok: true,
          type: 'hello-ack',
          protocolVersion: 6,
          brokerVersion: 5,
          emergencyCleanupProofSupported: true,
          helperDetachedNoConsoleLaunch: true,
          remainingProcessImageTelemetrySupported: true,
          pinnedHelperSha256: helperSha,
          sessionId,
          brokerPid: child.pid,
          mode,
          brokerHelloTick: helloTick,
          brokerTickFrequency: freq,
          ...helloOverrides,
        });
      } else if (msg.type === 'set-cleanup-cutoff') {
        const ticks = helloTick + Math.floor((msg.cutoffDeltaFromHelloRecvMs * freq) / 1000);
        brokerCutoffTicks = ticks;
        emit({
          reqId,
          ok: true,
          expiredBeforeReceipt: false,
          cutoffBoundByParent: true,
          brokerCutoffTicks: ticks,
          brokerNowTicks: helloTick + 1000,
        });
      } else if (msg.type === 'launch') {
        if (msg.executable || msg.command || msg.args) {
          emit({ reqId, ok: false, reason: 'ARBITRARY_COMMAND_FORBIDDEN' });
          continue;
        }
        if (mode === 'power-status-v2') {
          if (msg.simulateAssignFailure !== undefined) {
            emit({ reqId, ok: false, reason: 'FAULT_HOOK_FORBIDDEN_IN_MODE' });
            continue;
          }
          if (msg.profile !== 'power_status_v2_exact') {
            emit({ reqId, ok: false, reason: 'WORKLOAD_NOT_ALLOWED' });
            continue;
          }
          if (helperSha !== 'a'.repeat(64)) {
            emit({ reqId, ok: false, reason: 'HELPER_BINARY_SHA256_MISMATCH' });
            continue;
          }
        }
        if (msg.simulateAssignFailure === true) {
          emit({
            reqId,
            ok: false,
            rolledBack: true,
            verified: true,
            rootExited: true,
            remainingPids: [],
            pid: 55000 + ++jobSeq,
            reason: 'ASSIGN_TO_JOB_FAILED_ROLLED_BACK',
          });
          continue;
        }
        const jobId = `job-${++jobSeq}`;
        const pid = 50000 + jobSeq;
        const identityToken = `${sessionId}:${jobId}:${pid}`;
        jobs.set(jobId, { jobId, scopeId: msg.scopeId, profile: msg.profile, pid, identityToken, verifyCalls: 0, terminated: false });
        emit({
          reqId,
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
        const j = jobs.get(msg.jobId);
        emit({ reqId, ok: true, state: 'running', jobId: j.jobId, pid: j.pid });
        clock.advance(20);
        if (j.profile === 'power_status_v2_exact') {
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 0, stdout: 'Online\n', stderr: '', outputBytes: 7, outputBudgetExceeded: false });
        } else if (j.profile === 'test_helper_unexpected_args') {
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 2, stdout: '', stderr: 'ERROR:UNEXPECTED_ARGS\n', outputBytes: 22, outputBudgetExceeded: false });
        } else if (j.profile === 'test_helper_nonzero_exit_and_malformed_output') {
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 1, stdout: 'INVALID_TOKEN\n', stderr: 'ERR_DIAG\n', outputBytes: 23, outputBudgetExceeded: false });
        } else if (j.profile === 'test_helper_oversize_output') {
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 0, stdout: 'A'.repeat(1024), stderr: '', outputBytes: 1024, outputBudgetExceeded: true });
        } else if (j.profile === 'test_helper_offline_parsing_fixture') {
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 0, stdout: 'Offline\n', stderr: '', outputBytes: 8, outputBudgetExceeded: false });
        } else if (j.profile === 'test_helper_unknown_parsing_fixture') {
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 0, stdout: 'Unknown\n', stderr: '', outputBytes: 8, outputBudgetExceeded: false });
        } else if (j.profile === 'test_spawn_grandchild_and_exit_root') {
          j.grandchildPid = j.pid + 1000;
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 0, stdout: `GRANDCHILD_PID=${j.grandchildPid}\n`, stderr: '', outputBytes: 24, outputBudgetExceeded: false });
        } else if (j.profile === 'test_breakaway_attempt') {
          j.grandchildPid = j.pid + 2000;
          emit({ type: 'job-exited', jobId: j.jobId, scopeId: j.scopeId, pid: j.pid, exitCode: 0, stdout: `BREAKAWAY_OK=0;BREAKAWAY_ERR=5;CONTAINED_PID=${j.grandchildPid}\n`, stderr: '', outputBytes: 50, outputBudgetExceeded: false });
        }
      } else if (msg.type === 'verify') {
        const j = jobs.get(msg.jobId);
        j.verifyCalls += 1;
        if (typeof onVerify === 'function') {
          const custom = onVerify({ reqId, job: j });
          if (custom) {
            if (custom.exited) jobs.delete(j.jobId);
            emit(custom);
            continue;
          }
        }
        if (j.grandchildPid && !j.terminated) {
          emit({
            reqId,
            ok: true,
            jobId: j.jobId,
            exited: false,
            verified: true,
            descendantsChecked: true,
            rootExited: true,
            assignedCount: 1,
            remainingPids: [j.grandchildPid],
            remainingProcessImages: [{ pid: j.grandchildPid, image: 'powershell.exe', win32Error: null }],
            win32Error: null,
            reason: 'OWNED_TREE_REMAINS',
          });
          continue;
        }
        jobs.delete(j.jobId);
        emit({
          reqId,
          ok: true,
          jobId: j.jobId,
          exited: true,
          verified: true,
          descendantsChecked: true,
          rootExited: true,
          assignedCount: 0,
          remainingPids: [],
          remainingProcessImages: [],
          win32Error: null,
          reason: null,
        });
      } else if (msg.type === 'terminate') {
        const j = jobs.get(msg.jobId);
        if (j) j.terminated = true;
        emit({ reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      } else if (msg.type === 'shutdown') {
        jobs.clear();
        queueMicrotask(() => {
          child.stdout.emit(
            'data',
            Buffer.from(
              `${JSON.stringify({
                reqId,
                ok: true,
                shutdown: true,
                expiredBeforeOrDuringShutdown: false,
                inBudgetVerified: true,
                allVerifiedEmpty: true,
                unresolvedCount: 0,
              })}\n`,
              'utf8',
            ),
          );
          closeChild(0);
        });
      }
    }
  };

  child.stdin = {
    destroyed: false,
    write: (chunk, enc, cb) => {
      processData(chunk);
      if (typeof enc === 'function') enc();
      else if (typeof cb === 'function') cb();
      return true;
    },
    end: () => {
      if (child.stdin.destroyed) return;
      child.stdin.destroyed = true;
      if (closed || closing) return;
      if (jobs.size > 0 || emergencyTrigger === 'STDIN_EOF') {
        emitEmergencyProofAndExit('STDIN_EOF', 0);
      } else {
        closing = true;
        queueMicrotask(() => closeChild(0));
      }
    },
    destroy: () => {
      child.stdin.end();
    },
  };

  return child;
}

test('V8-1: C# static contracts for Helper V2 (/target:winexe) and Broker V5 (DETACHED_PROCESS + process-image telemetry) & preserved V7 C#', () => {
  assert.equal(fileHash(DEFAULT_POWER_HELPER_V2_SRC), POWER_HELPER_V2_SOURCE_SHA);
  assert.equal(fileHash(DEFAULT_BROKER_V5_SRC), BROKER_V5_SOURCE_SHA);

  // Frozen V7 C# sources remain untouched byte-for-byte
  assert.equal(
    fileHash(path.resolve(repoRoot, 'calibration/region-lab/native/timing-r2-win32-power-status.cs')),
    'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36',
  );
  assert.equal(
    fileHash(path.resolve(repoRoot, 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs')),
    '636018e8440bd3e2d447da3454361528beb8db8b04d55fda5150926c86865ac8',
  );

  const helperCs = fs.readFileSync(DEFAULT_POWER_HELPER_V2_SRC, 'utf8');
  assert.match(helperCs, /GetSystemPowerStatus/);
  assert.match(helperCs, /GetStdHandle/);
  assert.match(helperCs, /WriteFile/);
  assert.match(helperCs, /STD_OUTPUT_HANDLE = -11/);
  assert.match(helperCs, /STD_ERROR_HANDLE = -12/);
  assert.match(helperCs, /"Online\\n"/);
  assert.match(helperCs, /"Offline\\n"/);
  assert.match(helperCs, /"Unknown\\n"/);
  assert.match(helperCs, /"ERROR:UNEXPECTED_ARGS\\n"/);
  assert.doesNotMatch(helperCs, /\bConsole\./, 'Helper V2 must not invoke System.Console');
  assert.doesNotMatch(helperCs, /\bProcess\.Start\b/, 'Helper V2 must not spawn child processes');

  const brokerCs = fs.readFileSync(DEFAULT_BROKER_V5_SRC, 'utf8');
  assert.match(brokerCs, /HelperBinaryName = "timing-r2-win32-power-status-v2\.exe"/);
  assert.match(brokerCs, /DETACHED_PROCESS = 0x00000008/);
  assert.match(brokerCs, /PROCESS_QUERY_LIMITED_INFORMATION = 0x1000/);
  assert.match(brokerCs, /QueryFullProcessImageNameW/);
  assert.match(brokerCs, /OpenProcess/);
  assert.match(brokerCs, /\\"protocolVersion\\":6,\\"brokerVersion\\":5/);
  assert.match(brokerCs, /\\"helperDetachedNoConsoleLaunch\\":true/);
  assert.match(brokerCs, /\\"remainingProcessImageTelemetrySupported\\":true/);
  assert.match(brokerCs, /isHelperLaunch \? NativeMethods\.DETACHED_PROCESS : NativeMethods\.CREATE_NO_WINDOW/);
  assert.match(brokerCs, /remainingProcessImages/);
  assert.match(brokerCs, /TryConvertMsToTicksConservative/);
  assert.match(brokerCs, /EmergencyCleanupAllJobs/);
});

test('V8-2: Win32JobBrokerClientV5 enforces protocolVersion=6, brokerVersion=5, and V5 capability flags', async () => {
  const clock = createVirtualClock(100);
  const receipt = { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true };

  // Valid V5 hello succeeds
  const okClient = new Win32JobBrokerClientV5({
    receipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: 'a'.repeat(64),
    syntheticTransport: true,
    now: clock.now,
    timeOrigin: 1000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    transportFactory: () => createFakeBrokerV5Transport({ clock }),
  });
  okClient.start();
  const anchor = await okClient.hello('v8-hello-ok');
  assert.equal(anchor.protocolVersion, 6);
  assert.equal(anchor.brokerVersion, 5);
  assert.equal(anchor.helperDetachedNoConsoleLaunch, true);
  assert.equal(anchor.remainingProcessImageTelemetrySupported, true);
  await okClient.shutdown({ cleanupDeadlineEpochMs: 6000 });

  // V4 hello rejected
  for (const badOverride of [
    { protocolVersion: 5, brokerVersion: 4 },
    { helperDetachedNoConsoleLaunch: false },
    { remainingProcessImageTelemetrySupported: false },
  ]) {
    const badClient = new Win32JobBrokerClientV5({
      receipt,
      mode: 'power-status-v2',
      expectedHelperBinarySha256: 'a'.repeat(64),
      syntheticTransport: true,
      now: clock.now,
      timeOrigin: 1000,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      transportFactory: () => createFakeBrokerV5Transport({ clock, helloOverrides: badOverride }),
    });
    badClient.start();
    await assert.rejects(badClient.hello('v8-hello-bad'), /BROKER_HELLO_INVALID/);
    badClient.child.stdin.end();
  }
});

test('V8-3: Win32JobBrokerClientV5 surfaces remainingProcessImages and win32Error without weakening OWNED_TREE_REMAINS or coercing null to 0', async () => {
  const clock = createVirtualClock(100);
  const receipt = { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true };

  let scenario = 'h2';
  const client = new Win32JobBrokerClientV5({
    receipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: 'a'.repeat(64),
    syntheticTransport: true,
    now: clock.now,
    timeOrigin: 1000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    transportFactory: () =>
      createFakeBrokerV5Transport({
        clock,
        onVerify: ({ reqId, job }) => {
          if (scenario === 'h2' && job.verifyCalls === 1) {
            return {
              reqId,
              ok: true,
              jobId: job.jobId,
              exited: false,
              verified: true,
              descendantsChecked: true,
              rootExited: true,
              assignedCount: 1,
              remainingPids: [16588],
              remainingProcessImages: [{ pid: 16588, image: 'conhost.exe', win32Error: null }],
              win32Error: null,
              reason: 'OWNED_TREE_REMAINS',
            };
          }
          if (scenario === 'h3' && job.verifyCalls === 1) {
            return {
              reqId,
              ok: true,
              jobId: job.jobId,
              exited: false,
              verified: false,
              descendantsChecked: false,
              rootExited: false,
              remainingPids: [job.pid],
              remainingProcessImages: [],
              win32Error: 5,
              reason: 'JOB_QUERY_FAILED',
            };
          }
          return null;
        },
      }),
  });
  client.start();
  await client.hello('v8-verify-telemetry');

  // Case A: H2 non-root conhost.exe remains fail-closed + surfaces process image + win32Error === null
  const q1 = await client.launchContainedQuery({
    scopeId: 'q1',
    profile: 'power_status_v2_exact',
    role: 'common',
    generation: 'g1',
    deadlineAt: clock.now() + 5000,
    cleanupDeadlineEpochMs: 1000 + clock.now() + 5000,
  });
  await q1.completion;
  const p1 = await client.verifyJob(q1.containerId, { deadlineAt: clock.now() + 5000, cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });
  assert.equal(p1.exited, false);
  assert.equal(p1.verified, false);
  assert.equal(p1.reason, 'OWNED_TREE_REMAINS');
  assert.deepEqual(p1.remainingPids, [16588]);
  assert.deepEqual(p1.remainingProcessImages, [{ pid: 16588, image: 'conhost.exe', win32Error: null }]);
  assert.equal(p1.win32Error, null);
  await client.terminateJob(q1.containerId, { deadlineAt: clock.now() + 5000, cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });
  const p1After = await client.verifyJob(q1.containerId, { deadlineAt: clock.now() + 5000, cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });
  assert.equal(p1After.exited, true);
  assert.equal(p1After.verified, true);
  assert.deepEqual(p1After.remainingProcessImages, []);
  assert.equal(p1After.win32Error, null);

  // Case B: H3 JOB_QUERY_FAILED surfaces win32Error: 5
  scenario = 'h3';
  const q2 = await client.launchContainedQuery({
    scopeId: 'q2',
    profile: 'power_status_v2_exact',
    role: 'common',
    generation: 'g1',
    deadlineAt: clock.now() + 5000,
    cleanupDeadlineEpochMs: 1000 + clock.now() + 5000,
  });
  await q2.completion;
  const p2 = await client.verifyJob(q2.containerId, { deadlineAt: clock.now() + 5000, cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });
  assert.equal(p2.exited, false);
  assert.equal(p2.verified, false);
  assert.equal(p2.reason, 'JOB_QUERY_FAILED');
  assert.equal(p2.win32Error, 5);
  await client.terminateJob(q2.containerId, { deadlineAt: clock.now() + 5000, cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });
  await client.verifyJob(q2.containerId, { deadlineAt: clock.now() + 5000, cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });

  assert.equal(client.verifyDiagnostics.length, 2);
  assert.equal(client.verifyDiagnostics[0].remainingProcessImages[0].image, 'conhost.exe');
  assert.equal(client.verifyDiagnostics[1].win32Error, 5);
  await client.shutdown({ cleanupDeadlineEpochMs: 1000 + clock.now() + 5000 });
});

test('V8-4: Win32JobBrokerClientV5 retains V4 immutable emergency cutoff clamping (widened caller bounds fail closed)', async () => {
  const clock = createVirtualClock(1000, { autoPump: false });
  const receipt = { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: true };
  const client = new Win32JobBrokerClientV5({
    receipt,
    mode: 'controlled-self-test-v2',
    expectedHelperBinarySha256: 'a'.repeat(64),
    syntheticTransport: true,
    now: clock.now,
    timeOrigin: 10000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    transportFactory: () => createFakeBrokerV5Transport({ clock, mode: 'controlled-self-test-v2', emergencyTrigger: 'STDIN_EOF' }),
  });
  client.start();
  await client.hello('v8-cutoff-clamp');
  const q = await client.launchContainedQuery({
    scopeId: 'slow-1',
    profile: 'test_slow_exit_for_cutoff',
    role: 'common',
    generation: 'g1',
    deadlineAt: 6000,
    cleanupDeadlineEpochMs: 16000,
  });
  // Lock cutoff at parentMs 6000 (epoch 16000)
  const ack = await client.setCleanupCutoff({ cleanupDeadlineEpochMs: 16000 });
  assert.equal(ack.cutoffAcknowledged, true);

  // Advance PAST stored cutoff (7000 > 6000), trigger EOF emergency proof
  clock.advance(6000);
  client.destroyStdinForEof();
  await client.exitPromise;

  // Attempt to widen caller bounds to 12000 / 22000 -> MUST still reject as stale and retain ownership
  const verifier = createBrokerV5EmergencyExitVerifierR2();
  const res = await verifier({
    handle: q,
    broker: client,
    mode: 'controlled-self-test-v2',
    trigger: 'STDIN_EOF',
    expectedJobIds: [q.containerId],
    deadlineAt: 12000,
    cleanupDeadlineEpochMs: 22000,
  });
  assert.equal(res.ok, false);
  assert.equal(res.verified, false);
  assert.equal(res.reason, 'STALE_EMERGENCY_EXIT_PROOF');
  assert.equal(client.activeJobIds.has(q.containerId), true);
});

test('V8-5: buildStageBV8BinariesR2 enforces /target:winexe for Helper V2, /target:exe for Broker V5, PINNED_CSC_SHA256, and preserves V1/V2/V7 frozen binaries', () => {
  const receipt = {
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageBPacketSha256: 'c'.repeat(64),
  };
  const makePacket = () => ({
    parentsAndAcceptedStageAProvenance: {
      preservedPriorFrozenBinaries: {
        brokerV1Binary: { file: 'v1.exe', sha256: '1'.repeat(64) },
        brokerV2Binary: { file: 'v2.exe', sha256: '2'.repeat(64) },
        v7PowerHelperBinary: { file: 'v7-helper.exe', sha256: '3'.repeat(64) },
        v7BrokerV4Binary: { file: 'v7-broker.exe', sha256: '4'.repeat(64) },
      },
    },
    buildAndFreezeSpec: {
      compiler: {
        executable: 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',
        version: '14.8.10001.0',
        sha256: PINNED_CSC_SHA256,
        requiredCommonFlags: ['/nologo', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-'],
      },
      oneBuildFreezePolicy: { perTargetBuildWatchdogMs: 30000 },
      orderedBuildTargets: [
        {
          id: 'build_power_status_helper_v2',
          sourceFile: 'helper-v2.cs',
          sourceSha256: POWER_HELPER_V2_SOURCE_SHA,
          outputBinaryFile: 'helper-v2.exe',
          exactCommandArgs: ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-', '/out:helper-v2.exe', 'helper-v2.cs'],
          exclusiveProvenanceFile: 'helper-v2-prov.json',
        },
        {
          id: 'build_job_broker_v5',
          sourceFile: 'broker-v5.cs',
          sourceSha256: BROKER_V5_SOURCE_SHA,
          outputBinaryFile: 'broker-v5.exe',
          exactCommandArgs: ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-', '/out:broker-v5.exe', 'broker-v5.cs'],
          exclusiveProvenanceFile: 'broker-v5-prov.json',
        },
      ],
    },
  });

  const makeMockFs = () => {
    const files = new Map([
      ['C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe', PINNED_CSC_SHA256],
      [path.resolve('/fake-root', 'v1.exe'), '1'.repeat(64)],
      [path.resolve('/fake-root', 'v2.exe'), '2'.repeat(64)],
      [path.resolve('/fake-root', 'v7-helper.exe'), '3'.repeat(64)],
      [path.resolve('/fake-root', 'v7-broker.exe'), '4'.repeat(64)],
      [path.resolve('/fake-root', 'helper-v2.cs'), POWER_HELPER_V2_SOURCE_SHA],
      [path.resolve('/fake-root', 'broker-v5.cs'), BROKER_V5_SOURCE_SHA],
    ]);
    const written = new Map();
    return {
      files,
      written,
      existsFn: (p) => files.has(p) || written.has(p),
      hashFn: (p) => files.get(p) ?? hashR2(written.get(p)),
      writeExclusiveFn: (p, text) => {
        if (written.has(p)) throw new Error('EEXIST:' + p);
        written.set(p, text);
      },
      spawnCompiler: (_exe, args) => {
        const outArg = args.find((a) => a.startsWith('/out:')).slice(5);
        files.set(path.resolve('/fake-root', outArg), outArg.includes('helper') ? 'a'.repeat(64) : 'b'.repeat(64));
        return { status: 0, stdout: '', stderr: '' };
      },
    };
  };

  // Positive build
  const okFs = makeMockFs();
  const built = buildStageBV8BinariesR2({
    packet: makePacket(),
    packetSha256: 'c'.repeat(64),
    receipt,
    root: '/fake-root',
    ...okFs,
  });
  assert.equal(built.helperBinarySha256, 'a'.repeat(64));
  assert.equal(built.brokerV5BinarySha256, 'b'.repeat(64));
  assert.equal(okFs.written.size, 2);

  // Reject /target:exe on Helper V2 (must be /target:winexe!)
  const badHelperTarget = makePacket();
  badHelperTarget.buildAndFreezeSpec.orderedBuildTargets[0].exactCommandArgs[1] = '/target:exe';
  assert.throws(
    () => buildStageBV8BinariesR2({ packet: badHelperTarget, packetSha256: 'c'.repeat(64), receipt, root: '/fake-root', ...makeMockFs() }),
    /HELPER_V2_WINEXE_TARGET_REQUIRED/,
  );

  // Reject /deterministic flag
  const detPacket = makePacket();
  detPacket.buildAndFreezeSpec.orderedBuildTargets[1].exactCommandArgs.push('/deterministic');
  assert.throws(
    () => buildStageBV8BinariesR2({ packet: detPacket, packetSha256: 'c'.repeat(64), receipt, root: '/fake-root', ...makeMockFs() }),
    /TARGET_DETERMINISTIC_FORBIDDEN/,
  );

  // Reject V7 frozen binary drift
  const driftFs = makeMockFs();
  driftFs.files.set(path.resolve('/fake-root', 'v7-broker.exe'), '9'.repeat(64));
  assert.throws(
    () => buildStageBV8BinariesR2({ packet: makePacket(), packetSha256: 'c'.repeat(64), receipt, root: '/fake-root', ...driftFs }),
    /PRIOR_FROZEN_BINARY_DRIFT/,
  );
});

test('V8-6: executeStageBV8CliR2 runs Phases 1-3 end-to-end synthetically with disposable V8 receipt and fake Broker V5', async () => {
  const clock = createVirtualClock(100);
  const packetObj = {
    format: STAGE_B_V8_PACKET_FORMAT,
    authorization: {
      stageBCompilationAndNativeAuthorized: false,
      attemptsAuthorized: 0,
      stageCPhysicalCampaignAuthorized: false,
      automaticRetry: false,
      r2ConsumptionLedgerMustRemainAbsent: true,
    },
    parentsAndAcceptedStageAProvenance: {
      preservedPriorFrozenBinaries: {
        brokerV1Binary: { file: 'v1.exe', sha256: '1'.repeat(64) },
        brokerV2Binary: { file: 'v2.exe', sha256: '2'.repeat(64) },
        v7PowerHelperBinary: { file: 'v7-helper.exe', sha256: '3'.repeat(64) },
        v7BrokerV4Binary: { file: 'v7-broker.exe', sha256: '4'.repeat(64) },
      },
    },
    pinnedStageBExecutableHarness: {
      stageBSourceClosurePins: Object.fromEntries(TIMING_SOURCE_ALLOWLIST_STAGE_B_V8_R2.map((rel) => [rel, 'd'.repeat(64)])),
      stageBSourceClosureInventorySha256: '',
    },
    buildAndFreezeSpec: {
      compiler: {
        executable: 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',
        version: '14.8.10001.0',
        sha256: PINNED_CSC_SHA256,
        requiredCommonFlags: ['/nologo', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-'],
      },
      oneBuildFreezePolicy: { perTargetBuildWatchdogMs: 30000 },
      orderedBuildTargets: [
        {
          id: 'build_power_status_helper_v2',
          sourceFile: 'helper-v2.cs',
          sourceSha256: POWER_HELPER_V2_SOURCE_SHA,
          outputBinaryFile: 'helper-v2.exe',
          exactCommandArgs: ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-', '/out:helper-v2.exe', 'helper-v2.cs'],
          exclusiveProvenanceFile: 'out/helper-v2-prov.json',
        },
        {
          id: 'build_job_broker_v5',
          sourceFile: 'broker-v5.cs',
          sourceSha256: BROKER_V5_SOURCE_SHA,
          outputBinaryFile: 'broker-v5.exe',
          exactCommandArgs: ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-', '/out:broker-v5.exe', 'broker-v5.cs'],
          exclusiveProvenanceFile: 'out/broker-v5-prov.json',
        },
      ],
    },
    hostGatesAndResourceBudgets: {
      maxStageBWallClockBudgetMs: 180000,
      maxSinglePhaseWatchdogMs: 60000,
      exclusiveOutputDirectory: 'out',
      exclusiveSummaryFile: 'out/stage-b-validation-summary.json',
      exclusiveVerifyDiagnosticsFile: 'out/broker-v5-verify-diagnostics.json',
    },
    isolatedNativeValidationPlan: {
      orderedPhases: [
        { phase: 1, exclusiveResultFile: 'out/phase1-sequential-real-helper.json' },
        { phase: 2, exclusiveResultFile: 'out/phase2-dual-sampler-real-helper.json' },
        {
          phase: 3,
          totalExpectedChildLaunches: PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2,
          totalExpectedPreLaunchRejectedRpcs: PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2,
          orderedChecks: PHASE3_ORDERED_CHECK_SPECS_R2,
          exclusiveResultFile: 'out/phase3-controlled-fixtures-and-containment.json',
        },
      ],
    },
    decisionAndStoppingRules: {
      numericalSufficientMarginCriterion: {
        requiredPhase3PassCount: 10,
        requiredPhase3TotalCount: 10,
        phase1SessionFirstSample0: { operator: '<=', limitMs: 600 },
        phase1SessionSubsequentWarmMax: { operator: '<=', limitMs: 400 },
        phase1SessionSubsequentWarmP95: { operator: '<=', limitMs: 250 },
        phase2DualSamplerMax: { operator: '<=', limitMs: 500 },
        passClassification: 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN',
        failMarginClassification: 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE',
      },
    },
  };
  packetObj.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 = hashR2(
    packetObj.pinnedStageBExecutableHarness.stageBSourceClosurePins,
  );
  const packetText = JSON.stringify(packetObj);
  const packetSha = hashR2(packetText);

  const files = new Map([
    [path.resolve('/fake-v8', 'packet.json'), packetText],
    ['C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe', PINNED_CSC_SHA256],
    [path.resolve('/fake-v8', 'v1.exe'), '1'.repeat(64)],
    [path.resolve('/fake-v8', 'v2.exe'), '2'.repeat(64)],
    [path.resolve('/fake-v8', 'v7-helper.exe'), '3'.repeat(64)],
    [path.resolve('/fake-v8', 'v7-broker.exe'), '4'.repeat(64)],
    [path.resolve('/fake-v8', 'helper-v2.cs'), POWER_HELPER_V2_SOURCE_SHA],
    [path.resolve('/fake-v8', 'broker-v5.cs'), BROKER_V5_SOURCE_SHA],
  ]);
  for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_B_V8_R2) {
    files.set(path.resolve('/fake-v8', rel), 'd'.repeat(64));
  }
  const written = new Map();

  const receipt = {
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: false,
    stageBV8Format: 'stressforge-timing-feasibility-r2-stage-b-v8-receipt-v1',
    stageBPacketSha256: packetSha,
    attemptsAuthorized: 1,
    automaticRetry: false,
  };

  const res = await executeStageBV8CliR2({
    argv: ['--build-and-validate', 'packet.json'],
    root: '/fake-v8',
    readReceipt: () => receipt,
    existsFn: (p) => files.has(p) || written.has(p),
    readFileFn: (p) => files.get(p) ?? written.get(p),
    hashFn: (p) => {
      const v = files.get(p);
      if (typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)) return v;
      return hashR2(v ?? written.get(p));
    },
    writeExclusiveFn: (p, text) => {
      if (written.has(p)) throw new Error('EEXIST:' + p);
      written.set(p, text);
    },
    verifyImportClosureFn: () => ({ verified: true, missing: [], closureCount: 33 }),
    spawnCompiler: (_exe, args) => {
      const outArg = args.find((a) => a.startsWith('/out:')).slice(5);
      files.set(path.resolve('/fake-v8', outArg), outArg.includes('helper') ? 'a'.repeat(64) : 'b'.repeat(64));
      return { status: 0, stdout: '', stderr: '' };
    },
    createBrokerClient: ({ mode, receipt: r, expectedHelperBinarySha256 }) =>
      new Win32JobBrokerClientV5({
        receipt: r,
        mode,
        expectedHelperBinarySha256,
        syntheticTransport: true,
        now: clock.now,
        timeOrigin: 1000,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        transportFactory: () => createFakeBrokerV5Transport({ clock, mode, helperSha: expectedHelperBinarySha256 }),
      }),
    readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
    now: clock.now,
    timeOrigin: 1000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    samplerKind: 'synthetic',
    logFn: () => {},
  });
  assert.equal(res.exitCode, 0, JSON.stringify({ decision: res.summary?.decision, p3: res.summary?.phase3?.results?.filter(c => !c.passed) }));
  assert.equal(res.output.classification, 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN');
  assert.equal(res.summary.phase1.completedCount, 30);
  assert.equal(res.summary.phase2.completedCount, 30);
  assert.equal(res.summary.phase3.passedCount, 10);
  assert.equal(res.summary.phase3.totalActualChildLaunches, 13);
  assert.equal(res.summary.phase3.totalActualPreLaunchRejectedRpcs, 6);
  assert.equal(res.output.r2LedgerAbsentVerified, true);
  assert.equal(res.output.stageCAuthorized, false);
  assert.equal(res.output.stage8Complete, false);
  assert.equal(written.has(path.resolve('/fake-v8', 'out/broker-v5-verify-diagnostics.json')), true);
});

test('V8-7: Live Stage B V8 CLI refuses --build-and-validate while V8 receipt is absent and verifies live V8 packet non-natively', async () => {
  assert.equal(fs.existsSync(path.resolve(repoRoot, STAGE_B_V8_RECEIPT_REL)), false, 'V8 receipt must remain absent');

  const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json';
  const denied = await executeStageBV8CliR2({
    argv: ['--build-and-validate', packetRel],
    root: repoRoot,
    logFn: () => {},
  });
  assert.equal(denied.exitCode, 2);
  assert.match(denied.output.error, /STAGE_B_V8_RECEIPT_MISSING/);
  assert.equal(denied.output.v8BinariesExist, false);

  if (fs.existsSync(path.resolve(repoRoot, packetRel))) {
    const verified = await executeStageBV8CliR2({
      argv: ['--verify-packet', packetRel],
      root: repoRoot,
      logFn: () => {},
    });
    assert.equal(verified.exitCode, 0, JSON.stringify(verified));
    assert.equal(verified.verified, true);
    assert.equal(verified.nativeExecuted, false);
    assert.equal(verified.sourcePinCount, 40);
  }
});

test('V8-8: Review regressions — non-synthetic Check 2 helper-mismatch constructor split & scoped verify telemetry isolation', async () => {
  const receipt = {
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
  };
  const diskBrokerSha = 'b'.repeat(64);
  const diskHelperSha = 'a'.repeat(64);
  const flippedHelperSha = 'a'.repeat(63) + 'b';
  const mockDiskHashes = new Map([
    [path.resolve(repoRoot, 'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe'), diskBrokerSha],
    [DEFAULT_BROKER_V5_SRC, BROKER_V5_SOURCE_SHA],
    [path.resolve(repoRoot, 'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe'), diskHelperSha],
    [DEFAULT_POWER_HELPER_V2_SRC, POWER_HELPER_V2_SOURCE_SHA],
  ]);

  // P1 fix: Non-synthetic constructor with Check 2 flipped expectedHelperBinarySha256 succeeds when disk binary matches pinnedDiskHelperBinarySha256
  const check2Client = new Win32JobBrokerClientV5({
    receipt,
    mode: 'power-status-v2',
    expectedBrokerBinarySha256: diskBrokerSha,
    pinnedDiskHelperBinarySha256: diskHelperSha,
    expectedHelperBinarySha256: flippedHelperSha,
    existsFn: (p) => mockDiskHashes.has(p),
    hashFn: (p) => mockDiskHashes.get(p),
  });
  assert.equal(check2Client.syntheticTransport, false);
  assert.equal(check2Client.expectedHelperBinarySha256, flippedHelperSha);
  assert.ok(check2Client.cliArgs().includes(`--helper-sha256=${flippedHelperSha}`));

  // Tampered disk binary STILL fails closed in non-synthetic constructor
  const tamperedHashes = new Map(mockDiskHashes);
  tamperedHashes.set(path.resolve(repoRoot, 'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe'), '9'.repeat(64));
  assert.throws(
    () =>
      new Win32JobBrokerClientV5({
        receipt,
        mode: 'power-status-v2',
        expectedBrokerBinarySha256: diskBrokerSha,
        pinnedDiskHelperBinarySha256: diskHelperSha,
        expectedHelperBinarySha256: flippedHelperSha,
        existsFn: (p) => tamperedHashes.has(p),
        hashFn: (p) => tamperedHashes.get(p),
      }),
    /POWER_HELPER_BINARY_HASH_MISMATCH/,
  );

  // P2 fix: Direct sendRpc({ type: 'verify' }) and expiredBefore early return NEVER desync or steal telemetry
  const clock = createVirtualClock(100, { autoPump: false });
  let verifyCount = 0;
  const client = new Win32JobBrokerClientV5({
    receipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: diskHelperSha,
    syntheticTransport: true,
    now: clock.now,
    timeOrigin: 1000,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    transportFactory: () =>
      createFakeBrokerV5Transport({
        clock,
        onVerify: ({ reqId, job }) => {
          verifyCount += 1;
          if (verifyCount === 1) {
            return {
              reqId,
              ok: true,
              jobId: job.jobId,
              exited: false,
              verified: true,
              descendantsChecked: true,
              rootExited: true,
              assignedCount: 1,
              remainingPids: [11111],
              remainingProcessImages: [{ pid: 11111, image: 'stale-direct-rpc.exe', win32Error: null }],
              win32Error: null,
              reason: 'OWNED_TREE_REMAINS',
            };
          }
          if (verifyCount === 2) {
            return {
              reqId,
              ok: true,
              jobId: job.jobId,
              exited: false,
              verified: true,
              descendantsChecked: true,
              rootExited: true,
              assignedCount: 1,
              remainingPids: [16588],
              remainingProcessImages: [{ pid: 16588, image: 'conhost.exe', win32Error: null }],
              win32Error: null,
              reason: 'OWNED_TREE_REMAINS',
            };
          }
          return null;
        },
      }),
  });
  client.start();
  await client.hello('v8-scoped-telemetry');
  const q = await client.launchContainedQuery({
    scopeId: 'q-scoped',
    profile: 'power_status_v2_exact',
    role: 'common',
    generation: 'g1',
    deadlineAt: 5100,
    cleanupDeadlineEpochMs: 6100,
  });
  await q.completion;
  // Direct sendRpc verify must NOT leak into subsequent verifyJob
  await client.sendRpc({ type: 'verify', jobId: q.containerId }, { deadlineAt: 5100 });
  // Start real verifyJob (populates slot with conhost.exe) while a concurrent expiredBefore verifyJob returns early
  const inFlight = client.verifyJob(q.containerId, { deadlineAt: 5100, cleanupDeadlineEpochMs: 6100 });
  const expiredCall = await client.verifyJob(q.containerId, { deadlineAt: 50, cleanupDeadlineEpochMs: 1050 });
  assert.equal(expiredCall.reason, 'CLEANUP_ALREADY_EXPIRED');
  assert.deepEqual(expiredCall.remainingProcessImages, []);
  const liveProof = await inFlight;
  assert.deepEqual(liveProof.remainingProcessImages, [{ pid: 16588, image: 'conhost.exe', win32Error: null }]);
  await client.terminateJob(q.containerId, { deadlineAt: 5100, cleanupDeadlineEpochMs: 6100 });
  await client.verifyJob(q.containerId, { deadlineAt: 5100, cleanupDeadlineEpochMs: 6100 });
  await client.shutdown({ cleanupDeadlineEpochMs: 6100 });
});
