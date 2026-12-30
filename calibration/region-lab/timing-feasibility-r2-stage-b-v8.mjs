import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scrubEnv, fileHash } from './lib/timing-r1-native-v3.mjs';
import { repository, workspace } from './lib/protocol.mjs';
import { authorizationR2, ensureR2, hashR2 } from './lib/timing-r2-core.mjs';
import { readAuthoritativeRunStateR2 } from './lib/timing-r2-package-binding.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from './lib/timing-r2-harness.mjs';
import {
  Win32JobBrokerClientV5,
  createBrokerV5EmergencyExitVerifierR2,
} from './lib/timing-r2-win32-broker-client-v5.mjs';
import {
  PINNED_CSC_SHA256,
  buildStageBV8BinariesR2,
  runStageBPhase1SequentialR2,
  runStageBPhase2DualSamplerR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
} from './lib/timing-r2-stage-b-v8-runner.mjs';
import {
  PHASE3_ORDERED_CHECK_SPECS_R2,
  PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2,
  PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2,
  buildStageBPhase3NativeChecksR2,
} from './lib/timing-r2-stage-b-fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHA64 = /^[a-f0-9]{64}$/;

export const STAGE_B_V8_PACKET_FORMAT = 'stressforge-timing-feasibility-r2-stage-b-proposal-v8';
export const STAGE_B_V8_RECEIPT_REL = 'calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json';
export const STAGE_B_V8_ADDITIVE_SOURCES = Object.freeze([
  'calibration/region-lab/native/timing-r2-win32-power-status-v2.cs',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v5.cs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v5.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-v8-runner.mjs',
  'calibration/region-lab/timing-feasibility-r2-stage-b-v8.mjs',
  'calibration/region-lab/run-authorized-stage-b-v8.ps1',
  'calibration/region-lab/test/timing-r2-stage-b-v8.test.mjs',
]);
export const TIMING_SOURCE_ALLOWLIST_STAGE_B_V8_R2 = Object.freeze([
  ...TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  ...STAGE_B_V8_ADDITIVE_SOURCES,
]);

/**
 * Verifies the exact Stage B V8 packet, compiler pin/flags, target build specs (/target:winexe for
 * Helper V2 and /target:exe for Broker V5), complete 40-file transitive source closure, preserved
 * V1/V2/V7 frozen binaries, Phase 3 check counts, and R2 consumption ledger absence.
 * When requireReceipt is false, runs strictly non-natively without requiring an activated V8 receipt.
 */
