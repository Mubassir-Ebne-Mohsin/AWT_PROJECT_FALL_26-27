// Windows V6 NDJSON Broker Port Adapter (Stage 2A, Design R10 d84e6ad1...).
// Covers GAP-1..GAP-6 and GAP-8. SOURCE-ONLY: no real process spawning, DLL loading, or Job Objects.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RULES, CONFIRMATORY_LIMITS, check, freeze } from './contract.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from './v6-host-adapter.mjs';
import { registerWindowsBrokerPort } from './parent-watchdog.mjs';
import {
  STAGE4_QUALIFICATION_PINS,
  assertWindowsBackslashPath,
  validateLiveBrokerQualificationProof,
  validateLiveObserverQualificationProof,
} from './stage4-qualification-pins.mjs';
import { createLiveBrokerTransport } from './live-broker-transport.mjs';

export const WINDOWS_BROKER_CONTRACT = freeze({
  contractVersion: 'RL-SV-CONFIRMATORY-V6-BROKER-R1.3.5',
  qualifiedV6DllSha256: QUALIFIED_V6_DLL_SHA256,
  pinnedNodeSha256: PINNED_NODE_SHA256,
  pinnedPowerHelperSha256: PINNED_POWER_HELPER_SHA256,
  childMaxOldSpaceMiB: 128,
  maxObservedPeakJobCommitBytes: 201326592, // 192 MiB
  maxResultFrameBytes: RULES.maxResultBytes, // 2,097,152 B
  maxCommandLineChars: 32766,
  allowedEnvVars: freeze(['SystemRoot', 'WINDIR', 'TEMP', 'TMP']),
  commands: freeze(['open_suspended', 'resume', 'snapshot', 'terminate_tree', 'release', 'verify_bindings', 'shutdown']),
  events: freeze(['suspended_ready', 'tree_change', 'exit', 'broker_error']),
  requiredBindingTargets: freeze([
    'qualifiedV6Dll',
    'pinnedNodeExe',
    'brokerExecutable',
    'pinnedPowerHelper',
    'protectedV2EngineSources',
  ]),
  liveWin32Qualified: false,
});

const ALLOWED_COMMANDS = new Set(WINDOWS_BROKER_CONTRACT.commands);
const ALLOWED_EVENTS = new Set([
  ...WINDOWS_BROKER_CONTRACT.events,
  'progress',
  'verify_bindings_result',
  'resume_ack',
  'terminate_ack',
  'snapshot_result',
  'release_ack',
  'shutdown_ack',
]);

const EVENT_TO_KIND = freeze({
  exit: 'exit',
  tree_change: 'tree-change',
  progress: 'progress',
  broker_error: 'broker-error',
});

export function validateV6LimitsStrict(limits) {
  return (
    limits != null &&
    typeof limits === 'object' &&
    !Array.isArray(limits) &&
    limits.flags === EXPECTED_V6_JOB_LIMITS.flags &&
    limits.killOnJobClose === true &&
    limits.jobCommitBytes === EXPECTED_V6_JOB_LIMITS.jobCommitBytes &&
    limits.processCommitBytes === EXPECTED_V6_JOB_LIMITS.processCommitBytes &&
    limits.activeProcessLimit === EXPECTED_V6_JOB_LIMITS.activeProcessLimit
  );
}

export function validatePeakCommitSnapshot(snap) {
  if (snap == null || typeof snap !== 'object' || Array.isArray(snap)) return false;
  const peak = snap.peakJobCommitBytes;
  return (
    typeof peak === 'number' &&
    Number.isSafeInteger(peak) &&
    peak >= 0 &&
    peak <= WINDOWS_BROKER_CONTRACT.maxObservedPeakJobCommitBytes &&
    snap.peakCommitOk === true
  );
}

