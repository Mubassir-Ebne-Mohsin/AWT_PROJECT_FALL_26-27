import test from 'node:test';
import assert from 'node:assert/strict';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import { Win32JobBrokerClientV3 } from '../lib/timing-r2-win32-broker-client-v3.mjs';
import {
  evaluateStageBMarginR2,
  runStageBPhase1SequentialR2,
  runStageBPhase2DualSamplerR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
} from '../lib/timing-r2-stage-b-runner.mjs';

const deferredReceipt = JSON.parse(
  fs.readFileSync(new URL('../approval.timing-feasibility-r2.json', import.meta.url), 'utf8'),
);
const FAKE_HELPER_SHA = 'c'.repeat(64);
const FAKE_PACKET_SHA = 'd'.repeat(64);
const STAGE_B_SYNTHETIC_RECEIPT = Object.freeze({
  ...deferredReceipt,
  stageBCompilationAndNativeAuthorized: true,
  stageBPacketSha256: FAKE_PACKET_SHA,
});
const CRITERIA = Object.freeze({
  requiredPhase3PassCount: 10,
  requiredPhase3TotalCount: 10,
  phase1SessionFirstSample0: { operator: '<=', limitMs: 600 },
  phase1SessionSubsequentWarmMax: { operator: '<=', limitMs: 400 },
  phase1SessionSubsequentWarmP95: { operator: '<=', limitMs: 250 },
  phase2DualSamplerMax: { operator: '<=', limitMs: 500 },
  passClassification: 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN',
  failMarginClassification: 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE',
});

/**
 * Deterministic discrete-event virtual clock & timer queue supporting:
 * - Accurate chronological firing of concurrent timers (anchored ticks, sample completions, watchdogs)
 * - Optional early-wake injection to verify DeadlineTimers early-wake/rearm discipline
 */
