import fs from 'node:fs';
import path from 'node:path';
import { repository, workspace } from './protocol.mjs';
import { TIMING_R2_SHA, authorizationR2, ensureR2, hashR2, makePlansR2, packetR2 } from './timing-r2-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';

const SHA64 = /^[a-f0-9]{64}$/;
export const RUN_ID_R2_RE = /^timing-r2-[a-z0-9-]{1,50}$/;
export const R2_LEDGER_FILENAME = 'timing-feasibility-r2-attempt-consumed.json';

const FORBIDDEN_R1_PROPOSAL_SHA = 'd8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a';
const FORBIDDEN_V2_BROKER_SHA = '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f';

export const BROKER_V3_SRC_REL = 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs';
export const BROKER_V3_BIN_REL = 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe';
export const POWER_HELPER_SRC_REL = 'calibration/region-lab/native/timing-r2-win32-power-status.cs';
export const POWER_HELPER_BIN_REL = 'calibration/region-lab/native/timing-r2-win32-power-status.exe';

export function readAuthoritativeRunStateR2({
  outputRoot = path.join(workspace, 'timing-feasibility-runs'),
  runId = null,
} = {}) {
  const ledgerFile = path.join(outputRoot, R2_LEDGER_FILENAME);
  const ledgerExists = fs.existsSync(ledgerFile);
  let ledger = null;
  let ledgerReadable = false;
  if (ledgerExists) {
    try {
      ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
      ledgerReadable = Boolean(ledger && typeof ledger === 'object');
    } catch {
      ledgerReadable = false;
    }
  }
  const runDir =
    typeof runId === 'string' && RUN_ID_R2_RE.test(runId)
      ? path.join(outputRoot, runId)
      : null;
  const runDirExists = Boolean(runDir && fs.existsSync(runDir));
  const ledgerRunId = typeof ledger?.runId === 'string' ? ledger.runId : null;
  const priorAttemptConsumed = Boolean(
    ledgerExists && (!ledgerReadable || (runId && ledgerRunId !== runId)),
  );
  return {
    ledgerFile,
    ledgerExists,
    ledgerReadable,
    ledgerRunId,
    attemptConsumed: ledgerExists,
    priorAttemptConsumed,
    runDirectory: runDirExists ? runDir : null,
  };
}

/**
 * Verifies exact R2 Stage C receipt -> approved R2 package -> live source & frozen binary inventory ->
 * protocol/plans/limits -> run ID -> authoritative R2 ledger/directory bindings BEFORE any native
 * preflight or broker startup. Strictly rejects any reuse of consumed R1 artifacts.
 */
