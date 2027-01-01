// Stage 2A (source-only) offline integration tests for Design R10 (d84e6ad1..., GAP-1..GAP-29).
// Uses pure in-memory doubles and disposable temp dirs ONLY. Zero native builds/loads/processes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/v6-host-adapter.mjs';
import {
  isWatchdogPortLiveQualified,
  observeWindowsBrokerRole,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/parent-watchdog.mjs';
import {
  WINDOWS_BROKER_CONTRACT,
  buildChildLaunchSpec,
  encodeBrokerCommand,
  parseBrokerEventLine,
  validateV6LimitsStrict,
  validatePeakCommitSnapshot,
  translateBrokerEventForWatchdog,
  createWindowsV6BrokerPort,
  createStandaloneCompletionObserver,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-v6-broker-port.mjs';
import {
  WIN32_PIN_CONTRACT,
  createWindowsPinBridge,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-pin-provider.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/storage-store.mjs';
import {
  runConfirmatoryPhysicalBatch,
  runWindowsSupervisedOfflineSlot,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/runner.mjs';
import {
  PACKET_SHA,
  makeControllableClock,
  makeReceipt,
  makeCont,
  priorEv,
  makeRow,
  createTemplateFixture,
} from './fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R13_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5');
const FULL_V6_LIMITS = Object.freeze({ ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true });
const VALID_EXIT = (token, status = 'SUCCESS') => ({
  token,
  kind: 'exit',
  exitCode: 0,
  signal: null,
  timedOut: false,
  terminationError: 0,
  frame: JSON.stringify({ status }),
});
const flush = () => new Promise(r => setImmediate(r));

let sharedFixture = null;
function getFixture() {
  if (!sharedFixture) sharedFixture = createTemplateFixture(ROOT);
  return sharedFixture;
}
after(() => {
  if (sharedFixture) sharedFixture.dispose();
});

function makeFakeClock(initial = 1000) {
  let now = initial;
  return {
    nowMs: () => now,
    set: v => { now = v; },
    end: initial + 300000,
  };
}

function makeFakeScheduler() {
  const entries = [];
  return {
    entries,
    at(deadline, cb) {
      const entry = { deadline, cb, cancelled: false };
      entries.push(entry);
      return () => { entry.cancelled = true; };
    },
    active: () => entries.filter(e => !e.cancelled),
  };
}

function makeBindingTargets() {
  return {
    qualifiedV6Dll: { path: 'v6.dll', sha256: QUALIFIED_V6_DLL_SHA256 },
    pinnedNodeExe: { path: 'node.exe', sha256: PINNED_NODE_SHA256 },
    brokerExecutable: { path: 'broker.exe', sha256: '1'.repeat(64) },
    pinnedPowerHelper: { path: 'power.exe', sha256: PINNED_POWER_HELPER_SHA256 },
    protectedV2EngineSources: { files: [{ path: 'engine.ts', sha256: '2'.repeat(64) }] },
  };
}

function makeHashFile(overrides = {}) {
  const map = {
    'v6.dll': QUALIFIED_V6_DLL_SHA256,
    'node.exe': PINNED_NODE_SHA256,
    'broker.exe': '1'.repeat(64),
    'power.exe': PINNED_POWER_HELPER_SHA256,
    'engine.ts': '2'.repeat(64),
    ...overrides,
  };
  return p => map[p];
}

function makeBrokerTransport(opts = {}) {
  let alive = opts.initialAlive ?? true;
  let killCalls = 0;
  let resumeCalls = 0;
  let terminateCalls = 0;
  let shutdownCalls = 0;
  let receive = null;
  let verifyCalls = 0;
  const makeVerifyReply = token => ({
    event: 'verify_bindings_result',
    token,
    verified: true,
    dllSha256: QUALIFIED_V6_DLL_SHA256,
    nodeSha256: PINNED_NODE_SHA256,
    powerHelperSha256: PINNED_POWER_HELPER_SHA256,
  });
  const t = {
    send: () => {},
    openSuspended: async ({ token }) => {
      if (opts.onOpen) return opts.onOpen(token);
      return {
        assignedBeforeResume: true,
        killOnClose: true,
        token,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        limits: { ...FULL_V6_LIMITS },
        ...opts.readyFields,
      };
    },
    resume: async (token, recv) => {
      resumeCalls += 1;
      receive = recv;
      if (opts.onResume) return opts.onResume(token, recv);
      return true;
    },
    terminateTree: () => {
      terminateCalls += 1;
      if (opts.onTerminate) return opts.onTerminate();
      return true;
    },
    snapshot: async () => {
      if (opts.onSnapshot) return opts.onSnapshot();
      return {
        hasExited: true,
        stdioClosed: true,
        nativeHandlesClosed: true,
        active: 0,
        pids: [],
        jobEmptyVerified: true,
        tempRemoved: true,
        peakJobCommitBytes: 150 * 1024 * 1024,
        peakCommitOk: true,
        ...opts.snapshot,
      };
    },
    release: async () => {
      const out = opts.onRelease
        ? await opts.onRelease()
        : { released: true, closedNativeHandles: false, deletedTempDir: false };
      if (out?.released === true && opts.markExitedOnRelease === true && !opts.keepAliveAfterRelease) {
        alive = false;
      }
      return out;
    },
    isBrokerAlive: () => (opts.isBrokerAlive ? opts.isBrokerAlive() : alive),
    killBroker: () => {
      killCalls += 1;
      if (opts.onKill) return opts.onKill();
      if (!opts.unkillable) alive = false;
      return true;
    },
  };
  if (opts.includeVerify !== false) {
    t.verifyBindings = async ({ token, phase } = {}) => {
      verifyCalls += 1;
      return opts.verifyBindings
        ? opts.verifyBindings(verifyCalls, { token, phase }, makeVerifyReply(token))
        : makeVerifyReply(token);
    };
  }
  if (opts.includeShutdown !== false) {
    t.shutdown = async token => {
      shutdownCalls += 1;
      const out = opts.onShutdown
        ? await opts.onShutdown(token)
        : { event: 'shutdown_ack', token, exiting: true };
      if ((out === true || out?.exiting === true) && !opts.keepAliveAfterRelease) {
        alive = false;
      }
      return out;
    };
  }
  return {
    getKillCalls: () => killCalls,
    getResumeCalls: () => resumeCalls,
    getTerminateCalls: () => terminateCalls,
    getShutdownCalls: () => shutdownCalls,
    getVerifyCalls: () => verifyCalls,
    getReceive: () => receive,
    markExited: () => { if (!opts.keepAliveAfterRelease) alive = false; },
    transport: t,
  };
}

function makeFakePinTransport({ studyDir, fsOps = fs, opts = {} } = {}) {
  let helperAlive = true;
  let forceKilled = false;
  let activePin = null;
  let parentHandleHeld = false;
  const events = [];

  function checkPathLocked(p, op) {
    if (parentHandleHeld && activePin && path.resolve(String(p)) === activePin.canonicalPath) {
      events.push({ op, blocked: true });
      const err = new Error(`EBUSY:PARENT_HANDLE_PIN:${op}`);
      err.code = 'EBUSY';
      throw err;
    }
  }

  const wrappedFs = {
    ...fsOps,
    unlinkSync: p => {
      if (opts.killHelperRightBeforeUnlink) {
        helperAlive = false;
        events.push({ op: 'helper_died_before_unlink' });
      }
      if (opts.tamperDuringUnlink) {
        try {
          checkPathLocked(activePin.canonicalPath, 'unlinkSync:col');
        } catch (lockErr) {
          if (lockErr?.code !== 'EBUSY') throw lockErr;
        }
      }
      const res = fsOps.unlinkSync(p);
      if (opts.killHelperRightAfterUnlink) {
        helperAlive = false;
        events.push({ op: 'helper_died_after_unlink' });
      }
      return res;
    },
    renameSync: (from, to) => {
      checkPathLocked(from, 'renameSync:from');
      checkPathLocked(to, 'renameSync:to');
      return fsOps.renameSync(from, to);
    },
    writeFileSync: (p, data, o) => {
      checkPathLocked(p, 'writeFileSync');
      return o !== undefined ? fsOps.writeFileSync(p, data, o) : fsOps.writeFileSync(p, data);
    },
  };

  let checkCount = 0;
  const transport = {
    forceKill() {
      forceKilled = true;
      helperAlive = false;
      events.push({ op: 'forceKill' });
    },
    sendSync(msg) {
      events.push({ op: msg.cmd });
      if (msg.cmd === 'acquire') {
        if (opts.failDuplicateHandle) {
          return { ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken, pinId: 'win-pin-dupfail', released: false, duplicatesHandleIntoParent: false, hParentPin: 0 };
        }
        const st = fsOps.lstatSync(msg.path, { bigint: true });
        activePin = {
          pinId: 'win-pin-test-01',
          canonicalPath: path.resolve(msg.path),
          dev: st.dev,
          ino: st.ino,
          size: st.size,
        };
        parentHandleHeld = true;
        return {
          ok: true,
          intact: true,
          status: WIN32_PIN_CONTRACT.okToken,
          pinId: activePin.pinId,
          canonicalPath: activePin.canonicalPath,
          hParentPin: 9001,
          dev: String(st.dev),
          ino: String(st.ino),
          size: String(st.size),
          released: false,
          nonDeletable: true,
          nonWritable: true,
          duplicatesHandleIntoParent: true,
        };
      }
      if (msg.cmd === 'check') {
        checkCount += 1;
        if (opts.killHelperOnCheck === checkCount) {
          helperAlive = false;
        }
        if (!helperAlive) {
          throw new Error('HELPER_DEAD');
        }
        if (opts.timeoutOnCheck === checkCount) {
          return { timedOut: true };
        }
        return {
          ok: true,
          intact: true,
          status: WIN32_PIN_CONTRACT.okToken,
          pinId: activePin.pinId,
          canonicalPath: activePin.canonicalPath,
          dev: String(activePin.dev),
          ino: String(activePin.ino),
          size: String(activePin.size),
          released: false,
          nonDeletable: true,
          nonWritable: true,
          duplicatesHandleIntoParent: true,
        };
      }
      if (msg.cmd === 'release') {
        if (!helperAlive) throw new Error('HELPER_DEAD');
        if (opts.releaseMode === 'THROW') throw new Error('RELEASE_PIPE_BROKEN');
        if (opts.releaseMode === 'FALSE') return { ok: false, released: false, pinId: activePin.pinId, parentHandleClosed: false, helperHandleClosed: false, error: 'CLOSE_FAILED' };
        if (opts.releaseMode === 'TIMEOUT') return { timedOut: true };
        const releasedPinId = activePin.pinId;
        parentHandleHeld = false;
        activePin = null;
        return { ok: true, released: true, pinId: releasedPinId, parentHandleClosed: true, helperHandleClosed: true };
      }
      throw new Error(`UNKNOWN_PIN_CMD:${msg.cmd}`);
    },
  };

  return {
    wrappedFs,
    transport,
    events,
    isParentHandleHeld: () => parentHandleHeld,
    wasForceKilled: () => forceKilled,
    attemptColWrite: p => checkPathLocked(p, 'write'),
    attemptColUnlink: p => checkPathLocked(p, 'unlink'),
    attemptColRename: p => checkPathLocked(p, 'rename'),
    dropParentHandleForCleanup: () => { parentHandleHeld = false; },
  };
}

async function withUnhandledGuard(fn) {
  const unhandled = [];
  const onUnhandled = err => unhandled.push(String(err?.message ?? err));
  process.on('unhandledRejection', onUnhandled);
  try {
    await fn(unhandled);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
}

// ===========================================================================
// S2A-01: Launch spec, heap cap, 4-var env, NDJSON command/event framing (GAP-1..GAP-4, GAP-6)
// ===========================================================================
test('S2A-01: broker launch spec enforces 128 MiB heap, 4-var env, argv cap, and bounded NDJSON framing', () => {
  const owned = path.join(os.tmpdir(), 'sf-s2a-owned-01');
  const spec = buildChildLaunchSpec({
    roleFilePath: path.join(owned, 'role.json'),
    ownedDirectory: owned,
    nodeExePath: 'C:\\Program Files\\nodejs\\node.exe',
    workerScriptPath: 'worker.mjs',
  });
  assert.ok(spec.args.includes('--max-old-space-size=128'));
  assert.equal(spec.env.length, 4);
  assert.ok(spec.env.some(e => e.startsWith(`TEMP=${owned}`)));
  assert.ok(spec.env.some(e => e.startsWith(`TMP=${owned}`)));
  assert.equal(spec.maxObservedPeakJobCommitBytes, 201326592);

  assert.throws(
    () => buildChildLaunchSpec({
      roleFilePath: path.join(os.tmpdir(), 'outside.json'),
      ownedDirectory: owned,
      nodeExePath: 'C:\\Program Files\\nodejs\\node.exe',
      workerScriptPath: 'worker.mjs',
    }),
    /ROLE_FILE_OUTSIDE_OWNED_DIR/
  );
  assert.throws(
    () => buildChildLaunchSpec({
      roleFilePath: path.join(owned, 'role.json'),
      ownedDirectory: owned,
      nodeExePath: 'C:\\Program Files\\nodejs\\node.exe',
      workerScriptPath: 'x'.repeat(33000),
    }),
    /COMMAND_LINE_TOO_LARGE/
  );

  const encoded = encodeBrokerCommand({ cmd: 'open_suspended', token: 'tok-1' });
  assert.ok(encoded.endsWith('\n'));
  assert.throws(() => encodeBrokerCommand({ cmd: 'shell_exec', token: 'tok-1' }), /BROKER_CMD_FORBIDDEN/);
  assert.throws(() => encodeBrokerCommand({ cmd: 'resume', token: '   ' }), /BROKER_CMD_TOKEN_REQUIRED/);

  const ev = parseBrokerEventLine(JSON.stringify({ event: 'exit', token: 'tok-1', frame: '{"status":"SUCCESS"}' }));
  assert.equal(ev.event, 'exit');
  assert.throws(
    () => parseBrokerEventLine(JSON.stringify({ event: 'exit', token: 'tok-1', stdoutPath: 'C:\\x' })),
    /BROKER_EXIT_LEAKS_PATH_OR_CMD/
  );
  assert.throws(
    () => parseBrokerEventLine(JSON.stringify({ event: 'exit', token: 'tok-1', frame: 'a'.repeat(WINDOWS_BROKER_CONTRACT.maxResultFrameBytes + 1) })),
    /BROKER_EXIT_FRAME_OVERSIZE/
  );
});

// ===========================================================================
// S2A-02: Stage 2A live guards, 5-target pre/post verify(), PeakJobCommitBytes & standalone observer (GAP-5, GAP-6, GAP-8)
// ===========================================================================
test('S2A-02: Stage 2A locks live promotion, enforces 5-target verify, 192 MiB peak commit, and 5s observer allowance', async () => {
  assert.throws(() => createWindowsV6BrokerPort({ syntheticTestOnly: false }), /STAGE2A_REAL_PROCESS_LAUNCH_FORBIDDEN/);
  assert.throws(() => createWindowsV6BrokerPort({ syntheticTestOnly: true }), /STAGE2A_BROKER_TRANSPORT_DOUBLE_REQUIRED/);
  assert.throws(() => createWindowsPinBridge({ studyDir: os.tmpdir(), syntheticTestOnly: false }), /STAGE2A_REAL_PIN_HELPER_FORBIDDEN/);
  assert.throws(() => createWindowsPinBridge({ studyDir: os.tmpdir(), syntheticTestOnly: true }), /STAGE2A_PIN_TRANSPORT_DOUBLE_REQUIRED/);
  assert.throws(() => createStandaloneCompletionObserver({ clock: makeFakeClock(0), syntheticTestOnly: false }), /STAGE2A_LIVE_OBSERVER_QUALIFICATION_FORBIDDEN/);

  const b = makeBrokerTransport();
  const port = createWindowsV6BrokerPort({
    transport: b.transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile(),
    syntheticTestOnly: true,
  });
  assert.equal(isWatchdogPortLiveQualified(port), false);
  assert.throws(
    () => observeWindowsBrokerRole({ port, scheduler: makeFakeScheduler(), clock: makeFakeClock(0), request: { token: 't' }, allowSyntheticForTestOnly: false }),
    /LIVE_WIN32_BROKER_UNQUALIFIED/
  );

  // Tampered binding hash rejected before launch
  const badPort = createWindowsV6BrokerPort({
    transport: b.transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile({ 'broker.exe': 'f'.repeat(64) }),
    syntheticTestOnly: true,
  });
  assert.equal(await badPort.verify({ token: 'tok-bad' }), false);

  // PeakJobCommitBytes > 192 MiB fails cleanup
  const overMem = makeBrokerTransport({ snapshot: { peakJobCommitBytes: 201326593 } });
  const overPort = createWindowsV6BrokerPort({
    transport: overMem.transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile(),
    syntheticTestOnly: true,
  });
  const p = observeWindowsBrokerRole({
    port: overPort,
    scheduler: makeFakeScheduler(),
    clock: makeFakeClock(1000),
    request: { token: 'tok-overmem' },
    allowSyntheticForTestOnly: true,
  });
  await flush();
  overMem.getReceive()(VALID_EXIT('tok-overmem'));
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'CLEANUP_HANDLES_OR_TREE_OPEN');
  assert.equal(res.studyLockRetained, true);

  // Standalone completion observer enforces <= 5,000 ms post-ack
  const obsClock = makeFakeClock(1000);
  const obsOk = createStandaloneCompletionObserver({ clock: obsClock, onAck: () => obsClock.set(6000) });
  assert.equal(obsOk.isSyntheticTestOnly, true);
  assert.equal(obsOk({}).observedPostAckMs, 5000);
  const obsSlow = createStandaloneCompletionObserver({ clock: obsClock, onAck: () => obsClock.set(11001) });
  assert.throws(() => obsSlow({}), /SUPERVISOR_ACK_ALLOWANCE_EXCEEDED/);
});

// ===========================================================================
// S2A-03: Unified S1..S6 -> W1..W4 -> C1..C6 -> F1 lifecycle, resumeStatus & bounded FINAL_VERIFY (GAP-10, GAP-13, GAP-15, GAP-16)
// ===========================================================================
test('S2A-03: pre-armed workEnd, early exit awaiting resume ack, and bounded FINAL_VERIFY deadline', async () => {
  // Pre-armed timer kills stalled openSuspended()
  const stall = makeBrokerTransport({ onOpen: () => new Promise(() => {}) });
  const stallPort = createWindowsV6BrokerPort({ transport: stall.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  const clockS = makeFakeClock(1000);
  const schedS = makeFakeScheduler();
  const pS = observeWindowsBrokerRole({ port: stallPort, scheduler: schedS, clock: clockS, request: { token: 'tok-s2a03-s' }, allowSyntheticForTestOnly: true });
  await flush();
  assert.equal(schedS.active().length, 1);
  clockS.set(1000 + 45000);
  schedS.active()[0].cb();
  const resS = await pS;
  assert.equal(resS.reason, 'STARTUP_DEADLINE_EXCEEDED');
  assert.equal(stall.getKillCalls(), 1);
  assert.equal(resS.studyLockRetained, true);

  // Early valid exit requires timely true resume() ack
  let resolveRes;
  const early = makeBrokerTransport({ onResume: () => new Promise(r => { resolveRes = r; }) });
  const earlyPort = createWindowsV6BrokerPort({ transport: early.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  let settledE = false;
  const pE = observeWindowsBrokerRole({ port: earlyPort, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-s2a03-e' }, allowSyntheticForTestOnly: true }).then(r => { settledE = true; return r; });
  await flush();
  early.getReceive()(VALID_EXIT('tok-s2a03-e'));
  await flush();
  assert.equal(settledE, false);
  resolveRes(true);
  const resE = await pE;
  assert.equal(resE.ok, true);
  assert.equal(resE.brokerTerminationVerified, true);
  assert.equal(resE.studyLockRetained, false);

  // Stalled FINAL_VERIFY hits active timer deadline
  let vCount = 0;
  const f1 = makeBrokerTransport({ verifyBindings: (n, _ctx, okReply) => (++vCount === 1 ? okReply : new Promise(() => {})) });
  const f1Port = createWindowsV6BrokerPort({ transport: f1.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  const clockF = makeFakeClock(1000);
  const schedF = makeFakeScheduler();
  const pF = observeWindowsBrokerRole({ port: f1Port, scheduler: schedF, clock: clockF, request: { token: 'tok-s2a03-f' }, allowSyntheticForTestOnly: true });
  await flush();
  clockF.set(10000);
  f1.getReceive()(VALID_EXIT('tok-s2a03-f'));
  await flush();
  assert.equal(schedF.active().length, 1);
  clockF.set(40000);
  schedF.active()[0].cb();
  const resF = await pF;
  assert.equal(resF.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');
  assert.equal(resF.studyLockRetained, true);
});

// ===========================================================================
// S2A-04: C1..C6 ordering, S5 DLL/limits, duplicate exit (GAP-11, GAP-18, GAP-19)
// ===========================================================================
test('S2A-04: rejects C4-before-C3, bad release contract, bad DLL/limits before resume, and duplicate exits', async () => {
  const c4b3 = makeBrokerTransport({ snapshot: { nativeHandlesClosed: false, tempRemoved: true } });
  const p1 = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: c4b3.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-c4b3' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  c4b3.getReceive()(VALID_EXIT('tok-c4b3'));
  assert.equal((await p1).reason, 'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3');

  const badRel = makeBrokerTransport({ onRelease: async () => ({ released: true, closedNativeHandles: true, deletedTempDir: false }) });
  const p2 = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: badRel.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-rel' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  badRel.getReceive()(VALID_EXIT('tok-rel'));
  assert.equal((await p2).reason, 'JOB_RELEASE_CONTRACT_INVALID');

  const badDll = makeBrokerTransport({ readyFields: { dllSha256: '0'.repeat(64) } });
  let r3Settled = false;
  const p3 = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: badDll.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-dll' }, allowSyntheticForTestOnly: true,
  }).then(r => { r3Settled = true; return r; });
  await flush();
  if (!r3Settled && badDll.getReceive()) badDll.getReceive()(VALID_EXIT('tok-dll'));
  const r3 = await p3;
  assert.equal(r3.reason, 'JOB_DLL_HASH_INVALID');
  assert.equal(badDll.getResumeCalls(), 0);
  assert.equal(badDll.getTerminateCalls(), 1);

  const dup = makeBrokerTransport();
  const p4 = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: dup.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-dup' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  dup.getReceive()(VALID_EXIT('tok-dup', 'SUCCESS'));
  dup.getReceive()(VALID_EXIT('tok-dup', 'ERROR'));
  const r4 = await p4;
  assert.equal(r4.reason, 'DUPLICATE_WORKER_EXIT');
  assert.equal(r4.result, null);
  assert.equal(r4.studyLockRetained, true);
});

// ===========================================================================
// S2A-05: Strict 3-valued liveness + upfront immutable token (GAP-20, GAP-21, GAP-22)
// ===========================================================================
test('S2A-05: strict 3-valued broker liveness and upfront immutable session token', async () => {
  const b0 = makeBrokerTransport();
  const port0 = createWindowsV6BrokerPort({ transport: b0.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  assert.throws(
    () => observeWindowsBrokerRole({ port: port0, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: '   ' }, allowSyntheticForTestOnly: true }),
    /OBSERVER_TOKEN_REQUIRED/
  );
  assert.equal(b0.getVerifyCalls(), 0);

  for (const val of [undefined, 1, 'false']) {
    const bt = makeBrokerTransport({ isBrokerAlive: () => val });
    const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const pr = observeWindowsBrokerRole({ port: pt, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: `tok-lv-${String(val)}` }, allowSyntheticForTestOnly: true });
    await flush();
    bt.getReceive()(VALID_EXIT(`tok-lv-${String(val)}`));
    const rr = await pr;
    assert.equal(rr.ok, false);
    assert.equal(rr.brokerStatusAtSettle, 'UNKNOWN');
    assert.equal(rr.brokerTerminationVerified, false);
    assert.equal(rr.studyLockRetained, true);
  }
});

// ===========================================================================
// S2A-06: Monotonic finite clock, immutable slotEnd, non-deadlocking F1, S5 terminateTree (GAP-23, GAP-24, GAP-25)
// ===========================================================================
test('S2A-06: monotonic finite clock, immutable slotEnd, non-deadlocking FINAL_VERIFY, and S5 terminateTree', async () => {
  const bt = makeBrokerTransport();
  const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  assert.throws(
    () => observeWindowsBrokerRole({ port: pt, scheduler: makeFakeScheduler(), clock: { nowMs: () => Number.NaN, end: 301000 }, request: { token: 'tok-clk' }, allowSyntheticForTestOnly: true }),
    /OBSERVER_CLOCK_INVALID/
  );

  // Mid-session non-finite clock reading fails closed inside readClock()
  let tNan = 1000;
  const btNan = makeBrokerTransport();
  const pNan = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: btNan.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(),
    clock: { nowMs: () => tNan, end: 301000 },
    request: { token: 'tok-mid-nan' },
    allowSyntheticForTestOnly: true,
  });
  await flush();
  tNan = Number.NaN;
  btNan.getReceive()(VALID_EXIT('tok-mid-nan'));
  const rNan = await pNan;
  assert.equal(rNan.reason, 'OBSERVER_CLOCK_INVALID');
  assert.equal(rNan.clockInvalid, true);
  assert.equal(rNan.studyLockRetained, true);

  // Backward clock fails closed
  let t = 1000;
  const btBack = makeBrokerTransport({ onOpen: async token => { t = 40000; return { assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }; } });
  const pBack = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: btBack.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(),
    clock: { nowMs: () => t, end: 301000 },
    request: { token: 'tok-back' },
    allowSyntheticForTestOnly: true,
  });
  await flush();
  t = 500;
  btBack.getReceive()(VALID_EXIT('tok-back'));
  const rBack = await pBack;
  assert.equal(rBack.reason, 'OBSERVER_CLOCK_INVALID');
  assert.equal(rBack.clockInvalid, true);
  assert.equal(rBack.studyLockRetained, true);

  // Throwing scheduler in FINAL_VERIFY settles cleanly without deadlock
  await withUnhandledGuard(async unhandled => {
    let armCalls = 0;
    let settled = false;
    const btF = makeBrokerTransport();
    const pF = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: btF.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: { at() { armCalls += 1; if (armCalls === 3) throw new Error('F1_SCHED_BOOM'); return () => {}; } },
      clock: makeFakeClock(1000),
      request: { token: 'tok-f1-deadlock' },
      allowSyntheticForTestOnly: true,
    }).then(r => { settled = true; return r; });
    await flush();
    btF.getReceive()(VALID_EXIT('tok-f1-deadlock'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const rF = await pF;
    assert.equal(rF.reason, 'F1_SCHED_BOOM');
    assert.equal(rF.studyLockRetained, true);
  });

  // S5 killOnJobClose: false invokes terminateTree() before killBroker()
  const btS5 = makeBrokerTransport({ readyFields: { limits: { ...FULL_V6_LIMITS, killOnJobClose: false } } });
  const rS5 = await observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: btS5.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(),
    clock: makeFakeClock(1000),
    request: { token: 'tok-s5-term' },
    allowSyntheticForTestOnly: true,
  });
  assert.equal(rS5.reason, 'JOB_LIMITS_INVALID');
  assert.equal(btS5.getTerminateCalls(), 1);
  assert.equal(btS5.getKillCalls(), 1);
});

// ===========================================================================
// S2A-07: Wrapped enterCleanup, cancel validation, protected lookup, safeErrorReason, conditional kill (GAP-26..GAP-29)
// ===========================================================================
test('S2A-07: wrapped enterCleanup, cancel validation, protected lookup, hostile errors, and conditional kill on EXITED', async () => {
  // Cleanup scheduler throw settles cleanly with 0 unhandled rejections
  await withUnhandledGuard(async unhandled => {
    let armCalls = 0;
    let settled = false;
    const bt = makeBrokerTransport();
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: { at() { armCalls += 1; if (armCalls === 2) throw new Error('CLEAN_ARM_BOOM'); return () => {}; } },
      clock: makeFakeClock(1000),
      request: { token: 'tok-s2a07-a' },
      allowSyntheticForTestOnly: true,
    }).then(r => { settled = true; return r; });
    await flush();
    bt.getReceive()(VALID_EXIT('tok-s2a07-a'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.reason, 'CLEAN_ARM_BOOM');
    assert.equal(res.studyLockRetained, true);
  });

  // Non-function cancel handle (123) rejected immediately
  await withUnhandledGuard(async unhandled => {
    let settled = false;
    const bt = makeBrokerTransport();
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: { at() { return 123; } },
      clock: makeFakeClock(1000),
      request: { token: 'tok-s2a07-cancel' },
      allowSyntheticForTestOnly: true,
    }).then(r => { settled = true; return r; });
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.reason, 'SCHEDULER_CANCEL_INVALID');
    assert.equal(res.studyLockRetained, true);
  });

  // Throwing isBrokerAlive getter on direct synthetic port fails closed with UNKNOWN & 0 unhandled
  await withUnhandledGuard(async unhandled => {
    let settled = false;
    let killCalls = 0;
    let recv;
    const port = {
      syntheticOnly: true,
      verify: async () => true,
      openSuspended: async ({ token }) => ({
        assignedBeforeResume: true, killOnClose: true, token,
        dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS },
        resume: r => { recv = r; return true; },
        terminateTree: () => true,
        snapshot: async () => ({ hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true, tempRemoved: true }),
        release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
      }),
      killBroker: () => { killCalls += 1; },
    };
    Object.defineProperty(port, 'isBrokerAlive', { get() { throw new Error('GET_ALIVE'); } });
    const p = observeWindowsBrokerRole({ port, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-s2a07-get' }, allowSyntheticForTestOnly: true }).then(r => { settled = true; return r; });
    await flush();
    recv(VALID_EXIT('tok-s2a07-get'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.brokerStatusAtSettle, 'UNKNOWN');
    assert.equal(res.brokerTerminationVerified, false);
    assert.equal(killCalls, 1);
  });

  // Hostile throwing message getter + already-EXITED broker skips killBroker (GAP-28 + GAP-29)
  await withUnhandledGuard(async unhandled => {
    const hostile = {};
    Object.defineProperty(hostile, 'message', { get() { throw new Error('MSG_GET_BOOM'); } });
    let armCalls = 0;
    let settled = false;
    const btExited = makeBrokerTransport({ markExitedOnRelease: true });
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: btExited.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: { at() { armCalls += 1; if (armCalls === 3) throw hostile; return () => {}; } },
      clock: makeFakeClock(1000),
      request: { token: 'tok-s2a07-exited' },
      allowSyntheticForTestOnly: true,
    }).then(r => { settled = true; return r; });
    await flush();
    btExited.getReceive()(VALID_EXIT('tok-s2a07-exited'));
    await flush();
    await flush();
    assert.equal(unhandled.length, 0);
    assert.equal(settled, true);
    const res = await p;
    assert.equal(res.reason, 'FINAL_VERIFY_ERROR');
    assert.equal(res.brokerKillRequested, false);
    assert.equal(btExited.getKillCalls(), 0);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.studyLockRetained, true);
  });
});

