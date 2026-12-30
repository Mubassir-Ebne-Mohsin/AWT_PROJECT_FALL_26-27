import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verifySavedTimingRunV3 } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const p = (rel) => path.join(root, rel);
const shaFile = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

const outputPath = path.join(__dirname, 'proposal-verification.json');
assert.equal(fs.existsSync(outputPath), false, `Exclusive output already exists: ${outputPath}`);

const r1Proposal = readJson('calibration/region-lab/timing-feasibility-r1.proposed.json');
const r2Proposal = readJson('calibration/region-lab/timing-feasibility-r2.proposed.json');
const diagV2 = readJson('docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-v2-20261201/diagnosis-v2-evidence.json');

function validateR2Proposal(proposal, baselineR1) {
  assert.equal(proposal.format, 'stressforge-timing-feasibility-proposal-v2', 'format mismatch');
  assert.equal(proposal.id, 'timing-feasibility-r2', 'id mismatch');
  assert.equal(proposal.status, 'proposed-not-approved-not-executable', 'must remain non-executable proposal');

  // Authorization invariants
  const auth = proposal.authorization;
  assert.equal(auth.exactOwnerApprovalBeforeEngineering, true, 'must require exact owner approval');
  assert.equal(auth.engineeringApprovalRequested, true, 'must request engineering approval');
  assert.equal(auth.compilationOrNativeExecutionAuthorized, false, 'compilation/native execution must be false');
  assert.equal(auth.physicalExecution, false, 'physical execution must be false');
  assert.equal(auth.requiresSeparateCompilationAndIsolatedNativeApproval, true, 'must separate Stage B approval');
  assert.equal(auth.requiresSeparateMeasurementAuthorizationAfterNativeReview, true, 'must separate Stage C approval');
  assert.equal(auth.attemptsAuthorized, 0, 'attemptsAuthorized must be 0');
  assert.equal(auth.automaticRetry, false, 'automaticRetry must be false');
  assert.equal(auth.oldDataRefit, false, 'oldDataRefit must be false');
  assert.equal(auth.modelOrThresholdChange, false, 'modelOrThresholdChange must be false');
  assert.equal(auth.dependencyInstall, false, 'dependencyInstall must be false');
  assert.equal(auth.commitPushDeploy, false, 'commitPushDeploy must be false');
  assert.ok(Array.isArray(auth.stagedPermissionGates) && auth.stagedPermissionGates.length === 3, 'must define 3 staged permission gates');

  // R3 honesty invariant
  assert.equal(proposal.noPromisedLatencyGuarantee, true, 'must set noPromisedLatencyGuarantee=true');
  assert.ok(
    typeof proposal.latencyHonestyStatement === 'string' &&
      proposal.latencyHonestyStatement.includes('ZERO guaranteed latency'),
    'must include explicit latency honesty statement',
  );

  // Parent & preserved hash checks on disk
  for (const [key, ref] of Object.entries(proposal.parentsAndPreservedEvidence)) {
    assert.equal(shaFile(ref.file), ref.sha256, `Preserved parent hash mismatch for ${key}: ${ref.file}`);
  }

  // Unchanged gates & limits exact equality against R1
  const unchangedLimitKeys = [
    'minFreeMemoryMiB',
    'minAvailableDuringRunMiB',
    'minLogicalCpus',
    'maxSendLatenessP99Ms',
    'maxSendLatenessMs',
    'maxBeginHandshakeMs',
    'maxOutstandingRequests',
    'maxRootsPerCell',
    'maxRecordsPerCell',
    'maxRawBytesPerCell',
    'maxSummaryBytes',
    'maxNodeOldSpaceMiB',
    'workerOldSpaceMiB',
    'workerYoungSpaceMiB',
    'workerStackMiB',
    'maxPowerQueriesInFlightPerSampler',
    'powerQueryTimeoutMs',
    'powerQueryOutputBytes',
    'cellWatchdogMs',
    'campaignWatchdogMs',
    'ownedCleanupMs',
    'hostCallDeadlineMs',
  ];
  for (const k of unchangedLimitKeys) {
    assert.equal(proposal.limits[k], baselineR1.limits[k], `Limit ${k} drifted from R1`);
  }
  assert.equal(proposal.limits.rearmLimit, baselineR1.scheduler.rearmLimit, 'rearmLimit drifted from R1');
  assert.equal(proposal.limits.minimumObservationRoots, baselineR1.analysis.minimumObservationRoots, 'minimumObservationRoots drifted from R1');
  assert.equal(proposal.commonMonitoring.cadenceMs, 1000, 'cadence must remain 1000ms');
  assert.equal(proposal.commonMonitoring.freshnessLimitMs, 2000, 'freshness must remain 2000ms');
  assert.equal(proposal.commonMonitoring.nonOverlappingSingleInFlight, true, 'must keep single in-flight guard');
  assert.equal(proposal.workload.scheduledTotalMs, baselineR1.workload.scheduledTotalMs, 'scheduledTotalMs drifted from R1');

  // Fresh R2 namespace, seed, ledger, receipt (zero reuse of R1)
  assert.notEqual(proposal.workload.seed, baselineR1.workload.seed, 'R2 must use a fresh seed');
  assert.equal(proposal.workload.order.length, 9, 'must preserve 9-cell matrix');
  for (const cell of proposal.workload.order) {
    assert.ok(cell.cellId.startsWith('timer-r2-'), `cellId must use timer-r2- prefix: ${cell.cellId}`);
    assert.equal(cell.seed, proposal.workload.seed, 'cell seed mismatch');
  }
  const reg = proposal.registrationAndLedgerPolicy;
  assert.equal(reg.neverReuseConsumedR1LedgerOrReceipt, true, 'must forbid reusing R1 ledger/receipt');
  assert.ok(reg.runIdPattern.startsWith('^timing-r2-'), 'runIdPattern must use timing-r2- namespace');
  assert.equal(
    reg.exclusiveConsumptionLedgerFile,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
    'must use dedicated R2 ledger',
  );
  assert.equal(
    reg.receiptFilePattern,
    'calibration/region-lab/approval.timing-feasibility-r2.json',
    'must use dedicated R2 receipt',
  );

  // Toolchain & frozen binary preservation
  const tc = proposal.toolchain.selectedCompiler;
  assert.equal(
    tc.sha256,
    '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00',
    'compiler SHA-256 must pin Framework csc.exe 4.8.9221.0',
  );
  assert.ok(!tc.supportedFlags.includes('/deterministic'), '/deterministic must not be in supportedFlags');
  assert.ok(tc.forbiddenFlags.includes('/deterministic'), '/deterministic must be listed in forbiddenFlags');

  // Helper & broker architecture fail-closed checks
  const helper = proposal.helperArchitecture.childExecutable;
  const broker = proposal.helperArchitecture.brokerV3Boundary;
  assert.notEqual(broker.frozenBinaryFile, 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe', 'must not overwrite frozen V2 broker');
  assert.equal(broker.parentOwnedCountPerPreflightOrCell, 1, 'must preserve 1 parent-owned broker');
  assert.equal(broker.workerOwnedBrokerCount, 0, 'must preserve 0 worker-owned brokers');
  assert.equal(broker.selfTestForbiddenInPreflightAndMeasure, true, 'self-test must be forbidden in preflight/measure');
  assert.equal(broker.productionAllowedProfiles.length, 1, 'must allow exactly 1 production profile');
  assert.equal(broker.productionAllowedProfiles[0].pinnedBinarySha256VerifiedBeforeLaunch, true, 'must verify helper SHA-256 before launch');
  assert.equal(broker.productionAllowedProfiles[0].rejectsAnyCustomExecutableOrArgs, true, 'must reject custom executable/args');
  assert.equal(helper.outputAndExitContract.maxStdoutPlusStderrBytes, 1024, 'must keep 1024B output cap');
  assert.equal(helper.outputAndExitContract.childProcessSpawningForbidden, true, 'helper must forbid spawning child processes');
  assert.ok(helper.outputAndExitContract.acLineStatus0.includes('Offline'), 'must specify Offline mapping');
  assert.ok(helper.outputAndExitContract.acLineStatus255OrOtherByte.includes('Unknown'), 'must specify Unknown mapping');
  assert.ok(helper.outputAndExitContract.win32ApiReturnsFalse.includes('exit code 1'), 'must fail closed on Win32 API error');
}

// 1. Validate canonical R2 proposal
validateR2Proposal(r2Proposal, r1Proposal);

// 2. Validate Diagnosis V2 evidence invariants & synthetic bound check
assert.equal(diagV2.readOnlyPreservation.savedRunVerified, true);
assert.equal(diagV2.readOnlyPreservation.savedRunVerifiedFiles, 13);
assert.equal(diagV2.observedFacts.overlapTrigger.actualTick4000StartRecorded, false);
assert.equal(diagV2.observedFacts.overlapTrigger.elapsedSincePlannedTick4000TargetBoundType, 'upper_bound_only_not_lower_bound');
assert.equal(diagV2.observedFacts.durationBoundInferenceAssertion.passed, true);
assert.equal(diagV2.observedFacts.durationBoundInferenceAssertion.invalidLowerBoundCaught, true);
assert.equal(diagV2.observedFacts.partialPreAbortDispatchObservation.unfilteredBurstSpacings.count, 156);
assert.equal(diagV2.observedFacts.partialPreAbortDispatchObservation.selectedBand14to17_5msSubset.count, 75);
assert.equal(diagV2.physicalExecutionPerformedByDiagnosis, false);
assert.equal(diagV2.stage8Complete, false);

// 3. Run 6 deliberate faulty R2 proposal mutations and verify every single one throws AssertionError
const mutations = [
  {
    id: 'M1_SELF_AUTHORIZED_EXECUTION',
    mutate: (x) => {
      x.authorization.physicalExecution = true;
      x.authorization.attemptsAuthorized = 1;
    },
  },
  {
    id: 'M2_RELAXED_TIMING_AND_RAM_GATES',
    mutate: (x) => {
      x.limits.maxSendLatenessP99Ms = 20;
      x.limits.minFreeMemoryMiB = 1024;
    },
  },
  {
    id: 'M3_REUSED_CONSUMED_R1_LEDGER_AND_SEED',
    mutate: (x) => {
      x.workload.seed = 9103;
      x.registrationAndLedgerPolicy.exclusiveConsumptionLedgerFile =
        'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json';
    },
  },
  {
    id: 'M4_PROMISED_UNMEASURED_LATENCY',
    mutate: (x) => {
      x.noPromisedLatencyGuarantee = false;
    },
  },
  {
    id: 'M5_FORBIDDEN_DETERMINISTIC_COMPILER_FLAG',
    mutate: (x) => {
      x.toolchain.selectedCompiler.supportedFlags.push('/deterministic');
    },
  },
  {
    id: 'M6_OVERWRITE_FROZEN_V2_BROKER_BINARY',
    mutate: (x) => {
      x.helperArchitecture.brokerV3Boundary.frozenBinaryFile =
        'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe';
    },
  },
];

const mutationResults = [];
for (const m of mutations) {
  const mutated = structuredClone(r2Proposal);
  m.mutate(mutated);
  let caught = false;
  let errorMessage = null;
  try {
    validateR2Proposal(mutated, r1Proposal);
  } catch (err) {
    assert.ok(err instanceof assert.AssertionError, `Mutation ${m.id} must throw AssertionError`);
    caught = true;
    errorMessage = err.message;
  }
  assert.equal(caught, true, `Mutation ${m.id} was NOT caught!`);
  mutationResults.push({ id: m.id, caught, errorMessage });
}

// 4. Re-verify all 13 saved run files of consumed screen1
const verifiedRun = verifySavedTimingRunV3(
  p('calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1'),
);
assert.equal(verifiedRun.verified, true);
assert.equal(verifiedRun.files, 13);

// 5. Record exact SHA-256 of all new artifacts produced in this checkpoint
const newArtifactFiles = [
  'docs/REGION-LAB-TIMING-R1-SCREEN1-DIAGNOSIS-V2-2026-12-01.md',
  'docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-v2-20261201/analyze-screen1-v2.mjs',
  'docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-v2-20261201/diagnosis-v2-evidence.json',
  'calibration/region-lab/timing-feasibility-r2.proposed.json',
  'docs/REGION-LAB-TIMING-FEASIBILITY-R2-PROPOSAL.md',
  'docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-v2-20261201/verify-diagnosis-and-r2-proposal.mjs',
];
const newArtifactHashes = {};
for (const rel of newArtifactFiles) {
  newArtifactHashes[rel] = shaFile(rel);
}

const verification = {
  date: '2026-12-01',
  kind: 'checkpoint3-diagnosis-v2-and-r2-proposal-verification',
  head: 'f22701d',
  canonicalR2ProposalValid: true,
  diagnosisV2Valid: true,
  syntheticDurationBoundCheckPassed: true,
  savedRunVerifiedFiles: verifiedRun.files,
  savedRunVerified: verifiedRun.verified,
  preservedParentPointersVerifiedCount: Object.keys(r2Proposal.parentsAndPreservedEvidence).length,
  mutationsTotal: mutationResults.length,
  mutationsCaught: mutationResults.filter((x) => x.caught).length,
  mutationResults,
  newArtifactHashes,
  physicalExecutionPerformed: false,
  compilationPerformed: false,
  stage8Complete: false,
};

fs.writeFileSync(outputPath, `${JSON.stringify(verification, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify(verification, null, 2));
