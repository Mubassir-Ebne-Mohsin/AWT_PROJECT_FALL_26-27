import { validatePlan } from '../service-variability-r2/contract.mjs';
import { rng, circularIndices, cohort, timingVectors } from '../service-variability-diagnostics-r1/uncertainty.mjs';
import { metricsFromRaw } from '../service-variability-diagnostics-r1/retention.mjs';
import { RULES, VERSION, check, freeze, hash, deriveSeed } from './contract.mjs';
import { isValidUint32Seed } from './builder.mjs';

export const PROVENANCE_ORIGINS = freeze([
  'OFFLINE_RECONSTRUCTION_NOT_ORIGINAL_CAPTURE',
  'DIAGNOSTIC_OFFLINE_DERIVATION',
  'DIRECT_PHYSICAL_CAPTURE',
]);

export const FROZEN_FIT_PINS = freeze({
  C: {
    fitHash: 'c04a6fe31c20231856a933483905f92fce4654bfb934653892b6a76fa1015ee1',
    sourcePlanHash: 'f05ff833c7a94563f44161aed3b64b890ccaf712bee8cc9789dfb3da9e362a65',
    sourceCaptureHash: '193301f71e2150b31fe5aaebaa2e29f0d816e4b298a17e878fe738c14e5ad8b5',
    samplesHash: '01dce5279da530b2c5002fb8c333e381c515b24edf99fb0317dbef4bb07c6079',
    stubSamplesHash: 'a5da04e20bfc9883ad3aae548751c2d57af04fce76d31640da107b364ab8bac4',
    sampleCount: 1172,
  },
  V: {
    fitHash: '0e546211b28a8ce545a39f0ad20f24cd182d9255e0a8556b8a1d95e4a91eec7f',
    sourcePlanHash: '12b40cb408c0f04c7d8f0e0c902a9f4c52df3b9d5e26b2c81a2728c673aa406e',
    sourceCaptureHash: 'c3a8aec5a670645110be078d67e00683f1923aeee13a7d6735e1994981148b5b',
    samplesHash: '602443c9d80646d4dc19d23b14aed4cc22a29feae760287bca42206d07059a9c',
    stubSamplesHash: 'afcef586109e23de1132cf789637f72686c453f5e56fd75f840141ebc43b9fc8',
    sampleCount: 1217,
  },
});

const HEX64 = /^[a-f0-9]{64}$/;

/**
 * Derives fitting-only paired (app, stub, hold) circular block resamples matching design.json.
 * Default real-data path is strictly bound to FROZEN_FIT_PINS (C/V approved physical fits).
 * Synthetic test fixtures require explicit allowSyntheticFixtureForTestOnly: true and are
 * permanently tagged SYNTHETIC_TEST_FIXTURE_ONLY (verifiedFrozenPhysicalInput: false).
 * Rejects held-out captures. Never clamps, redraws, or lowers minimumNominalBlocks (8).
 */