function createVirtualClock(startMs = 1000, { earlyWakeOnceForDelayGe = null, earlyWakeOffsetMs = 25 } = {}) {
  let nowMs = startMs;
  let nextId = 0;
  let pumping = false;
  let earlyWakesInjected = 0;
  const timers = new Map();

  const pump = () => {
    if (pumping) return;
    pumping = true;
    queueMicrotask(async () => {
      try {
        while (timers.size > 0) {
          await new Promise((r) => setImmediate(r));
          if (timers.size === 0) break;
          let earliest = null;
          for (const t of timers.values()) {
            if (!earliest || t.fireAt < earliest.fireAt || (t.fireAt === earliest.fireAt && t.id < earliest.id)) {
              earliest = t;
            }
          }
          if (!earliest) break;
          timers.delete(earliest.id);
          if (earliest.fireAt > nowMs) nowMs = earliest.fireAt;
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
    get earlyWakesInjected() {
      return earlyWakesInjected;
    },
    get activeTimerCount() {
      return timers.size;
    },
    setTimer: (fn, ms) => {
      const id = ++nextId;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      let fireAt = nowMs + delay;
      if (
        earlyWakeOnceForDelayGe !== null &&
        delay >= earlyWakeOnceForDelayGe &&
        delay > earlyWakeOffsetMs &&
        earlyWakesInjected < 3
      ) {
        earlyWakesInjected++;
        fireAt = nowMs + delay - earlyWakeOffsetMs;
      }
      timers.set(id, { id, fireAt, fn });
      pump();
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
  };
}

function makeTimedFakeBroker({
  vc,
  mode = 'power-status-v2',
  helperSha = FAKE_HELPER_SHA,
  sampleDurationFn = () => 30,
  syncAdvance = false,
  hangHello = false,
  hangShutdown = false,
} = {}) {
  const child = new EventEmitter();
  child.pid = 7890;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  let jobSeq = 0;
  let callIdx = 0;
  const activeJobs = new Map();
  let closed = false;

  const emitLine = (obj) => {
    if (closed) return;
    queueMicrotask(() => {
      if (!closed) child.stdout.emit('data', Buffer.from(JSON.stringify(obj) + '\n', 'utf8'));
    });
  };

  child.stdin = {
    write(chunk) {
      if (closed) return;
      const msg = JSON.parse(String(chunk).trim());
      if (msg.type === 'hello') {
        if (hangHello) return; // never reply
        emitLine({
          reqId: msg.reqId,
          ok: true,
          type: 'hello-ack',
          protocolVersion: 4,
          brokerVersion: 3,
          mode,
          pinnedHelperSha256: helperSha,
          sessionId: msg.sessionId,
          brokerPid: child.pid,
          brokerHelloTick: 100000,
          brokerTickFrequency: 10_000_000,
        });
      } else if (msg.type === 'set-cleanup-cutoff') {
        emitLine({ reqId: msg.reqId, ok: true, expiredBeforeReceipt: false, brokerCutoffTicks: 60_000_000 });
      } else if (msg.type === 'launch') {
        const jobId = `job-${++jobSeq}`;
        const pid = 9100 + jobSeq;
        activeJobs.set(jobId, { pid, scopeId: msg.scopeId, exited: false, timerId: null });
        emitLine({
          reqId: msg.reqId,
          ok: true,
          state: 'suspended',
          jobId,
          scopeId: msg.scopeId,
          pid,
          identityToken: `s:${jobId}:${pid}`,
          preExecutionBound: true,
          survivesWorkerTermination: true,
        });
      } else if (msg.type === 'resume') {
        const job = activeJobs.get(msg.jobId);
        if (!job) {
          emitLine({ reqId: msg.reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
          return;
        }
        emitLine({ reqId: msg.reqId, ok: true, state: 'running', jobId: msg.jobId, pid: job.pid });
        const idx = callIdx++;
        const durMs = sampleDurationFn({ idx, scopeId: job.scopeId, jobId: msg.jobId });
        const completeJob = () => {
          if (closed || job.exited) return;
          job.exited = true;
          emitLine({
            type: 'job-exited',
            jobId: msg.jobId,
            scopeId: job.scopeId,
            pid: job.pid,
            exitCode: 0,
            stdout: 'Online\n',
            stderr: '',
            outputBytes: 7,
            outputBudgetExceeded: false,
          });
        };
        if (durMs === Infinity) {
          return; // hung child until terminated
        }
        if (syncAdvance) {
          queueMicrotask(() => {
            vc.advance(durMs);
            completeJob();
          });
        } else {
          job.timerId = vc.setTimer(completeJob, durMs);
        }
      } else if (msg.type === 'terminate') {
        const job = activeJobs.get(msg.jobId);
        if (job) {
          if (job.timerId !== null) vc.clearTimer(job.timerId);
          job.exited = true;
          emitLine({
            type: 'job-exited',
            jobId: msg.jobId,
            scopeId: job.scopeId,
            pid: job.pid,
            exitCode: 1,
            stdout: '',
            stderr: '',
            outputBytes: 0,
            outputBudgetExceeded: false,
          });
        }
        emitLine({ reqId: msg.reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      } else if (msg.type === 'verify') {
        const job = activeJobs.get(msg.jobId);
        if (!job) {
          emitLine({
            reqId: msg.reqId,
            ok: false,
            exited: false,
            verified: false,
            descendantsChecked: false,
            rootExited: false,
            remainingPids: [],
            reason: 'UNKNOWN_OR_CLOSED_JOB',
          });
          return;
        }
        const exited = job.exited === true;
        if (exited) activeJobs.delete(msg.jobId);
        emitLine({
          reqId: msg.reqId,
          ok: true,
          jobId: msg.jobId,
          exited,
          verified: true,
          descendantsChecked: true,
          rootExited: exited,
          assignedCount: exited ? 0 : 1,
          remainingPids: exited ? [] : [job.pid],
          reason: exited ? null : 'OWNED_TREE_REMAINS',
        });
      } else if (msg.type === 'shutdown') {
        if (hangShutdown) return; // never reply or close
        const unresolved = activeJobs.size;
        const empty = unresolved === 0;
        activeJobs.clear();
        emitLine({
          reqId: msg.reqId,
          ok: true,
          shutdown: true,
          expiredBeforeOrDuringShutdown: false,
          inBudgetVerified: empty,
          allVerifiedEmpty: empty,
          unresolvedCount: unresolved,
        });
        queueMicrotask(() => {
          if (!closed) {
            closed = true;
            child.emit('close', 0, null);
          }
        });
      }
    },
    end() {
      if (!closed) {
        closed = true;
        queueMicrotask(() => child.emit('close', 0, null));
      }
    },
    destroy() {
      this.end();
    },
  };
  return child;
}

test('R2-1: Anchored Phase 1 scheduling preserves DeadlineTimers early-wake/rearm and dispatches exact 0..29000ms ticks', async () => {
  const vc = createVirtualClock(1000, { earlyWakeOnceForDelayGe: 900, earlyWakeOffsetMs: 30 });
  const p1 = await runStageBPhase1SequentialR2({
    receipt: deferredReceipt,
    helperBinarySha256: FAKE_HELPER_SHA,
    samplerKind: 'synthetic',
    now: vc.now,
    setTimer: vc.setTimer,
    clearTimer: vc.clearTimer,
    timeOrigin: 1_000_000,
    readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
    createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
      new Win32JobBrokerClientV3({
        receipt: deferredReceipt,
        mode,
        expectedHelperBinarySha256,
        now: vc.now,
        setTimer: vc.setTimer,
        clearTimer: vc.clearTimer,
        timeOrigin: 1_000_000,
        syntheticTransport: true,
        transportFactory: () => makeTimedFakeBroker({ vc, mode, helperSha: expectedHelperBinarySha256, sampleDurationFn: () => 40 }),
      }),
  });

  assert.equal(p1.completedCount, 30);
  assert.equal(p1.overlaps, 0);
  assert.equal(p1.operationalFailures, 0);
  assert.equal(p1.unresolvedContainers, 0);
  assert.ok(vc.earlyWakesInjected >= 1, 'Virtual clock must inject early wakes');
  assert.ok(p1.tickScheduleLog.some((t) => t.rearmCount >= 1), 'DeadlineTimers must rearm on early wake');
  for (let i = 0; i < 30; i++) {
    assert.ok(
      p1.samples[i].dispatchedAtMs >= p1.samples[i].plannedTargetMs,
      `Tick ${i} must never dispatch before anchored target`,
    );
    assert.equal(p1.samples[i].plannedTickOffsetMs, i * 1000);
  }
  assert.equal(vc.activeTimerCount, 0, 'No dangling timers after Phase 1 teardown');
});

test('R2-2: Slow 1500ms Phase 1 samples detect fixed-cadence overlap and abort without catch-up/shift (both timer-driven and sync-clock probes)', async () => {
  // Case A: Discrete-event virtual timer clock — tick 1 fires at anchor+1000 while sample 0 (1500ms) is still in flight!
  {
    const vc = createVirtualClock(1000);
    const p1 = await runStageBPhase1SequentialR2({
      receipt: deferredReceipt,
      helperBinarySha256: FAKE_HELPER_SHA,
      samplerKind: 'synthetic',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      timeOrigin: 1_000_000,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV3({
          receipt: deferredReceipt,
          mode,
          expectedHelperBinarySha256,
          now: vc.now,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          timeOrigin: 1_000_000,
          syntheticTransport: true,
          transportFactory: () => makeTimedFakeBroker({ vc, mode, helperSha: expectedHelperBinarySha256, sampleDurationFn: () => 1500 }),
        }),
    });

    assert.equal(p1.overlaps, 1, 'Live overlap MUST be detected at tick 1 (1000ms) while 1500ms sample 0 is in flight');
    assert.ok(p1.operationalFailures >= 1);
    assert.equal(p1.abortedReason, 'SAMPLER_OVERLAP');
    assert.ok(p1.inFlightSnapshotOnAbort !== null, 'In-flight snapshot must be captured on overlap abort');
    assert.ok(p1.completedCount < 30, 'Must abort immediately without running 30 shifted samples');
    assert.equal(p1.unresolvedContainers, 0, 'Owned cleanup must resolve aborted in-flight container cleanly');
    assert.equal(p1.tickScheduleLog.length, 2, 'Only tick 0 dispatch and tick 1 overlap detection should occur');
    assert.equal(p1.tickScheduleLog[1].overlapDetected, true);
    assert.equal(vc.activeTimerCount, 0);
  }

  // Case B: Codex exact synchronous-advance fake broker (1500ms jump inside microtask)
  {
    const vc = createVirtualClock(1000);
    const p1 = await runStageBPhase1SequentialR2({
      receipt: deferredReceipt,
      helperBinarySha256: FAKE_HELPER_SHA,
      samplerKind: 'synthetic',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      timeOrigin: 1_000_000,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV3({
          receipt: deferredReceipt,
          mode,
          expectedHelperBinarySha256,
          now: vc.now,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          timeOrigin: 1_000_000,
          syntheticTransport: true,
          transportFactory: () =>
            makeTimedFakeBroker({
              vc,
              mode,
              helperSha: expectedHelperBinarySha256,
              sampleDurationFn: () => 1500,
              syncAdvance: true,
            }),
        }),
    });

    assert.equal(p1.overlaps, 1, 'Boundary overrun past anchor+1000ms MUST count as overlap');
    assert.ok(p1.operationalFailures >= 1);
    assert.equal(p1.abortedReason, 'SAMPLER_OVERLAP');
    assert.equal(p1.completedCount, 1, 'Must stop immediately after sample 0 overruns tick 1 boundary');
    assert.equal(p1.unresolvedContainers, 0);
    assert.equal(vc.activeTimerCount, 0);
  }
});

test('R2-3: Phase 2 dual-sampler anchored cadence enforces early-wake rearm and aborts cleanly on single-sampler 1200ms overlap', async () => {
  // Case A: Clean dual-sampler with early wakes
  {
    const vc = createVirtualClock(2000, { earlyWakeOnceForDelayGe: 900, earlyWakeOffsetMs: 20 });
    const p2 = await runStageBPhase2DualSamplerR2({
      receipt: deferredReceipt,
      helperBinarySha256: FAKE_HELPER_SHA,
      samplerKind: 'synthetic',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      timeOrigin: 1_000_000,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV3({
          receipt: deferredReceipt,
          mode,
          expectedHelperBinarySha256,
          now: vc.now,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          timeOrigin: 1_000_000,
          syntheticTransport: true,
          transportFactory: () => makeTimedFakeBroker({ vc, mode, helperSha: expectedHelperBinarySha256, sampleDurationFn: () => 35 }),
        }),
    });

    assert.equal(p2.completedCount, 30);
    assert.equal(p2.overlaps, 0);
    assert.equal(p2.operationalFailures, 0);
    assert.equal(p2.unresolvedContainers, 0);
    assert.ok(p2.tickScheduleLog.some((t) => t.rearmCount >= 1));
    assert.equal(vc.activeTimerCount, 0);
  }

  // Case B: Dual-sampler where parent takes 1200ms (overlapping tick 1 at 1000ms) while common takes 30ms
  {
    const vc = createVirtualClock(2000);
    const p2 = await runStageBPhase2DualSamplerR2({
      receipt: deferredReceipt,
      helperBinarySha256: FAKE_HELPER_SHA,
      samplerKind: 'synthetic',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      timeOrigin: 1_000_000,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV3({
          receipt: deferredReceipt,
          mode,
          expectedHelperBinarySha256,
          now: vc.now,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          timeOrigin: 1_000_000,
          syntheticTransport: true,
          transportFactory: () =>
            makeTimedFakeBroker({
              vc,
              mode,
              helperSha: expectedHelperBinarySha256,
              sampleDurationFn: ({ scopeId }) => (String(scopeId).includes('parent') ? 1200 : 30),
            }),
        }),
    });

    assert.equal(p2.overlaps, 1);
    assert.ok(p2.operationalFailures >= 1);
    assert.equal(p2.abortedReason, 'SAMPLER_OVERLAP');
    assert.ok(p2.inFlightSnapshotOnAbort !== null);
    assert.ok(p2.completedCount < 30);
    assert.equal(p2.unresolvedContainers, 0, 'Both samplers + broker must clean up without leaks');
    assert.equal(vc.activeTimerCount, 0);
  }
});

test('R2-4: Cancellable watchdogs bound hung broker.hello(), hung broker.shutdown(), and hung/late Phase 3 callbacks', async () => {
  // 1. Hung broker.hello() aborted by phase watchdog (does NOT hang)
  {
    const vc = createVirtualClock(1000);
    const p1 = await runStageBPhase1SequentialR2({
      receipt: deferredReceipt,
      helperBinarySha256: FAKE_HELPER_SHA,
      samplerKind: 'synthetic',
      phaseWatchdogMs: 400,
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      timeOrigin: 1_000_000,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV3({
          receipt: deferredReceipt,
          mode,
          expectedHelperBinarySha256,
          now: vc.now,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          timeOrigin: 1_000_000,
          syntheticTransport: true,
          transportFactory: () => makeTimedFakeBroker({ vc, mode, helperSha: expectedHelperBinarySha256, hangHello: true }),
        }),
    });
    assert.equal(p1.abortedReason, 'PHASE1_WATCHDOG_EXCEEDED');
    assert.ok(p1.operationalFailures >= 1);
    assert.equal(p1.completedCount, 0);
    assert.equal(vc.activeTimerCount, 0);
  }

  // 2. Hung broker.shutdown() bounded by 5000ms cleanup watchdog (does NOT hang)
  {
    const vc = createVirtualClock(1000);
    const p1 = await runStageBPhase1SequentialR2({
      receipt: deferredReceipt,
      helperBinarySha256: FAKE_HELPER_SHA,
      samplerKind: 'synthetic',
      phaseWatchdogMs: 1200,
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      timeOrigin: 1_000_000,
      readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
      createBrokerClient: ({ mode, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV3({
          receipt: deferredReceipt,
          mode,
          expectedHelperBinarySha256,
          now: vc.now,
          setTimer: vc.setTimer,
          clearTimer: vc.clearTimer,
          timeOrigin: 1_000_000,
          syntheticTransport: true,
          transportFactory: () =>
            makeTimedFakeBroker({
              vc,
              mode,
              helperSha: expectedHelperBinarySha256,
              sampleDurationFn: () => 20,
              hangShutdown: true,
            }),
        }),
    });
    assert.equal(p1.brokerShutdown.cleanupComplete, false);
    assert.ok(p1.operationalFailures >= 1);
    assert.equal(vc.activeTimerCount, 0);
  }

  // 2b. Truly hung broker.shutdown() returning a never-settling Promise bounded by runBoundedCleanupR2 watchdog
  {
    const vc = createVirtualClock(1000);
    let eofCalled = false;
    const p1 = await Promise.race([
      runStageBPhase1SequentialR2({
        receipt: deferredReceipt,
        helperBinarySha256: FAKE_HELPER_SHA,
        samplerKind: 'synthetic',
        phaseWatchdogMs: 1200,
        now: vc.now,
        setTimer: vc.setTimer,
        clearTimer: vc.clearTimer,
        timeOrigin: 1_000_000,
        readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
        createBrokerClient: ({ mode, expectedHelperBinarySha256 }) => {
          const client = new Win32JobBrokerClientV3({
            receipt: deferredReceipt,
            mode,
            expectedHelperBinarySha256,
            now: vc.now,
            setTimer: vc.setTimer,
            clearTimer: vc.clearTimer,
            timeOrigin: 1_000_000,
            syntheticTransport: true,
            transportFactory: () =>
              makeTimedFakeBroker({
                vc,
                mode,
                helperSha: expectedHelperBinarySha256,
                sampleDurationFn: () => 20,
              }),
          });
          client.shutdown = () => new Promise(() => {}); // never settles!
          const origEof = client.destroyStdinForEof.bind(client);
          client.destroyStdinForEof = () => {
            eofCalled = true;
            origEof();
          };
          return client;
        },
      }),
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new assert.AssertionError({ message: 'CLEANUP_WATCHDOG_FAILED_TO_BOUND_HUNG_SHUTDOWN' })),
          250,
        ).unref(),
      ),
    ]);
    assert.equal(p1.brokerShutdown.timedOut, true, 'Outer cleanup watchdog MUST bound never-settling shutdown');
    assert.equal(p1.brokerShutdown.cleanupComplete, false);
    assert.equal(eofCalled, true, 'Cleanup watchdog timeout hook MUST close stdin EOF');
    assert.ok(p1.operationalFailures >= 1);
    assert.equal(vc.activeTimerCount, 0);
  }

  // 3. Hung Phase 3 callback aborted while pending + triggers bounded abort cleanup
  {
    const vc = createVirtualClock(5000);
    let abortCleanupCalled = false;
    const checks = Array.from({ length: 10 }, (_, idx) => ({
      order: idx + 1,
      id: `check_${idx + 1}`,
      expectedFailClosedOutcome: true,
      expectedChildLaunches: 1,
      onAbort: async () => {
        abortCleanupCalled = true;
      },
      run: () =>
        idx === 1
          ? new Promise(() => {}) // hangs forever!
          : Promise.resolve({
              passed: true,
              observedReason: 'OK',
              actualChildLaunches: 1,
              actualPreLaunchRejectedRpcs: 0,
              unresolvedContainers: 0,
            }),
    }));
    const p3 = await Promise.race([
      runStageBPhase3ControlledSuiteR2({
        checks,
        now: vc.now,
        setTimer: vc.setTimer,
        clearTimer: vc.clearTimer,
        phaseWatchdogMs: 500,
      }),
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new assert.AssertionError({ message: 'PHASE3_WATCHDOG_FAILED_TO_ABORT_HUNG_CHECK' })),
          250,
        ).unref(),
      ),
    ]);
    assert.equal(p3.operationalAbort, true);
    assert.equal(p3.abortedReason, 'PHASE3_WATCHDOG_EXCEEDED');
    assert.equal(abortCleanupCalled, true, 'Watchdog must trigger check abort cleanup while callback is pending');
    assert.equal(p3.results.length, 2, 'Must stop immediately after hung check 2');
    assert.equal(p3.results[1].passed, false);
    assert.equal(p3.results[1].observedReason, 'PHASE3_WATCHDOG_EXCEEDED');
    assert.equal(vc.activeTimerCount, 0);
  }

  // 4. Late-resolving Phase 3 callback advancing clock AFTER watchdog.race enters -> caught by post-receipt check
  {
    const vc = createVirtualClock(5000);
    const checks = Array.from({ length: 10 }, (_, idx) => ({
      order: idx + 1,
      id: `check_${idx + 1}`,
      expectedFailClosedOutcome: true,
      expectedChildLaunches: 1,
      run: async () => {
        await Promise.resolve(); // yield so watchdog.race() enters BEFORE clock crosses deadline
        if (idx === 0) vc.advance(601); // crosses 600ms watchdog right before resolving
        return { passed: true, observedReason: 'OK', unresolvedContainers: 0 };
      },
    }));
    const p3 = await runStageBPhase3ControlledSuiteR2({
      checks,
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      phaseWatchdogMs: 600,
    });
    assert.equal(p3.operationalAbort, true);
    assert.equal(p3.abortedReason, 'PHASE3_WATCHDOG_EXCEEDED');
    assert.equal(p3.passedCount, 0);
    assert.equal(p3.results.length, 1);
    assert.equal(vc.activeTimerCount, 0);
  }
});

test('R2-5: runStageBValidationR2 enforces total 180000ms watchdog during hung phases AND post-final-phase 180001ms overrun', async () => {
  const fakePacket = {
    hostGatesAndResourceBudgets: { maxStageBWallClockBudgetMs: 180000, exclusiveSummaryFile: null },
    decisionAndStoppingRules: { numericalSufficientMarginCriterion: CRITERIA },
  };
  const okP1 = {
    hostGateBlocked: false,
    completedCount: 30,
    overlaps: 0,
    operationalFailures: 0,
    unresolvedContainers: 0,
    sessionFirstSample0: { completeLifecycleMs: 100 },
    sessionSubsequentWarmStats: { maxMs: 80, p95NearestRankMs: 60 },
  };
  const okP2 = {
    hostGateBlocked: false,
    completedCount: 30,
    overlaps: 0,
    operationalFailures: 0,
    unresolvedContainers: 0,
    combinedStats: { maxMs: 90 },
  };
  const okP3 = { passedCount: 10, totalCount: 10, unresolvedContainers: 0, operationalAbort: false };

  // Case A: Codex exact 180001ms final-phase counterexample -> MUST fail with STAGE_B_TOTAL_WATCHDOG_EXCEEDED!
  {
    const vc = createVirtualClock(0);
    const summary = await runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      existsFn: () => false,
      runBuild: async () => {
        vc.advance(45000); // builds freeze BEFORE 180s budget starts
        return { helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) };
      },
      runPhase1: async () => {
        vc.advance(60000);
        return okP1;
      },
      runPhase2: async () => {
        vc.advance(60000);
        return okP2;
      },
      runPhase3: async () => {
        vc.advance(60001); // Total native validation elapsed = 180001ms > 180000ms!
        return okP3;
      },
    });
    assert.equal(summary.nativeValidationElapsedMs, 180001);
    assert.equal(summary.totalWatchdogExceeded, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
    assert.ok(summary.decision.reasons.includes('STAGE_B_TOTAL_WATCHDOG_EXCEEDED'));
    assert.equal(vc.activeTimerCount, 0);
  }

  // Case B: Hung Phase 2 pending past 180000ms total watchdog -> aborts while pending and skips Phase 3
  {
    const vc = createVirtualClock(0);
    let phase3Called = false;
    const summary = await Promise.race([
      runStageBValidationR2({
        packet: fakePacket,
        packetSha256: FAKE_PACKET_SHA,
        receipt: STAGE_B_SYNTHETIC_RECEIPT,
        root: '/repo',
        now: vc.now,
        setTimer: vc.setTimer,
        clearTimer: vc.clearTimer,
        existsFn: () => false,
        runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
        runPhase1: async () => {
          vc.advance(50000);
          return okP1;
        },
        runPhase2: async () => new Promise(() => {}), // hangs forever!
        runPhase3: async () => {
          phase3Called = true;
          return okP3;
        },
      }),
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new assert.AssertionError({ message: 'TOTAL_WATCHDOG_FAILED_TO_ABORT_HUNG_PHASE2' })),
          250,
        ).unref(),
      ),
    ]);
    assert.equal(phase3Called, false, 'Phase 3 MUST NOT start after total watchdog fires during Phase 2');
    assert.equal(summary.totalWatchdogExceeded, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
    assert.ok(summary.decision.reasons.includes('STAGE_B_TOTAL_WATCHDOG_EXCEEDED'));
    assert.equal(vc.activeTimerCount, 0);
  }

  // Case C: Strictly under budget (179999ms) passes, while exact expiry (180000ms) and overrun (180001ms) both fail closed
  {
    const vc = createVirtualClock(0);
    const summary = await runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      existsFn: () => false,
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: async () => {
        vc.advance(60000);
        return okP1;
      },
      runPhase2: async () => {
        vc.advance(60000);
        return okP2;
      },
      runPhase3: async () => {
        vc.advance(59999); // 179999ms < 180000ms
        return okP3;
      },
    });
    assert.equal(summary.nativeValidationElapsedMs, 179999);
    assert.equal(summary.totalWatchdogExceeded, false);
    assert.equal(summary.decision.classification, 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN');
    assert.equal(summary.decision.passed, true);
    assert.equal(vc.activeTimerCount, 0);
  }
  {
    const vc = createVirtualClock(0);
    const summary = await runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: vc.now,
      setTimer: vc.setTimer,
      clearTimer: vc.clearTimer,
      existsFn: () => false,
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: async () => {
        vc.advance(60000);
        return okP1;
      },
      runPhase2: async () => {
        vc.advance(60000);
        return okP2;
      },
      runPhase3: async () => {
        vc.advance(60000); // exact 180000ms expiry
        return okP3;
      },
    });
    assert.equal(summary.nativeValidationElapsedMs, 180000);
    assert.equal(summary.totalWatchdogExceeded, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
    assert.equal(vc.activeTimerCount, 0);
  }
});

