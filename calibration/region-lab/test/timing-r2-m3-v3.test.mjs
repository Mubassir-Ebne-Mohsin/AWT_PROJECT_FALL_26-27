// Additive V3 test suite for the M3 V3 high-res pipe-pacer scheduler, cleanup proof V3,
// one-build-and-freeze helper, binding/proposal validation, synthetic 9-cell campaign, and offline verifier.
import test from 'node:test';
import assert from 'node:assert/strict';
import EventEmitter from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVirtualClock } from './lp1-native-fixtures.mjs';
import { authorizationR2, makePlansR2, packetR2, TIMING_R2_SHA, hashR2 } from '../lib/timing-r2-core.mjs';
import { collectTimingCellV3 } from '../lib/timing-r2-m3-collector.mjs';
import { SyntheticWorkerEndpointV3, createResourceWorkerHandlerV3, createEchoWorkerHandlerV3 } from '../lib/timing-r2-m3-workers.mjs';
import {
  PACER_SOURCE_REL,
  PACER_BINARY_REL,
  PACER_BUILD_FLAGS,
  PACER_COMPILER_DEFAULT,
  PACER_PROVENANCE_FILENAME,
  auditHighResPacerCSharpSafetyV1,
  verifyPeWinExeHeaderV3,
  buildHighResPacerBinaryV3,
  HighResPipeTimerV3,
} from '../lib/timing-r2-m3-highres-timer-v3.mjs';
import { validateTimingCellV3CleanupV3, pacerProofReasonsV3 } from '../lib/timing-r2-m3-cleanup-proof-v3.mjs';
import {
  ROOT,
  M3_V3_NAMESPACE,
  FROZEN_M3_BINARIES,
  M3_PROVENANCE,
  PRESERVED_V2_ARTIFACTS,
  m3V3ExpectedInventory,
  validateM3ProposalV3,
  verifyM3EngineeringV3,
  prepareM3PhysicalBindingV3,
  createM3TestBindingV3,
} from '../lib/timing-r2-m3-binding-v3.mjs';
import { runM3CampaignV3 } from '../lib/timing-r2-m3-campaign-v3.mjs';
import { verifyM3SavedRunV3 } from '../lib/timing-r2-m3-verifier-v3.mjs';
import { executeM3CliV3 } from '../timing-feasibility-r2-m3-v3.mjs';
import { PINNED_CSC_SHA256 } from '../lib/timing-r2-stage-b-runner.mjs';

const ORIGIN = 1796224292343.893;
const memory = () => ({ availableMiB: 4096, logicalCpus: 12 });

function makeMinimalPeBuffer({ machine = 0x8664, magic = 0x020b, subsystem = 2 } = {}) {
  const buf = Buffer.alloc(512, 0);
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  const peOff = 0x80;
  buf.writeUInt32LE(peOff, 0x3c);
  buf[peOff] = 0x50;
  buf[peOff + 1] = 0x45;
  buf.writeUInt16LE(machine, peOff + 4);
  const optOff = peOff + 24;
  buf.writeUInt16LE(magic, optOff);
  buf.writeUInt16LE(subsystem, optOff + 68);
  return buf;
}

