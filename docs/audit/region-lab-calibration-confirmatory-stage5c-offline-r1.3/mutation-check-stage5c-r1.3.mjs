// Stage 5C R1.3 targeted behavioral mutation harness (44 mutants).
// Operates strictly on self-contained disposable temp copies under os.tmpdir().
// Zero edits to repo files; zero live workers, native loads, or receipt activation.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { VERIFIER_LIMITS } from '../region-lab-calibration-confirmatory-exec-r1-p14/verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const S5C_REL = 'docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.3';
const S5C_QUAL_R2_REL = 'docs/audit/region-lab-calibration-confirmatory-stage5c-qual-r2';
const S5_PREP_REL = 'docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1';
const P14_REL = 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14';
const EXEC_R3_REL = 'docs/audit/region-lab-calibration-confirmatory-exec-r3-p14';

const MUTANTS = [
  // stage5c-offline-runner.mjs (14 mutants)
  {
    id: 's5c-run-enable-live-flag',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "check(status?.liveExecutionAuthorized === true, 'STAGE5C_R1_3_RUNNER_INACTIVE_EXECUTION_DISABLED');",
    replacement: 'void status;',
    testPattern: '^S5C-01:',
  },
  {
    id: 's5c-run-bypass-qual-gaps-gate',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "check(status?.qualificationGapsOpen === false, 'STAGE5C_LIVE_OFFLINE_QUALIFICATION_GAP_BLOCKED');",
    replacement: 'void status;',
    testPattern: '^S5C-01:',
  },
  {
    id: 's5c-run-skip-forbidden-keys',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "if (typeof key === 'string' && FORBIDDEN_LIVE_KEY_SET.has(key)) {",
    replacement: 'if (false && key) {',
    testPattern: '^S5C-01:',
  },
  {
    id: 's5c-run-allow-non-offline-batch',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "check(\n    typeof batchId === 'string' && OFFLINE_BATCH_ID_SET.has(batchId),",
    replacement: "check(typeof batchId === 'string' && batchId.length > 0,",
    testPattern: '^S5C-01:',
  },
  {
    id: 's5c-run-live-skip-receipt-check',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: 'verifyConfirmatoryReceipt(p14.receipt, {',
    replacement: 'void ({',
    testPattern: '^S5C-02:',
  },
  {
    id: 's5c-run-live-weaken-offline-count-252',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: 'p14.receipt?.authorizedOfflinePredictions === 252,',
    replacement: 'p14.receipt?.authorizedOfflinePredictions > 0,',
    testPattern: '^S5C-02:',
  },
  {
    id: 's5c-run-live-skip-optionc-check',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: 'p14.receipt?.optionCStoragePolicyApproved === true,',
    replacement: 'true,',
    testPattern: '^S5C-02:',
  },
  {
    id: 's5c-run-live-skip-continuation-check',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: '  );\n  const expectedPriorObservedPostAckMs = extractRequiredPriorObservedPostAckMs(priorBatchEvidence);\n  verifyContinuationApproval(continuationReceipt, {',
    replacement: '  );\n  const expectedPriorObservedPostAckMs = extractRequiredPriorObservedPostAckMs(priorBatchEvidence);\n  void ({',
    testPattern: '^S5C-02:',
  },
  {
    id: 's5c-run-mark-proposal-authorized',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: 'authorized: false,\n    collectionPinContractRequired:',
    replacement: 'authorized: true,\n    collectionPinContractRequired:',
    testPattern: '^S5C-05:',
  },
  {
    id: 's5c-run-clobber-summary-on-rejected-preflight',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "if (slotResult?.status === 'REJECTED_PREFLIGHT') {\n    return {",
    replacement: "if (false && slotResult?.status === 'REJECTED_PREFLIGHT') {\n    return {",
    testPattern: '^S5C-08:',
  },
  {
    id: 's5c-run-skip-heldout-completion-inspect',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "for (const unitId of ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3']) {",
    replacement: "for (const unitId of ['fit-1', 'fit-2']) {",
    testPattern: '^S5C-13:',
  },
  {
    id: 's5c-run-power-json-parse-bug',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "if (raw === 'Online' || raw === 'Offline') return raw;",
    replacement: "try { const p = JSON.parse(raw); return p?.acStatus ?? 'UNKNOWN'; } catch { return 'UNKNOWN'; }",
    testPattern: '^S5C-20:',
  },
  {
    id: 's5c-run-monitor-stop-no-kill',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "if (typeof activeChild.kill === 'function') activeChild.kill();",
    replacement: 'void activeChild;',
    testPattern: '^S5C-20:',
  },
  {
    id: 's5c-run-persist-skip-effective-bytes',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "typeof store.getEffectiveChargedBytes === 'function'\n      ? store.getEffectiveChargedBytes()",
    replacement: 'false\n      ? 0',
    testPattern: '^S5C-20:',
  },
  // stage5c-offline-slot-core.mjs (26 mutants)
  {
    id: 's5c-core-revert-prior-postack-elapsed',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'const raw = hasMs ? priorBatchEvidence.observedPostAckMs : (hasElapsed ? priorBatchEvidence.observedPostAckElapsedMs : null);',
    replacement: 'const raw = hasMs ? priorBatchEvidence.observedPostAckMs : null;',
    testPattern: '^S5C-14:',
  },
  {
    id: 's5c-core-skip-predecessor-disk-verify',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'priorOnDisk = verifyPredecessorOnDisk(store, expectedFromBatch, priorBatchEvidence, {',
    replacement: 'priorOnDisk = { transcript: {}, attempt: {}, observedPostAckElapsedMs: expectedPriorObservedPostAckMs }; void ({',
    testPattern: '^S5C-03:',
  },
  {
    id: 's5c-core-skip-prior-plan-id-required',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "check(typeof priorPlanId === 'string' && HEX64_RE.test(priorPlanId), 'PRIOR_PLAN_IDENTITY_HASH_MISSING:offline-1');",
    replacement: 'void priorPlanId;',
    testPattern: '^S5C-18:',
  },
  {
    id: 's5c-core-skip-runner-fit-mismatch',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(callerFitHashes[key] === diskFitHashes[key], `PREFLIGHT_RUNNER_FIT_DISK_MISMATCH:${key}`);',
    replacement: 'void key;',
    testPattern: '^S5C-04:',
  },
  {
    id: 's5c-core-allow-pooled-ablation-override',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'if (POOLED_FIT_KEYS.has(k)) throw new Error(`ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN:${k}`);',
    replacement: 'void k;',
    testPattern: '^S5C-04:',
  },
  {
    id: 's5c-core-skip-adapter-fit-mismatch',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(adapterHash === diskFitHashes[key], `PREFLIGHT_ADAPTER_FIT_MISMATCH:${key}`);',
    replacement: 'void adapterHash;',
    testPattern: '^S5C-04:',
  },
  {
    id: 's5c-core-skip-offline-plan-validation',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'validateOfflinePlanBeforeAttempt(offlinePlan, canonicalOfflinePlan);',
    replacement: 'void canonicalOfflinePlan;',
    testPattern: '^S5C-04:',
  },
  {
    id: 's5c-core-skip-plan-identity-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "check(expectedPlanIdentityHash === planIdentityHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:planIdentity');",
    replacement: 'void expectedPlanIdentityHash;',
    testPattern: '^S5C-04:',
  },
  {
    id: 's5c-core-skip-prior-role-set-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'setsEqual(expectedPriorSet, initialDiskScan.retainedRoleKeys),',
    replacement: 'true,',
    testPattern: '^S5C-07:',
  },
  {
    id: 's5c-core-skip-retained-tamper-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'retainedSubsetTampered = true;\n          throw new Error(`RETAINED_SUBSET_MUTATED_MID_INVOCATION:${rk}`);',
    replacement: 'void rk;',
    testPattern: '^S5C-07:',
  },
  {
    id: 's5c-core-retry-unresolved-interrupted',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'if (initialDiskScan.unresolvedInterruptedRoleKeys.has(entry.roleKey)) {\n          unresolvedSkipped++;\n          continue;\n        }',
    replacement: 'void unresolvedSkipped;',
    testPattern: '^S5C-08:',
  },
  {
    id: 's5c-core-skip-time-reserve-break',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "if (remainingBeforeReserve < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {\n          stopReason = 'INSUFFICIENT_TIME_RESERVE';\n          break;\n        }",
    replacement: 'void remainingBeforeReserve;',
    testPattern: '^S5C-06:',
  },
  {
    id: 's5c-core-skip-abrupt-broker-cleanup',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'if (port != null && observed == null) {',
    replacement: 'if (false && port != null) {',
    testPattern: '^S5C-10:',
  },
  {
    id: 's5c-core-skip-lock-retain-on-unclean',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "retainStudyLock = true;\n          }\n          throw new Error(observed?.reason ?? 'OBSERVER_FAILED');",
    replacement: "retainStudyLock = false;\n          }\n          throw new Error(observed?.reason ?? 'OBSERVER_FAILED');",
    testPattern: '^S5C-10:',
  },
  {
    id: 's5c-core-skip-prelaunch-ram-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'host.availableMiB >= CONFIRMATORY_LIMITS.minAvailableBeforeMiB,',
    replacement: 'true,',
    testPattern: '^S5C-11:',
  },
  {
    id: 's5c-core-skip-monitor-gap-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(gap <= CONFIRMATORY_LIMITS.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:${gap}`);',
    replacement: 'void gap;',
    testPattern: '^S5C-11:',
  },
  {
    id: 's5c-core-skip-monitor-stall-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(stallGap <= CONFIRMATORY_LIMITS.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:STALLED:${stallGap}`);',
    replacement: 'void stallGap;',
    testPattern: '^S5C-11:',
  },
  {
    id: 's5c-core-skip-require-at-least-one-sample',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "check(state.sampleCount >= 1, 'DURING_HOST_NO_SAMPLES_COLLECTED');",
    replacement: 'void state.sampleCount;',
    testPattern: '^S5C-20:',
  },
  {
    id: 's5c-core-skip-frame-role-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(frame.roleKey === entry.roleKey, `WORKER_FRAME_ROLE_MISMATCH:${String(frame.roleKey)}`);',
    replacement: 'void frame.roleKey;',
    testPattern: '^S5C-12:',
  },
  {
    id: 's5c-core-skip-frame-cap-flag',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(frame.withinRecordCap === true, `WORKER_FRAME_RECORD_CAP_FLAG_INVALID:${entry.roleKey}`);',
    replacement: 'void frame.withinRecordCap;',
    testPattern: '^S5C-12:',
  },
  {
    id: 's5c-core-allow-missing-frame-record',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "frame.record != null && typeof frame.record === 'object' && !Array.isArray(frame.record),\n    `WORKER_FRAME_RECORD_MISSING:${entry.roleKey}`",
    replacement: "true,\n    `WORKER_FRAME_RECORD_MISSING:${entry.roleKey}`",
    testPattern: '^S5C-12:',
  },
  {
    id: 's5c-core-skip-frame-metrics-parity',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'hash(frame.metrics) === hash(rec.metrics),',
    replacement: 'true,',
    testPattern: '^S5C-12:',
  },
  {
    id: 's5c-core-skip-compact-bytes-parity',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'frame.compactBytes === actualCompactBytes,',
    replacement: 'true,',
    testPattern: '^S5C-12:',
  },
  {
    id: 's5c-core-skip-frame-profile-fit',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'check(frame.profileFitHash === expectedProfileFitHash, `WORKER_FRAME_PROFILE_FIT_MISMATCH:${entry.roleKey}`);',
    replacement: 'void frame.profileFitHash;',
    testPattern: '^S5C-12:',
  },
  {
    id: 's5c-core-skip-grant-unreconcilable-lock-retain',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'onUnreconcilableFailure();\n      throw new Error(`UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE:',
    replacement: 'void onUnreconcilableFailure;\n      throw new Error(`UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE:',
    testPattern: '^S5C-16:',
  },
  {
    id: 's5c-core-set-numerical-accepted-true',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: 'confirmatoryNumericalAccepted: false,\n      releaseAccepted: false,\n      productionCalibrated: false,',
    replacement: 'confirmatoryNumericalAccepted: true,\n      releaseAccepted: false,\n      productionCalibrated: false,',
    testPattern: '^S5C-05:',
  },
  // Stage 5C R1.3 mutants (4 mutants)
  {
    id: 's5c-core-skip-v2-bundle-live-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "          'V2_BUNDLE_INFO_REQUIRED_IN_LIVE_MODE'\n        );",
    replacement: "          'V2_BUNDLE_INFO_REQUIRED_IN_LIVE_MODE'\n        );".replace(/'V2_BUNDLE_INFO_REQUIRED_IN_LIVE_MODE'/, "'IGNORED'"),
    testPattern: '^S5C-21:',
  },
  {
    id: 's5c-core-skip-post-baseline-live-check',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "          'POST_BASELINE_VERIFIER_REQUIRED_IN_LIVE_MODE'\n        );",
    replacement: "          'IGNORED'\n        );",
    testPattern: '^S5C-21:',
  },
  {
    id: 's5c-core-skip-post-baseline-verify',
    file: `${S5C_REL}/stage5c-offline-slot-core.mjs`,
    target: "check(postBase?.verified === true, 'PARENT_POST_BASELINE_FAILED');",
    replacement: 'void postBase;',
    testPattern: '^S5C-21:',
  },
  {
    id: 's5c-run-skip-qual-r2-hash-check',
    file: `${S5C_REL}/stage5c-offline-runner.mjs`,
    target: "if (actualSha !== expectedSha) {\n        qualR2Verified = false;",
    replacement: "if (false) {\n        qualR2Verified = false;",
    testPattern: '^S5C-21:',
  },
];