/**
 * Manual-stepped deterministic clock (mirrors Codex independent cleanup probe) so tests can
 * inspect exact intermediate state at t=180000ms, t=184999ms, and t=185000ms before finalization.
 */
function createManualClock(startMs = 0) {
  let at = startMs;
  let nextId = 0;
  const timers = new Map();
  const settle = async (turns = 40) => {
    for (let i = 0; i < turns; i++) await Promise.resolve();
  };
  return {
    now: () => at,
    get activeTimerCount() {
      return timers.size;
    },
    setTimer: (fn, ms) => {
      const id = ++nextId;
      timers.set(id, { id, target: at + Math.max(0, Number.isFinite(ms) ? ms : 0), fn });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    async advanceTo(targetMs) {
      assert.ok(targetMs >= at, 'manual clock must be monotonic');
      at = targetMs;
      for (const [id, t] of [...timers]) {
        if (t.target <= at) {
          timers.delete(id);
          t.fn();
        }
      }
      await settle();
    },
    settle,
  };
}

test('R2-6: Nested actual Phase 3 inside runStageBValidationR2 joins delayed cleanup AND bounds never-settling cleanup under one immutable 5000ms cutoff', async () => {
  const fakePacket = {
    hostGatesAndResourceBudgets: { maxStageBWallClockBudgetMs: 180000, exclusiveSummaryFile: 'synthetic-only.json' },
    decisionAndStoppingRules: { numericalSufficientMarginCriterion: CRITERIA },
  };

  // Subcase A: Delayed Phase 3 cleanup finishes at 182000ms (< 185000ms cutoff) -> no premature summary, affirmative proof preserved
  {
    const mc = createManualClock(0);
    let finishCleanup;
    const cleanupGate = new Promise((r) => (finishCleanup = r));
    let cleanupStarted = false;
    let cleanupFinished = false;
    let summaryReturned = false;
    let summarySaved = false;

    const checks = Array.from({ length: 10 }, (_, idx) => ({
      order: idx + 1,
      id: `c${idx + 1}`,
      expectedFailClosedOutcome: true,
      expectedChildLaunches: 1,
      run: () => new Promise(() => {}), // hangs
      onAbort: async () => {
        cleanupStarted = true;
        await cleanupGate;
        cleanupFinished = true;
        return { cleanupComplete: true, unresolvedContainers: 0 };
      },
    }));

    const runPromise = runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: mc.now,
      setTimer: mc.setTimer,
      clearTimer: mc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: () => {
        summarySaved = true;
      },
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      runPhase2: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      // Mirrors Codex's probe: caller forwards ONLY totalDeadlineAt (and not even optional helpers)
      runPhase3: ({ totalDeadlineAt }) =>
        runStageBPhase3ControlledSuiteR2({
          checks,
          now: mc.now,
          setTimer: mc.setTimer,
          clearTimer: mc.clearTimer,
          timeOrigin: 1_000_000,
          phaseWatchdogMs: 200000,
          totalDeadlineAt,
        }),
    }).then((s) => {
      summaryReturned = true;
      return s;
    });

    await mc.settle();
    await mc.advanceTo(180000);

    // CRITICAL: at t=180000ms while Phase 3 cleanup is still running, orchestrator MUST NOT finalize!
    assert.equal(cleanupStarted, true, 'Phase 3 abort cleanup must start immediately at total expiry');
    assert.equal(cleanupFinished, false, 'Cleanup is still pending at t=180000ms');
    assert.equal(summaryReturned, false, 'Orchestrator MUST NOT return final summary while cleanup is pending');
    assert.equal(summarySaved, false, 'Orchestrator MUST NOT save final summary while cleanup is pending');

    // Release delayed cleanup at t=182000ms (within immutable 185000ms cutoff)
    await mc.advanceTo(182000);
    assert.equal(summaryReturned, false, 'Still waiting before cleanupGate releases');
    finishCleanup();
    await mc.settle();

    assert.equal(cleanupFinished, true);
    assert.equal(summaryReturned, true, 'Final summary returns once cleanup completes');
    assert.equal(summarySaved, true, 'Final summary writes once cleanup completes');
    assert.equal(mc.activeTimerCount, 0, 'Zero pending timers after finalization');

    const summary = await runPromise;
    assert.ok(summary.phase3 !== null, 'Partial Phase 3 result MUST be preserved (never null)');
    assert.equal(summary.phase3.abortedReason, 'STAGE_B_TOTAL_WATCHDOG_EXCEEDED');
    assert.equal(summary.phase3.unresolvedContainers, 0);
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, true);
    assert.equal(summary.phase3.cleanupProof.cleanupDeadlineAt, 185000);
    assert.equal(summary.phase3.cleanupProof.cleanupCompletedAt, 182000);
    assert.equal(summary.cleanupCoordination.sharedCleanupDeadlineAt, 185000);
    assert.equal(summary.cleanupCoordination.cleanupComplete, true);
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 0);
    assert.equal(summary.totalWatchdogExceeded, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
    assert.ok(summary.decision.reasons.includes('STAGE_B_TOTAL_WATCHDOG_EXCEEDED'));
  }

  // Subcase B: Phase 3 cleanup NEVER settles -> bounded at fixed 185000ms cutoff with explicit unresolved debt
  {
    const mc = createManualClock(0);
    let cleanupStarted = false;
    let summaryReturned = false;
    let summarySaved = false;

    const checks = Array.from({ length: 10 }, (_, idx) => ({
      order: idx + 1,
      id: `c${idx + 1}`,
      expectedFailClosedOutcome: true,
      expectedChildLaunches: 1,
      run: () => new Promise(() => {}),
      onAbort: async () => {
        cleanupStarted = true;
        await new Promise(() => {}); // cleanup hangs forever
      },
    }));

    const runPromise = runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: mc.now,
      setTimer: mc.setTimer,
      clearTimer: mc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: () => {
        summarySaved = true;
      },
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      runPhase2: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      runPhase3: ({ totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) =>
        runStageBPhase3ControlledSuiteR2({
          checks,
          now: mc.now,
          setTimer: mc.setTimer,
          clearTimer: mc.clearTimer,
          timeOrigin: 1_000_000,
          phaseWatchdogMs: 200000,
          totalDeadlineAt,
          abortSignal,
          sharedCleanupDeadlineAt,
        }),
    }).then((s) => {
      summaryReturned = true;
      return s;
    });

    await mc.settle();
    await mc.advanceTo(180000);
    assert.equal(cleanupStarted, true);
    assert.equal(summaryReturned, false);
    assert.equal(summarySaved, false);

    // 1ms before fixed cutoff: MUST STILL WAIT (no early finalization!)
    await mc.advanceTo(184999);
    assert.equal(summaryReturned, false);
    assert.equal(summarySaved, false);

    // At exact fixed cutoff 185000ms: bounded failure finalizes cleanly with explicit unresolved debt & 0 timers
    await mc.advanceTo(185000);
    assert.equal(summaryReturned, true);
    assert.equal(summarySaved, true);
    assert.equal(mc.activeTimerCount, 0, 'Zero detached timers after cleanup cutoff finalization');

    const summary = await runPromise;
    assert.ok(summary.phase3 !== null, 'Partial Phase 3 result MUST be preserved on cleanup timeout');
    assert.equal(summary.phase3.unresolvedContainers, 1);
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase3.cleanupProof.timedOut, true);
    assert.equal(summary.phase3.cleanupProof.cleanupDeadlineAt, 185000);
    assert.equal(summary.cleanupCoordination.sharedCleanupDeadlineAt, 185000);
    assert.equal(summary.cleanupCoordination.cleanupComplete, false);
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 1);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
    assert.ok(summary.decision.reasons.includes('STAGE_B_TOTAL_WATCHDOG_EXCEEDED'));
    assert.ok(summary.decision.reasons.includes('UNRESOLVED_CLEANUP_DEBT:1'));
  }
});

