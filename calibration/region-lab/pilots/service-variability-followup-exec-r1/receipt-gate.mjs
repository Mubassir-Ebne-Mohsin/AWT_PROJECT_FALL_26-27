import fs from 'node:fs';
import path from 'node:path';
import {
  DESIGN_SHA256,
  PRESERVATION_SHA256,
  R2_RULES_SHA256,
  canonical,
  check,
  freeze,
  hash,
  sha256File,
} from '../service-variability-followup-r1/contract.mjs';

const HEX64 = /^[a-f0-9]{64}$/;

export const EXEC_VERSION = 'RL-SV-FOLLOWUP-EXEC-R1';

export const EXPECTED_EXEC_LIMITS = freeze({
  concurrency: 1,
  nodeOldSpaceMiB: 256,
  maxSlots: 3,
  maxInvocationWallMs: 300000,
  reserveWallMs: 75000,
  maxCumulativeWallMs: 900000,
  maxNewStudyBytes: 67108864,
  reserveBytes: 3211264,
  maxFullRecordBytes: 3145728,
  maxPerPredictionWallMs: 45000,
  maxPerPredictionResultBytes: 2097152,
  supervisorAckAllowanceMs: 5000,
  automaticRetry: false,
});

export function verifyPacket(packetPath, root = process.cwd()) {
  check(typeof packetPath === 'string' && fs.existsSync(packetPath), 'PACKET_MISSING');
  const packetSha256 = sha256File(packetPath);
  const packet = JSON.parse(fs.readFileSync(packetPath, 'utf8'));

  check(packet.format === 'RL_SV_FOLLOWUP_EXEC_PACKET_R1', 'PACKET_FORMAT_INVALID');
  check(packet.version === EXEC_VERSION, 'PACKET_VERSION_INVALID');
  check(typeof packet.studyId === 'string' && packet.studyId.length > 0, 'PACKET_STUDY_ID_INVALID');
  check(
    typeof packet.boundStudyDirRel === 'string' &&
    packet.boundStudyDirRel.length > 0 &&
    !path.isAbsolute(packet.boundStudyDirRel) &&
    !packet.boundStudyDirRel.split(/[\\/]+/).includes('..'),
    'PACKET_STUDY_DIR_INVALID'
  );
  check(packet.designSha256 === DESIGN_SHA256, 'PACKET_DESIGN_PIN_MISMATCH');
  check(packet.rulesSha256 === R2_RULES_SHA256, 'PACKET_RULES_PIN_MISMATCH');
  check(packet.preservationSha256 === PRESERVATION_SHA256, 'PACKET_PRESERVATION_PIN_MISMATCH');
  check(packet.physicalExecutionAuthorized === false, 'PACKET_PHYSICAL_FLAG_INVALID');
  check(packet.nativeLoadingAuthorized === false, 'PACKET_NATIVE_FLAG_INVALID');
  check(packet.gateChangesAuthorized === false, 'PACKET_GATE_FLAG_INVALID');
  check(packet.numericalAccepted === false, 'PACKET_ACCEPTANCE_FLAG_INVALID');
  check(packet.releaseAccepted === false, 'PACKET_RELEASE_FLAG_INVALID');
  check(packet.productionCalibrated === false, 'PACKET_CALIBRATED_FLAG_INVALID');

  check(packet.limits && typeof packet.limits === 'object', 'PACKET_LIMITS_MISSING');
  for (const [k, v] of Object.entries(EXPECTED_EXEC_LIMITS)) {
    check(packet.limits[k] === v, 'PACKET_LIMIT_MISMATCH:' + k);
  }

  check(Array.isArray(packet.pinnedFiles) && packet.pinnedFiles.length > 0, 'PACKET_PINS_EMPTY');
  for (const entry of packet.pinnedFiles) {
    check(
      entry &&
      typeof entry.path === 'string' &&
      entry.path.length > 0 &&
      !path.isAbsolute(entry.path) &&
      !entry.path.includes('..'),
      'PINNED_FILE_PATH_INVALID'
    );
    const full = path.resolve(root, entry.path);
    check(fs.existsSync(full), 'PINNED_FILE_MISSING:' + entry.path);
    check(sha256File(full) === entry.sha256, 'PINNED_FILE_MISMATCH:' + entry.path);
  }

  return freeze({
    packet,
    packetSha256,
    pinnedFilesVerified: packet.pinnedFiles.length,
  });
}

