import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { verifySavedTimingRunV3 } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';
import { timingSourcesV4 } from '../../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const p = (rel) => path.join(root, rel);
const outPath = path.join(here, 'r2b-cleanup-proof-verification-v2.json');
const loaderUrl = pathToFileURL(path.join(here, 'mutant-loader.mjs')).href;

assert.equal(fs.existsSync(outPath), false, `Exclusive output already exists: ${outPath}`);

function sha256File(relOrAbs) {
  const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(root, relOrAbs);
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

function runNode(args, envExtra = {}, timeoutMs = 15000) {
  const res = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
    timeout: timeoutMs,
    windowsHide: true,
  });
  return {
    status: res.status,
    timedOut: res.error?.code === 'ETIMEDOUT',
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

function parseNodeTestCounts(output) {
  const get = (k) => {
    const m = output.match(new RegExp(`ℹ ${k} (\\d+)`));
    return m ? Number(m[1]) : null;
  };
  return {
    tests: get('tests'),
    pass: get('pass'),
    fail: get('fail'),
    skipped: get('skipped'),
  };
}

// 1. Syntax checks on modified/related R2b files
const syntaxTargets = [
  'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
];
const syntaxChecks = syntaxTargets.map((rel) => {
  const r = runNode(['--check', p(rel)]);
  return { file: rel, ok: r.status === 0, status: r.status, sha256: sha256File(rel) };
});

// 2. All 8 R2 synthetic suites (45 tests expected: 44 prior + R2-8)
const r2Suites = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
];
const r2Run = runNode(['--test', ...r2Suites.map(p)], {}, 20000);
const r2Counts = parseNodeTestCounts(r2Run.stdout);

// 3. 4 post-consumption-compatible frozen R1/V4 suites (53 tests)
const frozenR1Suites = [
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
];
const frozenR1Run = runNode(['--test', ...frozenR1Suites.map(p)], {}, 20000);
const frozenR1Counts = parseNodeTestCounts(frozenR1Run.stdout);

// 4. 9 targeted in-memory R2 + R2a + R2b runtime mutations (no workspace edits)
const mutations = [
  {
    id: 'R2M1_SKIP_NEXT_TICK_PRE_ARM',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Remove pre-arming of next anchored tick before previous sample finishes',
  },
  {
    id: 'R2M2_DISABLE_LIVE_INFLIGHT_OVERLAP_CHECK',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Disable live inFlightCount / isOverlap check on anchored tick dispatch',
  },
  {
    id: 'R2M3_DISABLE_BOUNDARY_OVERRUN_CHECK',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Disable fixed-schedule boundary overrun check for synchronous-advance slow samples',
  },
  {
    id: 'R2M4_DISABLE_WATCHDOG_TIMER_ARM',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Skip arming cancellable DeadlineTimers watchdog expiry timer',
  },
  {
    id: 'R2M5_DISABLE_WATCHDOG_POST_RECEIPT_CHECK',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Disable post-receipt deadline check after awaited operation resolves',
  },
  {
    id: 'R2M6_DISABLE_POST_FINAL_PHASE_TOTAL_CHECK',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Disable post-final-phase 180000ms total watchdog enforcement in runStageBValidationR2',
  },
  {
    id: 'R2M7_DISABLE_BOUNDED_CLEANUP_WATCHDOG',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Disable bounded DeadlineTimers cleanup watchdog around sampler.close / broker.shutdown',
  },
  {
    id: 'R2AM8_PREMATURE_FINALIZATION_WITHOUT_CLEANUP_JOIN',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Restore premature finalization returning null immediately at total expiry without joining phase cleanup',
  },
  {
    id: 'R2BM9_DISCARD_NEGATIVE_CLEANUP_HOOK_OUTCOME',
    targetSuite: 'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
    description: 'Discard negative check.onAbort / onAbortCleanup return values and manufacture cleanupComplete from !timedOut',
  },
];

const mutationResults = mutations.map((m) => {
  const r = runNode(
    ['--experimental-loader', loaderUrl, '--test', p(m.targetSuite)],
    { TIMING_R2B_SCHED_MUTATION: m.id },
    10000,
  );
  const counts = parseNodeTestCounts(r.stdout);
  const combined = r.stdout + '\n' + r.stderr;
  const targetMissing = combined.includes('MUTATION_TARGET_NOT_FOUND');
  const hasAssertionError = combined.includes('AssertionError');
  return {
    id: m.id,
    description: m.description,
    targetSuite: m.targetSuite,
    caught: r.status === 1 && !r.timedOut && !targetMissing && hasAssertionError && (counts.fail ?? 0) > 0,
    exitStatus: r.status,
    timedOut: r.timedOut,
    hasAssertionError,
    counts,
    targetMissing,
  };
});

