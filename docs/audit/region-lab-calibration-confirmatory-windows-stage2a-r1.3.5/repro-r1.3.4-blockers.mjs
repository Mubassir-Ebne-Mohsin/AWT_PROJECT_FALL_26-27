// Reproduces all 4 audit blockers + Finding 5 against UNTOUCHED frozen Stage 2A R1.3.4 (read-only).
// Uses static checks for C# sources (no compilation) and disposable temp dirs / in-memory doubles for JS.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/v6-host-adapter.mjs';
import { observeWindowsBrokerRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/parent-watchdog.mjs';
import { createWindowsV6BrokerPort } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/windows-v6-broker-port.mjs';
import {
  WIN32_PIN_CONTRACT,
  createWindowsPinBridge,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/windows-pin-provider.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/storage-store.mjs';
import { runConfirmatoryPhysicalBatch } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R134_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4');
const FULL_V6_LIMITS = Object.freeze({ ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true });
const PACKET_SHA = 'a'.repeat(64);
const flush = () => new Promise(r => setImmediate(r));

function makeFakeClock(initial = 1000) {
  let now = initial;
  return { nowMs: () => now, set: v => { now = v; }, end: initial + 300000 };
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

function makeHashFile() {
  const map = {
    'v6.dll': QUALIFIED_V6_DLL_SHA256,
    'node.exe': PINNED_NODE_SHA256,
    'broker.exe': '1'.repeat(64),
    'power.exe': PINNED_POWER_HELPER_SHA256,
    'engine.ts': '2'.repeat(64),
  };
  return p => map[p];
}

function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}

async function reproB3a() {
  const unhandled = [];
  const onUnhandled = err => unhandled.push(String(err?.message ?? err));
  process.on('unhandledRejection', onUnhandled);
  try {
    // (1) Resolving async terminateTree returns a Promise !== true -> false TREE_TERMINATION_FAILED
    let alive1 = true;
    const port1 = createWindowsV6BrokerPort({
      transport: {
        send: () => {},
        verifyBindings: async ({ token }) => ({ event: 'verify_bindings_result', token, verified: true, dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256 }),
        openSuspended: async ({ token }) => ({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }),
        resume: async () => true,
        terminateTree: async () => true,
        snapshot: async () => ({ hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024, peakCommitOk: true, tempRemoved: true }),
        release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
        shutdown: async token => { alive1 = false; return { event: 'shutdown_ack', token, exiting: true }; },
        isBrokerAlive: () => alive1,
        killBroker: () => { alive1 = false; return true; },
      },
      bindingTargets: makeBindingTargets(),
      hashFile: makeHashFile(),
    });
    const sched1 = makeFakeScheduler();
    const clk1 = makeFakeClock(1000);
    const p1 = observeWindowsBrokerRole({ port: port1, scheduler: sched1, clock: clk1, request: { token: 'tok-repro-b3a-res' }, allowSyntheticForTestOnly: true });
    await flush();
    clk1.set(46000);
    sched1.active()[0].cb();
    const r1 = await p1;

    // (2) Rejecting async terminateTree produces unhandledRejection
    let alive2 = true;
    const port2 = createWindowsV6BrokerPort({
      transport: {
        send: () => {},
        verifyBindings: async ({ token }) => ({ event: 'verify_bindings_result', token, verified: true, dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256 }),
        openSuspended: async ({ token }) => ({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }),
        resume: async () => true,
        terminateTree: async () => { throw new Error('TERMINATE_PIPE_BROKEN'); },
        snapshot: async () => ({ hasExited: true, stdioClosed: true, nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true, peakJobCommitBytes: 120 * 1024 * 1024, peakCommitOk: true, tempRemoved: true }),
        release: async () => ({ released: true, closedNativeHandles: false, deletedTempDir: false }),
        shutdown: async token => { alive2 = false; return { event: 'shutdown_ack', token, exiting: true }; },
        isBrokerAlive: () => alive2,
        killBroker: () => { alive2 = false; return true; },
      },
      bindingTargets: makeBindingTargets(),
      hashFile: makeHashFile(),
    });
    const sched2 = makeFakeScheduler();
    const clk2 = makeFakeClock(1000);
    const p2 = observeWindowsBrokerRole({ port: port2, scheduler: sched2, clock: clk2, request: { token: 'tok-repro-b3a-rej' }, allowSyntheticForTestOnly: true });
    await flush();
    clk2.set(46000);
    sched2.active()[0].cb();
    await p2;
    await flush();
    await flush();

    // Check R1.3.4 parent-watchdog.mjs source directly for synchronous `fn.call(job) !== true`
    const pwSrc = fs.readFileSync(path.join(R134_DIR, 'parent-watchdog.mjs'), 'utf8');
    const syncReturnCheck = pwSrc.includes('if (fn.call(job) !== true)');

    return {
      reproduced: syncReturnCheck && unhandled.length >= 1 && r1.reason === 'ENGINE_WALL_EXCEEDED',
      syncReturnCheck,
      resolvingAsyncReason: r1.reason,
      unhandledRejectionCount: unhandled.length,
      unhandledMessages: unhandled,
    };
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
}

async function reproB3b() {
  let snapCount = 0;
  let alive = true;
  const port = createWindowsV6BrokerPort({
    transport: {
      send: () => {},
      verifyBindings: async ({ token }) => ({ event: 'verify_bindings_result', token, verified: true, dllSha256: QUALIFIED_V6_DLL_SHA256, nodeSha256: PINNED_NODE_SHA256, powerHelperSha256: PINNED_POWER_HELPER_SHA256 }),
      openSuspended: async ({ token }) => ({ assignedBeforeResume: true, killOnClose: true, token, dllSha256: QUALIFIED_V6_DLL_SHA256, limits: { ...FULL_V6_LIMITS } }),
      resume: async () => true,
      terminateTree: async () => true,
      snapshot: async () => {
        snapCount += 1;
        if (snapCount === 1) {
          return { hasExited: false, stdioClosed: false, nativeHandlesClosed: false, active: 1, pids: [4242], jobEmptyVerified: false, peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: true, tempRemoved: false };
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
  const p = observeWindowsBrokerRole({ port, scheduler: sched, clock: clk, request: { token: 'tok-repro-b3b' }, allowSyntheticForTestOnly: true });
  await flush();
  clk.set(46000);
  sched.active()[0].cb();
  const res = await p;
  return {
    reproduced: snapCount === 1 && !res.trace.includes('C1_EXITED') && res.nativeHandlesClosed === false,
    snapCount,
    trace: res.trace,
    nativeHandlesClosed: res.nativeHandlesClosed,
    tempRemoved: res.tempRemoved,
  };
}

function reproB4() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-repro-r134-b4-'));
  let checkCount = 0;
  let capturedPath = null;
  let runRes = null;
  let lockExists = false;
  try {
    const bridge = createWindowsPinBridge({
      studyDir: dir,
      syntheticTestOnly: true,
      transport: {
        forceKill() {},
        sendSync(msg) {
          if (msg.cmd === 'acquire') {
            capturedPath = path.resolve(msg.path);
            const st = fs.lstatSync(capturedPath, { bigint: true });
            return JSON.stringify({
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              contractVersion: WIN32_PIN_CONTRACT.contractVersion,
              pinId: 'pin-b4-01', canonicalPath: capturedPath,
              hParentPin: 5151, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true,
              duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
            });
          }
          if (msg.cmd === 'check') {
            checkCount += 1;
            if (checkCount === 3) {
              return JSON.stringify({ ok: false, intact: false, status: 'PIN_LOST', pinId: 'pin-b4-01', released: false });
            }
            const st = fs.lstatSync(capturedPath, { bigint: true });
            return JSON.stringify({
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              contractVersion: WIN32_PIN_CONTRACT.contractVersion,
              pinId: 'pin-b4-01', canonicalPath: capturedPath,
              dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true,
              duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
            });
          }
          if (msg.cmd === 'release') {
            return JSON.stringify({ ok: true, released: true, pinId: 'pin-b4-01', parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: false });
          }
          throw new Error(`UNEXPECTED:${msg.cmd}`);
        },
      },
    });
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: fs, collectionPinProvider: bridge });
    const r0 = makeRow(0);
    runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: {
        format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: PACKET_SHA, authorized: true,
        authorizedBatches: ['fit-1'], automaticRetry: false, releasePromotionAuthorized: false,
        productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
      },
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
      clock: { nowMs: () => 1000, isoNow: () => new Date(1798329601000).toISOString() },
      invocationId: 'inv-repro-r134-b4-001',
      isDryRunForTestOnly: true,
    });
    lockExists = fs.existsSync(path.join(dir, 'study.lock.json'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return {
    reproduced:
      runRes?.failedUnitCleanup?.cleanupOutcome === 'POST_UNLINK_PIN_BREACHED_RAW_DELETED' &&
      runRes?.failedUnitCleanup?.manualAuditRequired === false &&
      runRes?.studyLockRetained === false &&
      lockExists === false,
    cleanupOutcome: runRes?.failedUnitCleanup?.cleanupOutcome ?? null,
    manualAuditRequired: runRes?.failedUnitCleanup?.manualAuditRequired ?? null,
    studyLockRetained: runRes?.studyLockRetained ?? null,
    lockExists,
  };
}

async function main() {
  const brokerCs = fs.readFileSync(path.join(R134_DIR, 'native/V6WatchdogBroker.cs'), 'utf8');
  const pinCs = fs.readFileSync(path.join(R134_DIR, 'native/Win32CollectionPinHelper.cs'), 'utf8');

  const b1 = {
    reproduced:
      brokerCs.includes('byte[] buffer = new byte[Math.Min(sentinelSize, (int)Math.Min(fs.Length, sentinelSize))];') &&
      brokerCs.includes('int toRead = sentinelSize - offset;') &&
      brokerCs.includes('int read = fs.Read(buffer, offset, toRead);'),
    mechanism: 'Allocates buffer sized to fs.Length (< sentinelSize) then calls fs.Read(buffer, offset, sentinelSize - offset), throwing ArgumentException on every stdout file of 1..2,097,152 bytes.',
  };
  const b2 = {
    reproduced: brokerCs.includes('HashSet<string>'),
    mechanism: 'HashSet<T> resides in System.Core.dll, incompatible with /noconfig /nostdlib+ /reference:mscorlib.dll /reference:System.dll build flags.',
  };
  const b3a = await reproB3a();
  const b3b = await reproB3b();
  const b4 = reproB4();
  const h5 = {
    reproduced:
      /try\s*\{\s*if \(hPin != IntPtr\.Zero\) throw new InvalidOperationException\("PIN_ALREADY_ACTIVE"\);/.test(pinCs),
    mechanism: 'PIN_ALREADY_ACTIVE throws inside try, entering the rollback catch which zeroes active handles without closing them and reports clean closure.',
  };

  const findings = {
    B1_broker_read_bounded_stdout_oob: b1,
    B2_broker_hashset_system_core: b2,
    B3a_async_terminate_tree_unhandled_and_false_reason: b3a,
    B3b_forced_kill_single_snapshot_race: b3b,
    B4_post_unlink_pin_breach_releases_lock: b4,
    H5_pin_already_active_inside_try: h5,
  };
  const allReproduced = Object.values(findings).every(f => f.reproduced === true);
  const out = {
    format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_REPRO_R1_3_4',
    executedAt: new Date().toISOString(),
    targetCandidate: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4',
    allReproduced,
    findings,
  };
  const outPath = path.join(HERE, 'repro-r1.3.4-blockers.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ allReproduced, sha256: crypto.createHash('sha256').update(fs.readFileSync(outPath)).digest('hex'), findings }, null, 2));
  if (!allReproduced) process.exit(1);
}

main();