export function deriveBootstrapProfiles({
  fitCapture,
  fitPlan,
  family,
  design,
  frozenFit = null,
  allowSyntheticFixtureForTestOnly = false,
}) {
  const isSyntheticTestFixture = allowSyntheticFixtureForTestOnly === true;
  const plan = validatePlan(fitPlan);
  check(plan.phase === 'fit' && fitCapture?.phase === 'fit', 'HELDOUT_CONTAMINATION');
  check(plan.family === family && fitCapture.family === family, 'FIT_FAMILY_MISMATCH');
  check(Array.isArray(fitCapture.rows) && fitCapture.rows.length > 0, 'FIT_CAPTURE_ROWS_REQUIRED');
  check(HEX64.test(fitCapture.captureHash), 'FIT_CAPTURE_HASH_INVALID');
  check(fitCapture.planHash === plan.planHash, 'FIT_PLAN_HASH_MISMATCH');
  check(Array.isArray(fitCapture.failures) && fitCapture.failures.length === 0, 'INVALID_FIT_CAPTURE');
  check(fitCapture.rows.length === plan.arrivals.length, 'FIT_ROOT_COUNT_MISMATCH');
  const { captureHash, ...captureBody } = fitCapture;
  check(hash(captureBody) === captureHash, 'UNVERIFIED_FIT_CAPTURE');

  let pin = null;
  if (!isSyntheticTestFixture) {
    pin = FROZEN_FIT_PINS[family];
    check(Boolean(pin), 'FROZEN_FIT_PIN_MISSING');
    check(
      fitCapture.captureMode === 'PHYSICAL' &&
      fitCapture.physicalExecuted === true &&
      fitCapture.physicalProvenanceVerified === true &&
      fitCapture.provenance === 'PHYSICAL_V6_CAMPAIGN',
      'SYNTHETIC_FIT_CAPTURE_REJECTED'
    );
    check(plan.planHash === pin.sourcePlanHash, 'FROZEN_FIT_PLAN_MISMATCH');
    check(fitCapture.captureHash === pin.sourceCaptureHash, 'FROZEN_FIT_CAPTURE_MISMATCH');
    const familyAnchors = design?.fixedExposures?.familyLoadAnchors?.filter(a => a.family === family) ?? [];
    check(
      familyAnchors.length > 0 && familyAnchors.every(a => a.rateAnchorFitHash === pin.fitHash),
      'DESIGN_FIT_ANCHOR_MISMATCH'
    );
    if (frozenFit != null) {
      check(
        frozenFit.fitHash === pin.fitHash &&
        frozenFit.sourceCaptureHash === pin.sourceCaptureHash &&
        frozenFit.sourcePlanHash === pin.sourcePlanHash,
        'FROZEN_FIT_MISMATCH'
      );
    }
  }

  const minBlocks = design.fixedExposures.minimumNominalBlocks;
  check(minBlocks === 8, 'MIN_BLOCKS_POLICY_CHANGED');

  const eligible = cohort(plan, fitCapture.rows, true);
  check(eligible.length >= RULES.minSuccesses, 'FIT_SAMPLE_FLOOR');
  check(
    eligible.every(r =>
      r.outcome === 'SUCCESS' &&
      Number.isFinite(r.serviceStartMs) &&
      Number.isFinite(r.serviceEndMs) &&
      Number.isFinite(r.stubStartMs) &&
      Number.isFinite(r.stubEndMs) &&
      Number.isFinite(r.appReleaseMs)
    ),
    'INCOMPLETE_FIT_SERVICE'
  );
  const vec = timingVectors(eligible);
  const n = vec.app.length;
  check(vec.stub.length === n && vec.hold.length === n, 'PAIRED_FIT_LENGTH_MISMATCH');

  const sourceSamplesHash = hash(vec.app);
  const sourceStubSamplesHash = hash(vec.stub);
  if (!isSyntheticTestFixture) {
    check(n === pin.sampleCount, 'FROZEN_FIT_COUNT_MISMATCH');
    check(sourceSamplesHash === pin.samplesHash, 'FROZEN_FIT_SAMPLES_MISMATCH');
    check(sourceStubSamplesHash === pin.stubSamplesHash, 'FROZEN_FIT_STUB_SAMPLES_MISMATCH');
  }

  const sourceVerificationMode = isSyntheticTestFixture ? 'SYNTHETIC_TEST_FIXTURE_ONLY' : 'FROZEN_PHYSICAL_FIT_PINNED';
  const verifiedFrozenPhysicalInput = !isSyntheticTestFixture;
  const frozenFitHash = isSyntheticTestFixture ? null : pin.fitHash;

  const specs = design.fixedExposures.bootstrapProfiles.filter(p => p.family === family);
  check(specs.length === 16, 'BOOTSTRAP_SPEC_COUNT_INVALID');

  const results = [];
  for (const spec of specs) {
    check(spec.trainingSource === `fit/${family}` && spec.diagnosticOnly === true, 'HELDOUT_CONTAMINATION');
    const nominalBlocks = Math.floor(n / spec.blockRoots);
    if (nominalBlocks < minBlocks) {
      results.push({
        status: 'INSUFFICIENT_BLOCKS',
        profileId: spec.id,
        family,
        blockRoots: spec.blockRoots,
        draw: spec.draw,
        resampleSeed: spec.seed,
        nominalBlocks,
        minBlocksRequired: minBlocks,
        trainingSource: spec.trainingSource,
        sourceVerificationMode,
        verifiedFrozenPhysicalInput,
        frozenFitHash,
        diagnosticOnly: true,
        isPhysicalFit: false,
      });
      continue;
    }

    try {
      const next = rng(spec.seed);
      let sumApp = 0, sumApp2 = 0, sumStub = 0, sumStub2 = 0, sumHold = 0;
      let validCount = 0;
      circularIndices(n, spec.blockRoots, next, idx => {
        const a = vec.app[idx];
        const st = vec.stub[idx];
        const hd = vec.hold[idx];
        check(Number.isFinite(a) && a > 0 && Number.isFinite(st) && st > 0 && Number.isFinite(hd) && hd > 0, 'INVALID_FIT_SAMPLE');
        sumApp += a;
        sumApp2 += a * a;
        sumStub += st;
        sumStub2 += st * st;
        sumHold += hd;
        validCount++;
      });
      check(validCount === n, 'RESAMPLE_COUNT_MISMATCH');
      const meanMs = sumApp / n;
      const sdMs = Math.sqrt(Math.max(0, (sumApp2 - (sumApp * sumApp) / n) / (n - 1)));
      const cv = sdMs / meanMs;
      const stubMeanMs = sumStub / n;
      const stubSdMs = Math.sqrt(Math.max(0, (sumStub2 - (sumStub * sumStub) / n) / (n - 1)));
      const stubCv = stubSdMs / stubMeanMs;
      const totalMeanMs = meanMs + stubMeanMs;
      const observedHoldMeanMs = sumHold / n;
      check(Number.isFinite(cv) && Number.isFinite(stubCv) && Number.isFinite(totalMeanMs), 'NONFINITE_DERIVED_PROFILE');

      const body = {
        kind: 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE',
        profileId: spec.id,
        family,
        blockRoots: spec.blockRoots,
        draw: spec.draw,
        resampleSeed: spec.seed,
        trainingSource: spec.trainingSource,
        sourceVerificationMode,
        verifiedFrozenPhysicalInput,
        frozenFitHash,
        sourceCaptureHash: fitCapture.captureHash,
        sourceSamplesHash,
        sourceStubSamplesHash,
        sampleCount: n,
        meanMs,
        sdMs,
        cv,
        stubMeanMs,
        stubSdMs,
        stubCv,
        totalMeanMs,
        observedHoldMeanMs,
        diagnosticOnly: true,
        isPhysicalFit: false,
      };
      results.push({ status: 'OK', ...body, profileDerivationHash: hash(body) });
    } catch (error) {
      // Never clamp or redraw; retain failed draw explicitly.
      results.push({
        status: 'ERROR',
        profileId: spec.id,
        family,
        blockRoots: spec.blockRoots,
        draw: spec.draw,
        resampleSeed: spec.seed,
        trainingSource: spec.trainingSource,
        sourceVerificationMode,
        verifiedFrozenPhysicalInput,
        frozenFitHash,
        sourceCaptureHash: fitCapture.captureHash,
        errorCode: typeof error?.message === 'string' ? error.message.slice(0, 120) : 'BOOTSTRAP_DRAW_FAILED',
        diagnosticOnly: true,
        isPhysicalFit: false,
      });
    }
  }
  return freeze(results);
}

