import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scrubEnv, fileHash } from './lib/timing-r1-native-v3.mjs';
import { repository, workspace } from './lib/protocol.mjs';
import { authorizationR2, ensureR2, hashR2 } from './lib/timing-r2-core.mjs';
import {
  DEFAULT_BROKER_V3_EXE,
  DEFAULT_POWER_HELPER_EXE,
} from './lib/timing-r2-win32-broker-client-v3.mjs';
import {
  DEFAULT_BROKER_V4_EXE,
  Win32JobBrokerClientV4,
  createBrokerV4EmergencyExitVerifierR2,
} from './lib/timing-r2-win32-broker-client-v4.mjs';
import { readAuthoritativeRunStateR2 } from './lib/timing-r2-package-binding.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from './lib/timing-r2-harness.mjs';
import {
  PINNED_CSC_SHA256,
  buildStageBBinariesR2,
  runStageBPhase1SequentialR2,
  runStageBPhase2DualSamplerR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
} from './lib/timing-r2-stage-b-runner.mjs';
import {
  PHASE3_ORDERED_CHECK_SPECS_R2,
  PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2,
  PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2,
  buildStageBPhase3NativeChecksR2,
} from './lib/timing-r2-stage-b-fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHA64 = /^[a-f0-9]{64}$/;

/**
 * Verifies exact Stage B authorization, packet-to-receipt hash binding, compiler pin/flags,
 * complete transitive Stage B source-closure pins, and R2 consumption ledger absence BEFORE
 * any compilation or broker startup can occur.
 */
export function verifyStageBPackageAndSourcesR2({
  receipt,
  packetPath,
  root = repository,
  hashFn = (fullPath) => fileHash(fullPath),
  existsFn = (fullPath) => fs.existsSync(fullPath),
  readFileFn = (fullPath) => fs.readFileSync(fullPath, 'utf8'),
  verifyImportClosureFn = (allowlist, r) => verifyLocalImportClosureR2(allowlist, r),
} = {}) {
  authorizationR2(receipt, { stage: 'stageB' });

  const packetFull = path.resolve(root, packetPath);
  ensureR2(existsFn(packetFull), 'STAGE_B_PACKET_MISSING');
  const packetSha256 = hashFn(packetFull);
  ensureR2(
    typeof receipt.stageBPacketSha256 === 'string' &&
      SHA64.test(receipt.stageBPacketSha256) &&
      receipt.stageBPacketSha256 === packetSha256,
    'STAGE_B_PACKET_RECEIPT_MISMATCH',
  );

  const packet = JSON.parse(readFileFn(packetFull));
  ensureR2(packet && typeof packet === 'object', 'STAGE_B_PACKET_INVALID');
  ensureR2(
    packet.authorization?.stageCPhysicalCampaignAuthorized === false &&
      packet.authorization?.r2ConsumptionLedgerMustRemainAbsent === true,
    'STAGE_B_PACKET_SCOPE_VIOLATION',
  );

  const compiler = packet.buildAndFreezeSpec?.compiler;
  ensureR2(
    compiler &&
      compiler.sha256 === PINNED_CSC_SHA256 &&
      Array.isArray(compiler.requiredFlags) &&
      compiler.requiredFlags.includes('/warnaserror+') &&
      !compiler.requiredFlags.includes('/deterministic'),
    'STAGE_B_COMPILER_CONTRACT_INVALID',
  );

  const pins = packet.pinnedStageBExecutableHarness?.stageBSourceClosurePins;
  const expectedInventorySha = packet.pinnedStageBExecutableHarness?.stageBSourceClosureInventorySha256;
  ensureR2(
    pins && typeof pins === 'object' && !Array.isArray(pins) && typeof expectedInventorySha === 'string' && SHA64.test(expectedInventorySha),
    'STAGE_B_SOURCE_CLOSURE_PINS_MISSING',
  );

  const pinKeys = Object.keys(pins);
  for (const requiredRel of TIMING_SOURCE_ALLOWLIST_STAGE_B_R2) {
    ensureR2(Object.prototype.hasOwnProperty.call(pins, requiredRel), 'STAGE_B_REQUIRED_SOURCE_UNPINNED_' + requiredRel);
  }
  const closure = verifyImportClosureFn(pinKeys, root);
  ensureR2(closure?.verified === true && Array.isArray(closure.missing) && closure.missing.length === 0, 'STAGE_B_IMPORT_CLOSURE_INCOMPLETE');

  const livePins = {};
  for (const rel of pinKeys) {
    const expectedSha = pins[rel];
    ensureR2(typeof expectedSha === 'string' && SHA64.test(expectedSha), 'STAGE_B_SOURCE_PIN_MALFORMED_' + rel);
    const full = path.resolve(root, rel);
    ensureR2(existsFn(full), 'STAGE_B_PINNED_SOURCE_MISSING_' + rel);
    const actualSha = hashFn(full);
    ensureR2(actualSha === expectedSha, 'STAGE_B_PINNED_SOURCE_HASH_MISMATCH_' + rel);
    livePins[rel] = actualSha;
  }
  const actualInventorySha = hashR2(livePins);
  ensureR2(actualInventorySha === expectedInventorySha, 'STAGE_B_SOURCE_CLOSURE_INVENTORY_HASH_MISMATCH');

  const r2LedgerPath = path.resolve(
    root,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  );
  ensureR2(!existsFn(r2LedgerPath), 'STAGE_B_R2_LEDGER_MUST_BE_ABSENT');

  const phase3Spec = packet.isolatedNativeValidationPlan?.orderedPhases?.[2];
  ensureR2(
    phase3Spec &&
      phase3Spec.phase === 3 &&
      phase3Spec.totalExpectedChildLaunches === PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2 &&
      phase3Spec.totalExpectedPreLaunchRejectedRpcs === PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2 &&
      Array.isArray(phase3Spec.orderedChecks) &&
      phase3Spec.orderedChecks.length === PHASE3_ORDERED_CHECK_SPECS_R2.length,
    'STAGE_B_PHASE3_SPEC_INVALID',
  );

  return {
    packet,
    packetFull,
    packetSha256,
    livePins,
    sourceClosureInventorySha256: actualInventorySha,
    closureCount: closure.closureCount,
  };
}