test('R2-7: Nested actual Phase 1 teardown join (delayed & hung) and forever-pending Phase 2 never finalize early, never start next phase, and never emit silent null', async () => {
  const fakePacket = {
    hostGatesAndResourceBudgets: { maxStageBWallClockBudgetMs: 180000, exclusiveSummaryFile: 'synthetic-only.json' },
    decisionAndStoppingRules: { numericalSufficientMarginCriterion: CRITERIA },
  };

  // Subcase A: Nested actual Phase 1 hits total timeout at 180000ms, broker shutdown finishes at 181500ms
  {
    const mc = createManualClock(0);
    let releaseShutdown;
    const shutdownGate = new Promise((r) => (releaseShutdown = r));
    let shutdownStarted = false;
    let phase2Called = false;
    let summaryReturned = false;
    let summarySaved = false;

    const runPromise = runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: mc.now,
      setTimer: mc.setTimer,
      clearTimer: mc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: () => {
        summarySaved = true;
      },
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: ({ totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) =>
        runStageBPhase1SequentialR2({
          receipt: deferredReceipt,
          helperBinarySha256: FAKE_HELPER_SHA,
          samplerKind: 'synthetic',
          phaseWatchdogMs: 250000,
          totalDeadlineAt,
          abortSignal,
          sharedCleanupDeadlineAt,
          now: mc.now,
          setTimer: mc.setTimer,
          clearTimer: mc.clearTimer,
          timeOrigin: 1_000_000,
          readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
          createBrokerClient: ({ mode, expectedHelperBinarySha256 }) => {
            const client = new Win32JobBrokerClientV3({
              receipt: deferredReceipt,
              mode,
              expectedHelperBinarySha256,
              now: mc.now,
              setTimer: mc.setTimer,
              clearTimer: mc.clearTimer,
              timeOrigin: 1_000_000,
              syntheticTransport: true,
              transportFactory: () =>
                makeTimedFakeBroker({
                  vc: mc,
                  mode,
                  helperSha: expectedHelperBinarySha256,
                  sampleDurationFn: () => Infinity, // hung child until total watchdog aborts
                }),
            });
            const origShutdown = client.shutdown.bind(client);
            client.shutdown = async (opts) => {
              shutdownStarted = true;
              await shutdownGate;
              return origShutdown(opts);
            };
            return client;
          },
        }),
      runPhase2: async () => {
        phase2Called = true;
        return { operationalFailures: 0 };
      },
      runPhase3: async () => ({ passedCount: 10, totalCount: 10, unresolvedContainers: 0, operationalAbort: false }),
    }).then((s) => {
      summaryReturned = true;
      return s;
    });

    await mc.settle();
    await mc.advanceTo(0); // dispatch tick 0
    await mc.advanceTo(180000); // total watchdog expires while tick 0 is pending

    assert.equal(shutdownStarted, true, 'Phase 1 teardown must start on total expiry');
    assert.equal(summaryReturned, false, 'No premature summary while Phase 1 teardown is pending');
    assert.equal(summarySaved, false);
    assert.equal(phase2Called, false);

    await mc.advanceTo(181500);
    releaseShutdown();
    await mc.settle();

    assert.equal(summaryReturned, true);
    assert.equal(summarySaved, true);
    assert.equal(phase2Called, false, 'Phase 2 MUST NOT start after Phase 1 total timeout');
    assert.equal(mc.activeTimerCount, 0);

    const summary = await runPromise;
    assert.ok(summary.phase1 !== null);
    assert.equal(summary.phase1.cleanupProof.cleanupComplete, true);
    assert.equal(summary.phase1.cleanupProof.cleanupDeadlineAt, 185000);
    assert.equal(summary.phase1.unresolvedContainers, 0);
    assert.equal(summary.cleanupCoordination.sharedCleanupDeadlineAt, 185000);
    assert.equal(summary.cleanupCoordination.cleanupComplete, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
  }

  // Subcase B: Forever-pending injected Phase 2 -> waits to 185000ms fixed cutoff, never emits silent null, skips Phase 3, 0 pending timers
  {
    const mc = createManualClock(0);
    let phase3Called = false;
    let summaryReturned = false;
    let summarySaved = false;

    const runPromise = runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: mc.now,
      setTimer: mc.setTimer,
      clearTimer: mc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: () => {
        summarySaved = true;
      },
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      runPhase2: () => new Promise(() => {}), // forever-pending phase!
      runPhase3: async () => {
        phase3Called = true;
        return { passedCount: 10, totalCount: 10, unresolvedContainers: 0, operationalAbort: false };
      },
    }).then((s) => {
      summaryReturned = true;
      return s;
    });

    await mc.settle();
    await mc.advanceTo(180000);
    assert.equal(summaryReturned, false, 'Must wait for immutable cleanup join cutoff before declaring detached phase');
    assert.equal(summarySaved, false);
    assert.equal(phase3Called, false);

    await mc.advanceTo(184999);
    assert.equal(summaryReturned, false);
    assert.equal(summarySaved, false);

    await mc.advanceTo(185000);
    assert.equal(summaryReturned, true);
    assert.equal(summarySaved, true);
    assert.equal(phase3Called, false, 'Phase 3 MUST NOT start');
    assert.equal(mc.activeTimerCount, 0);

    const summary = await runPromise;
    assert.ok(summary.phase2 !== null, 'Forever-pending phase MUST NOT become silent null');
    assert.equal(summary.phase2.phaseJoinTimedOut, true);
    assert.equal(summary.phase2.detachedPhaseStillPending, true);
    assert.equal(summary.phase2.unresolvedContainers, 1);
    assert.equal(summary.phase2.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase2.cleanupProof.cleanupDeadlineAt, 185000);
    assert.equal(summary.cleanupCoordination.sharedCleanupDeadlineAt, 185000);
    assert.equal(summary.cleanupCoordination.anyPhaseJoinTimedOut, true);
    assert.equal(summary.cleanupCoordination.cleanupComplete, false);
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 1);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
    assert.ok(summary.decision.reasons.includes('STAGE_B_TOTAL_WATCHDOG_EXCEEDED'));
    assert.ok(summary.decision.reasons.includes('UNRESOLVED_CLEANUP_DEBT:1'));
  }
});

