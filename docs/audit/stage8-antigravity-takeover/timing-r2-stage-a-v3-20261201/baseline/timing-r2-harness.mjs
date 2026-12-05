import fs from 'node:fs';
import path from 'node:path';
import { repository, workspace } from './protocol.mjs';
import { ensureR2 } from './timing-r2-core.mjs';
import { assertRunRootInsideWorkspace, fileHash } from './timing-r1-native-v3.mjs';
import {
  BROKER_V3_BIN_REL,
  BROKER_V3_SRC_REL,
  POWER_HELPER_BIN_REL,
  POWER_HELPER_SRC_REL,
  verifyApprovedTimingPackageR2,
} from './timing-r2-package-binding.mjs';

/**
 * Explicit Stage A static source allowlist for timing-feasibility-r2, including full
 * transitive local ESM dependencies of all Stage A R2 modules.
 * Stage A source-only inventory (NOT complete Stage C physical-runtime provenance, which
 * awaits Stage B frozen binaries/provenance and Stage C integrated worker/collector runtime).
 */
export const TIMING_SOURCE_ALLOWLIST_STAGE_A_R2 = Object.freeze([
  'calibration/region-lab/timing-feasibility-r2.proposed.json',
  'calibration/region-lab/timing-feasibility-r1.proposed.json',
  'calibration/region-lab/timing-feasibility-r2.mjs',
  'calibration/region-lab/lib/protocol.mjs',
  'calibration/region-lab/lib/timing-r1-core.mjs',
  'calibration/region-lab/lib/timing-r1-timers.mjs',
  'calibration/region-lab/lib/timing-r1-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r1-native-v3.mjs',
  'calibration/region-lab/lib/timing-r2-core.mjs',
  'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r2-package-binding.mjs',
  'calibration/region-lab/lib/timing-r2-harness.mjs',
  BROKER_V3_SRC_REL,
  POWER_HELPER_SRC_REL,
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
]);

export const TIMING_STAGE_B_FROZEN_BINARIES_R2 = Object.freeze([
  BROKER_V3_BIN_REL,
  POWER_HELPER_BIN_REL,
]);

export function timingSourcesStageAR2(root = repository) {
  const out = {};
  for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_A_R2) {
    const full = path.join(root, rel);
    ensureR2(fs.existsSync(full), 'SOURCE_MISSING_' + rel);
    out[rel] = fileHash(full);
  }
  return out;
}

export function timingSourcesWithBinariesR2(root = repository, extraPins = []) {
  const list = [...TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, ...TIMING_STAGE_B_FROZEN_BINARIES_R2, ...extraPins];
  const out = {};
  for (const rel of list) {
    const full = path.join(root, rel);
    ensureR2(fs.existsSync(full), 'SOURCE_OR_BINARY_MISSING_' + rel);
    out[rel] = fileHash(full);
  }
  return out;
}

export function buildBrokerV3CliArgsR2({ mode = 'power-status-v2', helperBinarySha256 } = {}) {
  ensureR2(mode === 'power-status-v2' || mode === 'controlled-self-test-v2', 'BROKER_V3_MODE');
  ensureR2(typeof helperBinarySha256 === 'string' && /^[a-f0-9]{64}$/.test(helperBinarySha256), 'BROKER_V3_HELPER_SHA');
  return [`--mode=${mode}`, `--helper-sha256=${helperBinarySha256}`];
}

/**
 * Pre-native guarded entry point for R2 physical preflight.
 * Verifies exact Stage C package/receipt/source/frozen-binary/runId/ledger bindings BEFORE
 * any native broker startup callback is ever invoked.
 */
export async function physicalPreflightR2(
  receipt,
  {
    runId = null,
    allowActiveRunLedger = false,
    root = repository,
    outputRoot = path.join(workspace, 'timing-feasibility-runs'),
    allowlist = [...TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, ...TIMING_STAGE_B_FROZEN_BINARIES_R2],
    sources = (r) => timingSourcesWithBinariesR2(r),
    onStartBroker = null,
  } = {},
) {
  const binding = verifyApprovedTimingPackageR2({
    receipt,
    allowlist,
    sources,
    runId,
    requireRunId: false,
    allowActiveRunLedger,
    root,
    outputRoot,
  });
  assertRunRootInsideWorkspace(outputRoot, root === repository ? workspace : root);
  if (typeof onStartBroker === 'function') {
    const cliArgs = buildBrokerV3CliArgsR2({
      mode: 'power-status-v2',
      helperBinarySha256: binding.powerHelperBinarySha256,
    });
    return onStartBroker({ binding, cliArgs });
  }
  ensureR2(false, 'STAGE_B_NATIVE_RUNTIME_NOT_YET_AUTHORIZED');
}

/**
 * Pre-native guarded entry point for R2 physical 9-cell campaign.
 * Verifies exact Stage C bindings BEFORE any native broker or worker startup.
 */
export async function runTimingCampaignR2({
  runId,
  receipt,
  root = repository,
  outputRoot = path.join(workspace, 'timing-feasibility-runs'),
  allowlist = [...TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, ...TIMING_STAGE_B_FROZEN_BINARIES_R2],
  sources = (r) => timingSourcesWithBinariesR2(r),
  onStartBroker = null,
} = {}) {
  const binding = verifyApprovedTimingPackageR2({
    receipt,
    allowlist,
    sources,
    runId,
    requireRunId: true,
    allowActiveRunLedger: false,
    root,
    outputRoot,
  });
  assertRunRootInsideWorkspace(outputRoot, root === repository ? workspace : root);
  if (typeof onStartBroker === 'function') {
    const cliArgs = buildBrokerV3CliArgsR2({
      mode: 'power-status-v2',
      helperBinarySha256: binding.powerHelperBinarySha256,
    });
    return onStartBroker({ binding, cliArgs });
  }
  ensureR2(false, 'STAGE_B_NATIVE_RUNTIME_NOT_YET_AUTHORIZED');
}
