import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const SRC_DIR = path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-followup-r1');

const MUTATIONS = [
  {
    id: 'CM_01_RATE_ANCHOR_GUARD',
    file: 'builder.mjs',
    from: "Math.abs(anchor.rateRps - expectedRateRps) <= 1e-12,\n    'RATE_ANCHOR_CHANGED'",
    to: "true,\n    'RATE_ANCHOR_CHANGED'",
    expectedFailure: 'RATE_ANCHOR_CHANGED',
  },
  {
    id: 'CM_02_HELDOUT_CONTAMINATION_GUARD',
    file: 'planner.mjs',
    from: "check(plan.phase === 'fit' && fitCapture?.phase === 'fit', 'HELDOUT_CONTAMINATION');",
    to: '// mutated: held-out contamination check disabled',
    expectedFailure: 'HELDOUT_CONTAMINATION',
  },
  {
    id: 'CM_03_PROVENANCE_SWAP_GUARD',
    file: 'planner.mjs',
    from: "check(context.rateAnchorFitHash !== context.profileDerivationHash, 'PROVENANCE_SWAP_DETECTED');",
    to: '// mutated: provenance swap check disabled',
    expectedFailure: 'PROVENANCE_SWAP_DETECTED',
  },
  {
    id: 'CM_04_INCOMPLETE_GRID_GUARD',
    file: 'analysis.mjs',
    from: "if (missingCells.length > 0) return fail('INCOMPLETE_GRID_DECOMPOSITION', { missingCells });",
    to: '// mutated: incomplete grid allowed',
    expectedFailure: 'INCOMPLETE_GRID_DECOMPOSITION',
  },
  {
    id: 'CM_05_BATCH_DEADLINE_RESET_GUARD',
    file: 'budget.mjs',
    from: 'const invocationDeadlineMs = invocationStartedMs + maxInvocationWallMs;',
    to: 'let invocationDeadlineMs = invocationStartedMs + maxInvocationWallMs;',
    extraFrom: 'currentBatchId = batchId;',
    extraTo: 'currentBatchId = batchId; invocationDeadlineMs = clock.nowMs() + maxInvocationWallMs;',
    expectedFailure: 'invocationDeadlineMs',
  },
  {
    id: 'CM_06_RETRY_GUARD',
    file: 'budget.mjs',
    from: "!completedIds.has(recordId) && !failedIds.has(recordId) && !abortedIds.has(recordId),",
    to: "true,",
    expectedFailure: 'RETRY_NOT_ALLOWED',
  },
  {
    id: 'CM_07_BYTE_RESERVE_GUARD',
    file: 'budget.mjs',
    from: "check(usedBytes + reserveBytes <= maxNewStudyBytes, 'ARTIFACT_BUDGET_EXHAUSTED');",
    to: '// mutated: byte reserve disabled',
    expectedFailure: 'ARTIFACT_BUDGET_EXHAUSTED',
  },
  {
    id: 'CM_08_PROBE_PAIR_SEED_GUARD',
    file: 'analysis.mjs',
    from: 'check(seedByFamily.get(p.family) === p.streamSeed, `PROBE_PAIRED_SEED_MISMATCH:${p.id}`);',
    to: '// mutated: probe seed pairing disabled',
    expectedFailure: 'PROBE_PAIRED_SEED_MISMATCH',
  },
  {
    id: 'CM_09_CONCURRENCY_GUARD',
    file: 'budget.mjs',
    from: "check(inFlightAdmissions.size === 0, 'CONCURRENCY_LIMIT_EXCEEDED');",
    to: '// mutated: concurrency guard disabled',
    expectedFailure: 'CONCURRENCY_LIMIT_EXCEEDED',
  },
  {
    id: 'CM_10_MONOTONIC_CLOCK_GUARD',
    file: 'budget.mjs',
    from: "check(Number.isFinite(t) && t >= lastClockMs, 'CLOCK_REGRESSION');",
    to: '// mutated: monotonic clock guard disabled',
    expectedFailure: 'CLOCK_REGRESSION',
  },
  {
    id: 'CM_11_CHECKPOINT_300S_GUARD',
    file: 'budget.mjs',
    from: "const elapsed = elapsedMs();\n    check(elapsed <= maxInvocationWallMs, 'INVOCATION_WALL_BUDGET_EXCEEDED');\n    check(priorElapsedMs + elapsed <= maxCumulativeWallMs, 'CUMULATIVE_WALL_BUDGET_EXCEEDED');\n    const totalBytesUsed = readStoreBytes();",
    to: "const elapsed = elapsedMs();\n    const totalBytesUsed = readStoreBytes();",
    expectedFailure: 'INVOCATION_WALL_BUDGET_EXCEEDED',
  },
  {
    id: 'CM_12_STORE_BYTES_REGRESSION_GUARD',
    file: 'budget.mjs',
    from: "check(b >= highWaterBytes, 'STORE_BYTES_REGRESSION');",
    to: '// mutated: storage regression guard disabled',
    expectedFailure: 'STORE_BYTES_REGRESSION',
  },
  {
    id: 'CM_13_RAW_METRIC_GUARD',
    file: 'planner.mjs',
    from: "check(hash(outcome.metrics) === hash(expectedMetrics), 'RAW_METRIC_MISMATCH');",
    to: '// mutated: raw metric parity disabled',
    expectedFailure: 'RAW_METRIC_MISMATCH',
  },
  {
    id: 'CM_14_SCENARIO_SEED_GUARD',
    file: 'planner.mjs',
    from: "check(context.scenario?.runOptions?.seed === context.seed, 'SCENARIO_SEED_MISMATCH');",
    to: '// mutated: scenario seed parity disabled',
    expectedFailure: 'SCENARIO_SEED_MISMATCH',
  },
  {
    id: 'CM_15_FIT_1000_FLOOR_GUARD',
    file: 'planner.mjs',
    from: "check(eligible.length >= RULES.minSuccesses, 'FIT_SAMPLE_FLOOR');",
    to: '// mutated: 1000-sample floor disabled',
    expectedFailure: 'FIT_SAMPLE_FLOOR',
  },
  {
    id: 'CM_16_PROBE_TIMESTAMP_GUARD',
    file: 'analysis.mjs',
    from: 'function hasCompleteServiceTimestamps(r) {',
    to: 'function hasCompleteServiceTimestamps(r) { return r?.outcome === "SUCCESS";',
    expectedFailure: 'INCOMPLETE_SERVICE_TIMESTAMPS',
  },
  {
    id: 'CM_17_PERSISTED_ARTIFACT_GUARD',
    file: 'budget.mjs',
    from: "const persisted = store.getPersistedArtifact(recordId);\n      check(persisted != null, 'PERSISTENCE_UNVERIFIED');",
    to: "const persisted = { recordId, recordHash, byteLength: bytesWritten, metadataBytes: metadataBytesWritten };",
    expectedFailure: 'PERSISTENCE_UNVERIFIED',
  },
  {
    id: 'CM_18_STORAGE_GROWTH_DELTA_GUARD',
    file: 'budget.mjs',
    from: "check(totalBytes - bytesAtAdmission >= bytesWritten + metadataBytesWritten, 'PERSISTED_BYTES_MISMATCH');",
    to: '// mutated: storage growth delta check disabled',
    expectedFailure: 'PERSISTED_BYTES_MISMATCH',
  },
  {
    id: 'CM_19_FAILURE_ABORT_NO_RETRY_GUARD',
    file: 'budget.mjs',
    from: 'abortedIds.add(recordId);',
    to: '// mutated: failed persistence not added to abortedIds',
    expectedFailure: 'RETRY_NOT_ALLOWED',
  },
  {
    id: 'CM_20_INDEPENDENT_INPUT_HASH_GUARD',
    file: 'planner.mjs',
    from: "check(verifiedInputHash === context.inputHash, 'ADAPTED_INPUT_HASH_MISMATCH');",
    to: '// mutated: pinned binding inputHash check disabled',
    expectedFailure: 'ADAPTED_INPUT_HASH_MISMATCH',
  },
  {
    id: 'CM_21_FROZEN_PHYSICAL_FIT_GUARD',
    file: 'planner.mjs',
    from: "check(fitCapture.captureHash === pin.sourceCaptureHash, 'FROZEN_FIT_CAPTURE_MISMATCH');",
    to: '// mutated: frozen physical fit capture pin check disabled',
    expectedFailure: 'FROZEN_FIT_CAPTURE_MISMATCH',
  },
  {
    id: 'CM_22_SYNTHETIC_PROFILE_BUILDER_GUARD',
    file: 'builder.mjs',
    from: "check(allowSyntheticProfileForTestOnly === true, 'SYNTHETIC_PROFILE_FORBIDDEN');",
    to: '// mutated: synthetic profile allowed without test-only flag',
    expectedFailure: 'SYNTHETIC_PROFILE_FORBIDDEN',
  },
];

