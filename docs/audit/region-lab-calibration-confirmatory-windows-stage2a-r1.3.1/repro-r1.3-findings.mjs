// Reproduces all Codex independent-review findings against UNTOUCHED Stage 2A R1.3 (read-only).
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
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3/v6-host-adapter.mjs';
import { observeWindowsBrokerRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3/parent-watchdog.mjs';
import { createWindowsV6BrokerPort } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3/windows-v6-broker-port.mjs';
import {
  WIN32_PIN_CONTRACT,
  createWindowsPinBridge,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3/windows-pin-provider.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const flush = () => new Promise(r => setImmediate(r));
const FULL_V6_LIMITS = Object.freeze({ ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true });
const VALID_EXIT_KIND = token => ({
  token,
  kind: 'exit',
  exitCode: 0,
  signal: null,
  timedOut: false,
  terminationError: 0,
  frame: JSON.stringify({ status: 'SUCCESS' }),
});
const VALID_EXIT_CSHARP = token => ({
  event: 'exit',
  token,
  exitCode: 0,
  signal: null,
  timedOut: false,
  terminationError: 0,
  frame: JSON.stringify({ status: 'SUCCESS' }),
});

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
function makeClock(initial = 1000) {
  let now = initial;
  return { nowMs: () => now, end: initial + 300000 };
}
function makeSched() {
  return { at: () => () => {} };
}
function makeTransport({ readyOverride, snapshotOverride, verifyBindings, includeVerify = true } = {}) {
  let alive = true;
  let resumeCalls = 0;
  let recv = null;
  const t = {
    send: () => {},
    openSuspended: async ({ token }) => {
      const base = {
        assignedBeforeResume: true,
        killOnClose: true,
        token,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        limits: { ...FULL_V6_LIMITS },
      };
      return readyOverride ? readyOverride(base, token) : base;
    },
    resume: async (token, r) => {
      resumeCalls += 1;
      recv = r;
      return true;
    },
    terminateTree: () => true,
    snapshot: async () => ({
      hasExited: true,
      stdioClosed: true,
      nativeHandlesClosed: true,
      active: 0,
      pids: [],
      jobEmptyVerified: true,
      tempRemoved: true,
      ...snapshotOverride,
    }),
    release: async () => {
      alive = false;
      return { released: true, closedNativeHandles: false, deletedTempDir: false };
    },
    isBrokerAlive: () => alive,
    killBroker: () => { alive = false; return true; },
  };
  if (includeVerify) t.verifyBindings = verifyBindings;
  return { transport: t, getResumeCalls: () => resumeCalls, getRecv: () => recv };
}

async function main() {
  // F1a: omitted limits substituted with expected defaults and resumed
  const f1aT = makeTransport({
    verifyBindings: async () => true,
    readyOverride: base => {
      const copy = { ...base };
      delete copy.limits;
      return copy;
    },
  });
  const f1aPort = createWindowsV6BrokerPort({ transport: f1aT.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  const f1aP = observeWindowsBrokerRole({ port: f1aPort, scheduler: makeSched(), clock: makeClock(), request: { token: 'repro-f1a' }, allowSyntheticForTestOnly: true });
  await flush();
  f1aT.getRecv()(VALID_EXIT_KIND('repro-f1a'));
  const f1aRes = await f1aP;

  // F1b: omitted, nonnumeric, and peakCommitOk: false all allowed continuation
  const f1bCases = {};
  for (const [label, snap] of [
    ['omitted', {}],
    ['nonnumeric', { peakJobCommitBytes: 'bad' }],
    ['peakCommitOkFalse', { peakJobCommitBytes: 100 * 1024 * 1024, peakCommitOk: false }],
  ]) {
    const bt = makeTransport({ verifyBindings: async () => true, snapshotOverride: snap });
    const pt = createWindowsV6BrokerPort({ transport: bt.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
    const pr = observeWindowsBrokerRole({ port: pt, scheduler: makeSched(), clock: makeClock(), request: { token: `repro-f1b-${label}` }, allowSyntheticForTestOnly: true });
    await flush();
    bt.getRecv()(VALID_EXIT_KIND(`repro-f1b-${label}`));
    const rr = await pr;
    f1bCases[label] = { ok: rr.ok, eligibleForContinuation: rr.eligibleForContinuation, reason: rr.reason };
  }

  // F2: remote verifyBindings absent, undefined, or parsed { verified: false } all returned true
  const f2Absent = await createWindowsV6BrokerPort({
    transport: makeTransport({ includeVerify: false }).transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile(),
  }).verify();
  const f2Undef = await createWindowsV6BrokerPort({
    transport: makeTransport({ verifyBindings: async () => undefined }).transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile(),
  }).verify();
  const f2VerifiedFalseObj = await createWindowsV6BrokerPort({
    transport: makeTransport({
      verifyBindings: async () => ({
        event: 'verify_bindings_result',
        token: 'tok',
        verified: false,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
      }),
    }).transport,
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashFile(),
  }).verify();

  // F3: pin bridge accepted mismatched check pinId and missing/false parentHandleClosed on release
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-repro-r13-'));
  let f3CheckMismatchAccepted = false;
  let f3ReleaseMissingAccepted = false;
  let f3ReleaseFalseAccepted = false;
  try {
    const colPath = path.join(tmpDir, 'col.json');
    fs.writeFileSync(colPath, '{"rows":[]}', 'utf8');
    const st = fs.lstatSync(colPath, { bigint: true });
    const mkBridge = releaseReply => createWindowsPinBridge({
      studyDir: tmpDir,
      syntheticTestOnly: true,
      transport: {
        sendSync(msg) {
          if (msg.cmd === 'acquire') {
            return {
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              pinId: 'pin-expected', canonicalPath: path.resolve(colPath),
              hParentPin: 1001, dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            };
          }
          if (msg.cmd === 'check') {
            return {
              ok: true, intact: true, status: WIN32_PIN_CONTRACT.okToken,
              pinId: 'pin-DIFFERENT', canonicalPath: path.resolve(colPath),
              dev: String(st.dev), ino: String(st.ino), size: String(st.size),
              released: false, nonDeletable: true, nonWritable: true, duplicatesHandleIntoParent: true,
            };
          }
          if (msg.cmd === 'release') return releaseReply;
          throw new Error('UNKNOWN');
        },
      },
    });
    const b1 = mkBridge({ ok: true, released: true });
    const p1 = b1.acquireReadPin(colPath);
    const chk = p1.assertPinIntact();
    f3CheckMismatchAccepted = chk.intact === true && chk.pinId === 'pin-expected';
    f3ReleaseMissingAccepted = p1.release() === true;

    const b2 = mkBridge({ ok: true, released: true, parentHandleClosed: false });
    const p2 = b2.acquireReadPin(colPath);
    f3ReleaseFalseAccepted = p2.release() === true;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // F4: valid C#-shaped event:"exit" rejected as WORKER_EXIT_UNVERIFIED
  const f4T = makeTransport({ verifyBindings: async () => true });
  const f4Port = createWindowsV6BrokerPort({ transport: f4T.transport, bindingTargets: makeBindingTargets(), hashFile: makeHashFile() });
  const f4P = observeWindowsBrokerRole({ port: f4Port, scheduler: makeSched(), clock: makeClock(), request: { token: 'repro-f4' }, allowSyntheticForTestOnly: true });
  await flush();
  f4T.getRecv()(VALID_EXIT_CSHARP('repro-f4'));
  const f4Res = await f4P;

  const findings = {
    F1a_omitted_limits_resumed: {
      reproduced: f1aT.getResumeCalls() === 1 && f1aRes.ok === true,
      resumeCalls: f1aT.getResumeCalls(),
      ok: f1aRes.ok,
      eligibleForContinuation: f1aRes.eligibleForContinuation,
    },
    F1b_missing_or_invalid_peak_memory_allowed: {
      reproduced: Object.values(f1bCases).every(c => c.ok === true && c.eligibleForContinuation === true),
      cases: f1bCases,
    },
    F2_unverified_remote_binding_passed: {
      reproduced: f2Absent === true && f2Undef === true && f2VerifiedFalseObj === true,
      absentVerifyBindings: f2Absent,
      undefinedReply: f2Undef,
      verifiedFalseObject: f2VerifiedFalseObj,
    },
    F3_pin_bridge_mismatch_and_unverified_release: {
      reproduced: f3CheckMismatchAccepted && f3ReleaseMissingAccepted && f3ReleaseFalseAccepted,
      checkMismatchAccepted: f3CheckMismatchAccepted,
      releaseMissingParentHandleClosedAccepted: f3ReleaseMissingAccepted,
      releaseFalseParentHandleClosedAccepted: f3ReleaseFalseAccepted,
    },
    F4_csharp_exit_event_rejected: {
      reproduced: f4Res.ok === false && f4Res.reason === 'WORKER_EXIT_UNVERIFIED',
      ok: f4Res.ok,
      reason: f4Res.reason,
    },
  };
  const allReproduced = Object.values(findings).every(f => f.reproduced === true);
  const out = {
    format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_REPRO_R1_3',
    executedAt: new Date().toISOString(),
    targetCandidate: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3',
    allReproduced,
    findings,
  };
  const outPath = path.join(HERE, 'repro-r1.3-findings.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ allReproduced, sha256: crypto.createHash('sha256').update(fs.readFileSync(outPath)).digest('hex'), findings }, null, 2));
  if (!allReproduced) process.exit(1);
}

main();
