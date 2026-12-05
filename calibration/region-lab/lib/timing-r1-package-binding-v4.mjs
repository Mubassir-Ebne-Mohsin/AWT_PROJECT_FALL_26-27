import fs from 'node:fs';
import path from 'node:path';
import { repository, workspace } from './protocol.mjs';
import { TIMING_SHA, authorization, ensure, hash, makePlans, packet } from './timing-r1-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import { readAuthoritativeRunState } from './timing-r1-campaign-v3.mjs';
import { assertWin32ContainmentV4Approval } from './timing-r1-win32-broker-adapter-v2.mjs';

const SHA64 = /^[a-f0-9]{64}$/;
const RUN_ID_RE = /^timing-r1-[a-z0-9-]{1,50}$/;
const CONTAINMENT_RECEIPT_REL = 'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json';
const BROKER_BIN_REL = 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe';
const BROKER_SRC_REL = 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs';
const BROKER_PROV_REL = 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json';

/**
 * Verifies exact receipt -> approved package -> live source inventory -> protocol/plans/broker ->
 * run ID -> authoritative ledger/directory bindings BEFORE any native preflight or broker startup.
 */
export function verifyApprovedTimingPackageV4({
  receipt,
  containmentReceipt,
  allowlist,
  sources,
  runId = null,
  requireRunId = false,
  allowActiveRunLedger = false,
  root = repository,
  outputRoot = path.join(workspace, 'timing-feasibility-runs'),
} = {}) {
  authorization(receipt, { physical: true });
  assertWin32ContainmentV4Approval(containmentReceipt, { mode: 'power-query' });

  ensure(
    typeof receipt.packageFile === 'string' &&
      receipt.packageFile.length > 0 &&
      !path.isAbsolute(receipt.packageFile) &&
      !receipt.packageFile.includes('..'),
    'APPROVED_PACKAGE_FILE',
  );
  const realRoot = path.resolve(root);
  const fullPackagePath = path.resolve(realRoot, receipt.packageFile);
  ensure(fullPackagePath.startsWith(realRoot + path.sep) && fs.existsSync(fullPackagePath), 'APPROVED_PACKAGE_MISSING');

  ensure(typeof receipt.packageSha256 === 'string' && SHA64.test(receipt.packageSha256), 'APPROVED_PACKAGE_SHA_SCHEMA');
  const actualPackageSha256 = fileHash(fullPackagePath);
  ensure(actualPackageSha256 === receipt.packageSha256, 'APPROVED_PACKAGE_SHA_MISMATCH');

  ensure(
    typeof receipt.finalSourceInventorySha256 === 'string' && SHA64.test(receipt.finalSourceInventorySha256),
    'APPROVED_INVENTORY_SHA_SCHEMA',
  );
  ensure(typeof receipt.approvedRunId === 'string' && RUN_ID_RE.test(receipt.approvedRunId), 'APPROVED_RUN_ID_SCHEMA');
  ensure(receipt.containmentProposalSha256 === containmentReceipt.proposalSha256, 'APPROVED_CONTAINMENT_SHA_MISMATCH');

  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(fullPackagePath, 'utf8'));
  } catch {
    ensure(false, 'APPROVED_PACKAGE_JSON');
  }
  ensure(
    pkg && typeof pkg === 'object' && pkg.format === 'stressforge-timing-r1-v4-final-measurement-package',
    'APPROVED_PACKAGE_FORMAT',
  );
  ensure(pkg.proposedRunId === receipt.approvedRunId, 'APPROVED_PACKAGE_RUN_ID_MISMATCH');
  ensure(pkg.protocolAndContainmentPins?.timingProtocol?.sha256 === TIMING_SHA, 'APPROVED_PACKAGE_PROTOCOL_MISMATCH');
  ensure(
    pkg.protocolAndContainmentPins?.containmentAddendumV4?.sha256 === containmentReceipt.proposalSha256,
    'APPROVED_PACKAGE_CONTAINMENT_MISMATCH',
  );
  ensure(
    pkg.protocolAndContainmentPins?.containmentV4ApprovalReceipt?.proposalSha256 === containmentReceipt.proposalSha256,
    'APPROVED_PACKAGE_CONTAINMENT_RECEIPT_MISMATCH',
  );
  ensure(
    pkg.protocolAndContainmentPins?.containmentV4ApprovalReceipt?.sha256 === fileHash(path.join(realRoot, CONTAINMENT_RECEIPT_REL)),
    'APPROVED_PACKAGE_CONTAINMENT_RECEIPT_SHA_MISMATCH',
  );

  ensure(Array.isArray(allowlist) && allowlist.length > 0 && typeof sources === 'function', 'APPROVED_SOURCE_CONFIG');
  const liveSources = sources(realRoot);
  const pkgPins = pkg.finalSourcePins;
  ensure(pkgPins && typeof pkgPins === 'object' && !Array.isArray(pkgPins), 'APPROVED_PACKAGE_PINS_SCHEMA');
  ensure(
    pkg.finalSourcePinCount === allowlist.length && Object.keys(pkgPins).length === allowlist.length,
    'APPROVED_SOURCE_PIN_COUNT_MISMATCH',
  );
  for (const rel of allowlist) {
    ensure(
      typeof pkgPins[rel] === 'string' && SHA64.test(pkgPins[rel]) && pkgPins[rel] === liveSources[rel],
      'APPROVED_SOURCE_PIN_MISMATCH',
    );
  }
  const liveInventorySha256 = hash(liveSources);
  ensure(pkg.finalSourceInventorySha256 === liveInventorySha256, 'APPROVED_PACKAGE_INVENTORY_MISMATCH');
  ensure(receipt.finalSourceInventorySha256 === liveInventorySha256, 'APPROVED_RECEIPT_INVENTORY_MISMATCH');

  ensure(
    pkg.frozenBrokerAndRuntimeProvenance?.brokerBinary?.sha256 === liveSources[BROKER_BIN_REL],
    'APPROVED_BROKER_BINARY_MISMATCH',
  );
  ensure(
    pkg.frozenBrokerAndRuntimeProvenance?.brokerSource?.sha256 === liveSources[BROKER_SRC_REL],
    'APPROVED_BROKER_SOURCE_MISMATCH',
  );
  ensure(
    pkg.frozenBrokerAndRuntimeProvenance?.buildProvenance?.sha256 === liveSources[BROKER_PROV_REL],
    'APPROVED_BROKER_PROVENANCE_MISMATCH',
  );

  const spec = packet();
  const plans = makePlans();
  const sched = pkg.unchangedSchedule;
  ensure(
    sched &&
      sched.seed === spec.workload.seed &&
      sched.warmupMs === spec.workload.warmupMs &&
      sched.observationMs === spec.workload.observationMs &&
      sched.drainMs === spec.workload.drainMs &&
      sched.cooldownMs === spec.workload.cooldownMs &&
      sched.scheduledTotalMs === 151000 &&
      Array.isArray(sched.plans) &&
      sched.plans.length === plans.length,
    'APPROVED_SCHEDULE_MISMATCH',
  );
  for (let i = 0; i < plans.length; i++) {
    const a = sched.plans[i];
    const b = plans[i];
    ensure(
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
  ensure(hash(pkg.unchangedLimits) === hash(spec.limits), 'APPROVED_LIMITS_MISMATCH');
  ensure(hash(pkg.unchangedAnalysis) === hash(spec.analysis), 'APPROVED_ANALYSIS_MISMATCH');

  if (requireRunId) {
    ensure(typeof runId === 'string' && runId === receipt.approvedRunId, 'APPROVED_RUN_ID_MISMATCH');
  } else if (runId !== null) {
    ensure(runId === receipt.approvedRunId, 'APPROVED_RUN_ID_MISMATCH');
  }

  const effectiveRunId = runId ?? receipt.approvedRunId;
  const state = readAuthoritativeRunState({ outputRoot, runId: effectiveRunId });
  if (allowActiveRunLedger) {
    ensure(state.ledgerExists && state.ledgerRunId === effectiveRunId && !state.priorAttemptConsumed, 'ATTEMPT_LEDGER_CONFLICT');
  } else {
    ensure(!state.ledgerExists, 'ATTEMPT_ALREADY_CONSUMED');
    ensure(state.runDirectory === null, 'RUN_ALREADY_EXISTS');
  }

  return {
    packageFile: receipt.packageFile,
    packageSha256: actualPackageSha256,
    finalSourceInventorySha256: liveInventorySha256,
    approvedRunId: receipt.approvedRunId,
    containmentProposalSha256: containmentReceipt.proposalSha256,
    sourceCount: allowlist.length,
    sources: liveSources,
  };
}
