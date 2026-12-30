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
  EXPECTED_SUPERSEDES,
  ORIGINAL_SHA256,
  assertWinBackslashPath,
  toWinPath,
  validatePlanV2,
  verifyReadOnly,
} from './verify.mjs';
import {
  inspectPeMetadata,
  runAuthorizedV6BuildV2,
  validateApprovalV2,
  validateInvocationArgumentsV2,
} from './supervisor.mjs';

function makeMinimalPe32PlusDll({ machine = 0x8664, characteristics = 0x2022, clrRva = 0x2008, clrSize = 0x48 } = {}) {
  const buf = Buffer.alloc(512, 0);
  buf.writeUInt16LE(0x5a4d, 0);
  const peOffset = 0x80;
  buf.writeUInt32LE(peOffset, 0x3c);
  buf.writeUInt32LE(0x00004550, peOffset);
  buf.writeUInt16LE(machine, peOffset + 4);
  buf.writeUInt16LE(3, peOffset + 6);
  buf.writeUInt32LE(0x67000000, peOffset + 8);
  buf.writeUInt16LE(240, peOffset + 20);
  buf.writeUInt16LE(characteristics, peOffset + 22);
  const opt = peOffset + 24;
  buf.writeUInt16LE(0x020b, opt);
  buf.writeUInt32LE(16, opt + 108);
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
    setIntervalImpl(fn, ms) { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
    clearIntervalImpl(id) { intervals.delete(id); },
    setTimeoutImpl(fn, ms) { const id = nextId++; timeouts.set(id, { fn, ms }); return id; },
    clearTimeoutImpl(id) { timeouts.delete(id); },
    tickInterval() { for (const item of [...intervals.values()]) item.fn(); },
    fireTimeoutsMatching(pred) {
      for (const [id, item] of [...timeouts.entries()]) {
        if (pred(item.ms)) { timeouts.delete(id); item.fn(); }
      }
    },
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
  badArgsOverride = null,
} = {}) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v6-v2-test-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const execDir = path.join(tmpRoot, 'exec');
  const outParent = path.join(tmpRoot, 'out-parent');
  const outDir = path.join(outParent, 'v6-v2-out');
  const outFile = path.join(outDir, 'stressforge-owned-host-v6.dll');
  const toolchainDir = path.join(tmpRoot, 'toolchain');
  fs.mkdirSync(execDir, { recursive: true });
  fs.mkdirSync(outParent, { recursive: true });
  fs.mkdirSync(toolchainDir, { recursive: true });

  const csc = toWinPath(path.join(toolchainDir, 'csc.exe'));
  const mscorlib = toWinPath(path.join(toolchainDir, 'mscorlib.dll'));
  const systemDll = toWinPath(path.join(toolchainDir, 'System.dll'));
  const srcFile = toWinPath(path.join(tmpRoot, 'OwnedHostTreeV6.cs'));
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
  const winArgs = origArgs.map((a) => (a.startsWith('/out:') ? '/out:' + toWinPath(outFile) : a));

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
    format: 'RL_SV_V6_BOUND_BUILD_ONLY_2',
    id: 'rl-sv-owned-host-v6-build-only-2',
    supersedes: { ...EXPECTED_SUPERSEDES },
    source: { path: srcFile, sha256: sha256File(srcFile) },
    compiler: originalPlan.compiler,
    references: originalPlan.references,
    invocation: {
      executable: csc,
      arguments: typeof badArgsOverride === 'function' ? badArgsOverride(winArgs) : (badArgsOverride ?? winArgs),
      workingDirectory: toWinPath(outDir),
      useShellExecute: false,
      loadCandidateAfterBuild: false,
      pathStyle: 'windows-backslash-only',
    },
    output: {
      parent: toWinPath(outParent),
      directory: toWinPath(outDir),
      file: toWinPath(outFile),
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

  const approvalPath = path.join(execDir, 'approval.v6-build-v2.json');
  const attemptPath = path.join(execDir, 'attempt.v6-build-v2.json');
  const approval = approvalOverride ?? {
    authorized: true,
    packetSha256: EXPECTED_PACKET_SHA256,
    scope: { buildOnly: true, nativeLoading: false, physicalExecution: false },
    attemptsAuthorized: 1,
    automaticRetry: false,
  };
  if (approval !== 'OMIT') fs.writeFileSync(approvalPath, JSON.stringify(approval));
  if (precreateOutputDir) fs.mkdirSync(outDir, { recursive: true });
  if (precreateAttempt) fs.writeFileSync(attemptPath, JSON.stringify({ attemptConsumed: true }));

  const clock = makeFakeClock();
  let spawnCount = 0;
  let lastSpawnOpts = null;
  let currentFreeMiB = freeMiB;

  const spawnImpl = (cmd, args, opts) => {
    spawnCount++;
    lastSpawnOpts = { cmd, args, opts };
    if (spawnBehavior === 'throw') throw new Error('EACCES_FAKE_SPAWN');
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => { queueMicrotask(() => child.emit('close', null, 'SIGTERM')); return true; };

    queueMicrotask(() => {
      if (spawnBehavior === 'success') {
        fs.writeFileSync(outFile, makeMinimalPe32PlusDll());
        clock.advance(250);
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
    if (p === originalPlanPath) return ORIGINAL_SHA256;
    return sha256File(p);
  };

  return {
    options: {
      execDir, boundPlanPath, originalPlanPath, approvalPath, attemptPath,
      expectedPacketSha256: EXPECTED_PACKET_SHA256,
      verifyPowerHelperHash: false,
      verifySupersedes: false,
      rootDir: tmpRoot,
    },
    deps: {
      fsImpl: fs,
      osImpl: { freemem: () => currentFreeMiB * 1024 * 1024, cpus: () => Array.from({ length: cpus }, () => ({})) },
      nowMs: clock.nowMs,
      isoNow: clock.isoNow,
      setIntervalImpl: clock.setIntervalImpl,
      clearIntervalImpl: clock.clearIntervalImpl,
      setTimeoutImpl: clock.setTimeoutImpl,
      clearTimeoutImpl: clock.clearTimeoutImpl,
      spawnImpl,
      killTreeImpl: () => true,
      powerProbe: () => acStatus,
      digestImpl,
      validatePlanImpl: () => true,
    },
    execDir, outDir, outFile, attemptPath,
    getSpawnCount: () => spawnCount,
    getLastSpawnOpts: () => lastSpawnOpts,
  };
}

test('actual v2 bound-plan.json passes read-only verification (224 protected, 3 toolchain, 4 superseded v1, backslash paths)', async () => {
  const res = await verifyReadOnly();
  assert.equal(res.status, 'INVOCATION_V2_REVIEWED_INACTIVE');
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.supersedesVerified, 4);
  assert.equal(res.pathStyle, 'windows-backslash-only');
  assert.equal(res.protectedFilesVerified, 224);
  assert.equal(res.toolchainFilesVerified, 3);
  assert.equal(res.outputDirectoryAbsent, true);
  assert.equal(res.authorizationActive, false);
  assert.equal(res.attemptLedgerAbsent, true);
  assert.equal(res.compilerInvocations, 0);
});

test('validatePlanV2 rejects forward-slash source, /reference:, /out:, existing output, and altered supersedes/limits', () => {
  const p = JSON.parse(fs.readFileSync(new URL('./bound-plan.json', import.meta.url), 'utf8'));
  const orig = JSON.parse(fs.readFileSync(path.join('C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE', 'calibration/region-lab/pilots/owned-host-v6-source/build-plan.json'), 'utf8'));

  // Baseline passes
  assert.equal(validatePlanV2(p, orig, { exists: () => false }), true);

  // Forward-slash bare source path (exact v1 CS1504 defect)
  const badSrc = structuredClone(p);
  badSrc.invocation.arguments[badSrc.invocation.arguments.length - 1] = badSrc.invocation.arguments.at(-1).replace(/\\/g, '/');
  assert.throws(() => validatePlanV2(badSrc, orig, { exists: () => false }), /FORWARD_SLASH_FORBIDDEN/);

  // Forward-slash /reference:
  const badRef = structuredClone(p);
  badRef.invocation.arguments[9] = badRef.invocation.arguments[9].replace(/\\/g, '/');
  assert.throws(() => validatePlanV2(badRef, orig, { exists: () => false }), /FORWARD_SLASH_FORBIDDEN/);

  // Forward-slash /out:
  const badOut = structuredClone(p);
  badOut.invocation.arguments[11] = badOut.invocation.arguments[11].replace(/\\/g, '/');
  assert.throws(() => validatePlanV2(badOut, orig, { exists: () => false }), /FORWARD_SLASH_FORBIDDEN/);

  // Existing output dir
  assert.throws(() => validatePlanV2(p, orig, { exists: () => true }), /OUTPUT_ALREADY_EXISTS/);

  // Altered supersedes
  const badSup = structuredClone(p);
  badSup.supersedes.packetSha256 = '0'.repeat(64);
  assert.throws(() => validatePlanV2(badSup, orig, { exists: () => false }), /SUPERSEDES_BINDING/);

  // Lowered RAM floor
  const badLim = structuredClone(p);
  badLim.limits.minAvailableBeforeMiB = 1024;
  assert.throws(() => validatePlanV2(badLim, orig, { exists: () => false }), /UNCHANGED_LIMITS/);
});

test('supervisor v2: valid synthetic build passes with backslash args, zero shell, raw-byte PE metadata', async (t) => {
  const env = makeFixtureEnv(t, { spawnBehavior: 'success' });
  const res = await runAuthorizedV6BuildV2(env.options, env.deps);
  assert.equal(res.status, 'PASS');
  assert.equal(res.invocation.pathStyle, 'windows-backslash-only');
  assert.equal(res.invocation.useShellExecute, false);
  assert.equal(res.nativeLoaded, false);
  assert.equal(res.outputDll.isValidPe, true);
  assert.equal(res.outputDll.isAmd64, true);
  assert.equal(res.outputDll.isDll, true);
  assert.equal(res.outputDll.hasClrHeader, true);
  assert.equal(env.getSpawnCount(), 1);
  assert.equal(env.getLastSpawnOpts().opts.shell, false);
  assert.equal(env.getLastSpawnOpts().args.at(-1).includes('/'), false);
});

test('supervisor v2: inactive/mismatched approval, consumed attempt, low RAM/CPU, AC offline, existing output, and forward-slash arg fail closed with attempt unused', async (t) => {
  const inactive = makeFixtureEnv(t, { approvalOverride: { authorized: false, packetSha256: EXPECTED_PACKET_SHA256, scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 0, automaticRetry: false } });
  await assert.rejects(() => runAuthorizedV6BuildV2(inactive.options, inactive.deps), /APPROVAL_NOT_AUTHORIZED/);
  assert.equal(fs.existsSync(inactive.attemptPath), false);

  const consumed = makeFixtureEnv(t, { precreateAttempt: true });
  await assert.rejects(() => runAuthorizedV6BuildV2(consumed.options, consumed.deps), /ATTEMPT_ALREADY_CONSUMED/);
  assert.equal(consumed.getSpawnCount(), 0);

  const lowRam = makeFixtureEnv(t, { freeMiB: 2047 });
  await assert.rejects(() => runAuthorizedV6BuildV2(lowRam.options, lowRam.deps), /PRELAUNCH_RAM_BELOW_2048/);
  assert.equal(fs.existsSync(lowRam.attemptPath), false);

  const lowCpu = makeFixtureEnv(t, { cpus: 3 });
  await assert.rejects(() => runAuthorizedV6BuildV2(lowCpu.options, lowCpu.deps), /PRELAUNCH_CPU_BELOW_4/);
  assert.equal(fs.existsSync(lowCpu.attemptPath), false);

  const offAc = makeFixtureEnv(t, { acStatus: 'Offline' });
  await assert.rejects(() => runAuthorizedV6BuildV2(offAc.options, offAc.deps), /AC_POWER_NOT_ONLINE/);
  assert.equal(fs.existsSync(offAc.attemptPath), false);

  const existsOut = makeFixtureEnv(t, { precreateOutputDir: true });
  await assert.rejects(() => runAuthorizedV6BuildV2(existsOut.options, existsOut.deps), /OUTPUT_ALREADY_EXISTS/);
  assert.equal(fs.existsSync(existsOut.attemptPath), false);

  const slashArg = makeFixtureEnv(t, {
    badArgsOverride: (args) => {
      const copy = [...args];
      copy[copy.length - 1] = copy[copy.length - 1].replace(/\\/g, '/');
      return copy;
    },
  });
  await assert.rejects(() => runAuthorizedV6BuildV2(slashArg.options, slashArg.deps), /FORWARD_SLASH_FORBIDDEN/);
  assert.equal(fs.existsSync(slashArg.attemptPath), false);
});

test('supervisor v2: post-ledger failures all consume attempt once with zero retry', async (t) => {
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
    const res = await runAuthorizedV6BuildV2(env.options, env.deps);
    assert.equal(res.status, 'FAIL', behavior);
    assert.equal(res.attemptConsumed, true, behavior);
    assert.equal(res.automaticRetry, false, behavior);
    assert.match(res.failureReason ?? '', expectedMatch, behavior);
    assert.equal(env.getSpawnCount(), 1, behavior);
  }
});

test('9 baseline-gated behavioral deliberate faults across verify.mjs and supervisor.mjs are all caught', async (t) => {
  const verifySrc = fs.readFileSync(new URL('./verify.mjs', import.meta.url), 'utf8');
  const supSrc = fs.readFileSync(new URL('./supervisor.mjs', import.meta.url), 'utf8');
  const verifyUrl = new URL('./verify.mjs', import.meta.url).href;

  const loadDataUrl = (src, tag) =>
    import('data:text/javascript;base64,' + Buffer.from(src, 'utf8').toString('base64') + '#' + tag);

  const loadSupMutated = (src, tag) =>
    loadDataUrl(src.replace("'./verify.mjs'", JSON.stringify(verifyUrl)), tag);

  // Verifier mutations
  const verifyMutations = [
    {
      name: 'V2_M1_allow_forward_slash',
      target: "check(!value.includes('/'), code + ':FORWARD_SLASH_FORBIDDEN');",
      replacement: '',
      check: (mod) => assert.throws(() => mod.assertWinBackslashPath('C:/bad/OwnedHostTreeV6.cs', 'SOURCE_PATH'), /FORWARD_SLASH_FORBIDDEN/),
    },
    {
      name: 'V2_M2_allow_relative_win_path',
      target: "check(/^[A-Za-z]:\\\\/.test(value), code + ':ABSOLUTE_WIN_PATH_REQUIRED');",
      replacement: '',
      check: (mod) => assert.throws(() => mod.assertWinBackslashPath('relative\\OwnedHostTreeV6.cs', 'SOURCE_PATH'), /ABSOLUTE_WIN_PATH_REQUIRED/),
    },
    {
      name: 'V2_M3_weak_prelaunch_ram',
      target: 'minAvailableBeforeMiB: 2048,',
      replacement: 'minAvailableBeforeMiB: 1024,',
      check: (mod) => assert.equal(mod.EXPECTED_LIMITS.minAvailableBeforeMiB, 2048),
    },
    {
      name: 'V2_M4_weak_during_ram',
      target: 'minAvailableDuringMiB: 1536,',
      replacement: 'minAvailableDuringMiB: 512,',
      check: (mod) => assert.equal(mod.EXPECTED_LIMITS.minAvailableDuringMiB, 1536),
    },
  ];

  // Supervisor mutations
  const supMutations = [
    {
      name: 'V2_M5_skip_approval',
      target: 'check(approval.authorized === true,',
      replacement: 'check(true,',
      check: (mod) => assert.throws(() => mod.validateApprovalV2({ authorized: false, packetSha256: EXPECTED_PACKET_SHA256, scope: { buildOnly: true, nativeLoading: false, physicalExecution: false }, attemptsAuthorized: 1, automaticRetry: false }), /APPROVAL_NOT_AUTHORIZED/),
    },
    {
      name: 'V2_M6_allow_response_file',
      target: "check(!actual.startsWith('@'), 'RESPONSE_FILE_FORBIDDEN:' + i);",
      replacement: '',
      check: (mod) => assert.throws(
        () => mod.validateInvocationArgumentsV2(
          { invocation: { executable: 'C:\\csc.exe', workingDirectory: 'C:\\out', useShellExecute: false, loadCandidateAfterBuild: false, pathStyle: 'windows-backslash-only', arguments: ['@rsp'] }, output: { file: 'C:\\out\\a.dll' } },
          { compiler: { path: 'C:\\csc.exe' }, arguments: ['/out:PLACEHOLDER'] }
        ),
        /RESPONSE_FILE_FORBIDDEN/
      ),
    },
    {
      name: 'V2_M7_allow_shell_exec',
      target: "check(plan.invocation.useShellExecute === false, 'SHELL_EXECUTE_FORBIDDEN');",
      replacement: '',
      check: (mod) => assert.throws(
        () => mod.validateInvocationArgumentsV2(
          { invocation: { executable: 'C:\\csc.exe', workingDirectory: 'C:\\out', useShellExecute: true, loadCandidateAfterBuild: false, pathStyle: 'windows-backslash-only', arguments: ['/out:C:\\out\\a.dll'] }, output: { file: 'C:\\out\\a.dll' } },
          { compiler: { path: 'C:\\csc.exe' }, arguments: ['/out:PLACEHOLDER'] }
        ),
        /SHELL_EXECUTE_FORBIDDEN/
      ),
    },
    {
      name: 'V2_M8_skip_attempt_guard',
      target: "check(!fsImpl.existsSync(attemptPath), 'ATTEMPT_ALREADY_CONSUMED');",
      replacement: '',
      check: async (mod) => {
        const env = makeFixtureEnv(t, { precreateAttempt: true });
        await assert.rejects(() => mod.runAuthorizedV6BuildV2(env.options, env.deps), /ATTEMPT_ALREADY_CONSUMED/);
      },
    },
    {
      name: 'V2_M9_skip_path_style',
      target: "check(plan.invocation.pathStyle === 'windows-backslash-only', 'PATH_STYLE_MISMATCH');",
      replacement: '',
      check: (mod) => assert.throws(
        () => mod.validateInvocationArgumentsV2(
          { invocation: { executable: 'C:\\csc.exe', workingDirectory: 'C:\\out', useShellExecute: false, loadCandidateAfterBuild: false, pathStyle: 'posix', arguments: ['/out:C:\\out\\a.dll'] }, output: { file: 'C:\\out\\a.dll' } },
          { compiler: { path: 'C:\\csc.exe' }, arguments: ['/out:PLACEHOLDER'] }
        ),
        /PATH_STYLE_MISMATCH/
      ),
    },
  ];

  // Baseline passes all 9 checks
  const baseVerify = await loadDataUrl(verifySrc, 'vbase');
  for (const m of verifyMutations) await m.check(baseVerify);
  const baseSup = await loadSupMutated(supSrc, 'sbase');
  for (const m of supMutations) await m.check(baseSup);

  // Every mutation breaks its behavioral check
  for (const m of verifyMutations) {
    assert.ok(verifySrc.includes(m.target), `${m.name} target missing`);
    const mod = await loadDataUrl(verifySrc.replace(m.target, m.replacement), m.name);
    let caught = false;
    try { await m.check(mod); } catch { caught = true; }
    assert.equal(caught, true, `${m.name} not caught`);
  }
  for (const m of supMutations) {
    assert.ok(supSrc.includes(m.target), `${m.name} target missing`);
    const mod = await loadSupMutated(supSrc.replace(m.target, m.replacement), m.name);
    let caught = false;
    try { await m.check(mod); } catch { caught = true; }
    assert.equal(caught, true, `${m.name} not caught`);
  }
});

test('pure-byte PE inspection validates minimal PE32+ AMD64 DLL and rejects invalid bytes', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v6-v2-pe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const good = path.join(dir, 'good.dll');
  const bad = path.join(dir, 'bad.dll');
  fs.writeFileSync(good, makeMinimalPe32PlusDll());
  fs.writeFileSync(bad, 'INVALID');
  const g = inspectPeMetadata(good);
  assert.equal(g.isValidPe, true);
  assert.equal(g.isAmd64, true);
  assert.equal(g.isDll, true);
  assert.equal(g.hasClrHeader, true);
  assert.equal(g.loadedIntoRuntime, false);
  assert.equal(inspectPeMetadata(bad).isValidPe, false);
});