function copyFileEnsured(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

function makeDisposableWorkspace() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s5c13-mut-'));
  for (const name of fs.readdirSync(path.join(ROOT, S5C_REL))) {
    if (name.endsWith('.mjs')) {
      copyFileEnsured(path.join(ROOT, S5C_REL, name), path.join(tmp, S5C_REL, name));
    }
  }
  for (const name of fs.readdirSync(path.join(ROOT, S5C_QUAL_R2_REL))) {
    const full = path.join(ROOT, S5C_QUAL_R2_REL, name);
    if (fs.statSync(full).isFile()) {
      copyFileEnsured(full, path.join(tmp, S5C_QUAL_R2_REL, name));
    }
  }
  for (const name of fs.readdirSync(path.join(ROOT, S5_PREP_REL))) {
    if (name.endsWith('.mjs')) {
      copyFileEnsured(path.join(ROOT, S5_PREP_REL, name), path.join(tmp, S5_PREP_REL, name));
    }
  }
  for (const name of fs.readdirSync(path.join(ROOT, P14_REL))) {
    const full = path.join(ROOT, P14_REL, name);
    if (fs.statSync(full).isFile()) copyFileEnsured(full, path.join(tmp, P14_REL, name));
  }
  for (const name of fs.readdirSync(path.join(ROOT, EXEC_R3_REL))) {
    const full = path.join(ROOT, EXEC_R3_REL, name);
    if (fs.statSync(full).isFile()) copyFileEnsured(full, path.join(tmp, EXEC_R3_REL, name));
  }
  const pkt = JSON.parse(fs.readFileSync(path.join(ROOT, P14_REL, 'packet.json'), 'utf8'));
  for (const row of pkt.pinnedFiles) {
    const src = path.join(ROOT, row.path);
    const dst = path.join(tmp, row.path);
    if (fs.existsSync(src) && !fs.existsSync(dst)) copyFileEnsured(src, dst);
  }
  const extras = [
    'nest-boilerplate/nest-boilerplate/package.json',
    'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts',
    'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts',
    'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',
  ];
  for (const rel of extras) {
    const src = path.join(ROOT, rel);
    const dst = path.join(tmp, rel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) copyFileEnsured(src, dst);
  }
  return tmp;
}

