// Stage 5A live physical batch runner & CLI.
// Strict pre-init fail-closed order inside runStage5aPhysicalBatch(opts):
//   1. P14 integrity (8e755d51..., 43 pins, qualificationPins, approval.confirmatory.json, 6 templates)
//   2. Physical batch allowlist ONLY (fit-1, fit-2, heldout-1, heldout-2, heldout-3)
//   3. Active owner-signed receipt check (verifyConfirmatoryReceipt, isDryRunForTestOnly: false)
//   4. For non-fit-1: verifyContinuationApproval (isDryRunForTestOnly: false) + exact transition map
//   5. Safe studyDir + host preflight + staged/native artifact check + Stage 5A file hash check
//   6. Live createLiveQualifiedWindowsPinBridge (NEVER allowInjectedDoublesForTestOnly) +
//      createConfirmatoryStore + createLiveStandaloneCompletionObserver
//   7. Canonical batch units (loadAndVerifyConfirmatoryDesign + buildConfirmatoryPhysicalPlan,
//      or verifyAndAdmitRemainingStudyStorage for held-out)
//   8. Synchronous runConfirmatoryPhysicalBatch via workerLauncher(unit) executing
//      Invoke-V6PhysicalUnit.ps1 (--max-old-space-size=128 inside V6 Job)
//   9. Post-batch summary JSON + inactive continuation proposal JSON (templateOnly: true)
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  check,
  freeze,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  buildConfirmatoryPhysicalPlan,
  generateConfirmatoryCapturePlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import {
  recordIndependentObserverAck,
  runConfirmatoryPhysicalBatch,
  verifyConfirmatoryReceipt,
  verifyContinuationApproval,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  assertWindowsBackslashPath,
  buildCanonicalQualificationProofObject,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import {
  createConfirmatoryStore,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { createLiveQualifiedWindowsPinBridge } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-pin-provider.mjs';
import { createLiveStandaloneCompletionObserver } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';
import {
  isForbiddenNativeDest,
  verifyNativeArtifacts,
  verifyStagedManifest,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  hashRegularFileSync,
  runStage5HostPreflight,
  verifyP14PacketIntegrity,
  verifyV2EngineSources,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import {
  collectConfirmatoryPhysicalCell,
  writeRowsToBoundedStdoutWriter,
} from './stage5a-physical-collector.mjs';

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)).replace(/\//g, '\\'));

export const DEFAULT_STAGED_MANIFEST_PATH = 'C:\\Users\\mubas\\stressforge-stage5-bin\\staged-manifest.json';

export const STAGE5A_PHYSICAL_BATCH_IDS = Object.freeze([
  'fit-1',
  'fit-2',
  'heldout-1',
  'heldout-2',
  'heldout-3',
]);

export const STAGE5A_PRIOR_BATCH_BY_BATCH = Object.freeze({
  'fit-1': null,
  'fit-2': 'fit-1',
  'heldout-1': 'fit-2',
  'heldout-2': 'heldout-1',
  'heldout-3': 'heldout-2',
});

export const STAGE5A_NEXT_BATCH_BY_BATCH = Object.freeze({
  'fit-1': 'fit-2',
  'fit-2': 'heldout-1',
  'heldout-1': 'heldout-2',
  'heldout-2': 'heldout-3',
  'heldout-3': 'offline-1',
});

export const STAGE5A_CONTINUATION_FILE_BY_BATCH = Object.freeze({
  'fit-2': 'continuation.fit-1-to-fit-2.json',
  'heldout-1': 'continuation.fit-2-to-heldout-1.json',
  'heldout-2': 'continuation.heldout-1-to-heldout-2.json',
  'heldout-3': 'continuation.heldout-2-to-heldout-3.json',
});

export const STAGE5A_PROPOSAL_FILE_BY_BATCH = Object.freeze({
  'fit-1': 'continuation.fit-1-to-fit-2.proposal.json',
  'fit-2': 'continuation.fit-2-to-heldout-1.proposal.json',
  'heldout-1': 'continuation.heldout-1-to-heldout-2.proposal.json',
  'heldout-2': 'continuation.heldout-2-to-heldout-3.proposal.json',
  'heldout-3': 'continuation.heldout-3-to-offline.proposal.json',
});

export const FORBIDDEN_LIVE_KEYS = Object.freeze([
  'allowSyntheticForTestOnly',
  'allowInjectedDoublesForTestOnly',
  'isDryRunForTestOnly',
  'deps',
  'hostProbe',
  'workerLauncher',
  'hashFile',
  'transportFactory',
  'brokerTransportFactory',
  'pinTransportFactory',
  'brokerPortFactory',
  'pinBridgeFactory',
  'observerFactory',
  'storeFactory',
  'clock',
  'receipt',
  'continuationReceipt',
  'syntheticTestOnly',
]);

const PHYSICAL_BATCH_ID_SET = new Set(STAGE5A_PHYSICAL_BATCH_IDS);
const FORBIDDEN_LIVE_KEY_SET = new Set(FORBIDDEN_LIVE_KEYS);
const STAGE5A_SCRIPT_NAMES = Object.freeze([
  'stage5a-physical-runner.mjs',
  'stage5a-physical-worker.mjs',
  'stage5a-physical-collector.mjs',
  'Invoke-V6PhysicalUnit.ps1',
]);

function readJsonRegularFile(filePath, label) {
  assertWindowsBackslashPath(filePath, label);
  const st = fs.lstatSync(filePath);
  check(!st.isSymbolicLink() && st.isFile(), `FILE_TARGET_UNSAFE:${label}:${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function writeAtomicJsonFile(filePath, obj) {
  assertWindowsBackslashPath(filePath, 'outputJsonPath');
  const dir = path.win32.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const buf = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    let off = 0;
    while (off < buf.length) {
      const n = fs.writeSync(fd, buf, off, buf.length - off);
      check(Number.isInteger(n) && n > 0, `SHORT_WRITE:${filePath}`);
      off += n;
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    throw err;
  }
  return { path: filePath, sha256: crypto.createHash('sha256').update(buf).digest('hex'), byteLength: buf.length };
}

function assertSafePhysicalBatchId(batchId) {
  check(
    typeof batchId === 'string' && PHYSICAL_BATCH_ID_SET.has(batchId),
    `STAGE5A_PHYSICAL_BATCH_ID_INVALID:${String(batchId)}`
  );
  return batchId;
}

function assertSafeStudyDir(studyDir, { repoRoot = DEFAULT_REPO_ROOT, p14Dir = DEFAULT_P14_DIR } = {}) {
  check(typeof studyDir === 'string' && studyDir.trim().length > 0, 'STUDY_DIR_REQUIRED');
  check(!isForbiddenNativeDest(studyDir, repoRoot), `STUDY_DIR_FORBIDDEN_NATIVE_DIR:${studyDir}`);
  assertWindowsBackslashPath(studyDir, 'studyDir');
  const resolvedStudy = path.win32.resolve(studyDir).replace(/\\+$/, '').toLowerCase();
  const resolvedP14 = path.win32.resolve(String(p14Dir).replace(/\//g, '\\')).replace(/\\+$/, '').toLowerCase();
  check(
    resolvedStudy !== resolvedP14 && !resolvedStudy.startsWith(resolvedP14 + '\\'),
    `STUDY_DIR_FORBIDDEN_INSIDE_P14:${studyDir}`
  );
  return path.win32.resolve(studyDir);
}

function verifyStage5aFiles({ baseDir = HERE, hashFile = hashRegularFileSync } = {}) {
  const failures = [];
  const hashes = {};
  for (const name of STAGE5A_SCRIPT_NAMES) {
    const fullPath = path.win32.join(baseDir, name);
    try {
      assertWindowsBackslashPath(fullPath, name);
      hashes[name] = hashFile(fullPath);
    } catch (err) {
      hashes[name] = null;
      failures.push(`STAGE5A_FILE_ERROR:${name}:${String(err?.message ?? err)}`);
    }
  }
  return { ok: failures.length === 0, failures, hashes };
}

function tryReadDefaultManifestExists(manifestPath) {
  try {
    return fs.existsSync(manifestPath);
  } catch {
    return false;
  }
}

function resolveArtifactCheck({ manifestPath = null, allowFallbackWhenDefaultAbsent = false, hashFile = null, repoRoot = DEFAULT_REPO_ROOT }) {
  if (manifestPath != null) {
    const res = verifyStagedManifest(manifestPath, hashFile ? { hashFile, repoRoot } : { repoRoot });
    return { res, manifestPathUsed: manifestPath, manifestVerified: res.ok };
  }
  if (tryReadDefaultManifestExists(DEFAULT_STAGED_MANIFEST_PATH)) {
    try {
      const res = verifyStagedManifest(DEFAULT_STAGED_MANIFEST_PATH, hashFile ? { hashFile, repoRoot } : { repoRoot });
      if (res.ok || !allowFallbackWhenDefaultAbsent) {
        return { res, manifestPathUsed: DEFAULT_STAGED_MANIFEST_PATH, manifestVerified: res.ok };
      }
    } catch {
      if (!allowFallbackWhenDefaultAbsent) throw new Error(`STAGED_MANIFEST_UNREADABLE:${DEFAULT_STAGED_MANIFEST_PATH}`);
    }
  }
  const res = verifyNativeArtifacts(hashFile ? { hashFile, repoRoot } : { repoRoot });
  return { res, manifestPathUsed: null, manifestVerified: false };
}

function makeLiveClock() {
  const origin = performance.now();
  return {
    nowMs: () => Math.max(0, performance.now() - origin),
    isoNow: () => new Date().toISOString(),
  };
}

function makeInvocationId(batchId) {
  const stamp = Date.now().toString(36);
  const rand = crypto.randomBytes(4).toString('hex');
  return `s5a_${batchId}_${stamp}_${rand}`.slice(0, 64);
}

function parseNdjsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function resolveArtifactPaths(artifactsResult) {
  return {
    v6DllPath: artifactsResult.artifacts?.v6Dll?.path,
    nodeExePath: artifactsResult.artifacts?.nodeExe?.path,
    powerHelperPath: artifactsResult.artifacts?.powerHelperExe?.path,
    pinHelperExePath: artifactsResult.artifacts?.pinHelperExe?.path,
    v6DllSha256: artifactsResult.artifacts?.v6Dll?.expectedSha256,
    nodeExeSha256: artifactsResult.artifacts?.nodeExe?.expectedSha256,
    powerHelperSha256: artifactsResult.artifacts?.powerHelperExe?.expectedSha256,
  };
}

/**
 * Builds an inactive continuation proposal matching exec-r1-p14/continuation.*.json.
 */
export function buildInactiveContinuationProposal({ fromBatch, packetSha256, batchResult }) {
  assertSafePhysicalBatchId(fromBatch);
  check(typeof packetSha256 === 'string' && /^[a-f0-9]{64}$/.test(packetSha256), 'PROPOSAL_PACKET_SHA_INVALID');
  const toBatch = STAGE5A_NEXT_BATCH_BY_BATCH[fromBatch];
  return freeze({
    approvalStatement: null,
    approvedAt: null,
    approvedBy: null,
    authoritativeCommitPoint: 'CONTINUATION_GRANT_ATOMIC_RENAME',
    authorized: false,
    collectionPinContractRequired: 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1',
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    fromBatch,
    observerModeRequired: 'LIVE_PARENT_OBSERVER',
    ownerApproved: false,
    packetId: 'rl-sv-confirmatory-r1-p14',
    packetSha256,
    priorAttemptSha256: batchResult?.attemptSha256 ?? null,
    priorContinuationGrantSha256: batchResult?.continuationGrantSha256 ?? null,
    priorFinalizationSha256: batchResult?.finalizationSha256 ?? null,
    priorObservedPostAckMs: batchResult?.observedPostAckElapsedMs ?? null,
    priorObserverAckSha256: batchResult?.observerAckSha256 ?? null,
    priorTranscriptSha256: batchResult?.transcriptSha256 ?? null,
    templateOnly: true,
    toBatch,
  });
}

function resolveBatchUnits({ batchId, design, store, packetSha256, lockedFitC = null, lockedFitV = null, isDryRunForTestOnly = false }) {
  const phys = buildConfirmatoryPhysicalPlan(design);
  if (batchId === 'fit-1' || batchId === 'fit-2') {
    const units = phys.fitUnits.filter(u => u.batchId === batchId);
    const planByUnitId = Object.fromEntries(units.map(u => [u.unitId, generateConfirmatoryCapturePlan(u, null)]));
    return { units, planByUnitId, admission: null };
  }
  const remainingFrom = {
    'heldout-1': ['heldout-1', 'heldout-2', 'heldout-3'],
    'heldout-2': ['heldout-2', 'heldout-3'],
    'heldout-3': ['heldout-3'],
  };
  const admission = verifyAndAdmitRemainingStudyStorage({
    store,
    design,
    lockedFitC,
    lockedFitV,
    remainingPhysicalBatchIds: remainingFrom[batchId],
    remainingOfflineSlots: 2,
    verifiedPersistedOfflineCount: 0,
    packetSha256,
    isDryRunForTestOnly,
  });
  const units = admission.heldoutPlans.physicalPlan.heldoutUnits.filter(u => u.batchId === batchId);
  const planByUnitId = Object.fromEntries(
    units.map(u => [u.unitId, admission.heldoutPlans.plansByCellId[u.unitId]])
  );
  return { units, planByUnitId, admission };
}

function createPowerShellUnitLauncher({
  studyDir,
  packetSha256,
  store,
  planByUnitId,
  artifactPaths,
  workerScriptPath,
  workerScriptSha256,
  ps1Path,
}) {
  return function workerLauncher(unit) {
    const generated = planByUnitId[unit.unitId];
    check(generated != null && generated.plan != null, `UNIT_PLAN_MISSING:${unit.unitId}`);

    const safeName = unit.unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const unitScratchDir = path.win32.join(studyDir, 'stage5a-scratch', safeName);
    const ownedDir = path.win32.join(unitScratchDir, 'owned');
    const payloadPath = path.win32.join(unitScratchDir, 'payload.json');
    const stdoutPath = path.win32.join(ownedDir, 'stdout.ndjson');
    const stderrPath = path.win32.join(ownedDir, 'stderr.txt');
    const resultPath = path.win32.join(unitScratchDir, 'v6-unit-result.json');
    fs.mkdirSync(ownedDir, { recursive: true });

    const token = crypto.randomBytes(32).toString('hex');
    const originNs = process.hrtime.bigint().toString();
    const payload = {
      plan: generated.plan,
      handshake: { parentOriginNs: originNs, handshakeStartParentNs: originNs },
      physicalEvidenceToken: token,
    };
    writeAtomicJsonFile(payloadPath, payload);

    try {
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          ps1Path,
          '-PayloadPath',
          payloadPath,
          '-WorkerScript',
          workerScriptPath,
          '-NodeExePath',
          artifactPaths.nodeExePath,
          '-V6DllPath',
          artifactPaths.v6DllPath,
          '-PowerHelperPath',
          artifactPaths.powerHelperPath,
          '-OwnedDir',
          ownedDir,
          '-StdoutPath',
          stdoutPath,
          '-StderrPath',
          stderrPath,
          '-ResultPath',
          resultPath,
          '-ExpectedNodeSha',
          artifactPaths.nodeExeSha256,
          '-ExpectedDllSha',
          artifactPaths.v6DllSha256,
          '-ExpectedPowerSha',
          artifactPaths.powerHelperSha256,
          '-ExpectedWorkerSha',
          workerScriptSha256,
          '-WorkTimeoutMs',
          String(CONFIRMATORY_LIMITS.maxSingleWorkMs),
          '-CleanupTimeoutMs',
          String(CONFIRMATORY_LIMITS.cleanupMaxMs),
          '-MinDuringMiB',
          String(CONFIRMATORY_LIMITS.minAvailableDuringMiB),
          '-MaxPeakJobCommitBytes',
          '201326592',
          '-MonitorIntervalMs',
          '400',
          '-AcRequired',
        ],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: CONFIRMATORY_LIMITS.maxSingleWorkMs + CONFIRMATORY_LIMITS.cleanupMaxMs + 30000,
        }
      );

      const psRes = readJsonRegularFile(resultPath, 'v6UnitResult');
      check(psRes.ok === true, `V6_UNIT_HELPER_FAILED:${unit.unitId}:${String(psRes.failureReason)}`);
      check(typeof psRes.stdoutCopyPath === 'string' && fs.existsSync(psRes.stdoutCopyPath), `V6_UNIT_STDOUT_MISSING:${unit.unitId}`);

      const lines = parseNdjsonFile(psRes.stdoutCopyPath);
      const hsAck = lines.find(l => l.type === 'handshake_ack');
      const capture = lines.find(l => l.type === 'capture');
      check(hsAck && capture, `V6_UNIT_WORKER_OUTPUT_INCOMPLETE:${unit.unitId}`);
      check(psRes.handshakeStartParentNs != null && psRes.handshakeEndParentNs != null, `V6_UNIT_HANDSHAKE_MISSING:${unit.unitId}`);

      const handshakeRttMs = Number(BigInt(psRes.handshakeEndParentNs) - BigInt(psRes.handshakeStartParentNs)) / 1e6;
      const hostProvenance = {
        v6DllSha256: psRes.v6DllSha256,
        limitsFlags: psRes.limitsFlags,
        jobCommitBytes: psRes.jobCommitBytes,
        processCommitBytes: psRes.processCommitBytes,
        activeProcessLimit: psRes.activeProcessLimit,
        peakJobCommitBytes: psRes.peakJobCommitBytes,
        exitCode: psRes.exitCode,
        timedOut: psRes.timedOut,
        terminationError: psRes.terminationError,
        rootExited: psRes.rootExited,
        jobEmptyVerified: psRes.jobEmptyVerified,
        activeAfter: psRes.activeAfter,
        pidsAfter: psRes.pidsAfter,
        tempRemoved: psRes.tempRemoved,
        acStatus: psRes.acStatus,
        logicalCpus: psRes.logicalCpus,
        handshakeRttMs,
        physicalEvidenceToken: token,
        workDurationMs: psRes.workDurationMs,
        cleanupDurationMs: psRes.cleanupDurationMs,
        minDuringAvailableMiB: psRes.minDuringAvailableMiB,
        maxMonitorGapMs: psRes.maxMonitorGapMs,
      };

      const collection = collectConfirmatoryPhysicalCell({
        plan: generated.plan,
        capture,
        monitoring: psRes.monitoring,
        hostProvenance,
        packetSha256,
      });

      const stdoutWriter = store.createBoundedStdoutWriter(unit.unitId, {
        expectedRootCount: generated.arrivalCount,
      });
      writeRowsToBoundedStdoutWriter(stdoutWriter, collection.rows);

      return {
        v6DllSha256: psRes.v6DllSha256,
        limitsFlags: psRes.limitsFlags,
        jobCommitBytes: psRes.jobCommitBytes,
        activeProcessLimit: psRes.activeProcessLimit,
        timedOut: psRes.timedOut,
        terminationError: psRes.terminationError,
        rootExited: psRes.rootExited,
        jobEmptyVerified: psRes.jobEmptyVerified,
        minDuringAvailableMiB: psRes.minDuringAvailableMiB,
        maxMonitorGapMs: psRes.maxMonitorGapMs,
        exitCode: psRes.exitCode,
        signal: null,
        workDurationMs: psRes.workDurationMs,
        cleanupDurationMs: psRes.cleanupDurationMs,
        activeAfter: psRes.activeAfter,
        pidsAfter: psRes.pidsAfter,
        tempRemoved: psRes.tempRemoved,
        collection,
        stdoutWriter,
        monitorSamples: psRes.monitoring,
      };
    } finally {
      if (fs.existsSync(unitScratchDir)) {
        try { fs.rmSync(unitScratchDir, { recursive: true, force: true }); } catch { /* ignore best-effort cleanup */ }
      }
    }
  };
}

/**
 * Read-only verification for Stage 5A physical batch runner.
 * Never activates P14, never executes Invoke-V6PhysicalUnit.ps1, never writes runs/.
 */
export function runStage5aVerifyOnly({
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  manifestPath = null,
} = {}) {
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  const v2Sources = verifyV2EngineSources({ repoRoot });
  const artifactInfo = resolveArtifactCheck({
    manifestPath,
    allowFallbackWhenDefaultAbsent: true,
    repoRoot,
  });
  const stage5aFiles = verifyStage5aFiles();

  const failures = [
    ...p14.failures,
    ...v2Sources.failures,
    ...artifactInfo.res.failures,
    ...stage5aFiles.failures,
  ];
  return {
    ok: failures.length === 0,
    mode: 'VERIFY_ONLY',
    failures,
    packetId: p14.packet?.packetId ?? null,
    packetStatus: p14.packet?.packetStatus ?? null,
    packetSha256: p14.packetSha256,
    pinnedFilesVerified: p14.pinnedFilesVerified,
    qualificationPinsExact: p14.qualificationPinsExact,
    receiptAuthorized: p14.receipt?.authorized === true,
    attemptsAuthorized: p14.receipt?.attemptsAuthorized ?? null,
    templatesCount: p14.templatesCount,
    templatesInactive: p14.templatesInactive,
    runsDirExists: p14.runsDirExists,
    v2SourcesVerified: v2Sources.results ? Object.values(v2Sources.results).filter(r => r.ok).length : 0,
    nativeArtifactsVerified: artifactInfo.res.artifacts
      ? Object.values(artifactInfo.res.artifacts).filter(r => r.ok).length
      : 0,
    manifestPathUsed: artifactInfo.manifestPathUsed,
    manifestVerified: artifactInfo.manifestVerified,
    stage5aFileHashes: stage5aFiles.hashes,
    batchAllowlist: [...STAGE5A_PHYSICAL_BATCH_IDS],
    livePathExecutes: false,
  };
}

/**
 * Fail-closed Stage 5A live physical batch entrypoint.
 * Strictly forbids any synthetic/test-only overrides or injected doubles.
 */
export async function runStage5aPhysicalBatch(opts = {}) {
  check(opts && typeof opts === 'object' && !Array.isArray(opts), 'STAGE5A_OPTS_INVALID');
  for (const key of Reflect.ownKeys(opts)) {
    if (typeof key === 'string' && FORBIDDEN_LIVE_KEY_SET.has(key)) {
      throw new Error(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`);
    }
  }

  const {
    batchId,
    studyDir = null,
    manifestPath = null,
    continuationPath = null,
    priorEvidencePath = null,
    proposalOutPath = null,
    repoRoot = DEFAULT_REPO_ROOT,
    p14Dir = DEFAULT_P14_DIR,
  } = opts;

  // Step 1: P14 integrity (8e755d51..., 43 pins, qualificationPins, approval binding, 6 templates).
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${p14.failures.join(';')}`);

  // Step 2: Physical batch allowlist ONLY (rejects offline-1, offline-2, unknown).
  assertSafePhysicalBatchId(batchId);

  // Step 3: Active owner-signed receipt check (isDryRunForTestOnly: false).
  verifyConfirmatoryReceipt(p14.receipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: false,
  });

  // Step 4: Continuation approval check for every non-fit-1 batch (exact transition map).
  const priorBatchId = STAGE5A_PRIOR_BATCH_BY_BATCH[batchId];
  let continuationReceipt = null;
  let priorBatchEvidence = null;
  if (priorBatchId !== null) {
    const resolvedContPath =
      continuationPath ??
      path.win32.join(
        path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
        STAGE5A_CONTINUATION_FILE_BY_BATCH[batchId]
      );
    continuationReceipt = readJsonRegularFile(resolvedContPath, 'continuationReceipt');
    check(typeof priorEvidencePath === 'string' && priorEvidencePath.trim().length > 0, 'PRIOR_EVIDENCE_PATH_REQUIRED');
    priorBatchEvidence = readJsonRegularFile(priorEvidencePath, 'priorBatchEvidence');
    check(priorBatchEvidence.batchId === priorBatchId, `PRIOR_BATCH_ID_MISMATCH:expected=${priorBatchId}:actual=${priorBatchEvidence.batchId}`);
    verifyContinuationApproval(continuationReceipt, {
      expectedPacketSha256: p14.packetSha256,
      expectedFromBatch: priorBatchId,
      expectedToBatch: batchId,
      expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,
      expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,
      expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,
      expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,
      expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
      expectedPriorObservedPostAckMs: priorBatchEvidence.observedPostAckMs ?? null,
      isDryRunForTestOnly: false,
    });
  }

  // Step 5: Safe studyDir + host preflight + staged/native artifact check + Stage 5A file hashes.
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  const hostPreflight = runStage5HostPreflight({
    repoRoot,
    p14Dir,
    includeP14: false,
    includeV2Sources: true,
    verifyPowerHelper: true,
  });
  check(hostPreflight.ok, `HOST_PREFLIGHT_FAILED:${hostPreflight.failures.join(';')}`);

  const artifactInfo = resolveArtifactCheck({
    manifestPath,
    allowFallbackWhenDefaultAbsent: false,
    repoRoot,
  });
  check(artifactInfo.res.ok, `NATIVE_ARTIFACTS_FAILED:${artifactInfo.res.failures.join(';')}`);

  const stage5aFiles = verifyStage5aFiles();
  check(stage5aFiles.ok, `STAGE5A_FILES_FAILED:${stage5aFiles.failures.join(';')}`);

  // Step 6: Live-qualified pin bridge (NEVER allowInjectedDoublesForTestOnly), store, live observer.
  const proof = buildCanonicalQualificationProofObject();
  const artifactPaths = resolveArtifactPaths(artifactInfo.res);
  const clock = makeLiveClock();

  const pinBridge = createLiveQualifiedWindowsPinBridge({
    studyDir: resolvedStudyDir,
    helperExePath: artifactPaths.pinHelperExePath,
    qualificationProof: proof,
  });
  check(pinBridge.liveWin32Qualified === true && pinBridge.syntheticTestOnly === false, 'LIVE_PIN_BRIDGE_REQUIRED');

  const store = createConfirmatoryStore({
    studyDir: resolvedStudyDir,
    allowCreate: batchId === 'fit-1',
    collectionPinProvider: pinBridge,
  });

  const completionObserver = createLiveStandaloneCompletionObserver({
    clock,
    qualificationProof: proof,
    onAck: ctx => {
      recordIndependentObserverAck({
        store: ctx.store,
        unitId: ctx.unitId,
        invocationId: ctx.invocationId,
        packetSha256: ctx.packetSha256,
        attemptSha256: ctx.attemptSha256,
        transcriptSha256: ctx.transcriptSha256,
        finalizationSha256: ctx.finalizationSha256,
        workerResult: ctx.workerResult,
        observedPostAckElapsedMs: clock.nowMs() - ctx.postAckStartMs,
        observerId: 'stage5a-live-parent-observer',
        observerClockDomain: 'WINDOWS_MONOTONIC_PARENT',
        observerMode: 'LIVE_PARENT_OBSERVER',
        syntheticTestOnly: false,
        clock,
        postAckStartMs: ctx.postAckStartMs,
      });
    },
  });

  // Step 7: Build canonical batch units (reconstructing locked 4x fits from disk for held-out).
  const { design } = loadAndVerifyConfirmatoryDesign(repoRoot);
  const { units, planByUnitId, admission } = resolveBatchUnits({
    batchId,
    design,
    store,
    packetSha256: p14.packetSha256,
    isDryRunForTestOnly: false,
  });

  // Step 8: Execute runConfirmatoryPhysicalBatch synchronously via Invoke-V6PhysicalUnit.ps1.
  const workerLauncher = createPowerShellUnitLauncher({
    studyDir: resolvedStudyDir,
    packetSha256: p14.packetSha256,
    store,
    planByUnitId,
    artifactPaths,
    workerScriptPath: path.win32.join(HERE, 'stage5a-physical-worker.mjs'),
    workerScriptSha256: stage5aFiles.hashes['stage5a-physical-worker.mjs'],
    ps1Path: path.win32.join(HERE, 'Invoke-V6PhysicalUnit.ps1'),
  });

  const batchResult = runConfirmatoryPhysicalBatch({
    batchId,
    units,
    design,
    expectedAdmission: admission
      ? {
          lockedFitCHash: admission.lockedFitCHash,
          lockedFitVHash: admission.lockedFitVHash,
          aggregatePlanHash: admission.aggregatePlanHash,
          planIdentityHash: admission.planIdentityHash,
        }
      : null,
    packetSha256: p14.packetSha256,
    receipt: p14.receipt,
    continuationReceipt,
    priorBatchEvidence,
    store,
    hostProbe: () => ({
      availableMiB: hostPreflight.freeMiB,
      logicalCpus: hostPreflight.logicalCpus,
      acStatus: hostPreflight.acStatus,
    }),
    workerLauncher,
    clock,
    invocationId: makeInvocationId(batchId),
    completionObserver,
    isDryRunForTestOnly: false,
  });

  // Step 9: Write post-batch summary JSON + inactive continuation proposal JSON.
  const summaryPath = path.win32.join(resolvedStudyDir, 'stage5a-summaries', `batch-${batchId}.summary.json`);
  const summaryObj = {
    format: 'RL_SV_STAGE5A_BATCH_SUMMARY_R1',
    batchId,
    packetSha256: p14.packetSha256,
    manifestPathUsed: artifactInfo.manifestPathUsed,
    stage5aFileHashes: stage5aFiles.hashes,
    status: batchResult.status,
    eligibleForContinuation: batchResult.eligibleForContinuation ?? false,
    invocationId: batchResult.invocationId ?? null,
    attemptSha256: batchResult.attemptSha256 ?? null,
    transcriptSha256: batchResult.transcriptSha256 ?? null,
    finalizationSha256: batchResult.finalizationSha256 ?? null,
    observerAckSha256: batchResult.observerAckSha256 ?? null,
    continuationGrantSha256: batchResult.continuationGrantSha256 ?? null,
    observedPostAckElapsedMs: batchResult.observedPostAckElapsedMs ?? null,
    chargedStudyBytes: batchResult.chargedStudyBytes ?? null,
    completedUnits: batchResult.completedUnits ?? [],
    error: batchResult.error ?? null,
  };
  const summaryWritten = writeAtomicJsonFile(summaryPath, summaryObj);

  const proposal = buildInactiveContinuationProposal({
    fromBatch: batchId,
    packetSha256: p14.packetSha256,
    batchResult,
  });
  const resolvedProposalPath =
    proposalOutPath ??
    path.win32.join(resolvedStudyDir, 'stage5a-proposals', STAGE5A_PROPOSAL_FILE_BY_BATCH[batchId]);
  const proposalWritten = writeAtomicJsonFile(resolvedProposalPath, proposal);

  return freeze({
    ok: batchResult.status === 'VERIFIED_COMPLETED',
    batchId,
    packetSha256: p14.packetSha256,
    batchResult,
    summaryPath: summaryWritten.path,
    summarySha256: summaryWritten.sha256,
    proposalPath: proposalWritten.path,
    proposalSha256: proposalWritten.sha256,
    proposal,
  });
}

/**
 * Explicit offline test-only runner strictly gated by allowSyntheticForTestOnly === true.
 * Preserves exact pre-init check order and can NEVER report liveQualified: true.
 */
export async function runStage5aPhysicalBatchForTestOnly({
  allowSyntheticForTestOnly = false,
  batchId,
  studyDir,
  manifestPath = null,
  proposalOutPath = null,
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  receipt = null,
  continuationReceipt = null,
  priorBatchEvidence = null,
  lockedFitC = null,
  lockedFitV = null,
  dryRunOnly = false,
  deps = {},
  trace = [],
} = {}) {
  check(allowSyntheticForTestOnly === true, 'SYNTHETIC_TEST_ONLY_REQUIRED');
  check(deps && typeof deps === 'object' && !Array.isArray(deps), 'TEST_DEPS_INVALID');

  // Step 1: P14 integrity
  trace.push('p14_integrity');
  const p14 = deps.verifyP14
    ? deps.verifyP14({ repoRoot, p14Dir })
    : verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${(p14.failures ?? []).join(';')}`);

  // Step 2: Physical batch allowlist
  trace.push('batch_allowlist');
  assertSafePhysicalBatchId(batchId);

  // Step 3: Receipt check
  trace.push('receipt_check');
  const activeReceipt = receipt ?? p14.receipt;
  verifyConfirmatoryReceipt(activeReceipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: true,
  });

  // Step 4: Continuation approval check for non-fit-1
  const priorBatchId = STAGE5A_PRIOR_BATCH_BY_BATCH[batchId];
  if (priorBatchId !== null) {
    trace.push('continuation_check');
    verifyContinuationApproval(continuationReceipt, {
      expectedPacketSha256: p14.packetSha256,
      expectedFromBatch: priorBatchId,
      expectedToBatch: batchId,
      expectedPriorAttemptSha256: priorBatchEvidence?.attemptSha256,
      expectedPriorTranscriptSha256: priorBatchEvidence?.transcriptSha256,
      expectedPriorFinalizationSha256: priorBatchEvidence?.finalizationSha256,
      expectedPriorObserverAckSha256: priorBatchEvidence?.observerAckSha256,
      expectedPriorContinuationGrantSha256: priorBatchEvidence?.continuationGrantSha256,
      expectedPriorObservedPostAckMs: priorBatchEvidence?.observedPostAckMs ?? null,
      isDryRunForTestOnly: true,
    });
  }

  // Step 5: Safe studyDir + host preflight + artifact check + Stage 5A file hashes
  trace.push('study_dir_check');
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  trace.push('host_preflight');
  const hostRes = deps.hostPreflight
    ? deps.hostPreflight()
    : runStage5HostPreflight({
        repoRoot,
        p14Dir,
        includeP14: false,
        includeV2Sources: true,
        verifyPowerHelper: true,
        readAcStatus: deps.readAcStatus,
        duringSamples: deps.duringSamples,
        platform: deps.platform,
        arch: deps.arch,
        logicalCpus: deps.logicalCpus,
        freeMiB: deps.freeMiB,
        hashFile: deps.hashFile,
      });
  check(hostRes.ok, `HOST_PREFLIGHT_FAILED:${(hostRes.failures ?? []).join(';')}`);

  trace.push('artifact_check');
  const artifactsRes = deps.verifyArtifacts
    ? deps.verifyArtifacts()
    : resolveArtifactCheck({
        manifestPath,
        allowFallbackWhenDefaultAbsent: true,
        hashFile: deps.hashFile,
        repoRoot,
      }).res;
  check(artifactsRes.ok, `NATIVE_ARTIFACTS_FAILED:${(artifactsRes.failures ?? []).join(';')}`);

  const stage5aFiles = deps.verifyStage5aFiles
    ? deps.verifyStage5aFiles()
    : verifyStage5aFiles({ hashFile: deps.hashFile ?? hashRegularFileSync });
  check(stage5aFiles.ok, `STAGE5A_FILES_FAILED:${(stage5aFiles.failures ?? []).join(';')}`);

  // Step 6: Synthetic pin bridge / store / observer wiring
  trace.push('wire_factories');
  check(deps.clock && typeof deps.clock.nowMs === 'function', 'TEST_CLOCK_REQUIRED');
  const proof = buildCanonicalQualificationProofObject();
  const artifactPaths = resolveArtifactPaths(artifactsRes);

  const pinBridge = deps.pinBridge
    ? deps.pinBridge
    : createLiveQualifiedWindowsPinBridge({
        studyDir: resolvedStudyDir,
        helperExePath: artifactPaths.pinHelperExePath,
        qualificationProof: proof,
        hashFile: deps.hashFile,
        transportFactory: deps.pinTransportFactory,
        allowInjectedDoublesForTestOnly: true,
      });
  if (pinBridge.liveWin32Qualified !== false || pinBridge.syntheticTestOnly !== true) {
    throw new Error('TEST_PIN_BRIDGE_MUST_BE_SYNTHETIC');
  }

  const store = deps.store
    ? deps.store
    : createConfirmatoryStore({
        studyDir: resolvedStudyDir,
        allowCreate: batchId === 'fit-1',
        collectionPinProvider: pinBridge,
      });

  const observer = deps.observer !== undefined
    ? deps.observer
    : undefined;

  if (dryRunOnly) {
    return freeze({
      ok: true,
      syntheticTestOnly: true,
      liveQualified: false,
      batchId,
      priorBatchId,
      packetSha256: p14.packetSha256,
      studyDir: resolvedStudyDir,
      trace: Object.freeze([...trace]),
      pinBridge,
      store,
    });
  }

  // Step 7: Build canonical batch units
  trace.push('build_units');
  const design = deps.design ?? loadAndVerifyConfirmatoryDesign(repoRoot).design;
  const { units, planByUnitId, admission } = resolveBatchUnits({
    batchId,
    design,
    store,
    packetSha256: p14.packetSha256,
    lockedFitC,
    lockedFitV,
    isDryRunForTestOnly: true,
  });

  // Step 8: Execute runConfirmatoryPhysicalBatch with synthetic workerLauncher
  trace.push('run_batch');
  check(typeof deps.workerLauncher === 'function', 'TEST_WORKER_LAUNCHER_REQUIRED');
  const invocationId = deps.invocationId ?? makeInvocationId(batchId);
  const batchResult = runConfirmatoryPhysicalBatch({
    batchId,
    units,
    design,
    expectedAdmission: admission
      ? {
          lockedFitCHash: admission.lockedFitCHash,
          lockedFitVHash: admission.lockedFitVHash,
          aggregatePlanHash: admission.aggregatePlanHash,
          planIdentityHash: admission.planIdentityHash,
        }
      : null,
    packetSha256: p14.packetSha256,
    receipt: activeReceipt,
    continuationReceipt,
    priorBatchEvidence,
    store,
    hostProbe: () => ({
      availableMiB: hostRes.freeMiB ?? 4096,
      logicalCpus: hostRes.logicalCpus ?? 8,
      acStatus: hostRes.acStatus ?? 'Online',
    }),
    workerLauncher: unit => deps.workerLauncher(unit, { store, planByUnitId, packetSha256: p14.packetSha256 }),
    clock: deps.clock,
    invocationId,
    completionObserver: observer,
    isDryRunForTestOnly: true,
  });

  // Step 9: Write post-batch summary JSON + inactive continuation proposal JSON
  trace.push('write_summary_and_proposal');
  const summaryPath = path.win32.join(resolvedStudyDir, 'stage5a-summaries', `batch-${batchId}.summary.json`);
  const summaryWritten = writeAtomicJsonFile(summaryPath, {
    format: 'RL_SV_STAGE5A_BATCH_SUMMARY_R1',
    syntheticTestOnly: true,
    liveQualified: false,
    batchId,
    packetSha256: p14.packetSha256,
    status: batchResult.status,
    eligibleForContinuation: batchResult.eligibleForContinuation ?? false,
    invocationId: batchResult.invocationId ?? null,
    attemptSha256: batchResult.attemptSha256 ?? null,
    transcriptSha256: batchResult.transcriptSha256 ?? null,
    finalizationSha256: batchResult.finalizationSha256 ?? null,
    observerAckSha256: batchResult.observerAckSha256 ?? null,
    continuationGrantSha256: batchResult.continuationGrantSha256 ?? null,
    observedPostAckElapsedMs: batchResult.observedPostAckElapsedMs ?? null,
    completedUnits: batchResult.completedUnits ?? [],
    error: batchResult.error ?? null,
  });

  const proposal = buildInactiveContinuationProposal({
    fromBatch: batchId,
    packetSha256: p14.packetSha256,
    batchResult,
  });
  const resolvedProposalPath =
    proposalOutPath ??
    path.win32.join(resolvedStudyDir, 'stage5a-proposals', STAGE5A_PROPOSAL_FILE_BY_BATCH[batchId]);
  const proposalWritten = writeAtomicJsonFile(resolvedProposalPath, proposal);

  return freeze({
    ok: batchResult.status === 'VERIFIED_COMPLETED',
    syntheticTestOnly: true,
    liveQualified: false,
    batchId,
    priorBatchId,
    packetSha256: p14.packetSha256,
    studyDir: resolvedStudyDir,
    trace: Object.freeze([...trace]),
    batchResult,
    summaryPath: summaryWritten.path,
    summarySha256: summaryWritten.sha256,
    proposalPath: proposalWritten.path,
    proposalSha256: proposalWritten.sha256,
    proposal,
  });
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let batchId = null;
  let studyDir = null;
  let manifestPath = null;
  let continuationPath = null;
  let priorEvidencePath = null;
  let proposalOutPath = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--batch') {
      batchId = argv[++i] ?? '';
    } else if (arg === '--study-dir') {
      studyDir = argv[++i] ?? '';
    } else if (arg === '--manifest') {
      manifestPath = argv[++i] ?? '';
    } else if (arg === '--continuation') {
      continuationPath = argv[++i] ?? '';
    } else if (arg === '--prior-evidence') {
      priorEvidencePath = argv[++i] ?? '';
    } else if (arg === '--proposal-out') {
      proposalOutPath = argv[++i] ?? '';
    } else {
      throw new Error(`UNKNOWN_CLI_ARG:${arg}`);
    }
  }
  if (verifyOnly && batchId !== null) {
    throw new Error('CONFLICTING_CLI_FLAGS:VERIFY_ONLY_AND_BATCH');
  }
  if (!verifyOnly && batchId === null) {
    throw new Error('CLI_MODE_REQUIRED:USE_VERIFY_ONLY_OR_BATCH');
  }
  return {
    verifyOnly,
    batchId,
    studyDir,
    manifestPath,
    continuationPath,
    priorEvidencePath,
    proposalOutPath,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.verifyOnly) {
    const out = runStage5aVerifyOnly({ manifestPath: args.manifestPath });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exitCode = 1;
    return;
  }
  const out = await runStage5aPhysicalBatch({
    batchId: args.batchId,
    studyDir: args.studyDir,
    manifestPath: args.manifestPath,
    continuationPath: args.continuationPath,
    priorEvidencePath: args.priorEvidencePath,
    proposalOutPath: args.proposalOutPath,
  });
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    console.error(JSON.stringify({ ok: false, error: String(err?.message ?? err) }));
    process.exitCode = 1;
  });
}
