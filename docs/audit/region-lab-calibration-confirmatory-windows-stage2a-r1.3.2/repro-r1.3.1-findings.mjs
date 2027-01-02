// Reproduces both Codex independent-review findings against UNTOUCHED Stage 2A R1.3.1 (read-only).
// Uses pure in-memory doubles and disposable temp dirs ONLY. Zero native builds/loads/processes.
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
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/v6-host-adapter.mjs';
import { observeWindowsBrokerRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/parent-watchdog.mjs';
import { createWindowsV6BrokerPort } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/windows-v6-broker-port.mjs';
import {
  WIN32_PIN_CONTRACT,
  createWindowsPinBridge,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/windows-pin-provider.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/storage-store.mjs';
import { runConfirmatoryPhysicalBatch } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKET_SHA = 'a'.repeat(64);
const flush = () => new Promise(r => setImmediate(r));
const FULL_V6_LIMITS = Object.freeze({ ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true });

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
function makeClock(start = 1000) {
  let now = start;
  return {
    nowMs: () => now,
    isoNow: () => new Date(1798329600000 + Math.floor(now)).toISOString(),
    end: start + 300000,
  };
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

async function main() {
  // F1: broker acknowledges shutdown and exits ONE event-loop turn later
  let alive = true;
  let killCalls = 0;
  let recv = null;
  const f1Transport = {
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
      setImmediate(() => { alive = false; });
      return JSON.stringify({ event: 'shutdown_ack', token, exiting: true });
    },
    isBrokerAlive: () => alive,
    killBroker: () => { killCalls += 1; alive = false; return true; },
  };
  const f1Port = createWindowsV6BrokerPort({
    transport: f1Transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile(),
  });
  const f1P = observeWindowsBrokerRole({
    port: f1Port, scheduler: { at: () => () => {} }, clock: makeClock(1000),
    request: { token: 'repro-r131-f1' }, allowSyntheticForTestOnly: true,
  });
  await flush();
  recv(JSON.stringify({
    event: 'exit', token: 'repro-r131-f1', exitCode: 0, signal: null, timedOut: false,
    terminationError: 0, frame: '{"status":"SUCCESS"}',
  }));
  const f1Res = await f1P;

  // F2: helper duplicates hParentPin, then returns mismatched dev -> no release sent, handle leaked, lock not retained
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-repro-r131-f2-'));
  let releaseCalls = 0;
  let parentHandleHeld = false;
  let thrownMsg = '';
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
            const st = fs.lstatSync(msg.path, { bigint: true });
            parentHandleHeld = true;
            return JSON.stringify({
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              contractVersion: WIN32_PIN_CONTRACT.contractVersion,
              pinId: 'pin-leak-01', canonicalPath: path.resolve(msg.path),
              hParentPin: 5151, dev: '999999999', ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            });
          }
          if (msg.cmd === 'release') {
            releaseCalls += 1;
            parentHandleHeld = false;
            return JSON.stringify({ ok: true, released: true, pinId: msg.pinId, parentHandleClosed: true, helperHandleClosed: true });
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
      clock: makeClock(1000),
      invocationId: 'inv-repro-r131-001',
      isDryRunForTestOnly: true,
    });
    thrownMsg = String(runRes.error ?? '');
    lockExists = fs.existsSync(path.join(dir, 'study.lock.json'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const findings = {
    F1_delayed_broker_shutdown_exit_failed: {
      reproduced: f1Res.ok === false && f1Res.reason === 'BROKER_STILL_ALIVE_AFTER_RELEASE' && killCalls === 1,
      ok: f1Res.ok,
      reason: f1Res.reason,
      killCalls,
    },
    F2_failed_pin_acquire_leaks_parent_handle: {
      reproduced:
        releaseCalls === 0 &&
        parentHandleHeld === true &&
        runRes?.studyLockRetained === false &&
        runRes?.failedUnitCleanup?.manualAuditRequired === false &&
        lockExists === false,
      releaseCalls,
      parentHandleHeld,
      thrownError: thrownMsg,
      studyLockRetained: runRes?.studyLockRetained ?? null,
      lockExists,
      manualAuditRequired: runRes?.failedUnitCleanup?.manualAuditRequired ?? null,
    },
  };
  const allReproduced = Object.values(findings).every(f => f.reproduced === true);
  const out = {
    format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_REPRO_R1_3_1',
    executedAt: new Date().toISOString(),
    targetCandidate: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1',
    allReproduced,
    findings,
  };
  const outPath = path.join(HERE, 'repro-r1.3.1-findings.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ allReproduced, sha256: crypto.createHash('sha256').update(fs.readFileSync(outPath)).digest('hex'), findings }, null, 2));
  if (!allReproduced) process.exit(1);
}

main();