export function translateBrokerEventForWatchdog(rawEventOrLine) {
  const obj = typeof rawEventOrLine === 'string'
    ? parseBrokerEventLine(rawEventOrLine)
    : rawEventOrLine;
  check(obj != null && typeof obj === 'object' && !Array.isArray(obj), 'BROKER_EVENT_OBJECT_REQUIRED');

  const hasEvent = Object.prototype.hasOwnProperty.call(obj, 'event') && obj.event !== undefined;
  const hasKind = Object.prototype.hasOwnProperty.call(obj, 'kind') && obj.kind !== undefined;
  let kind;
  if (hasEvent) {
    check(typeof obj.event === 'string' && Object.prototype.hasOwnProperty.call(EVENT_TO_KIND, obj.event), `BROKER_EVENT_FORBIDDEN:${String(obj.event)}`);
    kind = EVENT_TO_KIND[obj.event];
    if (hasKind) {
      check(obj.kind === kind, `BROKER_EVENT_KIND_CONFLICT:${obj.event}:${String(obj.kind)}`);
    }
  } else if (hasKind) {
    check(
      obj.kind === 'exit' || obj.kind === 'tree-change' || obj.kind === 'progress' || obj.kind === 'broker-error',
      `BROKER_EVENT_KIND_INVALID:${String(obj.kind)}`
    );
    kind = obj.kind;
  } else {
    throw new Error('BROKER_EVENT_KIND_MISSING');
  }

  const out = {
    token: obj.token,
    kind,
  };
  if (Object.prototype.hasOwnProperty.call(obj, 'exitCode')) out.exitCode = obj.exitCode;
  if (Object.prototype.hasOwnProperty.call(obj, 'signal')) out.signal = obj.signal;
  if (Object.prototype.hasOwnProperty.call(obj, 'timedOut')) out.timedOut = obj.timedOut;
  if (Object.prototype.hasOwnProperty.call(obj, 'terminationError')) out.terminationError = obj.terminationError;
  if (Object.prototype.hasOwnProperty.call(obj, 'code')) out.code = obj.code;
  if (Object.prototype.hasOwnProperty.call(obj, 'frameError') && obj.frameError != null) {
    out.frameError = obj.frameError;
    out.frame = null;
  } else if (Object.prototype.hasOwnProperty.call(obj, 'frame')) {
    out.frame = obj.frame;
  }
  return out;
}

function parseTransportReply(raw, expectedEvent, expectedToken, { requireEvent = false, requireToken = false } = {}) {
  let obj;
  if (typeof raw === 'string') {
    obj = parseBrokerEventLine(raw);
  } else if (raw != null && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw;
  } else {
    return null;
  }
  if (requireEvent || (Object.prototype.hasOwnProperty.call(obj, 'event') && obj.event !== undefined)) {
    if (obj.event !== expectedEvent) return null;
  }
  if (requireToken || (Object.prototype.hasOwnProperty.call(obj, 'token') && obj.token !== undefined)) {
    if (obj.token !== expectedToken) return null;
  }
  return obj;
}

function isInsideDir(dir, target) {
  const normDir = path.resolve(dir).replace(/[\\/]+$/, '') + path.sep;
  const normTarget = path.resolve(target);
  return normTarget.toLowerCase().startsWith(normDir.toLowerCase()) ||
    normTarget.toLowerCase() === path.resolve(dir).toLowerCase();
}