/**
 * Validates and materializes the exact 912-record plan (144 nominal + 768 joint)
 * across 19 logical batches of 48 matching design.json without executing any prediction.
 */
export function buildFollowupPlan(design) {
  const { legacy, freshNominal, joint } = design.seeds;
  check(legacy.length === 3 && freshNominal.length === 9 && joint.length === 4, 'SEED_PANEL_COUNTS_INVALID');

  // Check zero and cross-namespace collisions across all seeds including 32 bootstrap profile seeds.
  const allSeeds = [...legacy, ...freshNominal, ...joint, ...design.fixedExposures.bootstrapProfiles.map(p => p.seed)];
  check(allSeeds.every(isValidUint32Seed), 'SEED_DOMAIN_INVALID');
  check(new Set(allSeeds).size === allSeeds.length, 'SEED_COLLISION');

  // Verify freshNominal and joint match documented derivation.
  for (let i = 0; i < freshNominal.length; i++) {
    check(freshNominal[i] === deriveSeed(`nominal/${i}`), `NOMINAL_SEED_DERIVATION_MISMATCH:${i}`);
  }
  for (let i = 0; i < joint.length; i++) {
    check(joint[i] === deriveSeed(`joint-prediction/${i}`), `JOINT_SEED_DERIVATION_MISMATCH:${i}`);
  }

  const nominalSeeds = [...legacy, ...freshNominal];
  const batches = design.offline.batches;
  check(Array.isArray(batches) && batches.length === 19, 'BATCH_COUNT_INVALID');

  const seenRoles = new Set();
  const nominalEntries = [];
  const jointEntries = [];
  const validatedBatches = [];

  for (const batch of batches) {
    check(Array.isArray(batch.entries) && batch.entries.length === 48, 'BATCH_ENTRY_COUNT_INVALID');
    check(batch.records === batch.entries.length, 'BATCH_RECORDS_MISMATCH');
    check(hash(batch.entries) === batch.workHash, `BATCH_WORK_HASH_MISMATCH:${batch.id}`);

    const batchIds = [];
    for (const entry of batch.entries) {
      const roleKey = `${entry.family}|${entry.rho}|${entry.candidate}|${entry.seed}|${entry.profile}`;
      check(!seenRoles.has(roleKey), `DUPLICATE_ROLE_RECORD:${roleKey}`);
      seenRoles.add(roleKey);
      batchIds.push(roleKey);

      if (batch.phase === 'nominal') {
        check(entry.profile === 'FROZEN_R2_POINT_FIT' && nominalSeeds.includes(entry.seed), 'NOMINAL_ENTRY_INVALID');
        nominalEntries.push(entry);
      } else if (batch.phase === 'joint') {
        check(entry.profile !== 'FROZEN_R2_POINT_FIT' && joint.includes(entry.seed), 'JOINT_ENTRY_INVALID');
        jointEntries.push(entry);
      } else {
        throw new Error('BATCH_PHASE_INVALID:' + batch.phase);
      }
    }
    validatedBatches.push({ id: batch.id, phase: batch.phase, workHash: batch.workHash, roleIds: batchIds });
  }

  check(nominalEntries.length === 144, 'NOMINAL_COUNT_INVALID');
  check(jointEntries.length === 768, 'JOINT_COUNT_INVALID');
  check(seenRoles.size === 912, 'TOTAL_ROLE_COUNT_INVALID');

  return freeze({
    version: VERSION,
    nominalRecords: nominalEntries.length,
    jointRecords: jointEntries.length,
    totalRecords: seenRoles.size,
    logicalBatches: validatedBatches.length,
    batches: validatedBatches,
    planHash: hash({ nominal: nominalEntries.length, joint: jointEntries.length, batchHashes: validatedBatches.map(b => b.workHash) }),
    executed: false,
  });
}

