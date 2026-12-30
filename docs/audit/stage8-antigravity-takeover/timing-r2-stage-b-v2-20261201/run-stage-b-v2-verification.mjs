import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { verifySavedTimingRunV3 } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';
import { timingSourcesV4 } from '../../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  TIMING_STAGE_B_FROZEN_BINARIES_R2,
  verifyLocalImportClosureR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const p = (rel) => path.join(root, rel);
const shaFile = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

const outputPath = path.join(__dirname, 'stage-b-v2-verification.json');
assert.equal(fs.existsSync(outputPath), false, `Exclusive output already exists: ${outputPath}`);

// 1. Confirm ZERO Stage B compiled binaries & ZERO R2 consumption ledger on disk
for (const binRel of TIMING_STAGE_B_FROZEN_BINARIES_R2) {
  assert.equal(fs.existsSync(p(binRel)), false, `Compiled binary must NOT exist: ${binRel}`);
}
assert.equal(
  fs.existsSync(p('calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json')),
  false,
  'R2 consumption ledger must remain absent',
);

// 2. Validate canonical Stage B V2 packet + exact 26-file Stage B source closure
const stageBV2 = readJson('calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json');
const r2Master = readJson('calibration/region-lab/timing-feasibility-r2.proposed.json');

const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, root);
assert.equal(closure.verified, true);
assert.deepEqual(closure.missing, []);
const liveStageBPins = Object.fromEntries(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.map((rel) => [rel, shaFile(rel)]));
const liveStageBInventorySha = hashR2(liveStageBPins);

function validateStageBV2Packet(pkt, master) {
  assert.equal(pkt.format, 'stressforge-timing-feasibility-r2-stage-b-proposal-v2');
  assert.equal(pkt.id, 'timing-feasibility-r2-stage-b-v2');
  assert.equal(pkt.status, 'proposed-not-approved-not-executable');
  assert.equal(pkt.authorization.stageBCompilationAndNativeAuthorized, false, 'Stage B must not self-authorize');
  assert.equal(pkt.authorization.stageCPhysicalCampaignAuthorized, false, 'Stage C must not self-authorize');
  assert.equal(pkt.authorization.attemptsAuthorized, 0, 'attemptsAuthorized must be 0');
  assert.equal(pkt.authorization.automaticRetry, false);
  assert.equal(pkt.authorization.r2ConsumptionLedgerMustRemainAbsent, true);
  assert.equal(pkt.noPromisedLatencyGuarantee, true, 'noPromisedLatencyGuarantee must be true');

  const h = pkt.pinnedStageBExecutableHarness;
  assert.equal(h.stageBSourceClosurePinCount, TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length);
  assert.equal(h.stageBLocalImportClosureCount, closure.closureCount);
  assert.equal(h.stageBSourceClosureInventorySha256, liveStageBInventorySha, 'Stage B inventory SHA mismatch');
  for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_B_R2) {
    assert.equal(h.stageBSourceClosurePins[rel], liveStageBPins[rel], `Pin mismatch for ${rel}`);
  }

  const build = pkt.buildAndFreezeSpec;
  assert.equal(build.compiler.sha256, '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00');
  assert.ok(!build.compiler.requiredFlags.includes('/deterministic'), '/deterministic forbidden');
  assert.ok(build.compiler.requiredFlags.includes('/warnaserror+'), '/warnaserror+ required');
  assert.equal(build.oneBuildFreezePolicy.forbidOverwriteExistingBinaries, true);
  assert.equal(build.oneBuildFreezePolicy.forbidSilentRebuildsAfterFreeze, true);
  assert.equal(build.orderedBuildTargets.length, 2);
  assert.notEqual(
    build.orderedBuildTargets[1].outputBinaryFile,
    'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe',
    'must not overwrite frozen V2 broker',
  );

  assert.equal(pkt.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB, master.limits.minFreeMemoryMiB);
  assert.equal(pkt.hostGatesAndResourceBudgets.minAvailableDuringPhaseMiB, master.limits.minAvailableDuringRunMiB);
  assert.equal(pkt.hostGatesAndResourceBudgets.minLogicalCpus, master.limits.minLogicalCpus);
  assert.ok(pkt.clocksAndDeadlines.nativeValidationTotalBudgetStartRule.includes('strictly AFTER Build #1 and Build #2'));

  const [p1, p2, p3] = pkt.isolatedNativeValidationPlan.orderedPhases;
  assert.equal(p1.fixturesUsed, false, 'Phase 1 must use zero fixtures');
  assert.equal(p1.totalSamples, 30);
  assert.ok(p1.samplerScheduleResolution.includes('stageBScheduleOffsetsMs'));
  assert.equal(p2.fixturesUsed, false, 'Phase 2 must use zero fixtures');
  assert.equal(p2.samplerCount, 2, 'Phase 2 must cover dual-sampler');
  assert.equal(p2.totalSamples, 30);
  assert.equal(p3.fixturesUsed, true);
  assert.equal(p3.orderedChecks.length, 10);
  const sumLaunches = p3.orderedChecks.reduce((a, c) => a + c.expectedChildLaunches, 0);
  const sumRejected = p3.orderedChecks.reduce((a, c) => a + c.expectedPreLaunchRejectedRpcs, 0);
  assert.equal(sumLaunches, p3.totalExpectedChildLaunches, 'Phase 3 child launch count mismatch');
  assert.equal(sumRejected, p3.totalExpectedPreLaunchRejectedRpcs, 'Phase 3 rejected RPC count mismatch');

  const m = pkt.decisionAndStoppingRules.numericalSufficientMarginCriterion;
  assert.equal(m.smallSampleP99ProhibitedAsPreciseTailEstimate, true);
  for (const key of ['phase1SessionFirstSample0', 'phase1SessionSubsequentWarmMax', 'phase1SessionSubsequentWarmP95', 'phase2DualSamplerMax']) {
    assert.equal(m[key].operator, '<=', `${key} must specify explicit <= comparator`);
    assert.ok(m[key].limitMs > 0 && m[key].limitMs < 1000, `${key} limitMs must be bounded < 1000ms`);
  }
}
validateStageBV2Packet(stageBV2, r2Master);

