// Stage 5C Disposable Qualification Probe R2 (GAP-5C-1..GAP-5C-4).
// Uses parent-side one-time V2 transpilation + zero-TypeScript child worker (stage5-offline-worker-r2.mjs).
// Single-attempt (automaticRetry: false), disposable temp dirs, synthetic smoke fits only.
// Zero edits to stage5c-qual-r1/, stage5c-offline-r1..r1.2, stage5-prep-r1/, frozen r1.4/,
// binding.mjs, V6WatchdogBroker.exe, confirmatory-r3, or exec-r3-p14/.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { verifyBaseline } from '../../../calibration/region-lab/pilots/service-variability-r2/binding.mjs';
import {
  adaptConfirmatoryProducerOutcome,
  check,
  freeze,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  createLiveBrokerTransport,
  createRealMonotonicClock,
  createRealScheduler,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/live-broker-transport.mjs';
import {
  isWatchdogPortLiveQualified,
  observeWindowsBrokerRole,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/parent-watchdog.mjs';
import { buildCanonicalQualificationProofObject } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import { serializeCompactCanonical } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import {
  buildChildLaunchSpec,
  createLiveQualifiedWindowsV6BrokerPort,
  createWindowsV6BrokerPort,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';
import { verifyStagedManifest } from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs';
import {
  DEFAULT_REPO_ROOT,
  STAGE5_PINNED_V2_SOURCES,
  hashRegularFileSync,
  runStage5HostPreflight,
  verifyV2EngineSources,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import {
  DEFAULT_STAGED_MANIFEST_PATH,
  STAGE5_OFFLINE_WORKER_EXPECTED_SHA256,
  createLiveDuringHostMonitor,
} from '../region-lab-calibration-confirmatory-stage5c-offline-r1.2/stage5c-offline-runner.mjs';
import {
  validateDuringHostSampleBatch,
  validateWorkerOutcomeFrame,
} from '../region-lab-calibration-confirmatory-stage5c-offline-r1.2/stage5c-offline-slot-core.mjs';
import {
  PEAK_COMMIT_TELEMETRY_ROLES,
  QUAL_CONSTANTS,
  QUAL_PACKET_SHA256,
  QUAL_ROLES,
  buildQualSmokeFitsMap,
  compute252WallProjection,
  evaluateStage5cQualGaps,
  stripRolePurpose,
} from '../region-lab-calibration-confirmatory-stage5c-qual-r1/stage5c-qual-lib.mjs';
import { writeVerifiedV2TranspiledBundle } from './v2-transpiled-bundle.mjs';

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)).replace(/\//g, '\\'));

export const STAGE5C_R1_2_CORE_SHA256 =
  '77d7e6ec0a169fc205a8b8fe34cf4413e1b723c10db41274e3eb20f7f0dc56ce';
export const STAGE5C_R1_2_RUNNER_SHA256 =
  '35601c0a9bf37fb7f8d82f79403b687800bc0f940a49e5ed2ebce19c633f4c77';

export const EXEC_R3_OFFLINE_TEMPLATES = freeze({
  'continuation.heldout-3-to-offline.json':
    'c8db23487209e7293d803996234314dc63cea17c868296a2b824b24783f698b4',
  'continuation.offline-1-to-offline-2.json':
    'f3919618a68a177d08307ca46312d0079924fdfcbf82a099a2035d88a2ef1459',
});

export const QUAL_R1_PRESERVED_FILES = freeze({
  'attempt.stage5c-qual.json': '44af45e78ea025ddfe57d21fc3e70ecf245c2fbd97521b28a46504a963d00908',
  'stage5c-qual-result.json': '826984b352a0c3953f55d6eb85c2b65718a0c1b05da0eb3bff63432f25b6b283',
});

const ATTEMPT_FILENAME = 'attempt.stage5c-qual-r2.json';
const RESULT_FILENAME = 'stage5c-qual-r2-result.json';

function safeErrMsg(err, fallback = 'UNKNOWN_ERROR') {
  try {
    if (err == null) return fallback;
    if (typeof err === 'string') return err.length > 0 ? err : fallback;
    if (typeof err === 'object' && typeof err.message === 'string' && err.message.length > 0) return err.message;
    const s = String(err);
    return s.length > 0 ? s : fallback;
  } catch {
    return fallback;
  }
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function tryRemoveDir(dirPath) {
  try {
    if (dirPath && fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {
    // Best-effort cleanup; final existence check records residual.
  }
}

function writeAtomicJson(filePath, obj) {
  const winPath = String(filePath).replace(/\//g, '\\');
  const buf = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  const dir = path.win32.dirname(winPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${winPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    let off = 0;
    while (off < buf.length) {
      const n = fs.writeSync(fd, buf, off, buf.length - off);
      check(Number.isInteger(n) && n > 0, `SHORT_WRITE:${winPath}`);
      off += n;
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, winPath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
  return { path: winPath, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}

function readJsonRegularFile(filePath, label) {
  const winPath = String(filePath).replace(/\//g, '\\');
  const st = fs.lstatSync(winPath);
  check(!st.isSymbolicLink() && st.isFile(), `FILE_TARGET_UNSAFE:${label}:${winPath}`);
  return JSON.parse(fs.readFileSync(winPath, 'utf8').replace(/^\uFEFF/, ''));
}

function makeInvocationId(prefix) {
  const stamp = Date.now().toString(36);
  const rand = crypto.randomBytes(4).toString('hex');
  return `${prefix}_${stamp}_${rand}`.slice(0, 64);
}

function resolveArtifactPaths(artifactsResult) {
  return {
    brokerExePath: artifactsResult.artifacts?.v6BrokerExe?.path,
    pinHelperExePath: artifactsResult.artifacts?.pinHelperExe?.path,
    v6DllPath: artifactsResult.artifacts?.v6Dll?.path,
    nodeExePath: artifactsResult.artifacts?.nodeExe?.path,
    powerHelperPath: artifactsResult.artifacts?.powerHelperExe?.path,
    brokerExeSha256: artifactsResult.artifacts?.v6BrokerExe?.expectedSha256,
    v6DllSha256: artifactsResult.artifacts?.v6Dll?.expectedSha256,
    nodeExeSha256: artifactsResult.artifacts?.nodeExe?.expectedSha256,
    powerHelperSha256: artifactsResult.artifacts?.powerHelperExe?.expectedSha256,
  };
}

function buildBindingTargets(repoRoot, artifactPaths) {
  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  return {
    qualifiedV6Dll: { path: artifactPaths.v6DllPath, sha256: artifactPaths.v6DllSha256 },
    pinnedNodeExe: { path: artifactPaths.nodeExePath, sha256: artifactPaths.nodeExeSha256 },
    brokerExecutable: { path: artifactPaths.brokerExePath, sha256: artifactPaths.brokerExeSha256 },
    pinnedPowerHelper: { path: artifactPaths.powerHelperPath, sha256: artifactPaths.powerHelperSha256 },
    protectedV2EngineSources: {
      files: [
        {
          path: path.win32.join(resolvedRoot, STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.relPath),
          sha256: STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.sha256,
        },
        {
          path: path.win32.join(resolvedRoot, STAGE5_PINNED_V2_SOURCES.regionalEngineV2Ts.relPath),
          sha256: STAGE5_PINNED_V2_SOURCES.regionalEngineV2Ts.sha256,
        },
      ],
    },
  };
}

async function ensureBrokerExitedAfterAbruptThrow(port) {
  let aliveBefore = undefined;
  try {
    const fn = port?.isBrokerAlive;
    if (typeof fn === 'function') aliveBefore = fn.call(port);
  } catch {
    aliveBefore = undefined;
  }
  if (aliveBefore === false) {
    return freeze({ brokerTerminationVerified: true, killRequested: false });
  }
  let killRequested = false;
  try {
    const killFn = port?.killBroker;
    if (typeof killFn === 'function') {
      killRequested = true;
      await killFn.call(port);
    }
  } catch {
    // Re-check liveness independently below.
  }
  let aliveAfter = undefined;
  try {
    const fn = port?.isBrokerAlive;
    if (typeof fn === 'function') aliveAfter = fn.call(port);
  } catch {
    aliveAfter = undefined;
  }
  return freeze({ brokerTerminationVerified: aliveAfter === false, killRequested });
}

function validateAndAdaptRoleFrame({
  rawResult,
  entry,
  packetSha256,
  slotId,
  invocationId,
  expectedProfileFitHash,
  expectedRateAnchorFitHash,
}) {
  const rawOutcome = validateWorkerOutcomeFrame(rawResult, {
    entry,
    packetSha256,
    slotId,
    invocationId,
    expectedProfileFitHash,
    expectedRateAnchorFitHash,
  });
  const adapted = adaptConfirmatoryProducerOutcome({
    entry,
    rawOutcome,
    packetSha256,
    slotId,
    invocationId,
    fitHash: expectedProfileFitHash,
  });
  validateConfirmatoryOfflineRecordEnvelope(adapted, {
    requireRecordHash: false,
    expectedRoleKey: entry.roleKey,
    label: entry.roleKey,
  });
  const persisted = { ...adapted, recordHash: hash(adapted) };
  validateConfirmatoryOfflineRecordEnvelope(persisted, {
    requireRecordHash: true,
    expectedRoleKey: entry.roleKey,
    label: entry.roleKey,
  });
  const compactBytes = serializeCompactCanonical(persisted).length;
  check(
    compactBytes <= QUAL_CONSTANTS.maxOfflineRecordBytes,
    `RECORD_CAP_EXCEEDED:${entry.roleKey}:${compactBytes}`
  );
  return {
    persisted,
    compactBytes,
    withinRecordCap: true,
    workerStatus: rawOutcome.status,
    recordFitHash: persisted.fitHash,
  };
}

/**
 * 100% read-only preflight verifying staged manifest (5/5), V2 sources (2/2),
 * worker R1 + Stage 5C R1.2 hashes (3/3), preserved Qual R1 artifacts (2/2),
 * inactive exec-r3-p14 offline templates (2/2), and single-attempt status.
 */
export function verifyStage5cQualR2Preflight({
  manifestPath,
  repoRoot = DEFAULT_REPO_ROOT,
  auditDir = HERE,
  hashFile = hashRegularFileSync,
} = {}) {
  const failures = [];
  if (typeof manifestPath !== 'string' || manifestPath.trim().length === 0) {
    failures.push('MANIFEST_PATH_REQUIRED');
  }

  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  const resolvedAudit = path.win32.resolve(String(auditDir).replace(/\//g, '\\'));

  let manifestPathUsed = null;
  let manifestVerified = false;
  let nativeArtifactsVerified = 0;
  let artifactsResult = null;
  if (manifestPath && manifestPath.trim().length > 0) {
    const winManifest = String(manifestPath).replace(/\//g, '\\');
    manifestPathUsed = winManifest;
    try {
      artifactsResult = verifyStagedManifest(winManifest, {
        repoRoot: resolvedRoot,
        ...(hashFile !== hashRegularFileSync ? { hashFile } : {}),
      });
      manifestVerified = artifactsResult.ok === true;
      if (artifactsResult.artifacts && typeof artifactsResult.artifacts === 'object') {
        nativeArtifactsVerified = Object.values(artifactsResult.artifacts).filter(a => a?.ok === true).length;
      }
      if (!artifactsResult.ok) {
        failures.push(`STAGED_MANIFEST_FAILED:${(artifactsResult.failures ?? []).join(';')}`);
      }
    } catch (err) {
      failures.push(`STAGED_MANIFEST_ERROR:${safeErrMsg(err)}`);
    }
  }

  let v2SourcesVerified = 0;
  try {
    const v2Res = verifyV2EngineSources({ repoRoot: resolvedRoot, hashFile });
    if (v2Res.results && typeof v2Res.results === 'object') {
      v2SourcesVerified = Object.values(v2Res.results).filter(r => r?.ok === true).length;
    }
    if (!v2Res.ok) {
      failures.push(`V2_SOURCES_FAILED:${(v2Res.failures ?? []).join(';')}`);
    }
  } catch (err) {
    failures.push(`V2_SOURCES_ERROR:${safeErrMsg(err)}`);
  }

  const r12Checks = [
    [
      'stage5-offline-worker.mjs',
      path.win32.join(resolvedRoot, 'docs\\audit\\region-lab-calibration-confirmatory-stage5-prep-r1\\stage5-offline-worker.mjs'),
      STAGE5_OFFLINE_WORKER_EXPECTED_SHA256,
    ],
    [
      'stage5c-offline-slot-core.mjs',
      path.win32.join(resolvedRoot, 'docs\\audit\\region-lab-calibration-confirmatory-stage5c-offline-r1.2\\stage5c-offline-slot-core.mjs'),
      STAGE5C_R1_2_CORE_SHA256,
    ],
    [
      'stage5c-offline-runner.mjs',
      path.win32.join(resolvedRoot, 'docs\\audit\\region-lab-calibration-confirmatory-stage5c-offline-r1.2\\stage5c-offline-runner.mjs'),
      STAGE5C_R1_2_RUNNER_SHA256,
    ],
  ];
  let r12FilesVerified = 0;
  const pinnedFileHashes = {};
  for (const [label, fullPath, expectedSha] of r12Checks) {
    try {
      const actual = hashFile(fullPath);
      pinnedFileHashes[label] = actual;
      if (actual === expectedSha) r12FilesVerified += 1;
      else failures.push(`PINNED_FILE_HASH_MISMATCH:${label}:expected=${expectedSha}:actual=${actual}`);
    } catch (err) {
      pinnedFileHashes[label] = null;
      failures.push(`PINNED_FILE_ERROR:${label}:${safeErrMsg(err)}`);
    }
  }

  const qualR1Dir = path.win32.join(resolvedRoot, 'docs\\audit\\region-lab-calibration-confirmatory-stage5c-qual-r1');
  let qualR1Preserved = true;
  for (const [name, expectedSha] of Object.entries(QUAL_R1_PRESERVED_FILES)) {
    const p = path.win32.join(qualR1Dir, name);
    try {
      const actual = hashFile(p);
      if (actual !== expectedSha) {
        qualR1Preserved = false;
        failures.push(`QUAL_R1_PRESERVATION_MISMATCH:${name}:expected=${expectedSha}:actual=${actual}`);
      }
    } catch (err) {
      qualR1Preserved = false;
      failures.push(`QUAL_R1_PRESERVATION_ERROR:${name}:${safeErrMsg(err)}`);
    }
  }

  const execR3Dir = path.win32.join(resolvedRoot, 'docs\\audit\\region-lab-calibration-confirmatory-exec-r3-p14');
  let offlineTemplatesInactive = true;
  for (const [tplName, expectedSha] of Object.entries(EXEC_R3_OFFLINE_TEMPLATES)) {
    const tplPath = path.win32.join(execR3Dir, tplName);
    try {
      const actual = hashFile(tplPath);
      if (actual !== expectedSha) {
        offlineTemplatesInactive = false;
        failures.push(`OFFLINE_TEMPLATE_HASH_MISMATCH:${tplName}:expected=${expectedSha}:actual=${actual}`);
      }
      const parsed = readJsonRegularFile(tplPath, tplName);
      if (parsed?.authorized !== false || parsed?.ownerApproved !== false || parsed?.templateOnly !== true) {
        offlineTemplatesInactive = false;
        failures.push(`OFFLINE_TEMPLATE_NOT_INACTIVE:${tplName}`);
      }
    } catch (err) {
      offlineTemplatesInactive = false;
      failures.push(`OFFLINE_TEMPLATE_ERROR:${tplName}:${safeErrMsg(err)}`);
    }
  }

  const workerR2Path = path.win32.join(HERE, 'stage5-offline-worker-r2.mjs');
  const probeFileHashes = {};
  for (const name of [
    'v2-transpiled-bundle.mjs',
    'v2-pretranspiled-binding.mjs',
    'stage5-offline-worker-r2.mjs',
    'run-stage5c-qual-probe-r2.mjs',
    'stage5c-qual-r2.test.mjs',
  ]) {
    const p = path.win32.join(HERE, name);
    try {
      probeFileHashes[name] = fs.existsSync(p) ? hashFile(p) : null;
    } catch {
      probeFileHashes[name] = null;
    }
  }

  const attemptPath = path.win32.join(resolvedAudit, ATTEMPT_FILENAME);
  const attemptConsumed = fs.existsSync(attemptPath);

  return {
    ok: failures.length === 0,
    mode: 'VERIFY_ONLY',
    revision: 'R2',
    failures,
    manifestPathUsed,
    manifestVerified,
    nativeArtifactsVerified,
    v2SourcesVerified,
    r12FilesVerified,
    qualR1Preserved,
    offlineTemplatesInactive,
    attemptConsumed,
    pinnedFileHashes,
    probeFileHashes,
    qualRoleCount: QUAL_ROLES.length,
    peakTelemetryRoleCount: PEAK_COMMIT_TELEMETRY_ROLES.length,
    livePathExecutes: false,
    _artifactsResult: artifactsResult,
    _workerPath: workerR2Path,
  };
}

function summarizeVerifyOnly(res) {
  const { _artifactsResult, _workerPath, ...publicFields } = res;
  return freeze(publicFields);
}

/**
 * Executes the single-attempt R2 disposable qualification probe covering GAP-5C-1..GAP-5C-4.
 * Parent transpiles the 22 V2 .ts modules once; each child loads only the SHA-256-verified JS bundle.
 */
export async function runQualProbeR2({
  manifestPath,
  repoRoot = DEFAULT_REPO_ROOT,
  auditDir = HERE,
  deps = null,
} = {}) {
  const isInjected = deps != null;
  if (isInjected && deps.allowInjectedDoublesForTestOnly !== true) {
    throw new Error('QUAL_PROBE_INJECTED_DOUBLES_FORBIDDEN');
  }
  const testMode = isInjected && deps.allowInjectedDoublesForTestOnly === true;

  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  const resolvedAudit = path.win32.resolve(String(auditDir).replace(/\//g, '\\'));
  const attemptPath = path.win32.join(resolvedAudit, ATTEMPT_FILENAME);
  const resultPath = path.win32.join(resolvedAudit, RESULT_FILENAME);

  // Atomic single-use attempt consumption (automaticRetry: false) BEFORE any spawn.
  fs.mkdirSync(resolvedAudit, { recursive: true });
  const startedAtIso = new Date().toISOString();
  const runId = makeInvocationId('s5c_q2');
  let attemptFd = null;
  try {
    attemptFd = fs.openSync(attemptPath, 'wx');
    const attemptBody = JSON.stringify(
      {
        format: 'RL_SV_STAGE5C_QUAL_ATTEMPT_R2',
        runId,
        startedAt: startedAtIso,
        manifestPath: manifestPath ?? null,
        automaticRetry: false,
        syntheticSmokeOnly: true,
        preTranspiledWorkerR2: true,
        testDoublesUsed: testMode,
      },
      null,
      2
    ) + '\n';
    fs.writeSync(attemptFd, attemptBody, 0, 'utf8');
    fs.fsyncSync(attemptFd);
    fs.closeSync(attemptFd);
    attemptFd = null;
  } catch (err) {
    if (attemptFd !== null) {
      try { fs.closeSync(attemptFd); } catch { /* ignore */ }
    }
    if (err?.code === 'EEXIST') {
      return freeze({
        ok: false,
        error: 'ATTEMPT_ALREADY_CONSUMED_NO_RETRY',
        attemptPath,
      });
    }
    throw err;
  }

  const tStart = performance.now();
  let scratchRoot = null;
  let monitor = null;
  let monitorStarted = false;
  let monitorValidationOk = true;
  let monitorValidationError = null;
  const monitorState = {
    startMs: 0,
    lastSampleMs: null,
    sampleCount: 0,
    minFreeMiB: null,
    maxGapMs: 0,
  };
  let allAcOnline = true;
  const observedAcStatuses = new Set();

  function trackAcStatuses(samples) {
    if (!Array.isArray(samples)) return;
    for (const s of samples) {
      if (s && typeof s === 'object' && s.acStatus !== undefined) {
        observedAcStatuses.add(String(s.acStatus));
        if (s.acStatus !== 'Online') allAcOnline = false;
      }
    }
  }

  function drainAndValidateMonitor(samples, { referenceEndMs, requireAtLeastOneSample = false } = {}) {
    trackAcStatuses(samples);
    try {
      validateDuringHostSampleBatch(samples, monitorState, {
        referenceEndMs,
        requireAtLeastOneSample,
      });
      return true;
    } catch (err) {
      monitorValidationOk = false;
      monitorValidationError ??= safeErrMsg(err, 'DURING_HOST_MONITOR_FAILED');
      return false;
    }
  }

  const liveRoles = [];
  const peakCommitTelemetry = [];
  let fatalProbeError = null;
  let preflightSummary = null;
  let hostPreflight = null;
  let workerPath = null;
  let scratchCleaned = false;
  let parentBundleInfo = null;
  let parentBundleBuildMs = null;
  let parentPostBaselineVerified = false;

  try {
    const preflightFn = testMode && typeof deps.verifyPreflight === 'function'
      ? deps.verifyPreflight
      : verifyStage5cQualR2Preflight;
    const preflight = preflightFn({ manifestPath, repoRoot: resolvedRoot, auditDir: resolvedAudit });
    preflightSummary = summarizeVerifyOnly(preflight);
    if (!preflight.ok) {
      throw new Error(`QUAL_PREFLIGHT_FAILED:${(preflight.failures ?? []).join(';')}`);
    }
    workerPath = preflight._workerPath;

    const hostFn = testMode && typeof deps.runHostPreflight === 'function'
      ? deps.runHostPreflight
      : runStage5HostPreflight;
    hostPreflight = hostFn({
      repoRoot: resolvedRoot,
      includeP14: false,
      includeV2Sources: true,
      verifyPowerHelper: true,
    });
    if (!hostPreflight.ok) {
      throw new Error(`HOST_PREFLIGHT_FAILED:${(hostPreflight.failures ?? []).join(';')}`);
    }

    const artifactPaths = resolveArtifactPaths(preflight._artifactsResult);
    const bindingTargets = buildBindingTargets(resolvedRoot, artifactPaths);
    const proof = buildCanonicalQualificationProofObject();
    const { fitsByTierFamily, fitHashesByTierFamily } = buildQualSmokeFitsMap();

    scratchRoot = path.win32.join(
      os.tmpdir().replace(/\//g, '\\'),
      `sf-s5c-q2-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
    );
    fs.mkdirSync(scratchRoot, { recursive: true });

    // Parent one-time full 155-file verifyBaseline() + exact 22-module ts.transpileModule bundle.
    const tBundle = performance.now();
    const bundlePath = path.win32.join(scratchRoot, 'v2-transpiled-bundle.json');
    parentBundleInfo = writeVerifiedV2TranspiledBundle({ destPath: bundlePath, repoRoot: resolvedRoot });
    parentBundleBuildMs = round2(performance.now() - tBundle);

    const clock = testMode && deps.clock ? deps.clock : createRealMonotonicClock(300000);
    const scheduler = testMode && deps.scheduler ? deps.scheduler : createRealScheduler(clock);
    monitor = testMode && deps.duringHostMonitor
      ? deps.duringHostMonitor
      : createLiveDuringHostMonitor({
          clock,
          powerHelperPath: artifactPaths.powerHelperPath,
          initialAcStatus: hostPreflight.acStatus,
          intervalMs: 450,
        });
    const observeRoleFn = testMode && typeof deps.observeRole === 'function'
      ? deps.observeRole
      : observeWindowsBrokerRole;
    const brokerPortFactory = testMode && typeof deps.brokerPortFactory === 'function'
      ? deps.brokerPortFactory
      : async () =>
          createLiveQualifiedWindowsV6BrokerPort({
            brokerExePath: artifactPaths.brokerExePath,
            v6DllPath: artifactPaths.v6DllPath,
            nodeExePath: artifactPaths.nodeExePath,
            powerHelperPath: artifactPaths.powerHelperPath,
            bindingTargets,
            qualificationProof: proof,
            getFitBinding: () => freeze({ fitHashesByTierFamily }),
          });
    const transportFactory = testMode && typeof deps.transportFactory === 'function'
      ? deps.transportFactory
      : createLiveBrokerTransport;
    const peakPortFactory = testMode && typeof deps.peakPortFactory === 'function'
      ? deps.peakPortFactory
      : ({ transport }) =>
          createWindowsV6BrokerPort({
            transport,
            bindingTargets,
            syntheticTestOnly: true,
          });

    // Start async periodic during-slot host monitor (450 ms) before Phase A.
    monitorState.startMs = clock.nowMs();
    monitor.start({ slotId: 'offline-1', invocationId: runId, startMs: monitorState.startMs, intervalMs: 450 });
    monitorStarted = true;
    drainAndValidateMonitor(monitor.drainSamples(), { referenceEndMs: clock.nowMs() });

    // Phase A: 8 live-qualified roles via createLiveQualifiedWindowsV6BrokerPort + observeWindowsBrokerRole
    for (let idx = 0; idx < QUAL_ROLES.length; idx++) {
      if (!monitorValidationOk) break;

      const role = QUAL_ROLES[idx];
      const entry = stripRolePurpose(role);
      const profileKey = `${entry.fitTier}|${entry.family}`;
      const anchorKey = `fit-4x-pooled|${entry.family}`;
      const expectedProfileFitHash = fitHashesByTierFamily[profileKey];
      const expectedRateAnchorFitHash = fitHashesByTierFamily[anchorKey];
      const roleScratchDir = path.win32.join(scratchRoot, `phaseA-${idx}`);
      const ownedDir = path.win32.join(roleScratchDir, 'owned');
      const roleFilePath = path.win32.join(ownedDir, 'role-spec.json');
      fs.mkdirSync(ownedDir, { recursive: true });

      let port = null;
      let obs = null;
      let brokerCreateMs = 0;
      let observeMs = 0;
      let roleErr = null;
      let liveQualifiedPort = false;
      let frameValidationOk = false;
      let frameValidationError = null;
      let frameMeta = null;

      try {
        const roleSpec = {
          packetSha256: QUAL_PACKET_SHA256,
          slotId: 'offline-1',
          invocationId: runId,
          entry,
          fitsByTierFamily,
          expectedProfileFitHash,
          expectedRateAnchorFitHash,
          v2BundlePath: parentBundleInfo.bundlePath,
          v2BundleSha256: parentBundleInfo.bundleSha256,
        };
        fs.writeFileSync(roleFilePath, JSON.stringify(roleSpec), 'utf8');
        const launchSpec = buildChildLaunchSpec({
          roleFilePath,
          ownedDirectory: ownedDir,
          nodeExePath: artifactPaths.nodeExePath,
          workerScriptPath: workerPath,
        });

        const tCreate = performance.now();
        port = await brokerPortFactory({
          roleKey: entry.roleKey,
          slotId: 'offline-1',
          invocationId: runId,
          fitHashesByTierFamily,
        });
        brokerCreateMs = round2(performance.now() - tCreate);
        liveQualifiedPort = testMode ? port?.liveWin32Qualified === true : isWatchdogPortLiveQualified(port);
        if (!testMode) {
          check(liveQualifiedPort === true, 'LIVE_WIN32_BROKER_UNQUALIFIED');
        }

        const tObs = performance.now();
        obs = await observeRoleFn({
          port,
          scheduler,
          clock,
          request: {
            token: `${runId}/${entry.roleKey}`,
            entry,
            dispatchFitBinding: freeze({ expectedProfileFitHash, expectedRateAnchorFitHash }),
            launchSpec,
          },
          allowSyntheticForTestOnly: false,
        });
        observeMs = round2(performance.now() - tObs);

        if (obs?.ok === true) {
          try {
            frameMeta = validateAndAdaptRoleFrame({
              rawResult: obs.result,
              entry,
              packetSha256: QUAL_PACKET_SHA256,
              slotId: 'offline-1',
              invocationId: runId,
              expectedProfileFitHash,
              expectedRateAnchorFitHash,
            });
            frameValidationOk = true;
          } catch (ferr) {
            frameValidationOk = false;
            frameValidationError = safeErrMsg(ferr, 'FRAME_VALIDATION_FAILED');
          }
        }
      } catch (err) {
        roleErr = safeErrMsg(err, 'ROLE_EXECUTION_ERROR');
      } finally {
        tryRemoveDir(roleScratchDir);
        if (port != null && obs == null) {
          await ensureBrokerExitedAfterAbruptThrow(port);
        }
      }

      drainAndValidateMonitor(monitor.drainSamples(), { referenceEndMs: clock.nowMs() });

      const rawWorker = obs?.result ?? null;
      liveRoles.push(
        freeze({
          roleKey: entry.roleKey,
          purpose: role.purpose,
          fitTier: entry.fitTier,
          family: entry.family,
          rho: entry.rho,
          candidate: entry.candidate,
          isAblationExtra: entry.isAblationExtra,
          expectedProfileFitHash,
          expectedRateAnchorFitHash,
          profileDiffersFromAnchor: expectedProfileFitHash !== expectedRateAnchorFitHash,
          liveQualifiedPort,
          ok: obs?.ok === true,
          clean: obs?.clean === true,
          reason: obs?.reason ?? roleErr ?? null,
          brokerTerminationVerified: obs?.brokerTerminationVerified === true,
          brokerKillRequested: obs?.brokerKillRequested === true,
          studyLockRetained: obs?.studyLockRetained !== false,
          brokerCreateMs,
          observeMs,
          totalRoleMs: round2(brokerCreateMs + observeMs),
          workerElapsedMs: typeof rawWorker?.elapsedMs === 'number' ? rawWorker.elapsedMs : null,
          compactBytes: frameMeta?.compactBytes ?? null,
          withinRecordCap: frameMeta?.withinRecordCap === true,
          workerStatus: frameMeta?.workerStatus ?? rawWorker?.status ?? null,
          recordFitHash: frameMeta?.recordFitHash ?? null,
          workerMemoryUsage: rawWorker?.memoryUsage ?? null,
          frameValidationOk,
          frameValidationError,
        })
      );
    }

    // Phase B: 3 direct PeakJobCommitBytes telemetry runs via createLiveBrokerTransport
    if (monitorValidationOk) {
      for (let idx = 0; idx < PEAK_COMMIT_TELEMETRY_ROLES.length; idx++) {
        if (!monitorValidationOk) break;

        const role = PEAK_COMMIT_TELEMETRY_ROLES[idx];
        const entry = stripRolePurpose(role);
        const profileKey = `${entry.fitTier}|${entry.family}`;
        const anchorKey = `fit-4x-pooled|${entry.family}`;
        const expectedProfileFitHash = fitHashesByTierFamily[profileKey];
        const expectedRateAnchorFitHash = fitHashesByTierFamily[anchorKey];
        const ownedDir = path.win32.join(scratchRoot, `phaseB-${idx}`, 'owned');
        const roleFilePath = path.win32.join(ownedDir, 'role-spec.json');
        fs.mkdirSync(ownedDir, { recursive: true });

        let transport = null;
        let obs = null;
        let peakErr = null;
        let frameValidationOk = false;
        let frameValidationError = null;
        let compactBytes = null;
        let elapsedMs = 0;

        try {
          const roleSpec = {
            packetSha256: QUAL_PACKET_SHA256,
            slotId: 'offline-1',
            invocationId: runId,
            entry,
            fitsByTierFamily,
            expectedProfileFitHash,
            expectedRateAnchorFitHash,
            v2BundlePath: parentBundleInfo.bundlePath,
            v2BundleSha256: parentBundleInfo.bundleSha256,
          };
          fs.writeFileSync(roleFilePath, JSON.stringify(roleSpec), 'utf8');
          const launchSpec = buildChildLaunchSpec({
            roleFilePath,
            ownedDirectory: ownedDir,
            nodeExePath: artifactPaths.nodeExePath,
            workerScriptPath: workerPath,
          });
          transport = transportFactory({
            brokerExePath: artifactPaths.brokerExePath,
            v6DllPath: artifactPaths.v6DllPath,
            nodeExePath: artifactPaths.nodeExePath,
            powerHelperPath: artifactPaths.powerHelperPath,
          });
          const port = peakPortFactory({ transport });
          const t0 = performance.now();
          obs = await observeRoleFn({
            port,
            scheduler,
            clock,
            request: { token: `${runId}/peak/${entry.roleKey}`, launchSpec },
            allowSyntheticForTestOnly: true,
          });
          elapsedMs = round2(performance.now() - t0);

          if (obs?.ok === true) {
            try {
              const meta = validateAndAdaptRoleFrame({
                rawResult: obs.result,
                entry,
                packetSha256: QUAL_PACKET_SHA256,
                slotId: 'offline-1',
                invocationId: runId,
                expectedProfileFitHash,
                expectedRateAnchorFitHash,
              });
              frameValidationOk = true;
              compactBytes = meta.compactBytes;
            } catch (ferr) {
              frameValidationOk = false;
              frameValidationError = safeErrMsg(ferr, 'FRAME_VALIDATION_FAILED');
            }
          }
        } catch (err) {
          peakErr = safeErrMsg(err, 'PEAK_TELEMETRY_ERROR');
        } finally {
          if (transport != null) {
            try {
              if (transport.isBrokerAlive?.()) {
                transport.killBroker?.();
                await transport.waitForExit?.();
              }
            } catch {
              // Best-effort shutdown.
            }
          }
          const ownedDirExistsAfter = fs.existsSync(ownedDir);
          tryRemoveDir(path.win32.dirname(ownedDir));

          const rawEvents = transport?.getRawEvents?.() ?? [];
          const snapEv = rawEvents.filter(e => e?.event === 'snapshot_result').slice(-1)[0] ?? null;
          const exitInfo = transport?.getExitInfo?.() ?? {};
          const peakBytes = typeof snapEv?.peakJobCommitBytes === 'number' ? snapEv.peakJobCommitBytes : null;
          const peakMiB = peakBytes !== null ? round2(peakBytes / 1048576) : null;
          const headroomMiB =
            peakBytes !== null ? round2((QUAL_CONSTANTS.peakJobCommitCeilingBytes - peakBytes) / 1048576) : null;

          peakCommitTelemetry.push(
            freeze({
              roleKey: entry.roleKey,
              purpose: role.purpose,
              ok: obs?.ok === true,
              clean: obs?.clean === true,
              reason: obs?.reason ?? peakErr ?? null,
              brokerTerminationVerified: obs?.brokerTerminationVerified === true,
              brokerKillRequested: obs?.brokerKillRequested === true,
              elapsedMs,
              peakJobCommitBytes: peakBytes,
              peakJobCommitMiB: peakMiB,
              ceilingBytes: QUAL_CONSTANTS.peakJobCommitCeilingBytes,
              headroomMiB,
              peakCommitOk: snapEv?.peakCommitOk === true,
              compactBytes,
              frameValidationOk,
              frameValidationError,
              ownedDirExistsAfter,
              brokerExitCode: exitInfo.exitCode ?? null,
            })
          );
        }

        drainAndValidateMonitor(monitor.drainSamples(), { referenceEndMs: clock.nowMs() });
      }
    }

    // Stop monitor and validate remaining buffered samples with requireAtLeastOneSample: true
    if (monitorStarted) {
      const finalSamples = monitor.stop();
      monitorStarted = false;
      drainAndValidateMonitor(finalSamples, {
        referenceEndMs: clock.nowMs(),
        requireAtLeastOneSample: true,
      });
    }

    // Parent post-run full 155-file verifyBaseline()
    const postBase = verifyBaseline();
    parentPostBaselineVerified = postBase?.verified === true;
    check(parentPostBaselineVerified, 'PARENT_POST_BASELINE_FAILED');
  } catch (err) {
    fatalProbeError = safeErrMsg(err, 'QUAL_PROBE_R2_FATAL_ERROR');
  } finally {
    if (monitorStarted && monitor != null) {
      try {
        const leftover = monitor.stop();
        monitorStarted = false;
        drainAndValidateMonitor(leftover, {
          referenceEndMs: undefined,
          requireAtLeastOneSample: false,
        });
      } catch (err) {
        monitorValidationOk = false;
        monitorValidationError ??= safeErrMsg(err, 'MONITOR_STOP_ERROR');
      }
    }
    if (scratchRoot != null) {
      tryRemoveDir(scratchRoot);
      scratchCleaned = !fs.existsSync(scratchRoot);
    } else {
      scratchCleaned = true;
    }
  }

  const monitorSummary = freeze({
    sampleCount: monitorState.sampleCount,
    minFreeMiB: monitorState.minFreeMiB !== null ? round2(monitorState.minFreeMiB) : null,
    maxGapMs: round2(monitorState.maxGapMs),
    allAcOnline: allAcOnline && (observedAcStatuses.size > 0 || monitorState.sampleCount === 0),
    acStatuses: freeze([...observedAcStatuses].sort()),
    error: monitorValidationError,
  });

  const wallProjection = compute252WallProjection(liveRoles);
  const evaluation = evaluateStage5cQualGaps({
    liveRoles,
    peakCommitTelemetry,
    wallProjection,
    monitorSummary,
    monitorValidationOk: monitorValidationOk && fatalProbeError === null,
  });

  const totalElapsedMs = round2(performance.now() - tStart);
  const ok = fatalProbeError === null && parentPostBaselineVerified === true && evaluation.allPassed === true;
  const overallVerdict = fatalProbeError !== null ? 'FAIL_STAGE5C_QUAL_R2_FATAL_ERROR' : evaluation.overallVerdict;

  const resultDoc = {
    format: 'RL_SV_STAGE5C_QUAL_RESULT_R2',
    revision: 'R2',
    runId,
    completedAt: new Date().toISOString(),
    overallVerdict,
    ok,
    fatalProbeError,
    automaticRetry: false,
    syntheticSmokeOnly: true,
    preTranspiledWorkerR2: true,
    testDoublesUsed: testMode,
    confirmatoryR3Untouched: true,
    qualR1Preserved: true,
    offlineReceiptsInactive: true,
    scratchCleaned,
    parentBundleBuildMs,
    parentBundleBytes: parentBundleInfo?.bundleBytes ?? null,
    parentBundleModuleCount: parentBundleInfo?.moduleCount ?? null,
    parentBundleSha256: parentBundleInfo?.bundleSha256 ?? null,
    parentPostBaselineVerified,
    totalElapsedMs,
    preflight: preflightSummary,
    hostPreflight: hostPreflight
      ? {
          ok: hostPreflight.ok,
          availableMiB: hostPreflight.availableMiB ?? null,
          logicalCpus: hostPreflight.logicalCpus ?? null,
          acStatus: hostPreflight.acStatus ?? null,
          failures: hostPreflight.failures ?? [],
        }
      : null,
    failedGaps: evaluation.failedGaps,
    gaps: evaluation.gaps,
    wallProjection,
    monitorSummary,
    liveRoles,
    peakCommitTelemetry,
  };

  const written = writeAtomicJson(resultPath, resultDoc);
  return freeze({
    ok,
    overallVerdict,
    revision: 'R2',
    runId,
    resultPath: written.path,
    resultSha256: written.sha256,
    fatalProbeError,
    parentBundleBuildMs,
    parentBundleBytes: parentBundleInfo?.bundleBytes ?? null,
    parentBundleModuleCount: parentBundleInfo?.moduleCount ?? null,
    parentPostBaselineVerified,
    failedGaps: evaluation.failedGaps,
    gaps: evaluation.gaps,
    wallProjection,
    monitorSummary,
    maxPeakJobCommitMiB: evaluation.gaps['GAP-5C-1'].maxPeakJobCommitMiB,
    scratchCleaned,
    totalElapsedMs,
  });
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let execute = false;
  let manifestPath = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--verify-only') verifyOnly = true;
    else if (a === '--execute') execute = true;
    else if (a === '--manifest') {
      if (i + 1 >= argv.length) throw new Error('MANIFEST_VALUE_MISSING');
      manifestPath = argv[++i];
    } else {
      throw new Error(`UNKNOWN_CLI_ARG:${a}`);
    }
  }
  return { verifyOnly, execute, manifestPath };
}

async function main() {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: safeErrMsg(err) }, null, 2));
    process.exit(1);
  }
  if (args.verifyOnly === args.execute) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          error: 'EXACTLY_ONE_MODE_REQUIRED',
          usage: 'node run-stage5c-qual-probe-r2.mjs (--verify-only | --execute) --manifest <PATH>',
        },
        null,
        2
      )
    );
    process.exit(1);
  }
  if (typeof args.manifestPath !== 'string' || args.manifestPath.trim().length === 0) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          error: 'EXPLICIT_MANIFEST_REQUIRED',
          defaultManifestHint: DEFAULT_STAGED_MANIFEST_PATH,
        },
        null,
        2
      )
    );
    process.exit(1);
  }

  if (args.verifyOnly) {
    const res = verifyStage5cQualR2Preflight({ manifestPath: args.manifestPath });
    console.log(JSON.stringify(summarizeVerifyOnly(res), null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  const res = await runQualProbeR2({ manifestPath: args.manifestPath });
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.ok ? 0 : 1);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isMain) {
  main().catch(err => {
    console.error(safeErrMsg(err, 'UNHANDLED_FATAL'));
    process.exit(1);
  });
}