export function verifyApprovedTimingPackageR2({
  receipt,
  allowlist,
  sources,
  runId = null,
  requireRunId = false,
  allowActiveRunLedger = false,
  root = repository,
  outputRoot = path.join(workspace, 'timing-feasibility-runs'),
} = {}) {
  ensureR2(receipt?.proposalSha256 !== FORBIDDEN_R1_PROPOSAL_SHA, 'R1_RECEIPT_REUSE_FORBIDDEN');
  authorizationR2(receipt, { stage: 'stageC' });

  ensureR2(
    typeof receipt.packageFile === 'string' &&
      receipt.packageFile.length > 0 &&
      !path.isAbsolute(receipt.packageFile) &&
      !receipt.packageFile.includes('..'),
    'APPROVED_PACKAGE_FILE',
  );
  const realRoot = path.resolve(root);
  const fullPackagePath = path.resolve(realRoot, receipt.packageFile);
  ensureR2(
    fullPackagePath.startsWith(realRoot + path.sep) && fs.existsSync(fullPackagePath),
    'APPROVED_PACKAGE_MISSING',
  );

  ensureR2(typeof receipt.packageSha256 === 'string' && SHA64.test(receipt.packageSha256), 'APPROVED_PACKAGE_SHA_SCHEMA');
  const actualPackageSha256 = fileHash(fullPackagePath);
  ensureR2(actualPackageSha256 === receipt.packageSha256, 'APPROVED_PACKAGE_SHA_MISMATCH');

  ensureR2(
    typeof receipt.finalSourceInventorySha256 === 'string' && SHA64.test(receipt.finalSourceInventorySha256),
    'APPROVED_INVENTORY_SHA_SCHEMA',
  );
  ensureR2(typeof receipt.approvedRunId === 'string' && RUN_ID_R2_RE.test(receipt.approvedRunId), 'APPROVED_RUN_ID_SCHEMA');
  ensureR2(
    typeof receipt.brokerV3BinarySha256 === 'string' &&
      SHA64.test(receipt.brokerV3BinarySha256) &&
      receipt.brokerV3BinarySha256 !== FORBIDDEN_V2_BROKER_SHA,
    'APPROVED_BROKER_V3_SHA_SCHEMA',
  );
  ensureR2(
    typeof receipt.powerHelperBinarySha256 === 'string' && SHA64.test(receipt.powerHelperBinarySha256),
    'APPROVED_POWER_HELPER_SHA_SCHEMA',
  );

  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(fullPackagePath, 'utf8'));
  } catch {
    ensureR2(false, 'APPROVED_PACKAGE_JSON');
  }
  ensureR2(
    pkg && typeof pkg === 'object' && pkg.format === 'stressforge-timing-r2-final-measurement-package',
    'APPROVED_PACKAGE_FORMAT',
  );
  ensureR2(pkg.proposedRunId === receipt.approvedRunId, 'APPROVED_PACKAGE_RUN_ID_MISMATCH');
  ensureR2(pkg.proposalSha256 === TIMING_R2_SHA, 'APPROVED_PACKAGE_PROTOCOL_MISMATCH');
  ensureR2(
    pkg.exclusiveConsumptionLedgerFile === `calibration/region-lab/timing-feasibility-runs/${R2_LEDGER_FILENAME}`,
    'APPROVED_PACKAGE_LEDGER_POLICY_MISMATCH',
  );

  // Verify live source & frozen binary inventory
  ensureR2(Array.isArray(allowlist) && allowlist.length > 0 && typeof sources === 'function', 'APPROVED_SOURCE_CONFIG');
  const liveSources = sources(realRoot);
  const pkgPins = pkg.finalSourcePins;
  ensureR2(pkgPins && typeof pkgPins === 'object' && !Array.isArray(pkgPins), 'APPROVED_PACKAGE_PINS_SCHEMA');
  ensureR2(
    pkg.finalSourcePinCount === allowlist.length && Object.keys(pkgPins).length === allowlist.length,
    'APPROVED_SOURCE_PIN_COUNT_MISMATCH',
  );
  for (const rel of allowlist) {
    ensureR2(
      typeof pkgPins[rel] === 'string' && SHA64.test(pkgPins[rel]) && pkgPins[rel] === liveSources[rel],
      'APPROVED_SOURCE_PIN_MISMATCH',
    );
  }
  const liveInventorySha256 = hashR2(liveSources);
  ensureR2(pkg.finalSourceInventorySha256 === liveInventorySha256, 'APPROVED_PACKAGE_INVENTORY_MISMATCH');
  ensureR2(receipt.finalSourceInventorySha256 === liveInventorySha256, 'APPROVED_RECEIPT_INVENTORY_MISMATCH');

  // Verify BOTH frozen R2 native binaries and sources are present and exact-matched
  for (const binRel of [BROKER_V3_BIN_REL, POWER_HELPER_BIN_REL, BROKER_V3_SRC_REL, POWER_HELPER_SRC_REL]) {
    ensureR2(typeof liveSources[binRel] === 'string' && SHA64.test(liveSources[binRel]), 'APPROVED_NATIVE_PIN_MISSING');
  }
  ensureR2(
    pkg.frozenNativeProvenance?.brokerV3Binary?.sha256 === liveSources[BROKER_V3_BIN_REL] &&
      receipt.brokerV3BinarySha256 === liveSources[BROKER_V3_BIN_REL],
    'APPROVED_BROKER_V3_BINARY_MISMATCH',
  );
  ensureR2(
    pkg.frozenNativeProvenance?.powerHelperBinary?.sha256 === liveSources[POWER_HELPER_BIN_REL] &&
      receipt.powerHelperBinarySha256 === liveSources[POWER_HELPER_BIN_REL],
    'APPROVED_POWER_HELPER_BINARY_MISMATCH',
  );
  ensureR2(
    pkg.frozenNativeProvenance?.brokerV3Source?.sha256 === liveSources[BROKER_V3_SRC_REL],
    'APPROVED_BROKER_V3_SOURCE_MISMATCH',
  );
  ensureR2(
    pkg.frozenNativeProvenance?.powerHelperSource?.sha256 === liveSources[POWER_HELPER_SRC_REL],
    'APPROVED_POWER_HELPER_SOURCE_MISMATCH',
  );

  // Verify exact R2 schedule (seed 9209, 9 plans) and unchanged limits
  const spec = packetR2();
  const plans = makePlansR2();
  const sched = pkg.unchangedSchedule;
  ensureR2(
    sched &&
      sched.seed === spec.workload.seed &&
      sched.seed !== 9103 &&
      sched.warmupMs === spec.workload.warmupMs &&
      sched.observationMs === spec.workload.observationMs &&
      sched.drainMs === spec.workload.drainMs &&
      sched.cooldownMs === spec.workload.cooldownMs &&
      sched.scheduledTotalMs === 151000 &&
      sched.cadenceMs === 1000 &&
      sched.freshnessLimitMs === 2000 &&
      Array.isArray(sched.plans) &&
      sched.plans.length === plans.length,
    'APPROVED_SCHEDULE_MISMATCH',
  );
  for (let i = 0; i < plans.length; i++) {
    const a = sched.plans[i];
    const b = plans[i];
    ensureR2(
      a &&
        a.position === b.cell.position &&
        a.cellId === b.cell.cellId &&
        a.mode === b.cell.mode &&
        a.rps === b.cell.rps &&
        a.seed === b.cell.seed &&
        a.planSha256 === b.sha256 &&
        a.scheduledRoots === b.roots.length,
      'APPROVED_PLAN_MISMATCH',
    );
  }
  ensureR2(hashR2(pkg.unchangedLimits) === hashR2(spec.limits), 'APPROVED_LIMITS_MISMATCH');

  if (requireRunId) {
    ensureR2(typeof runId === 'string' && runId === receipt.approvedRunId, 'APPROVED_RUN_ID_MISMATCH');
  } else if (runId !== null) {
    ensureR2(runId === receipt.approvedRunId, 'APPROVED_RUN_ID_MISMATCH');
  }

  const effectiveRunId = runId ?? receipt.approvedRunId;
  const state = readAuthoritativeRunStateR2({ outputRoot, runId: effectiveRunId });
  if (allowActiveRunLedger) {
    ensureR2(
      state.ledgerExists && state.ledgerRunId === effectiveRunId && !state.priorAttemptConsumed,
      'ATTEMPT_LEDGER_CONFLICT',
    );
  } else {
    ensureR2(!state.ledgerExists, 'ATTEMPT_ALREADY_CONSUMED');
    ensureR2(state.runDirectory === null, 'RUN_ALREADY_EXISTS');
  }

  return {
    packageFile: receipt.packageFile,
    packageSha256: actualPackageSha256,
    finalSourceInventorySha256: liveInventorySha256,
    approvedRunId: receipt.approvedRunId,
    brokerV3BinarySha256: receipt.brokerV3BinarySha256,
    powerHelperBinarySha256: receipt.powerHelperBinarySha256,
    sourceCount: allowlist.length,
    sources: liveSources,
  };
}