export function verifyStageBV8PackageAndSourcesR2({
  receipt = null,
  requireReceipt = true,
  packetPath,
  root = repository,
  hashFn = (fullPath) => fileHash(fullPath),
  existsFn = (fullPath) => fs.existsSync(fullPath),
  readFileFn = (fullPath) => fs.readFileSync(fullPath, 'utf8'),
  verifyImportClosureFn = (allowlist, r) => verifyLocalImportClosureR2(allowlist, r),
} = {}) {
  const packetFull = path.resolve(root, packetPath);
  ensureR2(existsFn(packetFull), 'STAGE_B_V8_PACKET_MISSING');
  const packetSha256 = hashFn(packetFull);

  if (requireReceipt) {
    authorizationR2(receipt, { stage: 'stageB' });
    ensureR2(
      receipt.stageBV8Format === 'stressforge-timing-feasibility-r2-stage-b-v8-receipt-v1' &&
        receipt.attemptsAuthorized === 1 &&
        receipt.automaticRetry === false &&
        receipt.stageCPhysicalMeasurementAuthorized === false &&
        typeof receipt.stageBPacketSha256 === 'string' &&
        SHA64.test(receipt.stageBPacketSha256) &&
        receipt.stageBPacketSha256 === packetSha256,
      'STAGE_B_V8_PACKET_RECEIPT_MISMATCH',
    );
  }

  const packet = JSON.parse(readFileFn(packetFull));
  ensureR2(packet && typeof packet === 'object' && packet.format === STAGE_B_V8_PACKET_FORMAT, 'STAGE_B_V8_PACKET_INVALID');
  ensureR2(
    packet.authorization?.stageBCompilationAndNativeAuthorized === false &&
      packet.authorization?.attemptsAuthorized === 0 &&
      packet.authorization?.stageCPhysicalCampaignAuthorized === false &&
      packet.authorization?.automaticRetry === false &&
      packet.authorization?.r2ConsumptionLedgerMustRemainAbsent === true,
    'STAGE_B_V8_PACKET_SCOPE_VIOLATION',
  );

  const compiler = packet.buildAndFreezeSpec?.compiler;
  ensureR2(
    compiler &&
      compiler.sha256 === PINNED_CSC_SHA256 &&
      Array.isArray(compiler.requiredCommonFlags) &&
      compiler.requiredCommonFlags.includes('/warnaserror+') &&
      compiler.requiredCommonFlags.includes('/platform:x64') &&
      !compiler.requiredCommonFlags.includes('/deterministic'),
    'STAGE_B_V8_COMPILER_CONTRACT_INVALID',
  );

  const targets = packet.buildAndFreezeSpec?.orderedBuildTargets;
  ensureR2(
    Array.isArray(targets) &&
      targets.length === 2 &&
      targets[0].id === 'build_power_status_helper_v2' &&
      targets[0].exactCommandArgs.includes('/target:winexe') &&
      !targets[0].exactCommandArgs.includes('/target:exe') &&
      targets[1].id === 'build_job_broker_v5' &&
      targets[1].exactCommandArgs.includes('/target:exe') &&
      !targets[1].exactCommandArgs.includes('/target:winexe'),
    'STAGE_B_V8_TARGET_SPEC_INVALID',
  );

  const priorBinaries = packet.parentsAndAcceptedStageAProvenance?.preservedPriorFrozenBinaries;
  ensureR2(
    priorBinaries &&
      priorBinaries.brokerV1Binary &&
      priorBinaries.brokerV2Binary &&
      priorBinaries.v7PowerHelperBinary &&
      priorBinaries.v7BrokerV4Binary,
    'STAGE_B_V8_PRIOR_BINARIES_UNPINNED',
  );
  for (const ref of Object.values(priorBinaries)) {
    const full = path.resolve(root, ref.file);
    ensureR2(existsFn(full) && hashFn(full) === ref.sha256, 'STAGE_B_V8_PRIOR_BINARY_DRIFT_' + ref.file);
  }

  const pins = packet.pinnedStageBExecutableHarness?.stageBSourceClosurePins;
  const expectedInventorySha = packet.pinnedStageBExecutableHarness?.stageBSourceClosureInventorySha256;
  ensureR2(
    pins && typeof pins === 'object' && !Array.isArray(pins) && typeof expectedInventorySha === 'string' && SHA64.test(expectedInventorySha),
    'STAGE_B_V8_SOURCE_CLOSURE_PINS_MISSING',
  );

  const pinKeys = Object.keys(pins);
  for (const requiredRel of TIMING_SOURCE_ALLOWLIST_STAGE_B_V8_R2) {
    ensureR2(Object.prototype.hasOwnProperty.call(pins, requiredRel), 'STAGE_B_V8_REQUIRED_SOURCE_UNPINNED_' + requiredRel);
  }
  const closure = verifyImportClosureFn(pinKeys, root);
  ensureR2(closure?.verified === true && Array.isArray(closure.missing) && closure.missing.length === 0, 'STAGE_B_V8_IMPORT_CLOSURE_INCOMPLETE');

  const livePins = {};
  for (const rel of pinKeys) {
    const expectedSha = pins[rel];
    ensureR2(typeof expectedSha === 'string' && SHA64.test(expectedSha), 'STAGE_B_V8_SOURCE_PIN_MALFORMED_' + rel);
    const full = path.resolve(root, rel);
    ensureR2(existsFn(full), 'STAGE_B_V8_PINNED_SOURCE_MISSING_' + rel);
    const actualSha = hashFn(full);
    ensureR2(actualSha === expectedSha, 'STAGE_B_V8_PINNED_SOURCE_HASH_MISMATCH_' + rel);
    livePins[rel] = actualSha;
  }
  const actualInventorySha = hashR2(livePins);
  ensureR2(actualInventorySha === expectedInventorySha, 'STAGE_B_V8_SOURCE_CLOSURE_INVENTORY_HASH_MISMATCH');

  const r2LedgerPath = path.resolve(
    root,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  );
  ensureR2(!existsFn(r2LedgerPath), 'STAGE_B_V8_R2_LEDGER_MUST_BE_ABSENT');

  const phase3Spec = packet.isolatedNativeValidationPlan?.orderedPhases?.[2];
  ensureR2(
    phase3Spec &&
      phase3Spec.phase === 3 &&
      phase3Spec.totalExpectedChildLaunches === PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2 &&
      phase3Spec.totalExpectedPreLaunchRejectedRpcs === PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2 &&
      Array.isArray(phase3Spec.orderedChecks) &&
      phase3Spec.orderedChecks.length === PHASE3_ORDERED_CHECK_SPECS_R2.length,
    'STAGE_B_V8_PHASE3_SPEC_INVALID',
  );

  return {
    verified: true,
    nativeExecuted: false,
    packet,
    packetFull,
    packetSha256,
    livePins,
    sourcePinCount: pinKeys.length,
    sourceClosureInventorySha256: actualInventorySha,
    closureCount: closure.closureCount,
  };
}

