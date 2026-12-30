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
const outPath = path.join(here, 'r2-scheduling-watchdogs-verification-v2.json');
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

// 1. Syntax checks on modified/new R2 files
const syntaxTargets = [
  'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
];
const syntaxChecks = syntaxTargets.map((rel) => {
  const r = runNode(['--check', p(rel)]);
  return { file: rel, ok: r.status === 0, status: r.status, sha256: sha256File(rel) };
});

// 2. All 8 R2 synthetic suites (42 tests expected)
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

// 4. 7 targeted in-memory R2 scheduling/watchdog runtime mutations (no workspace edits)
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
];

const mutationResults = mutations.map((m) => {
  const r = runNode(
    ['--experimental-loader', loaderUrl, '--test', p(m.targetSuite)],
    { TIMING_R2_SCHED_MUTATION: m.id },
    10000,
  );
  const counts = parseNodeTestCounts(r.stdout);
  const combined = r.stdout + '\n' + r.stderr;
  const targetMissing = combined.includes('MUTATION_TARGET_NOT_FOUND');
  const hasAssertionError = combined.includes('AssertionError');
  const hasUnsettledEventLoop = combined.includes('Promise resolution is still pending');
  return {
    id: m.id,
    description: m.description,
    targetSuite: m.targetSuite,
    caught: r.status === 1 && !r.timedOut && !targetMissing && hasAssertionError && (counts.fail ?? 0) > 0,
    exitStatus: r.status,
    timedOut: r.timedOut,
    hasAssertionError,
    hasUnsettledEventLoop,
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

// 7. Verify preserved hashes (accepted R1a transport & wire tests untouched, archived R2 baselines, pinned C# sources, Stage B V1/V2 packets & audits, R1 ledger, frozen binaries)
const preservedExpected = {
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs':
    '1a6974e5b6cc189b79f35e003385f53c564c50de626bc94da8afe777fa83c8f0',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs':
    '8e2d8bc2cb7491261c5ac55d2d8468d22c339a05794766f5c363afcfb576f68d',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1a-schema-fix-20261201/r1a-schema-verification.json':
    'a5a2e8bf9ac94a47fb274962d78aa39c5694dc94cdc3c4d4244d202b9c3c5e77',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2-scheduling-watchdogs-20261201/baseline/timing-r2-stage-b-runner.mjs':
    'efea7bf48111fede970a3a9238b2c212c060ba9ce2deb99c008d31f70df91870',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2-scheduling-watchdogs-20261201/baseline/timing-r2-stage-b-runner.test.mjs':
    'ee44f613a7b1554af70f7177d9cd2c80eb7411453e74a535f91ea71c04a1b693',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2-scheduling-watchdogs-20261201/r2-scheduling-watchdogs-verification.json':
    '1747d0b8007f4355aaf4315c08d24671e1147270ba307db9007b39771248e3fb',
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
  checkpoint: 'timing-r2-stage-b-r2-scheduling-watchdogs-20261201',
  scope: 'R2_ANCHORED_SCHEDULING_AND_WATCHDOGS_ONLY',
  generatedAtUtc: new Date().toISOString(),
  reviewReference: 'docs/CODEX-R2-STAGE-B-V2-REVIEW-2026-12-01.md',
  remainingStageBFindingsDeferredToNextCheckpoints: [
    'R3: real Stage B CLI & Phase 3 fixture wiring + partial evidence persistence',
    'R4: Phase 3 invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet',
  ],
  initialFailureAndFixRecord: [
    {
      test: 'R2-5 Case C (exact 180000ms boundary vs 179999ms)',
      initialFailure:
        'Initial runStageBValidationR2 post-receipt check used > totalBudgetMs while DeadlineTimers expiry timer fired at >= totalBudgetMs (180000ms), causing Case C at exact 180000ms to fail.',
      fix: 'Unified runStageBValidationR2 post-receipt and final checks to consistent fail-closed >= totalBudgetMs (matching DeadlineTimers, isCleanupCutoffExpiredR2, and pre-phase checks); updated R2-5 Case C to verify 179999ms passes while 180000ms and 180001ms both fail closed.',
      retestResult: 'PASS (42/42 R2 synthetic tests, 95/95 combined tests)',
    },
    {
      test: 'Initial R2 mutation audit r2-scheduling-watchdogs-verification.json (1747d0b8..., preserved untouched)',
      initialFailure:
        'Caught 4/7 mutants (R2M1, R2M2, R2M3, R2M6): R2M4 timed out instead of throwing a fast AssertionError; R2M5 survived because vc.advance(601) executed synchronously before watchdog.race() entered; R2M7 survived because Win32JobBrokerClientV3 internal RPC timeout already bounded shutdown.',
      fix: 'Yielded via await Promise.resolve() before vc.advance(601) in R2-4 test 4 so post-receipt check is genuinely exercised; added R2-4 test 2b with a never-settling broker.shutdown() promise to directly test runBoundedCleanupR2 outer watchdog; added 250ms unref AssertionError guards around hung watchdog tests so disabling watchdog timers fails fast via AssertionError.',
      retestResult: 'PASS (42/42 R2 synthetic tests, 95/95 combined tests, 7/7 runtime mutations caught via AssertionError with zero timeouts)',
    },
  ],
  syntaxChecks,
  r2SyntheticSuites: {
    suites: r2Suites,
    exitStatus: r2Run.status,
    counts: r2Counts,
    ok: r2Run.status === 0 && r2Counts.fail === 0 && r2Counts.tests === r2Counts.pass && r2Counts.pass === 42,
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
        hasUnsettledEventLoop: m.hasUnsettledEventLoop,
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
