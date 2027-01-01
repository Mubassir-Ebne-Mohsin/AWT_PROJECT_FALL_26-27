import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const SRC_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1');
const OUT_PATH = path.join(HERE, 'mutations.json');

const TARGETED_TIMEOUT_MS = 180000;
const FULL_TIMEOUT_MS = 600000;

const MUTATIONS = [
  {
    id: 'RM_01_BYPASS_SYNTHETIC_RECEIPT_REJECTION',
    file: 'runner.mjs',
    pattern: '^6\\.',
    find: "check(receipt.syntheticTestOnly !== true, 'SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE');",
    replace: '// bypassed',
  },
  {
    id: 'RM_02_BYPASS_PRELAUNCH_RAM_FLOOR',
    file: 'runner.mjs',
    pattern: '^6\\.',
    find: 'check(host.availableMiB >= CONFIRMATORY_LIMITS.minAvailableBeforeMiB, `PRELAUNCH_RAM_BELOW_2048:${host.availableMiB}`);',
    replace: '// bypassed',
  },
  {
    id: 'RM_03_BYPASS_CLEANUP_VERIFICATION',
    file: 'runner.mjs',
    pattern: '^6\\.',
    find: "check(outcome.activeAfter === 0 && outcome.pidsAfter === 0 && outcome.tempRemoved === true, 'CLEANUP_INCOMPLETE');",
    replace: '// bypassed',
  },
  {
    id: 'RM_04_BYPASS_HELDOUT_FIT_CONTAMINATION',
    file: 'pooled-fit.mjs',
    pattern: '^3\\.',
    find: "check(seg.phase === 'fit', `HELDOUT_FIT_CONTAMINATION:${seg.cellId ?? 'UNKNOWN'}`);",
    replace: '// bypassed',
  },
  {
    id: 'RM_05_BYPASS_CROSS_FAMILY_FIT_GUARD',
    file: 'pooled-fit.mjs',
    pattern: '^3\\.',
    find: 'check(seg.family === expectedFamily, `CROSS_FAMILY_FIT_CONTAMINATION:expected=${expectedFamily}:actual=${seg.family}`);',
    replace: '// bypassed',
  },
  {
    id: 'RM_06_RELAX_FIT_SAMPLE_FLOOR',
    file: 'pooled-fit.mjs',
    pattern: '^3\\.',
    find: 'eligible.length >= CONFIRMATORY_LIMITS.minFitSamplesPerSegment,',
    replace: 'eligible.length >= 100,',
  },
  {
    id: 'RM_07_BYPASS_CONSTANT_CONTROL_PARITY',
    file: 'evaluator.mjs',
    pattern: '^4\\.',
    find: 'check(hash(mMetricsList) === hash(dMetricsList), `CONSTANT_CONTROL_PARITY_FAILED:${cellId}`);',
    replace: '// bypassed',
  },
  {
    id: 'RM_08_RELAX_54_OF_54_PRIMARY_GATE',
    file: 'evaluator.mjs',
    pattern: '^4\\.',
    find: "    distinctPrimaryRecordsValidCount === 36 &&\n    candidateDPassCount === CONFIRMATORY_LIMITS.requiredPrimaryPasses &&\n    totalCandidateDChecks === CONFIRMATORY_LIMITS.totalPrimaryChecks &&\n    valueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED' &&\n    reasons.length === 0;",
    replace: "    distinctPrimaryRecordsValidCount === 36 &&\n    candidateDPassCount >= 50 &&\n    totalCandidateDChecks === CONFIRMATORY_LIMITS.totalPrimaryChecks &&\n    valueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED';",
  },
  {
    id: 'RM_09_ALLOW_STORAGE_CAP_EXCEEDED',
    file: 'storage-store.mjs',
    pattern: '^7\\.',
    find: 'projectedBytes <= maxNewStudyBytes,',
    replace: 'true,',
  },
  {
    id: 'RM_10_ALLOW_CONTINUATION_BYPASS',
    file: 'runner.mjs',
    pattern: '^6\\.',
    find: "check(contReceipt && typeof contReceipt === 'object', 'CONTINUATION_RECEIPT_MISSING');",
    replace: 'if (!contReceipt) return null;',
  },
  {
    id: 'RM_11_BYPASS_PRIMARY_SEED_DUPLICATE',
    file: 'evaluator.mjs',
    pattern: '^9\\.',
    find: "check(new Set(primaryPredictionSeeds).size === 3, 'PRIMARY_SEED_DUPLICATE');",
    replace: '// bypassed',
  },
  {
    id: 'RM_12_BYPASS_PRIMARY_SEED_REGISTERED',
    file: 'evaluator.mjs',
    pattern: '^9\\.',
    find: "  check(\n    REGISTERED_PRIMARY_SEEDS.every(s => primaryPredictionSeeds.includes(s)),\n    'PRIMARY_SEEDS_NOT_REGISTERED'\n  );",
    replace: '// bypassed',
  },
  {
    id: 'RM_13_BYPASS_36_DISTINCT_PRIMARY_RECORDS',
    file: 'evaluator.mjs',
    pattern: '^9\\.',
    find: "    if (!rec || rec.status !== 'SUCCESS') {\n      reasons.push(`MISSING_OR_FAILED_PRIMARY_RECORD:${role.roleKey}`);\n      continue;\n    }",
    replace: "    if (!rec || rec.status !== 'SUCCESS') {\n      continue;\n    }",
  },
  {
    id: 'RM_14_BYPASS_OFFLINE_PLAN_PREFLIGHT',
    file: 'runner.mjs',
    pattern: '^10\\.',
    find: 'validateOfflinePlanBeforeAttempt(offlinePlan, expectedOfflinePlan);',
    replace: '// bypassed',
  },
  {
    id: 'RM_15_BYPASS_OFFLINE_CONTINUATION_GATE',
    file: 'runner.mjs',
    pattern: '^11\\.',
    find: "      verifyContinuationApproval(continuationReceipt, {\n        expectedPacketSha256: packetSha256,\n        expectedFromBatch,\n        expectedToBatch: slotId,\n        expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,\n        expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,\n        expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,\n        expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,\n        expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,\n        expectedPriorObservedPostAckMs: priorBatchEvidence.observedPostAckMs ?? null,\n        isDryRunForTestOnly,\n      });",
    replace: '      // bypassed',
  },
  {
    id: 'RM_16_BYPASS_OPTION_C_OFFLINE_RECORD_CAP',
    file: 'storage-store.mjs',
    pattern: '^12\\.',
    find: "    check(\n      buf.length <= maxOfflineRecordBytes,\n      `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`\n    );",
    replace: '// bypassed',
  },
  {
    id: 'RM_17_TRUST_CALLER_RETAINED_ROLE_KEYS',
    file: 'runner.mjs',
    pattern: '^13\\.',
    find: "        check(\n          setsEqual(retainedRoleKeys, initialDiskScan.retainedRoleKeys),\n          `RETAINED_ROLE_KEYS_MISMATCH_DISK:claimed=${retainedRoleKeys.size}:verified=${initialDiskScan.retainedRoleKeys.size}`\n        );",
    replace: '        // bypassed',
  },
  {
    id: 'RM_18_OMIT_FINAL_DISK_RECONCILIATION',
    file: 'runner.mjs',
    pattern: '^16\\.',
    find: "      finalDiskScan = store.scanAndVerifyPersistedOfflineStore({\n        expectedRolesMap,\n        expectedPacketSha256: packetSha256,\n        expectedFitHashByTierFamily,\n        allowedSlotIds: slotId === 'offline-1' ? ['offline-1'] : ['offline-1', 'offline-2'],\n      });",
    replace: "      finalDiskScan = {\n        retainedByRoleKey: initialDiskScan.retainedByRoleKey,\n        persistedTotalCount: 252,\n        persistedSuccessCount: 252,\n        persistedErrorCount: 0,\n        unresolvedInterruptedCount: 0,\n        missingRoleCount: 0,\n        storeRecordsHash: initialDiskScan.storeRecordsHash,\n      };",
  },
  {
    id: 'RM_19_ACCEPT_PARTIAL_251_COMPLETION',
    file: 'runner.mjs',
    pattern: '^16\\.',
    find: "    const all252OutcomesRetained =\n      !retainedSubsetTampered &&\n      finalDiskScan != null &&\n      finalDiskScan.persistedTotalCount === 252 &&\n      finalDiskScan.unresolvedInterruptedCount === 0 &&\n      finalDiskScan.missingRoleCount === 0;",
    replace: "    const all252OutcomesRetained =\n      !retainedSubsetTampered &&\n      finalDiskScan != null &&\n      finalDiskScan.persistedTotalCount >= 251 &&\n      finalDiskScan.unresolvedInterruptedCount === 0;",
  },
  {
    id: 'RM_20_REUSE_C_MEAN_FOR_V',
    file: 'planner.mjs',
    pattern: '^22\\.',
    find: "const fit = unit.family === 'C' ? lockedFitC : lockedFitV;",
    replace: 'const fit = { ...lockedFitC, family: unit.family };',
  },
  {
    id: 'RM_21_HARDCODE_22MS_INSTEAD_OF_LOCKED_FIT_MEANS',
    file: 'planner.mjs',
    pattern: '^17\\.',
    find: 'rateRps = (unit.rhoNum * 1000) / lockedFit.totalMeanMs;',
    replace: 'rateRps = (unit.rhoNum * 1000) / 22.0;',
  },
  {
    id: 'RM_22_OMIT_TRANSIENT_OVERLAP_BYTES',
    file: 'storage-store.mjs',
    pattern: '^18\\.',
    find: 'const capturePeak = running + lockDelta + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL;',
    replace: 'const capturePeak = running + colBytes;',
  },
  {
    id: 'RM_23_OMIT_CUMULATIVE_BATCH_GROWTH',
    file: 'storage-store.mjs',
    pattern: '^17\\.',
    find: '      running += gp.serializedBytes + MON + colBytes;\n      track(`${gp.unitId}:capture`, capturePeak, running);',
    replace: '      track(`${gp.unitId}:capture`, capturePeak, running);',
  },
  {
    id: 'RM_24_BYPASS_COLLECTION_HEADER_CAP',
    file: 'storage-store.mjs',
    pattern: '^18\\.',
    find: "    check(\n      headerBuf.length <= OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes,\n      `COLLECTION_HEADER_CAP_EXCEEDED:${unitId}:${headerBuf.length}`\n    );",
    replace: '// bypassed',
  },
  {
    id: 'RM_25_ADMIT_STORAGE_AFTER_ATTEMPT_CONSUMPTION',
    file: 'runner.mjs',
    pattern: '^20\\.',
    find: "        check(\n          admissionRecord.admitted,\n          `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${batchId}:peak=${admissionRecord.projectedPeakBytes}:cap=${admissionRecord.capBytes}:shortfall=${admissionRecord.shortfallBytes}`\n        );",
    replace: '// bypassed',
  },
  {
    id: 'RM_26_TRUST_CALLER_FIT_MEANS_AFTER_HASH_CHECK',
    file: 'storage-store.mjs',
    pattern: '^21\\.',
    find: "    check(\n      JSON.stringify(canonical(lockedFitC)) === JSON.stringify(canonical(reconstructedFitC)),\n      'LOCKED_FIT_C_BODY_MISMATCH'\n    );",
    replace: '// bypassed',
  },
  {
    id: 'RM_27_BYPASS_PERSISTED_FIT_EVIDENCE_REQUIREMENT',
    file: 'storage-store.mjs',
    pattern: '^22\\.',
    find: "  const persisted = store.loadAndVerifyPersistedFitSegments({\n    expectedPacketSha256: packetSha256,\n    isDryRunForTestOnly,\n    allowedActiveLockInvocationId,\n  });\n  const reconstructedFitC = persisted.reconstructedFitC;\n  const reconstructedFitV = persisted.reconstructedFitV;",
    replace: "  const persisted = { fitEvidenceHash: '0'.repeat(64) };\n  const reconstructedFitC = lockedFitC ?? buildLockedPooledFit(fitSegmentsC, 'C');\n  const reconstructedFitV = lockedFitV ?? buildLockedPooledFit(fitSegmentsV, 'V');",
  },
  {
    id: 'RM_28_BYPASS_FULL_BATCH_UNIT_PLAN_BINDING',
    file: 'runner.mjs',
    pattern: '^22\\.',
    find: '          for (const field of CANONICAL_HELDOUT_UNIT_FIELDS) {\n            check(act[field] === exp[field], `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${exp.unitId}:${field}`);\n          }',
    replace: '          // bypassed',
  },
  {
    id: 'RM_29_BYPASS_PRIOR_STORE_RECORDS_HASH_CHECK',
    file: 'runner.mjs',
    pattern: '^23\\.',
    find: "        check(\n          priorTx.storeRecordsHash === initialDiskScan.storeRecordsHash,\n          `PRIOR_STORE_RECORDS_HASH_MISMATCH:expected=${priorTx.storeRecordsHash}:actual=${initialDiskScan.storeRecordsHash}`\n        );",
    replace: '// bypassed',
  },
  {
    id: 'RM_30_ALLOW_MISSING_STORE_RECORDS_HASH_FALLBACK',
    file: 'runner.mjs',
    pattern: '^23\\.',
    find: "        check(\n          typeof priorTx.storeRecordsHash === 'string' && /^[a-f0-9]{64}$/.test(priorTx.storeRecordsHash),\n          'PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID'\n        );",
    replace: '        if (!priorTx.storeRecordsHash) { /* fallback allowed */ }',
  },
  {
    id: 'RM_31_BYPASS_RETAINED_SUBSET_FINAL_REVALIDATION',
    file: 'runner.mjs',
    pattern: '^24\\.',
    find: "      // Re-verify the entire original retained subset was not mutated mid-invocation.\n      const finalRetainedSubset = new Map();\n      for (const [rk, origRec] of initialDiskScan.retainedByRoleKey.entries()) {\n        const curRec = finalDiskScan.retainedByRoleKey.get(rk);\n        if (\n          curRec == null ||\n          curRec.recordHash !== origRec.recordHash ||\n          curRec.status !== origRec.status ||\n          curRec.slotId !== origRec.slotId ||\n          curRec.invocationId !== origRec.invocationId ||\n          curRec.fitHash !== origRec.fitHash ||\n          curRec.inputHash !== origRec.inputHash ||\n          curRec.errorCode !== origRec.errorCode\n        ) {\n          retainedSubsetTampered = true;\n          throw new Error(`RETAINED_SUBSET_MUTATED_MID_INVOCATION:${rk}`);\n        }\n        finalRetainedSubset.set(rk, curRec);\n      }\n      if (hashRecordSubset(finalRetainedSubset) !== initialDiskScan.storeRecordsHash) {\n        retainedSubsetTampered = true;\n        throw new Error('RETAINED_SUBSET_MUTATED_MID_INVOCATION:HASH');\n      }",
    replace: '      // bypassed',
  },
  {
    id: 'RM_32_BYPASS_EXCLUSIVE_STUDY_LOCK',
    file: 'runner.mjs',
    pattern: '^24\\.',
    find: '      studyLock = store.acquireStudyLock({ unitId: slotId, invocationId, packetSha256 });',
    replace: '      studyLock = null;',
  },
  // --- P5 Blocker A & Blocker B mutations ---
  {
    id: 'RM_33_BYPASS_POST_ACK_TRANSCRIPT_DEADLINE',
    file: 'runner.mjs',
    pattern: '^25\\.',
    find: '  } else if (!effectiveError && transcriptWriteElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {\n    effectiveError = `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${transcriptWriteElapsedMs}`;',
    replace: '  } else if (false) {\n    effectiveError = `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${transcriptWriteElapsedMs}`;',
  },
  {
    id: 'RM_34_BYPASS_PRECOMMIT_FINALIZATION_DEADLINE',
    file: 'storage-store.mjs',
    pattern: '^25\\.',
    find: "    if (typeof preCommitDeadlineCheck === 'function') preCommitDeadlineCheck(absPath, tmpPath);",
    replace: '    // bypassed',
  },
  {
    id: 'RM_35_BYPASS_PREDECESSOR_FINALIZATION_REQUIRED',
    file: 'storage-store.mjs',
    pattern: '^25\\.',
    find: '    check(finExists, `PREDECESSOR_FINALIZATION_MISSING_ON_DISK:${unitId}`);',
    replace: '    if (!finExists) return freeze({ attempt: parsedAtt, transcript: parsedTx, finalization: null, attemptSha256: actualAttSha, transcriptSha256: actualTxSha, finalizationSha256: null });',
  },
  {
    id: 'RM_36_BYPASS_FINALIZATION_CONFLICT_REJECTION',
    file: 'storage-store.mjs',
    pattern: '^25\\.',
    find: "      if (obsExists || grantExists || parsedConflict?.status !== 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH') {\n        throw new Error(`PREDECESSOR_FINALIZATION_CONFLICT:${unitId}`);\n      }",
    replace: '      // bypassed conflict check',
  },
  {
    id: 'RM_37_BYPASS_FIT_RECONSTRUCTION_FINALIZATION',
    file: 'storage-store.mjs',
    pattern: '^25\\.',
    find: "      const verified = verifyAuthoritativeUnitCompletion(batchId, {\n        expectedPacketSha256,\n        isDryRunForTestOnly,\n        requiredOnDisk: true,\n        allowedActiveLockInvocationId,\n      });\n      const tx = verified.transcript;",
    replace: "      const txPath = path.join(studyDir, 'process-evidence', `${batchId}.process-transcript.json`);\n      const tx = JSON.parse(fsOps.readFileSync(txPath, 'utf8'));\n      const verified = { transcript: tx, finalizationSha256: '0'.repeat(64) };",
  },
  {
    id: 'RM_38_BYPASS_STDOUT_CANONICAL_PATH_CHECK',
    file: 'storage-store.mjs',
    pattern: '^27\\.',
    find: "      const canonicalColPath = path.resolve(studyDir, 'captures', `${safe}.collection.json`);\n      check(\n        typeof collectionPath === 'string' && path.resolve(collectionPath) === canonicalColPath,\n        `COLLECTION_PATH_NOT_CANONICAL_UNIT:${unitId}`\n      );",
    replace: '      const canonicalColPath = path.resolve(collectionPath);',
  },
  {
    id: 'RM_39_BYPASS_STDOUT_ROW_COUNT_CHECK',
    file: 'storage-store.mjs',
    pattern: '^27\\.',
    find: '        check(\n          parsed.rows.length === linesWritten,\n          `COLLECTION_ROW_COUNT_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}:expected=${linesWritten}:actual=${parsed.rows.length}`\n        );',
    replace: '        // bypassed',
  },
  {
    id: 'RM_40_BYPASS_STDOUT_ORDERED_ROWS_DIGEST',
    file: 'storage-store.mjs',
    pattern: '^27\\.',
    find: 'check(actualRowsHash === expectedOrderedRowsHash, `COLLECTION_ROWS_DIGEST_MISMATCH_FOR_STDOUT_DISPOSE:${unitId}`);',
    replace: '// bypassed',
  },
  // --- P6 Blocker A & Blocker B mutations ---
  {
    id: 'RM_41_SELF_CERTIFY_FINALIZATION_AS_ELIGIBLE',
    file: 'runner.mjs',
    pattern: '^29\\.',
    find: "      {\n        authority: 'WORKER_PROVISIONAL_FINALIZER',\n        status: 'PROVISIONAL_AWAITING_OBSERVER',\n        eligibleForContinuation: false,",
    replace: "      {\n        authority: 'WORKER_PROVISIONAL_FINALIZER',\n        status: 'PROVISIONAL_AWAITING_OBSERVER',\n        eligibleForContinuation: true,",
  },
  {
    id: 'RM_42_BYPASS_OBSERVER_ACK_REQUIRED_ON_DISK',
    file: 'storage-store.mjs',
    pattern: '^29\\.',
    find: '    check(obsExists, `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:${unitId}`);',
    replace: '    if (!obsExists) return freeze({ attempt: parsedAtt, transcript: parsedTx, finalization: parsedFin, observerAck: null, attemptSha256: actualAttSha, transcriptSha256: actualTxSha, finalizationSha256: actualFinSha, observerAckSha256: null, observedPostAckElapsedMs: 0 });',
  },
  {
    id: 'RM_43_BYPASS_OBSERVER_ACK_DIGEST_BINDING',
    file: 'storage-store.mjs',
    pattern: '^30\\.',
    find: '    check(parsedObs.finalizationSha256 === actualFinSha, `PREDECESSOR_OBSERVER_ACK_FINALIZATION_HASH_MISMATCH:${unitId}`);',
    replace: '    // bypassed',
  },
  {
    id: 'RM_44_BYPASS_LIVE_OBSERVER_PREFLIGHT',
    file: 'runner.mjs',
    pattern: '^30\\.',
    find: "      if (!isDryRunForTestOnly) {\n        check(typeof completionObserver === 'function', 'INDEPENDENT_OBSERVER_REQUIRED_IN_LIVE_MODE');\n        check(completionObserver.isSyntheticTestOnly !== true, 'SYNTHETIC_OBSERVER_FORBIDDEN_IN_LIVE_MODE');\n        check(store.hasVerifiedNonDeletablePinProvider() === true, 'COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE');",
    replace: "      if (!isDryRunForTestOnly) {\n        // bypassed\n        check(store.hasVerifiedNonDeletablePinProvider() === true, 'COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE');",
  },
  {
    id: 'RM_45_BYPASS_CONTINUATION_OBSERVER_ACK_BINDING',
    file: 'runner.mjs',
    pattern: '^30\\.',
    find: "  check(\n    typeof contReceipt.priorObserverAckSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorObserverAckSha256),\n    'CONTINUATION_OBSERVER_ACK_HASH_REQUIRED'\n  );",
    replace: '  // bypassed',
  },
  {
    id: 'RM_46_DISPOSE_USING_STALE_PATH_READ',
    file: 'storage-store.mjs',
    pattern: '^31\\.',
    find: '        const colBuf = readAllFromFd(colFd, fsOps);',
    replace: '        const colBuf = fsOps.readFileSync(canonicalColPath);',
  },
  {
    id: 'RM_47_BYPASS_LIVE_NON_DELETABLE_PIN_GATE',
    file: 'storage-store.mjs',
    pattern: '^31\\.',
    find: '      check(pinOk, `COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:${unitId}`);',
    replace: '      // bypassed',
  },
  {
    id: 'RM_48_BYPASS_RUNNER_STDOUT_WRITER_OWNERSHIP',
    file: 'runner.mjs',
    pattern: '^31\\.',
    find: '          check(store.isOwnedStdoutWriter(outcome.stdoutWriter, unit.unitId), `STDOUT_WRITER_NOT_STORE_OWNED:${unit.unitId}`);',
    replace: '          // bypassed',
  },
  // --- P7 Fix A (Authoritative Completion) & Fix B (Trusted Pin Through Unlink) mutations ---
  {
    id: 'RM_49_RETURN_FAILED_ON_POST_RENAME_ACK_IO_ERROR',
    file: 'runner.mjs',
    pattern: '^33\\.',
    find: "  const postErrMsg = String(obsErr?.message ?? obsErr);\n  return freeze({\n    status: 'VERIFIED_COMPLETED',\n    eligibleForContinuation: true,",
    replace: "  const postErrMsg = String(obsErr?.message ?? obsErr);\n  return freeze({\n    status: 'FAILED',\n    eligibleForContinuation: false,",
  },
  {
    id: 'RM_50_ACCEPT_UNCONFIRMED_ACK_WITH_MISMATCHED_INVOCATION',
    file: 'storage-store.mjs',
    pattern: '^34\\.',
    find: '      check(parsedAtt.invocationId === expectedInvocationId, `PREDECESSOR_ATTEMPT_INVOCATION_MISMATCH:${unitId}`);\n      check(parsedObs.invocationId === expectedInvocationId, `PREDECESSOR_OBSERVER_ACK_EXPECTED_INVOCATION_MISMATCH:${unitId}`);',
    replace: '      // bypassed',
  },
  {
    id: 'RM_51_BYPASS_OBSERVER_DECISION_IN_FIT_RECONSTRUCTION',
    file: 'storage-store.mjs',
    pattern: '^33\\.',
    find: "      const verified = verifyAuthoritativeUnitCompletion(batchId, {\n        expectedPacketSha256,\n        isDryRunForTestOnly,\n        requiredOnDisk: true,\n        allowedActiveLockInvocationId,\n      });",
    replace: "      const txPathRec = path.join(studyDir, 'process-evidence', `${batchId}.process-transcript.json`);\n      const verified = { transcript: JSON.parse(fsOps.readFileSync(txPathRec, 'utf8')), finalizationSha256: '0'.repeat(64), observerAckSha256: '0'.repeat(64) };",
  },
  {
    id: 'RM_52_SKIP_OBSERVER_ACK_ATTEMPT_DIGEST_BINDING',
    file: 'storage-store.mjs',
    pattern: '^34\\.',
    find: '    check(parsedObs.attemptSha256 === actualAttSha, `PREDECESSOR_OBSERVER_ACK_ATTEMPT_HASH_MISMATCH:${unitId}`);',
    replace: '    // bypassed',
  },
  {
    id: 'RM_53_SKIP_OBSERVER_MONOTONIC_TIMING_BINDING',
    file: 'storage-store.mjs',
    pattern: '^34\\.',
    find: "    check(\n      parsedObs.observedPostAckElapsedMs >= parsedObs.workerPostAckElapsedMs,\n      `PREDECESSOR_OBSERVER_ACK_CLOCK_REGRESSION:${unitId}`\n    );",
    replace: '    // bypassed',
  },
  {
    id: 'RM_54_BYPASS_RECONCILIATION_REVOCATION_ON_READ_ERROR',
    file: 'runner.mjs',
    pattern: '^34\\.',
    find: '    try {\n      const remRes = store.removeUnverifiedObserverAck(unitId);\n      ackRemoved = remRes?.existedBefore === true && remRes?.removed === true;\n    } catch (remErr) {',
    replace: "    if (recMsg.includes('EIO_ACK_READBACK')) return freeze({ status: 'FAILED', eligibleForContinuation: false, observerAckSha256: null, continuationGrantSha256: null, observedPostAckElapsedMs: null, error: recMsg, postPublishDiagnostic: obsMsg, observerReconciliation: freeze({ outcome: 'BYPASSED', authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT, publicationFailed: true, reconciledFromDisk: false }) });\n    try {\n      const remRes = store.removeUnverifiedObserverAck(unitId);\n      ackRemoved = remRes?.existedBefore === true && remRes?.removed === true;\n    } catch (remErr) {",
  },
  {
    id: 'RM_55_ALLOW_UNPINNED_DISPOSAL_BY_DEFAULT_OR_FALSE',
    file: 'storage-store.mjs',
    pattern: '^35\\.',
    find: '      check(requireNonDeletablePin !== false, `UNPINNED_DISPOSAL_FORBIDDEN:${unitId}`);',
    replace: '      // bypassed',
  },
  {
    id: 'RM_56_IGNORE_FALSE_PIN_INTACT_CHECK',
    file: 'storage-store.mjs',
    pattern: '^35\\.',
    find: '            status = pin.assertPinIntact();\n          } catch (pinErr) {',
    replace: '            status = pin.assertPinIntact();\n            if (status === false) return;\n          } catch (pinErr) {',
  },
  {
    id: 'RM_57_IGNORE_THROWN_PIN_INTACT_CHECK',
    file: 'storage-store.mjs',
    pattern: '^35\\.',
    find: '          } catch (pinErr) {\n            throw new Error(`COLLECTION_PIN_INTACT_CHECK_THREW:${unitId}:${stage}:${String(pinErr?.message ?? pinErr)}`);\n          }',
    replace: '          } catch {\n            return;\n          }',
  },
  {
    id: 'RM_58_RELEASE_PIN_BEFORE_RAW_UNLINK',
    file: 'storage-store.mjs',
    pattern: '^35\\.',
    find: '          fsOps.unlinkSync(absPath);',
    replace: '          pin.release();\n          fsOps.unlinkSync(absPath);',
  },
  {
    id: 'RM_59_ACCEPT_INEFFECTIVE_UNTRUSTED_PIN_PROVIDER',
    file: 'storage-store.mjs',
    pattern: '^35\\.',
    find: '      check(providerMeta != null, `COLLECTION_PIN_PROVIDER_UNTRUSTED:${unitId}`);',
    replace: '      // bypassed',
  },
  {
    id: 'RM_60_DELETE_RAW_AFTER_FAILED_PRE_UNLINK_CHECK',
    file: 'storage-store.mjs',
    pattern: '^36\\.',
    find: '          check(sha256Buffer(vBuf) === expectedCollectionSha256, `COLLECTION_MODIFIED_BEFORE_STDOUT_UNLINK:${unitId}`);',
    replace: '          // bypassed',
  },
  // --- P8 Fix 1 (Authoritative Reconciliation & Lookup) & Fix 2 (Post-Unlink Recovery) mutations ---
  {
    id: 'RM_61_PASS_UNTRUSTED_CALLBACK_DIGEST_TO_DISK_VERIFIER',
    file: 'runner.mjs',
    pattern: '^37\\.',
    find: '      expectedInvocationId: invocationId,\n      isDryRunForTestOnly,\n      requiredOnDisk: true,',
    replace: '      expectedInvocationId: invocationId,\n      expectedObserverAckSha256: obsErr ? null : (obsRes?.observerAckSha256 ?? null),\n      isDryRunForTestOnly,\n      requiredOnDisk: true,',
  },
  {
    id: 'RM_62_PASS_UNTRUSTED_CALLBACK_TIMING_TO_DISK_VERIFIER',
    file: 'runner.mjs',
    pattern: '^37\\.',
    find: '      expectedFinalizationSha256: finalized.finalizationSha256,\n      expectedInvocationId: invocationId,',
    replace: '      expectedFinalizationSha256: finalized.finalizationSha256,\n      expectedObservedPostAckMs: obsErr ? null : (obsRes?.observedPostAckElapsedMs ?? null),\n      expectedInvocationId: invocationId,',
  },
  {
    id: 'RM_63_SKIP_CALLBACK_MISMATCH_DIAGNOSTIC',
    file: 'runner.mjs',
    pattern: '^37\\.',
    find: '      postPublishDiagnostic: mismatchDetail,',
    replace: '      postPublishDiagnostic: null,',
  },
  {
    id: 'RM_64_USE_EXISTSSYNC_FOR_OBSERVER_ACK_LOOKUP',
    file: 'storage-store.mjs',
    pattern: '^37\\.',
    find: '    const obsProbe = statIfPresent(obsPath, fsOps);',
    replace: '    const obsProbe = fsOps.existsSync(obsPath) ? { exists: true, stat: fsOps.lstatSync(obsPath) } : { exists: false, stat: null };',
  },
  {
    id: 'RM_65_GATE_ACK_REMOVAL_ON_EXISTSSYNC',
    file: 'storage-store.mjs',
    pattern: '^37\\.',
    find: '    let existedBefore = true;\n    try {\n      fsOps.unlinkSync(obsPath);',
    replace: '    let existedBefore = true;\n    try {\n      if (!fsOps.existsSync(obsPath)) { existedBefore = false; } else { fsOps.unlinkSync(obsPath); }',
  },
  {
    id: 'RM_66_THROW_ON_POST_UNLINK_READ_IO_ERROR_DESPITE_INTACT_PIN',
    file: 'storage-store.mjs',
    pattern: '^38\\.',
    find: '        if (postReadErr != null) {',
    replace: '        if (postReadErr != null) {\n          throw postReadErr;',
  },
  // --- P9 Fix 1 (Unconditional Revocation on Missing Lookups) & Fix 2 (Post-Unlink Throw Reconciliation) mutations ---
  {
    id: 'RM_67_TREAT_TRANSCRIPT_MISSING_AS_DEFINITIVE_WITHOUT_REVOCATION',
    file: 'runner.mjs',
    pattern: '^39\\.',
    find: "  const isAckMissingErr = recMsg.startsWith('PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK');",
    replace: '  if (recMsg.startsWith("PREDECESSOR_TRANSCRIPT_MISSING_ON_DISK")) {\n    return freeze({ status: "FAILED", eligibleForContinuation: false, observerAckSha256: null, observedPostAckElapsedMs: null, error: `OBSERVER_ACK_FAILED:${recMsg}`, postPublishDiagnostic: obsMsg, observerReconciliation: freeze({ outcome: "PUBLICATION_INVALID_ON_DISK", authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT, publicationFailed: true, reconciledFromDisk: true, postPublishError: obsMsg }) });\n  }\n  const isAckMissingErr = recMsg.startsWith(\'PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK\');',
  },
  {
    id: 'RM_68_TREAT_FINALIZATION_MISSING_AS_DEFINITIVE_WITHOUT_REVOCATION',
    file: 'runner.mjs',
    pattern: '^39\\.',
    find: '  const isValidationFailure = !isAckMissingErr && isDeterministicValidationError(recMsg);',
    replace: '  if (recMsg.startsWith("PREDECESSOR_FINALIZATION_MISSING_ON_DISK")) {\n    return freeze({ status: "FAILED", eligibleForContinuation: false, observerAckSha256: null, observedPostAckElapsedMs: null, error: `OBSERVER_ACK_FAILED:${recMsg}`, postPublishDiagnostic: obsMsg, observerReconciliation: freeze({ outcome: "PUBLICATION_INVALID_ON_DISK", authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT, publicationFailed: true, reconciledFromDisk: true, postPublishError: obsMsg }) });\n  }\n  const isValidationFailure = !isAckMissingErr && isDeterministicValidationError(recMsg);',
  },
  {
    id: 'RM_69_SKIP_UNLINK_ERROR_DISK_RECONCILIATION',
    file: 'storage-store.mjs',
    pattern: '^40\\.',
    find: '        if (unlinkErr == null) {',
    replace: '        if (unlinkErr != null) { throw unlinkErr; }\n        if (unlinkErr == null) {',
  },
  {
    id: 'RM_70_REPORT_RAW_DELETED_FALSE_AFTER_POST_UNLINK_THROW',
    file: 'storage-store.mjs',
    pattern: '^40\\.',
    find: '          rawState = \'RAW_DELETED_DESPITE_UNLINK_ERROR\';',
    replace: '          rawDeleted = false;\n          rawState = \'RAW_STILL_PRESENT\';',
  },
  {
    id: 'RM_71_MASK_UNCERTAIN_RAW_PROBE_AS_FALSE',
    file: 'storage-store.mjs',
    pattern: '^40\\.',
    find: "          if (corr.classification !== 'UNANIMOUS_ABSENT') {\n            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' });\n            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' }); } catch { /* write-ahead reservation remains intact */ }\n            rawDeleted = null;",
    replace: "          if (corr.classification !== 'UNANIMOUS_ABSENT') {\n            uncertainRawReservations.set(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' });\n            try { writeRawReservation(unitId, { absPath, bytesWritten, maxTotalBytes, state: 'RAW_DELETION_UNCERTAIN' }); } catch { /* write-ahead reservation remains intact */ }\n            rawDeleted = false;\n            rawDeletionUncertain = false;\n            rawState = 'RAW_STILL_PRESENT';",
  },
  {
    id: 'RM_72_SKIP_PIN_CHECK_ON_RECOVERED_POST_UNLINK_THROW',
    file: 'storage-store.mjs',
    pattern: '^40\\.',
    find: '        try {\n          verifyPinIntact(\'AFTER_UNLINK\');',
    replace: '        try {\n          if (!rawDeletedAfterUnlinkError) verifyPinIntact(\'AFTER_UNLINK\');',
  },
  // --- P10 Architectural Remediation mutations (RM_73 - RM_82) ---
  {
    id: 'RM_73_TREAT_OBSERVER_ERR_AS_NO_ACK_WITHOUT_CONFLICT',
    file: 'runner.mjs',
    pattern: '^41\\.',
    find: '  } else if (isAckMissingErr && obsErr != null) {',
    replace: '  } else if (isAckMissingErr && obsErr != null) {\n    return freeze({ status: "FAILED", eligibleForContinuation: false, observerAckSha256: null, observedPostAckElapsedMs: null, error: `OBSERVER_ACK_FAILED:${obsMsg ?? recMsg}`, postPublishDiagnostic: null, observerReconciliation: freeze({ outcome: "PUBLICATION_FAILED_NO_ACK", authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT, publicationFailed: true, reconciledFromDisk: true, postPublishError: null }) });',
  },
  {
    id: 'RM_74_TREAT_CONTRADICTORY_ENOENT_AS_PROVEN_ABSENCE',
    file: 'runner.mjs',
    pattern: '^41\\.',
    find: '      ackAbsenceProven = false;\n      reconciledFromDisk = false;\n    } else if (isAckMissingErr) {',
    replace: '      ackAbsenceProven = true;\n      reconciledFromDisk = true;\n    } else if (isAckMissingErr) {',
  },
  {
    id: 'RM_75_RELEASE_STUDY_LOCK_WHEN_CONFLICT_WRITE_FAILS',
    file: 'runner.mjs',
    pattern: '^41\\.',
    find: '          postAckStartMs,\n          isDryRunForTestOnly,\n          onUnreconcilableFailure: () => { retainStudyLock = true; },',
    replace: '          postAckStartMs,\n          isDryRunForTestOnly,\n          onUnreconcilableFailure: () => { retainStudyLock = false; },',
  },
  {
    id: 'RM_76_IGNORE_ACTIVE_STUDY_LOCK_ON_REOPEN',
    file: 'storage-store.mjs',
    pattern: '^41\\.',
    find: '      check(\n        allowedActiveLockInvocationId != null && parsedLock?.invocationId === allowedActiveLockInvocationId,\n        `PREDECESSOR_STUDY_LOCK_UNRESOLVED:${unitId}`\n      );',
    replace: '      // bypassed active study lock check',
  },
  {
    id: 'RM_77_ALLOW_CONFLICT_WITH_PRESENT_ACK',
    file: 'storage-store.mjs',
    pattern: '^41\\.',
    find: "      if (obsExists || grantExists || parsedConflict?.status !== 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH') {",
    replace: "      if (parsedConflict?.status !== 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH') {",
  },
  {
    id: 'RM_78_TREAT_SINGLE_LSTAT_ENOENT_AS_DELETED',
    file: 'storage-store.mjs',
    pattern: '^42\\.',
    find: '          const corr = corroborateRawAbsence(absPath);',
    replace: '          const singleProbe = (() => { try { return statIfPresent(absPath, fsOps).exists; } catch { return true; } })();\n          const corr = !singleProbe ? { classification: "UNANIMOUS_ABSENT", anyPresent: false, allPresent: false, allAbsent: true, anyError: null, detail: "single" } : corroborateRawAbsence(absPath);',
  },
  {
    id: 'RM_79_IGNORE_SILENT_NOOP_UNLINK',
    file: 'storage-store.mjs',
    pattern: '^42\\.',
    find: '          if (confirmProbe?.exists === true || confirmInDir === true) {',
    replace: '          if (false) {',
  },
  {
    id: 'RM_80_OMIT_UNCERTAIN_RAW_STORAGE_RESERVATION',
    file: 'storage-store.mjs',
    pattern: '^42\\.',
    find: '      const floor = Math.max(entry.bytesWritten, entry.maxTotalBytes);',
    replace: '      const floor = 0;',
  },
  {
    id: 'RM_81_OMIT_FAILED_UNIT_CLEANUP_FROM_TRANSCRIPT',
    file: 'runner.mjs',
    pattern: '^42\\.',
    find: '        completedUnits,\n        failedUnitCleanup,',
    replace: '        completedUnits,\n        failedUnitCleanup: null,',
  },
  {
    id: 'RM_82_ALLOW_ATTEMPT_SHORT_WRITE_COMMIT',
    file: 'storage-store.mjs',
    pattern: '^44\\.',
    find: '    check(\n      Number.isInteger(written) && written > 0,\n      `SHORT_WRITE:${label}:written=${written}:offset=${offset}:expected=${buf.length}`\n    );',
    replace: '    if (written === 0) return buf.length;',
  },
  // --- P11 Positive-Only Continuation Grant & Durable Raw Reservation mutations (RM_83 - RM_92) ---
  {
    id: 'RM_83_BYPASS_CONTINUATION_GRANT_REQUIRED_ON_DISK',
    file: 'storage-store.mjs',
    pattern: '^45\\.',
    find: '    check(base.grantProbe.exists, `PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK:${unitId}`);',
    replace: '    if (!base.grantProbe.exists) return freeze({ authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT, attempt: base.attempt, transcript: base.transcript, finalization: base.finalization, observerAck: base.observerAck, continuationGrant: null, attemptSha256: base.attemptSha256, transcriptSha256: base.transcriptSha256, finalizationSha256: base.finalizationSha256, observerAckSha256: base.observerAckSha256, continuationGrantSha256: null, observedPostAckElapsedMs: base.observedPostAckElapsedMs });',
  },
  {
    id: 'RM_84_ALLOW_SELF_CERTIFIED_OBSERVER_ACK',
    file: 'storage-store.mjs',
    pattern: '^45\\.',
    find: '    check(parsedObs.eligibleForContinuation === false, `PREDECESSOR_OBSERVER_ACK_SELF_CERTIFIED_FORBIDDEN:${unitId}`);',
    replace: '    // bypassed',
  },
  {
    id: 'RM_85_BYPASS_CONTINUATION_GRANT_HASH_REQUIRED',
    file: 'runner.mjs',
    pattern: '^45\\.',
    find: "  check(\n    typeof contReceipt.priorContinuationGrantSha256 === 'string' && /^[a-f0-9]{64}$/.test(contReceipt.priorContinuationGrantSha256),\n    'CONTINUATION_GRANT_HASH_REQUIRED'\n  );",
    replace: '  // bypassed',
  },
  {
    id: 'RM_86_BYPASS_CONTINUATION_GRANT_DEADLINE_CHECK',
    file: 'runner.mjs',
    pattern: '^45\\.',
    find: '                check(\n                  elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,\n                  `CONTINUATION_GRANT_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`\n                );',
    replace: '                // bypassed',
  },
  {
    id: 'RM_87_RELEASE_LOCK_ON_AMBIGUOUS_GRANT_FAILURE',
    file: 'runner.mjs',
    pattern: '^45\\.',
    find: "      if (typeof onUnreconcilableFailure === 'function') {\n        onUnreconcilableFailure(grantErr);\n      }",
    replace: '      // bypassed lock retention on ambiguous grant failure',
  },
  {
    id: 'RM_88_SKIP_WRITE_AHEAD_RAW_RESERVATION',
    file: 'storage-store.mjs',
    pattern: '^46\\.',
    find: "    writeRawReservation(unitId, { absPath, bytesWritten: 0, maxTotalBytes, state: 'RAW_ACTIVE' });",
    replace: '    // bypassed write-ahead reservation',
  },
  {
    id: 'RM_89_SKIP_LOAD_PERSISTED_RAW_RESERVATIONS',
    file: 'storage-store.mjs',
    pattern: '^46\\.',
    find: '    if (resDirProbe.exists) {\n      check(!resDirProbe.stat.isSymbolicLink() && resDirProbe.stat.isDirectory(), \'RAW_RESERVATIONS_DIR_UNSAFE\');',
    replace: '    if (false) {\n      check(!resDirProbe.stat.isSymbolicLink() && resDirProbe.stat.isDirectory(), \'RAW_RESERVATIONS_DIR_UNSAFE\');',
  },
  {
    id: 'RM_90_SKIP_DIRECT_RESERVATION_PROBE_FALLBACK',
    file: 'storage-store.mjs',
    pattern: '^46\\.',
    find: '    for (const safe of candidateSafes) {',
    replace: '    for (const safe of []) {',
  },
  {
    id: 'RM_91_OMIT_PERSISTED_RESERVATION_WHEN_RAW_OMITTED',
    file: 'storage-store.mjs',
    pattern: '^46\\.',
    find: '        extra += Math.max(0, floor - seenSize);',
    replace: '        extra += 0;',
  },
  {
    id: 'RM_92_REVERT_FITTING_ADMISSION_TO_TOTAL_BYTES',
    file: 'storage-store.mjs',
    pattern: '^46\\.',
    find: "  const currentBytes = typeof store.getEffectiveChargedBytes === 'function'\n    ? store.getEffectiveChargedBytes()\n    : store.getTotalBytesUsed();\n  const lockDelta = typeof store.hasStudyLock === 'function' && store.hasStudyLock() ? 0 : STUDY_LOCK_MAX_BYTES;",
    replace: "  const currentBytes = store.getTotalBytesUsed();\n  const lockDelta = typeof store.hasStudyLock === 'function' && store.hasStudyLock() ? 0 : STUDY_LOCK_MAX_BYTES;",
  },
  {
    id: "RM_93_SKIP_RESERVATION_METADATA_CHARGE",
    file: "storage-store.mjs",
    pattern: "^47\\.",
    find: "extra += Math.max(0, size - (seenFiles.get(file) ?? 0));",
    replace: "extra += 0;",
  },
  {
    id: "RM_94_DOUBLE_COUNT_LISTED_METADATA",
    file: "storage-store.mjs",
    pattern: "^47\\.",
    find: "extra += Math.max(0, size - (seenFiles.get(file) ?? 0));",
    replace: "extra += size;",
  },
  {
    id: "RM_95_IGNORE_DIRECT_METADATA_SIZE",
    file: "storage-store.mjs",
    pattern: "^47\\.",
    find: "metadataSizes?.set(path.resolve(fullPath), st.size);",
    replace: "metadataSizes?.set(path.resolve(fullPath), st.size - 1);",
  },
  {
    id: "RM_96_DROP_RESTART_METADATA_PROBE",
    file: "storage-store.mjs",
    pattern: "^47\\.",
    find: "const merged = loadPersistedRawReservations(metadataSizes);",
    replace: "const merged = loadPersistedRawReservations();",
  },
  {
    id: "RM_97_DROP_LAST_RAW_BYTE",
    file: "storage-store.mjs",
    pattern: "^47\\.",
    find: "extra += Math.max(0, floor - seenSize);",
    replace: "extra += Math.max(0, floor - seenSize - 1);",
  },
];