// 5. Deferred CLI fail-closed checks (no build, no native spawn)
const stageBCliCheck = runNode(
  [
    '--max-old-space-size=192',
    p('calibration/region-lab/timing-feasibility-r2-stage-b.mjs'),
    '--build-and-validate',
    'calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json',
  ],
  {},
  10000,
);
const stageCCliCheck = runNode(
  ['--max-old-space-size=192', p('calibration/region-lab/timing-feasibility-r2.mjs'), '--preflight'],
  {},
  10000,
);

// 6. Verify 0 Stage B binaries & 0 R2 ledger exist
const forbiddenAbsentFiles = [
  'calibration/region-lab/native/timing-r2-win32-power-status.exe',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
].map((rel) => ({
  file: rel,
  exists: fs.existsSync(p(rel)),
}));

// 7. Verify preserved hashes (accepted R1a transport untouched, archived R2b baselines, prior R2a/R2/R1a/R1 audits, pinned C# sources, Stage B V1/V2 packets & audits, R1 ledger, frozen binaries)
const preservedExpected = {
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs':
    '1a6974e5b6cc189b79f35e003385f53c564c50de626bc94da8afe777fa83c8f0',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs':
    '8e2d8bc2cb7491261c5ac55d2d8468d22c339a05794766f5c363afcfb576f68d',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2b-cleanup-proof-20261201/baseline/timing-r2-stage-b-runner.mjs':
    '1a747ba88cd518a1c445f530afd8777e6ce9128cf88be6469d6042fb5bcd3ffb',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2b-cleanup-proof-20261201/baseline/timing-r2-stage-b-scheduling-watchdogs.test.mjs':
    '048c888f9cc3265e600347e3d70b27455e203a82284009d8e20ed4420ba0ef78',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2b-cleanup-proof-20261201/baseline/r2a-cleanup-join-verification-v2.json':
    '83a35ca5356caacb7340cb7ebc221bafd9c32c4c774b94ca3279c9ea64f3dcf8',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2b-cleanup-proof-20261201/r2b-cleanup-proof-verification.json':
    'a6e8bde7bf106821c89802dfacb482f49f33fec4bc3dffbabe21d47b57aee12b',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2a-cleanup-join-20261201/r2a-cleanup-join-verification-v2.json':
    '83a35ca5356caacb7340cb7ebc221bafd9c32c4c774b94ca3279c9ea64f3dcf8',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2a-cleanup-join-20261201/r2a-cleanup-join-verification.json':
    'dbd9cad9f15e381282755ad83db5c3458f8e90526dd37dbb2d1ce372528d41bf',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2-scheduling-watchdogs-20261201/r2-scheduling-watchdogs-verification-v2.json':
    '3452d4405be66dba73e2bdf6e167787a0518b0dc44d7493a1db3cdb57e55e927',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2-scheduling-watchdogs-20261201/r2-scheduling-watchdogs-verification.json':
    '1747d0b8007f4355aaf4315c08d24671e1147270ba307db9007b39771248e3fb',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1a-schema-fix-20261201/r1a-schema-verification.json':
    'a5a2e8bf9ac94a47fb274962d78aa39c5694dc94cdc3c4d4244d202b9c3c5e77',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1-transport-fix-20261201/r1-transport-verification-v2.json':
    'd7931e626a93e52aa5b563acd3466f2775c7b7d2ad6578f212c6cd622cda4325',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs':
    'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723',
  'calibration/region-lab/native/timing-r2-win32-power-status.cs':
    'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36',
  'calibration/region-lab/approval.timing-feasibility-r2.json':
    '9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37',
  'calibration/region-lab/timing-feasibility-r2.proposed.json':
    '5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b',
  'calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json':
    '67f42749540d6f1e7f4524229e1e81f7b909a1727996461ba49f07e9307e7c74',
  'calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json':
    '4965b6139d245270912bb60db6b1541d189fa248363aa7c25d09cba422b35d6d',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v2-20261201/stage-b-v2-verification.json':
    '068bfd39d07a05fde85a4b847631762137750f309fd7c4b08ba9e919e7e1e537',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v3-20261201/stage-a-v3-verification.json':
    'e055e127284d4af53785aec01525f03c0d62e9d07122bb62c7c92030bf1bf31c',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json':
    '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
  'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe':
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  'calibration/region-lab/native/timing-r1-win32-job-broker.exe':
    '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
};
const preservedChecks = Object.entries(preservedExpected).map(([rel, expected]) => {
  const actual = sha256File(rel);
  return { file: rel, expected, actual, match: actual === expected };
});