/**
 * Groups identical built scenarios (e.g., constant-family C/M vs C/D controls) so
 * correlated duplicates are never counted as independent experiments.
 */
export function groupDuplicateScenarios(entries) {
  check(Array.isArray(entries), 'SCENARIO_ENTRIES_REQUIRED');
  const groups = new Map();
  for (const e of entries) {
    check(HEX64.test(e.scenarioHash) && HEX64.test(e.inputHash) && isValidUint32Seed(e.seed), 'SCENARIO_GROUP_ENTRY_INVALID');
    const key = hash({ scenarioHash: e.scenarioHash, inputHash: e.inputHash, seed: e.seed });
    if (!groups.has(key)) {
      groups.set(key, { groupKey: key, scenarioHash: e.scenarioHash, inputHash: e.inputHash, seed: e.seed, roleKeys: [] });
    }
    groups.get(key).roleKeys.push(e.roleKey);
  }
  const list = [...groups.values()];
  return freeze({
    totalRoleRecords: entries.length,
    distinctScenarioCount: list.length,
    duplicateGroupCount: list.filter(g => g.roleKeys.length > 1).length,
    groups: list,
  });
}

export function verifyAdaptedInputProvenance(context, verifier) {
  check(verifier && typeof verifier === 'object', 'INPUT_VERIFIER_REQUIRED');

  if (verifier.binding != null) {
    const binding = verifier.binding;
    check(typeof binding.verify === 'function' && typeof binding.load === 'function', 'BINDING_INTERFACE_INVALID');
    binding.verify();
    check(
      context.sourceDependencies?.bindingIdentity != null &&
      hash(context.sourceDependencies.bindingIdentity) === hash(binding.identity),
      'BINDING_IDENTITY_MISMATCH'
    );
    const v2Schema = binding.load('v2/scenario-v2.ts');
    const adapted = v2Schema.adaptRegionalScenarioV2(context.scenario);
    const estimate = v2Schema.estimateRegionalEventsV2(adapted.input, context.scenario.runOptions);
    check(estimate.estimatedEvents <= RULES.maxEngineEvents, 'ENGINE_ADMISSION');
    const verifiedInputHash = hash(adapted.input);
    check(verifiedInputHash === context.inputHash, 'ADAPTED_INPUT_HASH_MISMATCH');
    binding.verify();
    return freeze({ inputVerificationMode: 'PUBLIC_V2_PINNED_BINDING', verifiedInputHash });
  }

  if (verifier.syntheticTestAdapter != null) {
    check(verifier.allowSyntheticAdapterForTestOnly === true, 'SYNTHETIC_ADAPTER_FORBIDDEN');
    check(context.origin !== 'DIRECT_PHYSICAL_CAPTURE', 'SYNTHETIC_ADAPTER_FORBIDDEN');
    const adapter = verifier.syntheticTestAdapter;
    check(
      typeof adapter.adaptRegionalScenarioV2 === 'function' &&
      typeof adapter.estimateRegionalEventsV2 === 'function',
      'SYNTHETIC_ADAPTER_INVALID'
    );
    const adapted = adapter.adaptRegionalScenarioV2(context.scenario);
    const estimate = adapter.estimateRegionalEventsV2(adapted.input, context.scenario.runOptions);
    check(estimate.estimatedEvents <= RULES.maxEngineEvents, 'ENGINE_ADMISSION');
    const verifiedInputHash = hash(adapted.input);
    check(verifiedInputHash === context.inputHash, 'ADAPTED_INPUT_HASH_MISMATCH');
    return freeze({ inputVerificationMode: 'SYNTHETIC_TEST_ADAPTER_ONLY', verifiedInputHash });
  }

  throw new Error('INPUT_VERIFIER_REQUIRED');
}

