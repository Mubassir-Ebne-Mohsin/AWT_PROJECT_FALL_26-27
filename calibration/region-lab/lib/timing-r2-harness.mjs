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
  'calibration/region-lab/lib/collector.mjs',
  'calibration/region-lab/lib/v3-method.mjs',
  'calibration/region-lab/lib/empirical-fit.mjs',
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

/**
 * Explicit Stage B source-only allowlist extending Stage A with the full Stage B broker V3
 * transport, build wrapper, isolated-native validation runner, Phase 3 native fixture adapters,
 * wired Stage B CLI, and all Stage B synthetic test suites (complete local ESM import closure
 * verified by verifyLocalImportClosureR2).
 */
export const TIMING_SOURCE_ALLOWLIST_STAGE_B_R2 = Object.freeze([
  ...TIMING_SOURCE_ALLOWLIST_STAGE_A_R2,
  'calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs',
  'calibration/region-lab/timing-feasibility-r2-stage-b.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs',
]);

/**
 * Independently computes the complete recursive local ESM import closure (both static
 * import/export-from and dynamic import() specifiers) starting from all .mjs/.js files in entries.
 */
export function computeLocalImportClosureR2(entries, root = repository) {
  const realRoot = path.resolve(root);
  const visited = new Set();
  const queue = entries.filter((rel) => rel.endsWith('.mjs') || rel.endsWith('.js'));
  const staticImportRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  const dynamicImportRe = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

  while (queue.length > 0) {
    const rel = queue.shift().replace(/\\/g, '/');
    if (visited.has(rel)) continue;
    const full = path.resolve(realRoot, rel);
    ensureR2(full.startsWith(realRoot + path.sep) && fs.existsSync(full), 'IMPORT_CLOSURE_FILE_MISSING_' + rel);
    visited.add(rel);
    const src = fs.readFileSync(full, 'utf8');
    for (const re of [staticImportRe, dynamicImportRe]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(src))) {
        const target = path.relative(realRoot, path.resolve(path.dirname(full), match[1])).replace(/\\/g, '/');
        if (!visited.has(target)) queue.push(target);
      }
    }
  }
  return [...visited].sort();
}

export function verifyLocalImportClosureR2(allowlist = TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, root = repository) {
  const allowSet = new Set(allowlist.map((x) => x.replace(/\\/g, '/')));
  const closure = computeLocalImportClosureR2(allowlist, root);
  const missing = closure.filter((rel) => !allowSet.has(rel));
  ensureR2(missing.length === 0, 'IMPORT_CLOSURE_INCOMPLETE:' + missing.join(','));
  return { verified: true, closureCount: closure.length, closure, missing };
}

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
