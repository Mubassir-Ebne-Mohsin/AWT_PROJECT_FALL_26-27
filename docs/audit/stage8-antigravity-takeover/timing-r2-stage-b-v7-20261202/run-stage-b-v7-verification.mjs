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
import { BROKER_V4_SOURCE_SHA } from '../../../../calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const outFile = path.join(here, 'stage-b-v7-verification.json');
const loaderUrl = pathToFileURL(path.join(here, 'mutant-loader.mjs')).href;

if (fs.existsSync(outFile)) {
  throw new Error(`REFUSING_TO_OVERWRITE_EXCLUSIVE_AUDIT:${outFile}`);
}

// 0. Read-only compiler identity, PE metadata, and Authenticode verification (ZERO compiler execution)
const csc64Path = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe';
const csc32Path = 'C:/Windows/Microsoft.NET/Framework/v4.0.30319/csc.exe';
const csc64LiveSha = fileHash(csc64Path);
const csc32LiveSha = fileHash(csc32Path);
const sigProbe = spawnSync(
  'powershell',
  [
    '-NoProfile',
    '-Command',
    "$p='C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe'; $vi=(Get-Item $p).VersionInfo; $sig=Get-AuthenticodeSignature -FilePath $p; [pscustomobject]@{ FileVersion=$vi.FileVersion; ProductVersion=$vi.ProductVersion; FileDescription=$vi.FileDescription; CompanyName=$vi.CompanyName; SigStatus=$sig.Status.ToString(); Subject=$sig.SignerCertificate.Subject; Issuer=$sig.SignerCertificate.Issuer; Thumbprint=$sig.SignerCertificate.Thumbprint } | ConvertTo-Json -Compress",
  ],
  { encoding: 'utf8', timeout: 15000, windowsHide: true },
);
const compilerMeta = sigProbe.status === 0 ? JSON.parse(sigProbe.stdout.trim()) : null;
const compilerIdentityVerified = Boolean(
  PINNED_CSC_SHA256 === 'eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3' &&
    csc64LiveSha === PINNED_CSC_SHA256 &&
    csc32LiveSha === '9e1257ca87282caebce4a04894a51c594a0453b287cd199c0c8e8bb3b0d6a19f' &&
    csc64LiveSha !== csc32LiveSha &&
    compilerMeta &&
    compilerMeta.ProductVersion === '14.8.10001.0' &&
    compilerMeta.SigStatus === 'Valid' &&
    compilerMeta.Thumbprint === 'A28356221F80483A8509067973B88770557C9300',
);

const r2MjsFiles = [
  'calibration/region-lab/timing-feasibility-r2.mjs',
  'calibration/region-lab/timing-feasibility-r2-stage-b.mjs',
  'calibration/region-lab/lib/timing-r2-core.mjs',
  'calibration/region-lab/lib/timing-r2-host-sampler.mjs',
  'calibration/region-lab/lib/timing-r2-package-binding.mjs',
  'calibration/region-lab/lib/timing-r2-harness.mjs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs',
  'calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs',
  'calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs',
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs',
  'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs',
];

// 1. Syntax checks (20/20 R2 .mjs files)
const syntaxChecks = r2MjsFiles.map((rel) => {
  const r = spawnSync(process.execPath, ['--check', path.resolve(repo, rel)], { encoding: 'utf8', windowsHide: true });
  return { file: rel, ok: r.status === 0, stderr: r.stderr.trim() };
});

// 2. Stage B V7 packet & 33-file source closure verification
const v7PacketRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json';
const v7PacketFull = path.resolve(repo, v7PacketRel);
const v7Packet = JSON.parse(fs.readFileSync(v7PacketFull, 'utf8'));
const v7PacketSha = fileHash(v7PacketFull);

const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, repo);
const livePins = {};
for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_B_R2) {
  livePins[rel] = fileHash(path.resolve(repo, rel));
}
const liveInventorySha = hashR2(livePins);
const packetPinsMatchLive =
  Object.keys(v7Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins).length === TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length &&
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.every(
    (rel) => v7Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins[rel] === livePins[rel],
  ) &&
  v7Packet.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 === liveInventorySha;