export function makeFollowupRecord(context, outcome, verifier) {
  check(context && typeof context === 'object', 'RECORD_CONTEXT_REQUIRED');
  check(PROVENANCE_ORIGINS.includes(context.origin), 'PROVENANCE_ORIGIN_INVALID');
  check(HEX64.test(context.rateAnchorFitHash) && HEX64.test(context.profileDerivationHash), 'PROVENANCE_HASH_INVALID');
  check(context.scenario && HEX64.test(context.scenarioHash) && hash(context.scenario) === context.scenarioHash, 'SCENARIO_HASH_MISMATCH');
  check(context.scenario?.runOptions?.seed === context.seed, 'SCENARIO_SEED_MISMATCH');
  check(HEX64.test(context.inputHash), 'INPUT_HASH_INVALID');
  check(context.sourceDependencies && typeof context.sourceDependencies === 'object', 'DEPENDENCY_PROVENANCE_REQUIRED');

  if (context.origin === 'DIAGNOSTIC_OFFLINE_DERIVATION') {
    check(context.profileKind === 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE', 'ORIGIN_PROFILE_KIND_MISMATCH');
    check(context.rateAnchorFitHash !== context.profileDerivationHash, 'PROVENANCE_SWAP_DETECTED');
  }
  if (context.origin === 'DIRECT_PHYSICAL_CAPTURE') {
    check(context.physicalExecuted === true, 'DIRECT_CAPTURE_FLAG_INVALID');
  } else {
    check(context.physicalExecuted === false, 'OFFLINE_RECORD_MARKED_PHYSICAL');
  }

  const { inputVerificationMode } = verifyAdaptedInputProvenance(context, verifier);

  const isError = outcome?.status === 'ERROR';
  if (isError) {
    const body = {
      format: 'RL_SV_FOLLOWUP_RECORD_R1',
      version: VERSION,
      status: 'ERROR',
      origin: context.origin,
      roleKey: context.roleKey,
      family: context.family,
      rho: context.rho,
      candidate: context.candidate,
      seed: context.seed,
      rateAnchorFitHash: context.rateAnchorFitHash,
      profileId: context.profileId,
      profileKind: context.profileKind,
      profileDerivationHash: context.profileDerivationHash,
      scenario: context.scenario,
      scenarioHash: context.scenarioHash,
      inputHash: context.inputHash,
      inputVerificationMode,
      sourceDependencies: context.sourceDependencies,
      errorCode: typeof outcome.errorCode === 'string' ? outcome.errorCode.slice(0, 120) : 'PREDICTION_FAILED',
      unverifiedRawResult: outcome.rawResult ?? null,
      acceptance: false,
      releaseAccepted: false,
      productionCalibrated: false,
      physicalExecuted: context.physicalExecuted,
    };
    return freeze({ ...body, recordHash: hash(body) });
  }

  check(outcome?.status === 'SUCCESS' && outcome.rawResult != null && outcome.metrics != null, 'OUTCOME_SCHEMA_INVALID');
  const durationSeconds = context.scenario?.workload?.durationSeconds;
  check(Number.isFinite(durationSeconds) && durationSeconds > 0, 'SCENARIO_DURATION_INVALID');
  const expectedMetrics = metricsFromRaw(outcome.rawResult, durationSeconds * 1000);
  check(hash(outcome.metrics) === hash(expectedMetrics), 'RAW_METRIC_MISMATCH');
  check(
    outcome.metrics.offered === outcome.metrics.successes + outcome.metrics.failures + outcome.metrics.unresolved,
    'PREDICTION_CONSERVATION'
  );
  const body = {
    format: 'RL_SV_FOLLOWUP_RECORD_R1',
    version: VERSION,
    status: 'SUCCESS',
    origin: context.origin,
    roleKey: context.roleKey,
    family: context.family,
    rho: context.rho,
    candidate: context.candidate,
    seed: context.seed,
    rateAnchorFitHash: context.rateAnchorFitHash,
    profileId: context.profileId,
    profileKind: context.profileKind,
    profileDerivationHash: context.profileDerivationHash,
    scenario: context.scenario,
    scenarioHash: context.scenarioHash,
    inputHash: context.inputHash,
    inputVerificationMode,
    sourceDependencies: context.sourceDependencies,
    metrics: outcome.metrics,
    rawResult: outcome.rawResult,
    errorCode: null,
    acceptance: false,
    releaseAccepted: false,
    productionCalibrated: false,
    physicalExecuted: context.physicalExecuted,
  };
  return freeze({ ...body, recordHash: hash(body) });
}

export function validateFollowupRecord(record, context, verifier) {
  check(record && typeof record === 'object', 'RECORD_REQUIRED');
  const { recordHash, ...body } = record;
  check(HEX64.test(recordHash) && hash(body) === recordHash, 'RECORD_HASH_MISMATCH');
  const expected = makeFollowupRecord(
    context,
    record.status === 'ERROR'
      ? { status: 'ERROR', errorCode: record.errorCode, rawResult: record.unverifiedRawResult }
      : { status: 'SUCCESS', rawResult: record.rawResult, metrics: record.metrics },
    verifier
  );
  check(hash(expected) === hash(record), 'RECORD_CONTEXT_MISMATCH');
  return true;
}
