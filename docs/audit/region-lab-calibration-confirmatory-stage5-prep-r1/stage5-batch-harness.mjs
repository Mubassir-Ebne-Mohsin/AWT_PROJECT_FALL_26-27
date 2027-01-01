// Stage 5 fail-closed batch orchestrator and CLI.
// Strict check order BEFORE any host probe, artifact check, or port/bridge init:
//   1. P14 integrity (packetSha256, 43 distinct root-confined pins, qualificationPins, approval binding)
//   2. Batch ID allowlist (fit-1, fit-2, heldout-1, heldout-2, heldout-3, offline-1, offline-2)
//   3. Active owner-signed receipt check via verifyConfirmatoryReceipt (isDryRunForTestOnly: false on live path)
//   4. Continuation receipt check via verifyContinuationApproval for every non-fit-1 batch (exact transition map)
//   5. Host preflight (stage5-host-gate.mjs) + native artifact check (stage-native-artifacts.mjs)
//   6. Live-qualified factories with buildCanonicalQualificationProofObject() — NEVER allowInjectedDoublesForTestOnly on live path.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  recordIndependentObserverAck,
  runConfirmatoryPhysicalBatch,
  runWindowsSupervisedOfflineSlot,
  verifyConfirmatoryReceipt,
  verifyContinuationApproval,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  assertWindowsBackslashPath,
  buildCanonicalQualificationProofObject,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import {
  createLiveQualifiedWindowsV6BrokerPort,
  createLiveStandaloneCompletionObserver,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';
import { createLiveQualifiedWindowsPinBridge } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-pin-provider.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  runStage5HostPreflight,
  verifyP14PacketIntegrity,
  verifyV2EngineSources,
} from './stage5-host-gate.mjs';
import {
  isForbiddenNativeDest,
  verifyNativeArtifacts,
  verifyStagedManifest,
} from './stage-native-artifacts.mjs';

export const STAGE5_BATCH_IDS = Object.freeze([
  'fit-1',
  'fit-2',
  'heldout-1',
  'heldout-2',
  'heldout-3',
  'offline-1',
  'offline-2',
]);

export const STAGE5_PRIOR_BATCH_BY_BATCH = Object.freeze({
  'fit-1': null,
  'fit-2': 'fit-1',
  'heldout-1': 'fit-2',
  'heldout-2': 'heldout-1',
  'heldout-3': 'heldout-2',
  'offline-1': 'heldout-3',
  'offline-2': 'offline-1',
});

export const STAGE5_CONTINUATION_FILE_BY_BATCH = Object.freeze({
  'fit-2': 'continuation.fit-1-to-fit-2.json',
  'heldout-1': 'continuation.fit-2-to-heldout-1.json',
  'heldout-2': 'continuation.heldout-1-to-heldout-2.json',
  'heldout-3': 'continuation.heldout-2-to-heldout-3.json',
  'offline-1': 'continuation.heldout-3-to-offline.json',
  'offline-2': 'continuation.offline-1-to-offline-2.json',
});

const BATCH_ID_SET = new Set(STAGE5_BATCH_IDS);
const FORBIDDEN_LIVE_KEYS = new Set([
  'allowSyntheticForTestOnly',
  'allowInjectedDoublesForTestOnly',
  'isDryRunForTestOnly',
  'deps',
  'hostProbe',
  'hashFile',
  'transportFactory',
  'brokerTransportFactory',
  'pinTransportFactory',
  'brokerPortFactory',
  'pinBridgeFactory',
  'observerFactory',
  'receipt',
  'continuationReceipt',
  'syntheticTestOnly',
]);

