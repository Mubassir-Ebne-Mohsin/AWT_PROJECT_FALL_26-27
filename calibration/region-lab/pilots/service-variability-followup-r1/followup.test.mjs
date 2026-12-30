import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createBinding } from '../service-variability-r2/binding.mjs';
import { makePlan } from '../service-variability-r2/plan.mjs';
import {
  DESIGN_SHA256,
  R2_RULES_SHA256,
  hash,
  loadAndVerifyDesign,
  verifyPreservation,
  validateAuthorizationInactive,
} from './contract.mjs';
import {
  buildDiagnosticScenario,
  verifyLegacyThreeSeedParity,
} from './builder.mjs';
import {
  FROZEN_FIT_PINS,
  deriveBootstrapProfiles,
  buildFollowupPlan,
  groupDuplicateScenarios,
  makeFollowupRecord,
  validateFollowupRecord,
} from './planner.mjs';
import {
  decomposeFiniteGrid,
  computeTimingResiduals,
  validatePairedProbePlan,
  evaluatePairedProbeCohorts,
} from './analysis.mjs';
import { createBudgetController } from './budget.mjs';

const ROOT = process.cwd();
const RUN_DIR = path.resolve(ROOT, 'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z');
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));

test('1. Design pin, all 27 rules, inactive auth, and 599+1 baseline preservation', () => {
  const design = loadAndVerifyDesign(ROOT);
  assert.equal(design.rulesSha256, R2_RULES_SHA256);
  assert.equal(validateAuthorizationInactive(design.authorization), true);
  const pres = verifyPreservation(ROOT);
  assert.equal(pres.protectedFilesVerified, 599);
  assert.equal(pres.externalVerified, 1);
  assert.equal(DESIGN_SHA256, 'd6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8');
});

test('2. Real V2 36-combination legacy 3-seed parity + all 13 new uint32 seeds accepted (zero simulation calls)', () => {
  const design = loadAndVerifyDesign(ROOT);
  const fitC = readJson(path.join(RUN_DIR, 'fit-C.json'));
  const fitV = readJson(path.join(RUN_DIR, 'fit-V.json'));
  const binding = createBinding();

  const parity = verifyLegacyThreeSeedParity({ binding, fitC, fitV, design });
  assert.equal(parity.parityVerified, true);
  assert.equal(parity.combinationsChecked, 36);

  // Verify all 9 freshNominal + 4 joint seeds are admitted by unchanged public V2 schema/adapter.
  const v2Schema = binding.load('v2/scenario-v2.ts');
  const anchorV = design.fixedExposures.familyLoadAnchors.find(a => a.family === 'V' && a.rho === '0.50');
  const frozenProfileV = {
    kind: 'FROZEN_POINT_FIT',
    profileId: 'FROZEN_R2_POINT_FIT',
    family: 'V',
    diagnosticOnly: false,
    isPhysicalFit: true,
    fit: fitV,
  };
  for (const seed of [...design.seeds.freshNominal, ...design.seeds.joint]) {
    const built = buildDiagnosticScenario({
      anchor: anchorV,
      rateAnchorFit: fitV,
      profile: frozenProfileV,
      candidate: 'D',
      seed,
      v2Schema,
    });
    assert.match(built.inputHash, /^[a-f0-9]{64}$/);
    assert.ok(built.estimatedEvents > 0);
  }
});

test('3. Fixed rate anchor, effective utilization, C/M vs C/D parity, paired stub parity (CV 0.01 switch), and provenance guards', () => {
  const design = loadAndVerifyDesign(ROOT);
  const fitC = readJson(path.join(RUN_DIR, 'fit-C.json'));
  const fitV = readJson(path.join(RUN_DIR, 'fit-V.json'));
  const anchorC = design.fixedExposures.familyLoadAnchors.find(a => a.family === 'C' && a.rho === '0.50');
  const anchorV = design.fixedExposures.familyLoadAnchors.find(a => a.family === 'V' && a.rho === '0.50');

  const pertBody = {
    kind: 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE',
    profileId: 'V-L32-B0',
    family: 'V',
    blockRoots: 32,
    draw: 0,
    resampleSeed: design.fixedExposures.bootstrapProfiles.find(p => p.id === 'V-L32-B0').seed,
    trainingSource: 'fit/V',
    sourceVerificationMode: 'SYNTHETIC_TEST_FIXTURE_ONLY',
    verifiedFrozenPhysicalInput: false,
    frozenFitHash: null,
    sourceCaptureHash: 'a'.repeat(64),
    sourceSamplesHash: 'b'.repeat(64),
    sourceStubSamplesHash: 'c'.repeat(64),
    sampleCount: 1200,
    meanMs: 22.0,
    sdMs: 16.5,
    cv: 16.5 / 22.0,
    stubMeanMs: 5.5,
    stubSdMs: 0.02, // CV < 0.01 triggers constant stub switch
    stubCv: 0.02 / 5.5,
    totalMeanMs: 27.5,
    observedHoldMeanMs: 27.5,
    diagnosticOnly: true,
    isPhysicalFit: false,
  };
  const pertProfile = { ...pertBody, profileDerivationHash: hash(pertBody) };

  const fakeV2 = {
    adaptRegionalScenarioV2: s => ({ input: { adaptedFrom: hash(s), rps: s.workload.baselineRps } }),
    estimateRegionalEventsV2: () => ({ estimatedEvents: 100 }),
  };

  const builtM = buildDiagnosticScenario({ anchor: anchorV, rateAnchorFit: fitV, profile: pertProfile, candidate: 'M', seed: 12345, v2Schema: fakeV2, allowSyntheticProfileForTestOnly: true });
  const builtD = buildDiagnosticScenario({ anchor: anchorV, rateAnchorFit: fitV, profile: pertProfile, candidate: 'D', seed: 12345, v2Schema: fakeV2, allowSyntheticProfileForTestOnly: true });

  // Rate stays strictly anchored to frozen fitV, NOT perturbed totalMeanMs.
  assert.equal(builtM.scenario.workload.baselineRps, anchorV.rateRps);
  assert.equal(builtD.scenario.workload.baselineRps, anchorV.rateRps);
  assert.ok(builtD.effectiveUtilization > 0.50);
  // Paired stub matches identically and switches to constant when stubCv < 0.01.
  assert.deepEqual(builtM.scenario.profiles[1], builtD.scenario.profiles[1]);
  assert.equal(builtM.scenario.profiles[1].properties.readServiceTime.kind, 'constant');

  // Constant-family C/M vs C/D parity.
  const frozenC = { kind: 'FROZEN_POINT_FIT', profileId: 'FROZEN_R2_POINT_FIT', family: 'C', diagnosticOnly: false, isPhysicalFit: true, fit: fitC };
  const cM = buildDiagnosticScenario({ anchor: anchorC, rateAnchorFit: fitC, profile: frozenC, candidate: 'M', seed: 314159, v2Schema: fakeV2 });
  const cD = buildDiagnosticScenario({ anchor: anchorC, rateAnchorFit: fitC, profile: frozenC, candidate: 'D', seed: 314159, v2Schema: fakeV2 });
  assert.equal(cM.scenarioHash, cD.scenarioHash);
  assert.equal(cM.inputHash, cD.inputHash);

  const grouped = groupDuplicateScenarios([
    { roleKey: 'C|0.50|M|314159|FROZEN', scenarioHash: cM.scenarioHash, inputHash: cM.inputHash, seed: 314159 },
    { roleKey: 'C|0.50|D|314159|FROZEN', scenarioHash: cD.scenarioHash, inputHash: cD.inputHash, seed: 314159 },
  ]);
  assert.equal(grouped.distinctScenarioCount, 1);
  assert.equal(grouped.duplicateGroupCount, 1);
});