// ===========================================================================
// S2A-08: Win32 pin bridge + storage-store.mjs + runner.mjs 4-phase matrix (GAP-7, GAP-9, GAP-12, GAP-14, GAP-17)
// ===========================================================================
test('S2A-08: Win32 pin bridge enforces DuplicateHandle survival, rehash-before-final-check, observable convergence, and non-swallowed release', () => {
  const r0 = makeRow(0);

  // Helper runs one disposal scenario
  function runScenario(tag, opts) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-s2a08-${tag}-`));
    const pin = makeFakePinTransport({ studyDir: dir, fsOps: fs, opts });
    const bridge = createWindowsPinBridge({ studyDir: dir, transport: pin.transport, fsOps: pin.wrappedFs, syntheticTestOnly: true });
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: pin.wrappedFs, collectionPinProvider: bridge });
    const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 2 });
    w.writeRow(r0);
    w.close();
    const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', packetSha256: PACKET_SHA, rows: [r0] });
    return { dir, pin, store, w, col };
  }

  // Phase 1A: DuplicateHandle failure fails closed before unlinkSync, raw preserved
  {
    const s = runScenario('dupfail', { failDuplicateHandle: true });
    try {
      assert.throws(() => s.w.disposeAfterVerifiedCommit({ collectionPath: s.col.absPath, expectedCollectionSha256: s.col.sha256, allowSyntheticPinForTestOnly: true }), /DUPLICATE_HANDLE_REQUIRED/);
      assert.equal(fs.existsSync(s.w.absPath), true);
      assert.equal(s.w.getStats().rawDeleted, false);
    } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
  }

  // Phase 1A: helper death on check #2 (IMMEDIATELY_BEFORE_UNLINK, after re-hash) preserves raw stdout
  {
    const s = runScenario('p1a', { killHelperOnCheck: 2 });
    try {
      assert.throws(() => s.w.disposeAfterVerifiedCommit({ collectionPath: s.col.absPath, expectedCollectionSha256: s.col.sha256, allowSyntheticPinForTestOnly: true }), /COLLECTION_PIN_INTACT_CHECK_THREW/);
      assert.equal(fs.existsSync(s.w.absPath), true);
      assert.equal(s.w.getStats().disposed, false);
      assert.equal(s.w.getStats().rawDeleted, false);
    } finally {
      s.pin.dropParentHandleForCleanup();
      fs.rmSync(s.dir, { recursive: true, force: true });
    }
  }

  // Phase 1B vs Phase 2 observable convergence: identical POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED + EBUSY lock survives
  const s1b = runScenario('p1b', { killHelperRightBeforeUnlink: true, tamperDuringUnlink: true });
  const s2 = runScenario('p2', { killHelperRightAfterUnlink: true });
  try {
    assert.throws(() => s1b.w.disposeAfterVerifiedCommit({ collectionPath: s1b.col.absPath, expectedCollectionSha256: s1b.col.sha256, allowSyntheticPinForTestOnly: true }), /COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK/);
    assert.throws(() => s2.w.disposeAfterVerifiedCommit({ collectionPath: s2.col.absPath, expectedCollectionSha256: s2.col.sha256, allowSyntheticPinForTestOnly: true }), /COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK/);
    assert.equal(s1b.w.getStats().cleanupOutcome, 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED');
    assert.equal(s2.w.getStats().cleanupOutcome, 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED');
    assert.equal(s1b.w.getStats().manualAuditRequired, true);
    assert.equal(s2.w.getStats().manualAuditRequired, true);
    assert.equal(s1b.pin.isParentHandleHeld(), true);
    assert.throws(() => s1b.pin.attemptColUnlink(s1b.col.absPath), /EBUSY/);
    assert.throws(() => s1b.pin.attemptColRename(s1b.col.absPath), /EBUSY/);
    assert.throws(() => s1b.pin.attemptColWrite(s1b.col.absPath), /EBUSY/);
  } finally {
    s1b.pin.dropParentHandleForCleanup();
    s2.pin.dropParentHandleForCleanup();
    fs.rmSync(s1b.dir, { recursive: true, force: true });
    fs.rmSync(s2.dir, { recursive: true, force: true });
  }

  // Phase 3: pin.release() throw is NOT swallowed -> force-kills helper, sets pinReleaseFailed, retains study.lock.json in runner
  const dirRel = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a08-rel-'));
  try {
    const pinRel = makeFakePinTransport({ studyDir: dirRel, fsOps: fs, opts: { releaseMode: 'THROW' } });
    const bridgeRel = createWindowsPinBridge({ studyDir: dirRel, transport: pinRel.transport, fsOps: pinRel.wrappedFs, syntheticTestOnly: true });
    const storeRel = createConfirmatoryStore({ studyDir: dirRel, allowCreate: true, fsOps: pinRel.wrappedFs, collectionPinProvider: bridgeRel });
    const clk = makeControllableClock(1000);
    const runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: makeReceipt(['fit-1']),
      store: storeRel,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        const w = storeRel.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        w.writeRow(r0);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
          workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
          rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
          stdoutWriter: w,
        };
      },
      clock: clk,
      invocationId: 'inv-s2a08-rel-0001',
      isDryRunForTestOnly: true,
    });
    assert.equal(runRes.status, 'FAILED', String(runRes.error));
    assert.equal(runRes.eligibleForContinuation, false);
    assert.equal(runRes.studyLockRetained, true);
    assert.equal(fs.existsSync(path.join(dirRel, 'study.lock.json')), true);
    assert.equal(pinRel.wasForceKilled(), true);
  } finally {
    fs.rmSync(dirRel, { recursive: true, force: true });
  }

  // Clean release drops parent handle & returns DISPOSED_VERIFIED_CLEAN
  {
    const s = runScenario('ok', {});
    try {
      const disp = s.w.disposeAfterVerifiedCommit({ collectionPath: s.col.absPath, expectedCollectionSha256: s.col.sha256, allowSyntheticPinForTestOnly: true });
      assert.equal(disp.disposed, true);
      assert.equal(disp.cleanupOutcome, 'DISPOSED_VERIFIED_CLEAN');
      assert.equal(s.pin.isParentHandleHeld(), false);
    } finally {
      fs.rmSync(s.dir, { recursive: true, force: true });
    }
  }
});

// ===========================================================================
// S2A-09: Static contract audit of C# native source candidates (zero compilation)
// ===========================================================================
test('S2A-09: C# V6WatchdogBroker and Win32CollectionPinHelper satisfy Design R10 constants and C# 5 dialect rules', () => {
  const brokerCs = fs.readFileSync(path.join(R13_DIR, 'native/V6WatchdogBroker.cs'), 'utf8');
  const pinCs = fs.readFileSync(path.join(R13_DIR, 'native/Win32CollectionPinHelper.cs'), 'utf8');

  // Broker checks
  assert.ok(brokerCs.includes(`"${QUALIFIED_V6_DLL_SHA256}"`));
  assert.ok(brokerCs.includes('0x2308U'));
  assert.ok(brokerCs.includes('268435456UL'));
  assert.ok(brokerCs.includes('201326592UL'));
  assert.ok(brokerCs.includes('ChildMaxOldSpaceMiB = 128'));
  assert.ok(brokerCs.includes('MaxResultFrameBytes = 2097152'));
  assert.ok(brokerCs.includes('CloseVerified'));
  assert.ok(brokerCs.includes('\\"closedNativeHandles\\":false,\\"deletedTempDir\\":false'));
  assert.ok(brokerCs.includes('\\"nodeSha256\\":'));
  assert.ok(brokerCs.includes('\\"powerHelperSha256\\":'));
  assert.ok(brokerCs.includes('\\"shutdown_ack\\"'));
  assert.ok(brokerCs.includes('!session.ShutdownRequested'));
  assert.ok(brokerCs.includes(`ContractVersion = "${WINDOWS_BROKER_CONTRACT.contractVersion}"`), 'broker ContractVersion mismatch');
  assert.ok(!brokerCs.includes('HashSet<'), 'HashSet<T> requires System.Core.dll (forbidden under /nostdlib+)');
  assert.ok(brokerCs.includes('Dictionary<string, bool>'));
  assert.ok(brokerCs.includes('Math.Min(chunk.Length, sentinelSize - total)'));
  assert.ok(brokerCs.includes('if (terminated && hasExited && !stdioClosed)'));

  // Pin helper checks
  assert.ok(pinCs.includes('GENERIC_READ = 0x80000000U'));
  assert.ok(pinCs.includes('FILE_SHARE_READ = 0x00000001U'));
  assert.ok(!/FILE_SHARE_WRITE\s*=/.test(pinCs));
  assert.ok(!/FILE_SHARE_DELETE\s*=/.test(pinCs));
  assert.ok(pinCs.includes('DUPLICATE_SAME_ACCESS = 0x00000002U'));
  assert.ok(pinCs.includes('DUPLICATE_CLOSE_SOURCE = 0x00000001U'));
  assert.ok(pinCs.includes('SelfDestructWatchdogMs = 30000'));
  assert.ok(pinCs.includes('GetFileInformationByHandle'));
  assert.ok(pinCs.includes('GetFinalPathNameByHandleW'));
  assert.ok(pinCs.includes('PIN_ID_MISMATCH'));
  assert.ok(pinCs.includes('helperHandleClosed'));
  assert.ok(pinCs.includes('bool dupClosed = false;'));
  assert.ok(pinCs.includes('bool pinClosed = false;'));
  assert.ok(pinCs.includes('duplicatedIntoParent'));
  assert.ok(pinCs.includes('handleStateUncertain'));
  assert.ok(pinCs.includes('bool parentClosed = !duplicatedIntoParent;'));
  assert.ok(pinCs.includes('\\"handleStateUncertain\\":false'));
  assert.ok(pinCs.includes('\\"handleStateUncertain\\":true'));
  assert.ok(pinCs.includes('\\"duplicatedIntoParent\\":true,\\"handleStateUncertain\\":false'));
  assert.ok(pinCs.includes('!session.ShouldExit'));
  assert.ok(/lock \(gate\)\s*\{\s*if \(hPin != IntPtr\.Zero\)\s*\{\s*return/.test(pinCs), 'PIN_ALREADY_ACTIVE must return before try block');
  assert.ok(pinCs.includes('String.Equals(raw, "null", StringComparison.Ordinal) ? null : raw'), 'ReadField must convert unquoted JSON null');

  // C# 5 / .NET 4.0 dialect check (no C# 6+ string interpolation or nameof)
  for (const [name, src] of [['V6WatchdogBroker.cs', brokerCs], ['Win32CollectionPinHelper.cs', pinCs]]) {
    const codeOnly = src.replace(/\/\/[^\n]*/g, '');
    assert.ok(!codeOnly.includes('$"'), `${name}: C#6 string interpolation forbidden`);
    assert.ok(!/\bnameof\s*\(/.test(codeOnly), `${name}: C#6 nameof forbidden`);
    assert.ok(!/\bout\s+var\b/.test(codeOnly), `${name}: C#7 out var forbidden`);
  }
});

