import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const SRC_DIR = path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-followup-exec-r1');

const MUTATIONS = [
  {
    id: 'EM_01_FS_IMMUTABLE_RECORD_GUARD',
    file: 'fs-store.mjs',
    from: "check(!fs.existsSync(recPath), 'RECORD_ALREADY_PERSISTED:' + recordId);",
    to: '// mutated: overwrite allowed',
    expectedHint: 'RECORD_ALREADY_PERSISTED',
  },
  {
    id: 'EM_02_FS_MAX_RECORD_BYTES_GUARD',
    file: 'fs-store.mjs',
    from: "check(recordBuf.length > 0 && recordBuf.length <= maxFullRecordBytes, 'RECORD_BYTES_EXCEEDED');",
    to: '// mutated: record byte cap disabled',
    expectedHint: 'RECORD_BYTES_EXCEEDED',
  },
  {
    id: 'EM_03_FS_CUMULATIVE_CAP_GUARD',
    file: 'fs-store.mjs',
    from: "check(usedBefore + recordBuf.length + metaBytes + indexDelta <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');",
    to: '// mutated: cumulative study byte cap disabled',
    expectedHint: 'ARTIFACT_BUDGET_EXHAUSTED',
  },
  {
    id: 'EM_04_FS_TAMPER_HASH_GUARD',
    file: 'fs-store.mjs',
    from: 'if (!HEX64.test(recordHash) || hash(body) !== recordHash) return null;',
    to: '// mutated: corrupt record hash ignored',
    expectedHint: 'getPersistedArtifact',
  },
  {
    id: 'EM_05_FS_LOCK_EXCLUSION_GUARD',
    file: 'fs-store.mjs',
    from: "fd = fs.openSync(lockPath, 'wx');",
    to: "fd = fs.openSync(lockPath, 'w');",
    expectedHint: 'CONCURRENT_INVOCATION_LOCKED',
  },
  {
    id: 'EM_06_RECEIPT_ACTIVE_GUARD',
    file: 'receipt-gate.mjs',
    from: "check(receipt.authorized === true, 'RECEIPT_NOT_AUTHORIZED');",
    to: '// mutated: inactive receipt allowed',
    expectedHint: 'RECEIPT_NOT_AUTHORIZED',
  },
  {
    id: 'EM_07_RECEIPT_PACKET_PIN_GUARD',
    file: 'receipt-gate.mjs',
    from: "check(receipt.packetSha256 === packetSha256, 'RECEIPT_PACKET_MISMATCH');",
    to: '// mutated: packet pin check disabled',
    expectedHint: 'RECEIPT_PACKET_MISMATCH',
  },
  {
    id: 'EM_08_ATTEMPT_WX_GUARD',
    file: 'receipt-gate.mjs',
    from: "fd = fs.openSync(attemptPath, 'wx');",
    to: "fd = fs.openSync(attemptPath, 'w');",
    expectedHint: 'SLOT_ATTEMPT_ALREADY_CONSUMED',
  },
  {
    id: 'EM_09_OLD_SPACE_256_GUARD',
    file: 'offline-executor.mjs',
    from: "check(flags.length === 1 && flags[0] === '--max-old-space-size=256', 'NODE_OLD_SPACE_NOT_256');",
    to: '// mutated: old-space 256 guard disabled',
    expectedHint: 'NODE_OLD_SPACE_NOT_256',
  },
  {
    id: 'EM_10_EXECUTOR_SKIP_PROCESSED_GUARD',
    file: 'offline-executor.mjs',
    from: 'if (controller.isAlreadyProcessed(roleKey)) {',
    to: 'if (false && controller.isAlreadyProcessed(roleKey)) {',
    expectedHint: 'RETRY_NOT_ALLOWED',
  },
  {
    id: 'EM_11_STUDY_DIR_RELOCATION_GUARD',
    file: 'slot-supervisor.mjs',
    from: "check(path.resolve(studyDir) === boundStudyDir, 'STUDY_DIR_RELOCATION_FORBIDDEN');",
    to: '// mutated: relocated studyDir allowed in live mode',
    expectedHint: 'STUDY_DIR_RELOCATION_FORBIDDEN',
  },
  {
    id: 'EM_12_CONSTRUCTION_ERROR_RETENTION_GUARD',
    file: 'offline-executor.mjs',
    from: 'record = makeConstructionErrorRecord({',
    to: 'throw err; record = makeConstructionErrorRecord({',
    expectedHint: 'PROFILE_VALIDATION_FAILED',
  },
  {
    id: 'EM_13_POST_FINALIZATION_WALL_GUARD',
    file: 'exec-controller.mjs',
    from: "check(accountedInvocationElapsedMs <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');\n    check(accountedCumulativeElapsedMs <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');",
    to: '// mutated: post-worker wall checks disabled in buildSupervisorAck',
    expectedHint: 'INVOCATION_WALL_BUDGET_EXCEEDED',
  },
  {
    id: 'EM_14_ANCESTOR_JUNCTION_GUARD',
    file: 'fs-store.mjs',
    from: 'assertAncestorChainSafe(rootDir, fsOps);',
    to: '// mutated: ancestor junction check disabled before mkdir',
    expectedHint: 'REPARSE_OR_SYMLINK_FORBIDDEN',
  },
  {
    id: 'EM_15_PRE_PERSISTENCE_TIMING_REUSED',
    file: 'exec-controller.mjs',
    from: 'priorElapsedMs = continuationReceipt.timing.verifiedCumulativeElapsedMs;',
    to: 'priorElapsedMs = provisionalCheckpoint.provisionalElapsedMs;',
    expectedHint: 'priorElapsedMs',
  },
  {
    id: 'EM_16_UNVALIDATED_COMMIT_REQUEST_ACCEPTED',
    file: 'slot-supervisor.mjs',
    from: "check(ackInfo != null, 'CONTINUATION_REQUIRES_SUPERVISOR_ACK');",
    to: "if (ackInfo == null) { const reqOnly = store.readCommitRequest(slotIndex - 1); if (reqOnly != null) { return freeze({ bypassedSupervisorAck: true, slotIndex }); } throw new Error('CONTINUATION_REQUIRES_SUPERVISOR_ACK'); }",
    expectedHint: 'CONTINUATION_REQUIRES_SUPERVISOR_ACK',
  },
  {
    id: 'EM_17_ABSENCE_OF_FAILURE_MARKER_TRUSTED',
    file: 'slot-supervisor.mjs',
    from: "check(!store.hasFinalizationFailure(slotIndex - 1), 'PRIOR_SLOT_FINALIZATION_FAILED');",
    to: '// mutated: failed prior finalization allowed to continue',
    expectedHint: 'PRIOR_SLOT_FINALIZATION_FAILED',
  },
  {
    id: 'EM_18_SUPERVISOR_ACK_BINDING_GUARD',
    file: 'exec-controller.mjs',
    from: "check(\n      supervisorAck.studyId === expectedStudyId &&\n      supervisorAck.boundStudyDirRel === expectedBoundStudyDirRel &&\n      supervisorAck.packetSha256 === packetSha256,\n      'CONTINUATION_BINDING_MISMATCH'\n    );",
    to: '// mutated: supervisor ack binding check disabled',
    expectedHint: 'CONTINUATION_BINDING_MISMATCH',
  },
  {
    id: 'EM_19_POST_WORKER_WALL_VALIDATION_SKIPPED',
    file: 'exec-controller.mjs',
    from: "check(elapsedAfterWorkerAndVerifyMs >= commitRequest.elapsedBeforeCommitRequestMs, 'CLOCK_REGRESSION');\n    check(startupElapsedMs >= -TIMING_EPS_MS && preflightElapsedMs >= -TIMING_EPS_MS && workAndVerifyElapsedMs >= -TIMING_EPS_MS, 'CLOCK_REGRESSION');\n    const accountedInvocationElapsedMs = elapsedAfterWorkerAndVerifyMs + SUPERVISOR_ACK_ALLOWANCE_MS;\n    const accountedCumulativeElapsedMs = priorElapsedMs + accountedInvocationElapsedMs;\n    check(accountedInvocationElapsedMs <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');\n    check(accountedCumulativeElapsedMs <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');",
    to: "const accountedInvocationElapsedMs = elapsedAfterWorkerAndVerifyMs + SUPERVISOR_ACK_ALLOWANCE_MS;\n    const accountedCumulativeElapsedMs = priorElapsedMs + accountedInvocationElapsedMs;",
    expectedHint: 'INVOCATION_WALL_BUDGET_EXCEEDED',
  },
  {
    id: 'EM_20_SUPERVISOR_AUTHORITY_BYPASSED',
    file: 'exec-controller.mjs',
    from: "check(supervisorAck.authority === 'INDEPENDENT_SLOT_SUPERVISOR', 'SUPERVISOR_AUTHORITY_INVALID');",
    to: '// mutated: supervisor authority check bypassed',
    expectedHint: 'SUPERVISOR_AUTHORITY_INVALID',
  },
  {
    id: 'EM_21_SUPERVISOR_STATUS_ELIGIBILITY_BYPASSED',
    file: 'exec-controller.mjs',
    from: "check(supervisorAck.finalizationStatus === 'SUPERVISOR_VERIFIED_COMMIT', 'SUPERVISOR_ACK_STATUS_INVALID');\n    check(supervisorAck.eligibleForContinuation === true, 'SUPERVISOR_ACK_ELIGIBILITY_INVALID');",
    to: '// mutated: supervisor ack status and eligibility checks bypassed',
    expectedHint: 'SUPERVISOR_ACK_STATUS_INVALID',
  },
  {
    id: 'EM_22_ACK_ONLY_CONTINUATION_BYPASS',
    file: 'slot-supervisor.mjs',
    from: "check(typeof continuationReceiptPath === 'string' && continuationReceiptPath.length > 0, 'CONTINUATION_RECEIPT_MISSING');",
    to: "if (!continuationReceiptPath) { return freeze({ ackOnlyBypass: true, slotIndex }); }",
    expectedHint: 'CONTINUATION_RECEIPT_MISSING',
  },
  {
    id: 'EM_23_OWNER_APPROVAL_BYPASS',
    file: 'receipt-gate.mjs',
    from: "check(receipt.authorized === true && receipt.ownerApproved === true, 'CONTINUATION_RECEIPT_NOT_APPROVED');",
    to: '// mutated: unapproved continuation receipt allowed',
    expectedHint: 'CONTINUATION_RECEIPT_NOT_APPROVED',
  },
  {
    id: 'EM_24_FAILED_JSON_ABSENCE_TRUSTED',
    file: 'continuation-verifier.mjs',
    from: "check(transcriptInfo != null, 'PROCESS_TRANSCRIPT_MISSING');",
    to: "if (!transcriptInfo) { return freeze({ bypassedTranscript: true }); }",
    expectedHint: 'PROCESS_TRANSCRIPT_MISSING',
  },
  {
    id: 'EM_25_PROCESS_FAILURE_IGNORED',
    file: 'continuation-verifier.mjs',
    from: "check(t.exitCode === 0, 'PROCESS_EXIT_NONZERO:' + t.exitCode);",
    to: '// mutated: nonzero child exit ignored',
    expectedHint: 'PROCESS_EXIT_NONZERO',
  },
  {
    id: 'EM_26_CONTINUATION_RECEIPT_BINDINGS_BYPASSED',
    file: 'receipt-gate.mjs',
    from: "check(\n    receipt.packetSha256 === expected.packetSha256 &&\n    receipt.studyId === expected.studyId &&\n    receipt.boundStudyDirRel === expected.boundStudyDirRel,\n    'CONTINUATION_RECEIPT_BINDING_MISMATCH'\n  );",
    to: '// mutated: continuation receipt binding checks bypassed',
    expectedHint: 'CONTINUATION_RECEIPT_BINDING_MISMATCH',
  },
  {
    id: 'EM_27_VERIFIED_CUMULATIVE_ACCOUNTING_OMITTED',
    file: 'receipt-gate.mjs',
    from: "receipt.timing.verifiedInvocationElapsedMs >= expected.ackAccountedInvocationElapsedMs &&\n    receipt.timing.verifiedCumulativeElapsedMs >= expected.ackAccountedCumulativeElapsedMs &&",
    to: '',
    expectedHint: 'CONTINUATION_TIMING_INVALID',
  },
  {
    id: 'EM_28_PARTIAL_STUDY_MARKED_COMPLETE',
    file: 'continuation-verifier.mjs',
    from: 'const isComplete = verified.plannedRoleCoverage.allPlannedRolesRetained === true;',
    to: 'const isComplete = true;',
    expectedHint: 'INCOMPLETE_STUDY',
  },
  {
    id: 'EM_29_SYNTHETIC_EVIDENCE_ALLOWED_IN_LIVE',
    file: 'continuation-verifier.mjs',
    from: "check(t.captureAuthority === 'OUTER_PARENT_OS_PROCESS_CAPTURE', 'SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN');",
    to: '// mutated: synthetic process evidence allowed on live review path',
    expectedHint: 'SYNTHETIC_PROCESS_EVIDENCE_FORBIDDEN',
  },
  {
    id: 'EM_30_DUPLICATE_ROLE_CHECK_BYPASSED',
    file: 'continuation-verifier.mjs',
    from: "check(typeof id === 'string' && !failedSet.has(id) && !completedSet.has(id), 'DUPLICATE_ROLE_RECORD:' + id);",
    to: '// mutated: duplicate role between completedIds and failedIds ignored',
    expectedHint: 'DUPLICATE_ROLE_RECORD',
  },
  {
    id: 'EM_31_UNEXPECTED_ROLE_CHECK_BYPASSED',
    file: 'continuation-verifier.mjs',
    from: "check(plannedRoleSet.has(id), 'UNEXPECTED_ROLE_RECORD:' + id);",
    to: '// mutated: unexpected role check bypassed',
    extraReplace: {
      from: "check(plannedRoleSet.has(roleKey), 'UNEXPECTED_ROLE_RECORD:' + roleKey);",
      to: '// mutated: disk unexpected role check bypassed',
    },
    replaceAll: true,
    expectedHint: 'UNEXPECTED_ROLE_RECORD',
  },
  {
    id: 'EM_32_MISSING_ON_DISK_RECORD_IGNORED',
    file: 'continuation-verifier.mjs',
    from: "check(diskRecords.size === ackRetainedCount, 'PERSISTED_RECORD_SET_MISMATCH');",
    to: '// mutated: missing on-disk record count check ignored',
    extraReplace: {
      from: "check(disk != null && art != null, 'PERSISTED_RECORD_SET_MISMATCH:' + id);",
      to: 'if (disk == null) continue;',
    },
    replaceAll: true,
    expectedHint: 'PERSISTED_RECORD_SET_MISMATCH',
  },
  {
    id: 'EM_33_PREFLIGHT_REJECTION_CLAIMS_PERMANENT_TRANSCRIPT',
    file: 'continuation-verifier.mjs',
    from: 'consumedByThisInvocation =\n      !attemptExistedBeforeSpawn &&\n      attemptAfter != null &&\n      attemptAfter.attempt.invocationId === invocationId;',
    to: 'consumedByThisInvocation = attemptAfter != null || true;',
    expectedHint: 'slot-2.process-transcript.json',
  },
  {
    id: 'EM_34_CONCURRENT_TOCTOU_OWNERSHIP_BYPASSED',
    file: 'continuation-verifier.mjs',
    from: 'attemptAfter != null &&\n      attemptAfter.attempt.invocationId === invocationId;',
    to: 'attemptAfter != null;',
    expectedHint: 'consumedByThisInvocation',
  },
  {
    id: 'EM_35_STARTUP_CHARGED_TO_POST_ACK_ALLOWANCE',
    file: 'continuation-verifier.mjs',
    from: 'const postAckAndExitElapsedMs = t.parentEndMs - ack.beforeAckClockMs;',
    to: 'const postAckAndExitElapsedMs = t.parentWallElapsedMs - ack.workAndVerifyElapsedMs;',
    expectedHint: 'POST_ACK_WALL_ALLOWANCE_EXCEEDED',
  },
  {
    id: 'EM_36_STARTUP_EXCLUDED_FROM_300S_BUDGET',
    file: 'slot-supervisor.mjs',
    from: 'invocationOriginMs,\n      childStartMs,\n      preflightDoneMs,',
    to: 'invocationOriginMs: preflightDoneMs,\n      childStartMs: preflightDoneMs,\n      preflightDoneMs,',
    expectedHint: 'startupElapsedMs',
  },
];

