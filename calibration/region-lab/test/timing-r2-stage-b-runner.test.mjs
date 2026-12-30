import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import {
  OwnedHostSamplerR2,
  STAGE_B_PHASE1_TICK_OFFSETS_MS,
} from '../lib/timing-r2-host-sampler.mjs';
import { Win32JobBrokerClientV3 } from '../lib/timing-r2-win32-broker-client-v3.mjs';
import {
  PINNED_CSC_SHA256,
  buildStageBBinariesR2,
  evaluateStageBMarginR2,
  runStageBPhase1SequentialR2,
  runStageBPhase2DualSamplerR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
} from '../lib/timing-r2-stage-b-runner.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from '../lib/timing-r2-harness.mjs';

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

function makeFakeBrokerProcess({
  mode = 'power-status-v2',
  helperSha = FAKE_HELPER_SHA,
  sampleDurationMs = 15,
  advanceClock = () => {},
  outputSequence = null,
  onRawCommand = null,
} = {}) {
  const child = new EventEmitter();
  child.pid = 7777;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  let jobSeq = 0;
  let callIdx = 0;
  let helloTick = 100000;
  const freq = 10_000_000;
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
      const line = String(chunk).trim();
      const msg = JSON.parse(line);
      if (typeof onRawCommand === 'function') {
        const custom = onRawCommand(msg, emitLine, child);
        if (custom === true) return;
      }
      if (msg.type === 'hello') {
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
          brokerHelloTick: helloTick,
          brokerTickFrequency: freq,
        });
      } else if (msg.type === 'set-cleanup-cutoff') {
        emitLine({ reqId: msg.reqId, ok: true, expiredBeforeReceipt: false, brokerCutoffTicks: helloTick + freq * 5 });
      } else if (msg.type === 'launch') {
        if (mode === 'power-status-v2' && msg.profile !== 'power_status_v2_exact') {
          emitLine({ reqId: msg.reqId, ok: false, reason: 'WORKLOAD_NOT_ALLOWED' });
          return;
        }
        if (activeJobs.size >= 2) {
          emitLine({ reqId: msg.reqId, ok: false, reason: 'BROKER_INFLIGHT_JOB_CAP' });
          return;
        }
        const jobId = `job-${++jobSeq}`;
        const pid = 9000 + jobSeq;
        activeJobs.set(jobId, { pid, scopeId: msg.scopeId, suspended: true, exited: false });
        emitLine({
          reqId: msg.reqId,
          ok: true,
          state: 'suspended',
          jobId,
          scopeId: msg.scopeId,
          pid,
          identityToken: `sess:${jobId}:${pid}`,
          preExecutionBound: true,
          survivesWorkerTermination: true,
        });
      } else if (msg.type === 'resume') {
        const job = activeJobs.get(msg.jobId);
        if (!job) {
          emitLine({ reqId: msg.reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
          return;
        }
        job.suspended = false;
        emitLine({ reqId: msg.reqId, ok: true, state: 'running', jobId: msg.jobId, pid: job.pid });
        const idx = callIdx++;
        const out = outputSequence ? outputSequence(idx) : { exitCode: 0, stdout: 'Online\n', stderr: '' };
        queueMicrotask(() => {
          advanceClock(out.durationMs ?? sampleDurationMs);
          job.exited = true;
          // Exact C# StartJobMonitor emission at timing-r2-win32-job-broker-v3.cs:1638 ("job-exited")
          emitLine({
            type: 'job-exited',
            jobId: msg.jobId,
            scopeId: job.scopeId,
            pid: job.pid,
            exitCode: out.exitCode,
            stdout: out.stdout,
            stderr: out.stderr,
            outputBytes: Buffer.byteLength((out.stdout || '') + (out.stderr || ''), 'utf8'),
            outputBudgetExceeded: out.outputBudgetExceeded === true,
          });
        });
      } else if (msg.type === 'terminate') {
        const job = activeJobs.get(msg.jobId);
        if (job) job.exited = true;
        emitLine({ reqId: msg.reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      } else if (msg.type === 'verify') {
        // Exact C# HandleVerify emission at timing-r2-win32-job-broker-v3.cs:1842-1849 (no inBudget key)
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
        // Exact C# HandleShutdown emission at timing-r2-win32-job-broker-v3.cs:1924-1929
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

test('Win32JobBrokerClientV3 enforces exact CLI args, hello-ack, 2-phase pre-resume rollback, and 4096B immediate framing', async () => {
  let nowMs = 500;
  let seenArgs = null;
  let resumeSent = false;
  let faultSeen = null;

  const client = new Win32JobBrokerClientV3({
    receipt: deferredReceipt,
    mode: 'power-status-v2',
    expectedHelperBinarySha256: FAKE_HELPER_SHA,
    now: () => (nowMs += 1),
    timeOrigin: 1_000_000,
    syntheticTransport: true,
    onProtocolFault: (f) => (faultSeen = f),
    transportFactory: ({ args }) => {
      seenArgs = args;
      return makeFakeBrokerProcess({
        mode: 'power-status-v2',
        helperSha: FAKE_HELPER_SHA,
        onRawCommand: (msg) => {
          if (msg.type === 'resume') resumeSent = true;
          return false;
        },
      });
    },
  });

  client.start();
  assert.deepEqual(seenArgs, ['--mode=power-status-v2', `--helper-sha256=${FAKE_HELPER_SHA}`]);
  const anchor = await client.hello('sess-1');
  assert.equal(anchor.sessionId, 'sess-1');

  // Rejected onPreResume rolls back suspended child with verified proof and NEVER sends resume
  await assert.rejects(
    () =>
      client.launchContainedQuery({
        scopeId: 'pre-resume-reject-1',
        profile: 'power_status_v2_exact',
        role: 'common',
        generation: 'gen-1',
        onPreResume: async () => {
          throw new Error('TIMING_R2_PARENT_REJECTED');
        },
      }),
    (err) => {
      assert.match(err.message, /TIMING_R2_PARENT_REJECTED/);
      assert.equal(err.rolledBack, true);
      assert.equal(err.verified, true);
      return true;
    },
  );
  assert.equal(resumeSent, false, 'resume MUST NOT be sent when onPreResume rejects');

  // Oversized 4097-byte unterminated frame triggers immediate protocol fault and clears rxBuf
  client.child.stdout.emit('data', Buffer.alloc(4097, 0x41));
  assert.equal(faultSeen?.reason, 'CONTROL_LINE_TOO_LARGE');
  assert.equal(client.rxBufferedBytes, 0);
});

test('buildStageBBinariesR2 enforces Stage B auth, pinned csc.exe SHA, /deterministic ban, one-build, and exclusive provenance', () => {
  const files = new Map([
    ['C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe', 'fake-csc-bytes'],
    ['/repo/calibration/region-lab/native/timing-r2-win32-power-status.cs', 'helper-cs'],
    ['/repo/calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs', 'broker-cs'],
    ['/repo/calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe', 'v2-exe'],
    ['/repo/calibration/region-lab/native/timing-r1-win32-job-broker.exe', 'v1-exe'],
  ]);
  const norm = (p) => p.replace(/\\/g, '/');
  const fakeHashes = new Map([
    ['C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe', PINNED_CSC_SHA256],
    ['/repo/calibration/region-lab/native/timing-r2-win32-power-status.cs', 'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36'],
    ['/repo/calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs', 'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723'],
    ['/repo/calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe', '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f'],
    ['/repo/calibration/region-lab/native/timing-r1-win32-job-broker.exe', '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871'],
  ]);
  const fakePacket = {
    parentsAndAcceptedStageAProvenance: {
      preservedPriorFrozenBinaries: {
        brokerV2Binary: { file: 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe', sha256: '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f' },
        brokerV1Binary: { file: 'calibration/region-lab/native/timing-r1-win32-job-broker.exe', sha256: '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871' },
      },
    },
    buildAndFreezeSpec: {
      compiler: {
        executable: 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe',
        version: '14.8.10001.0',
        sha256: PINNED_CSC_SHA256,
        requiredFlags: ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-'],
      },
      oneBuildFreezePolicy: { perTargetBuildWatchdogMs: 30000 },
      orderedBuildTargets: [
        {
          id: 'build_power_status_helper',
          sourceFile: 'calibration/region-lab/native/timing-r2-win32-power-status.cs',
          sourceSha256: 'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36',
          outputBinaryFile: 'calibration/region-lab/native/timing-r2-win32-power-status.exe',
          exactCommandArgs: ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-'],
          exclusiveProvenanceFile: 'docs/audit/out/helper-build-provenance.json',
        },
        {
          id: 'build_job_broker_v3',
          sourceFile: 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs',
          sourceSha256: 'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723',
          outputBinaryFile: 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe',
          exactCommandArgs: ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/warnaserror+', '/debug-'],
          exclusiveProvenanceFile: 'docs/audit/out/broker-v3-build-provenance.json',
        },
      ],
    },
  };

  // Deferred Stage A receipt rejected BEFORE compiler runs
  assert.throws(
    () => buildStageBBinariesR2({ packet: fakePacket, packetSha256: FAKE_PACKET_SHA, receipt: deferredReceipt, root: '/repo' }),
    /TIMING_R2_STAGE_B_NOT_AUTHORIZED/,
  );

  // Active Framework64 14.8.10001.0 pin check + fail-closed refusal on superseded V1-V6 hash and distinct Framework32 hash
  assert.equal(PINNED_CSC_SHA256, 'eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3');
  for (const [label, badSha] of [
    ['superseded V1-V6 Framework64 4.8.9221.0 hash', '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00'],
    ['distinct Framework32 14.8.10001.0 hash', '9e1257ca87282caebce4a04894a51c594a0453b287cd199c0c8e8bb3b0d6a19f'],
  ]) {
    let badSpawnCount = 0;
    assert.throws(
      () =>
        buildStageBBinariesR2({
          packet: fakePacket,
          packetSha256: FAKE_PACKET_SHA,
          receipt: STAGE_B_SYNTHETIC_RECEIPT,
          root: '/repo',
          existsFn: (p) => files.has(norm(p)) || files.has(norm(p).replace(/^[A-Za-z]:/, '')),
          hashFn: (p) => {
            if (norm(p) === 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe') return badSha;
            return fakeHashes.get(norm(p)) ?? fakeHashes.get(norm(p).replace(/^[A-Za-z]:/, ''));
          },
          spawnCompiler: () => {
            badSpawnCount++;
            return { status: 0, stdout: '', stderr: '' };
          },
        }),
      /TIMING_R2_COMPILER_SHA256_MISMATCH/,
      `Must reject ${label} before spawning compiler`,
    );
    assert.equal(badSpawnCount, 0, `Compiler must never spawn on ${label}`);
  }
  {
    const stalePacket = structuredClone(fakePacket);
    stalePacket.buildAndFreezeSpec.compiler.sha256 = '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00';
    assert.throws(
      () =>
        buildStageBBinariesR2({
          packet: stalePacket,
          packetSha256: FAKE_PACKET_SHA,
          receipt: STAGE_B_SYNTHETIC_RECEIPT,
          root: '/repo',
        }),
      /TIMING_R2_COMPILER_PIN_MISMATCH/,
    );
  }

  // Positive synthetic build writes both binaries & provenance once
  const written = new Map();
  let compileCount = 0;
  const resolveKey = (p) => norm(p).replace(/^[A-Za-z]:/, '');
  const hashFn = (p) => {
    const k = norm(p);
    if (fakeHashes.has(k)) return fakeHashes.get(k);
    const k2 = resolveKey(p);
    if (fakeHashes.has(k2)) return fakeHashes.get(k2);
    const content = files.get(k2) ?? written.get(k2);
    return crypto.createHash('sha256').update(content).digest('hex');
  };
  const existsFn = (p) => files.has(norm(p)) || files.has(resolveKey(p)) || written.has(resolveKey(p));

  const built = buildStageBBinariesR2({
    packet: fakePacket,
    packetSha256: FAKE_PACKET_SHA,
    receipt: STAGE_B_SYNTHETIC_RECEIPT,
    root: '/repo',
    hashFn,
    existsFn,
    writeExclusiveFn: (p, text) => {
      const k = resolveKey(p);
      assert.equal(written.has(k), false);
      written.set(k, text);
    },
    spawnCompiler: (exe, args) => {
      compileCount++;
      const outKey =
        compileCount === 1
          ? '/repo/calibration/region-lab/native/timing-r2-win32-power-status.exe'
          : '/repo/calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe';
      files.set(outKey, `built-binary-${compileCount}`);
      return { status: 0, stdout: '', stderr: '' };
    },
  });
  assert.equal(compileCount, 2);
  assert.match(built.helperBinarySha256, /^[a-f0-9]{64}$/);
  assert.match(built.brokerV3BinarySha256, /^[a-f0-9]{64}$/);
  assert.equal(written.size, 2);

  // Second build attempt fails closed because binaries already exist (one-build policy!)
  assert.throws(
    () =>
      buildStageBBinariesR2({
        packet: fakePacket,
        packetSha256: FAKE_PACKET_SHA,
        receipt: STAGE_B_SYNTHETIC_RECEIPT,
        root: '/repo',
        hashFn,
        existsFn,
        writeExclusiveFn: () => {},
        spawnCompiler: () => ({ status: 0, stdout: '', stderr: '' }),
      }),
    /TIMING_R2_BUILD_TARGET_ALREADY_EXISTS_build_power_status_helper/,
  );
});

function createVirtualClock(startMs = 0) {
  let nowMs = startMs;
  let nextId = 0;
  let pumping = false;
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

test('Phase 1 runs exact 30 sequential samples (0..29000ms) while default Stage C sampler still rejects tick 15000', async () => {
  // 1. Default Stage C sampler (no stageBScheduleOffsetsMs) STILL rejects tick 15000!
  const defaultSampler = new OwnedHostSamplerR2({
    kind: 'synthetic',
    receipt: deferredReceipt,
    helperBinarySha256: FAKE_HELPER_SHA,
    now: () => 100,
    setTimer: setTimeout,
    clearTimer: clearTimeout,
    dependencies: { synthetic: true, readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }), startOwnedQuery: () => {} },
  });
  assert.throws(() => defaultSampler.sample({ tickOffsetMs: 15000, preflight: false }), /TIMING_R2_HOST_TICK/);

  // 2. Physical Stage C mode strictly forbids stageBScheduleOffsetsMs!
  assert.throws(
    () =>
      new OwnedHostSamplerR2({
        kind: 'physical',
        receipt: {
          ...STAGE_B_SYNTHETIC_RECEIPT,
          stageCPhysicalMeasurementAuthorized: true,
          measurementExecution: 'explicitly_authorized',
          attemptsAuthorized: 1,
          attemptConsumed: false,
        },
        helperBinarySha256: FAKE_HELPER_SHA,
        now: () => 100,
        setTimer: setTimeout,
        clearTimer: clearTimeout,
        stageBScheduleOffsetsMs: STAGE_B_PHASE1_TICK_OFFSETS_MS,
        dependencies: { readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }), startOwnedQuery: () => {} },
      }),
    /TIMING_R2_STAGE_B_SCHEDULE_FORBIDDEN_IN_PHYSICAL/,
  );

  // 3. Full Phase 1 sequential run produces 30 valid samples with session_first #0 separate from 29 warm samples
  const vc = createVirtualClock(1000);
  const p1 = await runStageBPhase1SequentialR2({
    receipt: deferredReceipt,
    helperBinarySha256: FAKE_HELPER_SHA,
    samplerKind: 'synthetic',
    now: vc.now,
    setTimer: vc.setTimer,
    clearTimer: vc.clearTimer,
    timeOrigin: 1_000_000,
    readMemory: () => ({ availableMiB: 3072, logicalCpus: 12 }),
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
          makeFakeBrokerProcess({
            mode,
            helperSha: expectedHelperBinarySha256,
            advanceClock: vc.advance,
            outputSequence: (idx) => ({
              exitCode: 0,
              stdout: 'Online\n',
              stderr: '',
              durationMs: idx === 0 ? 120 : 40,
            }),
          }),
      }),
  });

  assert.equal(p1.completedCount, 30);
  assert.equal(p1.overlaps, 0);
  assert.equal(p1.operationalFailures, 0);
  assert.equal(p1.unresolvedContainers, 0);
  assert.equal(p1.sessionFirstSample0.invocationClass, 'session_first');
  assert.equal(p1.sessionSubsequentWarmStats.count, 29);
  assert.equal(p1.sessionSubsequentWarmStats.smallSampleP99Omitted, true);
  assert.equal(p1.samples[29].plannedTickOffsetMs, 29000);
});

test('Phase 2 runs 2 concurrent samplers (common + parent) sharing 1 broker V3 across 15 synchronized ticks = 30 samples', async () => {
  const vc = createVirtualClock(2000);
  const p2 = await runStageBPhase2DualSamplerR2({
    receipt: deferredReceipt,
    helperBinarySha256: FAKE_HELPER_SHA,
    samplerKind: 'synthetic',
    now: vc.now,
    setTimer: vc.setTimer,
    clearTimer: vc.clearTimer,
    timeOrigin: 1_000_000,
    readMemory: () => ({ availableMiB: 3072, logicalCpus: 12 }),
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
          makeFakeBrokerProcess({
            mode,
            helperSha: expectedHelperBinarySha256,
            sampleDurationMs: 25,
            advanceClock: vc.advance,
          }),
      }),
  });

  assert.equal(p2.completedCount, 30);
  assert.equal(p2.overlaps, 0);
  assert.equal(p2.identityCollisions, 0);
  assert.equal(p2.operationalFailures, 0);
  assert.equal(p2.unresolvedContainers, 0);
  assert.equal(p2.samples.filter((s) => s.role === 'common').length, 15);
  assert.equal(p2.samples.filter((s) => s.role === 'parent').length, 15);
});