// 3. ESM syntax checks on all 14 R2 .mjs files
const r2EsmFiles = [
  'calibration/region-lab/timing-feasibility-r2.mjs',
  'calibration/region-lab/timing-feasibility-r2-stage-b.mjs',
  'calibration/region-lab/lib/timing-r2-core.mjs',
  'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r2-package-binding.mjs',
  'calibration/region-lab/lib/timing-r2-harness.mjs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
];
for (const rel of r2EsmFiles) {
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
    timedOut: res.error?.code === 'ETIMEDOUT',
    pass: passMatch ? Number(passMatch[1]) : 0,
    fail: failMatch ? Number(failMatch[1]) : 0,
    stdout: res.stdout,
    stderr: res.stderr,
  };
};

// 4. Run all 6 R2 synthetic suites (30 tests) + 4 compatible frozen R1/V4 suites (53 tests) = 83 tests
const r2Suites = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
];
const r2Run = runTestSuites(r2Suites);
assert.equal(r2Run.status, 0, `R2 synthetic suites failed:\n${r2Run.stdout}\n${r2Run.stderr}`);
assert.equal(r2Run.pass, 30, 'Expected 30/30 R2 synthetic tests');
assert.equal(r2Run.fail, 0);

const frozenSuites = [
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
];
const frozenRun = runTestSuites(frozenSuites);
assert.equal(frozenRun.status, 0, `Frozen compatible suites failed:\n${frozenRun.stdout}`);
assert.equal(frozenRun.pass, 53, 'Expected 53/53 compatible frozen R1/V4 tests');
assert.equal(frozenRun.fail, 0);

// 5. Live deferred CLI fail-closed checks (Stage B CLI + Stage C R2 CLI)
const stageBCli = spawnSync(
  process.execPath,
  [
    '--max-old-space-size=192',
    p('calibration/region-lab/timing-feasibility-r2-stage-b.mjs'),
    '--build-and-validate',
    'calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json',
  ],
  { cwd: root, encoding: 'utf8', windowsHide: true },
);
assert.equal(stageBCli.status, 2, `Expected exit 2 from deferred Stage B CLI, got ${stageBCli.status}`);
const stageBCliOut = JSON.parse(stageBCli.stdout.trim());
assert.equal(stageBCliOut.allowed, false);
assert.equal(stageBCliOut.error, 'TIMING_R2_STAGE_B_NOT_AUTHORIZED');
assert.equal(stageBCliOut.binariesExist, false);
assert.equal(stageBCliOut.r2LedgerExists, false);

