/**
 * Dedicated one-shot Phase-1-only Part A Telemetry Diagnostic CLI for Stage B V7.
 *
 * Strictly enforces:
 * - Distinct diagnostic approval receipt (never reuses V7 receipt or touches R2 ledger)
 * - Exact finalized v2 diagnostic packet + complete 36-file closure + 2 reused frozen V7 binary pins
 * - Exclusive wx one-shot execution-start marker and wx output artifacts (zero automatic retry)
 * - Unchanged Phase 1 real-helper cadence (<=30 samples, 1000ms ticks, 60s watchdog, 5s immutable cutoff,
 *   2048/1536 MiB RAM, >=4 CPUs, AC Online), zero Part B 50ms drain, zero rebuild, Phases 2 & 3 forbidden
 *
 * Implements docs/CODEX-R2-V7-DIAG-PART-A-CONTRACT-REVIEW-2026-12-02.md.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { TIMING_R2_SHA, ensureR2 } from './lib/timing-r2-core.mjs';
import { TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, verifyLocalImportClosureR2 } from './lib/timing-r2-harness.mjs';
import {
  DEFAULT_MAX_DIAG_WIRE_LOG_BYTES,
  DiagnosticWireCapturingBrokerClientV4,
  runDiagnosticPartAPhase1R2,
} from './lib/timing-r2-diag-part-a-observer.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.resolve(HERE, '../..');

export const DIAG_PART_A_PACKET_FORMAT_V2 = 'stressforge-timing-feasibility-r2-stage-b-v7-diag-part-a-contract-v2';
export const DIAG_PART_A_PACKET_FORMAT_V3 = 'stressforge-timing-feasibility-r2-stage-b-v7-diag-part-a-contract-v3';
export const DIAG_PART_A_RECEIPT_FORMAT = 'stressforge-timing-r2-v7-diag-part-a-approval-v1';
export const DEFAULT_DIAG_RECEIPT_REL = 'calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json';
export const DEFAULT_V7_ACTIVATED_RECEIPT_REL = 'calibration/region-lab/approval.timing-feasibility-r2.json';
export const DEFAULT_R2_LEDGER_REL = 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json';

export const DIAG_PART_A_ADDITIVE_FILES = Object.freeze([
  'calibration/region-lab/lib/timing-r2-diag-part-a-observer.mjs',
  'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs',
  'calibration/region-lab/test/timing-r2-diag-part-a.test.mjs',
]);

export const DIAG_PART_A_FULL_ALLOWLIST = Object.freeze([
  ...TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  ...DIAG_PART_A_ADDITIVE_FILES,
]);

const HEX64_RE = /^[a-f0-9]{64}$/;

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function defaultHashFile(absPath) {
  return sha256Buffer(fs.readFileSync(absPath));
}

export function computeDiagnosticClosureInventorySha256(pinMap) {
  ensureR2(pinMap && typeof pinMap === 'object' && !Array.isArray(pinMap), 'DIAG_CLOSURE_PINMAP_INVALID');
  const lines = Object.entries(pinMap)
    .map(([k, v]) => [k.replace(/\\/g, '/'), v])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}\t${v}`);
  return crypto.createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex');
}

function defaultWriteExclusive(absPath, text) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, text, { encoding: 'utf8', flag: 'wx' });
}

function defaultReadMemory() {
  return {
    availableMiB: os.freemem() / 1048576,
    logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
  };
}

/**
 * Verifies every fail-closed prerequisite BEFORE writing any one-shot marker or spawning a broker.
 */