export function buildChildLaunchSpec({
  roleFilePath,
  ownedDirectory,
  nodeExePath,
  workerScriptPath,
  systemRoot = 'C:\\Windows',
  windir = 'C:\\Windows',
}) {
  check(typeof ownedDirectory === 'string' && ownedDirectory.length > 0, 'OWNED_DIR_REQUIRED');
  check(typeof roleFilePath === 'string' && isInsideDir(ownedDirectory, roleFilePath), 'ROLE_FILE_OUTSIDE_OWNED_DIR');
  check(typeof nodeExePath === 'string' && path.basename(nodeExePath).toLowerCase() === 'node.exe', 'NODE_EXE_REQUIRED');
  check(typeof workerScriptPath === 'string' && workerScriptPath.length > 0, 'WORKER_SCRIPT_REQUIRED');

  const args = [
    `--max-old-space-size=${WINDOWS_BROKER_CONTRACT.childMaxOldSpaceMiB}`,
    workerScriptPath,
    roleFilePath,
  ];
  const approxCmdLen = nodeExePath.length + 2 + args.reduce((sum, a) => sum + a.length + 3, 0);
  check(approxCmdLen <= WINDOWS_BROKER_CONTRACT.maxCommandLineChars, 'COMMAND_LINE_TOO_LARGE');

  const env = [
    `SystemRoot=${systemRoot}`,
    `WINDIR=${windir}`,
    `TEMP=${ownedDirectory}`,
    `TMP=${ownedDirectory}`,
  ];
  return freeze({
    nodeExePath,
    args: freeze(args),
    cwd: ownedDirectory,
    ownedDirectory,
    stdoutPath: path.join(ownedDirectory, 'stdout.ndjson'),
    stderrPath: path.join(ownedDirectory, 'stderr.log'),
    env: freeze(env),
    expectedNodeSha256: PINNED_NODE_SHA256,
    maxObservedPeakJobCommitBytes: WINDOWS_BROKER_CONTRACT.maxObservedPeakJobCommitBytes,
  });
}

export function encodeBrokerCommand(payload) {
  check(payload != null && typeof payload === 'object' && !Array.isArray(payload), 'BROKER_CMD_OBJECT_REQUIRED');
  check(ALLOWED_COMMANDS.has(payload.cmd), `BROKER_CMD_FORBIDDEN:${payload.cmd}`);
  check(typeof payload.token === 'string' && payload.token.trim().length > 0, 'BROKER_CMD_TOKEN_REQUIRED');
  const line = JSON.stringify(payload);
  check(Buffer.byteLength(line, 'utf8') <= 65536, 'BROKER_CMD_LINE_TOO_LARGE');
  return `${line}\n`;
}

export function parseBrokerEventLine(rawLine) {
  check(typeof rawLine === 'string' && rawLine.length > 0, 'BROKER_EVENT_EMPTY');
  const line = rawLine.trim();
  check(line.length > 0, 'BROKER_EVENT_EMPTY');
  const obj = JSON.parse(line);
  check(obj != null && typeof obj === 'object' && !Array.isArray(obj), 'BROKER_EVENT_OBJECT_REQUIRED');
  check(ALLOWED_EVENTS.has(obj.event), `BROKER_EVENT_FORBIDDEN:${obj.event}`);
  check(typeof obj.token === 'string' && obj.token.trim().length > 0, 'BROKER_EVENT_TOKEN_REQUIRED');
  if (obj.event === 'exit') {
    check(!('commandLine' in obj) && !('stdoutPath' in obj) && !('stderrPath' in obj), 'BROKER_EXIT_LEAKS_PATH_OR_CMD');
    if (obj.frame != null) {
      check(typeof obj.frame === 'string', 'BROKER_EXIT_FRAME_NOT_STRING');
      check(Buffer.byteLength(obj.frame, 'utf8') <= WINDOWS_BROKER_CONTRACT.maxResultFrameBytes, 'BROKER_EXIT_FRAME_OVERSIZE');
    }
  }
  return obj;
}

