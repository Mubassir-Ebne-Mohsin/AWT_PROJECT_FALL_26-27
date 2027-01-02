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

export const WINDOWS_BROKER_CONTRACT = freeze({
  contractVersion: 'RL-SV-CONFIRMATORY-V6-BROKER-R1.3',
  qualifiedV6DllSha256: QUALIFIED_V6_DLL_SHA256,
  pinnedNodeSha256: PINNED_NODE_SHA256,
  pinnedPowerHelperSha256: PINNED_POWER_HELPER_SHA256,
  childMaxOldSpaceMiB: 128,
  maxObservedPeakJobCommitBytes: 201326592, // 192 MiB
  maxResultFrameBytes: RULES.maxResultBytes, // 2,097,152 B
  maxCommandLineChars: 32766,
  allowedEnvVars: freeze(['SystemRoot', 'WINDIR', 'TEMP', 'TMP']),
  commands: freeze(['open_suspended', 'resume', 'snapshot', 'terminate_tree', 'release', 'verify_bindings']),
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
  'verify_bindings_result',
  'resume_ack',
  'terminate_ack',
  'snapshot_result',
  'release_ack',
]);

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
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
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

  async function verify() {
    if (!bindingTargets || typeof bindingTargets !== 'object') {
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
      const remote = await transport.verifyBindings?.();
      if (remote === false) return false;
      return true;
    } catch {
      return false;
    }
  }

  async function openSuspended(req) {
    const token = req?.token;
    check(typeof token === 'string' && token.trim().length > 0, 'OBSERVER_TOKEN_REQUIRED');
    const ready = await transport.openSuspended({ token, workEnd: req.workEnd, request: req.request });
    return {
      assignedBeforeResume: ready?.assignedBeforeResume === true,
      killOnClose: ready?.killOnClose === true,
      token: ready?.token,
      dllSha256: ready?.dllSha256,
      limits: ready?.limits ?? { ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true },
      resume: recv => transport.resume(token, recv),
      terminateTree: () => transport.terminateTree(token),
      snapshot: async () => {
        const snap = await transport.snapshot(token);
        if (snap != null && typeof snap.peakJobCommitBytes === 'number' &&
            snap.peakJobCommitBytes > WINDOWS_BROKER_CONTRACT.maxObservedPeakJobCommitBytes) {
          return { ...snap, jobEmptyVerified: false, peakCommitExceeded: true };
        }
        return snap;
      },
      release: () => transport.release(token),
    };
  }

  const port = {
    syntheticOnly: true,
    liveWin32Qualified: false,
    verify,
    openSuspended,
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