export function verifyDiagnosticPartAPackageAndReceiptR2({
  packetPath,
  receiptPath = null,
  repoRoot = DEFAULT_REPO_ROOT,
  receiptOverride = null,
  outputDirOverride = null,
  hashFn = defaultHashFile,
  existsFn = fs.existsSync,
  readFileFn = (p) => fs.readFileSync(p, 'utf8'),
  verifyImportClosureFn = verifyLocalImportClosureR2,
} = {}) {
  ensureR2(typeof packetPath === 'string' && packetPath.length > 0, 'DIAG_PART_A_PACKET_PATH_REQUIRED');
  const resolvedPacketPath = path.isAbsolute(packetPath) ? packetPath : path.resolve(repoRoot, packetPath);
  ensureR2(existsFn(resolvedPacketPath), 'DIAG_PART_A_PACKET_NOT_FOUND');

  const packetSha256 = hashFn(resolvedPacketPath);
  const packet = JSON.parse(readFileFn(resolvedPacketPath));

  // 1. Validate finalized packet contract invariants (zero Part B drain, zero rebuild, Phase 1 only)
  ensureR2(
    packet?.format === DIAG_PART_A_PACKET_FORMAT_V3 || packet?.format === DIAG_PART_A_PACKET_FORMAT_V2,
    'DIAG_PART_A_PACKET_FORMAT_INVALID',
  );
  ensureR2(packet?.authorization?.partBDrainIncluded === false, 'DIAG_PART_A_PART_B_DRAIN_FORBIDDEN');
  ensureR2(packet?.authorization?.rebuildRequired === false, 'DIAG_PART_A_REBUILD_FORBIDDEN');
  ensureR2(packet?.authorization?.automaticRetry === false, 'DIAG_PART_A_AUTO_RETRY_FORBIDDEN');
  ensureR2(packet?.authorization?.stageCPhysicalMeasurementAuthorized === false, 'DIAG_PART_A_STAGE_C_FORBIDDEN');
  ensureR2(packet?.strictBehavioralInvariance?.no50msDrain === true, 'DIAG_PART_A_NO_50MS_DRAIN_REQUIRED');
  ensureR2(packet?.strictBehavioralInvariance?.noNewRetry === true, 'DIAG_PART_A_NO_NEW_RETRY_REQUIRED');
  ensureR2(packet?.strictBehavioralInvariance?.noNewPollOrGraceInterval === true, 'DIAG_PART_A_NO_NEW_POLL_REQUIRED');
  ensureR2(packet?.strictBehavioralInvariance?.noChangedTerminationRule === true, 'DIAG_PART_A_NO_CHANGED_TERM_RULE');
  ensureR2(
    packet?.strictBehavioralInvariance?.timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence === true,
    'DIAG_PART_A_DIAGNOSTIC_TIMING_DISCLAIMER_REQUIRED',
  );

  const exec = packet?.boundedExecutionContract;
  ensureR2(exec?.sessionsMax === 1, 'DIAG_PART_A_SESSIONS_MAX_MUST_BE_1');
  ensureR2(exec?.phaseScope === 'phase1_real_helper_sequential_cadence_only', 'DIAG_PART_A_PHASE1_ONLY_REQUIRED');
  ensureR2(exec?.phases2And3Forbidden === true, 'DIAG_PART_A_PHASES_2_3_MUST_BE_FORBIDDEN');
  ensureR2(exec?.brokerMode === '--mode=power-status-v2', 'DIAG_PART_A_BROKER_MODE_INVALID');
  ensureR2(exec?.fixturesUsed === false, 'DIAG_PART_A_FIXTURES_FORBIDDEN');
  ensureR2(exec?.maxSamples === 30, 'DIAG_PART_A_MAX_SAMPLES_MUST_BE_30');
  ensureR2(exec?.phaseWatchdogMs === 60000, 'DIAG_PART_A_WATCHDOG_MUST_BE_60000');
  ensureR2(exec?.sampleDeadlineMs === 5000, 'DIAG_PART_A_SAMPLE_DEADLINE_MUST_BE_5000');
  ensureR2(exec?.immutableCleanupCutoffMs === 5000, 'DIAG_PART_A_CLEANUP_CUTOFF_MUST_BE_5000');
  ensureR2(exec?.hostAndPowerGates?.minPreflightAvailableMiB === 2048, 'DIAG_PART_A_PREFLIGHT_RAM_MUST_BE_2048');
  ensureR2(exec?.hostAndPowerGates?.minDuringAvailableMiB === 1536, 'DIAG_PART_A_DURING_RAM_MUST_BE_1536');
  ensureR2(exec?.hostAndPowerGates?.minLogicalCpus === 4, 'DIAG_PART_A_CPUS_MUST_BE_4');
  ensureR2(exec?.hostAndPowerGates?.requiredAcPower === 'Online', 'DIAG_PART_A_AC_POWER_MUST_BE_ONLINE');

  // 2. Validate distinct diagnostic authorization receipt (NEVER reuse V7 receipt!)
  const distinctReceiptRel = packet?.distinctOneShotReceiptAndExclusiveOutputs?.distinctDiagnosticReceiptPath;
  ensureR2(
    typeof distinctReceiptRel === 'string' &&
      distinctReceiptRel.length > 0 &&
      distinctReceiptRel.replace(/\\/g, '/') !== DEFAULT_V7_ACTIVATED_RECEIPT_REL,
    'DIAG_PART_A_DISTINCT_RECEIPT_REQUIRED',
  );
  const resolvedReceiptPath = receiptPath
    ? path.isAbsolute(receiptPath)
      ? receiptPath
      : path.resolve(repoRoot, receiptPath)
    : path.resolve(repoRoot, distinctReceiptRel);
  ensureR2(
    path.resolve(resolvedReceiptPath) !== path.resolve(repoRoot, DEFAULT_V7_ACTIVATED_RECEIPT_REL),
    'DIAG_PART_A_CANNOT_REUSE_V7_RECEIPT',
  );

  let receipt;
  let receiptSha256 = null;
  if (receiptOverride !== null) {
    receipt = receiptOverride;
    receiptSha256 = sha256Buffer(Buffer.from(JSON.stringify(receipt), 'utf8'));
  } else {
    ensureR2(existsFn(resolvedReceiptPath), 'DIAG_PART_A_RECEIPT_MISSING');
    receiptSha256 = hashFn(resolvedReceiptPath);
    receipt = JSON.parse(readFileFn(resolvedReceiptPath));
  }

  ensureR2(receipt?.format === DIAG_PART_A_RECEIPT_FORMAT, 'DIAG_PART_A_RECEIPT_FORMAT_INVALID');
  ensureR2(receipt?.diagnosticExecutionAuthorized === true, 'DIAG_PART_A_NOT_AUTHORIZED');
  ensureR2(receipt?.attemptsAuthorized === 1, 'DIAG_PART_A_ATTEMPTS_MUST_BE_1');
  ensureR2(receipt?.automaticRetry === false, 'DIAG_PART_A_RECEIPT_AUTO_RETRY_FORBIDDEN');
  ensureR2(receipt?.partBDrainForbidden === true, 'DIAG_PART_A_RECEIPT_MUST_FORBID_PART_B_DRAIN');
  ensureR2(receipt?.rebuildForbidden === true, 'DIAG_PART_A_RECEIPT_MUST_FORBID_REBUILD');
  ensureR2(receipt?.stageBFullValidationAuthorized === false, 'DIAG_PART_A_STAGE_B_FULL_FORBIDDEN');
  ensureR2(receipt?.stageCPhysicalMeasurementAuthorized === false, 'DIAG_PART_A_STAGE_C_FORBIDDEN');
  ensureR2(receipt?.diagnosticPacketSha256 === packetSha256, 'DIAG_PART_A_PACKET_SHA256_MISMATCH');

  // 3. Validate complete 36-file closure (33 V7 pins + 3 additive Part A files), zero null pins
  const closureSpec = packet?.diagnosticClosure;
  ensureR2(closureSpec && typeof closureSpec === 'object', 'DIAG_PART_A_CLOSURE_SPEC_MISSING');
  ensureR2(closureSpec.totalPinnedSourceFiles === 36, 'DIAG_PART_A_CLOSURE_COUNT_MUST_BE_36');
  const fullPins = closureSpec.fullSourceClosurePins;
  ensureR2(fullPins && typeof fullPins === 'object' && !Array.isArray(fullPins), 'DIAG_PART_A_FULL_PINS_MISSING');
  const fullEntries = Object.entries(fullPins);
  ensureR2(fullEntries.length === 36, 'DIAG_PART_A_FULL_PINS_LENGTH_MUST_BE_36');

  for (const requiredRel of DIAG_PART_A_FULL_ALLOWLIST) {
    ensureR2(
      Object.prototype.hasOwnProperty.call(fullPins, requiredRel),
      `DIAG_PART_A_REQUIRED_FILE_NOT_PINNED:${requiredRel}`,
    );
  }
  for (const [fileRel, expectedSha] of fullEntries) {
    ensureR2(typeof expectedSha === 'string' && HEX64_RE.test(expectedSha), `DIAG_PART_A_UNPINNED_OR_NULL_HASH:${fileRel}`);
    const fullPath = path.resolve(repoRoot, fileRel);
    ensureR2(existsFn(fullPath), `DIAG_PART_A_PINNED_FILE_MISSING:${fileRel}`);
    const actualSha = hashFn(fullPath);
    ensureR2(actualSha === expectedSha, `DIAG_PART_A_SOURCE_HASH_MISMATCH:${fileRel}`);
  }

  const computedInventorySha = computeDiagnosticClosureInventorySha256(fullPins);
  ensureR2(
    computedInventorySha === closureSpec.diagnosticClosureInventorySha256,
    'DIAG_PART_A_CLOSURE_INVENTORY_PACKET_MISMATCH',
  );
  ensureR2(
    receipt.diagnosticClosureInventorySha256 === computedInventorySha,
    'DIAG_PART_A_CLOSURE_INVENTORY_RECEIPT_MISMATCH',
  );

  const importClosure = verifyImportClosureFn(DIAG_PART_A_FULL_ALLOWLIST, repoRoot);
  ensureR2(importClosure?.verified === true && importClosure?.missing?.length === 0, 'DIAG_PART_A_IMPORT_CLOSURE_INCOMPLETE');

  // 4. Verify reused frozen V7 binaries match BOTH packet AND receipt
  const helperSpec = packet?.reusedFrozenV7NativeBinaries?.powerStatusHelperExe;
  const brokerSpec = packet?.reusedFrozenV7NativeBinaries?.jobBrokerV4Exe;
  ensureR2(helperSpec?.file && HEX64_RE.test(helperSpec?.sha256), 'DIAG_PART_A_HELPER_PIN_INVALID');
  ensureR2(brokerSpec?.file && HEX64_RE.test(brokerSpec?.sha256), 'DIAG_PART_A_BROKER_PIN_INVALID');
  ensureR2(receipt.reusedPowerHelperExeSha256 === helperSpec.sha256, 'DIAG_PART_A_HELPER_RECEIPT_MISMATCH');
  ensureR2(receipt.reusedJobBrokerV4ExeSha256 === brokerSpec.sha256, 'DIAG_PART_A_BROKER_RECEIPT_MISMATCH');

  const helperAbs = path.resolve(repoRoot, helperSpec.file);
  const brokerAbs = path.resolve(repoRoot, brokerSpec.file);
  ensureR2(existsFn(helperAbs), 'DIAG_PART_A_FROZEN_HELPER_MISSING');
  ensureR2(existsFn(brokerAbs), 'DIAG_PART_A_FROZEN_BROKER_MISSING');
  ensureR2(hashFn(helperAbs) === helperSpec.sha256, 'DIAG_PART_A_FROZEN_HELPER_SHA_MISMATCH');
  ensureR2(hashFn(brokerAbs) === brokerSpec.sha256, 'DIAG_PART_A_FROZEN_BROKER_SHA_MISMATCH');

  // 5. Verify preserved V7 baseline artifacts & absent R2 consumption ledger
  const preserved = packet?.preservedV7BaselinePins;
  for (const key of [
    'stageBV7Packet',
    'v7ActivatedReceipt',
    'v7ArchivedDeferredReceipt',
    'v7ExecutionStartMarker',
    'v7FailedPhase1Evidence',
    'v7FailedSummaryEvidence',
  ]) {
    const entry = preserved?.[key];
    ensureR2(entry?.file && HEX64_RE.test(entry?.sha256), `DIAG_PART_A_PRESERVED_PIN_INVALID:${key}`);
    const abs = path.resolve(repoRoot, entry.file);
    ensureR2(existsFn(abs), `DIAG_PART_A_PRESERVED_FILE_MISSING:${key}`);
    ensureR2(hashFn(abs) === entry.sha256, `DIAG_PART_A_PRESERVED_HASH_MISMATCH:${key}`);
  }
  const r2LedgerRel = preserved?.r2ConsumptionLedgerMustBeAbsent ?? DEFAULT_R2_LEDGER_REL;
  ensureR2(!existsFn(path.resolve(repoRoot, r2LedgerRel)), 'DIAG_PART_A_R2_LEDGER_MUST_BE_ABSENT');

  // 6. Verify exclusive output directory & one-shot execution marker do not already exist
  const expectedOutDirRel = packet?.distinctOneShotReceiptAndExclusiveOutputs?.exclusiveOutputDirectory;
  const expectedMarkerRel = packet?.distinctOneShotReceiptAndExclusiveOutputs?.requiredDiagnosticReceiptSchema?.oneShotExecutionMarkerFile;
  ensureR2(typeof expectedOutDirRel === 'string' && expectedOutDirRel.length > 0, 'DIAG_PART_A_OUTPUT_DIR_REQUIRED');
  ensureR2(typeof expectedMarkerRel === 'string' && expectedMarkerRel.length > 0, 'DIAG_PART_A_MARKER_PATH_REQUIRED');
  if (outputDirOverride === null) {
    ensureR2(receipt.exclusiveOutputDirectory === expectedOutDirRel, 'DIAG_PART_A_OUTPUT_DIR_RECEIPT_MISMATCH');
    ensureR2(receipt.oneShotExecutionMarkerFile === expectedMarkerRel, 'DIAG_PART_A_MARKER_RECEIPT_MISMATCH');
  }
  const resolvedOutDir = outputDirOverride
    ? path.isAbsolute(outputDirOverride)
      ? outputDirOverride
      : path.resolve(repoRoot, outputDirOverride)
    : path.resolve(repoRoot, expectedOutDirRel);
  const resolvedMarker = outputDirOverride
    ? path.join(resolvedOutDir, 'diagnostic-execution-started.json')
    : path.resolve(repoRoot, expectedMarkerRel);
  ensureR2(!existsFn(resolvedMarker), 'DIAG_PART_A_ONE_SHOT_ALREADY_USED');

  return {
    verified: true,
    packetPath: resolvedPacketPath,
    packetSha256,
    packet,
    receiptPath: resolvedReceiptPath,
    receiptSha256,
    receipt,
    closureInventorySha256: computedInventorySha,
    importClosureCount: importClosure.closureCount,
    helperBinaryPath: helperAbs,
    helperBinarySha256: helperSpec.sha256,
    brokerBinaryPath: brokerAbs,
    brokerBinarySha256: brokerSpec.sha256,
    outputDir: resolvedOutDir,
    markerFile: resolvedMarker,
  };
}