/** Deterministic in-process fake pipe transport mimicking timing-r2-win32-highres-pacer-v1.exe on a virtual clock. */
function createFakePacerTransport({
  clock,
  beforeCur = 156250,
  afterCur = 156250,
  exitCode = 0,
  stderrLine = null,
  hangClose = false,
  exitEarlyOnArm = false,
  pid = 42424,
} = {}) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.emit('close', null, 'SIGTERM');
  };

  let anchorMs = clock.now();
  let fired = 0;
  let cancelled = 0;
  const active = new Map();
  let remainder = '';
  let closed = false;

  const finish = () => {
    if (closed) return;
    closed = true;
    for (const h of active.values()) clock.clearTimer(h);
    const remainingActive = active.size;
    active.clear();
    if (!hangClose) {
      const unchanged = beforeCur === afterCur ? 1 : 0;
      child.stdout.write(`DONE,${beforeCur},${afterCur},${unchanged},${fired},${cancelled},${remainingActive}\n`);
      child.stdout.end();
      queueMicrotask(() => child.emit('close', exitCode, null));
    }
  };

  child.stdin.on('data', (chunk) => {
    remainder += chunk.toString('utf8');
    const lines = remainder.split('\n');
    remainder = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (!line) continue;
      if (line === 'P') {
        anchorMs = clock.now();
        child.stdout.write('P\n');
      } else if (line === 'Q') {
        finish();
        return;
      } else if (line.startsWith('D,')) {
        if (exitEarlyOnArm) {
          closed = true;
          setImmediate(() => child.emit('close', 7, null));
          return;
        }
        const [, idStr, offStr] = line.split(',');
        const id = Number(idStr);
        const offsetMs = Number(offStr);
        const target = anchorMs + offsetMs;
        const delay = Math.max(0, target - clock.now());
        const handle = clock.setTimer(() => {
          if (!active.has(id)) return;
          active.delete(id);
          fired++;
          if (!closed) child.stdout.write(`F,${id}\n`);
        }, delay);
        active.set(id, handle);
      } else if (line.startsWith('C,')) {
        const id = Number(line.slice(2));
        const h = active.get(id);
        if (h !== undefined) {
          clock.clearTimer(h);
          active.delete(id);
          cancelled++;
        }
      }
    }
  });
  child.stdin.on('end', () => finish());

  setImmediate(() => {
    if (stderrLine) child.stderr.write(stderrLine + '\n');
    child.stdout.write(`READY,${beforeCur},156250,5000\n`);
  });
  return child;
}

async function collectSyntheticV3(mode, rps = 40, { pacerOpts = {}, expectedSha = 'c'.repeat(64) } = {}) {
  const clock = createVirtualClock(20000);
  const receipt = { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true };
  const generation = 'resource-synthetic';
  const echoGeneration = 'echo-synthetic';
  let fakeQuery = 0;
  const makeSampler = () => ({
    mode: 'synthetic',
    generation,
    sample: async () => ({
      callStart: clock.now(),
      callEnd: clock.now(),
      memoryCapturedAt: clock.now(),
      queryLaunchRequestedAt: clock.now(),
      brokerResumeAckAt: clock.now(),
      queryCompletedAt: clock.now(),
      cleanupCompletedAt: clock.now(),
      scopeId: 'synthetic-q' + ++fakeQuery,
      pid: 10000 + fakeQuery,
      availableMiB: 4096,
      logicalCpus: 12,
      acPower: true,
      valid: true,
      cleanupComplete: true,
      reasons: [],
    }),
    close: async () => ({ closed: true, cleanupComplete: true, unresolvedScopeIds: [], faults: [], unverifiedQueries: 0 }),
  });

  const pacer = new HighResPipeTimerV3({
    expectedBinarySha256: expectedSha,
    now: clock.now,
    timeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    transportFactory: () => createFakePacerTransport({ clock, ...pacerOpts }),
  });
  await pacer.start({ timeoutMs: 5000 });

  let resource;
  let echo;
  const common = makeSampler();
  resource = new SyntheticWorkerEndpointV3({
    role: 'resource',
    generation,
    now: clock.now,
    parentTimeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    handler: createResourceWorkerHandlerV3({
      generation,
      sampler: common,
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      send: (m) => resource.emit(m),
    }),
  });
  echo = new SyntheticWorkerEndpointV3({
    role: 'echo',
    generation: echoGeneration,
    now: clock.now,
    parentTimeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    handler: createEchoWorkerHandlerV3({
      generation: echoGeneration,
      now: clock.now,
      timeOrigin: ORIGIN,
      send: (m) => echo.emit(m),
    }),
  });
  const plan = makePlansR2().find((x) => x.cell.mode === mode && x.cell.rps === rps);
  const parent = mode === 'baseline' ? null : { ...makeSampler(), generation: 'parent-synthetic' };
  const raw = await collectTimingCellV3(plan, {
    runId: 'timing-r2-m3-v3-synthetic',
    receipt,
    kind: 'synthetic',
    workers: { resource, echo },
    parentSampler: parent,
    now: clock.now,
    parentTimeOrigin: ORIGIN,
    setTimer: pacer.setTimer,
    clearTimer: pacer.clearTimer,
    readProcessRssMiB: () => 100,
    eventLoopUtilization: () => ({ utilization: 0 }),
  });
  raw.highResPacer = await pacer.close({ cleanupDeadlineEpochMs: raw.cleanup.cleanupDeadlineEpochMs });
  return { raw, plan, validation: validateTimingCellV3CleanupV3(plan, raw, { sourceStable: true, expectedPacerBinarySha256: expectedSha }) };
}

