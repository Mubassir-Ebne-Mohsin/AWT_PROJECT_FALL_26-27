import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fileHash } from '../../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';
import { PINNED_CSC_SHA256 } from '../../../../calibration/region-lab/lib/timing-r2-stage-b-runner.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const outFile = path.join(here, 'stage-b-v3-verification-v3.json');
const loaderUrl = pathToFileURL(path.join(here, 'mutant-loader.mjs')).href;

if (fs.existsSync(outFile)) {
  throw new Error(`REFUSING_TO_OVERWRITE_EXCLUSIVE_AUDIT:${outFile}`);
}

const r2MjsFiles = [
  'calibration/region-lab/timing-feasibility-r2.mjs',
  'calibration/region-lab/timing-feasibility-r2-stage-b.mjs',
  'calibration/region-lab/lib/timing-r2-core.mjs',
  'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r2-package-binding.mjs',
  'calibration/region-lab/lib/timing-r2-harness.mjs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs',
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs',
];

// 1. Syntax checks
const syntaxChecks = r2MjsFiles.map((rel) => {
  const r = spawnSync(process.execPath, ['--check', path.resolve(repo, rel)], { encoding: 'utf8', windowsHide: true });
  return { file: rel, ok: r.status === 0, stderr: r.stderr.trim() };
});

// 2. Stage B V3 packet & 30-file source closure verification
const v3PacketRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json';
const v3PacketFull = path.resolve(repo, v3PacketRel);
const v3Packet = JSON.parse(fs.readFileSync(v3PacketFull, 'utf8'));
const v3PacketSha = fileHash(v3PacketFull);

const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, repo);
const livePins = {};
for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_B_R2) {
  livePins[rel] = fileHash(path.resolve(repo, rel));
}
const liveInventorySha = hashR2(livePins);
const packetPinsMatchLive =
  Object.keys(v3Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins).length === TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length &&
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.every(
    (rel) => v3Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins[rel] === livePins[rel],
  ) &&
  v3Packet.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 === liveInventorySha;

function validateStageBV3PacketContract(pkt, expectedInventorySha) {
  assert.equal(pkt.status, 'proposed-not-approved-not-executable');
  assert.equal(pkt.authorization.stageBCompilationAndNativeAuthorized, false);
  assert.equal(pkt.authorization.stageCPhysicalCampaignAuthorized, false);
  assert.equal(pkt.authorization.attemptsAuthorized, 0);
  assert.equal(pkt.authorization.r2ConsumptionLedgerMustRemainAbsent, true);
  assert.equal(pkt.buildAndFreezeSpec.compiler.sha256, PINNED_CSC_SHA256);
  assert.ok(pkt.buildAndFreezeSpec.compiler.requiredFlags.includes('/warnaserror+'));
  assert.ok(!pkt.buildAndFreezeSpec.compiler.requiredFlags.includes('/deterministic'));
  for (const t of pkt.buildAndFreezeSpec.orderedBuildTargets) {
    assert.ok(!t.exactCommandArgs.includes('/deterministic'));
    assert.ok(!t.outputBinaryFile.includes('timing-r1-win32-job-broker'));
  }
  assert.equal(pkt.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256, expectedInventorySha);
  const p3 = pkt.isolatedNativeValidationPlan.orderedPhases[2];
  const sumLaunches = p3.orderedChecks.reduce((a, c) => a + c.expectedChildLaunches, 0);
  const sumRej = p3.orderedChecks.reduce((a, c) => a + c.expectedPreLaunchRejectedRpcs, 0);
  assert.equal(p3.totalExpectedChildLaunches, 13);
  assert.equal(sumLaunches, p3.totalExpectedChildLaunches);
  assert.equal(p3.totalExpectedPreLaunchRejectedRpcs, 6);
  assert.equal(sumRej, p3.totalExpectedPreLaunchRejectedRpcs);
  assert.equal(pkt.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB, 2048);
  assert.equal(pkt.hostGatesAndResourceBudgets.minAvailableDuringPhaseMiB, 1536);
  assert.equal(pkt.hostGatesAndResourceBudgets.minLogicalCpus, 4);
  const crit = pkt.decisionAndStoppingRules.numericalSufficientMarginCriterion;
  assert.deepEqual(crit.phase1SessionFirstSample0, { operator: '<=', limitMs: 600 });
  assert.deepEqual(crit.phase1SessionSubsequentWarmMax, { operator: '<=', limitMs: 400 });
  assert.deepEqual(crit.phase1SessionSubsequentWarmP95, { operator: '<=', limitMs: 250 });
  assert.deepEqual(crit.phase2DualSamplerMax, { operator: '<=', limitMs: 500 });
}
validateStageBV3PacketContract(v3Packet, liveInventorySha);

