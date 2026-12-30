import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { verifySavedTimingRunV3 } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';
import { timingSourcesV4 } from '../../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';
import { hashR2, makePlansR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_A_R2,
  TIMING_STAGE_B_FROZEN_BINARIES_R2,
  timingSourcesStageAR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const p = (rel) => path.join(root, rel);
const shaFile = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');

const outputPath = path.join(__dirname, 'stage-a-verification.json');
assert.equal(fs.existsSync(outputPath), false, `Exclusive output already exists: ${outputPath}`);

// 1. Confirm ZERO compilation, ZERO Stage B binaries, ZERO R2 ledger creation
for (const binRel of TIMING_STAGE_B_FROZEN_BINARIES_R2) {
  assert.equal(fs.existsSync(p(binRel)), false, `Stage A forbids compiled binary: ${binRel}`);
}
assert.equal(
  fs.existsSync(p('calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json')),
  false,
  'Stage A forbids creating R2 consumption ledger',
);

// 2. ESM syntax checks on all new R2 .mjs files
const newEsmFiles = [
  'calibration/region-lab/timing-feasibility-r2.mjs',
  'calibration/region-lab/lib/timing-r2-core.mjs',
  'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r2-package-binding.mjs',
  'calibration/region-lab/lib/timing-r2-harness.mjs',
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
];
for (const rel of newEsmFiles) {
  const chk = spawnSync(process.execPath, ['--check', p(rel)], { encoding: 'utf8', windowsHide: true });
  assert.equal(chk.status, 0, `ESM syntax check failed for ${rel}: ${chk.stderr}`);
}

// 3. Run all 4 NEW R2 synthetic test suites
const r2Tests = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
];
const runTestSuites = (suites, envExtra = {}, loaderUrl = null) => {
  const args = loaderUrl ? ['--experimental-loader', loaderUrl, '--test', ...suites.map(p)] : ['--test', ...suites.map(p)];
  const res = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
    windowsHide: true,
  });
  const passMatch = res.stdout.match(/ℹ pass (\d+)/);
  const failMatch = res.stdout.match(/ℹ fail (\d+)/);
  return {
    status: res.status,
    pass: passMatch ? Number(passMatch[1]) : 0,
    fail: failMatch ? Number(failMatch[1]) : 0,
    stdout: res.stdout,
    stderr: res.stderr,
  };
};

const r2SuiteRun = runTestSuites(r2Tests);
assert.equal(r2SuiteRun.status, 0, `R2 synthetic tests failed:\n${r2SuiteRun.stdout}\n${r2SuiteRun.stderr}`);
assert.equal(r2SuiteRun.pass, 16, 'Expected 16/16 passing R2 synthetic tests');
assert.equal(r2SuiteRun.fail, 0);

// 4. Re-verify frozen R1/V3/V4 isolated synthetic suites that do not assert pre-consumption on-disk R1 receipt/ledger
// Note: approval.timing-feasibility-r1.json (activated) and timing-feasibility-r1-attempt-consumed.json (consumed)
// are preserved untouched after timing-r1-20261201-screen1; historical pre-consumption receipt/ledger tests are NOT
// weakened or modified, and all 44 frozen V4 source/test pins are verified byte-identical in step 7.
const postConsumptionCompatibleR1Suites = [
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
];
const existingSuiteRun = runTestSuites(postConsumptionCompatibleR1Suites);
assert.equal(existingSuiteRun.status, 0, `Post-consumption compatible frozen R1/V4 suites failed:\n${existingSuiteRun.stdout}`);
assert.equal(existingSuiteRun.fail, 0);

