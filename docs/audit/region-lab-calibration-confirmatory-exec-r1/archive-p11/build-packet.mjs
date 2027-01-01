import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AUTHORITATIVE_COMMIT_POINT,
  COLLECTION_PIN_CONTRACT_VERSION,
  CONFIRMATORY_DESIGN_SHA256,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  R2_RULES_SHA256,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  canonical,
  check,
  loadAndVerifyConfirmatoryDesign,
  sha256File,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/planner.mjs';
import { assessConfirmatoryStorageFeasibility } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs';
import { estimateStandaloneWorkflow } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const { design, designSha256 } = loadAndVerifyConfirmatoryDesign(ROOT);
check(designSha256 === CONFIRMATORY_DESIGN_SHA256, 'DESIGN_SHA_MISMATCH');

const physicalPlan = buildConfirmatoryPhysicalPlan(design);
const offlinePlan = buildConfirmatoryOfflinePlan(design);
const storageFeasibility = assessConfirmatoryStorageFeasibility(design);
const workflowEstimate = estimateStandaloneWorkflow();

const PIN_PATHS = [
  'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/design-checks.json',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/mutations.json',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/repro-v2-three-verifier-gaps.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p1-runner-defects.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p2-defects.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p3-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p4-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p5-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p6-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p6-blockers-full.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p7-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p8-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p9-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p10-blockers.json',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/fault-matrix.mjs',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/fault-matrix.json',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/planner.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/pooled-fit.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/evaluator.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1/confirmatory.test.mjs',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs',
  // Complete transitive runtime dependency closure
  'calibration/region-lab/pilots/service-variability-r2/contract.mjs',
  'calibration/region-lab/pilots/service-variability-r2/plan.mjs',
  'calibration/region-lab/pilots/service-variability-r2/collector.mjs',
  'calibration/region-lab/pilots/service-variability-r2/analysis.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/analysis.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/fs-store.mjs',
  'calibration/region-lab/pilots/service-variability-diagnostics-r1/uncertainty.mjs',
];

const pinnedFiles = PIN_PATHS.map(rel => {
  const full = path.resolve(ROOT, rel);
  check(fs.existsSync(full), `PIN_FILE_MISSING:${rel}`);
  return { path: rel, sha256: sha256File(full) };
});

const packet = canonical({
  format: 'RL_SV_CONFIRMATORY_EXEC_PACKET_R1',
  version: CONFIRMATORY_VERSION,
  packetId: 'rl-sv-confirmatory-r1-p11',
  packetStatus: 'BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING',
  authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
  collectionPinContractRequired: COLLECTION_PIN_CONTRACT_VERSION,
  blockerReason: storageFeasibility.status,
  createdAt: new Date().toISOString(),
  registered: false,
  designSha256,
  rulesSha256: R2_RULES_SHA256,
  qualifiedV6DllSha256: QUALIFIED_V6_DLL_SHA256,
  registeredPrimarySeeds: REGISTERED_PRIMARY_SEEDS,
  registeredDiagnosticSeedsCount: REGISTERED_DIAGNOSTIC_SEEDS.length,
  limits: CONFIRMATORY_LIMITS,
  optionCSchemaBounds: OPTION_C_SCHEMA_BOUNDS,
  physicalPlanSummary: {
    totalUnits: physicalPlan.totalUnits,
    fitUnits: physicalPlan.fitUnits.length,
    heldoutUnits: physicalPlan.heldoutUnits.length,
    totalPlannedWorkMs: physicalPlan.totalPlannedWorkMs,
    planHash: physicalPlan.planHash,
  },
  offlinePlanSummary: {
    totalUniqueRecords: offlinePlan.totalUniqueRecords,
    primaryConfirmatoryRecords: offlinePlan.primaryConfirmatoryRecords,
    panel15SeedRecords: offlinePlan.panel15SeedRecords,
    ablationExtraRecords: offlinePlan.ablationExtraRecords,
    logicalBatches: offlinePlan.batches.length,
    planHash: offlinePlan.planHash,
  },
  storageFeasibility,
  workflowEstimate,
  pinnedFiles,
  authorization: {
    authorized: false,
    attemptsAuthorized: 0,
    authorizedPhysicalCaptures: 0,
    authorizedProbes: 0,
    authorizedOfflinePredictions: 0,
    optionCStoragePolicyApproved: false,
    nativeCompilationAuthorized: false,
    nativeLoadingAuthorized: false,
    gateChangesAuthorized: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    automaticRetry: false,
  },
});

const packetPath = path.join(HERE, 'packet.json');
fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', 'utf8');
const packetSha256 = sha256File(packetPath);