test('4. Planner (144+768=912 across 19 batches), 32 bootstrap specs, error retention, and origin distinction', () => {
  const design = loadAndVerifyDesign(ROOT);
  const plan = buildFollowupPlan(design);
  assert.equal(plan.nominalRecords, 144);
  assert.equal(plan.jointRecords, 768);
  assert.equal(plan.totalRecords, 912);
  assert.equal(plan.logicalBatches, 19);
  assert.equal(plan.executed, false);

  // Synthetic fit capture for offline bootstrap derivation test (not empirical).
  const fitPlan = makePlan('fit/C');
  const synthRows = fitPlan.arrivals.map(a => ({
    ...a,
    dispatchMs: a.scheduledMs,
    serviceStartMs: a.scheduledMs,
    serviceEndMs: a.scheduledMs + 20.1,
    stubStartMs: a.scheduledMs + 20.1,
    stubEndMs: a.scheduledMs + 25.15,
    appReleaseMs: a.scheduledMs + 25.15,
    terminalMs: a.scheduledMs + 25.15,
    outcome: 'SUCCESS',
  }));
  const fitCapBody = { phase: 'fit', family: 'C', planHash: fitPlan.planHash, failures: [], rows: synthRows };
  const profiles = deriveBootstrapProfiles({
    fitCapture: { ...fitCapBody, captureHash: hash(fitCapBody) },
    fitPlan,
    family: 'C',
    design,
    allowSyntheticFixtureForTestOnly: true,
  });
  assert.equal(profiles.length, 16);
  assert.ok(profiles.every(p =>
    p.status === 'OK' &&
    p.diagnosticOnly === true &&
    p.isPhysicalFit === false &&
    p.sourceVerificationMode === 'SYNTHETIC_TEST_FIXTURE_ONLY' &&
    p.verifiedFrozenPhysicalInput === false
  ));

  // Error record retained without clamping/redraw/retry.
  const synthAdapter = {
    adaptRegionalScenarioV2: s => ({ input: { adaptedFrom: hash(s), seed: s.runOptions.seed } }),
    estimateRegionalEventsV2: () => ({ estimatedEvents: 10 }),
  };
  const scenario = { ok: true, runOptions: { seed: 2567038281 }, workload: { durationSeconds: 190 } };
  const sHash = hash(scenario);
  const expectedInputHash = hash(synthAdapter.adaptRegionalScenarioV2(scenario).input);
  const ctx = {
    origin: 'DIAGNOSTIC_OFFLINE_DERIVATION',
    roleKey: 'V|0.50|D|2567038281|V-L32-B0',
    family: 'V',
    rho: '0.50',
    candidate: 'D',
    seed: 2567038281,
    rateAnchorFitHash: '1'.repeat(64),
    profileId: 'V-L32-B0',
    profileKind: 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE',
    profileDerivationHash: '2'.repeat(64),
    scenario,
    scenarioHash: sHash,
    inputHash: expectedInputHash,
    sourceDependencies: { v2: 'fake-test' },
    physicalExecuted: false,
  };
  const synthVerifier = { syntheticTestAdapter: synthAdapter, allowSyntheticAdapterForTestOnly: true };
  const errRec = makeFollowupRecord(ctx, { status: 'ERROR', errorCode: 'ENGINE_TIMEOUT', rawResult: { partial: true } }, synthVerifier);
  assert.equal(errRec.status, 'ERROR');
  assert.equal(errRec.inputVerificationMode, 'SYNTHETIC_TEST_ADAPTER_ONLY');
  assert.equal(errRec.acceptance, false);
  assert.equal(errRec.productionCalibrated, false);
  assert.equal(validateFollowupRecord(errRec, ctx, synthVerifier), true);
});