export function verifyAuthorizationReceipt(receiptPath, packetSha256, slotIndex, expectedBinding = {}) {
  check(typeof receiptPath === 'string' && fs.existsSync(receiptPath), 'RECEIPT_MISSING');
  check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SLOT_INDEX_INVALID');
  const receiptSha256 = sha256File(receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

  check(receipt.format === 'RL_SV_FOLLOWUP_EXEC_APPROVAL_R1', 'RECEIPT_FORMAT_INVALID');
  check(receipt.packetSha256 === packetSha256, 'RECEIPT_PACKET_MISMATCH');
  check(receipt.authorized === true, 'RECEIPT_NOT_AUTHORIZED');
  if (expectedBinding.studyId != null) {
    check(receipt.studyId === expectedBinding.studyId, 'RECEIPT_STUDY_ID_MISMATCH');
  }
  if (expectedBinding.boundStudyDirRel != null) {
    check(receipt.boundStudyDirRel === expectedBinding.boundStudyDirRel, 'RECEIPT_STUDY_DIR_MISMATCH');
  }
  check(receipt.newOfflinePredictionsAuthorized === true, 'OFFLINE_PREDICTIONS_NOT_AUTHORIZED');
  check(
    Array.isArray(receipt.authorizedSlots) && receipt.authorizedSlots.includes(slotIndex),
    'SLOT_NOT_AUTHORIZED'
  );
  check(
    Number.isInteger(receipt.attemptsAuthorized) &&
    receipt.attemptsAuthorized >= slotIndex &&
    receipt.attemptsAuthorized <= 3,
    'ATTEMPTS_AUTHORIZED_INVALID'
  );
  check(receipt.physicalExecutionAuthorized === false, 'PHYSICAL_NOT_ALLOWED');
  check(receipt.nativeLoadingAuthorized === false, 'NATIVE_NOT_ALLOWED');
  check(receipt.gateChangesAuthorized === false, 'GATE_CHANGES_NOT_ALLOWED');
  check(receipt.productionPromotionAuthorized === false, 'PROMOTION_NOT_ALLOWED');

  return freeze({ receipt, receiptSha256 });
}

export function consumeSlotAttemptAtomic(attemptDir, {
  slotIndex,
  packetSha256,
  receiptSha256,
  runId,
  startedAt,
  executionMode = 'AUTHORIZED_OFFLINE_SCREEN',
  invocationId,
}) {
  check(Number.isInteger(slotIndex) && slotIndex >= 1 && slotIndex <= 3, 'SLOT_LIMIT_EXCEEDED');
  check(typeof invocationId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(invocationId), 'INVOCATION_ID_INVALID');
  fs.mkdirSync(attemptDir, { recursive: true });
  const attemptPath = path.join(attemptDir, `attempt.slot-${slotIndex}.json`);

  let fd;
  try {
    fd = fs.openSync(attemptPath, 'wx');
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      throw new Error('SLOT_ATTEMPT_ALREADY_CONSUMED:' + slotIndex);
    }
    throw err;
  }

  const record = {
    format: 'RL_SV_FOLLOWUP_SLOT_ATTEMPT_R1',
    slotIndex,
    packetSha256,
    receiptSha256,
    runId,
    invocationId,
    startedAt,
    executionMode,
    attemptConsumed: true,
    automaticRetry: false,
  };
  try {
    const buf = Buffer.from(JSON.stringify(canonical(record), null, 2) + '\n', 'utf8');
    fs.writeSync(fd, buf);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return freeze({ attemptPath, ...record });
}

export function extractContinuationProposalBody(receipt) {
  const {
    authorized: _a,
    ownerApproved: _o,
    approvedBy: _by,
    approvedAt: _at,
    approvalStatement: _st,
    proposalHash: _ph,
    ...proposalBody
  } = receipt;
  return proposalBody;
}

export function extractCompletionProposalBody(receipt) {
  const {
    authorized: _a,
    ownerApproved: _o,
    approvedBy: _by,
    approvedAt: _at,
    approvalStatement: _st,
    proposalHash: _ph,
    ...proposalBody
  } = receipt;
  return proposalBody;
}

export function verifyContinuationReceipt(receiptPath, expected) {
  check(typeof receiptPath === 'string' && fs.existsSync(receiptPath), 'CONTINUATION_RECEIPT_MISSING');
  check(expected && typeof expected === 'object', 'CONTINUATION_EXPECTED_REQUIRED');
  const receiptSha256 = sha256File(receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

  check(receipt && typeof receipt === 'object', 'CONTINUATION_RECEIPT_INVALID');
  check(receipt.format === 'RL_SV_FOLLOWUP_CONTINUATION_RECEIPT_R1', 'CONTINUATION_RECEIPT_FORMAT_INVALID');
  check(receipt.templateOnly !== true, 'CONTINUATION_RECEIPT_IS_TEMPLATE');
  check(receipt.authorized === true && receipt.ownerApproved === true, 'CONTINUATION_RECEIPT_NOT_APPROVED');
  check(
    typeof receipt.approvedBy === 'string' && receipt.approvedBy.trim().length > 0 &&
    typeof receipt.approvedAt === 'string' && receipt.approvedAt.trim().length > 0 &&
    typeof receipt.approvalStatement === 'string' && receipt.approvalStatement.trim().length > 0,
    'CONTINUATION_APPROVAL_METADATA_INVALID'
  );
  check(receipt.proposalVerified === true, 'CONTINUATION_PROPOSAL_NOT_VERIFIED');
  if (expected.allowSyntheticEvidenceForTestOnly !== true) {
    check(receipt.syntheticTestEvidenceOnly !== true, 'SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE');
    check(receipt.executionMode === 'AUTHORIZED_OFFLINE_SCREEN', 'SYNTHETIC_EXECUTION_MODE_FORBIDDEN');
    check(
      receipt.verifiedPriorOutcome?.captureAuthority === 'OUTER_PARENT_OS_PROCESS_CAPTURE',
      'SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN'
    );
  }

  const proposalBody = extractContinuationProposalBody(receipt);
  check(HEX64.test(receipt.proposalHash) && hash(proposalBody) === receipt.proposalHash, 'CONTINUATION_PROPOSAL_HASH_MISMATCH');

  check(
    receipt.packetSha256 === expected.packetSha256 &&
    receipt.studyId === expected.studyId &&
    receipt.boundStudyDirRel === expected.boundStudyDirRel,
    'CONTINUATION_RECEIPT_BINDING_MISMATCH'
  );
  check(
    receipt.previousSlotIndex === expected.slotIndex - 1 &&
    receipt.nextSlotIndex === expected.slotIndex,
    'CONTINUATION_SLOT_MISMATCH'
  );
  check(
    receipt.previousAttempt &&
    receipt.previousAttempt.attemptFileSha256 === expected.attemptFileSha256 &&
    receipt.previousAttempt.runId === expected.attemptRunId &&
    (expected.attemptInvocationId == null || receipt.previousAttempt.invocationId === expected.attemptInvocationId),
    'CONTINUATION_ATTEMPT_MISMATCH'
  );
  check(
    receipt.supervisorAckFileSha256 === expected.supervisorAckFileSha256 &&
    receipt.supervisorAckHash === expected.supervisorAckHash,
    'CONTINUATION_ACK_HASH_MISMATCH'
  );
  check(
    receipt.commitRequestFileSha256 === expected.commitRequestFileSha256 &&
    receipt.provisionalCheckpointFileSha256 === expected.provisionalCheckpointFileSha256 &&
    receipt.summaryFileSha256 === expected.summaryFileSha256 &&
    receipt.processTranscriptFileSha256 === expected.processTranscriptFileSha256,
    'CONTINUATION_ARTIFACT_HASH_MISMATCH'
  );
  check(
    receipt.verifiedPriorOutcome &&
    receipt.verifiedPriorOutcome.status === 'VERIFIED_COMPLETED' &&
    receipt.verifiedPriorOutcome.exitCode === 0 &&
    receipt.verifiedPriorOutcome.signal === null &&
    receipt.verifiedPriorOutcome.stderrBytes === 0,
    'CONTINUATION_OUTCOME_INVALID'
  );
  check(
    receipt.timing &&
    Number.isFinite(receipt.timing.verifiedInvocationElapsedMs) &&
    Number.isFinite(receipt.timing.verifiedCumulativeElapsedMs) &&
    receipt.timing.verifiedInvocationElapsedMs >= expected.ackAccountedInvocationElapsedMs &&
    receipt.timing.verifiedCumulativeElapsedMs >= expected.ackAccountedCumulativeElapsedMs &&
    receipt.timing.verifiedInvocationElapsedMs <= EXPECTED_EXEC_LIMITS.maxInvocationWallMs &&
    receipt.timing.verifiedCumulativeElapsedMs <= EXPECTED_EXEC_LIMITS.maxCumulativeWallMs,
    'CONTINUATION_TIMING_INVALID'
  );
  check(
    receipt.artifacts &&
    Number.isInteger(receipt.artifacts.totalStudyBytesVerified) &&
    receipt.artifacts.totalStudyBytesVerified >= 0 &&
    receipt.artifacts.totalStudyBytesVerified <= EXPECTED_EXEC_LIMITS.maxNewStudyBytes &&
    receipt.artifacts.persistedArtifactsHash === expected.persistedArtifactsHash,
    'CONTINUATION_ARTIFACTS_INVALID'
  );
  check(receipt.physicalExecutionAuthorized === false, 'PHYSICAL_NOT_ALLOWED');
  check(receipt.nativeLoadingAuthorized === false, 'NATIVE_NOT_ALLOWED');
  check(receipt.gateChangesAuthorized === false, 'GATE_CHANGES_NOT_ALLOWED');
  check(receipt.productionPromotionAuthorized === false, 'PROMOTION_NOT_ALLOWED');
  check(receipt.automaticRetry === false, 'AUTO_RETRY_FORBIDDEN');

  return freeze({ receipt, receiptSha256 });
}

export function verifyFinalCompletionReceipt(receiptPath, expected) {
  check(typeof receiptPath === 'string' && fs.existsSync(receiptPath), 'COMPLETION_RECEIPT_MISSING');
  check(expected && typeof expected === 'object', 'COMPLETION_EXPECTED_REQUIRED');
  const receiptSha256 = sha256File(receiptPath);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

  check(receipt && typeof receipt === 'object', 'COMPLETION_RECEIPT_INVALID');
  check(receipt.format === 'RL_SV_FOLLOWUP_COMPLETION_PROPOSAL_R1', 'COMPLETION_RECEIPT_FORMAT_INVALID');
  if (expected.allowSyntheticEvidenceForTestOnly !== true) {
    check(receipt.syntheticTestEvidenceOnly !== true, 'SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE');
    check(receipt.executionMode === 'AUTHORIZED_OFFLINE_SCREEN', 'SYNTHETIC_EXECUTION_MODE_FORBIDDEN');
    check(
      receipt.verifiedFinalOutcome?.captureAuthority === 'OUTER_PARENT_OS_PROCESS_CAPTURE',
      'SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN'
    );
  }
  check(receipt.studyCompletionStatus === 'COMPLETE_ALL_912_PLANNED_ROLES_RETAINED', 'STUDY_INCOMPLETE');
  check(receipt.studyCompletionVerified === true && receipt.studyIncomplete === false, 'COMPLETION_NOT_VERIFIED');
  check(
    receipt.plannedRoleCoverage &&
    receipt.plannedRoleCoverage.plannedRoleCount === 912 &&
    receipt.plannedRoleCoverage.retainedRoleCount === 912 &&
    receipt.plannedRoleCoverage.missingRoleCount === 0 &&
    receipt.plannedRoleCoverage.unexpectedRoleCount === 0 &&
    receipt.plannedRoleCoverage.duplicateRoleCount === 0 &&
    receipt.plannedRoleCoverage.abortedRoleCount === 0 &&
    receipt.plannedRoleCoverage.allPlannedRolesRetained === true,
    'STUDY_INCOMPLETE'
  );
  if (expected.plannedRoleSetHash != null) {
    check(receipt.plannedRoleCoverage.plannedRoleSetHash === expected.plannedRoleSetHash, 'PLANNED_ROLE_SET_MISMATCH');
  }
  check(receipt.authorized === true && receipt.ownerApproved === true, 'COMPLETION_RECEIPT_NOT_APPROVED');
  check(
    typeof receipt.approvedBy === 'string' && receipt.approvedBy.trim().length > 0 &&
    typeof receipt.approvedAt === 'string' && receipt.approvedAt.trim().length > 0 &&
    typeof receipt.approvalStatement === 'string' && receipt.approvalStatement.trim().length > 0,
    'COMPLETION_APPROVAL_METADATA_INVALID'
  );

  const proposalBody = extractCompletionProposalBody(receipt);
  check(HEX64.test(receipt.proposalHash) && hash(proposalBody) === receipt.proposalHash, 'COMPLETION_PROPOSAL_HASH_MISMATCH');

  check(
    receipt.packetSha256 === expected.packetSha256 &&
    receipt.studyId === expected.studyId &&
    receipt.boundStudyDirRel === expected.boundStudyDirRel &&
    receipt.finalSlotIndex === 3,
    'COMPLETION_RECEIPT_BINDING_MISMATCH'
  );
  check(
    receipt.finalAttempt &&
    receipt.finalAttempt.attemptFileSha256 === expected.attemptFileSha256 &&
    receipt.finalAttempt.runId === expected.attemptRunId &&
    (expected.attemptInvocationId == null || receipt.finalAttempt.invocationId === expected.attemptInvocationId),
    'COMPLETION_ATTEMPT_MISMATCH'
  );
  check(
    receipt.supervisorAckFileSha256 === expected.supervisorAckFileSha256 &&
    receipt.supervisorAckHash === expected.supervisorAckHash &&
    receipt.processTranscriptFileSha256 === expected.processTranscriptFileSha256 &&
    receipt.artifacts &&
    receipt.artifacts.persistedArtifactsHash === expected.persistedArtifactsHash,
    'COMPLETION_ARTIFACT_HASH_MISMATCH'
  );
  check(receipt.releaseAccepted === false, 'RELEASE_ACCEPTANCE_FORBIDDEN');
  check(receipt.productionCalibrated === false, 'CALIBRATION_FLAG_FORBIDDEN');
  check(receipt.physicalExecutionAuthorized === false, 'PHYSICAL_NOT_ALLOWED');
  check(receipt.nativeLoadingAuthorized === false, 'NATIVE_NOT_ALLOWED');
  check(receipt.gateChangesAuthorized === false, 'GATE_CHANGES_NOT_ALLOWED');

  return freeze({ receipt, receiptSha256 });
}