test('M3V3-01 C# pacer source passes static safety audit and rejects forbidden APIs', () => {
  const src = fs.readFileSync(path.join(ROOT, PACER_SOURCE_REL), 'utf8');
  assert.equal(auditHighResPacerCSharpSafetyV1(src).safe, true);
  for (const bad of [
    'timeBeginPeriod(1);',
    'timeEndPeriod(1);',
    'NtSetTimerResolution(5000, true, out cur);',
    'Process.Start("powercfg");',
    'SetThreadExecutionState(1);',
    'System.Console.WriteLine("hi");',
    'Console.WriteLine("hi");',
  ]) {
    assert.throws(() => auditHighResPacerCSharpSafetyV1(src + '\n' + bad), /M3_PACER_CS_FORBIDDEN/);
  }
  assert.throws(
    () => auditHighResPacerCSharpSafetyV1(src.replace(/CREATE_WAITABLE_TIMER_HIGH_RESOLUTION/g, 'REMOVED_FLAG')),
    /M3_PACER_CS_MISSING/,
  );
});

test('M3V3-02 PE header checker accepts x64 GUI (/target:winexe) and rejects CUI/x86', () => {
  const good = makeMinimalPeBuffer({ machine: 0x8664, magic: 0x020b, subsystem: 2 });
  assert.deepEqual(verifyPeWinExeHeaderV3(good), { machine: 0x8664, magic: 0x020b, subsystem: 2 });
  assert.throws(() => verifyPeWinExeHeaderV3(makeMinimalPeBuffer({ subsystem: 3 })), /NOT_WINEXE_GUI/);
  assert.throws(() => verifyPeWinExeHeaderV3(makeMinimalPeBuffer({ machine: 0x014c })), /NOT_X64/);
  assert.throws(() => verifyPeWinExeHeaderV3(makeMinimalPeBuffer({ magic: 0x010b })), /NOT_PE32PLUS/);
});