/**
 * Executable Stage B V8 CLI entry point.
 * - `--help`: prints usage.
 * - `--verify-packet <v8-packet-path>`: strictly non-native verification (zero compilation, zero receipt needed).
 * - `--build-and-validate <v8-packet-path>`: requires distinct activated V8 owner receipt
 *   (`calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json`), compiles/freezes Helper V2
 *   (`/target:winexe`) + Broker V5 (`/target:exe`) once, and executes Phases 1-3 isolated native validation.
 */
export async function executeStageBV8CliR2({
  argv = process.argv.slice(2),
  root = repository,
  outputRoot = path.join(workspace, 'timing-feasibility-runs'),
  readReceipt = null,
  hashFn = (fullPath) => fileHash(fullPath),
  existsFn = (fullPath) => fs.existsSync(fullPath),
  readFileFn = (fullPath) => fs.readFileSync(fullPath, 'utf8'),
  writeExclusiveFn = (fullPath, text) => {
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, text, { flag: 'wx' });
  },
  verifyImportClosureFn = (allowlist, r) => verifyLocalImportClosureR2(allowlist, r),
  spawnCompiler = (exe, args, opts) => spawnSync(exe, args, opts),
  createBrokerClient = null,
  verifyOwnedEmergencyExit = undefined,
  readMemory = undefined,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  nowIso = () => new Date().toISOString(),
  samplerKind = 'stageB',
  logFn = (line) => console.log(line),
} = {}) {
  try {
    if (!argv.length || (argv.length === 1 && argv[0] === '--help')) {
      const msg =
        'Timing-r2 Stage B V8 CLI: --verify-packet <v8-packet-path> (non-native) | --build-and-validate <v8-packet-path> (requires distinct activated approval.timing-feasibility-r2-stage-b-v8.json). Never runs Stage C or creates R2 ledger.';
      logFn(msg);
      return { exitCode: 0, help: true, message: msg };
    }

    if (argv.length === 2 && argv[0] === '--verify-packet') {
      const v = verifyStageBV8PackageAndSourcesR2({
        requireReceipt: false,
        packetPath: argv[1],
        root,
        hashFn,
        existsFn,
        readFileFn,
        verifyImportClosureFn,
      });
      const out = {
        exitCode: 0,
        verified: true,
        nativeExecuted: false,
        stageBPacketSha256: v.packetSha256,
        sourcePinCount: v.sourcePinCount,
        sourceClosureInventorySha256: v.sourceClosureInventorySha256,
        closureCount: v.closureCount,
      };
      logFn(JSON.stringify(out));
      return out;
    }

    ensureR2(argv.length === 2 && argv[0] === '--build-and-validate', 'STAGE_B_V8_UNSUPPORTED_CLI_ARGS');

    const receiptFull = path.resolve(root, STAGE_B_V8_RECEIPT_REL);
    const receipt =
      typeof readReceipt === 'function'
        ? readReceipt()
        : (() => {
            ensureR2(existsFn(receiptFull), 'STAGE_B_V8_RECEIPT_MISSING');
            return JSON.parse(readFileFn(receiptFull));
          })();

    const verified = verifyStageBV8PackageAndSourcesR2({
      receipt,
      requireReceipt: true,
      packetPath: argv[1],
      root,
      hashFn,
      existsFn,
      readFileFn,
      verifyImportClosureFn,
    });

    const { packet, packetSha256 } = verified;
    const phaseWatchdogMs = packet.hostGatesAndResourceBudgets.maxSinglePhaseWatchdogMs ?? 60000;
    const phase3Spec = packet.isolatedNativeValidationPlan.orderedPhases[2];

    const brokerClients = [];
    const resolveBrokerFactory = (buildResult) => {
      if (typeof createBrokerClient === 'function') {
        return (opts) => {
          const b = createBrokerClient({ ...opts, receipt: opts?.receipt ?? receipt, buildResult });
          brokerClients.push(b);
          return b;
        };
      }
      return ({ mode, receipt: r, expectedHelperBinarySha256 }) => {
        const b = new Win32JobBrokerClientV5({
          receipt: r ?? receipt,
          mode,
          expectedBrokerBinarySha256: buildResult.brokerV5BinarySha256,
          pinnedDiskHelperBinarySha256: buildResult.helperBinarySha256,
          expectedHelperBinarySha256: expectedHelperBinarySha256 ?? buildResult.helperBinarySha256,
          now,
          timeOrigin,
          setTimer,
          clearTimer,
        });
        brokerClients.push(b);
        return b;
      };
    };

    const resolvedEmergencyVerifier =
      verifyOwnedEmergencyExit === undefined ? createBrokerV5EmergencyExitVerifierR2() : verifyOwnedEmergencyExit;

    const diagFileRel = packet.hostGatesAndResourceBudgets.exclusiveVerifyDiagnosticsFile;
    const persistVerifyDiagnosticsSafe = () => {
      const diags = brokerClients.flatMap((b) => (Array.isArray(b?.verifyDiagnostics) ? b.verifyDiagnostics : []));
      if (typeof diagFileRel === 'string' && diagFileRel.length > 0 && brokerClients.length > 0) {
        try {
          const diagFull = path.resolve(root, diagFileRel);
          if (!existsFn(diagFull)) {
            writeExclusiveFn(
              diagFull,
              `${JSON.stringify({ kind: 'timing-r2-stage-b-v8-verify-diagnostics', stageBPacketSha256: packetSha256, count: diags.length, entries: diags }, null, 2)}\n`,
            );
          }
        } catch {
          // Do not mask primary Stage B validation outcome or error.
        }
      }
      return diags;
    };

    let summary;
    try {
      summary = await runStageBValidationR2({
        packet,
        packetSha256,
        receipt,
        root,
        now,
        setTimer,
        clearTimer,
        existsFn,
        writeExclusiveFn,
        runBuild: () =>
          buildStageBV8BinariesR2({
            packet,
            packetSha256,
            receipt,
            root,
            spawnCompiler,
            hashFn,
            existsFn,
            writeExclusiveFn,
            nowIso,
          }),
        runPhase1: ({ buildResult, totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) =>
          runStageBPhase1SequentialR2({
            receipt,
            helperBinarySha256: buildResult.helperBinarySha256,
            createBrokerClient: resolveBrokerFactory(buildResult),
            readMemory,
            now,
            timeOrigin,
            setTimer,
            clearTimer,
            phaseWatchdogMs,
            totalDeadlineAt,
            abortSignal,
            sharedCleanupDeadlineAt,
            samplerKind,
          }),
        runPhase2: ({ buildResult, totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) =>
          runStageBPhase2DualSamplerR2({
            receipt,
            helperBinarySha256: buildResult.helperBinarySha256,
            createBrokerClient: resolveBrokerFactory(buildResult),
            readMemory,
            now,
            timeOrigin,
            setTimer,
            clearTimer,
            phaseWatchdogMs,
            totalDeadlineAt,
            abortSignal,
            sharedCleanupDeadlineAt,
            samplerKind,
          }),
        runPhase3: ({ buildResult, totalDeadlineAt, abortSignal, sharedCleanupDeadlineAt }) => {
          const checks = buildStageBPhase3NativeChecksR2({
            receipt,
            helperBinarySha256: buildResult.helperBinarySha256,
            createBrokerClient: resolveBrokerFactory(buildResult),
            verifyOwnedEmergencyExit: resolvedEmergencyVerifier,
            now,
            timeOrigin,
            setTimer,
            clearTimer,
          });
          return runStageBPhase3ControlledSuiteR2({
            checks,
            expectedOrderedChecks: phase3Spec.orderedChecks,
            expectedTotalChildLaunches: phase3Spec.totalExpectedChildLaunches,
            expectedTotalPreLaunchRejectedRpcs: phase3Spec.totalExpectedPreLaunchRejectedRpcs,
            now,
            timeOrigin,
            setTimer,
            clearTimer,
            phaseWatchdogMs,
            totalDeadlineAt,
            abortSignal,
            sharedCleanupDeadlineAt,
          });
        },
      });
    } finally {
      persistVerifyDiagnosticsSafe();
    }

    const verifyDiagnostics = brokerClients.flatMap((b) => (Array.isArray(b?.verifyDiagnostics) ? b.verifyDiagnostics : []));
    const output = {
      allowed: true,
      classification: summary.decision?.classification ?? 'FAILED_NO_GO',
      passed: summary.decision?.passed === true,
      stageBPacketSha256: packetSha256,
      sourceClosureInventorySha256: verified.sourceClosureInventorySha256,
      r2LedgerAbsentVerified: summary.r2LedgerAbsentVerified,
      verifyDiagnosticsCount: verifyDiagnostics.length,
      stageCAuthorized: false,
      stage8Complete: false,
      exclusiveSummaryFile: packet.hostGatesAndResourceBudgets.exclusiveSummaryFile,
      exclusiveVerifyDiagnosticsFile: diagFileRel ?? null,
    };
    logFn(JSON.stringify(output));
    return {
      exitCode: summary.decision?.passed === true ? 0 : 1,
      output,
      summary,
      verifyDiagnostics,
    };
  } catch (error) {
    const state = readAuthoritativeRunStateR2({
      outputRoot,
      runId: null,
    });
    const output = {
      allowed: false,
      error: error.message,
      v8BinariesExist:
        existsFn(path.resolve(root, 'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe')) ||
        existsFn(path.resolve(root, 'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe')),
      r2LedgerExists: state.ledgerExists,
    };
    logFn(JSON.stringify(output));
    return {
      exitCode: 2,
      output,
      partialSummary: error.partialSummary ?? null,
    };
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const args = process.argv.slice(2);
  const heap = process.execArgv.find((a) => a.startsWith('--max-old-space-size='));
  if (!heap || Number(heap.split('=')[1]) > 192) {
    const child = spawnSync(
      process.execPath,
      ['--max-old-space-size=192', fileURLToPath(import.meta.url), ...args],
      { env: scrubEnv(process.env), stdio: 'inherit', windowsHide: true },
    );
    process.exit(child.status ?? 2);
  }
  const res = await executeStageBV8CliR2({ argv: args });
  process.exitCode = res.exitCode;
}