function defaultHashFile(filePath) {
  const st = fs.lstatSync(filePath);
  check(!st.isSymbolicLink() && st.isFile(), `HASH_TARGET_UNSAFE:${filePath}`);
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function buildBrokerPortHandlers({ transport, bindingTargets, hashFile }) {

  async function verify({ token, phase = 'PRE_LAUNCH' } = {}) {
    if (!bindingTargets || typeof bindingTargets !== 'object') {
      return false;
    }
    if (typeof token !== 'string' || token.trim().length === 0) {
      return false;
    }
    try {
      for (const key of WINDOWS_BROKER_CONTRACT.requiredBindingTargets) {
        const entry = bindingTargets[key];
        if (!entry || typeof entry !== 'object') return false;
        const files = Array.isArray(entry.files) ? entry.files : [entry];
        if (files.length === 0) return false;
        for (const f of files) {
          if (typeof f?.path !== 'string' || typeof f?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(f.sha256)) {
            return false;
          }
          const actual = await hashFile(f.path);
          if (actual !== f.sha256) return false;
        }
      }
      if (phase === 'POST_FAILURE' && typeof transport.isBrokerAlive === 'function') {
        try {
          if (transport.isBrokerAlive() === false) return true;
        } catch {
          return false;
        }
      }
      if (typeof transport.verifyBindings !== 'function') {
        return false;
      }
      const rawReply = await transport.verifyBindings({ token, phase });
      const reply = parseTransportReply(rawReply, 'verify_bindings_result', token, {
        requireEvent: true,
        requireToken: true,
      });
      if (!reply) return false;
      return (
        reply.verified === true &&
        reply.dllSha256 === QUALIFIED_V6_DLL_SHA256 &&
        reply.nodeSha256 === PINNED_NODE_SHA256 &&
        reply.powerHelperSha256 === PINNED_POWER_HELPER_SHA256
      );
    } catch {
      return false;
    }
  }

  async function openSuspended(req) {
    const token = req?.token;
    check(typeof token === 'string' && token.trim().length > 0, 'OBSERVER_TOKEN_REQUIRED');
    const rawReady = await transport.openSuspended({ token, workEnd: req.workEnd, request: req.request });
    const ready = parseTransportReply(rawReady, 'suspended_ready', token);
    check(ready != null, 'JOB_READY_REPLY_INVALID');
    return {
      assignedBeforeResume: ready?.assignedBeforeResume === true,
      killOnClose: ready?.killOnClose === true,
      token: ready?.token,
      dllSha256: ready?.dllSha256,
      limits: ready?.limits ?? null,
      resume: async recv => {
        const wrappedRecv = rawEvt => recv(translateBrokerEventForWatchdog(rawEvt));
        const res = await transport.resume(token, wrappedRecv);
        if (res === true) return true;
        const parsed = parseTransportReply(res, 'resume_ack', token, { requireEvent: true, requireToken: true });
        return parsed?.resumed === true;
      },
      terminateTree: async () => {
        const res = await transport.terminateTree(token);
        if (res === true) return true;
        const parsed = parseTransportReply(res, 'terminate_ack', token, { requireEvent: true, requireToken: true });
        return parsed?.requested === true;
      },
      snapshot: async () => {
        const rawSnap = await transport.snapshot(token);
        const snap = parseTransportReply(rawSnap, 'snapshot_result', token);
        if (!snap) {
          return {
            peakCommitOk: false,
            peakCommitVerified: false,
            jobEmptyVerified: false,
            peakCommitExceeded: true,
          };
        }
        if (!validatePeakCommitSnapshot(snap)) {
          return {
            ...snap,
            peakCommitOk: false,
            peakCommitVerified: false,
            jobEmptyVerified: false,
            peakCommitExceeded: true,
          };
        }
        return {
          ...snap,
          peakCommitOk: true,
          peakCommitVerified: true,
        };
      },
      release: async () => {
        const rawRel = await transport.release(token);
        return parseTransportReply(rawRel, 'release_ack', token);
      },
    };
  }

  async function shutdownBroker({ token, isCancelled, registerCancel } = {}) {
    if (typeof token !== 'string' || token.trim().length === 0) {
      return { ok: false, ackOk: false, exited: false, liveness: 'UNKNOWN' };
    }
    const readLiveness = () => {
      try {
        const fn = transport?.isBrokerAlive;
        if (typeof fn !== 'function') return 'UNKNOWN';
        const v = fn.call(transport);
        if (v === false) return 'EXITED';
        if (v === true) return 'ALIVE';
        return 'UNKNOWN';
      } catch {
        return 'UNKNOWN';
      }
    };
    let ackOk = false;
    try {
      if (typeof transport.shutdown === 'function') {
        const raw = await transport.shutdown(token);
        if (raw === true) {
          ackOk = true;
        } else {
          const parsed = parseTransportReply(raw, 'shutdown_ack', token, { requireEvent: true, requireToken: true });
          ackOk = parsed?.exiting === true;
        }
      } else if (typeof transport.closeStdin === 'function') {
        await transport.closeStdin();
        ackOk = true;
      }
    } catch {
      return { ok: false, ackOk: false, exited: false, liveness: readLiveness() };
    }
    if (!ackOk) {
      return { ok: false, ackOk: false, exited: false, liveness: readLiveness() };
    }

    const initialLiv = readLiveness();
    if (initialLiv === 'EXITED') {
      return { ok: true, ackOk: true, exited: true, liveness: 'EXITED' };
    }
    if (initialLiv === 'UNKNOWN') {
      return { ok: false, ackOk: true, exited: false, liveness: 'UNKNOWN' };
    }

    // Broker acknowledged shutdown and is still alive; wait cancellably within caller's F1 deadline.
    if (typeof transport.waitForExit === 'function') {
      let cancelResolve = null;
      const cancelPromise = new Promise(r => { cancelResolve = r; });
      let cancelledNow = isCancelled?.() === true;
      if (typeof registerCancel === 'function') {
        registerCancel(() => {
          cancelledNow = true;
          if (cancelResolve) cancelResolve({ __cancelled: true });
        });
      }
      if (cancelledNow) {
        return { ok: false, ackOk: true, exited: false, cancelled: true, liveness: readLiveness() };
      }
      const exitPromise = Promise.resolve()
        .then(() => transport.waitForExit({ token }))
        .catch(() => ({ __waitError: true }));
      const raced = await Promise.race([exitPromise, cancelPromise]);
      if (raced?.__cancelled === true || isCancelled?.() === true) {
        return { ok: false, ackOk: true, exited: false, cancelled: true, liveness: readLiveness() };
      }
      const finalLiv = readLiveness();
      return { ok: finalLiv === 'EXITED', ackOk: true, exited: finalLiv === 'EXITED', liveness: finalLiv };
    }

    let cancelled = isCancelled?.() === true;
    let wake = null;
    if (typeof registerCancel === 'function') {
      registerCancel(() => {
        cancelled = true;
        if (wake) {
          const fn = wake;
          wake = null;
          fn();
        }
      });
    }
    while (!cancelled && isCancelled?.() !== true) {
      const liv = readLiveness();
      if (liv === 'EXITED') {
        return { ok: true, ackOk: true, exited: true, liveness: 'EXITED' };
      }
      if (liv === 'UNKNOWN') {
        return { ok: false, ackOk: true, exited: false, liveness: 'UNKNOWN' };
      }
      await new Promise(resolve => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          if (wake === done) wake = null;
          resolve();
        };
        wake = done;
        setImmediate(done);
      });
    }
    const finalLiv = readLiveness();
    return {
      ok: finalLiv === 'EXITED',
      ackOk: true,
      exited: finalLiv === 'EXITED',
      cancelled: true,
      liveness: finalLiv,
    };
  }

  return { verify, openSuspended, shutdownBroker };
}

