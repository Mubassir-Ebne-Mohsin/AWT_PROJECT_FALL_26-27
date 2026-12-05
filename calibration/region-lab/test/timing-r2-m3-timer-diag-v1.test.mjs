import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { repository } from '../lib/protocol.mjs';
import { fileHash } from '../lib/timing-r1-native-v3.mjs';
import { hashR2 } from '../lib/timing-r2-core.mjs';
import { PINNED_CSC_SHA256 } from '../lib/timing-r2-stage-b-runner.mjs';
import {
  TIMER_DIAG_ADDITIVE_FILES,
  TIMER_DIAG_BINARY_REL,
  TIMER_DIAG_MARKER_REL,
  TIMER_DIAG_OUTPUT_REL,
  TIMER_DIAG_PACKET_FORMAT,
  TIMER_DIAG_PACKET_REL,
  TIMER_DIAG_PRESERVED_PINS,
  TIMER_DIAG_RECEIPT_FORMAT,
  TIMER_DIAG_RECEIPT_REL,
  TIMER_DIAG_RUN_ID,
  TIMER_DIAG_SOURCE_REL,
  auditTimerDiagCSharpSafetyV1,
  buildMicroDiagScheduleV1,
  buildTimerDiagBinaryV1,
  classifyTimerDiagOutcomeV1,
  executeTimerDiagV1,
  verifyTimerDiagPacketV1,
  verifyTimerDiagSavedRunV1,
} from '../lib/timing-r2-m3-timer-diag-v1.mjs';
import { runTimerDiagCliV1 } from '../timing-feasibility-r2-m3-timer-diag-v1.mjs';

function makeDisposableWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-timer-diag-v1-'));
  const copyFile = (rel) => {
    const src = path.resolve(repository, rel);
    const dst = path.resolve(dir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  };
  for (const rel of TIMER_DIAG_ADDITIVE_FILES) copyFile(rel);
  for (const ref of Object.values(TIMER_DIAG_PRESERVED_PINS)) copyFile(ref.file);
  copyFile(TIMER_DIAG_PACKET_REL);
  return dir;
}

function makeValidReceipt(packetFull, packet) {
  return {
    format: TIMER_DIAG_RECEIPT_FORMAT,
    runId: TIMER_DIAG_RUN_ID,
    packetSha256: fileHash(packetFull),
    sourceInventorySha256: packet.sourceInventorySha256,
    buildAndRunAuthorized: true,
    attemptsAuthorized: 1,
    attemptConsumed: false,
    automaticRetry: false,
    r2WorkloadAuthorized: false,
    r2LedgerTouchForbidden: true,
    noGlobalTimerMutation: true,
    stage8Acceptance: false,
  };
}

test('TD-1: C# source passes static safety contract and rejects global Windows timer/power mutation APIs', () => {
  const cs = fs.readFileSync(path.resolve(repository, TIMER_DIAG_SOURCE_REL), 'utf8');
  assert.deepEqual(auditTimerDiagCSharpSafetyV1(cs), { safe: true });
  assert.throws(() => auditTimerDiagCSharpSafetyV1(cs + '\nprivate static extern uint timeBeginPeriod(uint p);'), /TIMER_DIAG_CS_FORBIDDEN_API/);
  assert.throws(() => auditTimerDiagCSharpSafetyV1(cs + '\nprivate static extern int NtSetTimerResolution(uint a, bool b, out uint c);'), /TIMER_DIAG_CS_FORBIDDEN_API/);
  assert.throws(() => auditTimerDiagCSharpSafetyV1(cs + '\nProcess.Start("powercfg");'), /TIMER_DIAG_CS_FORBIDDEN_API/);
  assert.throws(() => auditTimerDiagCSharpSafetyV1(cs.replace(/CREATE_WAITABLE_TIMER_HIGH_RESOLUTION/g, 'NO_FLAG')), /TIMER_DIAG_CS_MISSING_HIRES_FLAG/);
});

test('TD-2: Schedule generator is deterministic, bounded, and non-integer', () => {
  const a = buildMicroDiagScheduleV1();
  const b = buildMicroDiagScheduleV1();
  assert.equal(a.count, 200);
  assert.equal(a.sha256, b.sha256);
  assert.ok(a.totalSpanMs > 1000 && a.totalSpanMs < 5000, `unexpected span ${a.totalSpanMs}`);
  for (let i = 1; i < a.schedule.length; i++) {
    assert.ok(a.schedule[i].offsetMs > a.schedule[i - 1].offsetMs);
  }
});