function copyWithPinnedImports(dst) {
  const r2Url = pathToFileURL(path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-r2')).href;
  const diagUrl = pathToFileURL(path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-diagnostics-r1')).href;
  const f1Url = pathToFileURL(path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-followup-r1')).href;
  const targetDir = path.join(dst, 'calibration/region-lab/pilots/service-variability-followup-exec-r1');
  fs.mkdirSync(targetDir, { recursive: true });
  for (const name of fs.readdirSync(SRC_DIR)) {
    const text = fs.readFileSync(path.join(SRC_DIR, name), 'utf8')
      .replaceAll("'../service-variability-r2/", `'${r2Url}/`)
      .replaceAll("'../service-variability-diagnostics-r1/", `'${diagUrl}/`)
      .replaceAll("'../service-variability-followup-r1/", `'${f1Url}/`);
    fs.writeFileSync(path.join(targetDir, name), text, 'utf8');
  }
}

function runSuite(testFile, cwd) {
  try {
    const out = execFileSync(process.execPath, ['--test', '--test-reporter=tap', testFile], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, output: out };
  } catch (err) {
    return { ok: false, output: String(err.stdout ?? '') + String(err.stderr ?? '') };
  }
}

function runSuiteAsync(testFile, cwd) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', testFile], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { output += chunk.toString('utf8'); });
    child.on('error', err => resolve({ ok: false, output: output + String(err) }));
    child.on('close', code => resolve({ ok: code === 0, output }));
  });
}