// 8. Verify 44/44 frozen V4 pins & 13/13 screen1 saved files
const acceptedV2Pkg = JSON.parse(
  fs.readFileSync(
    p('docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json'),
    'utf8',
  ),
);
const liveV4Sources = timingSourcesV4(root);
const liveV4InventorySha = hashR2(liveV4Sources);
const frozenV4Matched =
  liveV4InventorySha === acceptedV2Pkg.finalSourceInventorySha256 && Object.keys(liveV4Sources).length === 44;

const screen1Verify = verifySavedTimingRunV3(
  p('calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1'),
);

const report = {
  checkpoint: 'timing-r2-stage-b-r2b-cleanup-proof-20261201',
  scope: 'R2B_PHASE3_AFFIRMATIVE_CLEANUP_HOOK_PROOF_ONLY',
  generatedAtUtc: new Date().toISOString(),
  reviewReference: 'docs/CODEX-R2A-CLEANUP-JOIN-REVIEW-2026-12-01.md',
  remainingStageBFindingsDeferredToNextCheckpoints: [
    'R3: real Stage B CLI & Phase 3 fixture wiring + partial evidence persistence',
    'R4: Phase 3 invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet',
  ],
  positiveControlFixtureUpdateRecord: [
    {
      test: 'R2-6 Subcase A (delayed positive cleanup control)',
      change:
        'Updated positive-control mock onAbort callback from void return to affirmative { cleanupComplete: true, unresolvedContainers: 0 } (matching Codex delayed-positive probe); ZERO assertions weakened or removed, and void-returning callbacks are now explicitly asserted fail-closed in R2-8(d).',
    },
  ],
  initialFailureAndFixRecord: [
    {
      finding: 'R2a negative cleanup proof discarded (docs/CODEX-R2A-CLEANUP-JOIN-REVIEW-2026-12-01.md)',
      initialDefect:
        'runStageBPhase3ControlledSuiteR2 awaited check.onAbort(ctx) and onAbortCleanup(...) but discarded both return values, fabricating cleanupComplete:true and unresolvedContainers:0 whenever the promises settled without throwing/timing out.',
      fix: 'Added evaluateCleanupHookOutcomeR2 & mergePhase3AbortCleanupProofR2 enforcing an affirmative proof contract, preserving raw outcomes and reasons for both hooks, failing closed on explicit negative/void/malformed/absent hooks (explicitly distinguishing verified noOwnedResources), deduplicating identical unresolvedIds while retaining conservative debt for unknown identities, and propagating debt/reasons into check, phase3, cleanupCoordination, and decision.',
      retestResult: 'PASS (45/45 R2 synthetic tests, 98/98 combined tests, 9/9 runtime mutations caught via AssertionError with zero timeouts)',
    },
    {
      test: 'Initial R2b mutation audit r2b-cleanup-proof-verification.json (a6e8bde7..., preserved untouched)',
      initialFailure:
        'Passed 98/98 tests and caught 8/9 mutations via AssertionError (including R2BM9), while R2M4_DISABLE_WATCHDOG_TIMER_ARM hit subprocess timeout on unbounded await p inside R2-8 helper.',
      fix: 'Added 200ms unref AssertionError guard around await p in R2-8 runNestedPhase3Timeout helper so disabling watchdog timers fails immediately via AssertionError.',
      retestResult: 'PASS (45/45 R2 synthetic tests, 98/98 combined tests, 9/9 runtime mutations caught via AssertionError with zero timeouts)',
    },
  ],
  syntaxChecks,
  r2SyntheticSuites: {
    suites: r2Suites,
    exitStatus: r2Run.status,
    counts: r2Counts,
    ok: r2Run.status === 0 && r2Counts.fail === 0 && r2Counts.tests === r2Counts.pass && r2Counts.pass === 45,
  },
  frozenR1CompatibleSuites: {
    suites: frozenR1Suites,
    exitStatus: frozenR1Run.status,
    counts: frozenR1Counts,
    ok:
      frozenR1Run.status === 0 &&
      frozenR1Counts.fail === 0 &&
      frozenR1Counts.tests === frozenR1Counts.pass &&
      frozenR1Counts.pass === 53,
  },
  totalCombinedTests: {
    tests: (r2Counts.tests || 0) + (frozenR1Counts.tests || 0),
    pass: (r2Counts.pass || 0) + (frozenR1Counts.pass || 0),
    fail: (r2Counts.fail || 0) + (frozenR1Counts.fail || 0),
  },
  runtimeMutations: {
    total: mutationResults.length,
    caught: mutationResults.filter((m) => m.caught).length,
    allCaught: mutationResults.every((m) => m.caught),
    results: mutationResults,
  },
  deferredCliChecks: {
    stageBCli: {
      exitStatus: stageBCliCheck.status,
      hasExpectedReason: (stageBCliCheck.stdout + stageBCliCheck.stderr).includes('TIMING_R2_STAGE_B_NOT_AUTHORIZED'),
    },
    stageCCli: {
      exitStatus: stageCCliCheck.status,
      hasExpectedReason: (stageCCliCheck.stdout + stageCCliCheck.stderr).includes('TIMING_R2_PHYSICAL_NOT_AUTHORIZED'),
    },
  },
  forbiddenAbsentFiles,
  allForbiddenAbsent: forbiddenAbsentFiles.every((f) => !f.exists),
  preservedChecks,
  allPreservedMatched: preservedChecks.every((c) => c.match),
  frozenV4Inventory: {
    expectedSourceInventorySha256: acceptedV2Pkg.finalSourceInventorySha256,
    actualSourceInventorySha256: liveV4InventorySha,
    pinCount: Object.keys(liveV4Sources).length,
    matched: frozenV4Matched,
  },
  screen1Verification: {
    verified: screen1Verify.verified,
    fileCount: screen1Verify.files,
  },
  stage8Status: 'INCOMPLETE',
  latestFullReportedAccuracyResult: '29 passed, 9 failed, 4 inconclusive of 42',
};