test('TD-3: Live non-executable packet passes --verify-packet and refuses --build-and-run while receipt is absent', async () => {
  assert.equal(fs.existsSync(path.resolve(repository, TIMER_DIAG_RECEIPT_REL)), false, 'Live receipt must remain absent');
  assert.equal(fs.existsSync(path.resolve(repository, TIMER_DIAG_BINARY_REL)), false, 'Live binary must remain absent');
  assert.equal(fs.existsSync(path.resolve(repository, TIMER_DIAG_OUTPUT_REL)), false, 'Live output dir must remain absent');

  const v = await runTimerDiagCliV1(['--verify-packet', TIMER_DIAG_PACKET_REL]);
  assert.equal(v.exitCode, 0);
  assert.equal(v.output.verified, true);
  assert.equal(v.output.nativeExecuted, false);
  assert.equal(v.output.sourceCount, TIMER_DIAG_ADDITIVE_FILES.length);

  const run = await runTimerDiagCliV1(['--build-and-run', TIMER_DIAG_PACKET_REL]);
  assert.equal(run.exitCode, 2);
  assert.match(run.output.error, /TIMER_DIAG_RECEIPT_MISSING/);
  assert.equal(fs.existsSync(path.resolve(repository, TIMER_DIAG_MARKER_REL)), false);
});

test('TD-4: Packet and receipt verifier fails closed on tampered flags, source drift, preserved pin drift, and receipt mutations', () => {
  const packetFull = path.resolve(repository, TIMER_DIAG_PACKET_REL);
  const packet = JSON.parse(fs.readFileSync(packetFull, 'utf8'));
  const validReceipt = makeValidReceipt(packetFull, packet);

  const ok = verifyTimerDiagPacketV1({ receipt: validReceipt, requireReceipt: true });
  assert.equal(ok.verified, true);
  assert.equal(ok.receiptVerified, true);

  // Receipt negative mutations
  const badReceipts = [
    { ...validReceipt, attemptsAuthorized: 2 },
    { ...validReceipt, automaticRetry: true },
    { ...validReceipt, r2WorkloadAuthorized: true },
    { ...validReceipt, r2LedgerTouchForbidden: false },
    { ...validReceipt, noGlobalTimerMutation: false },
    { ...validReceipt, attemptConsumed: true },
    { ...validReceipt, packetSha256: '0'.repeat(64) },
  ];
  for (const r of badReceipts) {
    assert.throws(() => verifyTimerDiagPacketV1({ receipt: r, requireReceipt: true }), /TIMER_DIAG_RECEIPT_INVALID/);
  }

  // Packet mutation: /deterministic flag forbidden
  const badPacketText = JSON.stringify({
    ...packet,
    buildSpec: { ...packet.buildSpec, commandArgs: [...packet.buildSpec.commandArgs, '/deterministic'] },
  });
  assert.throws(
    () =>
      verifyTimerDiagPacketV1({
        requireReceipt: false,
        readFileFn: (p) => (p === packetFull ? badPacketText : fs.readFileSync(p, 'utf8')),
      }),
    /TIMER_DIAG_BUILD_FLAGS_INVALID/,
  );

  // Source drift
  assert.throws(
    () =>
      verifyTimerDiagPacketV1({
        requireReceipt: false,
        hashFn: (p) => (p.endsWith('timing-r2-win32-timer-diag-v1.cs') ? 'f'.repeat(64) : fileHash(p)),
      }),
    /TIMER_DIAG_SOURCE_DRIFT/,
  );

  // Preserved R2 ledger drift
  assert.throws(
    () =>
      verifyTimerDiagPacketV1({
        requireReceipt: false,
        hashFn: (p) => (p.endsWith('timing-feasibility-r2-attempt-consumed.json') ? 'a'.repeat(64) : fileHash(p)),
      }),
    /TIMER_DIAG_PRESERVED_DRIFT_consumedR2Ledger/,
  );
});