const baseline = runSuite(path.join(SRC_DIR, 'exec.test.mjs'), ROOT);
if (!baseline.ok) {
  console.error('BASELINE_FAILED_ABORTING_MUTATIONS');
  console.error(baseline.output);
  process.exit(1);
}

const CONCURRENCY = 4;
const resultsByIndex = new Array(MUTATIONS.length);
let nextIndex = 0;

async function worker() {
  while (true) {
    const idx = nextIndex++;
    if (idx >= MUTATIONS.length) return;
    const m = MUTATIONS[idx];
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-exec-mut-'));
    try {
      copyWithPinnedImports(tmp);
      const targetFile = path.join(tmp, 'calibration/region-lab/pilots/service-variability-followup-exec-r1', m.file);
      let src = fs.readFileSync(targetFile, 'utf8');
      if (!src.includes(m.from)) throw new Error(`MUTATION_TARGET_MISSING:${m.id}`);
      src = m.replaceAll ? src.replaceAll(m.from, m.to) : src.replace(m.from, m.to);
      if (m.extraReplace) {
        if (!src.includes(m.extraReplace.from)) throw new Error(`MUTATION_EXTRA_TARGET_MISSING:${m.id}`);
        src = m.replaceAll
          ? src.replaceAll(m.extraReplace.from, m.extraReplace.to)
          : src.replace(m.extraReplace.from, m.extraReplace.to);
      }
      fs.writeFileSync(targetFile, src, 'utf8');

      const testFile = path.join(tmp, 'calibration/region-lab/pilots/service-variability-followup-exec-r1/exec.test.mjs');
      const r = await runSuiteAsync(testFile, ROOT);
      resultsByIndex[idx] = { id: m.id, file: m.file, detected: !r.ok, expectedHint: m.expectedHint };
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, MUTATIONS.length) }, () => worker()));
const results = resultsByIndex;

const summary = {
  format: 'RL_SV_FOLLOWUP_EXEC_MUTATION_CHECK_R1',
  baselinePassed: baseline.ok,
  mutationsRun: results.length,
  mutationsDetected: results.filter(r => r.detected).length,
  results,
};
console.log(JSON.stringify(summary, null, 2));
if (summary.mutationsDetected !== summary.mutationsRun) process.exit(1);