test('Phase 3 treats expected fail-closed outcomes as check PASS and unexpected non-rejection/leaks as FAIL; evaluateStageBMarginR2 checks exact <= boundaries', async () => {
  const executedOrders = [];
  const mkChecks = (failCheck4 = false) =>
    Array.from({ length: 10 }, (_, idx) => ({
      order: idx + 1,
      id: `check_${idx + 1}`,
      expectedFailClosedOutcome: idx < 6,
      expectedChildLaunches: idx < 2 ? 0 : 1,
      expectedPreLaunchRejectedRpcs: idx < 2 ? 1 : 0,
      run: async () => {
        executedOrders.push(idx + 1);
        return {
          passed: !(failCheck4 && idx === 3),
          observedReason: idx < 6 ? 'EXPECTED_FAIL_CLOSED' : 'OK',
          actualChildLaunches: idx < 2 ? 0 : 1,
          actualPreLaunchRejectedRpcs: idx < 2 ? 1 : 0,
          unresolvedContainers: failCheck4 && idx === 3 ? 1 : 0,
        };
      },
    }));

  const p3Pass = await runStageBPhase3ControlledSuiteR2({ checks: mkChecks(false) });
  assert.equal(p3Pass.passedCount, 10);
  assert.equal(p3Pass.executedCount, 10);
  assert.equal(p3Pass.countsVerified, true);
  assert.equal(p3Pass.operationalAbort, false);

  executedOrders.length = 0;
  const p3Fail = await runStageBPhase3ControlledSuiteR2({ checks: mkChecks(true) });
  // R4 stop-on-first-failure: check 4 fails with an unresolved container -> stop immediately; checks 5..10 do not run.
  assert.equal(p3Fail.passedCount, 3);
  assert.equal(p3Fail.executedCount, 4);
  assert.deepEqual(executedOrders, [1, 2, 3, 4]);
  assert.equal(p3Fail.operationalAbort, true);
  assert.equal(p3Fail.unresolvedContainers, 1);

  const criteria = {
    requiredPhase3PassCount: 10,
    requiredPhase3TotalCount: 10,
    phase1SessionFirstSample0: { operator: '<=', limitMs: 600 },
    phase1SessionSubsequentWarmMax: { operator: '<=', limitMs: 400 },
    phase1SessionSubsequentWarmP95: { operator: '<=', limitMs: 250 },
    phase2DualSamplerMax: { operator: '<=', limitMs: 500 },
    passClassification: 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN',
    failMarginClassification: 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE',
  };

  const mkInputs = ({ cold = 600, warmMax = 400, warmP95 = 250, dualMax = 500, hostGateBlocked = false, overlaps = 0 } = {}) => ({
    phase1: {
      hostGateBlocked,
      completedCount: 30,
      overlaps,
      operationalFailures: 0,
      unresolvedContainers: 0,
      sessionFirstSample0: { completeLifecycleMs: cold },
      sessionSubsequentWarmStats: { maxMs: warmMax, p95NearestRankMs: warmP95 },
    },
    phase2: {
      hostGateBlocked: false,
      completedCount: 30,
      overlaps: 0,
      operationalFailures: 0,
      unresolvedContainers: 0,
      combinedStats: { maxMs: dualMax },
    },
    phase3: p3Pass,
    criteria,
  });

  // Exact inclusive boundary <= passes
  assert.equal(evaluateStageBMarginR2(mkInputs()).classification, 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN');
  // Exceeding ANY single bound by 0.001ms triggers MARGIN_INSUFFICIENT
  assert.equal(evaluateStageBMarginR2(mkInputs({ cold: 600.001 })).classification, 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE');
  assert.equal(evaluateStageBMarginR2(mkInputs({ warmMax: 400.001 })).classification, 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE');
  assert.equal(evaluateStageBMarginR2(mkInputs({ warmP95: 250.001 })).classification, 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE');
  assert.equal(evaluateStageBMarginR2(mkInputs({ dualMax: 500.001 })).classification, 'MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE');
  assert.equal(evaluateStageBMarginR2(mkInputs({ hostGateBlocked: true })).classification, 'HOST_GATE_BLOCKED');
  assert.equal(evaluateStageBMarginR2(mkInputs({ overlaps: 1 })).classification, 'FAILED_NO_GO');
});

test('runStageBValidationR2 starts 180s budget AFTER builds freeze, preserves absent R2 ledger, and Stage B import closure is 0 missing', async () => {
  const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2);
  assert.equal(closure.verified, true);
  assert.deepEqual(closure.missing, []);

  let nowMs = 0;
  const fakePacket = {
    hostGatesAndResourceBudgets: { maxStageBWallClockBudgetMs: 180000, exclusiveSummaryFile: null },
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

  const summary = await runStageBValidationR2({
    packet: fakePacket,
    packetSha256: FAKE_PACKET_SHA,
    receipt: STAGE_B_SYNTHETIC_RECEIPT,
    root: '/repo',
    now: () => nowMs,
    existsFn: () => false,
    runBuild: async () => {
      nowMs += 45000; // builds take 45s BEFORE 180s native validation timer starts!
      return { helperBinarySha256: FAKE_HELPER_SHA, brokerV3BinarySha256: 'e'.repeat(64) };
    },
    runPhase1: async () => {
      nowMs += 30000;
      return {
        hostGateBlocked: false,
        completedCount: 30,
        overlaps: 0,
        operationalFailures: 0,
        unresolvedContainers: 0,
        sessionFirstSample0: { completeLifecycleMs: 100 },
        sessionSubsequentWarmStats: { maxMs: 80, p95NearestRankMs: 60 },
      };
    },
    runPhase2: async () => {
      nowMs += 15000;
      return {
        hostGateBlocked: false,
        completedCount: 30,
        overlaps: 0,
        operationalFailures: 0,
        unresolvedContainers: 0,
        combinedStats: { maxMs: 90 },
      };
    },
    runPhase3: async () => {
      nowMs += 10000;
      return { passedCount: 10, totalCount: 10, unresolvedContainers: 0, operationalAbort: false };
    },
  });

  assert.equal(summary.nativeValidationBudgetStartsAfterBuildFreeze, true);
  assert.equal(summary.nativeValidationElapsedMs, 55000);
  assert.equal(summary.r2LedgerAbsentVerified, true);
  assert.equal(summary.decision.classification, 'STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN');
  assert.equal(summary.stageCAuthorized, false);
  assert.equal(summary.stage8Complete, false);
});
