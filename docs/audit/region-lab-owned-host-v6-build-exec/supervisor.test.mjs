import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import {
  EXPECTED_LIMITS,
  EXPECTED_PACKET_SHA256,
  ORIGINAL_PLAN_SHA256,
  inspectPeMetadata,
  runAuthorizedV6Build,
  validateApproval,
  validateInvocationArguments,
} from './supervisor.mjs';

function makeMinimalPe32PlusDll({ machine = 0x8664, characteristics = 0x2022, clrRva = 0x2008, clrSize = 0x48 } = {}) {
  const buf = Buffer.alloc(512, 0);
  buf.writeUInt16LE(0x5a4d, 0); // MZ
  const peOffset = 0x80;
  buf.writeUInt32LE(peOffset, 0x3c);
  buf.writeUInt32LE(0x00004550, peOffset); // PE\0\0
  buf.writeUInt16LE(machine, peOffset + 4);
  buf.writeUInt16LE(3, peOffset + 6); // NumberOfSections
  buf.writeUInt32LE(0x67000000, peOffset + 8); // TimeDateStamp
  buf.writeUInt16LE(240, peOffset + 20); // SizeOfOptionalHeader (PE32+ = 112 + 16*8)
  buf.writeUInt16LE(characteristics, peOffset + 22);
  const opt = peOffset + 24;
  buf.writeUInt16LE(0x020b, opt); // PE32+
  buf.writeUInt32LE(16, opt + 108); // NumberOfRvaAndSizes
  const clrDir = opt + 112 + 14 * 8;
  buf.writeUInt32LE(clrRva, clrDir);
  buf.writeUInt32LE(clrSize, clrDir + 4);
  return buf;
}