/**
 * Executable Stage B CLI entry function.
 * Routes `--build-and-validate <stage-b-packet-path>` through exact Stage B authorization,
 * packet/source-closure pin verification, Builds #1 & #2 freeze, and Phases 1-3 isolated native
 * validation (strictly never Stage C 9-cell measurements or R2 consumption ledger creation).
 */
export async function executeStageBCliR2({
  argv = process.argv.slice(2),
  root = repository,
  outputRoot = path.join(workspace, 'timing-feasibility-runs'),
  readReceipt = () => JSON.parse(fs.readFileSync(path.join(here, 'approval.timing-feasibility-r2.json'), 'utf8')),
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
        'Timing-r2 Stage B CLI (deferred until explicit owner Stage B authorization): --build-and-validate <stage-b-packet-path>. Never executes Stage C 9-cell measurements or creates timing-feasibility-r2-attempt-consumed.json.';
      logFn(msg);
      return { exitCode: 0, help: true, message: msg };
    }

    ensureR2(argv.length === 2 && argv[0] === '--build-and-validate', 'STAGE_B_UNSUPPORTED_CLI_ARGS');

    const receipt = readReceipt();
    const verified = verifyStageBPackageAndSourcesR2({
      receipt,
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

    const resolveBrokerFactory = (buildResult) => {
      if (typeof createBrokerClient === 'function') {
        return (opts) => createBrokerClient({ ...opts, receipt: opts?.receipt ?? receipt, buildResult });
      }
      return ({ mode, receipt: r, expectedHelperBinarySha256 }) =>
        new Win32JobBrokerClientV4({
          receipt: r ?? receipt,
          mode,
          expectedBrokerBinarySha256: buildResult.brokerV4BinarySha256 ?? buildResult.brokerV3BinarySha256,
          expectedHelperBinarySha256: expectedHelperBinarySha256 ?? buildResult.helperBinarySha256,
          now,
          timeOrigin,
          setTimer,
          clearTimer,
        });
    };

    const resolvedEmergencyVerifier =
      verifyOwnedEmergencyExit === undefined ? createBrokerV4EmergencyExitVerifierR2() : verifyOwnedEmergencyExit;

    const summary = await runStageBValidationR2({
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
        buildStageBBinariesR2({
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

    const output = {
      allowed: true,
      classification: summary.decision?.classification ?? 'FAILED_NO_GO',
      passed: summary.decision?.passed === true,
      stageBPacketSha256: packetSha256,
      sourceClosureInventorySha256: verified.sourceClosureInventorySha256,
      r2LedgerAbsentVerified: summary.r2LedgerAbsentVerified,
      stageCAuthorized: false,
      stage8Complete: false,
      exclusiveSummaryFile: packet.hostGatesAndResourceBudgets.exclusiveSummaryFile,
    };
    logFn(JSON.stringify(output));
    return {
      exitCode: summary.decision?.passed === true ? 0 : 1,
      output,
      summary,
    };
  } catch (error) {
    const state = readAuthoritativeRunStateR2({
      outputRoot,
      runId: null,
    });
    const output = {
      allowed: false,
      error: error.message,
      binariesExist:
        existsFn(DEFAULT_BROKER_V4_EXE) ||
        existsFn(DEFAULT_BROKER_V3_EXE) ||
        existsFn(DEFAULT_POWER_HELPER_EXE),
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
  const res = await executeStageBCliR2({ argv: args });
  process.exitCode = res.exitCode;
}