// 3. Test suites (all 9 R2 + 4 compatible frozen R1/V4 suites)
const r2Tests = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs',
];
const frozenCompatibleTests = [
  'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
  'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
];

function runNodeTest(files) {
  const r = spawnSync(process.execPath, ['--test', ...files], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
  const out = `${r.stdout}\n${r.stderr}`;
  const passMatch = out.match(/ℹ pass (\d+)/);
  const failMatch = out.match(/ℹ fail (\d+)/);
  const totalMatch = out.match(/ℹ tests (\d+)/);
  return {
    exitCode: r.status,
    total: totalMatch ? Number(totalMatch[1]) : null,
    passed: passMatch ? Number(passMatch[1]) : null,
    failed: failMatch ? Number(failMatch[1]) : null,
    ok: r.status === 0,
  };
}

const r2SuiteResult = runNodeTest(r2Tests);
const frozenSuiteResult = runNodeTest(frozenCompatibleTests);

// 4. Live deferred CLI fail-closed checks
function runCli(args) {
  const r = spawnSync(process.execPath, args, {
    cwd: repo,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  return { args, exitCode: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}

const liveDeferredCliChecks = {
  stageBV3BuildAndValidate: runCli([
    '--max-old-space-size=192',
    'calibration/region-lab/timing-feasibility-r2-stage-b.mjs',
    '--build-and-validate',
    v3PacketRel,
  ]),
  stageCPreflight: runCli([
    '--max-old-space-size=192',
    'calibration/region-lab/timing-feasibility-r2.mjs',
    '--preflight',
  ]),
  stageCMeasure: runCli([
    '--max-old-space-size=192',
    'calibration/region-lab/timing-feasibility-r2.mjs',
    '--measure',
    '--run-id=timing-r2-deferred-probe',
  ]),
};

// 5. Runtime mutations (8 R3/R4 targeted mutations -> AssertionError, exitCode 1, timedOut false)
const runtimeMutants = [
  'R3M1_CLI_BYPASSES_STAGE_B_AUTH',
  'R3M2_CLI_SKIPS_SOURCE_PIN_CHECK',
  'R3M3_BUILD_THROWS_BEFORE_WRITING_FAILED_PROVENANCE',
  'R3M4_ORCHESTRATOR_SKIPS_PARTIAL_SUMMARY_ON_BUILD_THROW',
  'R4M5_PHASE3_SUBSTITUTES_EXPECTED_FOR_MISSING_ACTUAL_LAUNCHES',
  'R4M6_PHASE3_CONTINUES_LOOP_AFTER_CHECK_FAILURE',
  'R4M7_PHASE3_IGNORES_LAUNCH_COUNT_MISMATCH',
  'R4M8_FIXTURE_ONABORT_FABRICATES_POSITIVE_PROOF',
];

const runtimeMutationResults = runtimeMutants.map((id) => {
  const r = spawnSync(
    process.execPath,
    ['--loader', loaderUrl, '--test', 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs'],
    {
      cwd: repo,
      env: { ...process.env, R3R4_MUTANT: id },
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    },
  );
  const combined = `${r.stdout}\n${r.stderr}`;
  const timedOut = r.error?.code === 'ETIMEDOUT';
  const assertionFailure = combined.includes('AssertionError') && !combined.includes('MUTANT_TARGET_NOT_FOUND');
  return {
    id,
    exitStatus: r.status,
    timedOut,
    assertionFailure,
    caught: r.status === 1 && !timedOut && assertionFailure,
  };
});

// 6. Stage B V3 packet mutations (7 targeted mutations)
const packetMutationSpecs = [
  { id: 'PM1_SELF_AUTHORIZE_STAGE_B', mutate: (p) => { p.authorization.stageBCompilationAndNativeAuthorized = true; } },
  { id: 'PM2_ALLOW_DETERMINISTIC_FLAG', mutate: (p) => { p.buildAndFreezeSpec.orderedBuildTargets[0].exactCommandArgs.push('/deterministic'); } },
  { id: 'PM3_OVERWRITE_FROZEN_V2_BROKER', mutate: (p) => { p.buildAndFreezeSpec.orderedBuildTargets[1].outputBinaryFile = 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe'; } },
  { id: 'PM4_INVENTORY_HASH_DRIFT', mutate: (p) => { p.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 = '0'.repeat(64); } },
  { id: 'PM5_PHASE3_LAUNCH_COUNT_MISMATCH', mutate: (p) => { p.isolatedNativeValidationPlan.orderedPhases[2].totalExpectedChildLaunches = 12; } },
  { id: 'PM6_MARGIN_GATE_RELAXED', mutate: (p) => { p.decisionAndStoppingRules.numericalSufficientMarginCriterion.phase1SessionSubsequentWarmP95.limitMs = 300; } },
  { id: 'PM7_RAM_GATE_RELAXED', mutate: (p) => { p.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB = 1024; } },
];

const packetMutationResults = packetMutationSpecs.map((spec) => {
  const clone = structuredClone(v3Packet);
  spec.mutate(clone);
  let caught = false;
  let errorMessage = null;
  try {
    validateStageBV3PacketContract(clone, liveInventorySha);
  } catch (err) {
    caught = err instanceof assert.AssertionError;
    errorMessage = err.message;
  }
  return { id: spec.id, caught, errorMessage };
});

// 7. Preservation & isolation checks
const v4PackageRel = 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json';
const v4Manifest = JSON.parse(fs.readFileSync(path.resolve(repo, v4PackageRel), 'utf8'));
const v4PinsObj = v4Manifest.finalSourcePins;
const v4PinEntries = Object.entries(v4PinsObj);
const v4LivePins = {};
for (const [rel] of v4PinEntries) {
  const full = path.resolve(repo, rel);
  v4LivePins[rel] = fs.existsSync(full) ? fileHash(full) : null;
}
const v4VerifiedCount = v4PinEntries.filter(([rel, expected]) => v4LivePins[rel] === expected).length;
const v4InventorySha = hashR2(v4LivePins);
const v4InventoryMatched = v4InventorySha === 'c857ca480852f9d2852d57e82792db9c163f9f17e6fcd707921dfd4743182c75';

const screen1Dir = path.resolve(repo, 'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1');
const screen1Manifest = JSON.parse(fs.readFileSync(path.join(screen1Dir, 'manifest.json'), 'utf8'));
const screen1Entries = Object.entries(screen1Manifest.files ?? screen1Manifest);
const screen1VerifiedFiles = screen1Entries.filter(([rel, expected]) => {
  const full = path.resolve(screen1Dir, rel);
  return fs.existsSync(full) && fileHash(full) === expected;
}).length;
const screen1ReportSha = fileHash(path.join(screen1Dir, 'report.json'));
const screen1ReportIntact = screen1ReportSha === '076ab7ea9deb1b8182b4b2217b5cb07328606b06a6a2d91fcaf832f847fcd483';

const preservedExpected = {
  acceptedR1aTransport: {
    file: 'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
    expected: '1a6974e5b6cc189b79f35e003385f53c564c50de626bc94da8afe777fa83c8f0',
  },
  acceptedR1aTest: {
    file: 'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
    expected: '8e2d8bc2cb7491261c5ac55d2d8468d22c339a05794766f5c363afcfb576f68d',
  },
  acceptedR1aAudit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r1a-schema-fix-20261201/r1a-schema-verification.json',
    expected: 'a5a2e8bf9ac94a47fb274962d78aa39c5694dc94cdc3c4d4244d202b9c3c5e77',
  },
  acceptedR2bAudit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-r2b-cleanup-proof-20261201/r2b-cleanup-proof-verification-v2.json',
    expected: '4143805245755ccd5786fed737704404e9585e90c9d90e08d9cd483cde1e0177',
  },
  pinnedBrokerV3Cs: {
    file: 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs',
    expected: 'cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723',
  },
  pinnedPowerHelperCs: {
    file: 'calibration/region-lab/native/timing-r2-win32-power-status.cs',
    expected: 'c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36',
  },
  deferredReceipt: {
    file: 'calibration/region-lab/approval.timing-feasibility-r2.json',
    expected: '9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37',
  },
  r2MasterProposal: {
    file: 'calibration/region-lab/timing-feasibility-r2.proposed.json',
    expected: '5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b',
  },
  stageBV1Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json',
    expected: '67f42749540d6f1e7f4524229e1e81f7b909a1727996461ba49f07e9307e7c74',
  },
  stageBV2Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json',
    expected: '4965b6139d245270912bb60db6b1541d189fa248363aa7c25d09cba422b35d6d',
  },
  frozenBrokerV1Bin: {
    file: 'calibration/region-lab/native/timing-r1-win32-job-broker.exe',
    expected: '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
  },
  frozenBrokerV2Bin: {
    file: 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe',
    expected: '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  },
  r1ConsumedLedger: {
    file: 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json',
    expected: '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
  },
  initialStageBV3VerificationV1: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-r3-r4-20261201/stage-b-v3-verification.json',
    expected: 'e83fbb68bb52e7265348bd83e0f2a4ada8aa48322877579c8f9dcd3f1df7038b',
  },
  initialStageBV3VerificationV2: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-r3-r4-20261201/stage-b-v3-verification-v2.json',
    expected: '8d0d92b588c73217c4284965bb3aa17c4b09826c8b197364dd8fabd32c8fab42',
  },
  v4PackageFile: {
    file: v4PackageRel,
    expected: 'd2593b14c725e3d8fc1cd803bcc056d27504728bfb72bb382a3d12024b388d29',
  },
};

const preservedChecks = {};
for (const [k, { file, expected }] of Object.entries(preservedExpected)) {
  const actual = fileHash(path.resolve(repo, file));
  preservedChecks[k] = { file, expected, actual, intact: actual === expected };
}

const stageBBinariesAbsent =
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-power-status.exe')) &&
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe'));
const r2LedgerAbsent = !fs.existsSync(
  path.resolve(repo, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'),
);

const report = {
  kind: 'timing-r2-stage-b-v3-r3-r4-source-verification',
  generatedAt: new Date().toISOString(),
  scope: 'R3/R4 source-only Stage B integration and freshly pinned Stage B V3 proposed packet (zero compilation, zero native execution)',
  stageBCompilationExecuted: false,
  stageBNativeExecuted: false,
  stageCExecuted: false,
  stage8Complete: false,
  stageBV3Packet: {
    file: v3PacketRel,
    sha256: v3PacketSha,
    companionGuideFile: 'docs/REGION-LAB-TIMING-R2-STAGE-B-V3-PROPOSAL.md',
    companionGuideSha256: fileHash(path.resolve(repo, 'docs/REGION-LAB-TIMING-R2-STAGE-B-V3-PROPOSAL.md')),
    stageBSourceClosurePinCount: TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length,
    stageBLocalImportClosureCount: closure.closureCount,
    missingLocalImports: closure.missing,
    stageBSourceClosureInventorySha256: liveInventorySha,
    packetPinsMatchLive,
  },
  changedAndNewFiles: {
    'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs': livePins['calibration/region-lab/lib/timing-r2-stage-b-runner.mjs'],
    'calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs': livePins['calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs'],
    'calibration/region-lab/timing-feasibility-r2-stage-b.mjs': livePins['calibration/region-lab/timing-feasibility-r2-stage-b.mjs'],
    'calibration/region-lab/lib/timing-r2-harness.mjs': livePins['calibration/region-lab/lib/timing-r2-harness.mjs'],
    'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs': livePins['calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs'],
    'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs': livePins['calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs'],
    'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs': livePins['calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs'],
    'calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json': v3PacketSha,
    'docs/REGION-LAB-TIMING-R2-STAGE-B-V3-PROPOSAL.md': fileHash(path.resolve(repo, 'docs/REGION-LAB-TIMING-R2-STAGE-B-V3-PROPOSAL.md')),
  },
  archivedR2bBaselines: {
    'timing-r2-stage-b-runner.mjs': fileHash(path.join(here, 'baseline/timing-r2-stage-b-runner.mjs')),
    'timing-feasibility-r2-stage-b.mjs': fileHash(path.join(here, 'baseline/timing-feasibility-r2-stage-b.mjs')),
    'timing-r2-harness.mjs': fileHash(path.join(here, 'baseline/timing-r2-harness.mjs')),
    'timing-r2-stage-b-runner.test.mjs': fileHash(path.join(here, 'baseline/timing-r2-stage-b-runner.test.mjs')),
    'timing-r2-stage-b-scheduling-watchdogs.test.mjs': fileHash(path.join(here, 'baseline/timing-r2-stage-b-scheduling-watchdogs.test.mjs')),
    'r2b-cleanup-proof-verification-v2.json': fileHash(path.join(here, 'baseline/r2b-cleanup-proof-verification-v2.json')),
  },
  initialFailuresAndFixesRecorded: [
    {
      stage: 'Initial test run after R4 strict observed count & stop-on-first-failure edits',
      observed: '3 expected failures across existing mocks: timing-r2-stage-b-runner.test.mjs (missing actualChildLaunches/actualPreLaunchRejectedRpcs & old loop-continue passedCount===9), timing-r2-stage-b-scheduling-watchdogs.test.mjs R2-4 check 1 (missing actualChildLaunches:1), and allowlist closure pending new integration test file.',
      fix: 'Updated mock check fixtures in those 2 tests to supply observed counts and updated p3Fail to assert R4 stop-on-first-failure (passedCount===3, executedCount===4); preserved all prior watchdog/proof assertions.',
    },
    {
      stage: 'Initial R3-1 / R3-3 / R4-2 integration test run',
      observed: 'Caught 2 real integration defects plus 2 test-harness bugs: (1) runStageBPhase1SequentialR2 / runStageBPhase2DualSamplerR2 and resolveBrokerFactory omitted receipt on createBrokerClient -> TIMING_R2_ENGINEERING_APPROVAL; (2) executeStageBCliR2 defaulted samplerKind to "stage-b-isolated-native" instead of "stageB" -> fell into OwnedHostSamplerR2 stageC branch -> TIMING_R2_PHYSICAL_NOT_AUTHORIZED; (3) test fixture V1/V2 prior binary hashes were swapped; (4) test virtual clock auto-drained timers without yielding microtasks between fires.',
      fix: 'Passed receipt through Phase 1/2 and resolveBrokerFactory, fixed executeStageBCliR2 default samplerKind="stageB", fixed V1/V2 pin fixtures in test, and switched virtual clock to single-timer-per-turn / deterministic check3Ready synchronization.',
    },
    {
      stage: 'Initial Stage B V3 verification audit stage-b-v3-verification.json (e83fbb68..., preserved untouched)',
      observed: 'Caught 6/8 runtime mutations (R3M1 masked by defense-in-depth auth in runStageBValidationR2; R4M8 masked by defense-in-depth contradictory-ID check in R2b evaluateCleanupHookOutcomeR2), ran timing-r1-core.test.mjs instead of the 4 R2b-compatible frozen suites, and counted only top-level screen1 entries (6 vs 13 recursive).',
      fix: 'Added direct verifyStageBPackageAndSourcesR2 deferred-receipt assertion in R3-2, updated R4M8 to fabricate a self-consistent positive proof { cleanupComplete: true, unresolvedContainers: 0, unresolvedIds: [], reason: null }, updated Stage B V3 packet pin for timing-r2-stage-b-integration.test.mjs + inventory SHA, restored the exact 4 compatible frozen R1/V4 suites (53/53), counted screen1 recursively (13/13), and wrote new exclusive stage-b-v3-verification-v2.json.',
    },
  ],
  syntaxChecks: {
    total: syntaxChecks.length,
    passed: syntaxChecks.filter((s) => s.ok).length,
    allPassed: syntaxChecks.every((s) => s.ok),
  },
  testSuites: {
    r2Suites: r2SuiteResult,
    frozenCompatibleSuites: frozenSuiteResult,
    combinedTotal: (r2SuiteResult.total ?? 0) + (frozenSuiteResult.total ?? 0),
    combinedPassed: (r2SuiteResult.passed ?? 0) + (frozenSuiteResult.passed ?? 0),
    combinedFailed: (r2SuiteResult.failed ?? 0) + (frozenSuiteResult.failed ?? 0),
  },
  liveDeferredCliChecks,
  mutations: {
    runtimeTotal: runtimeMutationResults.length,
    runtimeCaught: runtimeMutationResults.filter((m) => m.caught).length,
    runtimeResults: runtimeMutationResults,
    packetTotal: packetMutationResults.length,
    packetCaught: packetMutationResults.filter((m) => m.caught).length,
    packetResults: packetMutationResults,
    combinedTotal: runtimeMutationResults.length + packetMutationResults.length,
    combinedCaught:
      runtimeMutationResults.filter((m) => m.caught).length + packetMutationResults.filter((m) => m.caught).length,
  },
  preservationAndIsolation: {
    stageBBinariesAbsent,
    r2LedgerAbsent,
    screen1ManifestVerified: screen1VerifiedFiles,
    screen1ManifestTotal: screen1Entries.length,
    screen1ReportSha256: screen1ReportSha,
    screen1ReportIntact,
    frozenV4PinsVerified: v4VerifiedCount,
    frozenV4PinsTotal: v4PinEntries.length,
    frozenV4InventorySha256: v4InventorySha,
    frozenV4InventoryMatched: v4InventoryMatched,
    allPreservedArtifactsIntact: Object.values(preservedChecks).every((x) => x.intact),
    preservedChecks,
  },
};

const overallPass =
  report.syntaxChecks.allPassed &&
  report.stageBV3Packet.packetPinsMatchLive &&
  report.stageBV3Packet.missingLocalImports.length === 0 &&
  report.testSuites.r2Suites.ok &&
  report.testSuites.frozenCompatibleSuites.ok &&
  report.liveDeferredCliChecks.stageBV3BuildAndValidate.exitCode === 2 &&
  report.liveDeferredCliChecks.stageCPreflight.exitCode === 2 &&
  report.liveDeferredCliChecks.stageCMeasure.exitCode === 2 &&
  report.mutations.runtimeCaught === report.mutations.runtimeTotal &&
  report.mutations.packetCaught === report.mutations.packetTotal &&
  report.preservationAndIsolation.stageBBinariesAbsent &&
  report.preservationAndIsolation.r2LedgerAbsent &&
  report.preservationAndIsolation.screen1ManifestVerified === 13 &&
  report.preservationAndIsolation.screen1ManifestTotal === 13 &&
  report.preservationAndIsolation.screen1ReportIntact &&
  report.preservationAndIsolation.frozenV4PinsVerified === report.preservationAndIsolation.frozenV4PinsTotal &&
  report.preservationAndIsolation.frozenV4InventoryMatched &&
  report.preservationAndIsolation.allPreservedArtifactsIntact;

report.overallVerificationPassed = overallPass;
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      overallVerificationPassed: overallPass,
      outFile,
      outSha256: fileHash(outFile),
      v3PacketSha,
      inventorySha: liveInventorySha,
      syntaxPassed: `${report.syntaxChecks.passed}/${report.syntaxChecks.total}`,
      testsPassed: `${report.testSuites.combinedPassed}/${report.testSuites.combinedTotal}`,
      runtimeMutationsCaught: `${report.mutations.runtimeCaught}/${report.mutations.runtimeTotal}`,
      packetMutationsCaught: `${report.mutations.packetCaught}/${report.mutations.packetTotal}`,
      stageBBinariesAbsent,
      r2LedgerAbsent,
      allPreservedArtifactsIntact: report.preservationAndIsolation.allPreservedArtifactsIntact,
      frozenV4Pins: `${v4VerifiedCount}/${v4PinEntries.length}`,
    },
    null,
    2,
  ),
);
if (!overallPass) process.exit(1);