/**
 * Dedicated one-shot Phase-1-only diagnostic CLI executor.
 * Injectable for deterministic synthetic testing using disposable in-memory receipts.
 */
export async function executeDiagnosticPartACliR2({
  argv = [],
  repoRoot = DEFAULT_REPO_ROOT,
  receiptPath = null,
  receiptOverride = null,
  outputDirOverride = null,
  syntheticBrokerClientFactory = null,
  maxDiagnosticWireLogBytes = DEFAULT_MAX_DIAG_WIRE_LOG_BYTES,
  readMemory = defaultReadMemory,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  hashFn = defaultHashFile,
  existsFn = fs.existsSync,
  readFileFn = (p) => fs.readFileSync(p, 'utf8'),
  writeExclusiveFn = defaultWriteExclusive,
  verifyImportClosureFn = verifyLocalImportClosureR2,
} = {}) {
  if (!Array.isArray(argv) || argv.length !== 2 || argv[0] !== '--run-diagnostic' || !argv[1]) {
    return {
      allowed: false,
      exitCode: 2,
      error: 'TIMING_R2_DIAG_PART_A_USAGE_INVALID',
      usage: 'node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs --run-diagnostic <v2-packet.json>',
    };
  }

  let verified;
  try {
    verified = verifyDiagnosticPartAPackageAndReceiptR2({
      packetPath: argv[1],
      receiptPath,
      repoRoot,
      receiptOverride,
      outputDirOverride,
      hashFn,
      existsFn,
      readFileFn,
      verifyImportClosureFn,
    });
  } catch (err) {
    return {
      allowed: false,
      exitCode: 2,
      error: err?.message ?? 'TIMING_R2_DIAG_PART_A_VERIFICATION_FAILED',
      r2LedgerExists: existsFn(path.resolve(repoRoot, DEFAULT_R2_LEDGER_REL)),
    };
  }

  // Write exclusive wx one-shot execution-start marker BEFORE spawning any broker!
  const markerRecord = {
    kind: 'timing-r2-stage-b-v7-diag-part-a-one-shot-started',
    startedAt: new Date().toISOString(),
    packetSha256: verified.packetSha256,
    receiptSha256: verified.receiptSha256,
    closureInventorySha256: verified.closureInventorySha256,
    reusedPowerHelperExeSha256: verified.helperBinarySha256,
    reusedJobBrokerV4ExeSha256: verified.brokerBinarySha256,
    syntheticMode: typeof syntheticBrokerClientFactory === 'function',
    partBDrainIncluded: false,
    rebuildExecuted: false,
  };
  try {
    writeExclusiveFn(verified.markerFile, `${JSON.stringify(markerRecord, null, 2)}\n`);
  } catch (err) {
    return {
      allowed: false,
      exitCode: 2,
      error: 'TIMING_R2_DIAG_PART_A_ONE_SHOT_MARKER_WRITE_FAILED',
      detail: err?.message ?? String(err),
    };
  }

  const preflightFile = path.join(verified.outputDir, 'diagnostic-preflight-and-pins.json');
  const telemetryFile = path.join(verified.outputDir, 'phase1-diag-part-a-telemetry.json');
  const summaryFile = path.join(verified.outputDir, 'diagnostic-summary.json');

  const preMemory = readMemory();
  writeExclusiveFn(
    preflightFile,
    `${JSON.stringify(
      {
        kind: 'timing-r2-stage-b-v7-diag-part-a-preflight',
        capturedAt: new Date().toISOString(),
        packetSha256: verified.packetSha256,
        receiptSha256: verified.receiptSha256,
        closureInventorySha256: verified.closureInventorySha256,
        importClosureCount: verified.importClosureCount,
        reusedPowerHelperExeSha256: verified.helperBinarySha256,
        reusedJobBrokerV4ExeSha256: verified.brokerBinarySha256,
        preMemory,
        r2LedgerAbsent: !existsFn(path.resolve(repoRoot, DEFAULT_R2_LEDGER_REL)),
        partBDrainIncluded: false,
        rebuildExecuted: false,
      },
      null,
      2,
    )}\n`,
  );

  // Scoped in-memory receipt passed to unmodified runStageBPhase1SequentialR2 (never modifies on-disk receipts)
  const isSynthetic = typeof syntheticBrokerClientFactory === 'function';
  const scopedSamplerReceipt = Object.freeze({
    proposalSha256: TIMING_R2_SHA,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: !isSynthetic,
    stageBPacketSha256: verified.packet.preservedV7BaselinePins.stageBV7Packet.sha256,
    stageCPhysicalMeasurementAuthorized: false,
  });

  let observerClient = null;
  let phase1Result = null;
  let diagnosticReportFromDriver = null;
  let runtimeError = null;

  try {
    const runOut = await runDiagnosticPartAPhase1R2({
      receipt: scopedSamplerReceipt,
      helperBinarySha256: verified.helperBinarySha256,
      samplerKind: isSynthetic ? 'synthetic' : 'stageB',
      readMemory,
      now,
      timeOrigin,
      setTimer,
      clearTimer,
      phaseWatchdogMs: 60000,
      maxDiagnosticWireLogBytes,
      createObserverClient: ({
        mode,
        receipt,
        expectedHelperBinarySha256,
        maxDiagnosticWireLogBytes: capBytes,
        onDiagnosticStop,
      }) => {
        if (isSynthetic) {
          return syntheticBrokerClientFactory({
            mode,
            receipt,
            expectedHelperBinarySha256,
            maxDiagnosticWireLogBytes: capBytes,
            onDiagnosticStop,
            now,
            timeOrigin,
            setTimer,
            clearTimer,
          });
        }
        return new DiagnosticWireCapturingBrokerClientV4({
          receipt,
          mode,
          brokerBinaryPath: verified.brokerBinaryPath,
          helperBinaryPath: verified.helperBinaryPath,
          expectedBrokerBinarySha256: verified.brokerBinarySha256,
          expectedHelperBinarySha256,
          maxDiagnosticWireLogBytes: capBytes,
          onDiagnosticStop,
          now,
          timeOrigin,
          setTimer,
          clearTimer,
        });
      },
    });
    phase1Result = runOut.phase1Result;
    observerClient = runOut.observerClient;
    diagnosticReportFromDriver = runOut.diagnosticReport;
  } catch (err) {
    runtimeError = err?.message ?? String(err);
  }

  const diagnosticReport = diagnosticReportFromDriver
    ? diagnosticReportFromDriver
    : observerClient
      ? observerClient.buildDiagnosticSessionReport({ phase1Result, phases2And3Executed: false })
      : {
        schemaVersion: 'timing-r2-diag-part-a-sample-telemetry-v1',
        sessionTelemetry: {
          diagnosticBudgetExceeded: false,
          malformedFrames: [],
          timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence: true,
        },
        sampleTelemetry: [],
        classification: {
          classification:
            phase1Result?.hostGateBlocked === true
              ? 'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP'
              : 'INVALID_OR_INCOMPLETE_DIAGNOSTIC',
          provesSpontaneousDrain: false,
          claimsV7FailureVanished: false,
          stageBPassed: false,
          performanceAcceptanceEvidence: false,
          prescribesSpeculativeFix: false,
          invalidReasons: runtimeError ? [runtimeError] : phase1Result?.hostGateBlocked ? [] : ['NO_BROKER_STARTED'],
        },
      };

  const telemetryDoc = {
    kind: 'timing-r2-stage-b-v7-diag-part-a-phase1-telemetry',
    capturedAt: new Date().toISOString(),
    partBDrainIncluded: false,
    rebuildExecuted: false,
    phases2And3Executed: false,
    timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence: true,
    runtimeError,
    phase1Result,
    ...diagnosticReport,
  };
  writeExclusiveFn(telemetryFile, `${JSON.stringify(telemetryDoc, null, 2)}\n`);

  const summaryDoc = {
    kind: 'timing-r2-stage-b-v7-diag-part-a-summary',
    capturedAt: new Date().toISOString(),
    packetSha256: verified.packetSha256,
    receiptSha256: verified.receiptSha256,
    closureInventorySha256: verified.closureInventorySha256,
    reusedPowerHelperExeSha256: verified.helperBinarySha256,
    reusedJobBrokerV4ExeSha256: verified.brokerBinarySha256,
    partBDrainIncluded: false,
    rebuildExecuted: false,
    phases2And3Executed: false,
    stage8Complete: false,
    timingsAreDiagnosticOnlyNotPerformanceAcceptanceEvidence: true,
    completedCount: phase1Result?.completedCount ?? 0,
    validSamples: Array.isArray(phase1Result?.samples) ? phase1Result.samples.filter((s) => s.valid).length : 0,
    abortedReason: phase1Result?.abortedReason ?? runtimeError ?? null,
    unresolvedContainers: phase1Result?.unresolvedContainers ?? null,
    cleanupComplete: phase1Result?.cleanupProof?.cleanupComplete ?? (phase1Result?.hostGateBlocked === true ? true : false),
    classification: diagnosticReport.classification,
    outputFiles: {
      markerFile: verified.markerFile,
      preflightFile,
      telemetryFile,
      summaryFile,
    },
  };
  writeExclusiveFn(summaryFile, `${JSON.stringify(summaryDoc, null, 2)}\n`);

  return {
    allowed: true,
    exitCode: diagnosticReport.classification.classification === 'INVALID_OR_INCOMPLETE_DIAGNOSTIC' ? 1 : 0,
    summary: summaryDoc,
    telemetry: telemetryDoc,
  };
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  executeDiagnosticPartACliR2({ argv: process.argv.slice(2) })
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result)}\n`);
      process.exit(result.exitCode ?? 0);
    })
    .catch((err) => {
      process.stderr.write(`${err?.stack ?? err}\n`);
      process.exit(1);
    });
}