function copyPilotTree(tmpRoot) {
  const pilotsDst = path.join(tmpRoot, 'calibration/region-lab/pilots');
  const pilotsSrc = path.join(ROOT, 'calibration/region-lab/pilots');
  fs.mkdirSync(pilotsDst, { recursive: true });
  for (const name of [
    'service-variability-confirmatory-r1',
    'service-variability-r2',
    'service-variability-r3-eng',
    'service-variability-r3-eng-v3',
    'service-variability-followup-r1',
    'service-variability-followup-exec-r1',
    'service-variability-diagnostics-r1',
  ]) {
    fs.cpSync(path.join(pilotsSrc, name), path.join(pilotsDst, name), { recursive: true });
  }
  const designDstDir = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-design-r1');
  fs.mkdirSync(designDstDir, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json'),
    path.join(designDstDir, 'design.json')
  );
  const execDstDir = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  fs.mkdirSync(execDstDir, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/fault-matrix.mjs'),
    path.join(execDstDir, 'fault-matrix.mjs')
  );
  const pkgUrl = pathToFileURL(path.join(ROOT, 'nest-boilerplate/nest-boilerplate/package.json')).href;
  for (const rel of ['service-variability-r2/contract.mjs', 'service-variability-r3-eng/eng-contract.mjs']) {
    const copyPath = path.join(pilotsDst, rel);
    const src = fs.readFileSync(copyPath, 'utf8').replace(
      "new URL('../../../../nest-boilerplate/nest-boilerplate/package.json', import.meta.url)",
      JSON.stringify(pkgUrl)
    );
    fs.writeFileSync(copyPath, src, 'utf8');
  }
}

