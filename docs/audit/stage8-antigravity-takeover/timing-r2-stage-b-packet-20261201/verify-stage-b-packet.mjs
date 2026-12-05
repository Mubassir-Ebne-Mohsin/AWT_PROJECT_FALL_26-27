import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verifySavedTimingRunV3 } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';
import { timingSourcesV4 } from '../../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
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
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

const outputPath = path.join(__dirname, 'stage-b-packet-verification.json');
assert.equal(fs.existsSync(outputPath), false, `Exclusive output already exists: ${outputPath}`);

const stageBPacket = readJson('calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json');
const r2Proposal = readJson('calibration/region-lab/timing-feasibility-r2.proposed.json');

function validateStageBPacket(pkt, r2Master) {
  assert.equal(pkt.format, 'stressforge-timing-feasibility-r2-stage-b-proposal-v1', 'format mismatch');
  assert.equal(pkt.id, 'timing-feasibility-r2-stage-b', 'id mismatch');
  assert.equal(pkt.status, 'proposed-not-approved-not-executable', 'must remain non-executable');

  // Authorization & scope invariants
  const auth = pkt.authorization;
  assert.equal(auth.exactOwnerApprovalBeforeCompilationOrNativeExecution, true);
  assert.equal(auth.stageBCompilationAndNativeAuthorized, false, 'Stage B must not self-authorize');
  assert.equal(auth.stageCPhysicalCampaignAuthorized, false, 'Stage C must not self-authorize');
  assert.equal(auth.requiresSeparateStageCIntegrationReviewAndMeasurementApproval, true);
  assert.equal(auth.attemptsAuthorized, 0, 'attemptsAuthorized must be 0');
  assert.equal(auth.automaticRetry, false);
  assert.equal(auth.dependencyInstall, false);
  assert.equal(auth.modelOrThresholdChange, false);
  assert.equal(auth.commitPushDeploy, false);
  assert.equal(auth.r2ConsumptionLedgerMustRemainAbsent, true);
  assert.equal(pkt.noPromisedLatencyGuarantee, true, 'must set noPromisedLatencyGuarantee=true');
  assert.ok(
    Array.isArray(pkt.stageCPrerequisitesNotYetImplemented) && pkt.stageCPrerequisitesNotYetImplemented.length >= 2,
    'must honestly disclose unimplemented Stage C physical runtime prerequisites',
  );

  // Parent & Stage A provenance pins on disk
  const prov = pkt.parentsAndAcceptedStageAProvenance;
  assert.equal(shaFile(prov.r2MasterProposal.file), prov.r2MasterProposal.sha256);
  assert.equal(shaFile(prov.acceptedStageAV3Audit.file), prov.acceptedStageAV3Audit.sha256);
  assert.equal(shaFile(prov.codexStageAV3AcceptanceReview.file), prov.codexStageAV3AcceptanceReview.sha256);
  assert.equal(shaFile(prov.deferredStageAReceipt.file), prov.deferredStageAReceipt.sha256);
  assert.equal(shaFile(prov.preservedPriorFrozenBinaries.brokerV2Binary.file), prov.preservedPriorFrozenBinaries.brokerV2Binary.sha256);
  assert.equal(shaFile(prov.preservedPriorFrozenBinaries.brokerV1Binary.file), prov.preservedPriorFrozenBinaries.brokerV1Binary.sha256);
  assert.equal(shaFile(prov.preservedConsumedScreen1.reportFile), prov.preservedConsumedScreen1.reportSha256);
  assert.equal(shaFile(prov.preservedConsumedScreen1.ledgerFile), prov.preservedConsumedScreen1.ledgerSha256);

  // Build & freeze specification
  const build = pkt.buildAndFreezeSpec;
  assert.equal(
    build.compiler.sha256,
    '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00',
    'compiler SHA-256 must pin Framework csc.exe 4.8.9221.0',
  );
  assert.ok(build.compiler.requiredFlags.includes('/warnaserror+'), 'must require /warnaserror+');
  assert.ok(!build.compiler.requiredFlags.includes('/deterministic'), 'must forbid /deterministic in requiredFlags');
  assert.ok(build.compiler.forbiddenFlags.includes('/deterministic'), 'must list /deterministic in forbiddenFlags');
  assert.equal(build.oneBuildFreezePolicy.compileEachTargetOnceOnly, true);
  assert.equal(build.oneBuildFreezePolicy.forbidOverwriteExistingBinaries, true);
  assert.equal(build.oneBuildFreezePolicy.forbidPostBuildSourceEdits, true);
  assert.equal(build.oneBuildFreezePolicy.forbidSilentRebuildsAfterFreeze, true);
  assert.equal(build.helperDigestBindingMechanism.circularBuildDependencyEliminated, true);

  assert.equal(build.orderedBuildTargets.length, 2, 'must specify exactly 2 ordered build targets');
  const [t1, t2] = build.orderedBuildTargets;
  assert.equal(t1.order, 1);
  assert.equal(t1.outputBinaryFile, 'calibration/region-lab/native/timing-r2-win32-power-status.exe');
  assert.equal(shaFile(t1.sourceFile), t1.sourceSha256, 'helper .cs hash mismatch');
  assert.equal(t1.mustNotExistBeforeBuild, true);
  assert.ok(!t1.exactCommandArgs.includes('/deterministic'));

  assert.equal(t2.order, 2);
  assert.equal(t2.outputBinaryFile, 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe');
  assert.notEqual(t2.outputBinaryFile, 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe', 'must not overwrite V2 broker');
  assert.equal(shaFile(t2.sourceFile), t2.sourceSha256, 'broker V3 .cs hash mismatch');
  assert.equal(t2.mustNotExistBeforeBuild, true);
  assert.ok(!t2.exactCommandArgs.includes('/deterministic'));

  // Clocks, deadlines, host gates & budgets
  assert.equal(pkt.clocksAndDeadlines.perOperationHostDeadlineMs, r2Master.limits.hostCallDeadlineMs);
  assert.equal(pkt.clocksAndDeadlines.sharedCleanupCutoffMs, r2Master.limits.ownedCleanupMs);
  assert.ok(pkt.clocksAndDeadlines.helloAnchoredClockMappingClarification.includes('NOT a cleanup deadline fixed 5s after hello'));

  const gates = pkt.hostGatesAndResourceBudgets;
  assert.equal(gates.minFreeMemoryBeforePhaseMiB, r2Master.limits.minFreeMemoryMiB);
  assert.equal(gates.minAvailableDuringPhaseMiB, r2Master.limits.minAvailableDuringRunMiB);
  assert.equal(gates.minLogicalCpus, r2Master.limits.minLogicalCpus);
  assert.equal(gates.maxNodeOldSpaceMiB, r2Master.limits.maxNodeOldSpaceMiB);
  assert.equal(gates.maxChildOutputBytesPerJob, r2Master.limits.powerQueryOutputBytes);
  assert.equal(gates.maxConcurrentInFlightBrokerJobs, 2);
  assert.equal(gates.maxInFlightQueriesPerSampler, 1);
  assert.ok(gates.maxStageBWallClockBudgetMs > 0 && gates.maxStageBWallClockBudgetMs <= 180000);
  assert.ok(gates.maxSinglePhaseWatchdogMs > 0 && gates.maxSinglePhaseWatchdogMs <= 60000);

  // Ordered phases: real helper strictly separated from controlled fixtures, sequential AND dual-sampler covered
  const plan = pkt.isolatedNativeValidationPlan;
  assert.equal(plan.strictSeparationOfRealHelperAndFixtures, true);
  assert.equal(plan.preserveEveryFailedAndPartialObservation, true);
  assert.equal(plan.orderedPhases.length, 3, 'must define exactly 3 ordered phases');

  const [p1, p2, p3] = plan.orderedPhases;
  assert.equal(p1.phase, 1);
  assert.equal(p1.brokerMode, '--mode=power-status-v2');
  assert.equal(p1.fixturesUsed, false, 'Phase 1 real helper measurement must use zero fixtures');
  assert.equal(p1.cadenceMs, 1000);
  assert.equal(p1.totalSamples, 30);
  assert.equal(p1.tickOffsetsMs.length, 30);
  assert.ok(p1.coldDefinition.includes('Sample index 0'));
  assert.ok(p1.warmDefinition.includes('1..29'));

  assert.equal(p2.phase, 2);
  assert.equal(p2.brokerMode, '--mode=power-status-v2');
  assert.equal(p2.fixturesUsed, false, 'Phase 2 dual-sampler measurement must use zero fixtures');
  assert.equal(p2.brokerCount, 1);
  assert.equal(p2.samplerCount, 2, 'Phase 2 must cover dual-sampler concurrency');
  assert.deepEqual(p2.samplerRoles, ['common', 'parent']);
  assert.equal(p2.ticksPerSampler, 15);
  assert.equal(p2.totalSamples, 30);

  assert.equal(p3.phase, 3);
  assert.equal(p3.fixturesUsed, true);
  assert.equal(p3.strictlySeparatedFromLatencyBenchmarks, true);
  assert.equal(p3.orderedChecks.length, 10);

  // Stopping rules & numerical sufficient-margin criterion
  const dec = pkt.decisionAndStoppingRules;
  assert.ok(Array.isArray(dec.stoppingRules) && dec.stoppingRules.length >= 4);
  const m = dec.numericalSufficientMarginCriterion;
  assert.equal(m.requiredZeroOperationalFailures, true);
  assert.equal(m.requiredZeroOverlaps, true);
  assert.equal(m.requiredZeroUnresolvedContainers, true);
  assert.equal(m.requiredPhase3PassCount, 10);
  assert.equal(m.requiredPhase3TotalCount, 10);
  assert.equal(m.smallSampleP99ProhibitedAsPreciseTailEstimate, true);
  assert.ok(m.phase1ColdSample0MaxMs > 0 && m.phase1ColdSample0MaxMs < 1000);
  assert.ok(m.phase1WarmN29MaxMs > 0 && m.phase1WarmN29MaxMs <= 500);
  assert.ok(m.phase1WarmN29P95NearestRankMaxMs > 0 && m.phase1WarmN29P95NearestRankMaxMs <= m.phase1WarmN29MaxMs);
  assert.ok(m.phase2DualSamplerN30MaxMs > 0 && m.phase2DualSamplerN30MaxMs < 1000);
}

// 1. Validate canonical Stage B packet
validateStageBPacket(stageBPacket, r2Proposal);

// 2. Verify zero compilation & zero R2 ledger on disk
for (const binRel of TIMING_STAGE_B_FROZEN_BINARIES_R2) {
  assert.equal(fs.existsSync(p(binRel)), false, `Stage B binary must NOT exist before approval: ${binRel}`);
}
assert.equal(
  fs.existsSync(p('calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json')),
  false,
  'R2 consumption ledger must remain absent',
);

// 3. Re-verify live 22-file Stage A closure, 44-file V4 inventory, and 13 consumed screen1 files
const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_A_R2, root);
assert.equal(closure.verified, true);
assert.deepEqual(closure.missing, []);
const liveStageASources = timingSourcesStageAR2(root);
assert.equal(
  hashR2(liveStageASources),
  stageBPacket.parentsAndAcceptedStageAProvenance.acceptedStageAV3Audit.stageASourceClosureInventorySha256,
  'Live 22-file Stage A source closure drifted',
);

const acceptedV2Pkg = readJson(
  'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json',
);
const liveV4Sources = timingSourcesV4(root);
assert.equal(hashR2(liveV4Sources), acceptedV2Pkg.finalSourceInventorySha256, 'Frozen 44-pin V4 inventory drifted');

const verifiedScreen1 = verifySavedTimingRunV3(
  p('calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1'),
);
assert.equal(verifiedScreen1.verified, true);
assert.equal(verifiedScreen1.files, 13);

// 4. Run 7 deliberate faulty Stage B packet mutations and assert every single one throws AssertionError
const mutations = [
  {
    id: 'M1_SELF_AUTHORIZED_STAGE_B_OR_STAGE_C',
    mutate: (x) => {
      x.authorization.stageBCompilationAndNativeAuthorized = true;
      x.authorization.attemptsAuthorized = 1;
    },
  },
  {
    id: 'M2_FORBIDDEN_DETERMINISTIC_FLAG',
    mutate: (x) => {
      x.buildAndFreezeSpec.compiler.requiredFlags.push('/deterministic');
    },
  },
  {
    id: 'M3_OVERWRITE_FROZEN_V2_BROKER_OUTPUT',
    mutate: (x) => {
      x.buildAndFreezeSpec.orderedBuildTargets[1].outputBinaryFile =
        'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe';
    },
  },
  {
    id: 'M4_POOL_FIXTURES_INTO_PHASE1_LATENCY',
    mutate: (x) => {
      x.isolatedNativeValidationPlan.orderedPhases[0].fixturesUsed = true;
    },
  },
  {
    id: 'M5_RELAX_HOST_RAM_GATE_OR_MISSING_DUAL_SAMPLER',
    mutate: (x) => {
      x.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB = 1024;
      x.isolatedNativeValidationPlan.orderedPhases[1].samplerCount = 1;
    },
  },
  {
    id: 'M6_ALLOW_SMALL_SAMPLE_P99_OR_UNBOUNDED_MARGIN',
    mutate: (x) => {
      x.decisionAndStoppingRules.numericalSufficientMarginCriterion.smallSampleP99ProhibitedAsPreciseTailEstimate = false;
      x.decisionAndStoppingRules.numericalSufficientMarginCriterion.phase1WarmN29MaxMs = 1200;
    },
  },
  {
    id: 'M7_PROMISED_LATENCY_GUARANTEE_OR_ALLOW_SILENT_REBUILD',
    mutate: (x) => {
      x.noPromisedLatencyGuarantee = false;
      x.buildAndFreezeSpec.oneBuildFreezePolicy.forbidSilentRebuildsAfterFreeze = false;
    },
  },
];

const mutationResults = [];
for (const m of mutations) {
  const mutated = structuredClone(stageBPacket);
  m.mutate(mutated);
  let caught = false;
  let errorMessage = null;
  try {
    validateStageBPacket(mutated, r2Proposal);
  } catch (err) {
    assert.ok(err instanceof assert.AssertionError, `Mutation ${m.id} must throw AssertionError`);
    caught = true;
    errorMessage = err.message;
  }
  assert.equal(caught, true, `Mutation ${m.id} was NOT caught!`);
  mutationResults.push({ id: m.id, caught, errorMessage });
}

const newArtifactHashes = {
  'calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json': shaFile(
    'calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json',
  ),
  'docs/REGION-LAB-TIMING-R2-STAGE-B-PROPOSAL.md': shaFile('docs/REGION-LAB-TIMING-R2-STAGE-B-PROPOSAL.md'),
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-packet-20261201/verify-stage-b-packet.mjs': shaFile(
    'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-packet-20261201/verify-stage-b-packet.mjs',
  ),
};

const verification = {
  date: '2026-12-01',
  kind: 'timing-r2-stage-b-packet-verification',
  head: 'f22701d',
  canonicalStageBPacketValid: true,
  stageBPacketSha256: newArtifactHashes['calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json'],
  stageBBinariesExist: false,
  r2LedgerExists: false,
  compilationPerformed: false,
  nativeExecutionPerformed: false,
  physicalExecutionPerformed: false,
  stageASourceClosurePinCount: TIMING_SOURCE_ALLOWLIST_STAGE_A_R2.length,
  stageASourceClosureInventorySha256: hashR2(liveStageASources),
  localImportClosureVerified: closure,
  frozenV4InventoryPinCount: Object.keys(liveV4Sources).length,
  consumedScreen1VerifiedFiles: verifiedScreen1.files,
  mutationsTotal: mutationResults.length,
  mutationsCaught: mutationResults.filter((x) => x.caught).length,
  mutationResults,
  newArtifactHashes,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(verification, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify(verification, null, 2));