// ===========================================================================
// S2A-10: End-to-end runWindowsSupervisedOfflineSlot (live blocked + synthetic timeout)
// ===========================================================================
test('S2A-10: runWindowsSupervisedOfflineSlot blocks live mode and enforces R10 watchdog over offline steps', async () => {
  const ctx = getFixture();
  const studyDir = ctx.clone('s2a10');
  const pin = createSyntheticProtectedPinFixture({ studyDir });
  const store = createConfirmatoryStore({ studyDir, allowCreate: false, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
  const clock = makeControllableClock(0);
  const fitIndex = Object.fromEntries([...ctx.fitsMap].map(([k, v]) => [k, v.fitHash]));
  const baseOpts = {
    slotId: 'offline-1',
    offlinePlan: ctx.offlinePlan,
    expectedOfflinePlan: ctx.offlinePlan,
    lockedFitC: ctx.ablC.fit4x,
    lockedFitV: ctx.ablV.fit4x,
    ablationFitHashes: ctx.ablationFitHashes,
    packetSha256: PACKET_SHA,
    receipt: ctx.receipt,
    continuationReceipt: makeCont('heldout-3', 'offline-1', ctx.h3),
    priorBatchEvidence: priorEv('heldout-3', ctx.h3),
    store,
    clock,
    invocationId: 'inv-s2a10-off1-0001',
    isDryRunForTestOnly: true,
  };

  // Live mode blocked unconditionally in Stage 2A
  await assert.rejects(
    () => runWindowsSupervisedOfflineSlot({ ...baseOpts, isDryRunForTestOnly: false, port: {}, scheduler: makeFakeScheduler() }),
    /LIVE_WIN32_BROKER_UNQUALIFIED/
  );

  // Synthetic timeout through R10 broker port retains admitted marker and blocks continuation
  const bt = makeBrokerTransport();
  const port = createWindowsV6BrokerPort({
    transport: bt.transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile(),
    getFitBinding: () => ({ fitHashesByTierFamily: fitIndex }),
    syntheticTestOnly: true,
  });
  const sched = makeFakeScheduler();
  const task = runWindowsSupervisedOfflineSlot({ ...baseOpts, port, scheduler: sched });
  await flush();
  assert.equal(bt.getResumeCalls(), 1);
  clock.setMs(45000);
  sched.active()[0].cb();
  const rec = await task;
  assert.equal(rec.attemptConsumed, true);
  assert.equal(rec.eligibleForContinuation, false);
  assert.match(rec.error, /ENGINE_WALL_EXCEEDED/);
  assert.equal(bt.getTerminateCalls(), 1);
  assert.equal(bt.getShutdownCalls(), 0);
  assert.equal(bt.getKillCalls(), 1);
  assert.equal(fs.readdirSync(path.join(studyDir, 'admitted')).length, 1);
});

// ===========================================================================
// S2A-11: Finding 1 — strict 5-limit readback & peak-memory snapshot validation (no defaults)
// ===========================================================================
test('S2A-11: rejects omitted/partial limits before resume and rejects missing/nonnumeric/false peak commit', async () => {
  assert.equal(validateV6LimitsStrict(FULL_V6_LIMITS), true);
  assert.equal(validateV6LimitsStrict(undefined), false);
  assert.equal(validateV6LimitsStrict(null), false);
  assert.equal(validateV6LimitsStrict({ flags: FULL_V6_LIMITS.flags }), false);
  assert.equal(validatePeakCommitSnapshot({ peakJobCommitBytes: 150 * 1024 * 1024, peakCommitOk: true }), true);
  assert.equal(validatePeakCommitSnapshot({ peakJobCommitBytes: 150 * 1024 * 1024, peakCommitOk: false }), false);
  assert.equal(validatePeakCommitSnapshot({ peakJobCommitBytes: 'bad', peakCommitOk: true }), false);
  assert.equal(validatePeakCommitSnapshot({ peakCommitOk: true }), false);

  for (const [label, readyMut] of [
    ['omitted', base => { const c = { ...base }; delete c.limits; return c; }],
    ['null', base => ({ ...base, limits: null })],
    ['partial', base => ({ ...base, limits: { flags: FULL_V6_LIMITS.flags, killOnJobClose: true } })],
  ]) {
    const bt = makeBrokerTransport({ onOpen: token => readyMut({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }) });
    const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const tok = `tok-s2a11-lim-${label}`;
    let settled = false;
    const p = observeWindowsBrokerRole({
      port: pt, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000),
      request: { token: tok }, allowSyntheticForTestOnly: true,
    }).then(r => { settled = true; return r; });
    await flush();
    if (!settled && bt.getReceive()) bt.getReceive()(VALID_EXIT(tok));
    const res = await p;
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, 'JOB_LIMITS_INVALID', label);
    assert.equal(res.eligibleForContinuation, false, label);
    assert.equal(bt.getResumeCalls(), 0, label);
    assert.equal(bt.getTerminateCalls(), 1, label);
    assert.equal(res.studyLockRetained, true, label);
  }

  // Defense-in-depth: parent-watchdog.mjs independently rejects peakCommitOk:false even if broker adapter is bypassed
  {
    let recv = null;
    let alive = true;
    const rawPort = {
      syntheticOnly: true,
      verify: async () => true,
      openSuspended: async ({ token }) => ({
        assignedBeforeResume: true,
        killOnClose: true,
        token,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        limits: { ...FULL_V6_LIMITS },
        resume: async r => { recv = r; return true; },
        terminateTree: () => true,
        snapshot: async () => ({
          hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [],
          jobEmptyVerified: true, tempRemoved: true, peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: false,
        }),
        release: async () => { alive = false; return { released: true, closedNativeHandles: false, deletedTempDir: false }; },
      }),
      isBrokerAlive: () => alive,
      killBroker: () => { alive = false; return true; },
    };
    const pRaw = observeWindowsBrokerRole({
      port: rawPort, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000),
      request: { token: 'tok-s2a11-raw-pk' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    recv(VALID_EXIT('tok-s2a11-raw-pk'));
    const rRaw = await pRaw;
    assert.equal(rRaw.ok, false);
    assert.equal(rRaw.reason, 'CLEANUP_PEAK_COMMIT_INVALID');
    assert.equal(rRaw.studyLockRetained, true);
  }

  for (const [label, snap] of [
    ['missing', { peakJobCommitBytes: undefined, peakCommitOk: true }],
    ['nan', { peakJobCommitBytes: Number.NaN, peakCommitOk: true }],
    ['string', { peakJobCommitBytes: '1024', peakCommitOk: true }],
    ['negative', { peakJobCommitBytes: -1, peakCommitOk: true }],
    ['overCap', { peakJobCommitBytes: 201326593, peakCommitOk: true }],
    ['flagFalse', { peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: false }],
    ['flagMissing', { peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: undefined }],
  ]) {
    const bt = makeBrokerTransport({ snapshot: snap });
    const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const p = observeWindowsBrokerRole({
      port: pt, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000),
      request: { token: `tok-s2a11-pk-${label}` }, allowSyntheticForTestOnly: true,
    });
    await flush();
    bt.getReceive()(VALID_EXIT(`tok-s2a11-pk-${label}`));
    const res = await p;
    assert.equal(res.ok, false, label);
    assert.equal(res.eligibleForContinuation, false, label);
    assert.equal(res.studyLockRetained, true, label);
  }
});

// ===========================================================================
// S2A-12: Finding 2 — strict remote verifyBindings validation at PRE_LAUNCH and POST_CLEANUP
// ===========================================================================
test('S2A-12: rejects absent, undefined, bare boolean, verified:false, wrong token, or hash mismatch at PRE_LAUNCH and POST_CLEANUP', async () => {
  const badCases = [
    ['absent', { includeVerify: false }],
    ['undefined', { verifyBindings: () => undefined }],
    ['bareTrue', { verifyBindings: () => true }],
    ['verifiedFalseObj', { verifyBindings: (_n, _c, ok) => ({ ...ok, verified: false }) }],
    ['verifiedFalseNdjson', { verifyBindings: (_n, _c, ok) => JSON.stringify({ ...ok, verified: false }) }],
    ['wrongToken', { verifyBindings: (_n, _c, ok) => ({ ...ok, token: 'other-tok' }) }],
    ['wrongDll', { verifyBindings: (_n, _c, ok) => ({ ...ok, dllSha256: '0'.repeat(64) }) }],
    ['wrongNode', { verifyBindings: (_n, _c, ok) => ({ ...ok, nodeSha256: '0'.repeat(64) }) }],
    ['wrongPower', { verifyBindings: (_n, _c, ok) => ({ ...ok, powerHelperSha256: '0'.repeat(64) }) }],
  ];

  // PRE_LAUNCH rejection (0 resumes)
  for (const [label, opts] of badCases) {
    const bt = makeBrokerTransport(opts);
    const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const tok = `tok-s2a12-pre-${label}`;
    let settled = false;
    const p = observeWindowsBrokerRole({
      port: pt, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000),
      request: { token: tok }, allowSyntheticForTestOnly: true,
    }).then(r => { settled = true; return r; });
    await flush();
    if (!settled && bt.getReceive()) bt.getReceive()(VALID_EXIT(tok));
    const res = await p;
    assert.equal(res.ok, false, `pre:${label}`);
    assert.equal(res.reason, 'BINDING_UNVERIFIED', `pre:${label}`);
    assert.equal(bt.getResumeCalls(), 0, `pre:${label}`);
    assert.equal(res.studyLockRetained, true, `pre:${label}`);
  }

  // POST_CLEANUP rejection (valid PRE_LAUNCH, bad POST_CLEANUP)
  for (const [label, opts] of badCases.filter(([l]) => l !== 'absent')) {
    let n = 0;
    const bt = makeBrokerTransport({
      verifyBindings: (_cnt, ctx, okReply) => (++n === 1 ? okReply : opts.verifyBindings(n, ctx, okReply)),
    });
    const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const p = observeWindowsBrokerRole({
      port: pt, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000),
      request: { token: `tok-s2a12-post-${label}` }, allowSyntheticForTestOnly: true,
    });
    await flush();
    bt.getReceive()(VALID_EXIT(`tok-s2a12-post-${label}`));
    const res = await p;
    assert.equal(res.ok, false, `post:${label}`);
    assert.equal(res.reason, 'FINAL_BINDING_FAILED', `post:${label}`);
    assert.equal(res.eligibleForContinuation, false, `post:${label}`);
    assert.equal(res.studyLockRetained, true, `post:${label}`);
  }
});

