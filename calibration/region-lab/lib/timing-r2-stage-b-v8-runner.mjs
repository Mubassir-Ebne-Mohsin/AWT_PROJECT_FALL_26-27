import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { authorizationR2, ensureR2 } from './timing-r2-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import {
  PINNED_CSC_SHA256,
  summarizeStageBSamplesR2,
  compareThresholdR2,
  evaluateStageBMarginR2,
  runStageBPhase1SequentialR2,
  runStageBPhase2DualSamplerR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
} from './timing-r2-stage-b-runner.mjs';

const SHA64 = /^[a-f0-9]{64}$/;

export {
  PINNED_CSC_SHA256,
  summarizeStageBSamplesR2,
  compareThresholdR2,
  evaluateStageBMarginR2,
  runStageBPhase1SequentialR2,
  runStageBPhase2DualSamplerR2,
  runStageBPhase3ControlledSuiteR2,
  runStageBValidationR2,
};

/**
 * Versioned Stage B V8 one-build & freeze wrapper.
 * - Preserves ALL frozen Stage B V7 runner code untouched while adding exact target-specific
 *   subsystem enforcement:
 *   - Build #1 (`build_power_status_helper_v2`): requires `/target:winexe` (zero console host)
 *   - Build #2 (`build_job_broker_v5`): requires `/target:exe` (console stdin/stdout JSON-lines pipe)
 * - Enforces exact Framework64 csc.exe SHA-256 (`PINNED_CSC_SHA256`), `/warnaserror+`, `/platform:x64`,
 *   `/optimize+`, `/debug-`, forbids `/deterministic`, preserves V1/V2 AND V7 frozen binaries byte-for-byte,
 *   refuses overwriting existing target binaries/provenance, and persists provenance before throwing.
 */