test('TD-5: End-to-end synthetic execution runs all 3 arms, writes exclusive marker/provenance/summary/manifest, and passes --verify-run', async () => {
  const tmp = makeDisposableWorkspace();
  try {
    const packetFull = path.resolve(tmp, TIMER_DIAG_PACKET_REL);
    const packet = JSON.parse(fs.readFileSync(packetFull, 'utf8'));
    const receipt = makeValidReceipt(packetFull, packet);
    fs.writeFileSync(path.resolve(tmp, TIMER_DIAG_RECEIPT_REL), JSON.stringify(receipt, null, 2) + '\n');

    let fakeNow = 1000;
    const sched = buildMicroDiagScheduleV1(packet.scheduleSpec);

    const fakeCompiler = (_exe, _args) => {
      const outBin = path.resolve(tmp, TIMER_DIAG_BINARY_REL);
      fs.writeFileSync(outBin, Buffer.from('FAKE_PE_TIMER_DIAG_V1'));
      return { status: 0, signal: null, error: null, stdout: '', stderr: '' };
    };

    // Instant deterministic virtual timer for Arm A simulating ~16 ms tick quantization
    const fakeSetTimer = (fn, delay) => {
      queueMicrotask(() => {
        fakeNow += Math.max(1, Math.ceil((delay || 1) / 16) * 16);
        fn();
      });
      return Symbol('t');
    };
    const fakeClearTimer = () => {};

    const fakeSelfTest = () => ({
      status: 0,
      signal: null,
      error: null,
      stderr: '',
      stdout: JSON.stringify({
        kind: 'win32-timer-diag-v1-self-test',
        stopwatchFrequency: 10000000,
        stopwatchHighRes: true,
        before: { ntStatus: 0, minRes100ns: 156250, maxRes100ns: 5000, curRes100ns: 156250, curResMs: 15.625, timeAdjOk: true, timeAdjustment: 156250, timeIncrement: 156250, timeAdjustmentDisabled: true },
        after: { ntStatus: 0, curRes100ns: 156250, curResMs: 15.625, unchanged: true },
        highResTimerSupported: true,
        createWin32Error: 0,
        selfTestOk: true,
        waitWin32Error: 0,
        sampleCount: 200,
        latenessMs: Array.from({ length: 200 }, (_, i) => 0.15 + (i % 5) * 0.08),
      }),
    });

    // Fake pipe child emitting ANCHOR, 200 T lines with ~0.4ms lateness, and DONE
    const fakeSpawnPipeChild = () => {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kill = () => {};
      let inBuf = '';
      child.stdin.on('data', (chunk) => { inBuf += chunk.toString('utf8'); });
      child.stdin.on('end', () => {
        const anchorNow = fakeNow;
        child.stdout.write('ANCHOR,0\n');
        for (const item of sched.schedule) {
          fakeNow = anchorNow + item.offsetMs + 0.45;
          child.stdout.write(`T,${item.id},${item.offsetMs},${(item.offsetMs + 0.35).toFixed(3)}\n`);
        }
        child.stdout.write('DONE,156250,156250,1\n');
        child.stdout.end();
        child.stderr.end();
        queueMicrotask(() => child.emit('close', 0));
      });
      return child;
    };

    const res = await executeTimerDiagV1({
      root: tmp,
      spawnCompiler: fakeCompiler,
      spawnSelfTest: fakeSelfTest,
      spawnPipeChild: fakeSpawnPipeChild,
      now: () => fakeNow,
      setTimer: fakeSetTimer,
      clearTimer: fakeClearTimer,
      eluFn: (prev) => (prev ? { active: 10, idle: 990, utilization: 0.01 } : { active: 0, idle: 0, utilization: 0 }),
      syntheticMode: true,
    });

    assert.equal(res.ok, true);
    assert.equal(res.decision.classification, 'HIGH_RES_PIPE_PACER_VIABLE');
    assert.equal(res.decision.supportsM3V3PipePacer, true);

    // Offline verification passes
    const ver = verifyTimerDiagSavedRunV1({ root: tmp });
    assert.equal(ver.verified, true);
    assert.equal(ver.filesVerified, 3);
    assert.equal(ver.supportsM3V3PipePacer, true);

    // Second attempt refuses cleanly (consumed start marker)
    await assert.rejects(
      () => executeTimerDiagV1({ root: tmp, spawnCompiler: fakeCompiler, spawnSelfTest: fakeSelfTest, spawnPipeChild: fakeSpawnPipeChild, syntheticMode: true }),
      /TIMER_DIAG_ATTEMPT_ALREADY_CONSUMED/,
    );

    // Offline verifier rejects global timer resolution mutation
    const sumPath = path.resolve(tmp, `${TIMER_DIAG_OUTPUT_REL}/timer-diag-summary.json`);
    const mutated = JSON.parse(fs.readFileSync(sumPath, 'utf8'));
    mutated.armB_win32QueryAndSelfTest.after.unchanged = false;
    fs.writeFileSync(sumPath, JSON.stringify(mutated, null, 2) + '\n');
    assert.throws(() => verifyTimerDiagSavedRunV1({ root: tmp }), /TIMER_DIAG_ARTIFACT_DRIFT/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('TD-6: Classifier fails closed when global timer resolution changes, negative ANCHOR skew occurs, or pipe p99 exceeds 2.0 ms', () => {
  const base = {
    setTimeoutArm: { stats: { p99Ms: 15.8 } },
    selfTestArm: { highResTimerSupported: true, selfTestOk: true, after: { unchanged: true } },
    pipeArm: { globalTimerRes: { globalTimerResUnchanged: true }, nodePipeWakeupStats: { minMs: 0.1, p99Ms: 0.8, maxMs: 2.1 }, eluUtilizationPct: 1.5 },
  };
  assert.equal(classifyTimerDiagOutcomeV1(base).classification, 'HIGH_RES_PIPE_PACER_VIABLE');

  assert.equal(
    classifyTimerDiagOutcomeV1({ ...base, selfTestArm: { ...base.selfTestArm, after: { unchanged: false } } }).classification,
    'HIGH_RES_TIMER_UNAVAILABLE_OR_UNSAFE',
  );
  assert.equal(
    classifyTimerDiagOutcomeV1({ ...base, pipeArm: { ...base.pipeArm, nodePipeWakeupStats: { minMs: -0.9, p99Ms: 0.8, maxMs: 2.1 } } }).classification,
    'HIGH_RES_PIPE_PACER_INSUFFICIENT_MARGIN',
  );
  assert.equal(
    classifyTimerDiagOutcomeV1({ ...base, pipeArm: { ...base.pipeArm, nodePipeWakeupStats: { minMs: 0.1, p99Ms: 2.4, maxMs: 4.0 } } }).classification,
    'HIGH_RES_PIPE_PACER_INSUFFICIENT_MARGIN',
  );
  assert.equal(
    classifyTimerDiagOutcomeV1({ ...base, pipeArm: { ...base.pipeArm, eluUtilizationPct: 12.0 } }).classification,
    'HIGH_RES_PIPE_PACER_INSUFFICIENT_MARGIN',
  );
});

test('TD-7: Single-shot summary is still persisted cleanly when Arm C observes ambient globalTimerResUnchanged=false', async () => {
  const tmp = makeDisposableWorkspace();
  try {
    const packetFull = path.resolve(tmp, TIMER_DIAG_PACKET_REL);
    const packet = JSON.parse(fs.readFileSync(packetFull, 'utf8'));
    fs.writeFileSync(path.resolve(tmp, TIMER_DIAG_RECEIPT_REL), JSON.stringify(makeValidReceipt(packetFull, packet), null, 2) + '\n');
    let fakeNow = 2000;
    const sched = buildMicroDiagScheduleV1(packet.scheduleSpec);
    const res = await executeTimerDiagV1({
      root: tmp,
      spawnCompiler: () => {
        fs.writeFileSync(path.resolve(tmp, TIMER_DIAG_BINARY_REL), Buffer.from('FAKE_PE'));
        return { status: 0, signal: null, error: null, stdout: '', stderr: '' };
      },
      spawnSelfTest: () => ({
        status: 0, signal: null, error: null, stderr: '',
        stdout: JSON.stringify({
          kind: 'win32-timer-diag-v1-self-test', stopwatchFrequency: 10000000, stopwatchHighRes: true,
          before: { curRes100ns: 156250 }, after: { curRes100ns: 156250, unchanged: true },
          highResTimerSupported: true, selfTestOk: true, sampleCount: 200,
          latenessMs: Array.from({ length: 200 }, () => 0.2),
        }),
      }),
      spawnPipeChild: () => {
        const child = new EventEmitter();
        child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => {};
        child.stdin.on('data', () => {});
        child.stdin.on('end', () => {
          const anchorNow = fakeNow;
          child.stdout.write('READY\nANCHOR,0\n');
          for (const item of sched.schedule) {
            fakeNow = anchorNow + item.offsetMs + 0.4;
            child.stdout.write(`T,${item.id},${item.offsetMs},${(item.offsetMs + 0.3).toFixed(3)}\n`);
          }
          child.stdout.write('DONE,156250,10000,0\n');
          child.stdout.end(); child.stderr.end();
          queueMicrotask(() => child.emit('close', 0));
        });
        return child;
      },
      now: () => fakeNow,
      setTimer: (fn, delay) => { queueMicrotask(() => { fakeNow += Math.max(1, delay || 1); fn(); }); return Symbol('t'); },
      clearTimer: () => {},
      eluFn: (prev) => (prev ? { active: 5, idle: 995, utilization: 0.005 } : { active: 0, idle: 0, utilization: 0 }),
      syntheticMode: true,
    });
    assert.equal(res.decision.classification, 'HIGH_RES_TIMER_UNAVAILABLE_OR_UNSAFE');
    assert.equal(res.decision.supportsM3V3PipePacer, false);
    assert.equal(fs.existsSync(path.resolve(tmp, `${TIMER_DIAG_OUTPUT_REL}/timer-diag-summary.json`)), true);
    assert.throws(() => verifyTimerDiagSavedRunV1({ root: tmp }), /TIMER_DIAG_PIPE_GLOBAL_RES_MUTATED/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
