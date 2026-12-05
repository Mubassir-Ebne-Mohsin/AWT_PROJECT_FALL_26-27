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
  verifyLocalImportClosureR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const p = (rel) => path.join(root, rel);
const shaFile = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');

const outputPath = path.join(__dirname, 'stage-a-v3-verification.json');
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

// 2. Independently verify complete static + dynamic local import closure of Stage A allowlist
const importClosure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, root);
assert.equal(importClosure.verified, true);
assert.deepEqual(importClosure.missing, []);

// 3. ESM syntax checks on all 10 new R2 .mjs files
const newEsmFiles = [
  'calibration/region-lab/timing-feasibility-r2.mjs',
  'calibration/region-lab/lib/timing-r2-core.mjs',
  'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r2-package-binding.mjs',
  'calibration/region-lab/lib/timing-r2-harness.mjs',
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
];
for (const rel of newEsmFiles) {
  const chk = spawnSync(process.execPath, ['--check', p(rel)], { encoding: 'utf8', windowsHide: true });
  assert.equal(chk.status, 0, `ESM syntax check failed for ${rel}: ${chk.stderr}`);
}

const runTestSuites = (suites, envExtra = {}, loaderUrl = null, timeoutMs = 15000) => {
  const args = loaderUrl ? ['--experimental-loader', loaderUrl, '--test', ...suites.map(p)] : ['--test', ...suites.map(p)];
  const res = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
    timeout: timeoutMs,
    windowsHide: true,
  });
  const passMatch = (res.stdout || '').match(/ℹ pass (\d+)/);
  const failMatch = (res.stdout || '').match(/ℹ fail (\d+)/);
  return {
    status: res.status,
    signal: res.signal,
    timedOut: res.error?.code === 'ETIMEDOUT',
    pass: passMatch ? Number(passMatch[1]) : 0,
    fail: failMatch ? Number(failMatch[1]) : 0,
    stdout: res.stdout,
    stderr: res.stderr,
  };
};

// 4. Run all 5 NEW R2 synthetic test suites (24 tests total)
const r2Tests = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
];
const r2SuiteRun = runTestSuites(r2Tests);
assert.equal(r2SuiteRun.status, 0, `R2 synthetic tests failed:\n${r2SuiteRun.stdout}\n${r2SuiteRun.stderr}`);
assert.equal(r2SuiteRun.pass, 24, 'Expected 24/24 passing R2 synthetic tests');
assert.equal(r2SuiteRun.fail, 0);

// 5. Re-verify the 4 post-consumption-compatible frozen R1/V4 synthetic suites (53 tests)
const postConsumptionCompatibleR1Suites = [
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
];
const existingSuiteRun = runTestSuites(postConsumptionCompatibleR1Suites);
assert.equal(existingSuiteRun.status, 0, `Compatible frozen R1/V4 suites failed:\n${existingSuiteRun.stdout}`);
assert.equal(existingSuiteRun.pass, 53, 'Expected 53/53 passing compatible frozen R1/V4 suites');
assert.equal(existingSuiteRun.fail, 0);

// 6. Live deferred R2 CLI fail-closed checks (--preflight and --measure)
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