export function createWindowsV6BrokerPort({
  transport = null,
  bindingTargets = null,
  hashFile = defaultHashFile,
  getFitBinding = null,
  syntheticTestOnly = true,
} = {}) {
  // Stage 2A strictly forbids spawning a real CLR broker process.
  check(syntheticTestOnly === true, 'STAGE2A_REAL_PROCESS_LAUNCH_FORBIDDEN');
  check(transport != null && typeof transport === 'object', 'STAGE2A_BROKER_TRANSPORT_DOUBLE_REQUIRED');
  check(typeof transport.send === 'function', 'BROKER_TRANSPORT_SEND_REQUIRED');

  const { verify, openSuspended, shutdownBroker } = buildBrokerPortHandlers({
    transport,
    bindingTargets,
    hashFile,
  });

  const port = {
    syntheticOnly: true,
    liveWin32Qualified: false,
    verify,
    openSuspended,
    shutdownBroker,
    isBrokerAlive: () => transport.isBrokerAlive(),
    killBroker: () => transport.killBroker(),
    ...(typeof getFitBinding === 'function' ? { getFitBinding: () => getFitBinding() } : {}),
  };

  registerWindowsBrokerPort(port, { syntheticTestOnly: true });
  return Object.freeze(port);
}

/**
 * Standalone completion observer contract (GAP-8).
 * Enforces <= 5,000 ms post-ack allowance and stays explicitly marked syntheticTestOnly
 * until Stage 2B/3 live qualification.
 */