export function buildStageBV8BinariesR2({
  packet,
  packetSha256,
  receipt,
  root,
  spawnCompiler = (exe, args, opts) => spawnSync(exe, args, opts),
  hashFn = (fullPath) => fileHash(fullPath),
  existsFn = (fullPath) => fs.existsSync(fullPath),
  writeExclusiveFn = (fullPath, text) => {
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, text, { flag: 'wx' });
  },
  nowIso = () => new Date().toISOString(),
} = {}) {
  authorizationR2(receipt, { stage: 'stageB' });
  ensureR2(
    typeof packetSha256 === 'string' && SHA64.test(packetSha256) && receipt.stageBPacketSha256 === packetSha256,
    'STAGE_B_PACKET_RECEIPT_MISMATCH',
  );

  const spec = packet.buildAndFreezeSpec;
  const compiler = spec.compiler;
  ensureR2(compiler.sha256 === PINNED_CSC_SHA256, 'COMPILER_PIN_MISMATCH');
  ensureR2(existsFn(compiler.executable), 'COMPILER_MISSING');
  ensureR2(hashFn(compiler.executable) === PINNED_CSC_SHA256, 'COMPILER_SHA256_MISMATCH');
  ensureR2(compiler.requiredCommonFlags.includes('/warnaserror+'), 'COMPILER_WARNASERROR_REQUIRED');
  ensureR2(compiler.requiredCommonFlags.includes('/platform:x64'), 'COMPILER_X64_REQUIRED');
  ensureR2(!compiler.requiredCommonFlags.includes('/deterministic'), 'COMPILER_DETERMINISTIC_FORBIDDEN');

  const priorBinaries = packet.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries;
  const verifyPriorFrozen = () => {
    ensureR2(
      priorBinaries &&
        priorBinaries.brokerV1Binary &&
        priorBinaries.brokerV2Binary &&
        priorBinaries.v7PowerHelperBinary &&
        priorBinaries.v7BrokerV4Binary,
      'PRIOR_FROZEN_BINARIES_INCOMPLETE',
    );
    for (const ref of Object.values(priorBinaries)) {
      const full = path.resolve(root, ref.file);
      ensureR2(existsFn(full) && hashFn(full) === ref.sha256, 'PRIOR_FROZEN_BINARY_DRIFT');
    }
  };
  verifyPriorFrozen();

  const buildWatchdogMs = spec.oneBuildFreezePolicy.perTargetBuildWatchdogMs ?? 30000;
  const built = {};

  ensureR2(
    Array.isArray(spec.orderedBuildTargets) &&
      spec.orderedBuildTargets.length === 2 &&
      spec.orderedBuildTargets[0].id === 'build_power_status_helper_v2' &&
      spec.orderedBuildTargets[1].id === 'build_job_broker_v5',
    'STAGE_B_V8_BUILD_TARGETS_INVALID',
  );

  for (const target of spec.orderedBuildTargets) {
    ensureR2(!target.exactCommandArgs.includes('/deterministic'), 'TARGET_DETERMINISTIC_FORBIDDEN');
    ensureR2(target.exactCommandArgs.includes('/warnaserror+'), 'TARGET_WARNASERROR_REQUIRED');
    ensureR2(target.exactCommandArgs.includes('/platform:x64'), 'TARGET_X64_REQUIRED');
    if (target.id === 'build_power_status_helper_v2') {
      ensureR2(
        target.exactCommandArgs.includes('/target:winexe') && !target.exactCommandArgs.includes('/target:exe'),
        'HELPER_V2_WINEXE_TARGET_REQUIRED',
      );
    } else if (target.id === 'build_job_broker_v5') {
      ensureR2(
        target.exactCommandArgs.includes('/target:exe') && !target.exactCommandArgs.includes('/target:winexe'),
        'BROKER_V5_EXE_TARGET_REQUIRED',
      );
    }

    const srcFull = path.resolve(root, target.sourceFile);
    const outFull = path.resolve(root, target.outputBinaryFile);
    const provFull = path.resolve(root, target.exclusiveProvenanceFile);

    ensureR2(existsFn(srcFull), 'BUILD_SOURCE_MISSING_' + target.id);
    ensureR2(hashFn(srcFull) === target.sourceSha256, 'BUILD_SOURCE_SHA_MISMATCH_' + target.id);
    ensureR2(!existsFn(outFull), 'BUILD_TARGET_ALREADY_EXISTS_' + target.id);
    ensureR2(!existsFn(provFull), 'BUILD_PROVENANCE_ALREADY_EXISTS_' + target.id);

    const res = spawnCompiler(compiler.executable, target.exactCommandArgs, {
      cwd: root,
      encoding: 'utf8',
      timeout: buildWatchdogMs,
      windowsHide: true,
    });
    const stdout = res.stdout ?? '';
    const stderr = res.stderr ?? '';
    const statusOk = res.status === 0 && !res.error;
    const outputClean = stdout.length === 0 && stderr.length === 0;
    const binaryExistsAfter = existsFn(outFull);
    const sourceShaAfter = existsFn(srcFull) ? hashFn(srcFull) : null;
    const sourceStableAfter = sourceShaAfter === target.sourceSha256;
    const binarySha256 = binaryExistsAfter ? hashFn(outFull) : null;
    const failureCode = !statusOk
      ? 'BUILD_FAILED_' + target.id
      : !outputClean
        ? 'BUILD_OUTPUT_NOT_EMPTY_' + target.id
        : !binaryExistsAfter
          ? 'BUILD_OUTPUT_BINARY_MISSING_' + target.id
          : !sourceStableAfter
            ? 'BUILD_SOURCE_DRIFT_AFTER_COMPILE_' + target.id
            : null;

    const provenance = {
      kind: `timing-r2-stage-b-v8-${target.id}-provenance`,
      builtAt: nowIso(),
      stageBPacketSha256: packetSha256,
      buildPassed: failureCode === null,
      failureReason: failureCode,
      compiler: { executable: compiler.executable, version: compiler.version, sha256: compiler.sha256 },
      commandArgs: target.exactCommandArgs,
      source: {
        file: target.sourceFile,
        sha256: target.sourceSha256,
        sha256AfterCompile: sourceShaAfter,
        sourceStableAfterCompile: sourceStableAfter,
      },
      frozenBinary: {
        file: target.outputBinaryFile,
        exists: binaryExistsAfter,
        sha256: binarySha256,
        deterministicBinaryRebuilds: false,
        reproducibleSourceAndCommandProvenance: true,
      },
      buildOutput: {
        exitCode: res.status ?? null,
        signal: res.signal ?? null,
        error: res.error ? res.error.message ?? String(res.error) : null,
        stdout,
        stderr,
      },
    };
    writeExclusiveFn(provFull, `${JSON.stringify(provenance, null, 2)}\n`);

    ensureR2(statusOk, 'BUILD_FAILED_' + target.id);
    ensureR2(outputClean, 'BUILD_OUTPUT_NOT_EMPTY_' + target.id);
    ensureR2(binaryExistsAfter, 'BUILD_OUTPUT_BINARY_MISSING_' + target.id);
    ensureR2(sourceStableAfter, 'BUILD_SOURCE_DRIFT_AFTER_COMPILE_' + target.id);

    built[target.id] = {
      binaryFile: target.outputBinaryFile,
      binarySha256,
      provenanceFile: target.exclusiveProvenanceFile,
    };
  }

  verifyPriorFrozen();
  return {
    helperBinarySha256: built.build_power_status_helper_v2.binarySha256,
    brokerV5BinarySha256: built.build_job_broker_v5.binarySha256,
    targets: built,
  };
}