const r2CliChecks = [];
for (const cliArgs of [['--preflight'], ['--measure', 'timing-r2-20261201-screen1']]) {
  const res = spawnSync(
    process.execPath,
    ['--max-old-space-size=192', p('calibration/region-lab/timing-feasibility-r2.mjs'), ...cliArgs],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(res.status, 2);
  const parsed = JSON.parse(res.stdout.trim());
  assert.equal(parsed.allowed, false);
  assert.equal(parsed.error, 'TIMING_R2_PHYSICAL_NOT_AUTHORIZED');
  assert.equal(parsed.ledgerExists, false);
  r2CliChecks.push({ args: cliArgs, exitCode: res.status, error: parsed.error });
}

// 6. Run 8 deliberate Stage B in-memory runtime mutations
const loaderUrl = pathToFileURL(path.join(__dirname, 'mutant-loader.mjs')).href;
const runtimeMutants = [
  'SB1_BROKER_CLIENT_SKIPS_PRE_RESUME_ROLLBACK',
  'SB2_BROKER_CLIENT_DISABLES_4096B_FRAMING_CAP',
  'SB3_BUILD_ALLOWS_OVERWRITING_EXISTING_BINARY',
  'SB4_BUILD_BYPASSES_STAGE_B_AUTH',
  'SB5_ALLOW_STAGE_B_SCHEDULE_IN_PHYSICAL',
  'SB6_COMPARATOR_LOOSENS_LE_TO_ALWAYS_TRUE',
  'SB7_ORCHESTRATOR_IGNORES_POST_BUILD_BUDGET_START',
  'SB8_PHASE3_COUNTS_UNRESOLVED_CONTAINER_AS_PASS',
];
const runtimeMutationResults = [];
for (const id of runtimeMutants) {
  const res = runTestSuites(['calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs'], { SF_STAGE_B_MUTANT: id }, loaderUrl, 10000);
  const caught = res.status !== 0 && (res.fail >= 1 || res.timedOut);
  assert.equal(caught, true, `Stage B runtime mutant ${id} was NOT caught!`);
  runtimeMutationResults.push({ id, caught: true, exitCode: res.status, failedTests: res.fail });
}

// 7. Run 7 deliberate Stage B V2 packet mutations
const packetMutants = [
  { id: 'PM1_SELF_AUTH', fn: (x) => { x.authorization.stageBCompilationAndNativeAuthorized = true; } },
  { id: 'PM2_DETERMINISTIC', fn: (x) => { x.buildAndFreezeSpec.compiler.requiredFlags.push('/deterministic'); } },
  { id: 'PM3_OVERWRITE_V2', fn: (x) => { x.buildAndFreezeSpec.orderedBuildTargets[1].outputBinaryFile = 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe'; } },
  { id: 'PM4_INVENTORY_DRIFT', fn: (x) => { x.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 = '0'.repeat(64); } },
  { id: 'PM5_PHASE3_COUNT_MISMATCH', fn: (x) => { x.isolatedNativeValidationPlan.orderedPhases[2].totalExpectedChildLaunches = 99; } },
  { id: 'PM6_MISSING_COMPARATOR', fn: (x) => { x.decisionAndStoppingRules.numericalSufficientMarginCriterion.phase1SessionFirstSample0.operator = '>'; } },
  { id: 'PM7_RELAX_RAM_GATE', fn: (x) => { x.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB = 512; } },
];
const packetMutationResults = [];
for (const pm of packetMutants) {
  const m = structuredClone(stageBV2);
  pm.fn(m);
  let caught = false;
  try {
    validateStageBV2Packet(m, r2Master);
  } catch (err) {
    assert.ok(err instanceof assert.AssertionError);
    caught = true;
  }
  assert.equal(caught, true, `Packet mutant ${pm.id} was NOT caught!`);
  packetMutationResults.push({ id: pm.id, caught: true });
}

// 8. Verify full preservation of consumed screen1, 44 V4 pins, v1 Stage B packet & audit, Stage A V3 audit & archived baselines
const verifiedScreen1 = verifySavedTimingRunV3(
  p('calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1'),
);
assert.equal(verifiedScreen1.verified, true);
assert.equal(verifiedScreen1.files, 13);

const acceptedV2Pkg = readJson(
  'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json',
);
const liveV4Sources = timingSourcesV4(root);
assert.equal(hashR2(liveV4Sources), acceptedV2Pkg.finalSourceInventorySha256, 'Frozen 44-pin V4 inventory drifted!');

const preserved = {
  'calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json':
    '67f42749540d6f1e7f4524229e1e81f7b909a1727996461ba49f07e9307e7c74',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-packet-20261201/stage-b-packet-verification.json':
    'fe0d87c8369979a2df968df02f764ae9ec7f7479d37ba8d57e6567c886568528',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v3-20261201/stage-a-v3-verification.json':
    'e055e127284d4af53785aec01525f03c0d62e9d07122bb62c7c92030bf1bf31c',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v2-20261201/baseline/timing-r2-host-sampler.mjs':
    '849478b8fc5a812ba301cab3820045f535452ad0ccfe96bf1b1a721753d9422e',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v2-20261201/baseline/timing-r2-harness.mjs':
    '4fba4794d8bd113b586c1ce342dd36f6476a9d704c57ec9f3a5782efa0927237',
  'calibration/region-lab/approval.timing-feasibility-r2.json':
    '9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37',
  'calibration/region-lab/native/timing-r2-win32-power-status.cs':
    'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs':
    'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723',
  'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe':
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  'calibration/region-lab/native/timing-r1-win32-job-broker.exe':
    '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json':
    '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
};
for (const [rel, expected] of Object.entries(preserved)) {
  assert.equal(shaFile(rel), expected, `Preserved artifact drift: ${rel}`);
}

const audit = {
  date: '2026-12-01',
  kind: 'timing-r2-stage-b-v2-source-only-verification',
  head: 'f22701d',
  addressesCodexReview: 'docs/CODEX-R2-STAGE-B-PACKET-REVIEW-2026-12-01.md',
  stageBV2PacketFile: 'calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json',
  stageBV2PacketSha256: shaFile('calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json'),
  stageBV2GuideSha256: shaFile('docs/REGION-LAB-TIMING-R2-STAGE-B-V2-PROPOSAL.md'),
  stageBSourceClosurePinCount: TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length,
  stageBSourceClosureInventorySha256: liveStageBInventorySha,
  localImportClosureVerified: closure,
  esmSyntaxChecksPassed: r2EsmFiles.length,
  newR2SyntheticTests: { suites: r2Suites.length, passed: r2Run.pass, failed: r2Run.fail },
  compatibleFrozenR1V4Tests: { suites: frozenSuites.length, passed: frozenRun.pass, failed: frozenRun.fail },
  liveDeferredCliChecks: { stageBCli: stageBCliOut, stageBCliExitCode: stageBCli.status, r2CliChecks },
  stageBRuntimeMutations: { total: runtimeMutationResults.length, caught: runtimeMutationResults.length, results: runtimeMutationResults },
  stageBV2PacketMutations: { total: packetMutationResults.length, caught: packetMutationResults.length, results: packetMutationResults },
  preservationVerified: {
    consumedScreen1VerifiedFiles: verifiedScreen1.files,
    frozenV4InventoryPinCount: Object.keys(liveV4Sources).length,
    pinnedPreservedCount: Object.keys(preserved).length,
    preserved,
  },
  stageBBinariesExist: false,
  r2LedgerExists: false,
  compilationPerformed: false,
  nativeExecutionPerformed: false,
  physicalExecutionPerformed: false,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(audit, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      stageBV2PacketSha256: audit.stageBV2PacketSha256,
      stageBV2GuideSha256: audit.stageBV2GuideSha256,
      stageBSourceClosurePinCount: audit.stageBSourceClosurePinCount,
      stageBSourceClosureInventorySha256: audit.stageBSourceClosureInventorySha256,
      localImportClosureCount: closure.closureCount,
      esmSyntaxChecksPassed: audit.esmSyntaxChecksPassed,
      newR2SyntheticTests: audit.newR2SyntheticTests,
      compatibleFrozenR1V4Tests: audit.compatibleFrozenR1V4Tests,
      stageBRuntimeMutationsCaught: `${audit.stageBRuntimeMutations.caught}/${audit.stageBRuntimeMutations.total}`,
      stageBV2PacketMutationsCaught: `${audit.stageBV2PacketMutations.caught}/${audit.stageBV2PacketMutations.total}`,
      stageBCliError: stageBCliOut.error,
      stageBBinariesExist: audit.stageBBinariesExist,
      r2LedgerExists: audit.r2LedgerExists,
    },
    null,
    2,
  ),
);