// ===========================================================================
// S2A-13: Finding 3 — raw C# NDJSON pin replies: pinId/identity match & dual-handle release proof
// ===========================================================================
test('S2A-13: pin bridge matches check/release to acquired pin and fails closed retaining study lock on unverified dual-handle close', () => {
  const r0 = makeRow(0);
  const runBadPin = (tag, checkMut, releaseMut) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-s2a13-${tag}-`));
    const colPath = path.join(dir, 'col.json');
    fs.writeFileSync(colPath, '{"rows":[]}', 'utf8');
    const st = fs.lstatSync(colPath, { bigint: true });
    let forceKilled = false;
    const bridge = createWindowsPinBridge({
      studyDir: dir,
      syntheticTestOnly: true,
      transport: {
        forceKill() { forceKilled = true; },
        sendSync(msg) {
          if (msg.cmd === 'acquire') {
            return JSON.stringify({
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              contractVersion: WIN32_PIN_CONTRACT.contractVersion,
              pinId: 'pin-expected-01', canonicalPath: path.resolve(colPath),
              hParentPin: 4242, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            });
          }
          if (msg.cmd === 'check') {
            const base = {
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              pinId: 'pin-expected-01', canonicalPath: path.resolve(colPath),
              dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            };
            return JSON.stringify(checkMut ? checkMut(base) : base);
          }
          if (msg.cmd === 'release') {
            const base = { ok: true, released: true, pinId: 'pin-expected-01', parentHandleClosed: true, helperHandleClosed: true };
            return JSON.stringify(releaseMut ? releaseMut(base) : base);
          }
          throw new Error(`UNKNOWN:${msg.cmd}`);
        },
      },
    });
    return { dir, colPath, bridge, wasForceKilled: () => forceKilled };
  };

  // Mismatched check replies fail closed
  for (const [label, mut] of [
    ['pinId', b => ({ ...b, pinId: 'pin-OTHER' })],
    ['dev', b => ({ ...b, dev: '999999999' })],
    ['ino', b => ({ ...b, ino: '888888888' })],
    ['size', b => ({ ...b, size: '99999' })],
    ['path', b => ({ ...b, canonicalPath: path.join(os.tmpdir(), 'other.json') })],
  ]) {
    const s = runBadPin(`chk-${label}`, mut, null);
    try {
      const p = s.bridge.acquireReadPin(s.colPath);
      const chk = p.assertPinIntact();
      assert.equal(chk.intact, false, label);
      assert.equal(chk.status, 'PIN_CHECK_IDENTITY_MISMATCH', label);
      p.release();
    } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
  }

  // Unverified release replies throw
  for (const [label, mut] of [
    ['missingParent', b => { const c = { ...b }; delete c.parentHandleClosed; return c; }],
    ['falseParent', b => ({ ...b, parentHandleClosed: false })],
    ['missingHelper', b => { const c = { ...b }; delete c.helperHandleClosed; return c; }],
    ['falseHelper', b => ({ ...b, helperHandleClosed: false })],
    ['wrongPinId', b => ({ ...b, pinId: 'pin-WRONG' })],
  ]) {
    const s = runBadPin(`rel-${label}`, null, mut);
    try {
      const p = s.bridge.acquireReadPin(s.colPath);
      assert.throws(() => p.release(), /PIN_RELEASE_HANDLES_UNVERIFIED/, label);
    } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
  }

  // Full runner proof: missing parentHandleClosed retains study.lock.json and marks manualAuditRequired
  const dirRun = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a13-run-'));
  try {
    let forceKilled = false;
    const bridgeRun = createWindowsPinBridge({
      studyDir: dirRun,
      syntheticTestOnly: true,
      transport: {
        forceKill() { forceKilled = true; },
        sendSync(msg) {
          if (msg.cmd === 'acquire') {
            const st = fs.lstatSync(msg.path, { bigint: true });
            return JSON.stringify({
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              contractVersion: WIN32_PIN_CONTRACT.contractVersion,
              pinId: 'pin-run-01', canonicalPath: path.resolve(msg.path),
              hParentPin: 7777, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            });
          }
          if (msg.cmd === 'check') {
            const st = fs.lstatSync(msg.path ?? path.join(dirRun, 'captures', 'fit_C_1.json'), { bigint: true });
            return JSON.stringify({
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              pinId: 'pin-run-01', canonicalPath: path.resolve(path.join(dirRun, 'captures', 'fit_C_1.json')),
              dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            });
          }
          if (msg.cmd === 'release') {
            return JSON.stringify({ ok: true, released: true, pinId: 'pin-run-01', parentHandleClosed: false, helperHandleClosed: true });
          }
          throw new Error(`UNKNOWN:${msg.cmd}`);
        },
      },
    });
    const storeRun = createConfirmatoryStore({ studyDir: dirRun, allowCreate: true, fsOps: fs, collectionPinProvider: bridgeRun });
    const runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: makeReceipt(['fit-1']),
      store: storeRun,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        const w = storeRun.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        w.writeRow(r0);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
          workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
          rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
          stdoutWriter: w,
        };
      },
      clock: makeControllableClock(1000),
      invocationId: 'inv-s2a13-rel-0001',
      isDryRunForTestOnly: true,
    });
    assert.equal(runRes.status, 'FAILED');
    assert.equal(runRes.eligibleForContinuation, false);
    assert.equal(runRes.studyLockRetained, true);
    assert.equal(fs.existsSync(path.join(dirRun, 'study.lock.json')), true);
    assert.equal(runRes.failedUnitCleanup.pinReleaseFailed, true);
    assert.equal(runRes.failedUnitCleanup.manualAuditRequired, true);
    assert.equal(forceKilled, true);
  } finally {
    fs.rmSync(dirRun, { recursive: true, force: true });
  }
});

// ===========================================================================
// S2A-14: Finding 4 — full C# V6WatchdogBroker NDJSON wire flow, event:"exit" translation & post-release shutdown
// ===========================================================================
test('S2A-14: translates C# event:"exit" NDJSON frames and verifies clean broker exit via shutdown after release', async () => {
  const translated = translateBrokerEventForWatchdog(JSON.stringify({
    event: 'exit', token: 'tok-tr', exitCode: 0, signal: null, timedOut: false, terminationError: 0, frame: '{"status":"SUCCESS"}',
  }));
  assert.equal(translated.kind, 'exit');
  assert.equal(translated.token, 'tok-tr');
  assert.throws(
    () => translateBrokerEventForWatchdog({ event: 'exit', kind: 'progress', token: 'tok-tr' }),
    /BROKER_EVENT_KIND_CONFLICT/
  );

  function makeWireTransport({ refuseShutdownExit = false } = {}) {
    let alive = true;
    let shutdownSent = 0;
    let killCalls = 0;
    let recv = null;
    const wire = {
      send: () => {},
      verifyBindings: async ({ token }) => JSON.stringify({
        event: 'verify_bindings_result', token, verified: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256,
      }),
      openSuspended: async ({ token }) => JSON.stringify({
        event: 'suspended_ready', token, assignedBeforeResume: true, killOnClose: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS },
      }),
      resume: async (token, r) => {
        recv = r;
        return JSON.stringify({ event: 'resume_ack', token, resumed: true });
      },
      terminateTree: async token => JSON.stringify({ event: 'terminate_ack', token, requested: true }),
      snapshot: async token => JSON.stringify({
        event: 'snapshot_result', token, hasExited: true, stdioClosed: true, nativeHandlesClosed: true,
        active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024,
        peakCommitOk: true, tempRemoved: true, sessionReleased: false,
      }),
      release: async token => JSON.stringify({
        event: 'release_ack', token, released: true, closedNativeHandles: false, deletedTempDir: false,
      }),
      shutdown: async token => {
        shutdownSent += 1;
        if (!refuseShutdownExit) alive = false;
        return JSON.stringify({ event: 'shutdown_ack', token, exiting: true });
      },
      isBrokerAlive: () => alive,
      killBroker: () => { killCalls += 1; alive = false; return true; },
    };
    return { wire, getRecv: () => recv, getShutdownSent: () => shutdownSent, getKillCalls: () => killCalls };
  }

  // (a) Valid C# event:"exit" NDJSON string succeeds and exits cleanly via shutdown after release+F1
  const okW = makeWireTransport();
  const okP = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: okW.wire, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-wire-ok' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  okW.getRecv()(JSON.stringify({
    event: 'exit', token: 'tok-wire-ok', exitCode: 0, signal: null, timedOut: false, terminationError: 0, frame: '{"status":"SUCCESS"}',
  }));
  const okRes = await okP;
  assert.equal(okRes.ok, true);
  assert.equal(okRes.eligibleForContinuation, true);
  assert.equal(okRes.brokerTerminationVerified, true);
  assert.equal(okRes.brokerKillRequested, false);
  assert.equal(okRes.studyLockRetained, false);
  assert.equal(okW.getShutdownSent(), 1);
  assert.equal(okW.getKillCalls(), 0);
  assert.ok(okRes.trace.includes('F1_BROKER_SHUTDOWN'));

  // (b) Duplicate C# event:"exit" fails closed
  const dupW = makeWireTransport();
  const dupP = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: dupW.wire, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-wire-dup' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  const exitLine = JSON.stringify({ event: 'exit', token: 'tok-wire-dup', exitCode: 0, signal: null, timedOut: false, terminationError: 0, frame: '{"status":"SUCCESS"}' });
  dupW.getRecv()(exitLine);
  dupW.getRecv()(exitLine);
  const dupRes = await dupP;
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.reason, 'DUPLICATE_WORKER_EXIT');
  assert.equal(dupRes.studyLockRetained, true);

  // (c) C# frameError:"FRAME_OVERSIZE" fails closed
  const ovW = makeWireTransport();
  const ovP = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: ovW.wire, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-wire-ov' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  ovW.getRecv()(JSON.stringify({ event: 'exit', token: 'tok-wire-ov', exitCode: 0, signal: null, timedOut: false, terminationError: 0, frame: null, frameError: 'FRAME_OVERSIZE' }));
  const ovRes = await ovP;
  assert.equal(ovRes.ok, false);
  assert.equal(ovRes.reason, 'WORKER_FRAME_INVALID');
  assert.equal(ovRes.studyLockRetained, true);

  // (d) Broker refusing to exit after release+shutdown hits F1 deadline and fails with BROKER_STILL_ALIVE_AFTER_RELEASE
  const hangW = makeWireTransport({ refuseShutdownExit: true });
  const schedH = makeFakeScheduler();
  const clockH = makeFakeClock(1000);
  const hangP = observeWindowsBrokerRole({
    port: createWindowsV6BrokerPort({ transport: hangW.wire, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
    scheduler: schedH, clock: clockH, request: { token: 'tok-wire-hang' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  hangW.getRecv()(JSON.stringify({ event: 'exit', token: 'tok-wire-hang', exitCode: 0, signal: null, timedOut: false, terminationError: 0, frame: '{"status":"SUCCESS"}' }));
  await flush();
  assert.equal(schedH.active().length, 1);
  clockH.set(schedH.active()[0].deadline);
  schedH.active()[0].cb();
  const hangRes = await hangP;
  assert.equal(hangRes.ok, false);
  assert.equal(hangRes.reason, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
  assert.equal(hangW.getKillCalls(), 1);
  assert.equal(hangRes.studyLockRetained, true);
  assert.equal(schedH.active().length, 0);
});

// ===========================================================================
// S2A-15: R1.3.1 Finding 1 — delayed broker shutdown exit & F1 deadline cancellation
// ===========================================================================
test('S2A-15: waits for delayed broker exit within F1 deadline and cancels cleanly if broker never exits', async () => {
  function makeDelayedShutdownTransport({ delayTurns = 0, waitForExit = null, aliveAfterWait = false } = {}) {
    let alive = true;
    let killCalls = 0;
    let recv = null;
    const t = {
      send: () => {},
      verifyBindings: async ({ token }) => JSON.stringify({
        event: 'verify_bindings_result', token, verified: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256,
      }),
      openSuspended: async ({ token }) => JSON.stringify({
        event: 'suspended_ready', token, assignedBeforeResume: true, killOnClose: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS },
      }),
      resume: async (token, r) => { recv = r; return JSON.stringify({ event: 'resume_ack', token, resumed: true }); },
      terminateTree: async token => JSON.stringify({ event: 'terminate_ack', token, requested: true }),
      snapshot: async token => JSON.stringify({
        event: 'snapshot_result', token, hasExited: true, stdioClosed: true, nativeHandlesClosed: true,
        active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024,
        peakCommitOk: true, tempRemoved: true, sessionReleased: false,
      }),
      release: async token => JSON.stringify({
        event: 'release_ack', token, released: true, closedNativeHandles: false, deletedTempDir: false,
      }),
      shutdown: async token => {
        if (delayTurns > 0) {
          let rem = delayTurns;
          const step = () => { if (--rem <= 0) alive = false; else setImmediate(step); };
          setImmediate(step);
        }
        return JSON.stringify({ event: 'shutdown_ack', token, exiting: true });
      },
      isBrokerAlive: () => alive,
      killBroker: () => { killCalls += 1; alive = false; return true; },
    };
    if (typeof waitForExit === 'function') {
      t.waitForExit = async ctx => {
        const out = await waitForExit(ctx, () => { alive = false; });
        if (!aliveAfterWait && out !== 'KEEP_ALIVE') alive = false;
        return out;
      };
    }
    return { t, getRecv: () => recv, getKillCalls: () => killCalls };
  }

  // (a) Broker exits 1 setImmediate turn after shutdown_ack (no waitForExit) -> clean pass, 0 kills
  {
    const d = makeDelayedShutdownTransport({ delayTurns: 1 });
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: d.t, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-s2a15-a' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    d.getRecv()(VALID_EXIT('tok-s2a15-a'));
    const res = await p;
    assert.equal(res.ok, true);
    assert.equal(res.eligibleForContinuation, true);
    assert.equal(res.brokerTerminationVerified, true);
    assert.equal(res.brokerKillRequested, false);
    assert.equal(d.getKillCalls(), 0);
    assert.equal(res.studyLockRetained, false);
  }

  // (b) Broker exits asynchronously via waitForExit before finalVerifyEnd -> clean pass, 0 kills
  {
    let finishExit;
    const d = makeDelayedShutdownTransport({ waitForExit: () => new Promise(r => { finishExit = r; }) });
    const sched = makeFakeScheduler();
    const clock = makeFakeClock(1000);
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: d.t, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: sched, clock, request: { token: 'tok-s2a15-b' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    d.getRecv()(VALID_EXIT('tok-s2a15-b'));
    await flush();
    clock.set(5000);
    finishExit(true);
    const res = await p;
    assert.equal(res.ok, true);
    assert.equal(res.brokerKillRequested, false);
    assert.equal(d.getKillCalls(), 0);
    assert.equal(res.studyLockRetained, false);
  }

  // (c) waitForExit resolves AFTER finalVerifyEnd -> FINAL_BINDING_DEADLINE_EXCEEDED, killCalls=1
  {
    let finishExit;
    const d = makeDelayedShutdownTransport({ waitForExit: () => new Promise(r => { finishExit = r; }) });
    const sched = makeFakeScheduler();
    const clock = makeFakeClock(1000);
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: d.t, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: sched, clock, request: { token: 'tok-s2a15-c' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    d.getRecv()(VALID_EXIT('tok-s2a15-c'));
    await flush();
    clock.set(sched.active()[0].deadline + 1);
    finishExit(true);
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'FINAL_BINDING_DEADLINE_EXCEEDED');
    assert.equal(d.getKillCalls(), 0);
    assert.equal(res.studyLockRetained, true);
  }

  // (d) Broker never exits (pending waitForExit) -> F1 timer cancels waiter, kills broker, 0 active timers, 0 unhandled
  await withUnhandledGuard(async unhandled => {
    const d = makeDelayedShutdownTransport({ waitForExit: () => new Promise(() => {}) });
    const sched = makeFakeScheduler();
    const clock = makeFakeClock(1000);
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: d.t, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: sched, clock, request: { token: 'tok-s2a15-d' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    d.getRecv()(VALID_EXIT('tok-s2a15-d'));
    await flush();
    assert.equal(sched.active().length, 1);
    clock.set(sched.active()[0].deadline);
    sched.active()[0].cb();
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
    assert.equal(d.getKillCalls(), 1);
    assert.equal(res.studyLockRetained, true);
    assert.equal(sched.active().length, 0);
    assert.ok(res.trace.includes('F1_SHUTDOWN_EXIT_DEADLINE_EXCEEDED'));
    assert.equal(unhandled.length, 0);

    // Direct check that disarm() actually invokes registered shutdown cancel callbacks
    let cancelInvoked = false;
    let recvC = null;
    let aliveC = true;
    const rawC = {
      syntheticOnly: true,
      verify: async () => true,
      openSuspended: async ({ token }) => ({
        assignedBeforeResume: true, killOnClose: true, token,
        dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS },
        resume: async r => { recvC = r; return true; },
        terminateTree: () => true,
        snapshot: async () => ({
          hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [],
          jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024, peakCommitOk: true, tempRemoved: true,
        }),
        release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
      }),
      shutdownBroker: ({ registerCancel }) => new Promise(resolve => {
        registerCancel(() => {
          cancelInvoked = true;
          resolve({ ok: false, ackOk: true, exited: false, cancelled: true, liveness: 'ALIVE' });
        });
      }),
      isBrokerAlive: () => aliveC,
      killBroker: () => { aliveC = false; return true; },
    };
    const schedC = makeFakeScheduler();
    const clockC = makeFakeClock(1000);
    const pC = observeWindowsBrokerRole({
      port: rawC, scheduler: schedC, clock: clockC, request: { token: 'tok-s2a15-cancel' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    recvC(VALID_EXIT('tok-s2a15-cancel'));
    await flush();
    clockC.set(schedC.active()[0].deadline);
    schedC.active()[0].cb();
    const resC = await pC;
    assert.equal(resC.ok, false);
    assert.equal(cancelInvoked, true);
  });

  // (e) waitForExit resolves while isBrokerAlive() is STILL true -> adapter AND watchdog both reject
  {
    const d = makeDelayedShutdownTransport({ waitForExit: async () => 'KEEP_ALIVE', aliveAfterWait: true });
    const directPort = createWindowsV6BrokerPort({ transport: d.t, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const directShut = await directPort.shutdownBroker({ token: 'tok-s2a15-e-direct' });
    assert.equal(directShut.ok, false);
    assert.equal(directShut.exited, false);
    assert.equal(directShut.liveness, 'ALIVE');

    const d2 = makeDelayedShutdownTransport({ waitForExit: async () => 'KEEP_ALIVE', aliveAfterWait: true });
    const p = observeWindowsBrokerRole({
      port: createWindowsV6BrokerPort({ transport: d2.t, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() }),
      scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-s2a15-e' }, allowSyntheticForTestOnly: true,
    });
    await flush();
    d2.getRecv()(VALID_EXIT('tok-s2a15-e'));
    const res = await p;
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
    assert.equal(d2.getKillCalls(), 1);
    assert.equal(res.studyLockRetained, true);
  }
});

// ===========================================================================
// S2A-16: R1.3.1 Finding 2 — failed/timed-out pin acquisition recovery & lock retention
// ===========================================================================
test('S2A-16: recovers duplicated handle on failed acquire and retains study lock for review when handle closure is uncertain', () => {
  const r0 = makeRow(0);
  const runBatchWithBridge = (tag, transport) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-s2a16-${tag}-`));
    const bridge = createWindowsPinBridge({ studyDir: dir, syntheticTestOnly: true, transport });
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: fs, collectionPinProvider: bridge });
    const runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: makeReceipt(['fit-1']),
      store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        w.writeRow(r0);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
          workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
          rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
          stdoutWriter: w,
        };
      },
      clock: makeControllableClock(1000),
      invocationId: `inv-s2a16-${tag}-001`,
      isDryRunForTestOnly: true,
    });
    return { dir, runRes, lockExists: fs.existsSync(path.join(dir, 'study.lock.json')) };
  };

  // (a) Identity mismatch after DuplicateHandle + clean verified recovery release
  {
    let releaseCalls = 0;
    let parentHeld = false;
    let forceKilled = false;
    const { dir, runRes, lockExists } = runBatchWithBridge('clean', {
      forceKill() { forceKilled = true; },
      sendSync(msg) {
        if (msg.cmd === 'acquire') {
          const st = fs.lstatSync(msg.path, { bigint: true });
          parentHeld = true;
          return JSON.stringify({
            ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
            contractVersion: WIN32_PIN_CONTRACT.contractVersion,
            pinId: 'pin-s2a16-clean', canonicalPath: path.resolve(msg.path),
            hParentPin: 5555, dev: '999999999', ino: String(st.ino), size: String(st.size),
            released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
          });
        }
        if (msg.cmd === 'release') {
          releaseCalls += 1;
          parentHeld = false;
          return JSON.stringify({ ok: true, released: true, pinId: msg.pinId, parentHandleClosed: true, helperHandleClosed: true });
        }
        throw new Error(`UNEXPECTED:${msg.cmd}`);
      },
    });
    try {
      assert.equal(releaseCalls, 1);
      assert.equal(parentHeld, false);
      assert.equal(forceKilled, false);
      assert.match(runRes.error, /PIN_PAIRED_FD_IDENTITY_MISMATCH/);
      assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY');
      assert.equal(runRes.failedUnitCleanup.manualAuditRequired, false);
      assert.equal(runRes.failedUnitCleanup.rawDeleted, false);
      assert.equal(runRes.studyLockRetained, false);
      assert.equal(lockExists, false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // (b) Identity mismatch after DuplicateHandle + failed recovery release (parentHandleClosed:false)
  {
    let releaseCalls = 0;
    let forceKilled = false;
    const { dir, runRes, lockExists } = runBatchWithBridge('uncertain', {
      forceKill() { forceKilled = true; },
      sendSync(msg) {
        if (msg.cmd === 'acquire') {
          const st = fs.lstatSync(msg.path, { bigint: true });
          return JSON.stringify({
            ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
            contractVersion: WIN32_PIN_CONTRACT.contractVersion,
            pinId: 'pin-s2a16-unc', canonicalPath: path.resolve(msg.path),
            hParentPin: 6666, dev: '999999999', ino: String(st.ino), size: String(st.size),
            released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
          });
        }
        if (msg.cmd === 'release') {
          releaseCalls += 1;
          return JSON.stringify({ ok: true, released: true, pinId: msg.pinId, parentHandleClosed: false, helperHandleClosed: true });
        }
        throw new Error(`UNEXPECTED:${msg.cmd}`);
      },
    });
    try {
      assert.equal(releaseCalls, 1);
      assert.equal(forceKilled, true);
      assert.equal(runRes.status, 'FAILED');
      assert.equal(runRes.eligibleForContinuation, false);
      assert.equal(runRes.studyLockRetained, true);
      assert.equal(lockExists, true);
      assert.match(runRes.error, /PIN_ACQUIRE_RECOVERY_UNCERTAIN/);
      assert.equal(runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // (c) Acquire IPC timeout -> uncertain handle closure -> forceKill + retain study.lock.json + manualAuditRequired
  {
    // Direct bridge assertion verifying all uncertainty flags on thrown error
    const dirD = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a16-direct-'));
    try {
      const colD = path.join(dirD, 'col.json');
      fs.writeFileSync(colD, '{"rows":[]}', 'utf8');
      const brD = createWindowsPinBridge({
        studyDir: dirD,
        syntheticTestOnly: true,
        transport: { forceKill() {}, sendSync() { return { timedOut: true }; } },
      });
      assert.throws(
        () => brD.acquireReadPin(colD),
        err =>
          /PIN_ACQUIRE_RECOVERY_UNCERTAIN:ACQUIRE_IPC_UNCERTAIN/.test(String(err?.message)) &&
          err?.manualAuditRequired === true &&
          err?.pinHandleClosureUncertain === true &&
          err?.pinReleaseFailed === true
      );
    } finally { fs.rmSync(dirD, { recursive: true, force: true }); }

    let forceKilled = false;
    const { dir, runRes, lockExists } = runBatchWithBridge('timeout', {
      forceKill() { forceKilled = true; },
      sendSync(msg) {
        if (msg.cmd === 'acquire') return { timedOut: true };
        throw new Error(`UNEXPECTED:${msg.cmd}`);
      },
    });
    try {
      assert.equal(forceKilled, true);
      assert.equal(runRes.status, 'FAILED');
      assert.equal(runRes.eligibleForContinuation, false);
      assert.equal(runRes.studyLockRetained, true);
      assert.equal(lockExists, true);
      assert.match(runRes.error, /PIN_ACQUIRE_RECOVERY_UNCERTAIN:ACQUIRE_IPC_UNCERTAIN/);
      assert.equal(runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

// ===========================================================================
// S2A-17: R1.3.2 review finding — positive-evidence-only acquire failure classification
// ===========================================================================
test('S2A-17: retains study lock and requires manual review on generic/ambiguous/contradictory acquire failures', () => {
  const r0 = makeRow(0);
  const runAcquireCase = (tag, acquireReply) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-s2a17-${tag}-`));
    let forceKilled = false;
    let releaseCalls = 0;
    const bridge = createWindowsPinBridge({
      studyDir: dir,
      syntheticTestOnly: true,
      transport: {
        forceKill() { forceKilled = true; },
        sendSync(msg) {
          if (msg.cmd === 'acquire') return JSON.stringify(acquireReply);
          if (msg.cmd === 'release') {
            releaseCalls += 1;
            return JSON.stringify({ ok: true, released: true, pinId: msg.pinId, parentHandleClosed: true, helperHandleClosed: true });
          }
          throw new Error(`UNEXPECTED:${msg.cmd}`);
        },
      },
    });
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: fs, collectionPinProvider: bridge });
    const runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: makeReceipt(['fit-1']),
      store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        w.writeRow(r0);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
          workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
          rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
          stdoutWriter: w,
        };
      },
      clock: makeControllableClock(1000),
      invocationId: `inv-s2a17-${tag}-001`,
      isDryRunForTestOnly: true,
    });
    const lockExists = fs.existsSync(path.join(dir, 'study.lock.json'));
    fs.rmSync(dir, { recursive: true, force: true });
    return { runRes, lockExists, forceKilled, releaseCalls };
  };

  // (a) Generic {"ok":false,"error":"..."} immediately after duplication -> uncertain, lock retained, manual review
  {
    const { runRes, lockExists, forceKilled, releaseCalls } = runAcquireCase('generic', {
      ok: false,
      error: 'InvalidOperationException:WATCHDOG_INIT_FAILED',
    });
    assert.equal(forceKilled, true);
    assert.equal(releaseCalls, 0);
    assert.equal(runRes.status, 'FAILED');
    assert.equal(runRes.eligibleForContinuation, false);
    assert.equal(runRes.studyLockRetained, true);
    assert.equal(lockExists, true);
    assert.match(runRes.error, /PIN_ACQUIRE_RECOVERY_UNCERTAIN:MISSING_POSITIVE_HANDLE_CLOSURE_PROOF/);
    assert.equal(runRes.failedUnitCleanup.pinReleaseFailed, true);
    assert.equal(runRes.failedUnitCleanup.manualAuditRequired, true);
    assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN');
  }

  // (b) Ambiguous & contradictory replies ALL fail closed retaining study.lock.json
  const ambiguousCases = [
    ['missingHelperClosed', { ok: false, error: 'ERR', duplicatedIntoParent: false, hParentPin: 0, parentHandleClosed: true }],
    ['contradictoryHandle', { ok: false, error: 'ERR', duplicatedIntoParent: false, hParentPin: 5151, parentHandleClosed: true, helperHandleClosed: true }],
    ['conflictingFlags', { ok: false, error: 'ERR', duplicatedIntoParent: false, duplicatesHandleIntoParent: true, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: true }],
    ['helperMarkedUncertain', { ok: false, error: 'ERR', handleStateUncertain: true, duplicatedIntoParent: false, hParentPin: 0, helperHandleClosed: true }],
    ['rollbackParentFalse', { ok: false, error: 'ERR', duplicatedIntoParent: true, hParentPin: 0, parentHandleClosed: false, helperHandleClosed: true }],
    ['rollbackParentMissing', { ok: false, error: 'ERR', duplicatedIntoParent: true, hParentPin: 0, helperHandleClosed: true }],
    ['rollbackHelperFalse', { ok: false, error: 'ERR', duplicatedIntoParent: true, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: false }],
  ];
  for (const [label, reply] of ambiguousCases) {
    const { runRes, lockExists, forceKilled } = runAcquireCase(`amb-${label}`, reply);
    assert.equal(forceKilled, true, label);
    assert.equal(runRes.status, 'FAILED', label);
    assert.equal(runRes.eligibleForContinuation, false, label);
    assert.equal(runRes.studyLockRetained, true, label);
    assert.equal(lockExists, true, label);
    assert.equal(runRes.failedUnitCleanup.pinReleaseFailed, true, label);
    assert.equal(runRes.failedUnitCleanup.manualAuditRequired, true, label);
    assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN', label);
    if (label === 'contradictoryHandle') {
      assert.match(runRes.error, /CONTRADICTORY_HANDLE_FOR_NON_DUPLICATED/);
    }
  }

  // (c) Explicit positive-evidence clean rejections release lock cleanly and preserve raw stdout
  const cleanCases = [
    ['neverDup', { ok: false, error: 'CREATE_FILE_FAILED', duplicatedIntoParent: false, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: true }],
    ['helperRollback', { ok: false, error: 'WATCHDOG_FAILED', duplicatedIntoParent: true, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: true }],
  ];
  for (const [label, reply] of cleanCases) {
    const { runRes, lockExists, forceKilled } = runAcquireCase(`clean-${label}`, reply);
    assert.equal(forceKilled, false, label);
    assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY', label);
    assert.equal(runRes.failedUnitCleanup.manualAuditRequired, false, label);
    assert.equal(runRes.failedUnitCleanup.rawDeleted, false, label);
    assert.equal(runRes.studyLockRetained, false, label);
    assert.equal(lockExists, false, label);
  }
});

// Shared helper for S2A-18..21 end-to-end runner scenarios (zero reply normalization).
function runPinE2EScenario(tag, { acquireFn, checkFn, releaseFn, rawReplyFn, beforeDisposeHook }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-s2a134-${tag}-`));
  const r0 = makeRow(0);
  const ops = [];
  let forceKilled = 0;
  let releaseCalls = 0;
  let checkCalls = 0;
  let acquireCalls = 0;
  let workerCalls = 0;
  let rawPath = null;
  let rawBytesBeforeDispose = null;
  let rawShaBeforeDispose = null;
  let colPath = null;
  let capturedPinId = null;

  const shaHex = buf => {
    const h = fs.existsSync(buf) ? fs.readFileSync(buf) : buf;
    return crypto.createHash('sha256').update(h).digest('hex');
  };

  const bridge = createWindowsPinBridge({
    studyDir: dir,
    syntheticTestOnly: true,
    transport: {
      forceKill() {
        forceKilled += 1;
        ops.push('forceKill');
      },
      sendSync(msg) {
        ops.push(msg.cmd);
        if (rawReplyFn) {
          return rawReplyFn(msg, { colPath, dir, checkCalls, releaseCalls, acquireCalls });
        }
        if (msg.cmd === 'acquire') {
          acquireCalls += 1;
          colPath = path.resolve(msg.path);
          const st = fs.lstatSync(colPath, { bigint: true });
          const base = {
            ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
            contractVersion: WIN32_PIN_CONTRACT.contractVersion,
            pinId: `pin-${tag}-01`, canonicalPath: colPath,
            hParentPin: 4242, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
            released: false, nonDeletable: true, nonWritable: true,
            duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
          };
          const out = acquireFn ? acquireFn(base, st, msg) : base;
          if (out && typeof out === 'object' && typeof out.pinId === 'string') capturedPinId = out.pinId;
          return typeof out === 'string' ? out : JSON.stringify(out);
        }
        if (msg.cmd === 'check') {
          checkCalls += 1;
          const st = fs.lstatSync(colPath, { bigint: true });
          const base = {
            ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
            contractVersion: WIN32_PIN_CONTRACT.contractVersion,
            pinId: capturedPinId ?? msg.pinId, canonicalPath: colPath,
            dev: String(st.dev), ino: String(st.ino), size: String(st.size),
            released: false, nonDeletable: true, nonWritable: true,
            duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
          };
          const out = checkFn ? checkFn(base, checkCalls, msg) : base;
          return typeof out === 'string' ? out : JSON.stringify(out);
        }
        if (msg.cmd === 'release') {
          releaseCalls += 1;
          const base = {
            ok: true, released: true, pinId: msg.pinId,
            parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: false,
          };
          const out = releaseFn ? releaseFn(base, releaseCalls, msg) : base;
          return typeof out === 'string' ? out : JSON.stringify(out);
        }
        throw new Error(`UNEXPECTED:${msg.cmd}`);
      },
    },
  });

  const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: fs, collectionPinProvider: bridge });
  const runRes = runConfirmatoryPhysicalBatch({
    batchId: 'fit-1',
    units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
    packetSha256: PACKET_SHA,
    receipt: makeReceipt(['fit-1']),
    store,
    hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
    workerLauncher: u => {
      workerCalls += 1;
      const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
      rawPath = w.absPath;
      w.writeRow(r0);
      w.close();
      rawBytesBeforeDispose = fs.readFileSync(rawPath);
      rawShaBeforeDispose = shaHex(rawBytesBeforeDispose);
      if (beforeDisposeHook) beforeDisposeHook({ dir, rawPath, w });
      return {
        v6DllSha256: QUALIFIED_V6_DLL_SHA256,
        limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
        jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
        activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
        minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
        workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
        rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
        collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
        stdoutWriter: w,
      };
    },
    clock: makeControllableClock(1000),
    invocationId: `inv-s2a134-${tag}-001`,
    isDryRunForTestOnly: true,
  });

  const lockExists = fs.existsSync(path.join(dir, 'study.lock.json'));
  const rawExistsAfter = rawPath ? fs.existsSync(rawPath) : null;
  const rawShaAfter = rawExistsAfter ? shaHex(rawPath) : null;
  const uncertainReservedBytes = store.getUncertainRawReservedBytes();
  const effectiveChargedBytes = store.getEffectiveChargedBytes();
  const grantExists = fs.existsSync(path.join(dir, 'batches', 'fit-1', 'continuation-grant.json'));

  return {
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    dir, bridge, store, runRes, ops,
    forceKilled, releaseCalls, checkCalls, acquireCalls, workerCalls,
    lockExists, rawExistsAfter, rawShaBeforeDispose, rawShaAfter,
    uncertainReservedBytes, effectiveChargedBytes, grantExists,
    rawBytesLength: rawBytesBeforeDispose?.length ?? 0,
  };
}

// ===========================================================================
// S2A-18: Findings 1 & 3 — centralized acquire/proof/clean-rejection/recovery validation
// ===========================================================================
test('S2A-18: enforces centralized acquire consistency, rejects contradictory NEVER_DUPLICATED, and validates typed proof fields', () => {
  // 1. Valid ordinary acquire -> check -> check -> release clean control
  {
    const s = runPinE2EScenario('ctrl-clean', {});
    try {
      assert.equal(s.runRes.status, 'VERIFIED_COMPLETED');
      assert.equal(s.runRes.eligibleForContinuation, true);
      assert.equal(s.runRes.studyLockRetained, false);
      assert.equal(s.lockExists, false);
      assert.equal(s.rawExistsAfter, false);
      assert.equal(s.forceKilled, 0);
      assert.deepEqual(s.ops, ['acquire', 'check', 'check', 'check', 'release']);
      assert.equal(s.runRes.completedUnits[0].cleanupOutcome, 'DISPOSED_VERIFIED_CLEAN');
      assert.equal(s.uncertainReservedBytes, 0);
    } finally { s.cleanup(); }
  }

  // 2. Finding 1a: successful-looking acquire with handleStateUncertain: true
  {
    const s = runPinE2EScenario('f1a-unc', { acquireFn: b => ({ ...b, handleStateUncertain: true }) });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.eligibleForContinuation, false);
      assert.equal(s.runRes.continuationGrantSha256, null);
      assert.equal(s.grantExists, false);
      assert.equal(s.workerCalls, 1);
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.equal(s.checkCalls, 0);
      assert.equal(s.releaseCalls, 0);
      assert.deepEqual(s.ops, ['acquire', 'forceKill']);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose);
      assert.equal(s.runRes.failedUnitCleanup.rawDeleted, false);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN');
      assert.ok(s.uncertainReservedBytes >= s.rawBytesLength);
      assert.match(s.runRes.error, /HELPER_REPORTED_HANDLE_STATE_UNCERTAIN/);
    } finally { s.cleanup(); }
  }

  // 3. Finding 1b: successful-looking acquire with conflicting duplication flags
  {
    const s = runPinE2EScenario('f1b-conflict', {
      acquireFn: b => ({ ...b, duplicatedIntoParent: false, duplicatesHandleIntoParent: true }),
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.eligibleForContinuation, false);
      assert.equal(s.grantExists, false);
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.deepEqual(s.ops, ['acquire', 'forceKill']);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.match(s.runRes.error, /PIN_ACQUIRE_CONTRADICTORY:CONTRADICTORY_DUPLICATION_FLAGS/);
    } finally { s.cleanup(); }
  }

  // 4. Finding 3: exact contradictory NEVER_DUPLICATED reply with parentHandleClosed: false
  {
    const s = runPinE2EScenario('f3-exact', {
      acquireFn: () => ({
        ok: false,
        duplicatedIntoParent: false,
        hParentPin: 0,
        parentHandleClosed: false,
        helperHandleClosed: true,
      }),
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.eligibleForContinuation, false);
      assert.equal(s.grantExists, false);
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.equal(s.releaseCalls, 0);
      assert.deepEqual(s.ops, ['acquire', 'forceKill']);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose);
      assert.equal(s.runRes.failedUnitCleanup.rawDeleted, false);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN');
      assert.match(s.runRes.error, /CONTRADICTORY_NON_DUPLICATED_PARENT_NOT_CLOSED/);
    } finally { s.cleanup(); }
  }

  // 5. Missing, null, malformed, and incorrectly typed proof fields fail closed
  const badTypedAcquireCases = [
    ['missingParentClosedNeverDup', () => ({ ok: false, error: 'E', duplicatedIntoParent: false, hParentPin: 0, helperHandleClosed: true })],
    ['missingHParentPinNeverDup', () => ({ ok: false, error: 'E', duplicatedIntoParent: false, parentHandleClosed: true, helperHandleClosed: true })],
    ['nullHelperClosed', () => ({ ok: false, error: 'E', duplicatedIntoParent: false, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: null })],
    ['stringBooleanOk', () => ({ ok: 'false', error: 'E', duplicatedIntoParent: false, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: true })],
    ['stringUncertainFlag', b => ({ ...b, handleStateUncertain: 'false' })],
    ['numberHandleNegative', b => ({ ...b, hParentPin: -1 })],
    ['stringHandle', b => ({ ...b, hParentPin: '4242' })],
    ['intactAndReleased', b => ({ ...b, released: true })],
    ['intactAndClosed', b => ({ ...b, parentHandleClosed: true })],
  ];
  for (const [label, fn] of badTypedAcquireCases) {
    const s = runPinE2EScenario(`typed-${label}`, { acquireFn: fn });
    try {
      assert.equal(s.runRes.status, 'FAILED', label);
      assert.equal(s.runRes.eligibleForContinuation, false, label);
      assert.equal(s.runRes.studyLockRetained, true, label);
      assert.equal(s.lockExists, true, label);
      assert.equal(s.forceKilled, 1, label);
      assert.equal(s.rawExistsAfter, true, label);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose, label);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true, label);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true, label);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN', label);
    } finally { s.cleanup(); }
  }

  // Malformed dev type on otherwise consistent ok:true acquire triggers PIN_PAIRED_FD_IDENTITY_MISMATCH + clean verified recovery release
  {
    const s = runPinE2EScenario('typed-badDevType', { acquireFn: b => ({ ...b, dev: 'not-a-number' }) });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.eligibleForContinuation, false);
      assert.match(s.runRes.error, /PIN_PAIRED_FD_IDENTITY_MISMATCH/);
      assert.deepEqual(s.ops, ['acquire', 'release']);
      assert.equal(s.forceKilled, 0);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY');
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, false);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, false);
      assert.equal(s.runRes.studyLockRetained, false);
      assert.equal(s.lockExists, false);
    } finally { s.cleanup(); }
  }

  // 6. Clean never-dup, clean helper rollback, and verified JS recovery release still succeed cleanly
  for (const [label, fn, expOps] of [
    ['cleanNeverDup', () => ({ ok: false, error: 'CREATE_FILE_FAILED', duplicatedIntoParent: false, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: false }), ['acquire']],
    ['cleanRollback', () => ({ ok: false, error: 'WATCHDOG_FAILED', duplicatedIntoParent: true, hParentPin: 0, parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: false }), ['acquire']],
    ['cleanJsRecovery', b => ({ ...b, dev: '999999999' }), ['acquire', 'release']],
  ]) {
    const s = runPinE2EScenario(`ok-${label}`, { acquireFn: fn });
    try {
      assert.equal(s.runRes.status, 'FAILED', label);
      assert.equal(s.forceKilled, 0, label);
      assert.deepEqual(s.ops, expOps, label);
      assert.equal(s.rawExistsAfter, true, label);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose, label);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY', label);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, false, label);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, false, label);
      assert.equal(s.runRes.studyLockRetained, false, label);
      assert.equal(s.lockExists, false, label);
    } finally { s.cleanup(); }
  }
});