// 7. Run all 18 deliberate in-memory mutations (14 prior + 4 new R1-v2 / R2-v2 guards)
const loaderUrl = pathToFileURL(path.join(__dirname, 'mutant-loader.mjs')).href;
const mutants = [
  { id: 'M1_PARSER_ACCEPTS_NONEMPTY_STDERR', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M2_PARSER_ACCEPTS_LOWERCASE_MALFORMED', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M3_UNKNOWN_POWER_AFTER_READABLE_ALLOWED', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M4_STAGE_C_AUTH_BYPASS', suite: 'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs' },
  { id: 'M5_ALLOW_R1_PROPOSAL_REUSE', suite: 'calibration/region-lab/test/timing-r2-package-binding.test.mjs' },
  { id: 'M6_ALLOW_V2_BROKER_REUSE', suite: 'calibration/region-lab/test/timing-r2-package-binding.test.mjs' },
  { id: 'M7_SUBPHASE_MONOTONICITY_DISABLED', suite: 'calibration/region-lab/test/timing-r2-host-sampler.test.mjs' },
  { id: 'M8_R1_WEAK_EXIT_PROOF_ACCEPTS_UNVERIFIED', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M9_R1_EXIT_PROOF_IGNORES_ROOT_AND_DESCENDANTS', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M10_R2_ACCEPT_PRE_EXECUTION_BOUND_FALSE', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M11_R2_ACCEPT_WORKER_TERMINATION_FALSE', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M12_R3_UNBOUNDED_LAUNCH_NO_DEADLINE', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M13_R3_SECOND_CLOSE_RENEWS_CUTOFF', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M14_R3_DROP_CUTOFF_OPTS_ON_TERMINATE_VERIFY', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M15_R1V2_OPTIONAL_ROLE_GENERATION', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M16_R1V2_OPTIONAL_CONTAINER_TOKEN', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M17_R1V2_SKIP_STABLE_BINDING_CHECK', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
  { id: 'M18_R2V2_SKIP_DYNAMIC_IMPORT_CLOSURE', suite: 'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs' },
];
const mutationResults = [];
for (const m of mutants) {
  const res = runTestSuites([m.suite], { SF_R2_MUTANT: m.id }, loaderUrl, 10000);
  const caught = res.status !== 0 && (res.fail >= 1 || res.timedOut);
  assert.equal(caught, true, `Mutant ${m.id} was NOT caught! status=${res.status}, fail=${res.fail}`);
  mutationResults.push({
    id: m.id,
    caught: true,
    exitCode: res.status,
    failedTests: res.fail,
    timedOut: res.timedOut,
  });
}

// 8. Strict preservation verification of frozen R1/V3/V4 artifacts, consumed screen1, prior Stage A v1 & v2 audits & archived V2 baseline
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
  'calibration/region-lab/approval.timing-feasibility-r2.json':
    '9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37',
  'calibration/region-lab/native/timing-r2-win32-power-status.cs':
    'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs':
    'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-20261201/stage-a-verification.json':
    '626402b62333ca78a3364aec722ce29afb4619a7e99e4e102740d23216a711f8',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v2-20261201/stage-a-v2-verification.json':
    '665af779808825b212e16793c8acf3072b4eb15f9bd79f3203f9706807cd5ab3',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v3-20261201/baseline/timing-r2-host-sampler.mjs':
    '4c11546ed06ff7aa77c99bbd7dc8d85543fde3bb5bfc0f4b78085b00c53bd4de',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v3-20261201/baseline/timing-r2-harness.mjs':
    'f9d9a4dd360556f721f909aed54f0b632121455ac90535da50375b911a68663c',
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

// 9. Compute refreshed complete 22-file Stage A source closure (Stage A source-only, NOT full Stage C physical provenance)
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
  kind: 'timing-r2-stage-a-v3-verification',
  head: 'f22701d',
  addressesCodexReview: 'docs/CODEX-R2-STAGE-A-V2-REVIEW-2026-12-01.md',
  authorizedProposalSha256: '5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b',
  stageAOnlyScope: true,
  inventoryScopeNote:
    '22-file Stage A source closure is verified complete for all static and dynamic local ESM imports of Stage A R2 modules (including collector.mjs, v3-method.mjs, empirical-fit.mjs). It remains Stage A source-only provenance, distinct from future Stage B frozen binary/build provenance and Stage C integrated physical runtime provenance.',
  compilationPerformed: false,
  stageBBinariesExist: false,
  nativeExecutionPerformed: false,
  physicalExecutionPerformed: false,
  r2LedgerExists: false,
  localImportClosureVerified: importClosure,
  esmSyntaxChecksPassed: newEsmFiles.length,
  newR2SyntheticTests: { suites: r2Tests.length, passed: r2SuiteRun.pass, failed: r2SuiteRun.fail },
  existingFrozenR1V4CompatibleSuites: {
    suites: postConsumptionCompatibleR1Suites.length,
    passed: existingSuiteRun.pass,
    failed: existingSuiteRun.fail,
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
  stageASourceClosurePinCount: TIMING_SOURCE_ALLOWLIST_STAGE_A_R2.length,
  stageASourceClosureInventorySha256: stageAInventorySha256,
  stageASourceClosurePins: stageASources,
  r2PlansSeed9209: r2Plans,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(audit, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      localImportClosureVerified: {
        verified: importClosure.verified,
        closureCount: importClosure.closureCount,
        missingCount: importClosure.missing.length,
      },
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
        pinnedPreservedCount: Object.keys(pinnedPreserved).length,
      },
      stageASourceClosurePinCount: audit.stageASourceClosurePinCount,
      stageASourceClosureInventorySha256: audit.stageASourceClosureInventorySha256,
      stageBBinariesExist: audit.stageBBinariesExist,
      r2LedgerExists: audit.r2LedgerExists,
    },
    null,
    2,
  ),
);