export function createStandaloneCompletionObserver({
  clock,
  supervisorAckAllowanceMs = CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
  onAck = null,
  syntheticTestOnly = true,
} = {}) {
  check(syntheticTestOnly === true, 'STAGE2A_LIVE_OBSERVER_QUALIFICATION_FORBIDDEN');
  check(clock != null && typeof clock.nowMs === 'function', 'OBSERVER_CLOCK_REQUIRED');
  check(
    Number.isFinite(supervisorAckAllowanceMs) &&
      supervisorAckAllowanceMs > 0 &&
      supervisorAckAllowanceMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    'OBSERVER_ACK_ALLOWANCE_INVALID'
  );

  function observer(ctx) {
    const startMs = clock.nowMs();
    check(Number.isFinite(startMs), 'OBSERVER_CLOCK_INVALID');
    if (typeof onAck === 'function') onAck(ctx);
    const endMs = clock.nowMs();
    check(Number.isFinite(endMs) && endMs >= startMs, 'OBSERVER_CLOCK_INVALID');
    const observedPostAckMs = endMs - startMs;
    check(observedPostAckMs <= supervisorAckAllowanceMs, `SUPERVISOR_ACK_ALLOWANCE_EXCEEDED:${observedPostAckMs}`);
    return freeze({
      acknowledged: true,
      observedPostAckMs,
      supervisorAckAllowanceMs,
      eligibleForContinuation: false,
      observerMode: 'STAGE2A_STANDALONE_SYNTHETIC',
    });
  }
  observer.isSyntheticTestOnly = true;
  observer.liveQualified = false;
  return observer;
}

/**
 * Stage 4 live-qualified V6 NDJSON broker port factory.
 * Requires verified Stage 2B qualification proof AND exact on-disk SHA-256 verification
 * of broker.exe, qualified V6 DLL, pinned node.exe, and pinned power helper BEFORE launch.
 * Zero fallback to synthetic mode.
 */