// ===========================================================================
// S2A-19: Finding 2 — contradictory/uncertain integrity checks across stages
// ===========================================================================
test('S2A-19: rejects uncertain and contradictory integrity checks before unlink preserving raw stdout and retaining lock', async () => {
  await withUnhandledGuard(async unhandled => {
    for (const [stageLabel, targetCall] of [['afterOpen', 1], ['beforeUnlink', 2]]) {
      for (const [faultLabel, mut, rx] of [
        ['uncertain', b => ({ ...b, handleStateUncertain: true }), /HELPER_REPORTED_HANDLE_STATE_UNCERTAIN/],
        ['conflictDup', b => ({ ...b, duplicatedIntoParent: false, duplicatesHandleIntoParent: true }), /CONTRADICTORY_DUPLICATION_FLAGS/],
        ['badUncType', b => ({ ...b, handleStateUncertain: 'no' }), /MALFORMED_UNCERTAINTY_FLAG/],
        ['intactAndClosed', b => ({ ...b, helperHandleClosed: true }), /CONTRADICTORY_INTACT_AND_CLOSED/],
      ]) {
        const s = runPinE2EScenario(`chk-${stageLabel}-${faultLabel}`, {
          checkFn: (b, n) => (n === targetCall ? mut(b) : b),
        });
        try {
          assert.equal(s.runRes.status, 'FAILED', `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.eligibleForContinuation, false, `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.continuationGrantSha256, null, `${stageLabel}:${faultLabel}`);
          assert.equal(s.grantExists, false, `${stageLabel}:${faultLabel}`);
          assert.equal(s.rawExistsAfter, true, `${stageLabel}:${faultLabel}`);
          assert.equal(s.rawShaAfter, s.rawShaBeforeDispose, `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.failedUnitCleanup.rawDeleted, false, `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PRE_UNLINK_PIN_UNCERTAIN_RAW_PRESERVED', `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true, `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true, `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true, `${stageLabel}:${faultLabel}`);
          assert.equal(s.runRes.studyLockRetained, true, `${stageLabel}:${faultLabel}`);
          assert.equal(s.lockExists, true, `${stageLabel}:${faultLabel}`);
          assert.equal(s.forceKilled, 1, `${stageLabel}:${faultLabel}`);
          assert.ok(s.uncertainReservedBytes >= s.rawBytesLength, `${stageLabel}:${faultLabel}`);
          assert.match(s.runRes.error, rx, `${stageLabel}:${faultLabel}`);
          assert.equal(s.checkCalls, targetCall, `${stageLabel}:${faultLabel}`);
        } finally { s.cleanup(); }
      }
    }

    // AFTER_UNLINK uncertain check accurately records rawDeleted: true while retaining lock & audit flag
    {
      const s = runPinE2EScenario('chk-afterUnlink-unc', {
        checkFn: (b, n) => (n === 3 ? { ...b, handleStateUncertain: true } : b),
      });
      try {
        assert.equal(s.runRes.status, 'FAILED');
        assert.equal(s.rawExistsAfter, false);
        assert.equal(s.runRes.failedUnitCleanup.rawDeleted, true);
        assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'POST_UNLINK_PIN_BREACHED_RAW_DELETED');
        assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
        assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
        assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
        assert.equal(s.runRes.studyLockRetained, true);
        assert.equal(s.lockExists, true);
        assert.equal(s.forceKilled, 1);
      } finally { s.cleanup(); }
    }
    assert.equal(unhandled.length, 0);
  });
});