function runSuite(workDir, timeoutMs, testPattern = null) {
  const nodePath = path.join(ROOT, 'nest-boilerplate', 'nest-boilerplate', 'node_modules');
  const realR3Dir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2-live/runs/confirmatory-r3');
  const testFile = path.join(workDir, S5C_REL, 'stage5c-offline-r1.3.test.mjs');
  const args = [
    `--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`,
    '--test',
    '--test-isolation=none',
    '--test-concurrency=1',
    ...(testPattern ? [`--test-name-pattern=${testPattern}`] : []),
    testFile,
  ];
  const t0 = performance.now();
  try {
    execFileSync(process.execPath, args, {
      cwd: workDir,
      env: { ...process.env, NODE_PATH: nodePath, SF_S5C11_REAL_R3_DIR: realR3Dir },
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, timedOut: false, elapsedMs: Math.round((performance.now() - t0) * 10) / 10, exitCode: 0 };
  } catch (err) {
    const timedOut = err?.code === 'ETIMEDOUT';
    const out = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`;
    const isSyntax = /SyntaxError|ReferenceError|ERR_INVALID_MODULE/.test(out);
    return {
      ok: false,
      timedOut,
      isSyntax,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      exitCode: typeof err?.status === 'number' ? err.status : -1,
      snippet: out.slice(-2400),
    };
  }
}

const tmp = makeDisposableWorkspace();
const results = [];
try {
  const base = runSuite(tmp, VERIFIER_LIMITS.mutationBaselineTimeoutMs);
  if (!base.ok) {
    throw new Error(`STAGE5C_R1_3_MUTATION_BASELINE_FAILED:${JSON.stringify(base)}`);
  }
  for (const m of MUTANTS) {
    const targetPath = path.join(tmp, m.file);
    const original = fs.readFileSync(targetPath, 'utf8');
    const occurrences = countOccurrences(original, m.target);
    if (occurrences !== 1) {
      results.push({ id: m.id, file: m.file, testPattern: m.testPattern, status: occurrences === 0 ? 'TARGET_NOT_FOUND' : `TARGET_AMBIGUOUS_${occurrences}`, killed: false });
      continue;
    }
    const mutated = original.replace(m.target, m.replacement);
    fs.writeFileSync(targetPath, mutated, 'utf8');
    const run = runSuite(tmp, VERIFIER_LIMITS.targetedMutationTimeoutMs, m.testPattern);
    fs.writeFileSync(targetPath, original, 'utf8');
    let status = 'SURVIVED';
    if (run.timedOut) status = 'TIMEOUT';
    else if (run.isSyntax) status = 'SYNTAX_OR_REF_ERROR';
    else if (!run.ok) status = 'BEHAVIORAL';
    console.error(`[mut ${results.length + 1}/${MUTANTS.length}] ${m.id} -> ${status} (${run.elapsedMs}ms)`);
    results.push({ id: m.id, file: m.file, testPattern: m.testPattern, status, killed: status === 'BEHAVIORAL', elapsedMs: run.elapsedMs });
  }
  const killedBehavioral = results.filter(r => r.status === 'BEHAVIORAL').length;
  const report = {
    format: 'RL_SV_STAGE5C_OFFLINE_R1_3_MUTATION_REPORT',
    baselineElapsedMs: base.elapsedMs,
    rules: {
      heapMiB: VERIFIER_LIMITS.nodeOldSpaceMiB,
      concurrency: VERIFIER_LIMITS.testConcurrency,
      baselineTimeoutMs: VERIFIER_LIMITS.mutationBaselineTimeoutMs,
      syntaxTimeoutMs: VERIFIER_LIMITS.syntaxCheckTimeoutMs,
      targetedTimeoutMs: VERIFIER_LIMITS.targetedMutationTimeoutMs,
    },
    total: results.length,
    killedBehavioral,
    allDetectedBehavioral: killedBehavioral === results.length,
    survivors: results.filter(r => r.status === 'SURVIVED').map(r => r.id),
    nonBehavioral: results.filter(r => r.status !== 'BEHAVIORAL').map(r => ({ id: r.id, status: r.status })),
    results,
  };
  const outPath = path.join(HERE, 'mutations-stage5c-r1.3.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    total: report.total,
    killedBehavioral,
    baselineElapsedMs: base.elapsedMs,
    survivors: report.survivors,
    nonBehavioral: report.nonBehavioral,
  }, null, 2));
  if (killedBehavioral !== report.total) process.exit(1);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