test('R2-8: Phase 3 cleanup-hook proof contract preserves negative check/global outcomes, fails closed on void/malformed/absent hooks, deduplicates IDs, and distinguishes no-owned-resources', async () => {
  const fakePacket = {
    hostGatesAndResourceBudgets: { maxStageBWallClockBudgetMs: 180000, exclusiveSummaryFile: 'synthetic-only.json' },
    decisionAndStoppingRules: { numericalSufficientMarginCriterion: CRITERIA },
  };

  const runNestedPhase3Timeout = async ({ makeCheckOnAbort = null, globalOnAbortCleanup = null, checkOverrides = {} }) => {
    const mc = createManualClock(0);
    let summarySaved = false;
    const checks = Array.from({ length: 10 }, (_, idx) => {
      const base = {
        order: idx + 1,
        id: `c${idx + 1}`,
        expectedFailClosedOutcome: true,
        expectedChildLaunches: 1,
        ...checkOverrides,
        run: () => new Promise(() => {}),
      };
      if (makeCheckOnAbort) base.onAbort = makeCheckOnAbort(idx);
      return base;
    });

    const p = runStageBValidationR2({
      packet: fakePacket,
      packetSha256: FAKE_PACKET_SHA,
      receipt: STAGE_B_SYNTHETIC_RECEIPT,
      root: '/repo',
      now: mc.now,
      setTimer: mc.setTimer,
      clearTimer: mc.clearTimer,
      existsFn: () => false,
      writeExclusiveFn: () => {
        summarySaved = true;
      },
      runBuild: async () => ({ helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) }),
      runPhase1: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      runPhase2: async () => ({ hostGateBlocked: false, operationalFailures: 0, unresolvedContainers: 0 }),
      runPhase3: ({ totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) =>
        runStageBPhase3ControlledSuiteR2({
          checks,
          now: mc.now,
          setTimer: mc.setTimer,
          clearTimer: mc.clearTimer,
          timeOrigin: 1_000_000,
          phaseWatchdogMs: 200000,
          totalDeadlineAt,
          abortSignal,
          sharedCleanupDeadlineAt,
          onAbortCleanup: globalOnAbortCleanup,
        }),
    });

    await mc.settle();
    await mc.advanceTo(180000);
    const summary = await Promise.race([
      p,
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new assert.AssertionError({ message: 'R2_8_WATCHDOG_DID_NOT_SETTLE_NESTED_PHASE3' })),
          200,
        ).unref(),
      ),
    ]);
    assert.equal(summarySaved, true);
    assert.equal(mc.activeTimerCount, 0);
    return summary;
  };

  // (a) Explicit negative check.onAbort result (Codex counterexample 1)
  {
    const neg = { cleanupComplete: false, unresolvedContainers: 3, reason: 'OWNED_CHILDREN_STILL_ALIVE' };
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => neg,
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 3);
    assert.equal(summary.phase3.cleanupProof.reason, 'OWNED_CHILDREN_STILL_ALIVE');
    assert.deepEqual(summary.phase3.cleanupProof.hookOutcomes.checkOnAbort.rawOutcome, neg);
    assert.equal(summary.phase3.unresolvedContainers, 3);
    assert.equal(summary.phase3.results[0].unresolvedContainers, 3);
    assert.equal(summary.cleanupCoordination.cleanupComplete, false);
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 3);
    assert.ok(summary.cleanupCoordination.cleanupReasons.includes('OWNED_CHILDREN_STILL_ALIVE'));
    assert.equal(summary.decision.passed, false);
    assert.ok(summary.decision.reasons.includes('STAGE_B_TOTAL_WATCHDOG_EXCEEDED'));
    assert.ok(summary.decision.reasons.includes('UNRESOLVED_CLEANUP_DEBT:3'));
  }

  // (b) Explicit negative global onAbortCleanup result even when check.onAbort reports affirmative success (Codex counterexample 2)
  {
    const posCheck = { cleanupComplete: true, unresolvedContainers: 0 };
    const negGlobal = { cleanupComplete: false, unresolvedContainers: 3, reason: 'OWNED_CHILDREN_STILL_ALIVE' };
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => posCheck,
      globalOnAbortCleanup: async () => negGlobal,
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 3);
    assert.equal(summary.phase3.cleanupProof.reason, 'OWNED_CHILDREN_STILL_ALIVE');
    assert.deepEqual(summary.phase3.cleanupProof.hookOutcomes.checkOnAbort.rawOutcome, posCheck);
    assert.deepEqual(summary.phase3.cleanupProof.hookOutcomes.globalOnAbortCleanup.rawOutcome, negGlobal);
    assert.equal(summary.phase3.unresolvedContainers, 3);
    assert.equal(summary.cleanupCoordination.cleanupComplete, false);
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 3);
    assert.ok(summary.decision.reasons.includes('UNRESOLVED_CLEANUP_DEBT:3'));
  }

  // (c1) Deduplicate identical known unresolvedIds across check.onAbort + global onAbortCleanup
  {
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => ({
        cleanupComplete: false,
        unresolvedContainers: 2,
        unresolvedIds: ['job-a', 'job-b'],
        reason: 'TREE_REMAINS',
      }),
      globalOnAbortCleanup: async () => ({
        cleanupComplete: false,
        unresolvedContainers: 2,
        unresolvedIds: ['job-a', 'job-b'],
        reason: 'TREE_REMAINS',
      }),
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 2, 'Identical unresolvedIds must not be double-counted');
    assert.deepEqual(summary.phase3.cleanupProof.unresolvedIds, ['job-a', 'job-b']);
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 2);
  }

  // (c2) Retain conservative debt when identities are unknown across both hooks
  {
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => ({
        cleanupComplete: false,
        unresolvedContainers: 2,
        reason: 'CHECK_UNKNOWN_DEBT',
      }),
      globalOnAbortCleanup: async () => ({
        cleanupComplete: false,
        unresolvedContainers: 3,
        reason: 'GLOBAL_UNKNOWN_DEBT',
      }),
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 5, 'Unknown-identity debt across hooks must be retained conservatively');
    assert.equal(summary.cleanupCoordination.unresolvedContainers, 5);
    assert.match(summary.phase3.cleanupProof.reason, /CHECK_UNKNOWN_DEBT/);
    assert.match(summary.phase3.cleanupProof.reason, /GLOBAL_UNKNOWN_DEBT/);
  }

  // (d) Void, malformed/contradictory, and absent hooks fail closed
  const badHookReturns = [
    { label: 'void/undefined', value: undefined, expectedReason: 'CLEANUP_HOOK_PROOF_VOID_OR_MISSING' },
    { label: 'null', value: null, expectedReason: 'CLEANUP_HOOK_PROOF_MALFORMED' },
    { label: 'string', value: 'ok', expectedReason: 'CLEANUP_HOOK_PROOF_MALFORMED' },
    { label: 'empty object', value: {}, expectedReason: 'CLEANUP_HOOK_PROOF_MALFORMED' },
    { label: 'cleanupComplete:true without unresolvedContainers', value: { cleanupComplete: true }, expectedReason: 'CLEANUP_HOOK_PROOF_MALFORMED' },
    { label: 'contradictory cleanupComplete:true with unresolvedContainers:2', value: { cleanupComplete: true, unresolvedContainers: 2 }, expectedReason: 'CLEANUP_HOOK_PROOF_MALFORMED' },
  ];
  for (const bc of badHookReturns) {
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => bc.value,
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false, `${bc.label}: must fail closed`);
    assert.ok(summary.phase3.cleanupProof.unresolvedContainers >= 1, `${bc.label}: must retain debt >= 1`);
    assert.equal(summary.phase3.cleanupProof.reason, bc.expectedReason, `${bc.label}: reason mismatch`);
    assert.equal(summary.cleanupCoordination.cleanupComplete, false, `${bc.label}: coordination must fail closed`);
  }
  {
    // Absent hooks when owned cleanup is required (expectedChildLaunches: 1) -> fail closed
    const summary = await runNestedPhase3Timeout({ checkOverrides: { expectedChildLaunches: 1 } });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, false);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 1);
    assert.equal(summary.phase3.cleanupProof.reason, 'CLEANUP_HOOK_ABSENT_NO_AFFIRMATIVE_PROOF');
    assert.equal(summary.cleanupCoordination.cleanupComplete, false);
  }

  // (e) Affirmative positive controls & explicit verified no-owned-resources case
  {
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => ({ cleanupComplete: true, unresolvedContainers: 0 }),
      globalOnAbortCleanup: async () => ({ cleanupComplete: true, unresolvedContainers: 0 }),
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, true);
    assert.equal(summary.phase3.cleanupProof.verifiedNoOwnedResources, false);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 0);
    assert.equal(summary.phase3.cleanupProof.reason, null);
    assert.equal(summary.cleanupCoordination.cleanupComplete, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
  }
  {
    // Explicitly verified no-owned-resources case (expectedChildLaunches: 0 && noOwnedResources: true)
    const summary = await runNestedPhase3Timeout({
      checkOverrides: { expectedChildLaunches: 0, noOwnedResources: true },
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, true);
    assert.equal(summary.phase3.cleanupProof.verifiedNoOwnedResources, true);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 0);
    assert.equal(summary.phase3.cleanupProof.reason, null);
    assert.equal(summary.cleanupCoordination.cleanupComplete, true);
    assert.equal(summary.decision.classification, 'FAILED_NO_GO');
    assert.equal(summary.decision.passed, false);
  }
  {
    // Hook explicitly declaring noOwnedResources: true
    const summary = await runNestedPhase3Timeout({
      makeCheckOnAbort: () => async () => ({ cleanupComplete: true, noOwnedResources: true }),
    });
    assert.equal(summary.phase3.cleanupProof.cleanupComplete, true);
    assert.equal(summary.phase3.cleanupProof.verifiedNoOwnedResources, true);
    assert.equal(summary.phase3.cleanupProof.unresolvedContainers, 0);
    assert.equal(summary.cleanupCoordination.cleanupComplete, true);
  }
});