export async function createLiveQualifiedWindowsV6BrokerPort({
  brokerExePath,
  v6DllPath,
  nodeExePath,
  powerHelperPath,
  bindingTargets = null,
  qualificationProof,
  hashFile = defaultHashFile,
  transportFactory = createLiveBrokerTransport,
  getFitBinding = null,
  allowInjectedDoublesForTestOnly = false,
} = {}) {
  const verifiedProof = validateLiveBrokerQualificationProof(qualificationProof);
  assertWindowsBackslashPath(brokerExePath, 'brokerExePath');
  assertWindowsBackslashPath(v6DllPath, 'v6DllPath');
  assertWindowsBackslashPath(nodeExePath, 'nodeExePath');
  assertWindowsBackslashPath(powerHelperPath, 'powerHelperPath');
  check(typeof hashFile === 'function', 'HASH_FILE_FN_REQUIRED');
  check(typeof transportFactory === 'function', 'TRANSPORT_FACTORY_REQUIRED');

  const usesInjectedDoubles =
    hashFile !== defaultHashFile || transportFactory !== createLiveBrokerTransport;
  if (usesInjectedDoubles && allowInjectedDoublesForTestOnly !== true) {
    throw new Error('LIVE_BROKER_INJECTED_DOUBLE_FORBIDDEN');
  }

  const expectedExeHashes = [
    ['brokerExePath', brokerExePath, STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256],
    ['v6DllPath', v6DllPath, QUALIFIED_V6_DLL_SHA256],
    ['nodeExePath', nodeExePath, PINNED_NODE_SHA256],
    ['powerHelperPath', powerHelperPath, PINNED_POWER_HELPER_SHA256],
  ];
  for (const [label, filePath, expectedSha] of expectedExeHashes) {
    const actualSha = await hashFile(filePath);
    check(actualSha === expectedSha, `LIVE_BROKER_ARTIFACT_HASH_MISMATCH:${label}`);
  }

  const transport = transportFactory({
    brokerExePath,
    v6DllPath,
    nodeExePath,
    powerHelperPath,
    encodeCommand: encodeBrokerCommand,
    parseEventLine: parseBrokerEventLine,
  });
  check(transport != null && typeof transport === 'object' && typeof transport.send === 'function', 'LIVE_BROKER_TRANSPORT_INVALID');

  const { verify, openSuspended, shutdownBroker } = buildBrokerPortHandlers({
    transport,
    bindingTargets,
    hashFile,
  });

  // Injected doubles can NEVER produce a liveWin32Qualified: true port.
  if (usesInjectedDoubles) {
    const testPort = {
      syntheticOnly: true,
      liveWin32Qualified: false,
      injectedTestDoublesUsed: true,
      stage2bVerificationSha256: verifiedProof.stage2bVerificationSha256,
      verify,
      openSuspended,
      shutdownBroker,
      isBrokerAlive: () => transport.isBrokerAlive(),
      killBroker: () => transport.killBroker(),
      ...(typeof getFitBinding === 'function' ? { getFitBinding: () => getFitBinding() } : {}),
    };
    registerWindowsBrokerPort(testPort, { syntheticTestOnly: true });
    return Object.freeze(testPort);
  }

  const port = {
    syntheticOnly: false,
    liveWin32Qualified: true,
    stage2bVerificationSha256: verifiedProof.stage2bVerificationSha256,
    verify,
    openSuspended,
    shutdownBroker,
    isBrokerAlive: () => transport.isBrokerAlive(),
    killBroker: () => transport.killBroker(),
    ...(typeof getFitBinding === 'function' ? { getFitBinding: () => getFitBinding() } : {}),
  };

  registerWindowsBrokerPort(port, { syntheticTestOnly: false, liveQualificationProof: verifiedProof });
  return Object.freeze(port);
}

/**
 * Stage 4 live-qualified standalone completion observer (requires Stage 2B + Stage 3 proofs).
 * Enforces finite monotonic clock and <= 5,000 ms post-ack allowance.
 */
export function createLiveStandaloneCompletionObserver({
  clock,
  supervisorAckAllowanceMs = CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
  onAck = null,
  qualificationProof,
} = {}) {
  const verifiedProof = validateLiveObserverQualificationProof(qualificationProof);
  check(clock != null && typeof clock.nowMs === 'function', 'OBSERVER_CLOCK_REQUIRED');
  check(
    Number.isFinite(supervisorAckAllowanceMs) &&
      supervisorAckAllowanceMs > 0 &&
      supervisorAckAllowanceMs <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    'OBSERVER_ACK_ALLOWANCE_INVALID'
  );

  function observer(ctx) {
    const startMs = clock.nowMs();
    check(Number.isFinite(startMs), 'OBSERVER_CLOCK_INVALID');
    if (typeof onAck === 'function') onAck(ctx);
    const endMs = clock.nowMs();
    check(Number.isFinite(endMs) && endMs >= startMs, 'OBSERVER_CLOCK_INVALID');
    const observedPostAckMs = endMs - startMs;
    check(observedPostAckMs <= supervisorAckAllowanceMs, `SUPERVISOR_ACK_ALLOWANCE_EXCEEDED:${observedPostAckMs}`);
    return freeze({
      acknowledged: true,
      observedPostAckMs,
      supervisorAckAllowanceMs,
      eligibleForContinuation: false,
      observerMode: 'LIVE_PARENT_OBSERVER',
      syntheticTestOnly: false,
      stage2bVerificationSha256: verifiedProof.stage2bVerificationSha256,
      stage3VerificationSha256: verifiedProof.stage3VerificationSha256,
    });
  }
  observer.isSyntheticTestOnly = false;
  observer.liveQualified = true;
  return observer;
}