test('5. Hand-computed balanced decomposition matches design-checks.json + incomplete grid rejected', () => {
  const checks = readJson(path.resolve(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/design-checks.json'));

  const v1 = decomposeFiniteGrid([[1, 2], [3, 4]]);
  assert.equal(v1.status, 'OK');
  assert.equal(v1.fit, checks.handComputedDecompositionVectors[0].fit);
  assert.equal(v1.seed, checks.handComputedDecompositionVectors[0].seed);
  assert.equal(v1.interaction, checks.handComputedDecompositionVectors[0].interaction);
  assert.equal(v1.total, checks.handComputedDecompositionVectors[0].total);

  const v2 = decomposeFiniteGrid([[0, 1], [1, 0]]);
  assert.equal(v2.fit, checks.handComputedDecompositionVectors[1].fit);
  assert.equal(v2.seed, checks.handComputedDecompositionVectors[1].seed);
  assert.equal(v2.interaction, checks.handComputedDecompositionVectors[1].interaction);
  assert.equal(v2.total, checks.handComputedDecompositionVectors[1].total);

  const v3 = decomposeFiniteGrid([[1, 2, 5], [3, 7, 9]]);
  assert.ok(Math.abs(v3.fit - checks.handComputedDecompositionVectors[2].fit) < 1e-12);
  assert.ok(Math.abs(v3.seed - checks.handComputedDecompositionVectors[2].seed) < 1e-12);
  assert.ok(Math.abs(v3.interaction - checks.handComputedDecompositionVectors[2].interaction) < 1e-12);
  assert.ok(Math.abs(v3.total - checks.handComputedDecompositionVectors[2].total) < 1e-12);

  // Incomplete / null / NaN grid refused.
  const bad = decomposeFiniteGrid([[1, 2], [3, null]]);
  assert.equal(bad.status, 'UNAVAILABLE');
  assert.equal(bad.reason, 'INCOMPLETE_GRID_DECOMPOSITION');
  assert.throws(() => decomposeFiniteGrid([[1, 2], [3, NaN]], { strict: true }), /INCOMPLETE_GRID_DECOMPOSITION/);
});

test('6. Timing residuals accounting + paired-probe CVVCCV validation & missing-pair INCONCLUSIVE', () => {
  const design = loadAndVerifyDesign(ROOT);
  const synthPlan = { warmupMs: 0, measurementMs: 1000 };
  const synthRows = Array.from({ length: 16 }, (_, i) => ({
    id: i, scheduledMs: i * 50, targetMs: 20, stubTargetMs: 5,
    dispatchMs: i * 50 + 0.5, serviceStartMs: i * 50 + 1.5, serviceEndMs: i * 50 + 21.8,
    stubStartMs: i * 50 + 22.0, stubEndMs: i * 50 + 27.1, appReleaseMs: i * 50 + 27.1,
    terminalMs: i * 50 + 27.1, outcome: 'SUCCESS',
  }));
  const res = computeTimingResiduals(synthPlan, synthRows);
  assert.ok(Math.abs(res.means.appOvershootMs - 0.3) < 1e-9);
  assert.ok(Math.abs(res.means.stubOvershootMs - 0.1) < 1e-9);
  assert.ok(Math.abs(res.means.holdOverheadMs - 0) < 1e-9);
  assert.equal(res.quarters.length, 4);
  assert.equal(res.blockSensitivities[0].status, 'INSUFFICIENT_BLOCKS');
  assert.equal(res.causalClaim, 'NONE_DESCRIPTIVE_ONLY');

  const probeValidation = validatePairedProbePlan(design.timingDrift.probePlans, design);
  assert.equal(probeValidation.valid, true);
  assert.equal(probeValidation.order, 'CVVCCV');
  assert.equal(probeValidation.authorizedProbes, 0);

  const cohortOk = evaluatePairedProbeCohorts([
    { id: 'drift-01-C', position: 'early', rows: synthRows.slice(0, 4) },
    { id: 'drift-04-C', position: 'middle', rows: synthRows.slice(0, 4) },
  ]);
  assert.equal(cohortOk.status, 'PAIRED_COMPLETE_DESCRIPTIVE');

  const cohortBad = evaluatePairedProbeCohorts([
    { id: 'drift-01-C', position: 'early', rows: synthRows.slice(0, 4) },
    { id: 'drift-04-C', position: 'middle', rows: synthRows.slice(0, 3) },
  ]);
  assert.equal(cohortBad.status, 'INCONCLUSIVE');
  assert.equal(cohortBad.droppedPairsSilently, false);
});

test('7. Budget controller (fake clock/store): deadline persists across batches, 75s reserve, 3 slots, 64 MiB cap, checkpoint continuation', () => {
  const design = loadAndVerifyDesign(ROOT);
  let now = 1000;
  let bytes = 0;
  const artifacts = new Map();
  const fakeStore = {
    getTotalBytes: () => bytes,
    getPersistedArtifact: id => artifacts.get(id) ?? null,
  };
  const ctrl = createBudgetController({
    design,
    clock: { nowMs: () => now },
    store: fakeStore,
    authorization: design.authorization,
    dryRunSynthetic: true,
  });

  const d0 = ctrl.getInvocationDeadlineMs();
  ctrl.startNewBatch('nominal-00');
  ctrl.admitNextPrediction('rec-1');
  const rec1Hash = 'a'.repeat(64);
  bytes += 1000;
  artifacts.set('rec-1', { recordId: 'rec-1', recordHash: rec1Hash, byteLength: 1000, metadataBytes: 0 });
  ctrl.recordOutcome('rec-1', { status: 'SUCCESS', bytesWritten: 1000, recordHash: rec1Hash });

  // Advance clock across batch boundary; deadline must NOT reset.
  now += 200_000;
  const b1 = ctrl.startNewBatch('nominal-01');
  assert.equal(b1.invocationDeadlineMs, d0);

  // Retry completed record rejected.
  assert.throws(() => ctrl.admitNextPrediction('rec-1'), /RETRY_NOT_ALLOWED/);

  // Advance past 75,000-ms reserve: 226,000 ms elapsed => 74,000 ms left < 75,000.
  now += 26_000;
  assert.throws(() => ctrl.admitNextPrediction('rec-2'), /INSUFFICIENT_TIME_RESERVE/);

  const cp1 = ctrl.finalizeCheckpoint();
  // Continuation slot 2 works for unstarted work, rejects completed work.
  const ctrl2 = createBudgetController({
    design,
    clock: { nowMs: () => now },
    store: fakeStore,
    authorization: design.authorization,
    slotIndex: 2,
    priorCheckpoint: cp1,
    dryRunSynthetic: true,
  });
  assert.throws(() => ctrl2.admitNextPrediction('rec-1'), /RETRY_NOT_ALLOWED/);
  bytes = 67108864 - 1000; // Leave less than 3 MiB + 64 KiB reserve.
  assert.throws(() => ctrl2.admitNextPrediction('rec-2'), /ARTIFACT_BUDGET_EXHAUSTED/);
  assert.throws(() => ctrl2.admitPhysicalUnit({ prospectiveRoots: 1300, worstCaseBytesPerRoot: 1024, overheadBytes: 0 }), /PHYSICAL_ARTIFACT_BUDGET_EXHAUSTED/);

  // Slot 4 exceeds maxPlannedOfflineInvocations (3).
  const cp2 = ctrl2.finalizeCheckpoint();
  assert.throws(() => createBudgetController({
    design, clock: { nowMs: () => now }, store: { getTotalBytes: () => 0, getPersistedArtifact: () => null }, authorization: design.authorization, slotIndex: 4, priorCheckpoint: cp2, dryRunSynthetic: true,
  }), /SLOT_LIMIT_EXCEEDED/);
});

test('8. 10/10 baseline-gated behavioral deliberate faults (FM_01–FM_10)', () => {
  const design = loadAndVerifyDesign(ROOT);
  const fitV = readJson(path.join(RUN_DIR, 'fit-V.json'));
  const anchorV = design.fixedExposures.familyLoadAnchors.find(a => a.family === 'V' && a.rho === '0.50');
  const fitPlan = makePlan('fit/V');

  // FM_01: Active authorization rejected.
  assert.throws(() => validateAuthorizationInactive({ ...design.authorization, physicalExecution: true }), /AUTHORIZATION_ACTIVE/);

  // FM_02: Changed rate anchor rejected.
  assert.throws(() => buildDiagnosticScenario({
    anchor: { ...anchorV, rateRps: anchorV.rateRps + 0.1 },
    rateAnchorFit: fitV,
    profile: { kind: 'FROZEN_POINT_FIT', profileId: 'FROZEN_R2_POINT_FIT', family: 'V', diagnosticOnly: false, isPhysicalFit: true, fit: fitV },
    candidate: 'D',
    seed: 314159,
  }), /RATE_ANCHOR_CHANGED/);

  // FM_03: Held-out contamination in bootstrap derivation rejected.
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: { phase: 'heldout', family: 'V', captureHash: 'e'.repeat(64), rows: [] },
    fitPlan,
    family: 'V',
    design,
  }), /HELDOUT_CONTAMINATION/);

  // FM_04: Provenance swap (DIAGNOSTIC origin with equal rateAnchor & profile hash) rejected.
  const fm4Scenario = { runOptions: { seed: 1 }, workload: { durationSeconds: 190 } };
  assert.throws(() => makeFollowupRecord({
    origin: 'DIAGNOSTIC_OFFLINE_DERIVATION',
    roleKey: 'x', family: 'V', rho: '0.50', candidate: 'D', seed: 1,
    rateAnchorFitHash: '1'.repeat(64),
    profileId: 'V-L32-B0',
    profileKind: 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE',
    profileDerivationHash: '1'.repeat(64),
    scenario: fm4Scenario, scenarioHash: hash(fm4Scenario), inputHash: '2'.repeat(64),
    sourceDependencies: {}, physicalExecuted: false,
  }, { status: 'SUCCESS', rawResult: {}, metrics: {} }), /PROVENANCE_SWAP_DETECTED/);

  // FM_05: Tampered design batch workHash rejected.
  const badDesign = structuredClone(design);
  badDesign.offline.batches[0].workHash = '0'.repeat(64);
  assert.throws(() => buildFollowupPlan(badDesign), /BATCH_WORK_HASH_MISMATCH/);

  // FM_06: Seed substitution (zero or collision) rejected.
  const collDesign = structuredClone(design);
  collDesign.seeds.freshNominal[0] = collDesign.seeds.legacy[0];
  assert.throws(() => buildFollowupPlan(collDesign), /SEED_COLLISION/);

  // FM_07: Tampered checkpoint hash rejected.
  const emptyStore = { getTotalBytes: () => 0, getPersistedArtifact: () => null };
  const ctrl = createBudgetController({ design, clock: { nowMs: () => 0 }, store: emptyStore, authorization: design.authorization, dryRunSynthetic: true });
  const cp = ctrl.finalizeCheckpoint();
  assert.throws(() => createBudgetController({
    design, clock: { nowMs: () => 0 }, store: emptyStore, authorization: design.authorization, slotIndex: 2,
    priorCheckpoint: { ...cp, cumulativeElapsedMs: 999 }, dryRunSynthetic: true,
  }), /CHECKPOINT_HASH_MISMATCH/);

  // FM_08: Non-dryRun live execution refused.
  assert.throws(() => createBudgetController({
    design, clock: { nowMs: () => 0 }, store: emptyStore, authorization: design.authorization, dryRunSynthetic: false,
  }), /LIVE_EXECUTION_NOT_AUTHORIZED/);

  // FM_09: Paired-probe plan with mismatched family seed rejected.
  const badProbes = structuredClone(design.timingDrift.probePlans);
  badProbes[3].streamSeed += 1;
  assert.throws(() => validatePairedProbePlan(badProbes, design), /PROBE_PAIRED_SEED_MISMATCH/);

  // FM_10: Timing residual double-counting / hold mismatch rejected.
  assert.throws(() => computeTimingResiduals({ warmupMs: 0, measurementMs: 1000 }, [{
    id: 0, scheduledMs: 0, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 0, serviceStartMs: 0, serviceEndMs: 20,
    stubStartMs: 20, stubEndMs: 25, appReleaseMs: 26, // 1 ms unaccounted!
    terminalMs: 26, outcome: 'SUCCESS',
  }]), /HOLD_ACCOUNTING_MISMATCH/);
});

