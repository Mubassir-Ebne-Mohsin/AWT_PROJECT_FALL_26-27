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

const MUTATIONS = [
  {
    id: 'RM_01_BYPASS_SYNTHETIC_RECEIPT_REJECTION',
    file: 'runner.mjs',
    find: "check(receipt.syntheticTestOnly !== true, 'SYNTHETIC_RECEIPT_FORBIDDEN_IN_LIVE_MODE');",
    replace: '// bypassed',
  },
  {
    id: 'RM_02_BYPASS_PRELAUNCH_RAM_FLOOR',
    file: 'runner.mjs',
    find: 'check(host.availableMiB >= CONFIRMATORY_LIMITS.minAvailableBeforeMiB, `PRELAUNCH_RAM_BELOW_2048:${host.availableMiB}`);',
    replace: '// bypassed',
  },
  {
    id: 'RM_03_BYPASS_CLEANUP_VERIFICATION',
    file: 'runner.mjs',
    find: "check(outcome.activeAfter === 0 && outcome.pidsAfter === 0 && outcome.tempRemoved === true, 'CLEANUP_INCOMPLETE');",
    replace: '// bypassed',
  },
  {
    id: 'RM_04_BYPASS_HELDOUT_FIT_CONTAMINATION',
    file: 'pooled-fit.mjs',
    find: "check(seg.phase === 'fit', `HELDOUT_FIT_CONTAMINATION:${seg.cellId ?? 'UNKNOWN'}`);",
    replace: '// bypassed',
  },
  {
    id: 'RM_05_BYPASS_CROSS_FAMILY_FIT_GUARD',
    file: 'pooled-fit.mjs',
    find: 'check(seg.family === expectedFamily, `CROSS_FAMILY_FIT_CONTAMINATION:expected=${expectedFamily}:actual=${seg.family}`);',
    replace: '// bypassed',
  },
  {
    id: 'RM_06_RELAX_FIT_SAMPLE_FLOOR',
    file: 'pooled-fit.mjs',
    find: 'eligible.length >= CONFIRMATORY_LIMITS.minFitSamplesPerSegment,',
    replace: 'eligible.length >= 100,',
  },
  {
    id: 'RM_07_BYPASS_CONSTANT_CONTROL_PARITY',
    file: 'evaluator.mjs',
    find: 'check(hash(mMetricsList) === hash(dMetricsList), `CONSTANT_CONTROL_PARITY_FAILED:${cellId}`);',
    replace: '// bypassed',
  },
  {
    id: 'RM_08_RELAX_54_OF_54_PRIMARY_GATE',
    file: 'evaluator.mjs',
    find: "    distinctPrimaryRecordsValidCount === 36 &&\n    candidateDPassCount === CONFIRMATORY_LIMITS.requiredPrimaryPasses &&\n    totalCandidateDChecks === CONFIRMATORY_LIMITS.totalPrimaryChecks &&\n    valueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED' &&\n    reasons.length === 0;",
    replace: "    distinctPrimaryRecordsValidCount === 36 &&\n    candidateDPassCount >= 50 &&\n    totalCandidateDChecks === CONFIRMATORY_LIMITS.totalPrimaryChecks &&\n    valueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED';",
  },
  {
    id: 'RM_09_ALLOW_STORAGE_CAP_EXCEEDED',
    file: 'storage-store.mjs',
    find: 'projectedBytes <= maxNewStudyBytes,',
    replace: 'true,',
  },
  {
    id: 'RM_10_ALLOW_CONTINUATION_BYPASS',
    file: 'runner.mjs',
    find: "check(contReceipt && typeof contReceipt === 'object', 'CONTINUATION_RECEIPT_MISSING');",
    replace: 'if (!contReceipt) return null;',
  },
  {
    id: 'RM_11_BYPASS_PRIMARY_SEED_DUPLICATE',
    file: 'evaluator.mjs',
    find: "check(new Set(primaryPredictionSeeds).size === 3, 'PRIMARY_SEED_DUPLICATE');",
    replace: '// bypassed',
  },
  {
    id: 'RM_12_BYPASS_PRIMARY_SEED_REGISTERED',
    file: 'evaluator.mjs',
    find: "  check(\n    REGISTERED_PRIMARY_SEEDS.every(s => primaryPredictionSeeds.includes(s)),\n    'PRIMARY_SEEDS_NOT_REGISTERED'\n  );",
    replace: '// bypassed',
  },
  {
    id: 'RM_13_BYPASS_36_DISTINCT_PRIMARY_RECORDS',
    file: 'evaluator.mjs',
    find: "    if (!rec || rec.status !== 'SUCCESS') {\n      reasons.push(`MISSING_OR_FAILED_PRIMARY_RECORD:${role.roleKey}`);\n      continue;\n    }",
    replace: "    if (!rec || rec.status !== 'SUCCESS') {\n      continue;\n    }",
  },
  {
    id: 'RM_14_BYPASS_OFFLINE_PLAN_PREFLIGHT',
    file: 'runner.mjs',
    find: 'validateOfflinePlanBeforeAttempt(offlinePlan, expectedOfflinePlan);',
    replace: '// bypassed',
  },
  {
    id: 'RM_15_BYPASS_OFFLINE_CONTINUATION_GATE',
    file: 'runner.mjs',
    find: "      verifyContinuationApproval(continuationReceipt, {\n        expectedPacketSha256: packetSha256,\n        expectedFromBatch,\n        expectedToBatch: slotId,\n        expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,\n        expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,\n        isDryRunForTestOnly,\n      });",
    replace: '      // bypassed',
  },
  {
    id: 'RM_16_BYPASS_OPTION_C_OFFLINE_RECORD_CAP',
    file: 'storage-store.mjs',
    find: "    check(\n      buf.length <= maxOfflineRecordBytes,\n      `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`\n    );",
    replace: '// bypassed',
  },
  {
    id: 'RM_17_TRUST_CALLER_RETAINED_ROLE_KEYS',
    file: 'runner.mjs',
    find: "        check(\n          setsEqual(retainedRoleKeys, initialDiskScan.retainedRoleKeys),\n          `RETAINED_ROLE_KEYS_MISMATCH_DISK:claimed=${retainedRoleKeys.size}:verified=${initialDiskScan.retainedRoleKeys.size}`\n        );",
    replace: '        // bypassed',
  },
  {
    id: 'RM_18_OMIT_FINAL_DISK_RECONCILIATION',
    file: 'runner.mjs',
    find: "      finalDiskScan = store.scanAndVerifyPersistedOfflineStore({\n        expectedRolesMap,\n        expectedPacketSha256: packetSha256,\n        expectedFitHashByTierFamily,\n        allowedSlotIds: slotId === 'offline-1' ? ['offline-1'] : ['offline-1', 'offline-2'],\n      });",
    replace: "      finalDiskScan = {\n        retainedByRoleKey: initialDiskScan.retainedByRoleKey,\n        persistedTotalCount: 252,\n        persistedSuccessCount: 252,\n        persistedErrorCount: 0,\n        unresolvedInterruptedCount: 0,\n        missingRoleCount: 0,\n        storeRecordsHash: initialDiskScan.storeRecordsHash,\n      };",
  },
  {
    id: 'RM_19_ACCEPT_PARTIAL_251_COMPLETION',
    file: 'runner.mjs',
    find: "    const all252OutcomesRetained =\n      !retainedSubsetTampered &&\n      finalDiskScan != null &&\n      finalDiskScan.persistedTotalCount === 252 &&\n      finalDiskScan.unresolvedInterruptedCount === 0 &&\n      finalDiskScan.missingRoleCount === 0;",
    replace: "    const all252OutcomesRetained =\n      !retainedSubsetTampered &&\n      finalDiskScan != null &&\n      finalDiskScan.persistedTotalCount >= 251 &&\n      finalDiskScan.unresolvedInterruptedCount === 0;",
  },
  {
    id: 'RM_20_REUSE_C_MEAN_FOR_V',
    file: 'planner.mjs',
    find: 'const fit = unit.family === \'C\' ? lockedFitC : lockedFitV;',
    replace: 'const fit = { ...lockedFitC, family: unit.family };',
  },
  {
    id: 'RM_21_HARDCODE_22MS_INSTEAD_OF_LOCKED_FIT_MEANS',
    file: 'planner.mjs',
    find: 'rateRps = (unit.rhoNum * 1000) / lockedFit.totalMeanMs;',
    replace: 'rateRps = (unit.rhoNum * 1000) / 22.0;',
  },
  {
    id: 'RM_22_OMIT_TRANSIENT_OVERLAP_BYTES',
    file: 'storage-store.mjs',
    find: 'const capturePeak = running + lockDelta + gp.serializedBytes + MON + gp.arrivalCount * ROW + colBytes + FAIL;',
    replace: 'const capturePeak = running + colBytes;',
  },
  {
    id: 'RM_23_OMIT_CUMULATIVE_BATCH_GROWTH',
    file: 'storage-store.mjs',
    find: '      running += gp.serializedBytes + MON + colBytes;\n      track(`${gp.unitId}:capture`, capturePeak, running);',
    replace: '      track(`${gp.unitId}:capture`, capturePeak, running);',
  },
  {
    id: 'RM_24_BYPASS_COLLECTION_HEADER_CAP',
    file: 'storage-store.mjs',
    find: "    check(\n      headerBuf.length <= OPTION_C_SCHEMA_BOUNDS.maxCaptureHeaderBytes,\n      `COLLECTION_HEADER_CAP_EXCEEDED:${unitId}:${headerBuf.length}`\n    );",
    replace: '// bypassed',
  },
  {
    id: 'RM_25_ADMIT_STORAGE_AFTER_ATTEMPT_CONSUMPTION',
    file: 'runner.mjs',
    find: "        check(\n          admissionRecord.admitted,\n          `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${batchId}:peak=${admissionRecord.projectedPeakBytes}:cap=${admissionRecord.capBytes}:shortfall=${admissionRecord.shortfallBytes}`\n        );",
    replace: '// bypassed',
  },
  {
    id: 'RM_26_TRUST_CALLER_FIT_MEANS_AFTER_HASH_CHECK',
    file: 'storage-store.mjs',
    find: "    check(\n      JSON.stringify(canonical(lockedFitC)) === JSON.stringify(canonical(reconstructedFitC)),\n      'LOCKED_FIT_C_BODY_MISMATCH'\n    );",
    replace: '// bypassed',
  },
  {
    id: 'RM_27_BYPASS_PERSISTED_FIT_EVIDENCE_REQUIREMENT',
    file: 'storage-store.mjs',
    find: "  const persisted = store.loadAndVerifyPersistedFitSegments({\n    expectedPacketSha256: packetSha256,\n    isDryRunForTestOnly,\n  });\n  const reconstructedFitC = persisted.reconstructedFitC;\n  const reconstructedFitV = persisted.reconstructedFitV;",
    replace: "  const persisted = { fitEvidenceHash: '0'.repeat(64) };\n  const reconstructedFitC = lockedFitC ?? buildLockedPooledFit(fitSegmentsC, 'C');\n  const reconstructedFitV = lockedFitV ?? buildLockedPooledFit(fitSegmentsV, 'V');",
  },
  {
    id: 'RM_28_BYPASS_FULL_BATCH_UNIT_PLAN_BINDING',
    file: 'runner.mjs',
    find: '          for (const field of CANONICAL_HELDOUT_UNIT_FIELDS) {\n            check(act[field] === exp[field], `UNIT_PLAN_MISMATCH_AFTER_ADMISSION:${exp.unitId}:${field}`);\n          }',
    replace: '          // bypassed',
  },
  {
    id: 'RM_29_BYPASS_PRIOR_STORE_RECORDS_HASH_CHECK',
    file: 'runner.mjs',
    find: "        check(\n          priorTx.storeRecordsHash === initialDiskScan.storeRecordsHash,\n          `PRIOR_STORE_RECORDS_HASH_MISMATCH:expected=${priorTx.storeRecordsHash}:actual=${initialDiskScan.storeRecordsHash}`\n        );",
    replace: '// bypassed',
  },
  {
    id: 'RM_30_ALLOW_MISSING_STORE_RECORDS_HASH_FALLBACK',
    file: 'runner.mjs',
    find: "        check(\n          typeof priorTx.storeRecordsHash === 'string' && /^[a-f0-9]{64}$/.test(priorTx.storeRecordsHash),\n          'PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID'\n        );",
    replace: '        if (!priorTx.storeRecordsHash) { /* fallback allowed */ }',
  },
  {
    id: 'RM_31_BYPASS_RETAINED_SUBSET_FINAL_REVALIDATION',
    file: 'runner.mjs',
    find: "      // Re-verify the entire original retained subset was not mutated mid-invocation.\n      const finalRetainedSubset = new Map();\n      for (const [rk, origRec] of initialDiskScan.retainedByRoleKey.entries()) {\n        const curRec = finalDiskScan.retainedByRoleKey.get(rk);\n        if (\n          curRec == null ||\n          curRec.recordHash !== origRec.recordHash ||\n          curRec.status !== origRec.status ||\n          curRec.slotId !== origRec.slotId ||\n          curRec.invocationId !== origRec.invocationId ||\n          curRec.fitHash !== origRec.fitHash ||\n          curRec.inputHash !== origRec.inputHash ||\n          curRec.errorCode !== origRec.errorCode\n        ) {\n          retainedSubsetTampered = true;\n          throw new Error(`RETAINED_SUBSET_MUTATED_MID_INVOCATION:${rk}`);\n        }\n        finalRetainedSubset.set(rk, curRec);\n      }\n      if (hashRecordSubset(finalRetainedSubset) !== initialDiskScan.storeRecordsHash) {\n        retainedSubsetTampered = true;\n        throw new Error('RETAINED_SUBSET_MUTATED_MID_INVOCATION:HASH');\n      }",
    replace: '      // bypassed',
  },
  {
    id: 'RM_32_BYPASS_EXCLUSIVE_STUDY_LOCK',
    file: 'runner.mjs',
    find: '      studyLock = store.acquireStudyLock({ unitId: slotId, invocationId, packetSha256 });',
    replace: '      studyLock = null;',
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
  // Link design.json for contract.mjs lookup
  const designDstDir = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-design-r1');
  fs.mkdirSync(designDstDir, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json'),
    path.join(designDstDir, 'design.json')
  );
  // Point disposable copies of r2/contract.mjs and r3-eng/eng-contract.mjs to repo's installed zod package (real repo untouched)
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

function runTestAsync(testPath, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', testPath], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
}

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-runner-mut-'));
const results = new Array(MUTATIONS.length);
try {
  // Verify baseline in disposable copy first
  const baseDir = path.join(tmpBase, 'baseline');
  copyPilotTree(baseDir);
  const baseTest = path.join(baseDir, 'calibration/region-lab/pilots/service-variability-confirmatory-r1/confirmatory.test.mjs');
  const baseRes = spawnSync(process.execPath, ['--test', baseTest], { encoding: 'utf8', cwd: baseDir });
  assert.equal(baseRes.status, 0, `Baseline failed in disposable copy: ${baseRes.stderr}\n${baseRes.stdout}`);
  fs.rmSync(baseDir, { recursive: true, force: true });

  // Run isolated disposable-copy mutations with bounded concurrency=3 (low RAM footprint)
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < MUTATIONS.length) {
      const idx = nextIdx++;
      const m = MUTATIONS[idx];
      const mutDir = path.join(tmpBase, m.id);
      try {
        copyPilotTree(mutDir);
        const targetFile = path.join(mutDir, 'calibration/region-lab/pilots/service-variability-confirmatory-r1', m.file);
        const orig = fs.readFileSync(targetFile, 'utf8');
        assert.ok(orig.includes(m.find), `Target not found for ${m.id}`);
        const mutated = orig.replace(m.find, m.replace);
        assert.notEqual(mutated, orig, `No diff for ${m.id}`);
        fs.writeFileSync(targetFile, mutated, 'utf8');

        const syntaxRes = spawnSync(process.execPath, ['--check', targetFile], { encoding: 'utf8' });
        if (syntaxRes.status !== 0) {
          results[idx] = { id: m.id, syntaxOk: false, detected: false, detectionKind: 'INVALID_MUTATION_SYNTAX_ERROR', reason: syntaxRes.stderr.slice(0, 160) };
          continue;
        }

        const testPath = path.join(mutDir, 'calibration/region-lab/pilots/service-variability-confirmatory-r1/confirmatory.test.mjs');
        const runRes = await runTestAsync(testPath, mutDir);
        const detected = runRes.status !== 0;
        const combined = `${runRes.stdout}\n${runRes.stderr}`;
        const isBehavioral = detected && !/SyntaxError|ERR_MODULE_NOT_FOUND|ERR_INVALID_MODULE_SPECIFIER/.test(combined);
        const failMatch = combined.match(/not ok \d+ - [^\n]+/);
        results[idx] = {
          id: m.id,
          file: m.file,
          syntaxOk: true,
          detected: isBehavioral,
          detectionKind: isBehavioral ? 'BEHAVIORAL' : detected ? 'NON_BEHAVIORAL' : 'ESCAPED',
          detectedBy: failMatch ? failMatch[0].trim() : null,
        };
      } finally {
        fs.rmSync(mutDir, { recursive: true, force: true });
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
} finally {
  fs.rmSync(tmpBase, { recursive: true, force: true });
}

const behavioralCount = results.filter(r => r.detected && r.detectionKind === 'BEHAVIORAL').length;
const report = {
  format: 'RL_SV_CONFIRMATORY_RUNNER_MUTATIONS_R1',
  runAt: new Date().toISOString(),
  baselinePassed: true,
  mutationsTotal: results.length,
  mutationsDetectedBehavioral: behavioralCount,
  allDetectedBehavioral: behavioralCount === results.length,
  results,
};
fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
if (!report.allDetectedBehavioral) process.exit(1);