function runTestSequential(testPath, cwd, { pattern = null, timeoutMs = TARGETED_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const args = ['--max-old-space-size=256', '--test', '--test-concurrency=1'];
    if (pattern) args.push(`--test-name-pattern=${pattern}`);
    args.push('--test-reporter=tap', testPath);
    const t0 = Date.now();
    const child = spawn(process.execPath, args, { cwd });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let spawnError = null;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, timeoutMs);
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', err => { spawnError = String(err?.message ?? err); });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, timedOut, spawnError, durationMs: Date.now() - t0, stdout, stderr });
    });
  });
}

function classifyRun(runRes) {
  const combined = `${runRes.stdout}\n${runRes.stderr}`;
  const testsMatch = combined.match(/^# tests (\d+)$/m);
  const testsExecutedCount = testsMatch ? Number(testsMatch[1]) : 0;
  if (runRes.spawnError) return { detected: false, detectionKind: 'INFRASTRUCTURE_ERROR', testsExecutedCount, detectedBy: runRes.spawnError };
  if (runRes.timedOut) return { detected: false, detectionKind: 'TIMEOUT', testsExecutedCount, detectedBy: `TIMED_OUT_AFTER_${runRes.durationMs}MS` };
  if (testsExecutedCount < 1) return { detected: false, detectionKind: 'INFRASTRUCTURE_ERROR', testsExecutedCount, detectedBy: 'ZERO_TESTS_EXECUTED' };
  if (runRes.status === 0) return { detected: false, detectionKind: 'ESCAPED', testsExecutedCount, detectedBy: null };
  if (/SyntaxError|ERR_MODULE_NOT_FOUND|ERR_INVALID_MODULE_SPECIFIER/.test(combined)) {
    return { detected: false, detectionKind: 'INVALID_MUTATION_SYNTAX_ERROR', testsExecutedCount, detectedBy: combined.slice(0, 180) };
  }
  const failMatch = combined.match(/not ok \d+ - [^\n]+/);
  return {
    detected: true,
    detectionKind: 'BEHAVIORAL',
    testsExecutedCount,
    detectedBy: failMatch ? failMatch[0].trim() : `EXIT_${runRes.status}`,
  };
}

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-runner-mut-'));
const results = [];
let baselinePassed = false;
let baselineDurationMs = 0;

try {
  // 1) Full 28-test baseline once in disposable copy (strictly sequential)
  const baseDir = path.join(tmpBase, 'baseline');
  copyPilotTree(baseDir);
  const baseTest = path.join(baseDir, 'calibration/region-lab/pilots/service-variability-confirmatory-r1/confirmatory.test.mjs');
  const baseRes = await runTestSequential(baseTest, baseDir, { pattern: null, timeoutMs: FULL_TIMEOUT_MS });
  baselineDurationMs = baseRes.durationMs;
  baselinePassed = baseRes.status === 0 && !baseRes.timedOut && !baseRes.spawnError;
  fs.rmSync(baseDir, { recursive: true, force: true });
  assert.equal(baselinePassed, true, `Baseline failed in disposable copy: status=${baseRes.status} timedOut=${baseRes.timedOut}\n${baseRes.stderr}`);

  // 2) Sequential (concurrency=1) mutations with targeted test first & automatic FULL 28-test fallback
  for (const m of MUTATIONS) {
    const mutDir = path.join(tmpBase, m.id);
    try {
      copyPilotTree(mutDir);
      const targetFile = path.join(mutDir, 'calibration/region-lab/pilots/service-variability-confirmatory-r1', m.file);
      const orig = fs.readFileSync(targetFile, 'utf8');
      const occurrences = orig.split(m.find).length - 1;
      if (occurrences !== 1) {
        results.push({
          id: m.id,
          file: m.file,
          syntaxOk: false,
          detected: false,
          detectionKind: 'INFRASTRUCTURE_ERROR',
          runMode: 'PRECHECK',
          durationMs: 0,
          detectedBy: `FIND_OCCURRENCES_${occurrences}`,
        });
        continue;
      }
      const mutated = orig.replace(m.find, m.replace);
      fs.writeFileSync(targetFile, mutated, 'utf8');

      const syntaxRes = spawnSync(process.execPath, ['--check', targetFile], { encoding: 'utf8' });
      if (syntaxRes.status !== 0) {
        results.push({
          id: m.id,
          file: m.file,
          syntaxOk: false,
          detected: false,
          detectionKind: 'INVALID_MUTATION_SYNTAX_ERROR',
          runMode: 'SYNTAX_CHECK',
          durationMs: 0,
          detectedBy: (syntaxRes.stderr || '').slice(0, 180),
        });
        continue;
      }

      const testPath = path.join(mutDir, 'calibration/region-lab/pilots/service-variability-confirmatory-r1/confirmatory.test.mjs');
      let runMode = 'TARGETED';
      let runRes = await runTestSequential(testPath, mutDir, { pattern: m.pattern, timeoutMs: TARGETED_TIMEOUT_MS });
      let cls = classifyRun(runRes);
      let totalDurationMs = runRes.durationMs;

      // Never declare ESCAPED without escalating to the full 28-test suite!
      if (cls.detectionKind === 'ESCAPED') {
        runMode = 'FULL_FALLBACK';
        runRes = await runTestSequential(testPath, mutDir, { pattern: null, timeoutMs: FULL_TIMEOUT_MS });
        cls = classifyRun(runRes);
        totalDurationMs += runRes.durationMs;
      }

      results.push({
        id: m.id,
        file: m.file,
        pattern: m.pattern,
        syntaxOk: true,
        runMode,
        durationMs: totalDurationMs,
        testsExecutedCount: cls.testsExecutedCount ?? 0,
        detected: cls.detected,
        detectionKind: cls.detectionKind,
        detectedBy: cls.detectedBy,
      });
      console.log(`${m.id}: ${cls.detectionKind} (${runMode}, ${totalDurationMs} ms)`);
    } finally {
      try { fs.rmSync(mutDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows handle release */ }
    }
  }
} finally {
  try { fs.rmSync(tmpBase, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows handle release */ }
}

const behavioralCount = results.filter(r => r.detected && r.detectionKind === 'BEHAVIORAL').length;
const survivorsCount = results.filter(r => r.detectionKind === 'ESCAPED').length;
const equivalentCount = results.filter(r => r.detectionKind === 'EQUIVALENT').length;
const syntaxErrorCount = results.filter(r => r.detectionKind === 'INVALID_MUTATION_SYNTAX_ERROR').length;
const timeoutCount = results.filter(r => r.detectionKind === 'TIMEOUT').length;
const infrastructureErrorCount = results.filter(r => r.detectionKind === 'INFRASTRUCTURE_ERROR').length;
const executedCounts = results.map(r => r.testsExecutedCount ?? 0);
const minTestsExecuted = executedCounts.length ? Math.min(...executedCounts) : 0;
const maxTestsExecuted = executedCounts.length ? Math.max(...executedCounts) : 0;
const totalTestsExecuted = executedCounts.reduce((a, b) => a + b, 0);

const report = {
  format: 'RL_SV_CONFIRMATORY_RUNNER_MUTATIONS_R1',
  executionMode: 'SEQUENTIAL_TARGETED_WITH_FULL_FALLBACK',
  concurrency: 1,
  oldSpaceMiB: 256,
  targetedTimeoutMs: TARGETED_TIMEOUT_MS,
  fullTimeoutMs: FULL_TIMEOUT_MS,
  runAt: new Date().toISOString(),
  baselinePassed,
  baselineDurationMs,
  mutationsTotal: results.length,
  mutationsDetectedBehavioral: behavioralCount,
  survivorsCount,
  equivalentCount,
  syntaxErrorCount,
  timeoutCount,
  infrastructureErrorCount,
  minTestsExecuted,
  maxTestsExecuted,
  totalTestsExecuted,
  allDetectedBehavioral:
    behavioralCount === results.length &&
    survivorsCount === 0 &&
    equivalentCount === 0 &&
    syntaxErrorCount === 0 &&
    timeoutCount === 0 &&
    infrastructureErrorCount === 0,
  results,
};
fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  mutationsTotal: report.mutationsTotal,
  mutationsDetectedBehavioral: report.mutationsDetectedBehavioral,
  survivorsCount: report.survivorsCount,
  equivalentCount: report.equivalentCount,
  syntaxErrorCount: report.syntaxErrorCount,
  timeoutCount: report.timeoutCount,
  infrastructureErrorCount: report.infrastructureErrorCount,
  minTestsExecuted: report.minTestsExecuted,
  maxTestsExecuted: report.maxTestsExecuted,
  totalTestsExecuted: report.totalTestsExecuted,
  allDetectedBehavioral: report.allDetectedBehavioral,
  baselineDurationMs: report.baselineDurationMs,
}, null, 2));
if (!report.allDetectedBehavioral) process.exit(1);