test('9. Codex review remediation regressions (CR_01–CR_07)', () => {
  const design = loadAndVerifyDesign(ROOT);

  // CR_01: Concurrent records forbidden (sequential concurrency === 1).
  let now = 0;
  let bytes = 0;
  const artifacts = new Map();
  const store1 = { getTotalBytes: () => bytes, getPersistedArtifact: id => artifacts.get(id) ?? null };
  const ctrl = createBudgetController({
    design,
    clock: { nowMs: () => now },
    store: store1,
    authorization: design.authorization,
    dryRunSynthetic: true,
  });
  ctrl.admitNextPrediction('r1');
  assert.throws(() => ctrl.admitNextPrediction('r2'), /CONCURRENCY_LIMIT_EXCEEDED/);
  const r1Hash = 'b'.repeat(64);
  bytes += 100;
  artifacts.set('r1', { recordId: 'r1', recordHash: r1Hash, byteLength: 100, metadataBytes: 0 });
  ctrl.recordOutcome('r1', { status: 'SUCCESS', bytesWritten: 100, recordHash: r1Hash });

  // CR_02: Backward clock step rejected even when still >= invocationStartedMs.
  now = 200_000;
  ctrl.startNewBatch('b1');
  now = 150_000;
  assert.throws(() => ctrl.startNewBatch('b2'), /CLOCK_REGRESSION/);

  // CR_03: Finalizing checkpoint beyond 300,000 ms rejected.
  now = 300_001;
  assert.throws(() => ctrl.finalizeCheckpoint(), /INVOCATION_WALL_BUDGET_EXCEEDED/);

  // CR_04: Continuation from 60-MiB checkpoint with 0-byte store rejected.
  let now2 = 0;
  let bytes2 = 60 * 1024 * 1024;
  const ctrlA = createBudgetController({
    design,
    clock: { nowMs: () => now2 },
    store: { getTotalBytes: () => bytes2, getPersistedArtifact: () => null },
    authorization: design.authorization,
    dryRunSynthetic: true,
  });
  const cp60 = ctrlA.finalizeCheckpoint();
  assert.equal(cp60.totalBytesUsed, 60 * 1024 * 1024);
  assert.throws(() => createBudgetController({
    design,
    clock: { nowMs: () => now2 },
    store: { getTotalBytes: () => 0, getPersistedArtifact: () => null },
    authorization: design.authorization,
    slotIndex: 2,
    priorCheckpoint: cp60,
    dryRunSynthetic: true,
  }), /STORE_BYTES_REGRESSION/);

  // CR_05: Prediction metrics contradicting raw result OR seed mismatch rejected.
  const synthAdapter = {
    adaptRegionalScenarioV2: s => ({ input: { adaptedFrom: hash(s), seed: s.runOptions.seed } }),
    estimateRegionalEventsV2: () => ({ estimatedEvents: 10 }),
  };
  const synthVerifier = { syntheticTestAdapter: synthAdapter, allowSyntheticAdapterForTestOnly: true };
  const validScenario = { runOptions: { seed: 314159 }, workload: { durationSeconds: 100 } };
  const validRaw = {
    summary: {
      offeredRequests: 1000,
      successfulRequests: 1000,
      failedRequests: 0,
      unresolvedRequests: 0,
      errorRateRatio: 0,
      latency: { p50Ms: 25, p95Ms: 40 },
    },
  };
  const validMetrics = {
    offered: 1000,
    successes: 1000,
    failures: 0,
    unresolved: 0,
    throughputRps: 10,
    errorRate: 0,
    p50Ms: 25,
    p95Ms: 40,
  };
  const baseCtx = {
    origin: 'DIAGNOSTIC_OFFLINE_DERIVATION',
    roleKey: 'V|0.50|D|314159|V-L32-B0',
    family: 'V',
    rho: '0.50',
    candidate: 'D',
    seed: 314159,
    rateAnchorFitHash: '1'.repeat(64),
    profileId: 'V-L32-B0',
    profileKind: 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE',
    profileDerivationHash: '2'.repeat(64),
    scenario: validScenario,
    scenarioHash: hash(validScenario),
    inputHash: hash(synthAdapter.adaptRegionalScenarioV2(validScenario).input),
    sourceDependencies: { v2: 'fake-test' },
    physicalExecuted: false,
  };
  const validRec = makeFollowupRecord(baseCtx, { status: 'SUCCESS', rawResult: validRaw, metrics: validMetrics }, synthVerifier);
  assert.equal(validateFollowupRecord(validRec, baseCtx, synthVerifier), true);
  assert.throws(
    () => makeFollowupRecord(baseCtx, { status: 'SUCCESS', rawResult: validRaw, metrics: { ...validMetrics, p95Ms: 999 } }, synthVerifier),
    /RAW_METRIC_MISMATCH/
  );
  assert.throws(
    () => makeFollowupRecord({ ...baseCtx, seed: 271828 }, { status: 'SUCCESS', rawResult: validRaw, metrics: validMetrics }, synthVerifier),
    /SCENARIO_SEED_MISMATCH/
  );

  // CR_06: Resampling rejects unverified capture AND < 1000-sample cohort (256 samples).
  const fitPlan = makePlan('fit/C');
  const fullRows = fitPlan.arrivals.map(a => ({
    ...a,
    dispatchMs: a.scheduledMs,
    serviceStartMs: a.scheduledMs,
    serviceEndMs: a.scheduledMs + 20.1,
    stubStartMs: a.scheduledMs + 20.1,
    stubEndMs: a.scheduledMs + 25.15,
    appReleaseMs: a.scheduledMs + 25.15,
    terminalMs: a.scheduledMs + 25.15,
    outcome: 'SUCCESS',
  }));
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: { phase: 'fit', family: 'C', planHash: fitPlan.planHash, failures: [], rows: fullRows, captureHash: 'd'.repeat(64) },
    fitPlan,
    family: 'C',
    design,
    allowSyntheticFixtureForTestOnly: true,
  }), /UNVERIFIED_FIT_CAPTURE/);

  // Only 256 rows inside measurement window [20000, 260000); rest pushed into warmup.
  const only256Rows = fullRows.map((r, i) => ({
    ...r,
    serviceStartMs: i < 256 ? 20000 + i * 50 : 100 + i,
  }));
  const cap256Body = { phase: 'fit', family: 'C', planHash: fitPlan.planHash, failures: [], rows: only256Rows };
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: { ...cap256Body, captureHash: hash(cap256Body) },
    fitPlan,
    family: 'C',
    design,
    allowSyntheticFixtureForTestOnly: true,
  }), /FIT_SAMPLE_FLOOR/);

  // CR_07: Paired-probe rows marked SUCCESS but missing service timestamps return INCONCLUSIVE.
  const missingTsRows = Array.from({ length: 4 }, (_, i) => ({
    id: i, scheduledMs: i * 50, targetMs: 20, stubTargetMs: 5,
    dispatchMs: null, serviceStartMs: null, serviceEndMs: null,
    stubStartMs: null, stubEndMs: null, appReleaseMs: null,
    terminalMs: null, outcome: 'SUCCESS',
  }));
  const probeMissing = evaluatePairedProbeCohorts([
    { id: 'drift-01-C', position: 'early', rows: missingTsRows },
    { id: 'drift-04-C', position: 'middle', rows: missingTsRows },
  ]);
  assert.equal(probeMissing.status, 'INCONCLUSIVE');
  assert.equal(probeMissing.droppedPairsSilently, false);
  assert.ok(probeMissing.mismatches.every(m => m.reason === 'INCOMPLETE_SERVICE_TIMESTAMPS'));
});

