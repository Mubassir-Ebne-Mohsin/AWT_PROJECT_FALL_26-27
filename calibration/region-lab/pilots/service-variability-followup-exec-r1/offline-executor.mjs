import fs from 'node:fs';
import path from 'node:path';
import { metricsFromRaw } from '../service-variability-diagnostics-r1/retention.mjs';
import {
  RULES,
  check,
  freeze,
  hash,
} from '../service-variability-followup-r1/contract.mjs';
import {
  buildDiagnosticScenario,
  verifyLegacyThreeSeedParity,
} from '../service-variability-followup-r1/builder.mjs';
import {
  buildFollowupPlan,
  deriveBootstrapProfiles,
  makeFollowupRecord,
} from '../service-variability-followup-r1/planner.mjs';
import { EXEC_VERSION } from './receipt-gate.mjs';
import { SUPERVISOR_ACK_ALLOWANCE_MS } from './exec-controller.mjs';

const CAMPAIGN_RUN_REL = 'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z';

export function checkNodeOldSpaceLimit({ execArgv = process.execArgv } = {}) {
  const flags = execArgv.filter(a => a.startsWith('--max-old-space-size='));
  check(flags.length === 1 && flags[0] === '--max-old-space-size=256', 'NODE_OLD_SPACE_NOT_256');
  return true;
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function resolveErrorCode(err) {
  const msg = typeof err?.message === 'string' ? err.message : 'ENGINE_FAILED';
  return msg.slice(0, 120);
}

function makeConstructionErrorRecord({
  entry,
  roleKey,
  rateAnchorFitHash,
  profileDerivationHash,
  errorCode,
  sourceDependencies,
}) {
  const body = {
    format: 'RL_SV_FOLLOWUP_CONSTRUCTION_ERROR_R1',
    status: 'ERROR',
    failureStage: 'SCENARIO_OR_ADAPTATION',
    roleKey,
    family: entry.family,
    rho: entry.rho,
    candidate: entry.candidate,
    seed: entry.seed,
    profileId: entry.profile,
    rateAnchorFitHash: rateAnchorFitHash ?? null,
    profileDerivationHash: profileDerivationHash ?? null,
    errorCode,
    sourceDependencies,
    acceptance: false,
    releaseAccepted: false,
    productionCalibrated: false,
    physicalExecuted: false,
  };
  return freeze({ ...body, recordHash: hash(body) });
}

/**
 * Provisional worker body.
 * Executes the sequential prediction loop and writes ONLY provisional artifacts:
 *   - records/<hash>.json
 *   - provisional/slot-<k>.checkpoint.json (eligibleForContinuation: false)
 *   - slot-<k>-summary.json
 *   - provisional/slot-<k>.commit-request.json (WORKER_COMPLETE_UNVERIFIED, eligibleForContinuation: false)
 *
 * This worker NEVER writes into checkpoints/ and CANNOT authorize continuation.
 * Completion authority belongs exclusively to slot-supervisor.mjs.
 */
export function executeWorkerSlotBody({
  root,
  design,
  preservation,
  binding,
  packet,
  packetSha256,
  receiptSha256,
  store,
  controller,
  slotIndex,
  runId,
  executionMode,
  attemptPath,
  clock,
  engineOverride = null,
  scenarioBuilderOverride = null,
  onAfterFinalWriteForTestOnly = null,
  isDryRun = false,
  maxRecordsForTestOnly = null,
}) {
  // Load frozen physical fits and derive pinned fitting-only bootstrap profiles.
  const runDir = path.resolve(root, CAMPAIGN_RUN_REL);
  const fitC = readJson(path.join(runDir, 'fit-C.json'));
  const fitV = readJson(path.join(runDir, 'fit-V.json'));
  const colC = readJson(path.join(runDir, 'fit_C/collection.json'));
  const planFileC = readJson(path.join(runDir, 'fit_C/plan.json'));
  const colV = readJson(path.join(runDir, 'fit_V/collection.json'));
  const planFileV = readJson(path.join(runDir, 'fit_V/plan.json'));

  const profilesC = deriveBootstrapProfiles({
    fitCapture: colC,
    fitPlan: planFileC.plan,
    family: 'C',
    design,
    frozenFit: fitC,
  });
  const profilesV = deriveBootstrapProfiles({
    fitCapture: colV,
    fitPlan: planFileV.plan,
    family: 'V',
    design,
    frozenFit: fitV,
  });
  const profileMap = new Map();
  for (const p of [...profilesC, ...profilesV]) {
    profileMap.set(p.profileId, p);
  }

  // Verify 36-combination legacy 3-seed parity before running any matrix entries.
  const parity = verifyLegacyThreeSeedParity({ binding, fitC, fitV, design });
  check(parity.parityVerified === true && parity.combinationsChecked === 36, 'LEGACY_PARITY_FAILED');

  const v2Schema = binding.load('v2/scenario-v2.ts');
  const engine = isDryRun ? null : binding.load('v2/regional-engine-v2.ts');
  const plan = buildFollowupPlan(design);

  const anchorMap = new Map();
  for (const a of design.fixedExposures.familyLoadAnchors) {
    anchorMap.set(`${a.family}|${a.rho}`, a);
  }

  let processedThisSlot = 0;
  let skippedAlreadyProcessed = 0;
  let stopReason = 'ALL_PLANNED_RECORDS_COMPLETE';

  outer:
  for (const batch of design.offline.batches) {
    controller.startNewBatch(batch.id);
    for (const entry of batch.entries) {
      const roleKey = `${entry.family}|${entry.rho}|${entry.candidate}|${entry.seed}|${entry.profile}`;
      if (controller.isAlreadyProcessed(roleKey)) {
        skippedAlreadyProcessed++;
        continue;
      }
      if (isDryRun && maxRecordsForTestOnly !== null && processedThisSlot >= maxRecordsForTestOnly) {
        stopReason = 'TEST_RECORD_LIMIT_REACHED';
        break outer;
      }

      try {
        controller.admitNextPrediction(roleKey);
      } catch (err) {
        const code = resolveErrorCode(err);
        if (
          code === 'INSUFFICIENT_TIME_RESERVE' ||
          code === 'ARTIFACT_BUDGET_EXHAUSTED' ||
          code === 'CUMULATIVE_WALL_BUDGET_EXCEEDED'
        ) {
          stopReason = code;
          break outer;
        }
        throw err;
      }

      let record;
      let outcomeStatus = 'SUCCESS';
      let rawResult = null;
      let rateAnchorFitHash = null;
      let profileDerivationHash = null;
      let ctx = null;
      const sourceDependencies = {
        bindingIdentity: binding.identity,
        packetSha256,
        studyId: packet.studyId,
        designSha256: packet.designSha256,
        rulesSha256: packet.rulesSha256,
        executionMode,
      };

      try {
        const anchor = anchorMap.get(`${entry.family}|${entry.rho}`);
        check(anchor != null, 'ANCHOR_NOT_FOUND:' + roleKey);
        const rateAnchorFit = entry.family === 'C' ? fitC : fitV;
        rateAnchorFitHash = rateAnchorFit.fitHash;

        let profileObj;
        let origin;
        if (entry.profile === 'FROZEN_R2_POINT_FIT') {
          profileObj = {
            kind: 'FROZEN_POINT_FIT',
            profileId: 'FROZEN_R2_POINT_FIT',
            family: entry.family,
            diagnosticOnly: false,
            isPhysicalFit: true,
            fit: rateAnchorFit,
          };
          origin = 'OFFLINE_RECONSTRUCTION_NOT_ORIGINAL_CAPTURE';
        } else {
          profileObj = profileMap.get(entry.profile);
          check(profileObj != null, 'BOOTSTRAP_PROFILE_NOT_FOUND:' + entry.profile);
          origin = 'DIAGNOSTIC_OFFLINE_DERIVATION';
          profileDerivationHash = profileObj.profileDerivationHash ?? null;
          if (profileObj.status !== 'OK') {
            throw new Error(profileObj.errorCode ?? ('BOOTSTRAP_STATUS_' + profileObj.status));
          }
        }

        const buildArgs = {
          anchor,
          rateAnchorFit,
          profile: profileObj,
          candidate: entry.candidate,
          seed: entry.seed,
          v2Schema,
          allowSyntheticProfileForTestOnly: false,
        };
        const built = isDryRun && typeof scenarioBuilderOverride === 'function'
          ? scenarioBuilderOverride(buildArgs, roleKey)
          : buildDiagnosticScenario(buildArgs);
        profileDerivationHash = built.profileDerivationHash;

        ctx = {
          origin,
          roleKey,
          family: entry.family,
          rho: entry.rho,
          candidate: entry.candidate,
          seed: entry.seed,
          rateAnchorFitHash: rateAnchorFit.fitHash,
          profileId: built.profileId,
          profileKind: built.profileKind,
          profileDerivationHash: built.profileDerivationHash,
          scenario: built.scenario,
          scenarioHash: built.scenarioHash,
          inputHash: built.inputHash,
          sourceDependencies,
          physicalExecuted: false,
        };

        const predStartMs = clock.nowMs();
        rawResult = isDryRun
          ? engineOverride(built.adaptedInput, built.scenario, roleKey)
          : engine.simulateRegionalV2(built.adaptedInput);
        const predWallMs = clock.nowMs() - predStartMs;
        check(predWallMs <= RULES.maxEngineWallMs, 'ENGINE_WALL_EXCEEDED');
        const rawBytes = Buffer.byteLength(JSON.stringify(rawResult), 'utf8');
        check(rawBytes <= RULES.maxResultBytes, 'ENGINE_RESULT_BYTES');
        const metrics = metricsFromRaw(rawResult, built.scenario.workload.durationSeconds * 1000);
        record = makeFollowupRecord(ctx, { status: 'SUCCESS', rawResult, metrics }, { binding });
      } catch (err) {
        outcomeStatus = 'ERROR';
        const errorCode = resolveErrorCode(err);
        if (ctx != null) {
          record = makeFollowupRecord(ctx, { status: 'ERROR', errorCode, rawResult }, { binding });
        } else {
          record = makeConstructionErrorRecord({
            entry,
            roleKey,
            rateAnchorFitHash,
            profileDerivationHash,
            errorCode,
            sourceDependencies,
          });
        }
      }

      const persisted = store.writeRecordAtomic(roleKey, record);
      controller.recordOutcome(roleKey, {
        status: outcomeStatus,
        bytesWritten: persisted.byteLength,
        metadataBytesWritten: persisted.metadataBytes,
        recordHash: persisted.recordHash,
      });
      processedThisSlot++;
    }
  }

  // Stage 1 (worker): Provisional recovery checkpoint (NOT eligible for continuation).
  const provisional = controller.finalizeProvisionalCheckpoint();
  store.writeProvisionalCheckpointAtomic(slotIndex, provisional);
  if (isDryRun && typeof onAfterFinalWriteForTestOnly === 'function') {
    onAfterFinalWriteForTestOnly('checkpoint', slotIndex);
  }
  const postProv = controller.assertWithinBudgets();

  // Stage 2 (worker): Slot summary bound to provisional checkpoint hash.
  const counts = controller.getCounts();
  const summary = freeze({
    format: 'RL_SV_FOLLOWUP_SLOT_SUMMARY_R1',
    version: EXEC_VERSION,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    slotIndex,
    runId,
    executionMode,
    packetSha256,
    receiptSha256,
    attemptPath,
    studyDir: store.studyDir,
    plannedTotalRecords: plan.totalRecords,
    processedThisSlot,
    skippedAlreadyProcessed,
    cumulativeCompleted: counts.completed,
    cumulativeFailed: counts.failed,
    cumulativeAborted: counts.aborted,
    stopReason,
    provisionalCheckpointHash: provisional.checkpointHash,
    priorElapsedMs: controller.getPriorElapsedMs(),
    finalizationTiming: {
      provisionalElapsedMs: provisional.provisionalElapsedMs,
      checkpointWrittenElapsedMs: postProv.invocationElapsedMs,
      cumulativeElapsedMsAfterCheckpoint: postProv.cumulativeElapsedMs,
      supervisorAckAllowanceMs: SUPERVISOR_ACK_ALLOWANCE_MS,
    },
    protectedFilesVerified: preservation.protectedFilesVerified,
    externalVerified: preservation.externalVerified,
    finishedAt: new Date().toISOString(),
    acceptance: false,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
    physicalExecuted: false,
  });
  const sumWrite = store.writeSummaryAtomic(slotIndex, summary);
  if (isDryRun && typeof onAfterFinalWriteForTestOnly === 'function') {
    onAfterFinalWriteForTestOnly('summary', slotIndex);
  }
  controller.assertWithinBudgets();

  // Stage 3 (worker): Worker commit request (WORKER_COMPLETE_UNVERIFIED, eligibleForContinuation: false).
  const commitRequest = controller.buildWorkerCommitRequest({
    provisionalCheckpoint: provisional,
    summarySha256: sumWrite.summarySha256,
    studyId: packet.studyId,
    boundStudyDirRel: packet.boundStudyDirRel,
    packetSha256,
  });
  store.writeCommitRequestAtomic(slotIndex, commitRequest);
  if (isDryRun && typeof onAfterFinalWriteForTestOnly === 'function') {
    onAfterFinalWriteForTestOnly('commit-request', slotIndex);
  }

  return freeze({
    summary,
    provisionalCheckpointHash: provisional.checkpointHash,
    summarySha256: sumWrite.summarySha256,
    commitRequestHash: commitRequest.commitRequestHash,
  });
}