const allOk =
  syntaxChecks.every((s) => s.ok) &&
  report.r2SyntheticSuites.ok &&
  report.frozenR1CompatibleSuites.ok &&
  report.runtimeMutations.allCaught &&
  report.deferredCliChecks.stageBCli.exitStatus === 2 &&
  report.deferredCliChecks.stageBCli.hasExpectedReason &&
  report.deferredCliChecks.stageCCli.exitStatus === 2 &&
  report.deferredCliChecks.stageCCli.hasExpectedReason &&
  report.allForbiddenAbsent &&
  report.allPreservedMatched &&
  report.frozenV4Inventory.matched &&
  report.screen1Verification.verified === true &&
  report.screen1Verification.fileCount === 13;

report.overallPass = allOk;

fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
const reportSha = sha256File(outPath);
console.log(
  JSON.stringify(
    {
      overallPass: allOk,
      r2Tests: r2Counts,
      frozenR1Tests: frozenR1Counts,
      totalTests: report.totalCombinedTests,
      mutationsCaught: `${report.runtimeMutations.caught}/${report.runtimeMutations.total}`,
      mutationsDetail: mutationResults.map((m) => ({
        id: m.id,
        caught: m.caught,
        exitStatus: m.exitStatus,
        timedOut: m.timedOut,
        fail: m.counts.fail,
        hasAssertionError: m.hasAssertionError,
      })),
      preservedMatched: `${preservedChecks.filter((c) => c.match).length}/${preservedChecks.length}`,
      frozenV4Pins: `${Object.keys(liveV4Sources).length}/44 (${frozenV4Matched})`,
      screen1Files: `${screen1Verify.files} (verified=${screen1Verify.verified})`,
      allForbiddenAbsent: report.allForbiddenAbsent,
      syntaxFileHashes: Object.fromEntries(syntaxChecks.map((s) => [s.file, s.sha256])),
      reportPath: path.relative(root, outPath).replace(/\\/g, '/'),
      reportSha256: reportSha,
    },
    null,
    2,
  ),
);
process.exit(allOk ? 0 : 1);