// 5. Live deferred R2 CLI fail-closed checks (--preflight and --measure)
const cliChecks = [];
for (const cliArgs of [['--preflight'], ['--measure', 'timing-r2-20261201-screen1']]) {
  const res = spawnSync(
    process.execPath,
    ['--max-old-space-size=192', p('calibration/region-lab/timing-feasibility-r2.mjs'), ...cliArgs],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(res.status, 2, `Expected exit 2 for CLI ${cliArgs.join(' ')}, got ${res.status}`);
  const parsed = JSON.parse(res.stdout.trim());
  assert.equal(parsed.allowed, false);
  assert.equal(parsed.ledgerExists, false);
  assert.equal(parsed.attemptConsumed, false);
  assert.equal(parsed.error, 'TIMING_R2_PHYSICAL_NOT_AUTHORIZED');
  cliChecks.push({ args: cliArgs, exitCode: res.status, error: parsed.error, ledgerExists: parsed.ledgerExists });
}

// 6. Run 7 deliberate in-memory mutations via mutant-loader.mjs and prove every single one fails tests
const loaderUrl = pathToFileURL(path.join(__dirname, 'mutant-loader.mjs')).href;
const mutants = [
  { id: 'M1_PARSER_ACCEPTS_NONEMPTY_STDERR', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M2_PARSER_ACCEPTS_LOWERCASE_MALFORMED', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M3_UNKNOWN_POWER_AFTER_READABLE_ALLOWED', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M4_STAGE_C_AUTH_BYPASS', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M5_ALLOW_R1_PROPOSAL_REUSE', suite: 'calibration/region-lab/test/timing-r2-package-binding.test.mjs' },
  { id: 'M6_ALLOW_V2_BROKER_REUSE', suite: 'calibration/region-lab/test/timing-r2-package-binding.test.mjs' },
  { id: 'M7_SUBPHASE_MONOTONICITY_DISABLED', suite: 'calibration/region-lab/test/timing-r2-host-sampler.test.mjs' },
];
const mutationResults = [];
for (const m of mutants) {
  const res = runTestSuites([m.suite], { SF_R2_MUTANT: m.id }, loaderUrl);
  assert.notEqual(res.status, 0, `Mutant ${m.id} was NOT caught!`);
  assert.ok(res.fail >= 1, `Expected >=1 failing test for mutant ${m.id}`);
  mutationResults.push({ id: m.id, caught: true, exitCode: res.status, failedTests: res.fail });
}

// 7. Strict preservation verification of R1/V3/V4 frozen artifacts, consumed screen1, and R2 proposal
const verifiedScreen1 = verifySavedTimingRunV3(
  p('calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1'),
);
assert.equal(verifiedScreen1.verified, true);
assert.equal(verifiedScreen1.files, 13);

const acceptedV2Pkg = JSON.parse(
  fs.readFileSync(
    p('docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json'),
    'utf8',
  ),
);
const liveV4Sources = timingSourcesV4(root);
assert.equal(hashR2(liveV4Sources), acceptedV2Pkg.finalSourceInventorySha256, 'Frozen 44-pin V4 inventory drifted!');

const pinnedPreserved = {
  'calibration/region-lab/timing-feasibility-r2.proposed.json':
    '5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json':
    '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
  'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe':
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  'calibration/region-lab/native/timing-r1-win32-job-broker.exe':
    '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
};
for (const [rel, expected] of Object.entries(pinnedPreserved)) {
  assert.equal(shaFile(rel), expected, `Preserved artifact hash mismatch: ${rel}`);
}

// 8. Compute Stage A source pins & R2 deterministic 9-plan hashes
const stageASources = timingSourcesStageAR2(root);
const stageAInventorySha256 = hashR2(stageASources);
const r2Plans = makePlansR2().map((pl) => ({
  position: pl.cell.position,
  cellId: pl.cell.cellId,
  mode: pl.cell.mode,
  rps: pl.cell.rps,
  seed: pl.cell.seed,
  scheduledRoots: pl.roots.length,
  planSha256: pl.sha256,
}));

const audit = {
  date: '2026-12-01',
  kind: 'timing-r2-stage-a-verification',
  head: 'f22701d',
  authorizedProposalSha256: '5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b',
  stageAOnlyScope: true,
  compilationPerformed: false,
  stageBBinariesExist: false,
  nativeExecutionPerformed: false,
  physicalExecutionPerformed: false,
  r2LedgerExists: false,
  initialFailuresAndFixesRecorded: [
    'timing-r2-csharp-contract.test.mjs initially scanned XML comments in timing-r2-win32-power-status.cs which mentioned zero System.Windows.Forms; updated assertion to strip comments before checking executable code.',
    'timing-r2-harness.mjs initially passed repository workspace constant to assertRunRootInsideWorkspace even when custom isolated root was injected in synthetic tests; updated to use (root === repository ? workspace : root) while keeping production workspace containment identical.',
    'Initial run-stage-a-verification.mjs replayed pre-consumption R1 deferred-receipt/absent-ledger suites against the post-consumption on-disk R1 receipt and consumed ledger (timing-feasibility-r1-attempt-consumed.json); narrowed R1 replay to the 4 post-consumption-compatible frozen suites while verifying all 44/44 frozen V4 source/test pins byte-identical without editing old R1 tests, receipt, or ledger.',
    'Mutant M4_STAGE_C_AUTH_BYPASS caught a real single-flag test gap in timing-r2-core-and-parser.test.mjs (which initially tested Stage C refusal only when all 4 flags were deferred together); added isolated single-flag Stage C refusal assertions for every flag so M4 is caught.',
  ],
  esmSyntaxChecksPassed: newEsmFiles.length,
  newR2SyntheticTests: { suites: r2Tests.length, passed: r2SuiteRun.pass, failed: r2SuiteRun.fail },
  existingFrozenR1V4CompatibleSuites: {
    suites: postConsumptionCompatibleR1Suites.length,
    passed: existingSuiteRun.pass,
    failed: existingSuiteRun.fail,
    note: 'Remaining 4 historical R1 suites assert pre-consumption deferred R1 receipt/absent R1 ledger; preserved untouched (all 44/44 frozen V4 source/test pins verified byte-identical).',
  },
  liveDeferredCliFailClosedChecks: cliChecks,
  inMemoryRuntimeMutations: {
    total: mutationResults.length,
    caught: mutationResults.filter((x) => x.caught).length,
    results: mutationResults,
  },
  preservationVerified: {
    consumedScreen1VerifiedFiles: verifiedScreen1.files,
    frozenV4InventoryPinCount: Object.keys(liveV4Sources).length,
    frozenV4InventorySha256: acceptedV2Pkg.finalSourceInventorySha256,
    pinnedPreservedHashes: pinnedPreserved,
  },
  stageAReceiptSha256: shaFile('calibration/region-lab/approval.timing-feasibility-r2.json'),
  stageASourcePinCount: TIMING_SOURCE_ALLOWLIST_STAGE_A_R2.length,
  stageASourceInventorySha256: stageAInventorySha256,
  stageASourcePins: stageASources,
  r2PlansSeed9209: r2Plans,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(audit, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      esmSyntaxChecksPassed: audit.esmSyntaxChecksPassed,
      newR2SyntheticTests: audit.newR2SyntheticTests,
      existingFrozenR1V4CompatibleSuites: audit.existingFrozenR1V4CompatibleSuites,
      liveDeferredCliFailClosedChecks: audit.liveDeferredCliFailClosedChecks,
      inMemoryRuntimeMutations: {
        total: audit.inMemoryRuntimeMutations.total,
        caught: audit.inMemoryRuntimeMutations.caught,
      },
      preservationVerified: {
        consumedScreen1VerifiedFiles: audit.preservationVerified.consumedScreen1VerifiedFiles,
        frozenV4InventoryPinCount: audit.preservationVerified.frozenV4InventoryPinCount,
      },
      stageASourcePinCount: audit.stageASourcePinCount,
      stageASourceInventorySha256: audit.stageASourceInventorySha256,
      stageAReceiptSha256: audit.stageAReceiptSha256,
      stageBBinariesExist: audit.stageBBinariesExist,
      r2LedgerExists: audit.r2LedgerExists,
    },
    null,
    2,
  ),
);