test('10. Pass 3 contract corrections: persisted bytes, independent inputHash, frozen fit identity (CR3_01–CR3_08)', () => {
  const design = loadAndVerifyDesign(ROOT);
  const fitC = readJson(path.join(RUN_DIR, 'fit-C.json'));
  const fitV = readJson(path.join(RUN_DIR, 'fit-V.json'));
  const binding = createBinding();
  const v2Schema = binding.load('v2/scenario-v2.ts');

  // CR3_01: Exact Gap 1 counterexample — 0-byte store rejects completion and blocks retry.
  const zeroStore = { getTotalBytes: () => 0, getPersistedArtifact: () => null };
  const c1 = createBudgetController({
    design,
    clock: { nowMs: () => 0 },
    store: zeroStore,
    authorization: design.authorization,
    dryRunSynthetic: true,
  });
  c1.admitNextPrediction('r1');
  assert.throws(
    () => c1.recordOutcome('r1', { status: 'SUCCESS', bytesWritten: 1048576, recordHash: 'c'.repeat(64) }),
    /PERSISTENCE_UNVERIFIED/
  );
  // Must NOT be marked completed, must NOT be retryable, and MUST be in abortedIds.
  assert.throws(() => c1.admitNextPrediction('r1'), /RETRY_NOT_ALLOWED:r1/);
  const cpAborted = c1.finalizeCheckpoint();
  assert.deepEqual(cpAborted.completedIds, []);
  assert.deepEqual(cpAborted.failedIds, []);
  assert.deepEqual(cpAborted.abortedIds, ['r1']);
  assert.equal(cpAborted.totalBytesUsed, 0);

  // CR3_02: Partial write, metadata byte accounting, hash/byte mismatch, and continuation verification.
  let bStore = 0;
  const artMap = new Map();
  const store2 = { getTotalBytes: () => bStore, getPersistedArtifact: id => artMap.get(id) ?? null };
  const c2 = createBudgetController({
    design,
    clock: { nowMs: () => 100 },
    store: store2,
    authorization: design.authorization,
    dryRunSynthetic: true,
  });
  // Partial growth: artifact exists with 1000 + 128 bytes, but store only grew by 500.
  c2.admitNextPrediction('r-partial');
  const hPartial = 'd'.repeat(64);
  bStore += 500;
  artMap.set('r-partial', { recordId: 'r-partial', recordHash: hPartial, byteLength: 1000, metadataBytes: 128 });
  assert.throws(
    () => c2.recordOutcome('r-partial', { status: 'SUCCESS', bytesWritten: 1000, metadataBytesWritten: 128, recordHash: hPartial }),
    /PERSISTED_BYTES_MISMATCH/
  );
  assert.throws(() => c2.admitNextPrediction('r-partial'), /RETRY_NOT_ALLOWED:r-partial/);

  // Hash mismatch rejected & aborted.
  c2.admitNextPrediction('r-badhash');
  artMap.set('r-badhash', { recordId: 'r-badhash', recordHash: 'e'.repeat(64), byteLength: 200, metadataBytes: 0 });
  bStore += 200;
  assert.throws(
    () => c2.recordOutcome('r-badhash', { status: 'SUCCESS', bytesWritten: 200, recordHash: 'f'.repeat(64) }),
    /ARTIFACT_HASH_MISMATCH/
  );

  // Declared bytes mismatch rejected & aborted.
  c2.admitNextPrediction('r-badbytes');
  artMap.set('r-badbytes', { recordId: 'r-badbytes', recordHash: '1'.repeat(64), byteLength: 300, metadataBytes: 0 });
  bStore += 300;
  assert.throws(
    () => c2.recordOutcome('r-badbytes', { status: 'SUCCESS', bytesWritten: 500, recordHash: '1'.repeat(64) }),
    /DECLARED_BYTES_MISMATCH/
  );

  // Valid write with explicit metadata bytes succeeds & reconciles at checkpoint and continuation.
  c2.admitNextPrediction('r-ok');
  const hOk = '2'.repeat(64);
  artMap.set('r-ok', { recordId: 'r-ok', recordHash: hOk, byteLength: 1000, metadataBytes: 128 });
  bStore += 1128;
  const okOut = c2.recordOutcome('r-ok', { status: 'SUCCESS', bytesWritten: 1000, metadataBytesWritten: 128, recordHash: hOk });
  assert.equal(okOut.status, 'SUCCESS');
  assert.equal(okOut.metadataBytesWritten, 128);
  const cpOk = c2.finalizeCheckpoint();
  assert.deepEqual(cpOk.completedIds, ['r-ok']);
  assert.deepEqual(cpOk.abortedIds, ['r-badbytes', 'r-badhash', 'r-partial']);
  assert.equal(cpOk.persistedArtifacts['r-ok'].metadataBytes, 128);

  // Missing artifact at continuation rejected.
  const tamperedStore = { getTotalBytes: () => bStore, getPersistedArtifact: () => null };
  assert.throws(() => createBudgetController({
    design, clock: { nowMs: () => 200 }, store: tamperedStore, authorization: design.authorization, slotIndex: 2, priorCheckpoint: cpOk, dryRunSynthetic: true,
  }), /CONTINUATION_ARTIFACT_MISSING_OR_MISMATCH/);

  // Post-outcome disappearance caught at finalizeCheckpoint.
  artMap.delete('r-ok');
  assert.throws(() => c2.finalizeCheckpoint(), /CHECKPOINT_ARTIFACT_UNVERIFIED/);

  // CR3_03: Exact Gap 2 counterexample — valid public V2 scenario with substituted 64-hex inputHash rejected.
  const anchorV = design.fixedExposures.familyLoadAnchors.find(a => a.family === 'V' && a.rho === '0.50');
  const builtV = buildDiagnosticScenario({
    anchor: anchorV,
    rateAnchorFit: fitV,
    profile: { kind: 'FROZEN_POINT_FIT', profileId: 'FROZEN_R2_POINT_FIT', family: 'V', diagnosticOnly: false, isPhysicalFit: true, fit: fitV },
    candidate: 'D',
    seed: 314159,
    v2Schema,
  });
  const rawV = { summary: { offeredRequests: 100, successfulRequests: 100, failedRequests: 0, unresolvedRequests: 0, errorRateRatio: 0, latency: { p50Ms: 25, p95Ms: 40 } } };
  const metricsV = { offered: 100, successes: 100, failures: 0, unresolved: 0, throughputRps: 100 / builtV.scenario.workload.durationSeconds, errorRate: 0, p50Ms: 25, p95Ms: 40 };
  const validRealCtx = {
    origin: 'DIAGNOSTIC_OFFLINE_DERIVATION',
    roleKey: 'V|0.50|D|314159|FROZEN_R2_POINT_FIT',
    family: 'V', rho: '0.50', candidate: 'D', seed: 314159,
    rateAnchorFitHash: fitV.fitHash,
    profileId: 'FROZEN_R2_POINT_FIT',
    profileKind: 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE',
    profileDerivationHash: 'b'.repeat(64),
    scenario: builtV.scenario,
    scenarioHash: builtV.scenarioHash,
    inputHash: builtV.inputHash,
    sourceDependencies: { bindingIdentity: binding.identity },
    physicalExecuted: false,
  };
  const substitutedCtx = { ...validRealCtx, inputHash: 'a'.repeat(64) };
  assert.throws(
    () => makeFollowupRecord(substitutedCtx, { status: 'SUCCESS', rawResult: rawV, metrics: metricsV }, { binding }),
    /ADAPTED_INPUT_HASH_MISMATCH/
  );
  // Even a forged record hash with substituted inputHash is rejected by validateFollowupRecord.
  const forgedBody = {
    format: 'RL_SV_FOLLOWUP_RECORD_R1', version: 'RL-SV-FOLLOWUP-1', status: 'SUCCESS',
    origin: substitutedCtx.origin, roleKey: substitutedCtx.roleKey, family: 'V', rho: '0.50', candidate: 'D', seed: 314159,
    rateAnchorFitHash: fitV.fitHash, profileId: 'FROZEN_R2_POINT_FIT', profileKind: substitutedCtx.profileKind,
    profileDerivationHash: substitutedCtx.profileDerivationHash, scenario: builtV.scenario, scenarioHash: builtV.scenarioHash,
    inputHash: substitutedCtx.inputHash, inputVerificationMode: 'PUBLIC_V2_PINNED_BINDING',
    sourceDependencies: substitutedCtx.sourceDependencies, metrics: metricsV, rawResult: rawV, errorCode: null,
    acceptance: false, releaseAccepted: false, productionCalibrated: false, physicalExecuted: false,
  };
  assert.throws(
    () => validateFollowupRecord({ ...forgedBody, recordHash: hash(forgedBody) }, substitutedCtx, { binding }),
    /ADAPTED_INPUT_HASH_MISMATCH/
  );

  // CR3_04: Missing verifier, unauthorized synthetic adapter, binding identity mismatch, and valid real binding path.
  assert.throws(
    () => makeFollowupRecord(validRealCtx, { status: 'SUCCESS', rawResult: rawV, metrics: metricsV }),
    /INPUT_VERIFIER_REQUIRED/
  );
  assert.throws(
    () => makeFollowupRecord(validRealCtx, { status: 'SUCCESS', rawResult: rawV, metrics: metricsV }, { syntheticTestAdapter: v2Schema }),
    /SYNTHETIC_ADAPTER_FORBIDDEN/
  );
  assert.throws(
    () => makeFollowupRecord(
      { ...validRealCtx, sourceDependencies: { bindingIdentity: { tampered: true } } },
      { status: 'SUCCESS', rawResult: rawV, metrics: metricsV },
      { binding }
    ),
    /BINDING_IDENTITY_MISMATCH/
  );
  const realVerifiedRec = makeFollowupRecord(validRealCtx, { status: 'SUCCESS', rawResult: rawV, metrics: metricsV }, { binding });
  assert.equal(realVerifiedRec.inputVerificationMode, 'PUBLIC_V2_PINNED_BINDING');
  assert.equal(validateFollowupRecord(realVerifiedRec, validRealCtx, { binding }), true);

  // CR3_05: Exact Gap 3 counterexample — self-hashed synthetic capture rejected on default real-data path.
  const fitPlanC = makePlan('fit/C');
  const synthRows = fitPlanC.arrivals.map(a => ({
    ...a,
    dispatchMs: a.scheduledMs, serviceStartMs: a.scheduledMs,
    serviceEndMs: a.scheduledMs + 20.1, stubStartMs: a.scheduledMs + 20.1,
    stubEndMs: a.scheduledMs + 25.15, appReleaseMs: a.scheduledMs + 25.15,
    terminalMs: a.scheduledMs + 25.15, outcome: 'SUCCESS',
  }));
  const synthCapBody = { phase: 'fit', family: 'C', captureMode: 'SYNTHETIC', physicalExecuted: false, planHash: fitPlanC.planHash, failures: [], rows: synthRows };
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: { ...synthCapBody, captureHash: hash(synthCapBody) },
    fitPlan: fitPlanC,
    family: 'C',
    design,
  }), /SYNTHETIC_FIT_CAPTURE_REJECTED/);

  // CR3_06: Capture spoofing PHYSICAL flags with non-frozen plan/capture/samples or heldout phase rejected.
  const spoofCapBody = {
    phase: 'fit', family: 'C',
    captureMode: 'PHYSICAL', physicalExecuted: true, physicalProvenanceVerified: true, provenance: 'PHYSICAL_V6_CAMPAIGN',
    planHash: fitPlanC.planHash, failures: [], rows: synthRows,
  };
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: { ...spoofCapBody, captureHash: hash(spoofCapBody) },
    fitPlan: fitPlanC,
    family: 'C',
    design,
  }), /FROZEN_FIT_PLAN_MISMATCH|FROZEN_FIT_CAPTURE_MISMATCH/);

  const realPlanFileC = readJson(path.join(RUN_DIR, 'fit_C/plan.json'));
  const realColC = readJson(path.join(RUN_DIR, 'fit_C/collection.json'));
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: { ...realColC, phase: 'heldout' },
    fitPlan: realPlanFileC.plan,
    family: 'C',
    design,
  }), /HELDOUT_CONTAMINATION/);

  // Altered single sample inside real collection rejected (self-rehashed).
  const alteredCol = structuredClone(realColC);
  alteredCol.rows[100].serviceEndMs += 0.5;
  delete alteredCol.captureHash;
  alteredCol.captureHash = hash(alteredCol);
  assert.throws(() => deriveBootstrapProfiles({
    fitCapture: alteredCol,
    fitPlan: realPlanFileC.plan,
    family: 'C',
    design,
    frozenFit: fitC,
  }), /FROZEN_FIT_CAPTURE_MISMATCH/);

  // CR3_07: Synthetic test-only bootstrap profile rejected by buildDiagnosticScenario without explicit test-only flag.
  const synthProfiles = deriveBootstrapProfiles({
    fitCapture: { ...synthCapBody, captureHash: hash(synthCapBody) },
    fitPlan: fitPlanC,
    family: 'C',
    design,
    allowSyntheticFixtureForTestOnly: true,
  });
  assert.equal(synthProfiles[0].sourceVerificationMode, 'SYNTHETIC_TEST_FIXTURE_ONLY');
  assert.equal(synthProfiles[0].verifiedFrozenPhysicalInput, false);
  assert.equal(synthProfiles[0].frozenFitHash, null);
  const anchorC = design.fixedExposures.familyLoadAnchors.find(a => a.family === 'C' && a.rho === '0.50');
  assert.throws(() => buildDiagnosticScenario({
    anchor: anchorC, rateAnchorFit: fitC, profile: synthProfiles[0], candidate: 'M', seed: 314159, v2Schema,
  }), /SYNTHETIC_PROFILE_FORBIDDEN/);
  const allowedSynthBuilt = buildDiagnosticScenario({
    anchor: anchorC, rateAnchorFit: fitC, profile: synthProfiles[0], candidate: 'M', seed: 314159, v2Schema,
    allowSyntheticProfileForTestOnly: true,
  });
  assert.match(allowedSynthBuilt.inputHash, /^[a-f0-9]{64}$/);

  // CR3_08: Real frozen physical fit-C.json + fit_C/collection.json passes default real-data path (ZERO simulations).
  const realProfilesC = deriveBootstrapProfiles({
    fitCapture: realColC,
    fitPlan: realPlanFileC.plan,
    family: 'C',
    design,
    frozenFit: fitC,
  });
  assert.equal(realProfilesC.length, 16);
  assert.ok(realProfilesC.every(p =>
    p.status === 'OK' &&
    p.sourceVerificationMode === 'FROZEN_PHYSICAL_FIT_PINNED' &&
    p.verifiedFrozenPhysicalInput === true &&
    p.frozenFitHash === FROZEN_FIT_PINS.C.fitHash &&
    p.sampleCount === 1172
  ));
  const realBuiltC = buildDiagnosticScenario({
    anchor: anchorC, rateAnchorFit: fitC, profile: realProfilesC[0], candidate: 'M', seed: 314159, v2Schema,
  });
  assert.match(realBuiltC.inputHash, /^[a-f0-9]{64}$/);
});