function readJsonRegularFile(filePath, label) {
  assertWindowsBackslashPath(filePath, label);
  const st = fs.lstatSync(filePath);
  check(!st.isSymbolicLink() && st.isFile(), `FILE_TARGET_UNSAFE:${label}:${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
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

function assertValidBatchId(batchId) {
  check(
    typeof batchId === 'string' && BATCH_ID_SET.has(batchId),
    `STAGE5_BATCH_ID_INVALID:${String(batchId)}`
  );
  return batchId;
}

function buildVerifiedArtifactsResult({ manifestPath, hashFile, repoRoot }) {
  if (manifestPath != null) {
    return verifyStagedManifest(manifestPath, hashFile ? { hashFile, repoRoot } : { repoRoot });
  }
  return verifyNativeArtifacts(hashFile ? { hashFile, repoRoot } : { repoRoot });
}

function makeLiveObserverClock() {
  const origin = performance.now();
  return {
    nowMs: () => Math.max(0, performance.now() - origin),
    isoNow: () => new Date().toISOString(),
  };
}

function resolveArtifactPaths(artifactsResult) {
  return {
    brokerExePath: artifactsResult.artifacts?.v6BrokerExe?.path,
    v6DllPath: artifactsResult.artifacts?.v6Dll?.path,
    nodeExePath: artifactsResult.artifacts?.nodeExe?.path,
    powerHelperPath: artifactsResult.artifacts?.powerHelperExe?.path,
    helperExePath: artifactsResult.artifacts?.pinHelperExe?.path,
  };
}

export function runStage5VerifyOnly({
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  manifestPath = null,
} = {}) {
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  const v2Sources = verifyV2EngineSources({ repoRoot });
  const nativeRes = buildVerifiedArtifactsResult({ manifestPath, repoRoot });

  const failures = [...p14.failures, ...v2Sources.failures, ...nativeRes.failures];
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
    v2SourcesVerified: v2Sources.results
      ? Object.values(v2Sources.results).filter(r => r.ok).length
      : 0,
    nativeArtifactsVerified: nativeRes.artifacts
      ? Object.values(nativeRes.artifacts).filter(r => r.ok).length
      : 0,
    manifestVerified: manifestPath != null && nativeRes.ok,
    batchAllowlist: [...STAGE5_BATCH_IDS],
    livePathExecutes: false,
  };
}

/**
 * Fail-closed Stage 5 live batch entrypoint.
 * Strictly forbids any synthetic/test-only overrides or injected doubles.
 */
export async function runStage5Batch(opts = {}) {
  check(opts && typeof opts === 'object' && !Array.isArray(opts), 'STAGE5_OPTS_INVALID');
  for (const key of Reflect.ownKeys(opts)) {
    if (typeof key === 'string' && FORBIDDEN_LIVE_KEYS.has(key)) {
      throw new Error(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`);
    }
  }

  const {
    batchId,
    studyDir = null,
    manifestPath = null,
    continuationPath = null,
    priorBatchEvidence = null,
    repoRoot = DEFAULT_REPO_ROOT,
    p14Dir = DEFAULT_P14_DIR,
  } = opts;

  // Step 1: P14 packet integrity (43 pins, exact qualificationPins, approval binding).
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${p14.failures.join(';')}`);

  // Step 2: Valid batch ID allowlist.
  assertValidBatchId(batchId);

  // Step 3: Active owner-signed receipt check (isDryRunForTestOnly: false).
  verifyConfirmatoryReceipt(p14.receipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: false,
  });

  // Step 4: Continuation receipt check for every non-fit-1 batch (exact transition map).
  const priorBatchId = STAGE5_PRIOR_BATCH_BY_BATCH[batchId];
  if (priorBatchId !== null) {
    const resolvedContPath =
      continuationPath ??
      path.win32.join(
        path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
        STAGE5_CONTINUATION_FILE_BY_BATCH[batchId]
      );
    const contReceipt = readJsonRegularFile(resolvedContPath, 'continuationReceipt');
    verifyContinuationApproval(contReceipt, {
      expectedPacketSha256: p14.packetSha256,
      expectedFromBatch: priorBatchId,
      expectedToBatch: batchId,
      expectedPriorAttemptSha256: priorBatchEvidence?.attemptSha256,
      expectedPriorTranscriptSha256: priorBatchEvidence?.transcriptSha256,
      expectedPriorFinalizationSha256: priorBatchEvidence?.finalizationSha256,
      expectedPriorObserverAckSha256: priorBatchEvidence?.observerAckSha256,
      expectedPriorContinuationGrantSha256: priorBatchEvidence?.continuationGrantSha256,
      expectedPriorObservedPostAckMs: priorBatchEvidence?.observedPostAckMs ?? null,
      isDryRunForTestOnly: false,
    });
  }

  // Validate explicit studyDir before host probes or native/port init.
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  // Step 5: Host preflight + native artifact check (staged manifest or pinned sources).
  const hostPreflight = runStage5HostPreflight({
    repoRoot,
    p14Dir,
    includeP14: false,
    includeV2Sources: true,
    verifyPowerHelper: true,
  });
  check(hostPreflight.ok, `HOST_PREFLIGHT_FAILED:${hostPreflight.failures.join(';')}`);

  const artifactsRes = buildVerifiedArtifactsResult({ manifestPath, repoRoot });
  check(artifactsRes.ok, `NATIVE_ARTIFACTS_FAILED:${artifactsRes.failures.join(';')}`);

  // Step 6: Live-qualified factories with canonical qualification proof (NEVER allowInjectedDoublesForTestOnly).
  const proof = buildCanonicalQualificationProofObject();
  const paths = resolveArtifactPaths(artifactsRes);
  const observerClock = makeLiveObserverClock();

  const brokerPort = await createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: paths.brokerExePath,
    v6DllPath: paths.v6DllPath,
    nodeExePath: paths.nodeExePath,
    powerHelperPath: paths.powerHelperPath,
    qualificationProof: proof,
  });
  const pinBridge = createLiveQualifiedWindowsPinBridge({
    studyDir: resolvedStudyDir,
    helperExePath: paths.helperExePath,
    qualificationProof: proof,
  });
  const completionObserver = createLiveStandaloneCompletionObserver({
    clock: observerClock,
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
        observedPostAckElapsedMs: observerClock.nowMs() - ctx.postAckStartMs,
        observerId: 'stage5-live-parent-observer',
        observerClockDomain: 'WINDOWS_MONOTONIC_PARENT',
        observerMode: 'LIVE_PARENT_OBSERVER',
        syntheticTestOnly: false,
        clock: observerClock,
        postAckStartMs: ctx.postAckStartMs,
      });
    },
  });

  // Frozen R1.4 keeps live offline execution fail-closed (LIVE_WIN32_BROKER_UNQUALIFIED / R12_LIVE_OFFLINE_DISABLED).
  if (batchId === 'offline-1' || batchId === 'offline-2') {
    await runWindowsSupervisedOfflineSlot({
      port: brokerPort,
      scheduler: null,
      slotId: batchId,
      isDryRunForTestOnly: false,
    });
  }

  // Physical batch dispatch requires a separately wired live store/workerLauncher; fail closed here.
  check(false, `STAGE5_LIVE_DISPATCH_NOT_YET_AUTHORIZED:${batchId}`);
  return { brokerPort, pinBridge, completionObserver, runConfirmatoryPhysicalBatch };
}

/**
 * Explicit test-only Stage 5 harness runner strictly gated by allowSyntheticForTestOnly === true.
 * Preserves exact check ordering (1 -> 2 -> 3 -> 4 -> 5 -> 6) and guarantees syntheticOnly / liveQualified: false.
 */
export async function runStage5BatchForTestOnly({
  allowSyntheticForTestOnly = false,
  batchId,
  studyDir,
  manifestPath = null,
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  receipt = null,
  continuationReceipt = null,
  priorBatchEvidence = null,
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

  // Step 2: Batch allowlist
  trace.push('batch_allowlist');
  assertValidBatchId(batchId);

  // Step 3: Receipt check
  trace.push('receipt_check');
  verifyConfirmatoryReceipt(receipt ?? p14.receipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: true,
  });

  // Step 4: Continuation receipt check for non-fit-1
  const priorBatchId = STAGE5_PRIOR_BATCH_BY_BATCH[batchId];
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

  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  // Step 5: Host preflight + native artifact check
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
    : buildVerifiedArtifactsResult({ manifestPath, hashFile: deps.hashFile, repoRoot });
  check(artifactsRes.ok, `NATIVE_ARTIFACTS_FAILED:${(artifactsRes.failures ?? []).join(';')}`);

  // Step 6: Wired with explicit injected test doubles (cannot produce liveWin32Qualified: true).
  trace.push('wire_factories');
  check(typeof deps.hashFile === 'function', 'TEST_HASH_FILE_REQUIRED');
  check(typeof deps.brokerTransportFactory === 'function', 'TEST_BROKER_TRANSPORT_FACTORY_REQUIRED');
  check(typeof deps.pinTransportFactory === 'function', 'TEST_PIN_TRANSPORT_FACTORY_REQUIRED');
  check(deps.clock && typeof deps.clock.nowMs === 'function', 'TEST_CLOCK_REQUIRED');

  const proof = buildCanonicalQualificationProofObject();
  const paths = resolveArtifactPaths(artifactsRes);

  const brokerPort = await createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: paths.brokerExePath,
    v6DllPath: paths.v6DllPath,
    nodeExePath: paths.nodeExePath,
    powerHelperPath: paths.powerHelperPath,
    qualificationProof: proof,
    hashFile: deps.hashFile,
    transportFactory: deps.brokerTransportFactory,
    allowInjectedDoublesForTestOnly: true,
  });
  const pinBridge = createLiveQualifiedWindowsPinBridge({
    studyDir: resolvedStudyDir,
    helperExePath: paths.helperExePath,
    qualificationProof: proof,
    hashFile: deps.hashFile,
    transportFactory: deps.pinTransportFactory,
    allowInjectedDoublesForTestOnly: true,
  });
  const observer = createLiveStandaloneCompletionObserver({
    clock: deps.clock,
    qualificationProof: proof,
  });

  // Never report liveQualified: true from the test-only harness hook.
  check(brokerPort.liveWin32Qualified === false && brokerPort.syntheticOnly === true, 'TEST_BROKER_MUST_BE_SYNTHETIC');
  check(pinBridge.liveWin32Qualified === false && pinBridge.syntheticTestOnly === true, 'TEST_PIN_MUST_BE_SYNTHETIC');

  return Object.freeze({
    ok: true,
    syntheticTestOnly: true,
    liveQualified: false,
    batchId,
    priorBatchId,
    packetSha256: p14.packetSha256,
    studyDir: resolvedStudyDir,
    trace: Object.freeze([...trace]),
    brokerPort,
    pinBridge,
    observer,
  });
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let batchId = null;
  let studyDir = null;
  let manifestPath = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--batch') {
      batchId = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--study-dir') {
      studyDir = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--manifest') {
      manifestPath = argv[i + 1] ?? '';
      i += 1;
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
  return { verifyOnly, batchId, studyDir, manifestPath };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.verifyOnly) {
    const out = runStage5VerifyOnly({ manifestPath: args.manifestPath });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exitCode = 1;
    return;
  }
  await runStage5Batch({
    batchId: args.batchId,
    studyDir: args.studyDir,
    manifestPath: args.manifestPath,
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    console.error(JSON.stringify({ ok: false, error: String(err?.message ?? err) }));
    process.exitCode = 1;
  });
}
