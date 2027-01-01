// Stage 5C R1.3 live offline-slot runner & read-only CLI (SOURCE-ONLY, INACTIVE).
// Wires frozen R1.4 contract/planner/store/watchdog/port/observer with pre-transpiled
// stage5-offline-worker-r2.mjs (bf2a6058...) and pinned Stage 5C Qual Probe R2 proof (6bb765f6...).
// Zero edits to frozen R1.4, Stage 5C R1/R1.1/R1.2, Qual R1/R2, or binding.mjs.
// Keeps runner strictly INACTIVE pending explicit owner activation of offline-1.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  check,
  freeze,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  createRealMonotonicClock,
  createRealScheduler,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/live-broker-transport.mjs';
import { buildConfirmatoryOfflinePlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';
import {
  recordIndependentObserverAck,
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
import {
  createLiveQualifiedWindowsV6BrokerPort,
  createLiveStandaloneCompletionObserver,
  createWindowsV6BrokerPort,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';
import {
  isForbiddenNativeDest,
  verifyNativeArtifacts,
  verifyStagedManifest,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  STAGE5_PINNED_V2_SOURCES,
  hashRegularFileSync,
  runStage5HostPreflight,
  verifyP14PacketIntegrity,
  verifyV2EngineSources,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import { verifyBaseline } from '../../../calibration/region-lab/pilots/service-variability-r2/binding.mjs';
import {
  STAGE5C_OFFLINE_SLOT_IDS,
  STAGE5C_PRIOR_BATCH_BY_SLOT,
  STAGE5C_QUALIFICATION_GAPS,
  STAGE5C_QUALIFICATION_TRACE,
  buildExpectedOfflineRolesMap,
  extractRequiredPriorObservedPostAckMs,
  runStage5cOfflineSlotCore,
} from './stage5c-offline-slot-core.mjs';
import { writeVerifiedV2TranspiledBundle } from '../region-lab-calibration-confirmatory-stage5c-qual-r2/v2-transpiled-bundle.mjs';

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)).replace(/\//g, '\\'));

export const STAGE5C_QUAL_R2_PINS = Object.freeze({
  qualR2ResultSha256: '6bb765f6affd54241d952e1775e72c8c37157a3f67deb126b246199356f02348',
  qualR2AttemptSha256: '36d075954fffc881697e9b967ea7c8bfe14b35d4984b4c28f100a3fa7056b76e',
  workerR2Sha256: 'bf2a60581cc93ed75a2c1899f617c6e32cdd9ad9297f6d43f45edf299300251b',
  preTranspiledBindingSha256: 'c566bbc4e0e7cb4362a0c0062a81bf00a66ae7d0e7c6a7b08aaf8cb353433a2f',
  transpiledBundleSha256: '44fdd02411b4df83cb0eb0f49d0053f547d0262c994941f6f46af84a91b759c6',
});

export const STAGE5C_R1_3_STATUS = Object.freeze({
  revision: 'R1.3',
  active: false,
  liveExecutionAuthorized: false,
  qualificationGapsOpen: false,
  qualR2ResultSha256: STAGE5C_QUAL_R2_PINS.qualR2ResultSha256,
  reason: 'INACTIVE_REVISION_PENDING_EXPLICIT_OFFLINE1_OWNER_ACTIVATION',
});

export const DEFAULT_STAGED_MANIFEST_PATH = 'C:\\Users\\mubas\\stressforge-stage5-bin\\staged-manifest.json';

export const STAGE5_OFFLINE_WORKER_EXPECTED_SHA256 =
  '5df25f1cee5e2cb79c40e0c17d112418a046eeb018b4e1a0c7520bf9f93a6940';

export const STAGE5C_OFFLINE_BATCH_IDS = STAGE5C_OFFLINE_SLOT_IDS;
export const STAGE5C_PRIOR_BATCH_BY_BATCH = STAGE5C_PRIOR_BATCH_BY_SLOT;

export const STAGE5C_NEXT_BATCH_BY_BATCH = Object.freeze({
  'offline-1': 'offline-2',
  'offline-2': null,
});

export const STAGE5C_CONTINUATION_FILE_BY_BATCH = Object.freeze({
  'offline-1': 'continuation.heldout-3-to-offline.json',
  'offline-2': 'continuation.offline-1-to-offline-2.json',
});

export const STAGE5C_PROPOSAL_FILE_BY_BATCH = Object.freeze({
  'offline-1': 'continuation.offline-1-to-offline-2.proposal.json',
  'offline-2': 'final-evaluation.proposal.json',
});

export const FORBIDDEN_LIVE_KEYS = Object.freeze([
  'allowSyntheticForTestOnly',
  'allowInjectedDoublesForTestOnly',
  'isDryRunForTestOnly',
  'deps',
  'hostProbe',
  'duringHostSample',
  'duringHostMonitor',
  'hashFile',
  'transportFactory',
  'brokerTransportFactory',
  'pinTransportFactory',
  'brokerPortFactory',
  'pinBridgeFactory',
  'observerFactory',
  'storeFactory',
  'scheduler',
  'clock',
  'receipt',
  'continuationReceipt',
  'syntheticTestOnly',
  'v2BundleInfo',
  'verifyPostBaseline',
]);

const OFFLINE_BATCH_ID_SET = new Set(STAGE5C_OFFLINE_BATCH_IDS);
const FORBIDDEN_LIVE_KEY_SET = new Set(FORBIDDEN_LIVE_KEYS);
const HEX64_RE = /^[a-f0-9]{64}$/;
const STAGE5C_SCRIPT_NAMES = Object.freeze([
  'stage5c-offline-slot-core.mjs',
  'stage5c-offline-runner.mjs',
]);

function safeErrorMessage(err, fallback = 'UNKNOWN_ERROR') {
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

function assertSafeOfflineBatchId(batchId) {
  check(
    typeof batchId === 'string' && OFFLINE_BATCH_ID_SET.has(batchId),
    `STAGE5C_OFFLINE_BATCH_ID_INVALID:${String(batchId)}`
  );
  return batchId;
}

function assertSafeStudyDir(studyDir, { repoRoot = DEFAULT_REPO_ROOT, p14Dir = DEFAULT_P14_DIR } = {}) {
  check(typeof studyDir === 'string' && studyDir.trim().length > 0, 'STUDY_DIR_REQUIRED');
  check(!isForbiddenNativeDest(studyDir, repoRoot), `STUDY_DIR_FORBIDDEN_NATIVE_DIR:${studyDir}`);
  const winStudy = String(studyDir).replace(/\//g, '\\');
  assertWindowsBackslashPath(winStudy, 'studyDir');
  const resolvedStudy = path.win32.resolve(winStudy).replace(/\\+$/, '').toLowerCase();
  const resolvedP14 = path.win32.resolve(String(p14Dir).replace(/\//g, '\\')).replace(/\\+$/, '').toLowerCase();
  check(
    resolvedStudy !== resolvedP14 && !resolvedStudy.startsWith(resolvedP14 + '\\'),
    `STUDY_DIR_FORBIDDEN_INSIDE_P14:${studyDir}`
  );
  return path.win32.resolve(winStudy);
}

function isPathInsideDir(targetPath, baseDir) {
  const normTarget = path.win32.resolve(String(targetPath).replace(/\//g, '\\')).toLowerCase();
  const normBase = path.win32.resolve(String(baseDir).replace(/\//g, '\\')).replace(/\\+$/, '').toLowerCase();
  return normTarget === normBase || normTarget.startsWith(normBase + '\\');
}

function readJsonRegularFile(filePath, label) {
  const winPath = String(filePath).replace(/\//g, '\\');
  assertWindowsBackslashPath(winPath, label);
  const st = fs.lstatSync(winPath);
  check(!st.isSymbolicLink() && st.isFile(), `FILE_TARGET_UNSAFE:${label}:${winPath}`);
  return JSON.parse(fs.readFileSync(winPath, 'utf8').replace(/^\uFEFF/, ''));
}

function serializeJsonBuffer(obj) {
  return Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function writeAtomicBuffer(filePath, buf) {
  const winPath = String(filePath).replace(/\//g, '\\');
  assertWindowsBackslashPath(winPath, 'outputJsonPath');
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
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    throw err;
  }
  return { path: winPath, sha256: crypto.createHash('sha256').update(buf).digest('hex'), byteLength: buf.length };
}

function makeInvocationId(batchId) {
  const stamp = Date.now().toString(36);
  const rand = crypto.randomBytes(4).toString('hex');
  return `s5c_r1_3_${batchId}_${stamp}_${rand}`.slice(0, 64);
}

/**
 * Builds a compact summary omitting the redundant 252-element `processedRoleKeys` array
 * (the authoritative list remains persisted inside `transcript.json`).
 */
export function buildCompactSlotSummary(slotResult, extra = {}) {
  const { processedRoleKeys, ...rest } = slotResult ?? {};
  return {
    format: 'RL_SV_STAGE5C_OFFLINE_SUMMARY_R1_3',
    runnerRevision: STAGE5C_R1_3_STATUS.revision,
    ...extra,
    ...rest,
    processedRoleCount: Array.isArray(processedRoleKeys) ? processedRoleKeys.length : 0,
  };
}

/**
 * Persists summary/proposal outputs safely without clobbering canonical completed artifacts
 * and while enforcing the 64 MiB cumulative study byte cap including transient `.tmp.*` overhead.
 */
export function persistSlotOutputsSafe({
  slotResult,
  batchId,
  resolvedStudyDir,
  resolvedProposalPath,
  packetSha256,
  store,
  extraSummaryFields,
}) {
  if (slotResult?.status === 'REJECTED_PREFLIGHT') {
    return {
      summaryPath: null,
      summarySha256: null,
      proposalPath: null,
      proposalSha256: null,
      proposal: null,
    };
  }

  const currentBytes =
    typeof store.getEffectiveChargedBytes === 'function'
      ? store.getEffectiveChargedBytes()
      : typeof store.getTotalBytesUsed === 'function'
        ? store.getTotalBytesUsed()
        : 0;

  if (
    slotResult?.status === 'VERIFIED_COMPLETED' &&
    slotResult?.eligibleForContinuation === true &&
    slotResult?.studyLockRetained !== true
  ) {
    const summaryPath = path.win32.join(resolvedStudyDir, 'stage5c-summaries', `batch-${batchId}.summary.json`);
    const summaryObj = buildCompactSlotSummary(slotResult, { batchId, packetSha256, ...extraSummaryFields });
    const summaryBuf = serializeJsonBuffer(summaryObj);
    const proposal = buildInactiveOfflineProposal({ fromBatch: batchId, packetSha256, slotResult });
    const proposalBuf = serializeJsonBuffer(proposal);
    const proposalInsideStudy = isPathInsideDir(resolvedProposalPath, resolvedStudyDir);
    const peakBytes = proposalInsideStudy
      ? Math.max(
          currentBytes + summaryBuf.length * 2,
          currentBytes + summaryBuf.length + proposalBuf.length * 2
        )
      : currentBytes + summaryBuf.length * 2;
    check(
      peakBytes <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
      `SUMMARY_PROPOSAL_STORAGE_CAP_EXCEEDED:${peakBytes}>${CONFIRMATORY_LIMITS.maxCumulativeStudyBytes}`
    );
    const summaryWritten = writeAtomicBuffer(summaryPath, summaryBuf);
    const proposalWritten = writeAtomicBuffer(resolvedProposalPath, proposalBuf);
    return {
      summaryPath: summaryWritten.path,
      summarySha256: summaryWritten.sha256,
      proposalPath: proposalWritten.path,
      proposalSha256: proposalWritten.sha256,
      proposal,
    };
  }

  // Non-success terminal outcome: never clobber canonical summary and never emit continuation proposal.
  if (slotResult?.studyLockRetained === true) {
    return {
      summaryPath: null,
      summarySha256: null,
      proposalPath: null,
      proposalSha256: null,
      proposal: null,
    };
  }
  const safeInv = String(slotResult?.invocationId ?? 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const failedSummaryPath = path.win32.join(resolvedStudyDir, 'stage5c-summaries', `failed-${batchId}-${safeInv}.summary.json`);
  const summaryObj = buildCompactSlotSummary(slotResult, { batchId, packetSha256, ...extraSummaryFields });
  const summaryBuf = serializeJsonBuffer(summaryObj);
  if (currentBytes + summaryBuf.length * 2 > CONFIRMATORY_LIMITS.maxCumulativeStudyBytes) {
    return {
      summaryPath: null,
      summarySha256: null,
      proposalPath: null,
      proposalSha256: null,
      proposal: null,
    };
  }
  const summaryWritten = writeAtomicBuffer(failedSummaryPath, summaryBuf);
  return {
    summaryPath: summaryWritten.path,
    summarySha256: summaryWritten.sha256,
    proposalPath: null,
    proposalSha256: null,
    proposal: null,
  };
}

export { persistSlotOutputsSafe as persistSlotOutputsSafeForTestOnly };

/**
 * Periodic async during-slot host monitor (replaces synchronous between-role hook).
 */
export function createPeriodicHostMonitor({ clock, sampleOnce, intervalMs = 450 } = {}) {
  check(clock && typeof clock.nowMs === 'function', 'HOST_MONITOR_CLOCK_REQUIRED');
  check(typeof sampleOnce === 'function', 'HOST_MONITOR_SAMPLE_FN_REQUIRED');
  check(Number.isFinite(intervalMs) && intervalMs > 0 && intervalMs <= 500, 'HOST_MONITOR_INTERVAL_INVALID');

  let timer = null;
  let running = false;
  let buffer = [];

  function captureOne() {
    try {
      const s = sampleOnce(clock.nowMs());
      if (s && typeof s === 'object') buffer.push(s);
    } catch {
      // Sample error surfaces as missing/stalled gap in validateDuringHostSampleBatch.
    }
  }

  return freeze({
    start() {
      if (running) return;
      running = true;
      buffer = [];
      captureOne();
      timer = setInterval(captureOne, intervalMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
    },
    drainSamples() {
      const out = buffer;
      buffer = [];
      return out;
    },
    stop() {
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
      running = false;
      const out = buffer;
      buffer = [];
      return out;
    },
  });
}

/**
 * Parses plain-text stdout emitted by `timing-r2-win32-power-status-v2.exe`
 * (matching `stage5-host-gate.mjs:372` and `Invoke-V6PhysicalUnit.ps1:115-119,202-204`).
 * Accepts ONLY literal `'Online'` or `'Offline'` after BOM/whitespace trimming.
 */
export function parsePowerHelperStdout(stdout) {
  const raw = String(stdout ?? '').replace(/^\uFEFF/, '').trim();
  if (raw === 'Online' || raw === 'Offline') return raw;
  return 'UNKNOWN';
}

export function createLiveDuringHostMonitor({
  clock,
  powerHelperPath,
  initialAcStatus = 'Online',
  intervalMs = 450,
  execFileFn = execFile,
  freeMemFn = () => os.freemem(),
} = {}) {
  let cachedAcStatus = initialAcStatus;
  let lastAcOkMs = clock.nowMs();
  let acPollInFlight = false;
  let stopped = false;
  let activeChild = null;

  function refreshAcAsync() {
    if (stopped || acPollInFlight || !powerHelperPath) return;
    acPollInFlight = true;
    try {
      activeChild = execFileFn(
        powerHelperPath,
        [],
        { timeout: 1000, windowsHide: true },
        (err, stdout) => {
          activeChild = null;
          acPollInFlight = false;
          if (stopped) return;
          if (err) {
            cachedAcStatus = 'UNKNOWN';
            return;
          }
          const status = parsePowerHelperStdout(stdout);
          cachedAcStatus = status;
          if (status === 'Online') {
            try {
              lastAcOkMs = clock.nowMs();
            } catch {
              cachedAcStatus = 'UNKNOWN';
            }
          }
        }
      );
    } catch {
      activeChild = null;
      acPollInFlight = false;
      if (!stopped) cachedAcStatus = 'UNKNOWN';
    }
  }

  const inner = createPeriodicHostMonitor({
    clock,
    intervalMs,
    sampleOnce: tMs => {
      refreshAcAsync();
      const stale = tMs - lastAcOkMs > 2000;
      return {
        tMs,
        freeMiB: freeMemFn() / 1048576,
        acStatus: stale ? 'UNKNOWN' : cachedAcStatus,
      };
    },
  });

  return freeze({
    start: () => {
      stopped = false;
      inner.start();
    },
    drainSamples: () => inner.drainSamples(),
    stop: () => {
      stopped = true;
      if (activeChild != null) {
        try {
          if (typeof activeChild.kill === 'function') activeChild.kill();
        } catch {
          // Best-effort termination of in-flight power status helper.
        }
        activeChild = null;
      }
      acPollInFlight = false;
      return inner.stop();
    },
  });
}

/**
 * Live-qualified completion observer wrapper that captures `recordIndependentObserverAck`
 * digest and timing so clean live runs produce `PUBLISHED_CLEAN` and `postPublishDiagnostic: null`.
 * Explicitly guards against re-entrant calls.
 */
export function createStage5cLiveCompletionObserver({
  clock,
  qualificationProof,
  observerId = 'stage5c-r1.3-live-parent-observer',
  ackRecorder = recordIndependentObserverAck,
} = {}) {
  let inFlight = false;
  let currentAck = null;
  const inner = createLiveStandaloneCompletionObserver({
    clock,
    qualificationProof,
    onAck: ctx => {
      currentAck = ackRecorder({
        store: ctx.store,
        unitId: ctx.unitId,
        invocationId: ctx.invocationId,
        packetSha256: ctx.packetSha256,
        attemptSha256: ctx.attemptSha256,
        transcriptSha256: ctx.transcriptSha256,
        finalizationSha256: ctx.finalizationSha256,
        workerResult: ctx.workerResult,
        observedPostAckElapsedMs: clock.nowMs() - ctx.postAckStartMs,
        observerId,
        observerClockDomain: 'WINDOWS_MONOTONIC_PARENT',
        observerMode: 'LIVE_PARENT_OBSERVER',
        syntheticTestOnly: false,
        clock,
        postAckStartMs: ctx.postAckStartMs,
      });
    },
  });

  function observer(ctx) {
    check(!inFlight, 'LIVE_OBSERVER_REENTRANT_CALL_FORBIDDEN');
    inFlight = true;
    currentAck = null;
    try {
      const baseRes = inner(ctx);
      return freeze({
        ...baseRes,
        observerAckSha256: currentAck?.observerAckSha256 ?? null,
        observedPostAckElapsedMs: currentAck?.observedPostAckElapsedMs ?? null,
      });
    } finally {
      currentAck = null;
      inFlight = false;
    }
  }
  observer.isSyntheticTestOnly = false;
  observer.liveQualified = true;
  return observer;
}

function verifyStage5cFiles({ baseDir = HERE, repoRoot = DEFAULT_REPO_ROOT, hashFile = hashRegularFileSync } = {}) {
  const failures = [];
  const hashes = {};
  for (const name of STAGE5C_SCRIPT_NAMES) {
    const fullPath = path.win32.join(baseDir, name);
    try {
      assertWindowsBackslashPath(fullPath, name);
      hashes[name] = hashFile(fullPath);
    } catch (err) {
      hashes[name] = null;
      failures.push(`STAGE5C_FILE_ERROR:${name}:${safeErrorMessage(err, 'HASH_ERROR')}`);
    }
  }
  const qualR2Dir = path.win32.join(
    path.win32.resolve(String(repoRoot).replace(/\//g, '\\')),
    'docs\\audit\\region-lab-calibration-confirmatory-stage5c-qual-r2'
  );
  const pinChecks = [
    ['stage5-offline-worker-r2.mjs', STAGE5C_QUAL_R2_PINS.workerR2Sha256],
    ['v2-pretranspiled-binding.mjs', STAGE5C_QUAL_R2_PINS.preTranspiledBindingSha256],
    ['v2-transpiled-bundle.mjs', STAGE5C_QUAL_R2_PINS.transpiledBundleSha256],
    ['attempt.stage5c-qual-r2.json', STAGE5C_QUAL_R2_PINS.qualR2AttemptSha256],
    ['stage5c-qual-r2-result.json', STAGE5C_QUAL_R2_PINS.qualR2ResultSha256],
  ];
  let qualR2Verified = true;
  for (const [name, expectedSha] of pinChecks) {
    const p = path.win32.join(qualR2Dir, name);
    try {
      assertWindowsBackslashPath(p, name);
      const actualSha = hashFile(p);
      hashes[name] = actualSha;
      if (actualSha !== expectedSha) {
        qualR2Verified = false;
        failures.push(`QUAL_R2_HASH_MISMATCH:${name}:expected=${expectedSha}:actual=${actualSha}`);
      }
    } catch (err) {
      hashes[name] = null;
      qualR2Verified = false;
      failures.push(`QUAL_R2_FILE_ERROR:${name}:${safeErrorMessage(err, 'HASH_ERROR')}`);
    }
  }
  try {
    const qualResPath = path.win32.join(qualR2Dir, 'stage5c-qual-r2-result.json');
    const qualDoc = readJsonRegularFile(qualResPath, 'stage5c-qual-r2-result.json');
    const all4Closed = ['GAP-5C-1', 'GAP-5C-2', 'GAP-5C-3', 'GAP-5C-4'].every(
      id => qualDoc?.gaps?.[id]?.pass === true && qualDoc?.gaps?.[id]?.status === 'CLOSED_QUALIFIED'
    );
    if (
      qualDoc?.overallVerdict !== 'PASS_STAGE5C_QUAL_ALL_4_GAPS_CLOSED' ||
      qualDoc?.ok !== true ||
      !Array.isArray(qualDoc?.failedGaps) ||
      qualDoc.failedGaps.length !== 0 ||
      !all4Closed
    ) {
      qualR2Verified = false;
      failures.push('QUAL_R2_VERDICT_NOT_ALL_4_CLOSED');
    }
  } catch (err) {
    qualR2Verified = false;
    failures.push(`QUAL_R2_RESULT_READ_ERROR:${safeErrorMessage(err, 'READ_ERROR')}`);
  }
  const workerPath = path.win32.join(qualR2Dir, 'stage5-offline-worker-r2.mjs');
  return { ok: failures.length === 0, failures, hashes, workerPath, qualR2Verified };
}

export { verifyStage5cFiles as verifyStage5cFilesForTestOnly };

function tryReadDefaultManifestExists(manifestPath) {
  try {
    return fs.existsSync(manifestPath);
  } catch {
    return false;
  }
}

export function resolveArtifactCheck({
  manifestPath = null,
  defaultManifestPath = DEFAULT_STAGED_MANIFEST_PATH,
  allowFallbackWhenDefaultAbsent = false,
  hashFile = null,
  repoRoot = DEFAULT_REPO_ROOT,
} = {}) {
  if (manifestPath != null) {
    // Explicit --manifest NEVER falls back to temp paths.
    const winManifest = String(manifestPath).replace(/\//g, '\\');
    const res = verifyStagedManifest(winManifest, hashFile ? { hashFile, repoRoot } : { repoRoot });
    return { res, manifestPathUsed: winManifest, manifestVerified: res.ok };
  }
  if (tryReadDefaultManifestExists(defaultManifestPath)) {
    try {
      const res = verifyStagedManifest(defaultManifestPath, hashFile ? { hashFile, repoRoot } : { repoRoot });
      if (res.ok || !allowFallbackWhenDefaultAbsent) {
        return { res, manifestPathUsed: defaultManifestPath, manifestVerified: res.ok };
      }
    } catch {
      if (!allowFallbackWhenDefaultAbsent) {
        throw new Error(`STAGED_MANIFEST_UNREADABLE:${defaultManifestPath}`);
      }
    }
  }
  const res = verifyNativeArtifacts(hashFile ? { hashFile, repoRoot } : { repoRoot });
  return { res, manifestPathUsed: null, manifestVerified: false };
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

export function buildInactiveOfflineProposal({ fromBatch, packetSha256, slotResult }) {
  assertSafeOfflineBatchId(fromBatch);
  check(typeof packetSha256 === 'string' && HEX64_RE.test(packetSha256), 'PROPOSAL_PACKET_SHA_INVALID');
  if (fromBatch === 'offline-2') {
    return freeze({
      format: 'RL_SV_CONFIRMATORY_FINAL_EVAL_PROPOSAL_R1',
      packetId: 'rl-sv-confirmatory-r1-p14',
      packetSha256,
      fromBatch,
      toBatch: null,
      authorized: false,
      ownerApproved: false,
      templateOnly: true,
      priorAttemptSha256: slotResult?.attemptSha256 ?? null,
      priorContinuationGrantSha256: slotResult?.continuationGrantSha256 ?? null,
      priorFinalizationSha256: slotResult?.finalizationSha256 ?? null,
      priorObservedPostAckMs: slotResult?.observedPostAckElapsedMs ?? null,
      priorObserverAckSha256: slotResult?.observerAckSha256 ?? null,
      priorTranscriptSha256: slotResult?.transcriptSha256 ?? null,
      storeRecordsHash: slotResult?.storeRecordsHash ?? null,
      persistedTotalCount: slotResult?.persistedTotalCount ?? null,
      all252OutcomesRetained: slotResult?.all252OutcomesRetained === true,
      confirmatoryNumericalAccepted: false,
    });
  }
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
    priorAttemptSha256: slotResult?.attemptSha256 ?? null,
    priorContinuationGrantSha256: slotResult?.continuationGrantSha256 ?? null,
    priorFinalizationSha256: slotResult?.finalizationSha256 ?? null,
    priorObservedPostAckMs: slotResult?.observedPostAckElapsedMs ?? null,
    priorObserverAckSha256: slotResult?.observerAckSha256 ?? null,
    priorTranscriptSha256: slotResult?.transcriptSha256 ?? null,
    templateOnly: true,
    toBatch: 'offline-2',
  });
}

function inspectStudyReadOnly({ studyDir, repoRoot, packetSha256, isDryRunForTestOnly = false }) {
  const failures = [];
  try {
    const resolvedStudy = path.resolve(studyDir);
    if (!fs.existsSync(resolvedStudy)) {
      return { ok: false, failures: [`STUDY_DIR_MISSING:${resolvedStudy}`], summary: null };
    }
    const capsDir = path.join(resolvedStudy, 'captures');
    const monsDir = path.join(resolvedStudy, 'monitors');
    const caps = fs.existsSync(capsDir) ? fs.readdirSync(capsDir).filter(f => f.endsWith('.collection.json')).sort() : [];
    const mons = fs.existsSync(monsDir) ? fs.readdirSync(monsDir).filter(f => f.endsWith('.monitor.ndjson')).sort() : [];
    const pairsOk =
      caps.length === 26 &&
      mons.length === 26 &&
      caps.every((c, i) => c.replace('.collection.json', '') === mons[i].replace('.monitor.ndjson', ''));
    if (!pairsOk) failures.push(`STUDY_CAPTURE_MONITOR_PAIRS_INVALID:${caps.length}/${mons.length}`);

    const store = createConfirmatoryStore({ studyDir: resolvedStudy, allowCreate: false });
    const lockExists = store.hasStudyLock();
    if (lockExists) failures.push('STUDY_LOCK_PRESENT');

    const integrity = store.verifyStudyIntegrity();
    const { design } = loadAndVerifyConfirmatoryDesign(repoRoot);
    const fits = store.loadAndVerifyPersistedFitSegments({
      expectedPacketSha256: packetSha256,
      isDryRunForTestOnly,
    });
    const ablC = buildAblationFits(fits.fitSegmentsC, 'C');
    const ablV = buildAblationFits(fits.fitSegmentsV, 'V');
    const expectedRolesMap = buildExpectedOfflineRolesMap();
    const offScan = store.scanAndVerifyPersistedOfflineStore({
      expectedRolesMap,
      expectedPacketSha256: packetSha256,
      expectedFitHashByTierFamily: {
        'fit-1x-seg1|C': ablC.fit1x.fitHash,
        'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
        'fit-4x-pooled|C': ablC.fit4x.fitHash,
        'fit-1x-seg1|V': ablV.fit1x.fitHash,
        'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
        'fit-4x-pooled|V': ablV.fit4x.fitHash,
      },
      allowedSlotIds: ['offline-1', 'offline-2'],
    });
    const adm = verifyAndAdmitRemainingStudyStorage({
      store,
      design,
      remainingPhysicalBatchIds: [],
      remainingOfflineSlots: 2,
      verifiedPersistedOfflineCount: offScan.persistedTotalCount,
      packetSha256,
      isDryRunForTestOnly,
    });
    if (!adm.admitted) failures.push(`STUDY_STORAGE_NOT_ADMITTED:${adm.projectedPeakBytes}>${adm.capBytes}`);

    // Verify authoritative completion of all 5 physical batches (including heldout-1..3 grants/acks/planIdentityHash).
    let physicalBatchesVerified = 0;
    for (const unitId of ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3']) {
      try {
        const v = store.verifyAuthoritativeUnitCompletion(unitId, {
          expectedPacketSha256: packetSha256,
          isDryRunForTestOnly,
          requiredOnDisk: true,
        });
        if (unitId.startsWith('heldout-')) {
          const hoPlanId = v?.transcript?.planIdentityHash;
          if (typeof hoPlanId !== 'string' || !HEX64_RE.test(hoPlanId)) {
            failures.push(`HELDOUT_PLAN_IDENTITY_HASH_MISSING:${unitId}`);
            continue;
          }
          if (hoPlanId !== adm.planIdentityHash) {
            failures.push(`HELDOUT_PLAN_IDENTITY_MISMATCH:${unitId}`);
            continue;
          }
        }
        physicalBatchesVerified += 1;
      } catch (err) {
        failures.push(`PHYSICAL_BATCH_COMPLETION_FAILED:${unitId}:${safeErrorMessage(err)}`);
      }
    }

    const tmpStdoutDir = path.join(resolvedStudy, 'tmp-stdout');
    const scratchDir = path.join(resolvedStudy, 'stage5a-scratch');
    const tmpStdoutCount = fs.existsSync(tmpStdoutDir) ? fs.readdirSync(tmpStdoutDir).length : 0;
    const scratchCount = fs.existsSync(scratchDir) ? fs.readdirSync(scratchDir).length : 0;

    return {
      ok: failures.length === 0,
      failures,
      summary: {
        studyDir: resolvedStudy,
        capturesCount: caps.length,
        monitorsCount: mons.length,
        captureMonitorPairsOk: pairsOk,
        physicalBatchesVerified,
        tmpStdoutCount,
        scratchCount,
        lockExists,
        chargedBytes: integrity.totalBytes,
        uncertainRawReservedBytes: integrity.uncertainRawReservedBytes,
        fitEvidenceHash: fits.fitEvidenceHash,
        fitHashesByTierFamily: {
          'fit-1x-seg1|C': ablC.fit1x.fitHash,
          'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
          'fit-4x-pooled|C': ablC.fit4x.fitHash,
          'fit-1x-seg1|V': ablV.fit1x.fitHash,
          'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
          'fit-4x-pooled|V': ablV.fit4x.fitHash,
        },
        planIdentityHash: adm.planIdentityHash,
        admissionHash: adm.admissionHash,
        storageAdmitted: adm.admitted,
        projectedPeakBytes: adm.projectedPeakBytes,
        capBytes: adm.capBytes,
        headroomBytes: adm.headroomBytes,
        persistedOfflineRecords: offScan.persistedTotalCount,
        unresolvedInterruptedOffline: offScan.unresolvedInterruptedCount,
      },
    };
  } catch (err) {
    failures.push(`STUDY_INSPECT_ERROR:${safeErrorMessage(err)}`);
    return { ok: false, failures, summary: null };
  }
}

export { inspectStudyReadOnly as inspectStudyReadOnlyForTestOnly };

/**
 * 100% READ-ONLY Stage 5C R1.1 pre-flight verifier.
 * Performs zero file writes, zero mkdirs, zero process spawns, and zero native loads.
 */
export function runStage5cVerifyOnly({
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  manifestPath = null,
  studyDir = null,
} = {}) {
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  const v2Sources = verifyV2EngineSources({ repoRoot });
  const artifactInfo = resolveArtifactCheck({ manifestPath, repoRoot });
  const stage5cFiles = verifyStage5cFiles({ repoRoot });
  const studyCheck =
    studyDir != null && p14.packetSha256 != null
      ? inspectStudyReadOnly({ studyDir, repoRoot, packetSha256: p14.packetSha256 })
      : null;

  const failures = [
    ...p14.failures,
    ...v2Sources.failures,
    ...artifactInfo.res.failures,
    ...stage5cFiles.failures,
    ...(studyCheck ? studyCheck.failures : []),
  ];

  const offline1TemplatePath = path.win32.join(
    path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
    STAGE5C_CONTINUATION_FILE_BY_BATCH['offline-1']
  );
  const offline2TemplatePath = path.win32.join(
    path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
    STAGE5C_CONTINUATION_FILE_BY_BATCH['offline-2']
  );
  let offlineReceiptsInactive = null;
  try {
    const o1 = readJsonRegularFile(offline1TemplatePath, 'offline-1-continuation');
    const o2 = readJsonRegularFile(offline2TemplatePath, 'offline-2-continuation');
    offlineReceiptsInactive =
      o1.authorized === false && o1.ownerApproved === false && o1.templateOnly === true &&
      o2.authorized === false && o2.ownerApproved === false && o2.templateOnly === true;
  } catch {
    offlineReceiptsInactive = null;
  }

  return freeze({
    ok: failures.length === 0,
    mode: 'VERIFY_ONLY',
    runnerRevision: STAGE5C_R1_3_STATUS.revision,
    runnerActive: STAGE5C_R1_3_STATUS.active,
    liveExecutionAuthorized: STAGE5C_R1_3_STATUS.liveExecutionAuthorized,
    qualificationGapsOpen: STAGE5C_R1_3_STATUS.qualificationGapsOpen,
    qualR2Verified: stage5cFiles.qualR2Verified,
    qualR2ResultSha256: STAGE5C_QUAL_R2_PINS.qualR2ResultSha256,
    failures,
    packetId: p14.packet?.packetId ?? null,
    packetStatus: p14.packet?.packetStatus ?? null,
    packetSha256: p14.packetSha256,
    p14DirUsed: path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
    pinnedFilesVerified: p14.pinnedFilesVerified,
    qualificationPinsExact: p14.qualificationPinsExact,
    receiptAuthorized: p14.receipt?.authorized === true,
    attemptsAuthorized: p14.receipt?.attemptsAuthorized ?? null,
    authorizedOfflinePredictions: p14.receipt?.authorizedOfflinePredictions ?? null,
    offlineReceiptsInactive,
    templatesCount: p14.templatesCount,
    templatesInactive: p14.templatesInactive,
    runsDirExists: p14.runsDirExists,
    v2SourcesVerified: v2Sources.results ? Object.values(v2Sources.results).filter(r => r.ok).length : 0,
    nativeArtifactsVerified: artifactInfo.res.artifacts
      ? Object.values(artifactInfo.res.artifacts).filter(r => r.ok).length
      : 0,
    manifestPathUsed: artifactInfo.manifestPathUsed,
    manifestVerified: artifactInfo.manifestVerified,
    stage5cFileHashes: stage5cFiles.hashes,
    batchAllowlist: [...STAGE5C_OFFLINE_BATCH_IDS],
    studyCheck: studyCheck ? studyCheck.summary : null,
    qualificationTrace: STAGE5C_QUALIFICATION_TRACE,
    qualificationGaps: STAGE5C_QUALIFICATION_GAPS,
    livePathExecutes: false,
  });
}

export function assertStage5cLiveAuthorized(status = STAGE5C_R1_3_STATUS) {
  check(status?.liveExecutionAuthorized === true, 'STAGE5C_R1_3_RUNNER_INACTIVE_EXECUTION_DISABLED');
  check(status?.qualificationGapsOpen === false, 'STAGE5C_LIVE_OFFLINE_QUALIFICATION_GAP_BLOCKED');
}

/**
 * Fail-closed live Stage 5C R1.1 offline-slot entrypoint.
 * Strictly forbids synthetic/test-only overrides and stays hard-blocked inactive
 * while STAGE5C_R1_1_STATUS.liveExecutionAuthorized !== true or qualification gaps are open.
 * Does NOT instantiate createLiveQualifiedWindowsPinBridge (offline slots never acquire pins).
 */
export async function runStage5cOfflineSlot(opts = {}) {
  check(opts && typeof opts === 'object' && !Array.isArray(opts), 'STAGE5C_OPTS_INVALID');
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

  // Step 1: P14 integrity
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${p14.failures.join(';')}`);

  // Step 2: Offline batch allowlist ONLY
  assertSafeOfflineBatchId(batchId);

  // Step 3: Active owner-signed receipt check (isDryRunForTestOnly: false) + exact 252 + Option C approval
  verifyConfirmatoryReceipt(p14.receipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: false,
  });
  check(
    p14.receipt?.authorizedOfflinePredictions === 252,
    `OFFLINE_PREDICTIONS_COUNT_INVALID:${String(p14.receipt?.authorizedOfflinePredictions)}`
  );
  check(
    p14.receipt?.optionCStoragePolicyApproved === true,
    'OPTION_C_STORAGE_POLICY_NOT_APPROVED'
  );

  // Step 4: Continuation approval check with exact observedPostAckElapsedMs binding
  const priorBatchId = STAGE5C_PRIOR_BATCH_BY_BATCH[batchId];
  const resolvedContPath =
    continuationPath ??
    path.win32.join(
      path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
      STAGE5C_CONTINUATION_FILE_BY_BATCH[batchId]
    );
  const continuationReceipt = readJsonRegularFile(resolvedContPath, 'continuationReceipt');
  check(typeof priorEvidencePath === 'string' && priorEvidencePath.trim().length > 0, 'PRIOR_EVIDENCE_PATH_REQUIRED');
  const priorBatchEvidence = readJsonRegularFile(priorEvidencePath, 'priorBatchEvidence');
  check(
    priorBatchEvidence.batchId === priorBatchId,
    `PRIOR_BATCH_ID_MISMATCH:expected=${priorBatchId}:actual=${priorBatchEvidence.batchId}`
  );
  const expectedPriorObservedPostAckMs = extractRequiredPriorObservedPostAckMs(priorBatchEvidence);
  verifyContinuationApproval(continuationReceipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedFromBatch: priorBatchId,
    expectedToBatch: batchId,
    expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,
    expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,
    expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,
    expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,
    expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
    expectedPriorObservedPostAckMs,
    isDryRunForTestOnly: false,
  });

  // Step 4.5: Hard inactive & qualification-gap gates (never bypass or impersonate dry-run)
  assertStage5cLiveAuthorized(STAGE5C_R1_3_STATUS);

  // Step 5: Safe studyDir + host preflight + explicit/default staged manifest + Stage 5C/worker hashes
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });
  const hostPreflight = runStage5HostPreflight({
    repoRoot,
    p14Dir,
    includeP14: false,
    includeV2Sources: true,
    verifyPowerHelper: true,
  });
  check(hostPreflight.ok, `HOST_PREFLIGHT_FAILED:${hostPreflight.failures.join(';')}`);

  const artifactInfo = resolveArtifactCheck({ manifestPath, repoRoot });
  check(artifactInfo.res.ok, `NATIVE_ARTIFACTS_FAILED:${artifactInfo.res.failures.join(';')}`);

  const stage5cFiles = verifyStage5cFiles({ repoRoot });
  check(stage5cFiles.ok, `STAGE5C_FILES_FAILED:${stage5cFiles.failures.join(';')}`);

  // Step 6: Store (no unused pin-bridge worker thread!), observer wrapper, clock, scheduler, monitor, broker factory
  const proof = buildCanonicalQualificationProofObject();
  const artifactPaths = resolveArtifactPaths(artifactInfo.res);
  const bindingTargets = buildBindingTargets(repoRoot, artifactPaths);
  const clock = createRealMonotonicClock(300000);
  const scheduler = createRealScheduler(clock);
  const duringHostMonitor = createLiveDuringHostMonitor({
    clock,
    powerHelperPath: artifactPaths.powerHelperPath,
    initialAcStatus: hostPreflight.acStatus,
    intervalMs: 450,
  });

  const store = createConfirmatoryStore({
    studyDir: resolvedStudyDir,
    allowCreate: false,
  });

  const completionObserver = createStage5cLiveCompletionObserver({
    clock,
    qualificationProof: proof,
  });

  const { design } = loadAndVerifyConfirmatoryDesign(repoRoot);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const persistedFits = store.loadAndVerifyPersistedFitSegments({
    expectedPacketSha256: p14.packetSha256,
    isDryRunForTestOnly: false,
  });
  const ablC = buildAblationFits(persistedFits.fitSegmentsC, 'C');
  const ablV = buildAblationFits(persistedFits.fitSegmentsV, 'V');
  const fitHashesByTierFamily = freeze({
    'fit-1x-seg1|C': ablC.fit1x.fitHash,
    'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
    'fit-4x-pooled|C': ablC.fit4x.fitHash,
    'fit-1x-seg1|V': ablV.fit1x.fitHash,
    'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
    'fit-4x-pooled|V': ablV.fit4x.fitHash,
  });

  const brokerPortFactory = async () => createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: artifactPaths.brokerExePath,
    v6DllPath: artifactPaths.v6DllPath,
    nodeExePath: artifactPaths.nodeExePath,
    powerHelperPath: artifactPaths.powerHelperPath,
    bindingTargets,
    qualificationProof: proof,
    getFitBinding: () => freeze({ fitHashesByTierFamily }),
  });

  const invocationId = makeInvocationId(batchId);
  const bundleScratchDir = path.win32.join(
    os.tmpdir().replace(/\//g, '\\'),
    `sf-s5c-bundle-${invocationId}`
  );
  let slotResult;
  try {
    fs.mkdirSync(bundleScratchDir, { recursive: true });
    const v2BundleInfo = writeVerifiedV2TranspiledBundle({
      destPath: path.win32.join(bundleScratchDir, 'v2-transpiled-bundle.json'),
      repoRoot,
    });
    slotResult = await runStage5cOfflineSlotCore({
      slotId: batchId,
      design,
      offlinePlan,
      expectedOfflinePlan: offlinePlan,
      lockedFitC: ablC.fit4x,
      lockedFitV: ablV.fit4x,
      ablationFitHashes: {
        'fit-1x-seg1|C': ablC.fit1x.fitHash,
        'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
        'fit-1x-seg1|V': ablV.fit1x.fitHash,
        'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
      },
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
      duringHostMonitor,
      fitBindingProvider: () => freeze({ fitHashesByTierFamily }),
      brokerPortFactory,
      scheduler,
      nodeExePath: artifactPaths.nodeExePath,
      workerScriptPath: stage5cFiles.workerPath,
      v2BundleInfo,
      verifyPostBaseline: verifyBaseline,
      clock,
      invocationId,
      completionObserver,
      isDryRunForTestOnly: false,
    });
  } finally {
    try {
      if (fs.existsSync(bundleScratchDir)) fs.rmSync(bundleScratchDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of parent-owned bundle scratch dir.
    }
  }

  const resolvedProposalPath =
    proposalOutPath ??
    path.win32.join(resolvedStudyDir, 'stage5c-proposals', STAGE5C_PROPOSAL_FILE_BY_BATCH[batchId]);

  const persisted = persistSlotOutputsSafe({
    slotResult,
    batchId,
    resolvedStudyDir,
    resolvedProposalPath,
    packetSha256: p14.packetSha256,
    store,
    extraSummaryFields: {
      manifestPathUsed: artifactInfo.manifestPathUsed,
      stage5cFileHashes: stage5cFiles.hashes,
    },
  });

  return freeze({
    ok: slotResult.status === 'VERIFIED_COMPLETED',
    runnerRevision: STAGE5C_R1_3_STATUS.revision,
    batchId,
    packetSha256: p14.packetSha256,
    slotResult,
    ...persisted,
  });
}

/**
 * Explicit offline synthetic test-only entrypoint.
 * Strictly gated by allowSyntheticForTestOnly === true and always returns syntheticTestOnly: true / liveQualified: false.
 */
export async function runStage5cOfflineSlotForTestOnly({
  allowSyntheticForTestOnly = false,
  batchId,
  studyDir,
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  proposalOutPath = null,
  design = null,
  offlinePlan = null,
  expectedOfflinePlan = null,
  lockedFitC = null,
  lockedFitV = null,
  ablationFitHashes = null,
  expectedPlanIdentityHash = null,
  retainedRoleKeys = null,
  receipt = null,
  continuationReceipt = null,
  priorBatchEvidence = null,
  deps = {},
  trace = [],
} = {}) {
  check(allowSyntheticForTestOnly === true, 'SYNTHETIC_TEST_ONLY_REQUIRED');
  check(deps && typeof deps === 'object' && !Array.isArray(deps), 'TEST_DEPS_INVALID');

  trace.push('p14_integrity');
  const p14 = deps.verifyP14
    ? deps.verifyP14({ repoRoot, p14Dir })
    : verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${(p14.failures ?? []).join(';')}`);

  trace.push('batch_allowlist');
  assertSafeOfflineBatchId(batchId);

  trace.push('receipt_check');
  const activeReceipt = receipt ?? p14.receipt;
  verifyConfirmatoryReceipt(activeReceipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: true,
  });

  trace.push('continuation_check');
  const priorBatchId = STAGE5C_PRIOR_BATCH_BY_BATCH[batchId];
  const expectedPriorObservedPostAckMs = extractRequiredPriorObservedPostAckMs(priorBatchEvidence);
  verifyContinuationApproval(continuationReceipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedFromBatch: priorBatchId,
    expectedToBatch: batchId,
    expectedPriorAttemptSha256: priorBatchEvidence?.attemptSha256,
    expectedPriorTranscriptSha256: priorBatchEvidence?.transcriptSha256,
    expectedPriorFinalizationSha256: priorBatchEvidence?.finalizationSha256,
    expectedPriorObserverAckSha256: priorBatchEvidence?.observerAckSha256,
    expectedPriorContinuationGrantSha256: priorBatchEvidence?.continuationGrantSha256,
    expectedPriorObservedPostAckMs,
    isDryRunForTestOnly: true,
  });

  trace.push('study_dir_check');
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  trace.push('wire_synthetic');
  const activeDesign = design ?? loadAndVerifyConfirmatoryDesign(repoRoot).design;
  const activePlan = offlinePlan ?? buildConfirmatoryOfflinePlan(activeDesign);
  const store = deps.store ?? createConfirmatoryStore({
    studyDir: resolvedStudyDir,
    allowCreate: false,
  });
  check(deps.clock && typeof deps.clock.nowMs === 'function', 'TEST_CLOCK_REQUIRED');
  check(deps.scheduler && typeof deps.scheduler.at === 'function', 'TEST_SCHEDULER_REQUIRED');
  check(typeof deps.brokerTransportFactory === 'function', 'TEST_BROKER_TRANSPORT_FACTORY_REQUIRED');

  const brokerPortFactory = async ctx => {
    const transport = await deps.brokerTransportFactory(ctx);
    return createWindowsV6BrokerPort({
      transport,
      bindingTargets: deps.bindingTargets,
      hashFile: deps.hashFile,
      getFitBinding: () => deps.fitBindingProvider(),
      syntheticTestOnly: true,
    });
  };

  trace.push('run_offline_slot');
  const slotResult = await runStage5cOfflineSlotCore({
    slotId: batchId,
    design: activeDesign,
    offlinePlan: activePlan,
    expectedOfflinePlan: expectedOfflinePlan ?? buildConfirmatoryOfflinePlan(activeDesign),
    lockedFitC,
    lockedFitV,
    ablationFitHashes,
    expectedPlanIdentityHash,
    retainedRoleKeys,
    packetSha256: p14.packetSha256,
    receipt: activeReceipt,
    continuationReceipt,
    priorBatchEvidence,
    store,
    hostProbe: deps.hostProbe ?? (() => ({ availableMiB: 4096, logicalCpus: 8, acStatus: 'Online' })),
    duringHostMonitor: deps.duringHostMonitor ?? null,
    fitBindingProvider: deps.fitBindingProvider,
    brokerPortFactory,
    scheduler: deps.scheduler,
    nodeExePath: deps.nodeExePath ?? 'C:\\Program Files\\nodejs\\node.exe',
    workerScriptPath: deps.workerScriptPath ?? path.win32.join(
      path.win32.resolve(String(repoRoot).replace(/\//g, '\\')),
      'docs\\audit\\region-lab-calibration-confirmatory-stage5c-qual-r2\\stage5-offline-worker-r2.mjs'
    ),
    v2BundleInfo: deps.v2BundleInfo ?? null,
    verifyPostBaseline: deps.verifyPostBaseline ?? null,
    scratchBaseDir: deps.scratchBaseDir ?? null,
    clock: deps.clock,
    invocationId: deps.invocationId ?? makeInvocationId(batchId),
    completionObserver: deps.completionObserver,
    verifyAllHeldoutOnDisk: deps.verifyAllHeldoutOnDisk !== false,
    isDryRunForTestOnly: true,
  });

  trace.push('write_summary_and_proposal');
  const resolvedProposalPath =
    proposalOutPath ??
    path.win32.join(resolvedStudyDir, 'stage5c-proposals', STAGE5C_PROPOSAL_FILE_BY_BATCH[batchId]);

  const persisted = persistSlotOutputsSafe({
    slotResult,
    batchId,
    resolvedStudyDir,
    resolvedProposalPath,
    packetSha256: p14.packetSha256,
    store,
    extraSummaryFields: {
      syntheticTestOnly: true,
      liveQualified: false,
    },
  });

  return freeze({
    ok: slotResult.status === 'VERIFIED_COMPLETED',
    runnerRevision: STAGE5C_R1_3_STATUS.revision,
    syntheticTestOnly: true,
    liveQualified: false,
    batchId,
    priorBatchId,
    packetSha256: p14.packetSha256,
    trace: Object.freeze([...trace]),
    slotResult,
    ...persisted,
  });
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let batchId = null;
  let studyDir = null;
  let manifestPath = null;
  let p14Dir = null;
  let continuationPath = null;
  let priorEvidencePath = null;
  let proposalOutPath = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify-only') verifyOnly = true;
    else if (arg === '--batch') batchId = argv[++i] ?? '';
    else if (arg === '--study-dir') studyDir = argv[++i] ?? '';
    else if (arg === '--manifest') manifestPath = argv[++i] ?? '';
    else if (arg === '--p14-dir') p14Dir = argv[++i] ?? '';
    else if (arg === '--continuation') continuationPath = argv[++i] ?? '';
    else if (arg === '--prior-evidence') priorEvidencePath = argv[++i] ?? '';
    else if (arg === '--proposal-out') proposalOutPath = argv[++i] ?? '';
    else throw new Error(`UNKNOWN_CLI_ARG:${arg}`);
  }
  if (verifyOnly && batchId !== null) throw new Error('CONFLICTING_CLI_FLAGS:VERIFY_ONLY_AND_BATCH');
  if (!verifyOnly && batchId === null) throw new Error('CLI_MODE_REQUIRED:USE_VERIFY_ONLY_OR_BATCH');
  return { verifyOnly, batchId, studyDir, manifestPath, p14Dir, continuationPath, priorEvidencePath, proposalOutPath };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.verifyOnly) {
    const out = runStage5cVerifyOnly({
      manifestPath: args.manifestPath,
      ...(args.p14Dir ? { p14Dir: args.p14Dir } : {}),
      ...(args.studyDir ? { studyDir: args.studyDir } : {}),
    });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exitCode = 1;
    return;
  }
  const out = await runStage5cOfflineSlot({
    batchId: args.batchId,
    studyDir: args.studyDir,
    manifestPath: args.manifestPath,
    ...(args.p14Dir ? { p14Dir: args.p14Dir } : {}),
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
    console.error(JSON.stringify({ ok: false, error: safeErrorMessage(err, 'STAGE5C_R1_3_CLI_FAILED') }));
    process.exitCode = 1;
  });
}