test('M3V3-03 one-build-and-freeze enforces /target:winexe, no /deterministic, no overwrite, and provenance', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-m3v3-build-'));
  try {
    const srcTarget = path.join(tmp, PACER_SOURCE_REL);
    fs.mkdirSync(path.dirname(srcTarget), { recursive: true });
    const srcContent = fs.readFileSync(path.join(ROOT, PACER_SOURCE_REL));
    fs.writeFileSync(srcTarget, srcContent);
    const srcSha = hashR2(srcContent);
    const provPath = path.join(tmp, PACER_PROVENANCE_FILENAME);
    const fakePe = makeMinimalPeBuffer();

    const built = buildHighResPacerBinaryV3({
      root: tmp,
      provenancePath: provPath,
      compilerExecutable: PACER_COMPILER_DEFAULT,
      compilerSha256: PINNED_CSC_SHA256,
      sourceSha256: srcSha,
      runId: 'timing-r2-m3-v3-test',
      packageSha256: 'a'.repeat(64),
      spawnSyncFn: (_exe, args) => {
        const outArg = args.find((a) => a.startsWith('/out:'));
        assert(outArg);
        assert(args.includes('/target:winexe'));
        assert(!args.some((a) => a.toLowerCase().includes('deterministic')));
        fs.writeFileSync(outArg.slice(5), fakePe);
        return { status: 0, stdout: '', stderr: '' };
      },
    });
    assert.equal(built.binarySha256, hashR2(fakePe));
    assert(fs.existsSync(provPath));
    const prov = JSON.parse(fs.readFileSync(provPath, 'utf8'));
    assert.equal(prov.peSubsystem, 2);
    assert.equal(prov.noGlobalTimerMutation, true);

    // Refuses overwrite of existing binary (one-build-and-freeze).
    assert.throws(
      () =>
        buildHighResPacerBinaryV3({
          root: tmp,
          provenancePath: path.join(tmp, 'prov2.json'),
          sourceSha256: srcSha,
          runId: 'timing-r2-m3-v3-test',
          packageSha256: 'a'.repeat(64),
          spawnSyncFn: () => ({ status: 0, stdout: '', stderr: '' }),
        }),
      /M3_PACER_BINARY_ALREADY_EXISTS/,
    );

    // Refuses /deterministic flag.
    assert.throws(
      () =>
        buildHighResPacerBinaryV3({
          root: tmp,
          provenancePath: path.join(tmp, 'prov3.json'),
          flags: [...PACER_BUILD_FLAGS, '/deterministic'],
          sourceSha256: srcSha,
          runId: 'timing-r2-m3-v3-test',
          packageSha256: 'a'.repeat(64),
        }),
      /M3_PACER_BUILD_FLAGS/,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('M3V3-04 HighResPipeTimerV3 arm/fire/cancel/close lifecycle and fail-closed guards', async () => {
  const clock = createVirtualClock(10000);
  const pacer = new HighResPipeTimerV3({
    expectedBinarySha256: 'd'.repeat(64),
    now: clock.now,
    timeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    transportFactory: () => createFakePacerTransport({ clock }),
  });
  await pacer.start({ timeoutMs: 5000 });
  const fired = [];
  const h1 = pacer.setTimer(() => fired.push('t1'), 5);
  const h2 = pacer.setTimer(() => fired.push('t2'), 10);
  pacer.clearTimer(h2);
  await new Promise((r) => setImmediate(r));
  clock.advance(15);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fired, ['t1']);
  assert.ok(h1.__highResTimerId > 0);
  const proof = await pacer.close({ cleanupDeadlineEpochMs: ORIGIN + clock.now() + 5000 });
  assert.equal(proof.cleanupComplete, true);
  assert.equal(proof.exitCode, 0);
  assert.equal(proof.globalTimerResUnchanged, true);
  assert.equal(proof.pendingCount, 0);
  assert.equal(proof.helperActiveRemaining, 0);
  // Fail-closed after close: never silently falls back to setTimeout.
  assert.throws(() => pacer.setTimer(() => {}, 5), /M3_PACER_UNAVAILABLE/);
});

test('M3V3-05 HighResPipeTimerV3 detects global timer resolution drift, stderr, unexpected exit, and close timeout', async () => {
  // 1) Global timer resolution changed
  {
    const clock = createVirtualClock(10000);
    const p = new HighResPipeTimerV3({
      expectedBinarySha256: 'd'.repeat(64),
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      transportFactory: () => createFakePacerTransport({ clock, beforeCur: 156250, afterCur: 5000 }),
    });
    await p.start();
    const proof = await p.close({ cleanupDeadlineEpochMs: ORIGIN + clock.now() + 5000 });
    assert.equal(proof.globalTimerResUnchanged, false);
    assert.equal(proof.cleanupComplete, false);
    assert(proof.faults.includes('PACER_GLOBAL_TIMER_RES_CHANGED'));
  }
  // 2) Stderr fault
  {
    const clock = createVirtualClock(10000);
    const p = new HighResPipeTimerV3({
      expectedBinarySha256: 'd'.repeat(64),
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      transportFactory: () => createFakePacerTransport({ clock, stderrLine: 'ERR,TEST_FAULT' }),
    });
    await p.start();
    const proof = await p.close({ cleanupDeadlineEpochMs: ORIGIN + clock.now() + 5000 });
    assert.equal(proof.cleanupComplete, false);
    assert(proof.faults.some((f) => f.startsWith('PACER_STDERR:')));
  }
  // 3) Close timeout triggers kill() and fails cleanup
  {
    const clock = createVirtualClock(10000);
    let childRef;
    const p = new HighResPipeTimerV3({
      expectedBinarySha256: 'd'.repeat(64),
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      transportFactory: () => {
        childRef = createFakePacerTransport({ clock, hangClose: true });
        return childRef;
      },
    });
    await p.start();
    const closeP = p.close({ cleanupDeadlineEpochMs: ORIGIN + clock.now() + 50 });
    clock.advance(60);
    const proof = await closeP;
    assert.equal(childRef.killed, true);
    assert.equal(proof.timedOut, true);
    assert.equal(proof.cleanupComplete, false);
  }
});

test('M3V3-06 all three modes collect cleanly via HighResPipeTimerV3 and pass validateTimingCellV3CleanupV3', async () => {
  for (const mode of ['baseline', 'monitoring', 'messaging']) {
    const r = await collectSyntheticV3(mode, 40);
    assert.equal(r.validation.operationalValid, true, mode + ':' + JSON.stringify(r.validation.reasons));
    assert.equal(r.validation.cleanupProofV3.valid, true);
    assert.equal(r.raw.highResPacer.globalTimerResUnchanged, true);
    assert.equal(r.raw.highResPacer.exitCode, 0);
    assert.equal(r.raw.highResPacer.pendingCount, 0);
  }
});

test('M3V3-07 validateTimingCellV3CleanupV3 rejects pacer proof contradictions and preserves V2 rejections', async () => {
  const { raw, plan } = await collectSyntheticV3('baseline', 40, { expectedSha: 'e'.repeat(64) });
  const mutations = [
    ['missing pacer', (x) => delete x.highResPacer],
    ['bad mode', (x) => (x.highResPacer.mode = 'setTimeout')],
    ['non-zero exit', (x) => (x.highResPacer.exitCode = 6)],
    ['global res changed', (x) => (x.highResPacer.globalTimerResUnchanged = false)],
    ['afterCur mismatch', (x) => (x.highResPacer.afterCurRes100ns = 5000)],
    ['pending timers', (x) => (x.highResPacer.pendingCount = 1)],
    ['helper active remain', (x) => (x.highResPacer.helperActiveRemaining = 2)],
    ['cutoff mismatch', (x) => (x.highResPacer.cutoffEpoch += 10)],
    ['faults non-empty', (x) => (x.highResPacer.faults = ['PACER_STDERR:X'])],
    ['sha mismatch', (x) => (x.highResPacer.binarySha256 = 'f'.repeat(64))],
    ['V2 echo not exited', (x) => (x.cleanup.echo.exited = false)],
  ];
  for (const [label, fn] of mutations) {
    const copy = structuredClone(raw);
    fn(copy);
    const v = validateTimingCellV3CleanupV3(plan, copy, { sourceStable: true, expectedPacerBinarySha256: 'e'.repeat(64) });
    assert.equal(v.operationalValid, false, 'should reject: ' + label);
    assert.equal(v.timingPass, false, 'timingPass must be false: ' + label);
  }
  // Physical raw missing pid must fail.
  const physMissingPid = structuredClone(raw);
  physMissingPid.kind = 'physical-timing-feasibility-r2';
  physMissingPid.highResPacer.pid = null;
  assert(pacerProofReasonsV3(plan, physMissingPid).includes('pacer pid missing'));
});

test('M3V3-08 full synthetic 9-cell V3 campaign + verifyM3SavedRunV3 pass and catch tampering', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-m3v3-camp-'));
  try {
    const fakeBinSha = 'b'.repeat(64);
    const binding = createM3TestBindingV3({
      createBroker: () => {
        throw new Error('NO_REAL_BROKER');
      },
      createPacer: () => {
        throw new Error('NO_REAL_PACER');
      },
    });
    const report = await runM3CampaignV3(binding, {
      dependencies: {
        output: dir,
        root: dir,
        runId: 'timing-r2-m3-v3-synth-9cell',
        packageSha: 'a'.repeat(64),
        inventory: 'c'.repeat(64),
        readHost: memory,
        now: () => 0,
        sourceStable: () => true,
        pause: async () => {},
        abortCleanup: async () => ({ cleanupComplete: true, noOwnedResources: true }),
        buildPacer: async (provPath) => {
          const prov = {
            format: 'stressforge-m3-highres-pacer-build-provenance-v1',
            builtAtUtc: new Date().toISOString(),
            runId: 'timing-r2-m3-v3-synth-9cell',
            packageSha256: 'a'.repeat(64),
            compilerSha256: PINNED_CSC_SHA256,
            sourceFile: PACER_SOURCE_REL,
            sourceSha256: 'd'.repeat(64),
            binaryFile: PACER_BINARY_REL,
            binarySha256: fakeBinSha,
            peMachine: 0x8664,
            peSubsystem: 2,
            exitCode: 0,
            noGlobalTimerMutation: true,
          };
          fs.writeFileSync(provPath, JSON.stringify(prov, null, 2) + '\n', { flag: 'wx' });
          return {
            binaryRel: PACER_BINARY_REL,
            binarySha256: fakeBinSha,
            provenanceSha256: hashR2(fs.readFileSync(provPath)),
          };
        },
        preflight: async () => ({ valid: true, acPower: true, cleanupComplete: true }),
        collect: async (p, { runId }) => {
          const r = await collectSyntheticV3(p.cell.mode, p.cell.rps, { expectedSha: fakeBinSha });
          r.raw.runId = runId;
          return r.raw;
        },
      },
    });
    assert.equal(report.classification, 'synthetic_timing_screen_passed', JSON.stringify(report.reason));
    assert.equal(report.stage8Complete, false);
    assert(fs.existsSync(path.join(dir, M3_V3_NAMESPACE.ledger)));
    const verified = verifyM3SavedRunV3(report.runDirectory);
    assert.equal(verified.verified, true);
    assert.equal(verified.files, 23); // reg + report + summaries + preflight + pacer provenance + 9 plans + 9 raw
    assert.equal(verified.pacerBinarySha256, fakeBinSha);

    // Tampering with pacer provenance fails offline verification.
    const provFile = path.join(report.runDirectory, PACER_PROVENANCE_FILENAME);
    const orig = fs.readFileSync(provFile);
    fs.writeFileSync(provFile, orig.toString('utf8').replace('"exitCode": 0', '"exitCode": 1'));
    assert.throws(() => verifyM3SavedRunV3(report.runDirectory), /M3_V3_ARTIFACT_HASH/);
    fs.writeFileSync(provFile, orig);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('M3V3-09 live V3 proposal closure, engineering manifest, pending registration fail-closed, and preserved V2 ledger', async () => {
  const pins = m3V3ExpectedInventory(ROOT);
  const pkg = {
    format: 'stressforge-timing-r2-m3-measurement-v3',
    executable: false,
    nativeExecutionAuthorized: false,
    attemptsAuthorized: 0,
    noGlobalTimerMutation: true,
    proposalSha256: TIMING_R2_SHA,
    limits: packetR2().limits,
    plans: makePlansR2(),
    namespace: M3_V3_NAMESPACE,
    frozenBinaries: FROZEN_M3_BINARIES,
    frozenProvenance: M3_PROVENANCE,
    preservedV2Artifacts: PRESERVED_V2_ARTIFACTS,
    pacerBuildSpec: {
      compilerExecutable: PACER_COMPILER_DEFAULT,
      compilerSha256: PINNED_CSC_SHA256,
      sourceFile: PACER_SOURCE_REL,
      sourceSha256: pins[PACER_SOURCE_REL],
      outputBinary: PACER_BINARY_REL,
      flags: [...PACER_BUILD_FLAGS],
      oneBuildAndFreeze: true,
      noGlobalTimerMutation: true,
    },
    sourcePins: pins,
    inventorySha256: hashR2(pins),
    runId: 'timing-r2-m3-v3-pacer-screen1',
  };
  assert.equal(validateM3ProposalV3(pkg).verified, true);
  assert.equal(
    verifyM3EngineeringV3({
      format: 'stressforge-r2-m3-engineering-v3',
      nativeExecutionAuthorized: false,
      attemptsAuthorized: 0,
      noGlobalTimerMutation: true,
      sourcePins: pins,
      sourceInventorySha256: hashR2(pins),
    }).verified,
    true,
  );

  // Live registration is pending -> prepareM3PhysicalBindingV3 and CLI --build-and-measure fail closed.
  assert.throws(() => prepareM3PhysicalBindingV3(), /M3_V3_PHYSICAL_REGISTRATION_PENDING/);
  const r = await executeM3CliV3(['--build-and-measure']);
  assert.equal(r.exitCode, 2);
  assert.equal(r.v3AttemptConsumed, false);
  assert(!fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.output, M3_V3_NAMESPACE.ledger)));
  assert(!fs.existsSync(path.join(ROOT, PACER_BINARY_REL)));
});

test('M3V3-10 stdin EPIPE error is caught without crashing and mid-start handshake failure kills child', async () => {
  // 1) Async stdin EPIPE error event does not throw uncaughtException and records fault.
  {
    const clock = createVirtualClock(10000);
    let childRef;
    const faults = [];
    const p = new HighResPipeTimerV3({
      expectedBinarySha256: 'd'.repeat(64),
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      onFault: (r) => faults.push(r),
      transportFactory: () => {
        childRef = createFakePacerTransport({ clock });
        return childRef;
      },
    });
    await p.start();
    const err = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    childRef.stdin.emit('error', err);
    assert(faults.some((f) => f.includes('PACER_STDIN_ERROR:EPIPE')));
    const proof = await p.close({ cleanupDeadlineEpochMs: ORIGIN + clock.now() + 5000 });
    assert.equal(proof.cleanupComplete, false);
  }
  // 2) Post-spawn handshake timeout kills child inside start() before rethrowing.
  {
    const clock = createVirtualClock(10000);
    let childRef;
    const p = new HighResPipeTimerV3({
      expectedBinarySha256: 'd'.repeat(64),
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      transportFactory: () => {
        childRef = new EventEmitter();
        childRef.pid = 7777;
        childRef.stdin = new PassThrough();
        childRef.stdout = new PassThrough();
        childRef.stderr = new PassThrough();
        childRef.killed = false;
        childRef.kill = () => {
          childRef.killed = true;
          childRef.emit('close', null, 'SIGTERM');
        };
        // Emit READY but never reply to P (PING), forcing PONG timeout.
        setImmediate(() => childRef.stdout.write('READY,156250,156250,5000\n'));
        return childRef;
      },
    });
    await assert.rejects(() => p.start({ timeoutMs: 25 }), /M3_PACER_PONG_TIMEOUT/);
    assert.equal(childRef.killed, true);
  }
});

test('M3V3-11 mid-cell pacer death aborts collectTimingCellV3 promptly instead of hanging until campaign watchdog', async () => {
  const clock = createVirtualClock(20000);
  const receipt = { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true };
  const generation = 'resource-mid-death';
  const echoGeneration = 'echo-mid-death';
  const cellAbort = new AbortController();
  let childRef;
  const pacer = new HighResPipeTimerV3({
    expectedBinarySha256: 'c'.repeat(64),
    now: clock.now,
    timeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onFault: (reason) => {
      if (!cellAbort.signal.aborted) cellAbort.abort(new Error('M3_PACER_MID_CELL_FAULT:' + reason));
    },
    transportFactory: () => {
      childRef = createFakePacerTransport({ clock, exitEarlyOnArm: true });
      return childRef;
    },
  });
  await pacer.start({ timeoutMs: 5000 });
  const makeSampler = () => ({
    mode: 'synthetic',
    generation,
    sample: async () => ({
      callStart: clock.now(),
      callEnd: clock.now(),
      memoryCapturedAt: clock.now(),
      queryLaunchRequestedAt: clock.now(),
      brokerResumeAckAt: clock.now(),
      queryCompletedAt: clock.now(),
      cleanupCompletedAt: clock.now(),
      scopeId: 'q1',
      pid: 10001,
      availableMiB: 4096,
      logicalCpus: 12,
      acPower: true,
      valid: true,
      cleanupComplete: true,
      reasons: [],
    }),
    close: async () => ({ closed: true, cleanupComplete: true, unresolvedScopeIds: [], faults: [], unverifiedQueries: 0 }),
  });
  let resource;
  let echo;
  resource = new SyntheticWorkerEndpointV3({
    role: 'resource',
    generation,
    now: clock.now,
    parentTimeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    handler: createResourceWorkerHandlerV3({
      generation,
      sampler: makeSampler(),
      now: clock.now,
      timeOrigin: ORIGIN,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      send: (m) => resource.emit(m),
    }),
  });
  echo = new SyntheticWorkerEndpointV3({
    role: 'echo',
    generation: echoGeneration,
    now: clock.now,
    parentTimeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    handler: createEchoWorkerHandlerV3({
      generation: echoGeneration,
      now: clock.now,
      timeOrigin: ORIGIN,
      send: (m) => echo.emit(m),
    }),
  });
  const plan = makePlansR2().find((x) => x.cell.mode === 'baseline' && x.cell.rps === 40);
  const raw = await collectTimingCellV3(plan, {
    runId: 'timing-r2-m3-v3-mid-death',
    receipt,
    kind: 'synthetic',
    workers: { resource, echo },
    parentSampler: null,
    signal: cellAbort.signal,
    now: clock.now,
    parentTimeOrigin: ORIGIN,
    setTimer: pacer.setTimer,
    clearTimer: pacer.clearTimer,
    readProcessRssMiB: () => 100,
    eventLoopUtilization: () => ({ utilization: 0 }),
  });
  raw.highResPacer = await pacer.close({ cleanupDeadlineEpochMs: raw.cleanup.cleanupDeadlineEpochMs });
  assert.equal(cellAbort.signal.aborted, true);
  assert.equal(raw.highResPacer.cleanupComplete, false);
  const v = validateTimingCellV3CleanupV3(plan, raw, { sourceStable: true });
  assert.equal(v.operationalValid, false);
});

test('M3V3-12 Stage C prospective receipt contract passes authorizationR2', () => {
  const prospectiveReceipt = {
    format: 'stressforge-timing-feasibility-r2-approval-v1',
    proposalSha256: TIMING_R2_SHA,
    measurementExecution: 'explicitly_authorized',
    attemptConsumed: false,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    m3Integration: true,
    m3HighResPacerV3: true,
    pacerBuildAuthorized: true,
    noGlobalTimerMutation: true,
  };
  assert.doesNotThrow(() => authorizationR2(prospectiveReceipt, { stage: 'stageC' }));
  assert.throws(
    () => authorizationR2({ ...prospectiveReceipt, measurementExecution: 'prohibited' }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
  assert.throws(
    () => authorizationR2({ ...prospectiveReceipt, attemptConsumed: true }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
});
