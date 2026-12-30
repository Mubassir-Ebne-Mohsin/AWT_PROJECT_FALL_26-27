import { validateFit } from '../service-variability-r2/contract.mjs';
import { buildScenario as buildLegacyR2Scenario, predict as legacyR2Predict } from '../service-variability-r2/adapter.mjs';
import { RULES, check, freeze, hash } from './contract.mjs';

const VALID_FAMILIES = new Set(['C', 'V']);
const VALID_RHOS = new Set(['0.20', '0.50', '0.80']);
const VALID_CANDIDATES = new Set(['M', 'D']);
const VALID_BLOCK_ROOTS = new Set([32, 128]);
const HEX64 = /^[a-f0-9]{64}$/;

export function isValidUint32Seed(seed) {
  return Number.isInteger(seed) && seed >= 1 && seed <= 4294967295;
}

export function validateRateAnchor(anchor, rateAnchorFit) {
  check(anchor && typeof anchor === 'object', 'RATE_ANCHOR_REQUIRED');
  const fit = validateFit(rateAnchorFit);
  check(VALID_FAMILIES.has(anchor.family) && fit.family === anchor.family, 'RATE_ANCHOR_FAMILY_MISMATCH');
  check(VALID_RHOS.has(anchor.rho), 'RATE_ANCHOR_RHO_INVALID');
  check(anchor.warmupMs === 20000, 'RATE_ANCHOR_WARMUP_INVALID');
  const expectedMeasurementMs = anchor.family === 'C' ? 189000 : 190000;
  check(anchor.measurementMs === expectedMeasurementMs, 'RATE_ANCHOR_MEASUREMENT_INVALID');
  check(anchor.drainMs === 5000, 'RATE_ANCHOR_DRAIN_INVALID');
  check(anchor.deadlineMs === 2000, 'RATE_ANCHOR_DEADLINE_INVALID');
  check(anchor.waitingCapacity === 100, 'RATE_ANCHOR_QUEUE_INVALID');
  check(anchor.rateAnchorFitHash === fit.fitHash, 'RATE_ANCHOR_FIT_HASH_MISMATCH');
  const expectedRateRps = Number(anchor.rho) * 1000 / fit.totalMeanMs;
  check(
    Number.isFinite(anchor.rateRps) && Math.abs(anchor.rateRps - expectedRateRps) <= 1e-12,
    'RATE_ANCHOR_CHANGED'
  );
  return freeze({
    family: anchor.family,
    rho: anchor.rho,
    rateRps: anchor.rateRps,
    warmupMs: anchor.warmupMs,
    measurementMs: anchor.measurementMs,
    drainMs: anchor.drainMs,
    deadlineMs: anchor.deadlineMs,
    waitingCapacity: anchor.waitingCapacity,
    rateAnchorFitHash: fit.fitHash,
  });
}