const approvalReceipt = canonical({
  format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
  packetId: packet.packetId,
  packetSha256,
  packetStatus: packet.packetStatus,
  authorized: false,
  authorizedBatches: [],
  attemptsAuthorized: 0,
  authorizedPhysicalCaptures: 0,
  authorizedProbes: 0,
  authorizedOfflinePredictions: 0,
  optionCStoragePolicyApproved: false,
  automaticRetry: false,
  gateChangesAuthorized: false,
  releasePromotionAuthorized: false,
  productionPromotionAuthorized: false,
  authorizedBy: null,
  authorizedAt: null,
  statement: `INACTIVE & BLOCKED — P11 fixes both P10 independent-review blockers architecturally: (1) positive-only continuation proof at ${AUTHORITATIVE_COMMIT_POINT} (observer-ack.json sets eligibleForContinuation: false; only an atomically renamed continuation-grant.json published AFTER disk verification & study integrity checks authorizes continuation, bound via priorContinuationGrantSha256; transient ENOENT on finalization-conflict.json or complete conflict deletion still fails closed with PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK; ambiguous post-grant-rename errors retain study.lock.json and throw UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE; getInvocationMetadataBytes uses statIfPresent) and (2) durable write-ahead raw storage reservations (storage-reservations/<safe>.raw-reservation.json written RAW_ACTIVE before opening raw stdout, retained across close/faults/ENOSPC, direct-probe fallback from captures/ & tmp-stdout/, Map-based sumDirBytesTracked, getUncertainRawReservedBytes returning persisted+in-memory floor, getEffectiveChargedBytes wired into admitFittingPhaseStorage, verifyAndAdmitRemainingStudyStorage & runner admission, and unlinked only after clean verified disposal) under unchanged 64 MiB cap (${storageFeasibility.exactExecutionOrderScenarios['25/25'].peakMiB} MiB peak at 25/25 ms, ${storageFeasibility.exactExecutionOrderScenarios['22/22'].peakMiB} MiB at 22/22 ms, ${storageFeasibility.exactExecutionOrderScenarios['20/20'].peakMiB} MiB at 20/20 ms, ${storageFeasibility.exactExecutionOrderScenarios['15/15'].peakMiB} MiB infeasible at 15/15 ms; 0 B steady-state delta vs P10; all 5 admitted worst-case failure-path peaks <= 64 MiB), pending Option C owner sign-off, offline-record size qualification, live V6 launcher + qualified native Win32 FILE_SHARE_READ pin + live parent observer wiring, independent review, and separate execution authorization.`,
});
fs.writeFileSync(path.join(HERE, 'approval.confirmatory.json'), JSON.stringify(approvalReceipt, null, 2) + '\n', 'utf8');

const TRANSITIONS = [
  ['fit-1', 'fit-2', 'continuation.fit-1-to-fit-2.json'],
  ['fit-2', 'heldout-1', 'continuation.fit-2-to-heldout-1.json'],
  ['heldout-1', 'heldout-2', 'continuation.heldout-1-to-heldout-2.json'],
  ['heldout-2', 'heldout-3', 'continuation.heldout-2-to-heldout-3.json'],
  ['heldout-3', 'offline-1', 'continuation.heldout-3-to-offline.json'],
  ['offline-1', 'offline-2', 'continuation.offline-1-to-offline-2.json'],
];

const templateHashes = [];
for (const [fromBatch, toBatch, filename] of TRANSITIONS) {
  const tmpl = canonical({
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    templateOnly: true,
    packetId: packet.packetId,
    packetSha256,
    fromBatch,
    toBatch,
    priorAttemptSha256: null,
    priorTranscriptSha256: null,
    priorFinalizationSha256: null,
    priorObserverAckSha256: null,
    priorContinuationGrantSha256: null,
    priorObservedPostAckMs: null,
    authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
    collectionPinContractRequired: COLLECTION_PIN_CONTRACT_VERSION,
    observerModeRequired: 'LIVE_PARENT_OBSERVER',
    authorized: false,
    ownerApproved: false,
    approvedBy: null,
    approvedAt: null,
    approvalStatement: null,
  });
  const full = path.join(HERE, filename);
  fs.writeFileSync(full, JSON.stringify(tmpl, null, 2) + '\n', 'utf8');
  templateHashes.push({ filename, sha256: sha256File(full) });
}

console.log(JSON.stringify({
  packetId: packet.packetId,
  packetStatus: packet.packetStatus,
  packetSha256,
  pinnedFilesCount: pinnedFiles.length,
  approvalSha256: sha256File(path.join(HERE, 'approval.confirmatory.json')),
  continuationTemplates: templateHashes,
  runsDirExists: fs.existsSync(path.join(HERE, 'runs')),
}, null, 2));