function validateStageBV7PacketContract(pkt, expectedInventorySha) {
  assert.equal(pkt.format, 'stressforge-timing-feasibility-r2-stage-b-proposal-v7');
  assert.equal(pkt.status, 'proposed-not-approved-not-executable');
  assert.equal(pkt.authorization.stageBCompilationAndNativeAuthorized, false);
  assert.equal(pkt.authorization.stageCPhysicalCampaignAuthorized, false);
  assert.equal(pkt.authorization.attemptsAuthorized, 0);
  assert.equal(pkt.authorization.r2ConsumptionLedgerMustRemainAbsent, true);
  assert.equal(pkt.buildAndFreezeSpec.compiler.sha256, PINNED_CSC_SHA256);
  assert.equal(pkt.buildAndFreezeSpec.compiler.productVersion, '14.8.10001.0');
  assert.equal(pkt.buildAndFreezeSpec.compiler.authenticodeSignature.status, 'Valid');
  assert.equal(pkt.buildAndFreezeSpec.compiler.authenticodeSignature.thumbprint, 'A28356221F80483A8509067973B88770557C9300');
  assert.ok(pkt.buildAndFreezeSpec.compiler.requiredFlags.includes('/warnaserror+'));
  assert.ok(!pkt.buildAndFreezeSpec.compiler.requiredFlags.includes('/deterministic'));
  assert.equal(pkt.buildAndFreezeSpec.orderedBuildTargets.length, 2);
  assert.equal(pkt.buildAndFreezeSpec.orderedBuildTargets[1].id, 'build_job_broker_v4');
  assert.equal(pkt.buildAndFreezeSpec.orderedBuildTargets[1].sourceSha256, BROKER_V4_SOURCE_SHA);
  for (const t of pkt.buildAndFreezeSpec.orderedBuildTargets) {
    assert.ok(!t.exactCommandArgs.includes('/deterministic'));
    assert.ok(!t.outputBinaryFile.includes('timing-r1-win32-job-broker'));
  }
  assert.equal(pkt.pinnedStageBExecutableHarness.stageBSourceClosurePinCount, 33);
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
validateStageBV7PacketContract(v7Packet, liveInventorySha);

// 3. Test suites (all 10 R2 + 4 compatible frozen R1/V4 suites)
const r2Tests = [
  'calibration/region-lab/test/timing-r2-core-and-parser.test.mjs',
  'calibration/region-lab/test/timing-r2-csharp-contract.test.mjs',
  'calibration/region-lab/test/timing-r2-host-sampler.test.mjs',
  'calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs',
  'calibration/region-lab/test/timing-r2-package-binding.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs',
  'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs',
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
  stageBV7BuildAndValidate: runCli([
    '--max-old-space-size=192',
    'calibration/region-lab/timing-feasibility-r2-stage-b.mjs',
    '--build-and-validate',
    v7PacketRel,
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

// 5. Runtime mutations (20 targeted mutations -> AssertionError, exitStatus 1, timedOut false)
const runtimeMutants = [
  { id: 'R3M1_CLI_BYPASSES_STAGE_B_AUTH', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R3M2_CLI_SKIPS_SOURCE_PIN_CHECK', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R3M3_BUILD_THROWS_BEFORE_WRITING_FAILED_PROVENANCE', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R3M4_ORCHESTRATOR_SKIPS_PARTIAL_SUMMARY_ON_BUILD_THROW', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M5_PHASE3_SUBSTITUTES_EXPECTED_FOR_MISSING_ACTUAL_LAUNCHES', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M6_PHASE3_CONTINUES_LOOP_AFTER_CHECK_FAILURE', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M7_PHASE3_IGNORES_LAUNCH_COUNT_MISMATCH', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M8_FIXTURE_ONABORT_FABRICATES_POSITIVE_PROOF', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M9_EMERGENCY_BYPASS_ON_BROKER_EXIT', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M10_SKIP_EMERGENCY_PROOF_IDENTITY_CHECK', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M11_DISABLE_POST_ABORT_OPEN_BROKER_FENCE', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M12_RENEW_CUTOFF_ON_EXPIRED_LATE_HANDLE', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M13_OMIT_MS_TO_TICKS_DIVIDE_BY_1000', targetTest: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs' },
  { id: 'R4M14_BROKER_V4_CLIENT_SKIPS_RAW_EMERGENCY_REMAINING_PIDS_ARRAY_GUARD', targetTest: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs' },
  { id: 'R4M15_BROKER_V4_CLIENT_ACCEPTS_UNBOUND_OR_MISSING_CUTOFF_ACK', targetTest: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs' },
  { id: 'R4M16_BROKER_V4_CLIENT_SKIPS_PARENT_CUTOFF_CHECK_ON_EMERGENCY_PROOF', targetTest: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs' },
  { id: 'R4M17_BROKER_V4_CLIENT_SKIPS_TRIGGER_OR_SESSION_OR_DUPLICATE_CHECK', targetTest: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs' },
  { id: 'R4M18_CLI_OMITS_DEFAULT_EMERGENCY_VERIFIER', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs' },
  { id: 'R4M19_CALLER_BOUNDS_WIDEN_LOCKED_EMERGENCY_CUTOFF', targetTest: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs' },
  { id: 'R4M20_COMPILER_SHA256_MISMATCH_BYPASS', targetTest: 'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs' },
];

const runtimeMutationResults = runtimeMutants.map(({ id, targetTest }) => {
  const r = spawnSync(process.execPath, ['--loader', loaderUrl, '--test', targetTest], {
    cwd: repo,
    env: { ...process.env, R4V7_MUTANT: id },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  const combined = `${r.stdout}\n${r.stderr}`;
  const timedOut = r.error?.code === 'ETIMEDOUT';
  const assertionFailure = combined.includes('AssertionError') && !combined.includes('MUTANT_TARGET_NOT_FOUND');
  return {
    id,
    targetTest,
    exitStatus: r.status,
    timedOut,
    assertionFailure,
    caught: r.status === 1 && !timedOut && assertionFailure,
  };
});

// 6. Stage B V7 packet mutations (8 targeted mutations incl. PM8 stale compiler pin)
const packetMutationSpecs = [
  { id: 'PM1_SELF_AUTHORIZE_STAGE_B', mutate: (p) => { p.authorization.stageBCompilationAndNativeAuthorized = true; } },
  { id: 'PM2_ALLOW_DETERMINISTIC_FLAG', mutate: (p) => { p.buildAndFreezeSpec.orderedBuildTargets[0].exactCommandArgs.push('/deterministic'); } },
  { id: 'PM3_OVERWRITE_FROZEN_V2_BROKER', mutate: (p) => { p.buildAndFreezeSpec.orderedBuildTargets[1].outputBinaryFile = 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe'; } },
  { id: 'PM4_INVENTORY_HASH_DRIFT', mutate: (p) => { p.pinnedStageBExecutableHarness.stageBSourceClosureInventorySha256 = '0'.repeat(64); } },
  { id: 'PM5_PHASE3_LAUNCH_COUNT_MISMATCH', mutate: (p) => { p.isolatedNativeValidationPlan.orderedPhases[2].totalExpectedChildLaunches = 12; } },
  { id: 'PM6_MARGIN_GATE_RELAXED', mutate: (p) => { p.decisionAndStoppingRules.numericalSufficientMarginCriterion.phase1SessionSubsequentWarmP95.limitMs = 300; } },
  { id: 'PM7_RAM_GATE_RELAXED', mutate: (p) => { p.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB = 1024; } },
  { id: 'PM8_REVERT_STALE_COMPILER_PIN', mutate: (p) => { p.buildAndFreezeSpec.compiler.sha256 = '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00'; } },
];

const packetMutationResults = packetMutationSpecs.map((spec) => {
  const clone = structuredClone(v7Packet);
  spec.mutate(clone);
  let caught = false;
  let errorMessage = null;
  try {
    validateStageBV7PacketContract(clone, liveInventorySha);
  } catch (err) {
    caught = err instanceof assert.AssertionError;
    errorMessage = err.message;
  }
  return { id: spec.id, caught, errorMessage };
});

// 7. Preservation & isolation checks (29 preserved artifacts incl. V6 packet/guide/audit/prereq-block & accepted V4 client)
const v4FrozenPkgRel = 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json';
const v4FrozenManifest = JSON.parse(fs.readFileSync(path.resolve(repo, v4FrozenPkgRel), 'utf8'));
const v4PinEntries = Object.entries(v4FrozenManifest.finalSourcePins);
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
  acceptedV6ClientV4: {
    file: 'calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs',
    expected: 'be0d8e857ecc40d4fc4289bae8fe826ffd56d65d1c2d0482daaac159e9bd05d4',
  },
  acceptedV6ProofSuite: {
    file: 'calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs',
    expected: '90c8665e2e4ef782ad51248519a35009efca9681d7c1d423b2e0b2b23cb4515e',
  },
  preservedStageBV6Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b-v6.proposed.json',
    expected: 'b2873bfe9c860e17e498f67bf3e9a8ab2b774cb0dcba5dcde3205f34ddeda15f',
  },
  preservedStageBV6Guide: {
    file: 'docs/REGION-LAB-TIMING-R2-STAGE-B-V6-PROPOSAL.md',
    expected: 'c40a7edcaa1d8e7019a0107e37614d5d78a4dcc386bdd619fe0b01d28629afab',
  },
  preservedStageBV6Audit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v6-20261202/stage-b-v6-verification.json',
    expected: 'f677c7ab09b04fc651605cb0548aca43102196f80e25bacd4b4de6addb8b36b8',
  },
  preservedStageBV6PrereqAudit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v6-prereq-block-20261202/prerequisite-gate-blocked.json',
    expected: '723a60a458a5b1b84bf1c5cb043801ae2301327f73a8fb5c777a8ecf7024cc3f',
  },
  preservedBrokerV4Cs: {
    file: 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs',
    expected: '636018e8440bd3e2d447da3454361528beb8db8b04d55fda5150926c86865ac8',
  },
  preservedStageBV5Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b-v5.proposed.json',
    expected: '78ec7084502ff1dabd8ac7fbc7cecb99f1b6f2291e47bdfa674e49dfdcf3cb34',
  },
  preservedStageBV5Guide: {
    file: 'docs/REGION-LAB-TIMING-R2-STAGE-B-V5-PROPOSAL.md',
    expected: '5a977cfd27845f2459e0168dfbec0e738ba321512982c2819dcc9c199b37c73f',
  },
  preservedStageBV5Audit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v5-20261202/stage-b-v5-verification.json',
    expected: 'ed6afd470d11a9d6a29ae9e923d72f129e481833f3921fdfca0134bc4758483c',
  },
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
  preservedStageBV3Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json',
    expected: 'd823ae91e77ed51e22709e35ff109d602dc61548959c2c6caa3a0d0c5240e860',
  },
  preservedStageBV3Audit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-r3-r4-20261201/stage-b-v3-verification-v3.json',
    expected: '2bc6832c5e7e06feb2434e5f12766d966098e22da74f4d103d90b3bef81a00a6',
  },
  preservedStageBV4Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b-v4.proposed.json',
    expected: '39ff2bc708bfa9c4524d404afe1bca1aba0294441b32d842ea76f3d37daaf016',
  },
  preservedStageBV4Guide: {
    file: 'docs/REGION-LAB-TIMING-R2-STAGE-B-V4-PROPOSAL.md',
    expected: 'cdd0e4f37c7475c72ab7363c65c149db3f24ac210ce2b2135655150de2c4e0d5',
  },
  preservedStageBV4Audit: {
    file: 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v4-r4-fix-20261202/stage-b-v4-verification.json',
    expected: '093ea010ef4da432452d432d4307715d0daef4c91ccaeb7feb2addc31aa3f0db',
  },
  preservedEmergencyDesignDoc: {
    file: 'docs/REGION-LAB-TIMING-R2-EMERGENCY-VERIFIER-DESIGN-2026-12-02.md',
    expected: 'ad91354b05c18e0e1f4fc1077efd6e8c35eb2d30e91012289425f844c70b5d2a',
  },
  preservedStageBV1Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json',
    expected: '67f42749540d6f1e7f4524229e1e81f7b909a1727996461ba49f07e9307e7c74',
  },
  preservedStageBV2Proposal: {
    file: 'calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json',
    expected: '4965b6139d245270912bb60db6b1541d189fa248363aa7c25d09cba422b35d6d',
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
  v4PackageFile: {
    file: v4FrozenPkgRel,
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
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe')) &&
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe'));
const r2LedgerAbsent = !fs.existsSync(
  path.resolve(repo, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'),
);

const companionGuideSha = fileHash(path.resolve(repo, 'docs/REGION-LAB-TIMING-R2-STAGE-B-V7-PROPOSAL.md'));

const report = {
  kind: 'timing-r2-stage-b-v7-compiler-pin-refresh-source-verification',
  generatedAt: new Date().toISOString(),
  scope: 'Authorized narrow source-only Stage B V7 compiler-pin refresh per docs/CODEX-R2-STAGE-B-V6-PREREQUISITE-REVIEW-2026-12-02.md (zero compilation, zero native execution, zero receipt activation)',
  stageBCompilationExecuted: false,
  stageBNativeExecuted: false,
  stageCExecuted: false,
  stage8Complete: false,
  compilerIdentityCheck: {
    verified: compilerIdentityVerified,
    csc64Path,
    csc64Sha256: csc64LiveSha,
    pinnedCscSha256: PINNED_CSC_SHA256,
    csc32Path,
    csc32Sha256: csc32LiveSha,
    distinctFromFramework32: csc64LiveSha !== csc32LiveSha,
    metadataAndSignature: compilerMeta,
  },
  stageBV7Packet: {
    file: v7PacketRel,
    sha256: v7PacketSha,
    companionGuideFile: 'docs/REGION-LAB-TIMING-R2-STAGE-B-V7-PROPOSAL.md',
    companionGuideSha256: companionGuideSha,
    stageBSourceClosurePinCount: TIMING_SOURCE_ALLOWLIST_STAGE_B_R2.length,
    stageBLocalImportClosureCount: closure.closureCount,
    missingLocalImports: closure.missing,
    stageBSourceClosureInventorySha256: liveInventorySha,
    packetPinsMatchLive,
  },
  changedAndNewFiles: {
    'calibration/region-lab/lib/timing-r2-stage-b-runner.mjs': livePins['calibration/region-lab/lib/timing-r2-stage-b-runner.mjs'],
    'calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs': livePins['calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs'],
    'calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs': livePins['calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs'],
    'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json': v7PacketSha,
    'docs/REGION-LAB-TIMING-R2-STAGE-B-V7-PROPOSAL.md': companionGuideSha,
  },
  archivedStageBV6Baselines: {
    'timing-r2-stage-b-runner.mjs': fileHash(path.join(here, 'baseline/timing-r2-stage-b-runner.mjs')),
    'timing-r2-stage-b-runner.test.mjs': fileHash(path.join(here, 'baseline/timing-r2-stage-b-runner.test.mjs')),
    'timing-r2-stage-b-integration.test.mjs': fileHash(path.join(here, 'baseline/timing-r2-stage-b-integration.test.mjs')),
    'timing-feasibility-r2-stage-b-v6.proposed.json': fileHash(path.join(here, 'baseline/timing-feasibility-r2-stage-b-v6.proposed.json')),
    'stage-b-v6-verification.json': fileHash(path.join(here, 'baseline/stage-b-v6-verification.json')),
    'prerequisite-gate-blocked.json': fileHash(path.join(here, 'baseline/prerequisite-gate-blocked.json')),
  },
  initialFailuresAndFixesRecorded: [],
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
    preservedCount: Object.values(preservedChecks).filter((x) => x.intact).length,
    preservedTotal: Object.keys(preservedChecks).length,
    preservedChecks,
  },
};

const overallPass =
  compilerIdentityVerified &&
  report.syntaxChecks.allPassed &&
  report.stageBV7Packet.packetPinsMatchLive &&
  report.stageBV7Packet.missingLocalImports.length === 0 &&
  report.testSuites.r2Suites.ok &&
  report.testSuites.frozenCompatibleSuites.ok &&
  report.liveDeferredCliChecks.stageBV7BuildAndValidate.exitCode === 2 &&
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
      v7PacketSha,
      companionGuideSha,
      inventorySha: liveInventorySha,
      compilerIdentityVerified,
      syntaxPassed: `${report.syntaxChecks.passed}/${report.syntaxChecks.total}`,
      r2TestsPassed: `${report.testSuites.r2Suites.passed}/${report.testSuites.r2Suites.total}`,
      frozenTestsPassed: `${report.testSuites.frozenCompatibleSuites.passed}/${report.testSuites.frozenCompatibleSuites.total}`,
      testsPassed: `${report.testSuites.combinedPassed}/${report.testSuites.combinedTotal}`,
      runtimeMutationsCaught: `${report.mutations.runtimeCaught}/${report.mutations.runtimeTotal}`,
      packetMutationsCaught: `${report.mutations.packetCaught}/${report.mutations.packetTotal}`,
      preservedArtifacts: `${report.preservationAndIsolation.preservedCount}/${report.preservationAndIsolation.preservedTotal}`,
      stageBBinariesAbsent,
      r2LedgerAbsent,
      frozenV4Pins: `${v4VerifiedCount}/${v4PinEntries.length}`,
      screen1Manifest: `${screen1VerifiedFiles}/${screen1Entries.length}`,
    },
    null,
    2,
  ),
);
if (!overallPass) process.exit(1);