// ===========================================================================
// S2A-20: Finding 4 — release uncertainty, IPC failures, combined failures, hostile errors, repeated release
// ===========================================================================
test('S2A-20: rejects uncertain normal/recovery release, latches failed release, handles IPC faults and hostile errors without masking', () => {
  // 1. Finding 4a: Normal release with handleStateUncertain: true despite both close flags
  {
    const s = runPinE2EScenario('f4a-norm-rel', {
      releaseFn: b => ({ ...b, handleStateUncertain: true }),
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.eligibleForContinuation, false);
      assert.equal(s.runRes.continuationGrantSha256, null);
      assert.equal(s.grantExists, false);
      assert.equal(s.rawExistsAfter, false);
      assert.equal(s.runRes.failedUnitCleanup.rawDeleted, true);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_RELEASE_FAILED');
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.deepEqual(s.ops, ['acquire', 'check', 'check', 'check', 'release', 'forceKill']);
      assert.match(s.runRes.failedUnitCleanup.postUnlinkDiagnostic, /HELPER_REPORTED_HANDLE_STATE_UNCERTAIN/);
    } finally { s.cleanup(); }
  }

  // 2. Finding 4b: Recovery release with handleStateUncertain: true despite both close flags
  {
    const s = runPinE2EScenario('f4b-rec-rel', {
      acquireFn: b => ({ ...b, dev: '999999999' }),
      releaseFn: b => ({ ...b, handleStateUncertain: true }),
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.eligibleForContinuation, false);
      assert.equal(s.grantExists, false);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose);
      assert.equal(s.runRes.failedUnitCleanup.rawDeleted, false);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN');
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.deepEqual(s.ops, ['acquire', 'release', 'forceKill']);
      assert.match(s.runRes.error, /RECOVERY_RELEASE_UNVERIFIED:HELPER_REPORTED_HANDLE_STATE_UNCERTAIN/);
    } finally { s.cleanup(); }
  }

  // 3. Timeout, helper death, malformed JSON, empty/array IPC replies
  for (const [label, replyFn] of [
    ['timeout', () => ({ timedOut: true })],
    ['helperDead', () => { throw new Error('HELPER_DEAD'); }],
    ['malformedJson', () => '{bad-json'],
    ['emptyObj', () => null],
    ['arrayReply', () => []],
    ['badTimeoutFlag', () => ({ timedOut: 'yes' })],
  ]) {
    const s = runPinE2EScenario(`ipc-${label}`, { rawReplyFn: replyFn });
    try {
      assert.equal(s.runRes.status, 'FAILED', label);
      assert.equal(s.runRes.studyLockRetained, true, label);
      assert.equal(s.lockExists, true, label);
      assert.equal(s.forceKilled, 1, label);
      assert.equal(s.rawExistsAfter, true, label);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose, label);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true, label);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true, label);
    } finally { s.cleanup(); }
  }

  // 4. Combined primary failure + recovery release failure preserves both diagnostics
  {
    const s = runPinE2EScenario('combined-fail', {
      acquireFn: b => ({ ...b, dev: '999999999' }),
      releaseFn: () => {
        const hostile = {};
        Object.defineProperty(hostile, 'message', { get() { throw new Error('HOSTILE_GETTER'); } });
        throw hostile;
      },
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.match(s.runRes.error, /PIN_PAIRED_FD_IDENTITY_MISMATCH/);
      assert.match(s.runRes.error, /RECOVERY_RELEASE_THREW/);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
    } finally { s.cleanup(); }
  }

  // 5. Repeated release after failed/uncertain first release NEVER flips to success
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a134-repeat-rel-'));
    try {
      const colPath = path.join(dir, 'col.json');
      fs.writeFileSync(colPath, '{"rows":[]}', 'utf8');
      const st = fs.lstatSync(colPath, { bigint: true });
      let relN = 0;
      const bridge = createWindowsPinBridge({
        studyDir: dir,
        syntheticTestOnly: true,
        transport: {
          forceKill() {},
          sendSync(msg) {
            if (msg.cmd === 'acquire') {
              return JSON.stringify({
                ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
                contractVersion: WIN32_PIN_CONTRACT.contractVersion,
                pinId: 'pin-rep-01', canonicalPath: path.resolve(colPath),
                hParentPin: 9999, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
                released: false, nonDeletable: true, nonWritable: true,
                duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
              });
            }
            if (msg.cmd === 'release') {
              relN += 1;
              return relN === 1
                ? JSON.stringify({ ok: true, released: true, pinId: 'pin-rep-01', parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: true })
                : JSON.stringify({ ok: true, released: true, pinId: 'pin-rep-01', parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: false });
            }
            throw new Error(`UNEXPECTED:${msg.cmd}`);
          },
        },
      });
      const pin = bridge.acquireReadPin(colPath);
      assert.throws(() => pin.release(), err => /HELPER_REPORTED_HANDLE_STATE_UNCERTAIN/.test(err.message) && err.manualAuditRequired === true);
      assert.throws(() => pin.release(), err => /PRIOR_RELEASE_UNCERTAIN/.test(err.message) && err.pinHandleClosureUncertain === true);
      assert.equal(relN, 1);
      const chkAfter = pin.assertPinIntact();
      assert.equal(chkAfter.intact, false);
      assert.equal(chkAfter.handleStateUncertain, true);
      assert.equal(chkAfter.manualAuditRequired, true);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

// ===========================================================================
// S2A-21: Exact C#-shaped raw NDJSON responses across acquire, check, release
// ===========================================================================
test('S2A-21: validates exact C# Win32CollectionPinHelper.cs NDJSON shapes across acquire, check, and release', () => {
  // Clean C# acquire -> check -> release control
  {
    let capturedPath = null;
    const s = runPinE2EScenario('cs-clean', {
      rawReplyFn(msg) {
        if (msg.cmd === 'acquire') {
          capturedPath = path.resolve(msg.path);
          const st = fs.lstatSync(capturedPath, { bigint: true });
          return `{"ok":true,"intact":true,"status":"PIN_INTACT_CONFIRMED","contractVersion":"RL_SV_CONFIRMATORY_COLLECTION_PIN_V1","pinId":"csp01","canonicalPath":${JSON.stringify(capturedPath)},"hParentPin":8080,"dev":"${st.dev}","ino":"${st.ino}","size":"${st.size}","released":false,"nonDeletable":true,"nonWritable":true,"duplicatesHandleIntoParent":true,"duplicatedIntoParent":true,"handleStateUncertain":false}`;
        }
        if (msg.cmd === 'check') {
          const st = fs.lstatSync(capturedPath, { bigint: true });
          return `{"ok":true,"intact":true,"status":"PIN_INTACT_CONFIRMED","pinId":"csp01","canonicalPath":${JSON.stringify(capturedPath)},"dev":"${st.dev}","ino":"${st.ino}","size":"${st.size}","released":false,"nonDeletable":true,"nonWritable":true,"duplicatesHandleIntoParent":true,"duplicatedIntoParent":true,"handleStateUncertain":false}`;
        }
        if (msg.cmd === 'release') {
          return `{"ok":true,"released":true,"pinId":"csp01","parentHandleClosed":true,"helperHandleClosed":true,"handleStateUncertain":false}`;
        }
        throw new Error(`UNEXPECTED:${msg.cmd}`);
      },
    });
    try {
      assert.equal(s.runRes.status, 'VERIFIED_COMPLETED');
      assert.equal(s.runRes.eligibleForContinuation, true);
      assert.equal(s.lockExists, false);
      assert.equal(s.rawExistsAfter, false);
      assert.equal(s.forceKilled, 0);
    } finally { s.cleanup(); }
  }

  // C# outer HandleCommand catch shape {"ok":false,"error":"...","handleStateUncertain":true} fails closed
  {
    const s = runPinE2EScenario('cs-outer-catch', {
      rawReplyFn: () => '{"ok":false,"error":"InvalidOperationException:BOOM","handleStateUncertain":true}',
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.rawShaAfter, s.rawShaBeforeDispose);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.match(s.runRes.error, /HELPER_REPORTED_HANDLE_STATE_UNCERTAIN/);
    } finally { s.cleanup(); }
  }

  // C# CLOSE_HANDLE_FAILED response shape retains lock & flags manual review
  {
    const s = runPinE2EScenario('cs-close-failed', {
      releaseFn: () => '{"ok":false,"released":false,"pinId":"pin-cs-close-failed-01","parentHandleClosed":false,"helperHandleClosed":true,"handleStateUncertain":true,"error":"CLOSE_HANDLE_FAILED"}',
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true);
      assert.equal(s.runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
    } finally { s.cleanup(); }
  }
});

// ===========================================================================
// S2A-22: Async terminateTree() safety & bounded cleanup snapshot() polling (B3a, B3b)
// ===========================================================================
test('S2A-22: handles async rejecting/resolving terminateTree without unhandled rejections and polls cleanup snapshot on forced termination', async () => {
  await withUnhandledGuard(async unhandled => {
    // (a) Rejecting async terminateTree produces 0 unhandled rejections & TREE_TERMINATION_FAILED fallback when entryReason is null/set
    {
      let alive = true;
      const port = createWindowsV6BrokerPort({
        transport: {
          send: () => {},
          verifyBindings: async ({ token }) => ({ event: 'verify_bindings_result', token, verified: true, dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256 }),
          openSuspended: async ({ token }) => ({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }),
          resume: async () => true,
          terminateTree: async () => { throw new Error('TERM_ASYNC_FAIL'); },
          snapshot: async () => ({ hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024, peakCommitOk: true, tempRemoved: true }),
          release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
          shutdown: async token => { alive = false; return { event: 'shutdown_ack', token, exiting: true }; },
          isBrokerAlive: () => alive,
          killBroker: () => { alive = false; return true; },
        },
        bindingTargets: makeBindingTargets(),
        hashFile: makeHashFile(),
      });
      const sched = makeFakeScheduler();
      const clk = makeFakeClock(1000);
      const p = observeWindowsBrokerRole({ port, scheduler: sched, clock: clk, request: { token: 'tok-s2a22-rej' }, allowSyntheticForTestOnly: true });
      await flush();
      clk.set(46000);
      sched.active()[0].cb();
      const res = await p;
      await flush();
      await flush();
      assert.equal(unhandled.length, 0);
      assert.equal(res.ok, false);
      assert.equal(res.reason, 'ENGINE_WALL_EXCEEDED');
      assert.equal(res.studyLockRetained, true);
    }

    // (b) Forced kill with delayed snapshot convergence (poll #1 not exited -> poll #2 exited & closed & tempRemoved)
    {
      let snapCalls = 0;
      let alive = true;
      const port = createWindowsV6BrokerPort({
        transport: {
          send: () => {},
          verifyBindings: async ({ token }) => ({ event: 'verify_bindings_result', token, verified: true, dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256 }),
          openSuspended: async ({ token }) => ({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }),
          resume: async () => true,
          terminateTree: async () => true,
          snapshot: async () => {
            snapCalls += 1;
            if (snapCalls === 1) {
              return { hasExited: false, stdioClosed: false, nativeHandlesClosed: false, active: 1, pids: [5555], jobEmptyVerified: false, peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: true, tempRemoved: false };
            }
            return { hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024, peakCommitOk: true, tempRemoved: true };
          },
          release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
          shutdown: async token => { alive = false; return { event: 'shutdown_ack', token, exiting: true }; },
          isBrokerAlive: () => alive,
          killBroker: () => { alive = false; return true; },
        },
        bindingTargets: makeBindingTargets(),
        hashFile: makeHashFile(),
      });
      const sched = makeFakeScheduler();
      const clk = makeFakeClock(1000);
      const p = observeWindowsBrokerRole({ port, scheduler: sched, clock: clk, request: { token: 'tok-s2a22-poll' }, allowSyntheticForTestOnly: true });
      await flush();
      clk.set(46000);
      sched.active()[0].cb();
      const res = await p;
      assert.equal(snapCalls, 2);
      assert.equal(res.ok, false);
      assert.equal(res.reason, 'ENGINE_WALL_EXCEEDED');
      assert.equal(res.nativeHandlesClosed, true);
      assert.equal(res.tempRemoved, true);
      assert.ok(res.trace.includes('C1_EXITED'));
      assert.ok(res.trace.includes('C4_TEMP_REMOVED'));
      assert.ok(res.trace.includes('C5_SESSION_RELEASED'));
      assert.equal(res.studyLockRetained, true);
    }

    // (c) Non-exiting tree with static fake clock stops cleanly after bounded retries without hanging
    {
      let snapCalls = 0;
      let alive = true;
      const port = createWindowsV6BrokerPort({
        transport: {
          send: () => {},
          verifyBindings: async ({ token }) => ({ event: 'verify_bindings_result', token, verified: true, dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256 }),
          openSuspended: async ({ token }) => ({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }),
          resume: async () => true,
          terminateTree: async () => true,
          snapshot: async () => {
            snapCalls += 1;
            return { hasExited: false, stdioClosed: false, nativeHandlesClosed: false, active: 1, pids: [6666], jobEmptyVerified: false, peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: true, tempRemoved: false };
          },
          release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
          shutdown: async token => { alive = false; return { event: 'shutdown_ack', token, exiting: true }; },
          isBrokerAlive: () => alive,
          killBroker: () => { alive = false; return true; },
        },
        bindingTargets: makeBindingTargets(),
        hashFile: makeHashFile(),
      });
      const sched = makeFakeScheduler();
      const clk = makeFakeClock(1000);
      const p = observeWindowsBrokerRole({ port, scheduler: sched, clock: clk, request: { token: 'tok-s2a22-cap' }, allowSyntheticForTestOnly: true });
      await flush();
      clk.set(46000);
      sched.active()[0].cb();
      const res = await p;
      assert.equal(snapCalls, 4);
      assert.equal(res.ok, false);
      assert.equal(res.nativeHandlesClosed, false);
      assert.equal(res.studyLockRetained, true);
    }

    // (d) Direct resolving async terminateTree does not record TREE_TERMINATION_FAILED when entryReason is null
    {
      let alive = true;
      const rawPort = {
        syntheticOnly: true,
        verify: async () => true,
        openSuspended: async ({ token }) => ({
          assignedBeforeResume: true, killOnClose: true, token,
          dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS },
          resume: async r => { r(VALID_EXIT(token)); return true; },
          terminateTree: async () => true,
          snapshot: async () => ({ hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024, peakCommitOk: true, tempRemoved: true }),
          release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
        }),
        isBrokerAlive: () => alive,
        killBroker: () => { alive = false; return true; },
      };
      const res = await observeWindowsBrokerRole({ port: rawPort, scheduler: makeFakeScheduler(), clock: makeFakeClock(1000), request: { token: 'tok-s2a22-clean' }, allowSyntheticForTestOnly: true });
      assert.equal(res.reason, 'BROKER_STILL_ALIVE_AFTER_RELEASE');
      assert.notEqual(res.reason, 'TREE_TERMINATION_FAILED');
    }
    assert.equal(unhandled.length, 0);
  });
});

// ===========================================================================
// S2A-23: Post-unlink non-uncertain pin breach & tamper retain lock + PIN_RELEASE_FAILED override (B4)
// ===========================================================================
test('S2A-23: post-unlink PIN_LOST/PIN_IDENTITY_CHANGED and tamper set manualAuditRequired and retain study.lock.json', () => {
  // (a) Non-uncertain AFTER_UNLINK breaches with clean release() STILL require manual audit and retain lock
  for (const [label, status] of [
    ['pinLost', 'PIN_LOST'],
    ['pinIdentityChanged', 'PIN_IDENTITY_CHANGED'],
    ['pinReparseBreach', 'PIN_REPARSE_BREACH'],
  ]) {
    const s = runPinE2EScenario(`b4-${label}`, {
      checkFn: (b, n) => (n === 3 ? { ok: false, intact: false, status, pinId: b.pinId, released: false } : b),
    });
    try {
      assert.equal(s.runRes.status, 'FAILED', label);
      assert.equal(s.runRes.eligibleForContinuation, false, label);
      assert.equal(s.rawExistsAfter, false, label);
      assert.equal(s.runRes.failedUnitCleanup.rawDeleted, true, label);
      assert.equal(s.runRes.failedUnitCleanup.cleanupOutcome, 'POST_UNLINK_PIN_BREACHED_RAW_DELETED', label);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true, label);
      assert.equal(s.runRes.studyLockRetained, true, label);
      assert.equal(s.lockExists, true, label);
    } finally { s.cleanup(); }
  }

  // (b) pin.release() failure after DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW reports PIN_RELEASE_FAILED (not DISPOSED_*)
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a23-rel-cov-'));
    try {
      const r0 = makeRow(0);
      let unlinked = false;
      let colPath = null;
      const wrappedFs = {
        ...fs,
        unlinkSync: p => {
          fs.unlinkSync(p);
          if (String(p).endsWith('.stdout.ndjson') && !unlinked) {
            unlinked = true;
            throw new Error('POST_UNLINK_EIO');
          }
        },
      };
      const bridge = createWindowsPinBridge({
        studyDir: dir,
        fsOps: wrappedFs,
        syntheticTestOnly: true,
        transport: {
          forceKill() {},
          sendSync(msg) {
            if (msg.cmd === 'acquire') {
              colPath = path.resolve(msg.path);
              const st = fs.lstatSync(colPath, { bigint: true });
              return JSON.stringify({
                ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
                contractVersion: WIN32_PIN_CONTRACT.contractVersion,
                pinId: 'pin-s2a23-rel', canonicalPath: colPath,
                hParentPin: 7171, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
                released: false, nonDeletable: true, nonWritable: true,
                duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
              });
            }
            if (msg.cmd === 'check') {
              const st = fs.lstatSync(colPath, { bigint: true });
              return JSON.stringify({
                ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
                contractVersion: WIN32_PIN_CONTRACT.contractVersion,
                pinId: 'pin-s2a23-rel', canonicalPath: colPath,
                dev: String(st.dev), ino: String(st.ino), size: String(st.size),
                released: false, nonDeletable: true, nonWritable: true,
                duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
              });
            }
            if (msg.cmd === 'release') {
              return JSON.stringify({ ok: false, released: false, pinId: 'pin-s2a23-rel', parentHandleClosed: false, helperHandleClosed: true, handleStateUncertain: true, error: 'CLOSE_HANDLE_FAILED' });
            }
            throw new Error(`UNEXPECTED:${msg.cmd}`);
          },
        },
      });
      const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: wrappedFs, collectionPinProvider: bridge });
      const runRes = runConfirmatoryPhysicalBatch({
        batchId: 'fit-1',
        units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
        packetSha256: PACKET_SHA,
        receipt: makeReceipt(['fit-1']),
        store,
        hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
        workerLauncher: u => {
          const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
          w.writeRow(r0);
          w.close();
          return {
            v6DllSha256: QUALIFIED_V6_DLL_SHA256,
            limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
            jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
            activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
            minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
            workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
            rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
            collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
            stdoutWriter: w,
          };
        },
        clock: makeControllableClock(1000),
        invocationId: 'inv-s2a23-rel-cov-001',
        isDryRunForTestOnly: true,
      });
      assert.equal(runRes.status, 'FAILED');
      assert.equal(runRes.failedUnitCleanup.cleanupOutcome, 'PIN_RELEASE_FAILED');
      assert.equal(runRes.failedUnitCleanup.pinReleaseFailed, true);
      assert.equal(runRes.failedUnitCleanup.manualAuditRequired, true);
      assert.equal(runRes.studyLockRetained, true);
      assert.equal(fs.existsSync(path.join(dir, 'study.lock.json')), true);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

// ===========================================================================
// S2A-24: Contradictory success-with-error replies & C# PIN_ALREADY_ACTIVE handling
// ===========================================================================
test('S2A-24: rejects non-empty error alongside ok/intact/released true and fails closed on PIN_ALREADY_ACTIVE', () => {
  const cases = [
    ['acquire', { acquireFn: b => ({ ...b, error: 'CREATE_FAILED' }) }],
    ['check', { checkFn: (b, n) => (n === 2 ? { ...b, error: 'PIN_ERROR' } : b) }],
    ['normalRelease', { releaseFn: b => ({ ...b, error: 'CLOSE_HANDLE_FAILED' }) }],
    ['recoveryRelease', { acquireFn: b => ({ ...b, dev: '999999999' }), releaseFn: b => ({ ...b, error: 'CLOSE_HANDLE_FAILED' }) }],
  ];
  for (const [label, opts] of cases) {
    const s = runPinE2EScenario(`err-${label}`, opts);
    try {
      assert.equal(s.runRes.status, 'FAILED', label);
      assert.equal(s.runRes.eligibleForContinuation, false, label);
      assert.equal(s.runRes.studyLockRetained, true, label);
      assert.equal(s.lockExists, true, label);
      assert.equal(s.forceKilled, 1, label);
      assert.equal(s.runRes.failedUnitCleanup.pinHandleClosureUncertain, true, label);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true, label);
      const diag = `${s.runRes.error ?? ''};${s.runRes.failedUnitCleanup.postUnlinkDiagnostic ?? ''}`;
      assert.match(diag, /CONTRADICTORY_SUCCESS_WITH_ERROR/, label);
    } finally { s.cleanup(); }
  }

  // Exact C# R1.3.5 PIN_ALREADY_ACTIVE shape fails closed retaining lock & flagging manual audit
  {
    const s = runPinE2EScenario('cs-already-active', {
      rawReplyFn: () => '{"ok":false,"error":"InvalidOperationException:PIN_ALREADY_ACTIVE","duplicatedIntoParent":true,"hParentPin":0,"parentHandleClosed":false,"helperHandleClosed":false,"handleStateUncertain":true}',
    });
    try {
      assert.equal(s.runRes.status, 'FAILED');
      assert.equal(s.runRes.studyLockRetained, true);
      assert.equal(s.lockExists, true);
      assert.equal(s.forceKilled, 1);
      assert.equal(s.rawExistsAfter, true);
      assert.equal(s.runRes.failedUnitCleanup.manualAuditRequired, true);
    } finally { s.cleanup(); }
  }
});