export function validateDiagnosticProfile(profile, family, { allowSyntheticProfileForTestOnly = false } = {}) {
  check(profile && typeof profile === 'object', 'PROFILE_REQUIRED');
  check(VALID_FAMILIES.has(family), 'PROFILE_FAMILY_INVALID');

  if (profile.kind === 'FROZEN_POINT_FIT') {
    const fit = validateFit(profile.fit);
    check(fit.family === family, 'PROFILE_FAMILY_MISMATCH');
    check(profile.profileId === 'FROZEN_R2_POINT_FIT', 'FROZEN_PROFILE_ID_INVALID');
    check(profile.diagnosticOnly === false && profile.isPhysicalFit === true, 'FROZEN_PROFILE_FLAG_INVALID');
    return freeze({
      kind: 'FROZEN_POINT_FIT',
      profileId: profile.profileId,
      family,
      diagnosticOnly: false,
      isPhysicalFit: true,
      profileDerivationHash: fit.fitHash,
      meanMs: fit.meanMs,
      sdMs: fit.sdMs,
      cv: fit.cv,
      stubMeanMs: fit.stubMeanMs,
      stubSdMs: fit.stubSdMs,
      stubCv: fit.stubCv,
      totalMeanMs: fit.totalMeanMs,
      fit,
    });
  }

  check(profile.kind === 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE', 'PROFILE_KIND_INVALID');
  check(profile.diagnosticOnly === true && profile.isPhysicalFit === false, 'DIAGNOSTIC_PROFILE_FLAG_INVALID');
  if (profile.sourceVerificationMode === 'FROZEN_PHYSICAL_FIT_PINNED') {
    check(profile.verifiedFrozenPhysicalInput === true && HEX64.test(profile.frozenFitHash), 'PROFILE_VERIFICATION_FLAG_INVALID');
  } else if (profile.sourceVerificationMode === 'SYNTHETIC_TEST_FIXTURE_ONLY') {
    check(allowSyntheticProfileForTestOnly === true, 'SYNTHETIC_PROFILE_FORBIDDEN');
    check(profile.verifiedFrozenPhysicalInput === false && profile.frozenFitHash === null, 'PROFILE_VERIFICATION_FLAG_INVALID');
  } else {
    throw new Error('PROFILE_VERIFICATION_MODE_INVALID');
  }
  check(typeof profile.profileId === 'string' && profile.profileId.startsWith(`${family}-L`), 'DIAGNOSTIC_PROFILE_ID_INVALID');
  check(profile.family === family, 'PROFILE_FAMILY_MISMATCH');
  check(profile.trainingSource === `fit/${family}`, 'HELDOUT_CONTAMINATION');
  check(VALID_BLOCK_ROOTS.has(profile.blockRoots), 'PROFILE_BLOCK_ROOTS_INVALID');
  check(Number.isInteger(profile.draw) && profile.draw >= 0 && profile.draw <= 7, 'PROFILE_DRAW_INDEX_INVALID');
  check(isValidUint32Seed(profile.resampleSeed), 'PROFILE_RESAMPLE_SEED_INVALID');
  check(
    HEX64.test(profile.sourceCaptureHash) &&
    HEX64.test(profile.sourceSamplesHash) &&
    HEX64.test(profile.sourceStubSamplesHash),
    'PROFILE_SOURCE_HASH_INVALID'
  );
  check(Number.isInteger(profile.sampleCount) && profile.sampleCount >= 8 * profile.blockRoots, 'PROFILE_SAMPLE_COUNT_INVALID');
  check(
    Number.isFinite(profile.meanMs) && profile.meanMs > 0 &&
    Number.isFinite(profile.stubMeanMs) && profile.stubMeanMs > 0 &&
    Number.isFinite(profile.sdMs) && profile.sdMs >= 0 &&
    Number.isFinite(profile.stubSdMs) && profile.stubSdMs >= 0 &&
    Number.isFinite(profile.cv) && profile.cv >= 0 &&
    Number.isFinite(profile.stubCv) && profile.stubCv >= 0 &&
    Number.isFinite(profile.totalMeanMs) && profile.totalMeanMs > 0 &&
    Number.isFinite(profile.observedHoldMeanMs) && profile.observedHoldMeanMs > 0,
    'PROFILE_STATS_INVALID'
  );
  check(Math.abs(profile.cv - profile.sdMs / profile.meanMs) <= 1e-12, 'PROFILE_CV_UNIT_MISMATCH');
  check(Math.abs(profile.stubCv - profile.stubSdMs / profile.stubMeanMs) <= 1e-12, 'PROFILE_STUB_CV_UNIT_MISMATCH');
  check(Math.abs(profile.totalMeanMs - (profile.meanMs + profile.stubMeanMs)) <= 1e-9, 'PROFILE_TOTAL_MEAN_MISMATCH');

  const { profileDerivationHash, status: _status, ...body } = profile;
  check(HEX64.test(profileDerivationHash) && hash(body) === profileDerivationHash, 'PROFILE_DERIVATION_HASH_MISMATCH');
  return freeze({ ...profile });
}

/**
 * Separate diagnostic scenario builder through the unchanged public V2 schema/adapter.
 * Holds the original family/load arrival rate and observation window strictly fixed while
 * allowing fitting-only diagnostic profile perturbations and expanded uint32 seeds.
 */
export function buildDiagnosticScenario({
  anchor,
  rateAnchorFit,
  profile,
  candidate,
  seed,
  v2Schema = null,
  allowSyntheticProfileForTestOnly = false,
}) {
  const checkedAnchor = validateRateAnchor(anchor, rateAnchorFit);
  const checkedProfile = validateDiagnosticProfile(profile, checkedAnchor.family, { allowSyntheticProfileForTestOnly });
  check(VALID_CANDIDATES.has(candidate), 'CANDIDATE_INVALID');
  check(isValidUint32Seed(seed), 'DIAGNOSTIC_SEED_INVALID');

  const isFrozen = checkedProfile.kind === 'FROZEN_POINT_FIT';
  const serviceTime = candidate === 'D' && checkedAnchor.family === 'V'
    ? { kind: 'lognormal', meanMs: checkedProfile.meanMs, coefficientOfVariation: checkedProfile.cv }
    : { kind: 'constant', valueMs: checkedProfile.meanMs };
  const appProfileId = checkedAnchor.family === 'C' || candidate === 'M' ? 'pilot_mean' : 'pilot_distribution';
  // Paired M/D stub parameters are identical (including the CV 0.01 switch).
  const stubTime = checkedProfile.stubCv >= 0.01
    ? { kind: 'lognormal', meanMs: checkedProfile.stubMeanMs, coefficientOfVariation: checkedProfile.stubCv }
    : { kind: 'constant', valueMs: checkedProfile.stubMeanMs };

  const appProvenance = isFrozen
    ? 'RL-SV pilot fit ' + checkedProfile.profileDerivationHash
    : 'RL-SV diagnostic resample ' + checkedProfile.profileDerivationHash;
  const stubProvenance = isFrozen
    ? 'Separately fitted acknowledgement ' + checkedProfile.profileDerivationHash
    : 'Separately resampled diagnostic acknowledgement ' + checkedProfile.profileDerivationHash;

  const scenario = {
    schemaVersion: 2,
    engineContract: 'region-lab-event-v2-draft',
    regions: ['us-east'],
    profiles: [
      {
        id: appProfileId,
        version: 1,
        label: 'Experimental occupied-service profile',
        origin: 'custom',
        provenance: appProvenance,
        component: 'app',
        properties: { serviceTime, serviceSlotsPerReplica: 1, waitingCapacity: checkedAnchor.waitingCapacity },
      },
      {
        id: 'pilot_stub',
        version: 1,
        label: 'Positive-demand stub, not a real database',
        origin: 'custom',
        provenance: stubProvenance,
        component: 'db',
        properties: { readServiceTime: stubTime, writeServiceTime: stubTime, serviceSlotsPerReplica: 1, waitingCapacity: checkedAnchor.waitingCapacity },
      },
    ],
    graph: {
      nodes: [
        { id: 'users', label: 'Synthetic arrivals', type: 'client', region: 'us-east', x: 0, y: 0 },
        { id: 'app', label: 'Occupied slot', type: 'app', region: 'us-east', x: 100, y: 0, profileId: appProfileId, profileVersion: 1, replicas: 1 },
        { id: 'stub', label: 'Acknowledgement stub', type: 'db', region: 'us-east', x: 200, y: 0, profileId: 'pilot_stub', profileVersion: 1, replicas: 1 },
      ],
      edges: [{ id: 'app_stub', from: 'app', to: 'stub', operationIds: ['read'], mode: 'sync', dispatch: 'all', weight: 1 }],
    },
    network: [{ from: 'us-east', to: 'us-east', oneWayDelay: { kind: 'constant', valueMs: 0 }, bandwidthMbps: 10000, provenance: 'Zero-byte zero-delay synthetic model' }],
    routing: [{ originRegion: 'us-east', operationId: 'read', policy: 'explicit', primaryEntryNodeId: 'app', fallbackEntryNodeIds: [], detectionMs: 0, switchMs: 0, failbackMs: 0, returnOnRecovery: true }],
    workload: {
      baselineRps: checkedAnchor.rateRps,
      arrival: 'poisson',
      durationSeconds: checkedAnchor.measurementMs / 1000,
      warmupSeconds: checkedAnchor.warmupMs / 1000,
      drainSeconds: checkedAnchor.drainMs / 1000,
      regionalShares: [{ region: 'us-east', shareBps: 10000 }],
      operations: [{
        id: 'read', label: 'Read', kind: 'read', shareBps: 10000,
        requestBytes: 0, responseBytes: 0, deadlineMs: checkedAnchor.deadlineMs, idempotent: true,
        retry: { maxAttempts: 1, baseBackoffMs: 1, maxBackoffMs: 1, jitterRatio: 0 },
      }],
      schedule: [{ atSeconds: 0, multiplier: 1 }, { atSeconds: checkedAnchor.measurementMs / 1000, multiplier: 1 }],
    },
    outage: null,
    targets: { p95Ms: 2000, errorBudgetRatio: 0.01, perRegion: [] },
    runOptions: { mode: 'baseline', seed, repetitions: 1 },
    extensions: { circuitBreakers: [], retryBudgets: [], autoscaleControllers: [], dnsFailover: null },
  };

  const scenarioBytes = Buffer.byteLength(JSON.stringify(scenario));
  check(scenarioBytes <= RULES.maxInputBytes, 'SCENARIO_BYTES');

  const scenarioHash = hash(scenario);
  // Diagnostic output only: never used to renormalize baselineRps back to rho.
  const effectiveUtilization = checkedAnchor.rateRps * (checkedProfile.meanMs + checkedProfile.stubMeanMs) / 1000;

  let adaptedInput = null;
  let inputHash = null;
  let estimatedEvents = null;
  if (v2Schema) {
    const adapted = v2Schema.adaptRegionalScenarioV2(scenario);
    adaptedInput = adapted.input;
    const estimate = v2Schema.estimateRegionalEventsV2(adaptedInput, scenario.runOptions);
    estimatedEvents = estimate.estimatedEvents;
    check(estimatedEvents <= RULES.maxEngineEvents, 'ENGINE_ADMISSION');
    inputHash = hash(adaptedInput);
  }

  return freeze({
    scenario,
    scenarioHash,
    scenarioBytes,
    adaptedInput,
    inputHash,
    estimatedEvents,
    rateAnchorFitHash: checkedAnchor.rateAnchorFitHash,
    profileId: checkedProfile.profileId,
    profileKind: checkedProfile.kind,
    profileDerivationHash: checkedProfile.profileDerivationHash,
    effectiveUtilization,
    candidate,
    seed,
  });
}

/**
 * Verifies exact canonical scenario and adapted-input parity against the unchanged R2 pilot
 * adapter across all 36 legacy-seed combinations (2 families x 3 loads x 2 candidates x 3 seeds).
 * Does NOT execute simulations.
 */
export function verifyLegacyThreeSeedParity({ binding, fitC, fitV, design }) {
  binding.verify();
  const v2Schema = binding.load('v2/scenario-v2.ts');
  const legacySeeds = design.seeds.legacy;
  check(Array.isArray(legacySeeds) && legacySeeds.length === 3, 'LEGACY_SEED_PANEL_INVALID');
  const checked = [];

  for (const anchor of design.fixedExposures.familyLoadAnchors) {
    const fit = validateFit(anchor.family === 'C' ? fitC : fitV);
    const frozenProfile = {
      kind: 'FROZEN_POINT_FIT',
      profileId: 'FROZEN_R2_POINT_FIT',
      family: anchor.family,
      diagnosticOnly: false,
      isPhysicalFit: true,
      fit,
    };
    const syntheticLegacyPlan = {
      version: fit.version,
      cellId: `heldout/${anchor.family}/${anchor.rho}/1`,
      phase: 'heldout',
      family: anchor.family,
      streamSeed: 1,
      rho: Number(anchor.rho),
      rateRps: anchor.rateRps,
      warmupMs: anchor.warmupMs,
      measurementMs: anchor.measurementMs,
      drainMs: anchor.drainMs,
      deadlineMs: anchor.deadlineMs,
      waitingCapacity: anchor.waitingCapacity,
      fitHash: fit.fitHash,
      arrivals: [{ id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5 }],
    };
    const planWithHash = { ...syntheticLegacyPlan, planHash: hash(syntheticLegacyPlan) };

    for (const candidate of ['M', 'D']) {
      for (const seed of legacySeeds) {
        const legacyScenario = buildLegacyR2Scenario(planWithHash, fit, candidate, seed);
        const legacyAdapted = v2Schema.adaptRegionalScenarioV2(legacyScenario);
        const legacyScenarioHash = hash(legacyScenario);
        const legacyInputHash = hash(legacyAdapted.input);

        const diag = buildDiagnosticScenario({
          anchor,
          rateAnchorFit: fit,
          profile: frozenProfile,
          candidate,
          seed,
          v2Schema,
        });
        check(diag.scenarioHash === legacyScenarioHash, `LEGACY_SCENARIO_PARITY_MISMATCH:${anchor.family}/${anchor.rho}/${candidate}/${seed}`);
        check(diag.inputHash === legacyInputHash, `LEGACY_INPUT_PARITY_MISMATCH:${anchor.family}/${anchor.rho}/${candidate}/${seed}`);
        checked.push({ family: anchor.family, rho: anchor.rho, candidate, seed, scenarioHash: diag.scenarioHash, inputHash: diag.inputHash });
      }
    }
  }
  // Keep reference to unchanged legacyR2Predict unused explicitly to assert import integrity without invoking simulation.
  check(typeof legacyR2Predict === 'function', 'LEGACY_PREDICT_REFERENCE_MISSING');
  binding.verify();
  return freeze({ parityVerified: true, combinationsChecked: checked.length, entries: checked });
}
