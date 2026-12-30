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
const outPath = path.join(here, 'r1a-schema-verification.json');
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

// 1. Syntax checks on modified/related R1a files
const syntaxTargets = [
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
];
const syntaxChecks = syntaxTargets.map((rel) => {
  const r = runNode(['--check', p(rel)]);
  return { file: rel, ok: r.status === 0, status: r.status, sha256: sha256File(rel) };
});

// 2. All 7 R2 synthetic suites (37 tests expected: 36 prior + 1 R1a raw-Buffer schema suite)
const r2Suites = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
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

// 4. 7 targeted in-memory R1 + R1a transport runtime mutations (no workspace edits)
const mutations = [
  {
    id: 'R1M1_LISTEN_FOR_JOB_EXIT_INSTEAD_OF_JOB_EXITED',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Re-introduce fictional job-exit listener instead of pinned C# job-exited event',
  },
  {
    id: 'R1M2_DELETE_ACTIVE_JOB_ON_JOB_EXITED_BEFORE_VERIFY',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Re-introduce premature activeJobIds.delete on job-exited before verifyJob confirms exit',
  },
  {
    id: 'R1M3_REQUIRE_NONEXISTENT_VERIFY_INBUDGET_KEY',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Re-introduce reply.inBudget === true requirement incompatible with C# HandleVerify success format',
  },
  {
    id: 'R1M4_IGNORE_VERIFY_ASSIGNED_COUNT_ZERO',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Drop assignedCount === 0 verification on HandleVerify reply',
  },
  {
    id: 'R1M5_IGNORE_VERIFY_POST_CUTOFF_EXPIRY',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Drop !expiredAfter local cutoff check on HandleVerify reply',
  },
  {
    id: 'R1M6_IGNORE_SHUTDOWN_UNRESOLVED_OR_EXPIRED',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Weaken HandleShutdown expiredBeforeOrDuringShutdown/inBudgetVerified check',
  },
  {
    id: 'R1AM7_BYPASS_RAW_REMAINING_PIDS_ARRAY_GUARD',
    targetSuite: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    description: 'Bypass raw Array.isArray(reply.remainingPids) guard by coercing malformed/missing remainingPids to []',
  },
];

const mutationResults = mutations.map((m) => {
  const r = runNode(
    ['--experimental-loader', loaderUrl, '--test', p(m.targetSuite)],
    { TIMING_R2_R1A_MUTATION: m.id },
    10000,
  );
  const counts = parseNodeTestCounts(r.stdout);
  const combined = r.stdout + '\n' + r.stderr;
  const targetMissing = combined.includes('MUTATION_TARGET_NOT_FOUND');
  const hasAssertionError = combined.includes('AssertionError');
  const requireAssertion = m.id === 'R1AM7_BYPASS_RAW_REMAINING_PIDS_ARRAY_GUARD';
  return {
    id: m.id,
    description: m.description,
    targetSuite: m.targetSuite,
    caught:
      r.status === 1 &&
      !r.timedOut &&
      !targetMissing &&
      (counts.fail ?? 0) > 0 &&
      (!requireAssertion || hasAssertionError),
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

// 7. Verify preserved hashes (archived R1 baselines, prior R1 audits, pinned C# sources, Stage B V1/V2 packets, Stage A V3, R1 ledger, frozen binaries)
const preservedExpected = {
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1a-schema-fix-20261201/baseline/timing-r2-win32-broker-client-v3.mjs':
    '3af364c55cb2de94ab24ca8ec7bc4bed113e96d34b6365723037f2685d0d54aa',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1a-schema-fix-20261201/baseline/timing-r2-broker-v3-wire-protocol.test.mjs':
    '429fe375fdcbc172d956890522a1b2821ab005c66062c27a5ed38ca16e2d4c43',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1a-schema-fix-20261201/baseline/r1-transport-verification-v2.json':
    'd7931e626a93e52aa5b563acd3466f2775c7b7d2ad6578f212c6cd622cda4325',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1-transport-fix-20261201/r1-transport-verification-v2.json':
    'd7931e626a93e52aa5b563acd3466f2775c7b7d2ad6578f212c6cd622cda4325',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1-transport-fix-20261201/r1-transport-verification.json':
    'daf45f62fa6e046e4e293ba6d9d50dc36340779a6e957d7dd92e2d14e92c5a2f',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1-transport-fix-20261201/baseline/timing-r2-win32-broker-client-v3.mjs':
    '3f94366ade0b18b3ef5f9c90ff5acd7b43feca1a03df614ce4c63147babf0615',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1-transport-fix-20261201/baseline/timing-r2-stage-b-runner.test.mjs':
    '59a64a87e7fc1bf1f078c1204f26d956e0abcee612dab0209c7d02420e150262',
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
  checkpoint: 'timing-r2-stage-b-r1a-schema-fix-20261201',
  scope: 'R1A_RAW_REMAINING_PIDS_SCHEMA_VALIDATION_ONLY',
  generatedAtUtc: new Date().toISOString(),
  reviewReference: 'docs/CODEX-R2-R1-TRANSPORT-FIX-REVIEW-2026-12-01.md',
  remainingStageBFindingsDeferredToNextCheckpoints: [
    'R2: anchored scheduling / bounded watchdogs (Phase 1 & Phase 2)',
    'R3: real Stage B CLI & Phase 3 fixture wiring',
    'R4: Phase 3 invocation-count accounting & repinned Stage B V3 packet',
  ],
  initialFailureAndFixRecord: [
    {
      finding: 'R1a (docs/CODEX-R2-R1-TRANSPORT-FIX-REVIEW-2026-12-01.md)',
      initialDefect:
        'verifyJob normalized missing or non-array reply.remainingPids to [] before evaluating remainingEmpty and completeExit, allowing missing/null/string/object remainingPids to produce verified exit proofs and remove activeJobIds.',
      fix: 'Validated Object.prototype.hasOwnProperty.call(reply, "remainingPids") && Array.isArray(reply.remainingPids) on the original wire reply before deriving completeExit; non-array/missing values now fail closed with ok:false, verified:false, exited:false, remainingPids:null, remainingPidsValid:false, rawRemainingPidsType, reason:"VERIFY_REMAINING_PIDS_INVALID_SCHEMA", and retain activeJobIds.',
      retestResult: 'PASS (37/37 R2 synthetic tests, 90/90 combined tests, 7/7 runtime mutations caught via AssertionError/non-timeout failures)',
    },
  ],
  syntaxChecks,
  r2SyntheticSuites: {
    suites: r2Suites,
    exitStatus: r2Run.status,
    counts: r2Counts,
    ok: r2Run.status === 0 && r2Counts.fail === 0 && r2Counts.tests === r2Counts.pass && r2Counts.pass === 37,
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
      r1aMutant: mutationResults.find((m) => m.id === 'R1AM7_BYPASS_RAW_REMAINING_PIDS_ARRAY_GUARD'),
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