function sha256File(p) {
  return createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function makeFakeClock() {
  let now = 1000;
  let nextId = 1;
  const intervals = new Map();
  const timeouts = new Map();
  return {
    nowMs: () => now,
    advance(ms) { now += ms; },
    isoNow: () => new Date(1766620800000 + Math.floor(now)).toISOString(),
    setIntervalImpl(fn, ms) {
      const id = nextId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearIntervalImpl(id) { intervals.delete(id); },
    setTimeoutImpl(fn, ms) {
      const id = nextId++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeoutImpl(id) { timeouts.delete(id); },
    tickInterval() {
      for (const item of [...intervals.values()]) item.fn();
    },
    fireTimeoutsMatching(pred) {
      for (const [id, item] of [...timeouts.entries()]) {
        if (pred(item.ms)) {
          timeouts.delete(id);
          item.fn();
        }
      }
    },
    intervals,
    timeouts,
  };
}

function makeFixtureEnv(t, {
  freeMiB = 3072,
  cpus = 8,
  acStatus = 'Online',
  approvalOverride = null,
  precreateOutputDir = false,
  precreateAttempt = false,
  spawnBehavior = 'success',
} = {}) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v6-sup-test-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const execDir = path.join(tmpRoot, 'exec');
  const outParent = path.join(tmpRoot, 'out-parent');
  const outDir = path.join(outParent, 'v6-out');
  const outFile = path.join(outDir, 'stressforge-owned-host-v6.dll');
  const toolchainDir = path.join(tmpRoot, 'toolchain');
  fs.mkdirSync(execDir, { recursive: true });
  fs.mkdirSync(outParent, { recursive: true });
  fs.mkdirSync(toolchainDir, { recursive: true });

  const csc = path.join(toolchainDir, 'csc.exe');
  const mscorlib = path.join(toolchainDir, 'mscorlib.dll');
  const systemDll = path.join(toolchainDir, 'System.dll');
  const srcFile = path.join(tmpRoot, 'OwnedHostTreeV6.cs');
  fs.writeFileSync(csc, 'FAKE_CSC');
  fs.writeFileSync(mscorlib, 'FAKE_MSCORLIB');
  fs.writeFileSync(systemDll, 'FAKE_SYSTEM');
  fs.writeFileSync(srcFile, 'namespace Test {}');

  const origArgs = [
    '/nologo', '/noconfig', '/nostdlib+', '/target:library', '/platform:x64',
    '/optimize+', '/checked+', '/warn:4', '/warnaserror+',
    '/reference:' + mscorlib,
    '/reference:' + systemDll,
    '/out:PLACEHOLDER',
    srcFile,
  ];
  const boundArgs = origArgs.map((a) => (a.startsWith('/out:') ? '/out:' + outFile : a));

  const originalPlan = {
    sourcePath: srcFile,
    sourceSha256: sha256File(srcFile),
    compiler: { path: csc, sha256: sha256File(csc) },
    references: [
      { path: mscorlib, sha256: sha256File(mscorlib) },
      { path: systemDll, sha256: sha256File(systemDll) },
    ],
    arguments: origArgs,
  };
  const boundPlan = {
    format: 'RL_SV_V6_BOUND_BUILD_ONLY_1',
    id: 'rl-sv-owned-host-v6-build-only-1',
    source: { path: srcFile, sha256: sha256File(srcFile) },
    compiler: originalPlan.compiler,
    references: originalPlan.references,
    invocation: {
      executable: csc,
      arguments: boundArgs,
      workingDirectory: outDir,
      useShellExecute: false,
      loadCandidateAfterBuild: false,
    },
    output: {
      parent: outParent,
      directory: outDir,
      file: outFile,
      directoryExistsAtReview: false,
      overwriteExisting: false,
      createOnlyAfterSeparateAuthorization: true,
    },
    limits: { ...EXPECTED_LIMITS },
    protectedFiles: [],
  };

  const boundPlanPath = path.join(tmpRoot, 'bound-plan.json');
  const originalPlanPath = path.join(tmpRoot, 'orig-plan.json');
  fs.writeFileSync(boundPlanPath, JSON.stringify(boundPlan));
  fs.writeFileSync(originalPlanPath, JSON.stringify(originalPlan));

  const approvalPath = path.join(execDir, 'approval.v6-build.json');
  const attemptPath = path.join(execDir, 'attempt.v6-build.json');
  const approval = approvalOverride ?? {
    authorized: true,
    packetSha256: EXPECTED_PACKET_SHA256,
    scope: { buildOnly: true, nativeLoading: false, physicalExecution: false },
    attemptsAuthorized: 1,
    automaticRetry: false,
  };
  if (approval !== 'OMIT') {
    fs.writeFileSync(approvalPath, JSON.stringify(approval));
  }
  if (precreateOutputDir) fs.mkdirSync(outDir, { recursive: true });
  if (precreateAttempt) fs.writeFileSync(attemptPath, JSON.stringify({ attemptConsumed: true }));

  const clock = makeFakeClock();
  let spawnCount = 0;
  let lastSpawnOpts = null;
  let killCount = 0;
  let currentFreeMiB = freeMiB;

  const spawnImpl = (cmd, args, opts) => {
    spawnCount++;
    lastSpawnOpts = { cmd, args, opts };
    if (spawnBehavior === 'throw') {
      throw new Error('EACCES_FAKE_SPAWN');
    }
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {
      killCount++;
      queueMicrotask(() => child.emit('close', null, 'SIGTERM'));
      return true;
    };

    queueMicrotask(() => {
      if (spawnBehavior === 'success') {
        fs.writeFileSync(outFile, makeMinimalPe32PlusDll());
        clock.advance(250);
        child.stdout.emit('data', Buffer.from(''));
        child.emit('close', 0, null);
      } else if (spawnBehavior === 'nonzero') {
        child.stderr.emit('data', Buffer.from('error CS0246: missing type\n'));
        clock.advance(200);
        child.emit('close', 1, null);
      } else if (spawnBehavior === 'timeout') {
        clock.fireTimeoutsMatching((ms) => ms === 60000);
      } else if (spawnBehavior === 'ram_drop') {
        currentFreeMiB = 1024;
        clock.advance(500);
        clock.tickInterval();
      } else if (spawnBehavior === 'monitor_gap') {
        clock.advance(1500);
        clock.tickInterval();
      } else if (spawnBehavior === 'artifact_cap') {
        child.stdout.emit('data', Buffer.alloc(67108864 + 10));
      } else if (spawnBehavior === 'invalid_pe') {
        fs.writeFileSync(outFile, Buffer.from('NOT_A_PE_FILE'));
        clock.advance(100);
        child.emit('close', 0, null);
      }
    });
    return child;
  };

  const digestImpl = async (p) => {
    if (p === boundPlanPath) return EXPECTED_PACKET_SHA256;
    if (p === originalPlanPath) return ORIGINAL_PLAN_SHA256;
    return sha256File(p);
  };

  const options = {
    execDir,
    boundPlanPath,
    originalPlanPath,
    approvalPath,
    attemptPath,
    expectedPacketSha256: EXPECTED_PACKET_SHA256,
    verifyPowerHelperHash: false,
    rootDir: tmpRoot,
  };
  const deps = {
    fsImpl: fs,
    osImpl: {
      freemem: () => currentFreeMiB * 1024 * 1024,
      cpus: () => Array.from({ length: cpus }, () => ({})),
    },
    nowMs: clock.nowMs,
    isoNow: clock.isoNow,
    setIntervalImpl: clock.setIntervalImpl,
    clearIntervalImpl: clock.clearIntervalImpl,
    setTimeoutImpl: clock.setTimeoutImpl,
    clearTimeoutImpl: clock.clearTimeoutImpl,
    spawnImpl,
    killTreeImpl: () => { killCount++; return true; },
    powerProbe: () => acStatus,
    digestImpl,
    validatePlanImpl: () => true,
  };

  return {
    options, deps, execDir, outDir, outFile, attemptPath, boundPlan, originalPlan,
    getSpawnCount: () => spawnCount,
    getLastSpawnOpts: () => lastSpawnOpts,
    getKillCount: () => killCount,
  };
}

test('valid synthetic build passes with raw-byte PE metadata and zero shell', async (t) => {
  const env = makeFixtureEnv(t, { spawnBehavior: 'success' });
  const res = await runAuthorizedV6Build(env.options, env.deps);
  assert.equal(res.status, 'PASS');
  assert.equal(res.attemptConsumed, true);
  assert.equal(res.nativeLoaded, false);
  assert.equal(res.cleanup.cleanupPassed, true);
  assert.equal(res.outputDll.isValidPe, true);
  assert.equal(res.outputDll.isAmd64, true);
  assert.equal(res.outputDll.isDll, true);
  assert.equal(res.outputDll.hasClrHeader, true);
  assert.equal(res.outputDll.loadedIntoRuntime, false);
  assert.equal(env.getSpawnCount(), 1);
  assert.equal(env.getLastSpawnOpts().opts.shell, false);
  assert.ok(fs.existsSync(env.attemptPath));
  assert.ok(fs.existsSync(path.join(env.execDir, 'build-result.json')));
  assert.ok(fs.existsSync(path.join(env.execDir, 'monitor.ndjson')));
});

test('missing/inactive/mismatched approval fails closed with attempt unused', async (t) => {
  for (const [label, override, expectedCode] of [
    ['missing', 'OMIT', 'APPROVAL_MISSING'],
    ['inactive', { authorized: false, packetSha256: EXPECTED_PACKET_SHA256, scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 1, automaticRetry: false }, 'APPROVAL_NOT_AUTHORIZED'],
    ['mismatch', { authorized: true, packetSha256: 'deadbeef', scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 1, automaticRetry: false }, 'APPROVAL_PACKET_MISMATCH'],
    ['two attempts', { authorized: true, packetSha256: EXPECTED_PACKET_SHA256, scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 2, automaticRetry: false }, 'APPROVAL_ATTEMPTS_MUST_BE_ONE'],
    ['auto retry', { authorized: true, packetSha256: EXPECTED_PACKET_SHA256, scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 1, automaticRetry: true }, 'APPROVAL_AUTO_RETRY_FORBIDDEN'],
  ]) {
    const env = makeFixtureEnv(t, { approvalOverride: override });
    await assert.rejects(() => runAuthorizedV6Build(env.options, env.deps), new RegExp(expectedCode), label);
    assert.equal(fs.existsSync(env.attemptPath), false, label + ' must not consume attempt');
    assert.equal(env.getSpawnCount(), 0, label + ' must not spawn compiler');
  }
});

test('already consumed attempt fails closed with zero spawns', async (t) => {
  const env = makeFixtureEnv(t, { precreateAttempt: true });
  await assert.rejects(() => runAuthorizedV6Build(env.options, env.deps), /ATTEMPT_ALREADY_CONSUMED/);
  assert.equal(env.getSpawnCount(), 0);
});

test('prelaunch RAM < 2048, CPUs < 4, AC offline, and existing output leave attempt unused', async (t) => {
  const lowRam = makeFixtureEnv(t, { freeMiB: 2047 });
  await assert.rejects(() => runAuthorizedV6Build(lowRam.options, lowRam.deps), /PRELAUNCH_RAM_BELOW_2048/);
  assert.equal(fs.existsSync(lowRam.attemptPath), false);

  const lowCpu = makeFixtureEnv(t, { cpus: 3 });
  await assert.rejects(() => runAuthorizedV6Build(lowCpu.options, lowCpu.deps), /PRELAUNCH_CPU_BELOW_4/);
  assert.equal(fs.existsSync(lowCpu.attemptPath), false);

  const offAc = makeFixtureEnv(t, { acStatus: 'Offline' });
  await assert.rejects(() => runAuthorizedV6Build(offAc.options, offAc.deps), /AC_POWER_NOT_ONLINE/);
  assert.equal(fs.existsSync(offAc.attemptPath), false);

  const existsOut = makeFixtureEnv(t, { precreateOutputDir: true });
  await assert.rejects(() => runAuthorizedV6Build(existsOut.options, existsOut.deps), /OUTPUT_ALREADY_EXISTS/);
  assert.equal(fs.existsSync(existsOut.attemptPath), false);
});

test('post-ledger spawn throw, nonzero exit, invalid PE, timeout, RAM drop, monitor gap, artifact cap all consume attempt without retry', async (t) => {
  for (const [behavior, expectedMatch] of [
    ['throw', /SPAWN_FAILED/],
    ['nonzero', /COMPILER_EXIT_NONZERO:1/],
    ['invalid_pe', /OUTPUT_INVALID_PE/],
    ['timeout', /COMPILER_WALL_TIMEOUT:60000/],
    ['ram_drop', /DURING_RUN_RAM_BELOW_1536/],
    ['monitor_gap', /MONITOR_GAP_EXCEEDED/],
    ['artifact_cap', /ARTIFACT_CAP_EXCEEDED/],
  ]) {
    const env = makeFixtureEnv(t, { spawnBehavior: behavior });
    const res = await runAuthorizedV6Build(env.options, env.deps);
    assert.equal(res.status, 'FAIL', behavior);
    assert.equal(res.attemptConsumed, true, behavior);
    assert.equal(res.automaticRetry, false, behavior);
    assert.match(res.failureReason ?? '', expectedMatch, behavior);
    assert.equal(env.getSpawnCount(), 1, behavior + ' must never retry');
    assert.ok(fs.existsSync(env.attemptPath), behavior);
    assert.ok(fs.existsSync(path.join(env.execDir, 'build-result.json')), behavior);
  }
});

test('pure-byte PE metadata rejects non-PE and detects x64 DLL + CLR header', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v6-pe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const good = path.join(dir, 'good.dll');
  const bad = path.join(dir, 'bad.dll');
  fs.writeFileSync(good, makeMinimalPe32PlusDll());
  fs.writeFileSync(bad, 'HELLO');
  const g = inspectPeMetadata(good);
  assert.equal(g.isValidPe, true);
  assert.equal(g.machine, '0x8664');
  assert.equal(g.peFormat, 'PE32+');
  assert.equal(g.isDll, true);
  assert.equal(g.hasClrHeader, true);
  assert.equal(g.loadedIntoRuntime, false);
  const b = inspectPeMetadata(bad);
  assert.equal(b.isValidPe, false);
});

test('6 baseline-gated deliberate faults on supervisor source guards are all caught behaviorally', async (t) => {
  const srcUrl = new URL('./supervisor.mjs', import.meta.url);
  const src = fs.readFileSync(srcUrl, 'utf8');
  const verifyUrl = new URL('../region-lab-owned-host-v6-build-binding/verify.mjs', import.meta.url).href;
  const loadMutated = async (mutatedSrc, tag) => {
    const rewritten = mutatedSrc.replace(
      "'../region-lab-owned-host-v6-build-binding/verify.mjs'",
      JSON.stringify(verifyUrl)
    );
    const dataUrl = 'data:text/javascript;base64,' + Buffer.from(rewritten, 'utf8').toString('base64') + '#' + tag;
    return import(dataUrl);
  };

  const mutations = [
    {
      name: 'M1_weak_prelaunch_ram',
      target: 'minAvailableBeforeMiB: 2048,',
      replacement: 'minAvailableBeforeMiB: 1024,',
      check: (mod) => assert.equal(mod.EXPECTED_LIMITS.minAvailableBeforeMiB, 2048),
    },
    {
      name: 'M2_weak_during_ram',
      target: 'minAvailableDuringMiB: 1536,',
      replacement: 'minAvailableDuringMiB: 512,',
      check: (mod) => assert.equal(mod.EXPECTED_LIMITS.minAvailableDuringMiB, 1536),
    },
    {
      name: 'M3_skip_approval',
      target: 'check(approval.authorized === true,',
      replacement: 'check(true,',
      check: (mod) => assert.throws(
        () => mod.validateApproval({ authorized: false, packetSha256: EXPECTED_PACKET_SHA256, scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 1, automaticRetry: false }),
        /APPROVAL_NOT_AUTHORIZED/
      ),
    },
    {
      name: 'M4_allow_response_file',
      target: "check(!actual.startsWith('@'), 'RESPONSE_FILE_FORBIDDEN:' + i);",
      replacement: '',
      check: (mod) => assert.throws(
        () => mod.validateInvocationArguments(
          { invocation: { executable: 'csc.exe', useShellExecute: false, loadCandidateAfterBuild: false, arguments: ['@rsp'] }, output: { file: 'out.dll' } },
          { compiler: { path: 'csc.exe' }, arguments: ['/out:PLACEHOLDER'] }
        ),
        /RESPONSE_FILE_FORBIDDEN/
      ),
    },
    {
      name: 'M5_allow_shell_exec',
      target: "check(plan.invocation.useShellExecute === false, 'SHELL_EXECUTE_FORBIDDEN');",
      replacement: '',
      check: (mod) => assert.throws(
        () => mod.validateInvocationArguments(
          { invocation: { executable: 'csc.exe', useShellExecute: true, loadCandidateAfterBuild: false, arguments: ['/out:out.dll'] }, output: { file: 'out.dll' } },
          { compiler: { path: 'csc.exe' }, arguments: ['/out:PLACEHOLDER'] }
        ),
        /SHELL_EXECUTE_FORBIDDEN/
      ),
    },
    {
      name: 'M6_skip_attempt_guard',
      target: "check(!fsImpl.existsSync(attemptPath), 'ATTEMPT_ALREADY_CONSUMED');",
      replacement: '',
      check: async (mod) => {
        const env = makeFixtureEnv(t, { precreateAttempt: true });
        await assert.rejects(() => mod.runAuthorizedV6Build(env.options, env.deps), /ATTEMPT_ALREADY_CONSUMED/);
      },
    },
  ];

  // Baseline passes all 6 checks
  const baseMod = await loadMutated(src, 'base');
  for (const m of mutations) {
    await m.check(baseMod);
  }

  // Every mutation breaks its corresponding check
  for (const m of mutations) {
    assert.ok(src.includes(m.target), `${m.name} target must exist verbatim`);
    const mutatedMod = await loadMutated(src.replace(m.target, m.replacement), m.name);
    let caught = false;
    try {
      await m.check(mutatedMod);
    } catch {
      caught = true;
    }
    assert.equal(caught, true, `${m.name} mutation must be caught by its behavioral check`);
  }
});