import { pathToFileURL } from 'node:url';

function copyFollowupWithPinnedImports(dst) {
  const r2Url = pathToFileURL(path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-r2')).href;
  const diagUrl = pathToFileURL(path.resolve(ROOT, 'calibration/region-lab/pilots/service-variability-diagnostics-r1')).href;
  const targetDir = path.join(dst, 'calibration/region-lab/pilots/service-variability-followup-r1');
  fs.mkdirSync(targetDir, { recursive: true });
  for (const name of fs.readdirSync(SRC_DIR)) {
    const text = fs.readFileSync(path.join(SRC_DIR, name), 'utf8')
      .replaceAll("'../service-variability-r2/", `'${r2Url}/`)
      .replaceAll("'../service-variability-diagnostics-r1/", `'${diagUrl}/`);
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

// Verify baseline passes first.
const baseline = runSuite(path.join(SRC_DIR, 'followup.test.mjs'), ROOT);
if (!baseline.ok) {
  console.error('BASELINE_FAILED_ABORTING_MUTATIONS');
  console.error(baseline.output);
  process.exit(1);
}

const results = [];
for (const m of MUTATIONS) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-followup-mut-'));
  try {
    copyFollowupWithPinnedImports(tmp);
    const targetFile = path.join(tmp, 'calibration/region-lab/pilots/service-variability-followup-r1', m.file);
    let src = fs.readFileSync(targetFile, 'utf8');
    if (!src.includes(m.from)) throw new Error(`MUTATION_TARGET_MISSING:${m.id}`);
    src = src.replace(m.from, m.to);
    if (m.extraFrom) {
      if (!src.includes(m.extraFrom)) throw new Error(`MUTATION_EXTRA_TARGET_MISSING:${m.id}`);
      src = src.replace(m.extraFrom, m.extraTo);
    }
    fs.writeFileSync(targetFile, src, 'utf8');

    const testFile = path.join(tmp, 'calibration/region-lab/pilots/service-variability-followup-r1/followup.test.mjs');
    const r = runSuite(testFile, ROOT);
    const detected = !r.ok;
    results.push({ id: m.id, file: m.file, detected, expectedHint: m.expectedFailure });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const summary = {
  format: 'RL_SV_FOLLOWUP_MUTATION_CHECK_R1',
  baselinePassed: baseline.ok,
  mutationsRun: results.length,
  mutationsDetected: results.filter(r => r.detected).length,
  results,
};
console.log(JSON.stringify(summary, null, 2));
if (summary.mutationsDetected !== summary.mutationsRun) process.exit(1);
