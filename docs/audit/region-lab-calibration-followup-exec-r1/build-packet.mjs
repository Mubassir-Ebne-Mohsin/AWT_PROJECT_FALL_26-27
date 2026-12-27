import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DESIGN_SHA256,
  PRESERVATION_SHA256,
  R2_RULES_SHA256,
  sha256File,
} from '../../../calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs';
import {
  EXEC_VERSION,
  EXPECTED_EXEC_LIMITS,
} from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const PINNED_REL_PATHS = [
  // Unchanged Pass 3 follow-up R1 source modules
  'calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/builder.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/planner.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/analysis.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/budget.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/followup.test.mjs',
  // Concrete offline executor, persistence adapter, supervisor & continuation verifier
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/fs-store.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/exec-controller.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/offline-executor.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/slot-supervisor.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs',
  // Outer process capture CLI, child entrypoint & review-only verifier CLI
  'docs/audit/region-lab-calibration-followup-exec-r1/run-offline-screen.mjs',
  'docs/audit/region-lab-calibration-followup-exec-r1/slot-child-entry.mjs',
  'docs/audit/region-lab-calibration-followup-exec-r1/verify-slot-outcome.mjs',
  // Frozen physical fit sources (read-only)
  'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/fit-C.json',
  'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/fit-V.json',
  'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/fit_C/collection.json',
  'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/fit_C/plan.json',
  'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/fit_V/collection.json',
  'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/fit_V/plan.json',
];

const pinnedFiles = PINNED_REL_PATHS.map(rel => {
  const full = path.resolve(ROOT, rel);
  if (!fs.existsSync(full)) throw new Error('PIN_TARGET_MISSING:' + rel);
  return { path: rel, sha256: sha256File(full) };
});

const packet = {
  format: 'RL_SV_FOLLOWUP_EXEC_PACKET_R1',
  version: EXEC_VERSION,
  packetId: 'rl-sv-followup-offline-exec-r9',
  supersedesPacketId: 'rl-sv-followup-offline-exec-r8',
  studyId: 'screen-r1',
  boundStudyDirRel: 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1',
  createdAt: new Date().toISOString(),
  scope: 'OFFLINE_912_ROLE_RECORD_SENSITIVITY_SCREEN_ONLY',
  designSha256: DESIGN_SHA256,
  rulesSha256: R2_RULES_SHA256,
  preservationSha256: PRESERVATION_SHA256,
  plannedMatrix: {
    nominalRecords: 144,
    jointRecords: 768,
    totalRecords: 912,
    logicalBatches: 19,
  },
  limits: { ...EXPECTED_EXEC_LIMITS },
  continuationPolicy: {
    requiresOwnerApprovedContinuationReceipt: true,
    transitions: ['1->2', '2->3'],
    requiresVerifiedFinalCompletionReceiptForSlot3: true,
    requiresAll912PlannedRolesForCompletion: true,
    rejectsSyntheticEvidenceInLiveReview: true,
    reservesPermanentTranscriptForConsumedAttempt: true,
    rejectedPreflightEvidenceDirRel: 'process-evidence/rejected',
    separatesStartupPreflightFinalizationTiming: true,
    countsFullInvocationToward300sAnd900sLimits: true,
    supervisorAckAloneInsufficient: true,
    missingFailureMarkerInsufficient: true,
    autoApproveForbidden: true,
    continuationTemplateFiles: [
      'continuation.slot-1-to-2.json',
      'continuation.slot-2-to-3.json',
    ],
  },
  standaloneCommandTemplate: 'node --max-old-space-size=256 docs/audit/region-lab-calibration-followup-exec-r1/run-offline-screen.mjs --slot <1|2|3>',
  pinnedFiles,
  physicalExecutionAuthorized: false,
  nativeLoadingAuthorized: false,
  gateChangesAuthorized: false,
  numericalAccepted: false,
  releaseAccepted: false,
  productionCalibrated: false,
};

const packetPath = path.join(HERE, 'packet.json');
fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', 'utf8');
const packetSha256 = sha256File(packetPath);

const inactiveReceipt = {
  format: 'RL_SV_FOLLOWUP_EXEC_APPROVAL_R1',
  packetId: packet.packetId,
  packetSha256,
  studyId: packet.studyId,
  boundStudyDirRel: packet.boundStudyDirRel,
  authorized: false,
  newOfflinePredictionsAuthorized: false,
  authorizedSlots: [],
  attemptsAuthorized: 0,
  physicalExecutionAuthorized: false,
  nativeLoadingAuthorized: false,
  gateChangesAuthorized: false,
  productionPromotionAuthorized: false,
  automaticRetry: false,
  authorizedBy: null,
  authorizedAt: null,
  statement: 'INACTIVE — separate explicit owner authorization required before activating any slot. Transitions 1->2 and 2->3 additionally require separate owner-approved continuation receipts bound to verified completed-process evidence.',
};

const receiptPath = path.join(HERE, 'approval.followup-offline.json');
fs.writeFileSync(receiptPath, JSON.stringify(inactiveReceipt, null, 2) + '\n', 'utf8');
const receiptSha256 = sha256File(receiptPath);

function makeContinuationTemplate(previousSlotIndex) {
  return {
    format: 'RL_SV_FOLLOWUP_CONTINUATION_RECEIPT_R1',
    templateOnly: true,
    proposalVerified: false,
    verifiedAt: null,
    packetSha256,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    previousSlotIndex,
    nextSlotIndex: previousSlotIndex + 1,
    previousAttempt: null,
    supervisorAckHash: null,
    supervisorAckFileSha256: null,
    commitRequestFileSha256: null,
    provisionalCheckpointFileSha256: null,
    summaryFileSha256: null,
    processTranscriptFileSha256: null,
    verifiedPriorOutcome: null,
    timing: null,
    artifacts: null,
    proposalHash: null,
    authorized: false,
    ownerApproved: false,
    approvedBy: null,
    approvedAt: null,
    approvalStatement: null,
    physicalExecutionAuthorized: false,
    nativeLoadingAuthorized: false,
    gateChangesAuthorized: false,
    productionPromotionAuthorized: false,
    automaticRetry: false,
    statement: `INACTIVE TEMPLATE — Slot ${previousSlotIndex} -> Slot ${previousSlotIndex + 1}. Must be replaced by an owner-approved continuation receipt generated from verify-slot-outcome.mjs after Slot ${previousSlotIndex} exits cleanly.`,
  };
}

const c12Path = path.join(HERE, 'continuation.slot-1-to-2.json');
const c23Path = path.join(HERE, 'continuation.slot-2-to-3.json');
fs.writeFileSync(c12Path, JSON.stringify(makeContinuationTemplate(1), null, 2) + '\n', 'utf8');
fs.writeFileSync(c23Path, JSON.stringify(makeContinuationTemplate(2), null, 2) + '\n', 'utf8');

console.log(JSON.stringify({
  packetPath,
  packetSha256,
  receiptPath,
  receiptSha256,
  continuation1To2Path: c12Path,
  continuation1To2Sha256: sha256File(c12Path),
  continuation2To3Path: c23Path,
  continuation2To3Sha256: sha256File(c23Path),
  pinnedFilesCount: pinnedFiles.length,
  authorized: false,
  attemptsAuthorized: 0,
}, null, 2));
