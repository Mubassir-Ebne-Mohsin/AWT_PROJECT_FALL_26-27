import {
  CONFIRMATORY_ALLOWED_ERROR_CODES,
  CONFIRMATORY_PHASE_DURATIONS,
  CONFIRMATORY_VERSION,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  RULES,
  check,
  freeze,
  hash,
  isPlainObject,
  normalizeConfirmatoryErrorCode,
  validateConfirmatoryOfflineMetrics,
} from './contract.mjs';
import { metricsFromRaw } from '../service-variability-diagnostics-r1/retention.mjs';

export const CONFIRMATORY_ENGINE_ADAPTER_VERSION = 'RL-SV-CONFIRMATORY-ENGINE-ADAPTER-R1.1';

export const REQUIRED_TIER_FAMILY_KEYS = freeze([
  'fit-1x-seg1|C',
  'fit-2x-seg1-2|C',
  'fit-4x-pooled|C',
  'fit-1x-seg1|V',
  'fit-2x-seg1-2|V',
  'fit-4x-pooled|V',
]);

function validateLimitOverride(name, value, ceiling) {
  check(
    typeof value === 'number' &&
      Number.isFinite(value) &&
      Number.isSafeInteger(value) &&
      value >= 1 &&
      value <= ceiling,
    `LIMIT_OVERRIDE_INVALID:${name}:${String(value)}:${ceiling}`
  );
  return value;
}

const FOUNDATION_ERROR_CODE_MAP = Object.freeze({
  DEADLINE_EXCEEDED: 'ENGINE_WALL_EXCEEDED',
  CANCELLED: 'ENGINE_TIMEOUT',
  BUDGET_EXCEEDED: 'ENGINE_EVENT_LIMIT',
  INVALID_INPUT: 'ADAPTATION_ERROR',
  UNSUPPORTED_CAPABILITY: 'ADAPTATION_ERROR',
  NUMERICAL_ERROR: 'ENGINE_ERROR',
});

const VALID_FAMILIES = new Set(['C', 'V']);
const VALID_RHOS = new Set(['0.20', '0.50', '0.80']);
const VALID_CANDIDATES = new Set(['M', 'D']);
const VALID_FIT_TIERS = new Set(['fit-1x-seg1', 'fit-2x-seg1-2', 'fit-4x-pooled']);
const PRIMARY_SEED_SET = new Set(REGISTERED_PRIMARY_SEEDS);
const PANEL_15_SEED_SET = new Set([...REGISTERED_PRIMARY_SEEDS, ...REGISTERED_DIAGNOSTIC_SEEDS]);
const HEX64_RE = /^[a-f0-9]{64}$/;

function taggedError(code, detail = '') {
  const err = new Error(detail ? `${code}:${detail}` : code);
  err.code = code;
  return err;
}

/**
 * Deterministic mapping of FoundationError and adapter error codes onto P13's
 * existing immutable 13-code allowlist (never reads arbitrary err.message, never
 * widens the 27-byte / 748-byte error-record bound).
 */
export function mapConfirmatoryAdapterErrorCode(err) {
  if (err != null && typeof err === 'object') {
    let rawCode;
    try {
      rawCode = err.code;
    } catch {
      return 'ENGINE_EXCEPTION_THROWN';
    }
    if (typeof rawCode === 'string') {
      if (Object.prototype.hasOwnProperty.call(FOUNDATION_ERROR_CODE_MAP, rawCode)) {
        return FOUNDATION_ERROR_CODE_MAP[rawCode];
      }
      if (CONFIRMATORY_ALLOWED_ERROR_CODES.has(rawCode)) {
        return rawCode;
      }
    }
  }
  return normalizeConfirmatoryErrorCode(err, {
    fromException: true,
    fallback: 'ENGINE_EXCEPTION_THROWN',
  });
}

/**
 * Enforces the exact 252 registered confirmatory roles:
 * - fit-4x-pooled accepts all 15 registered seeds (3 primary + 12 diagnostic = 180 roles).
 * - fit-1x-seg1 and fit-2x-seg1-2 accept ONLY the 3 registered primary seeds (72 roles).
 */
export function validateConfirmatoryAdapterRole(entry) {
  check(isPlainObject(entry), 'SCENARIO_BUILD_ERROR:ROLE_NOT_OBJECT');
  if (!VALID_FIT_TIERS.has(entry.fitTier)) {
    throw taggedError('SCENARIO_BUILD_ERROR', `FIT_TIER_INVALID:${entry.fitTier}`);
  }
  if (!VALID_FAMILIES.has(entry.family)) {
    throw taggedError('SCENARIO_BUILD_ERROR', `FAMILY_INVALID:${entry.family}`);
  }
  if (!VALID_RHOS.has(entry.rho)) {
    throw taggedError('SCENARIO_BUILD_ERROR', `RHO_INVALID:${entry.rho}`);
  }
  if (!VALID_CANDIDATES.has(entry.candidate)) {
    throw taggedError('SCENARIO_BUILD_ERROR', `CANDIDATE_INVALID:${entry.candidate}`);
  }
  if (!Number.isInteger(entry.seed) || entry.seed < 1 || entry.seed > 4294967295) {
    throw taggedError('SCENARIO_BUILD_ERROR', `SEED_INVALID:${entry.seed}`);
  }

  const isPrimarySeed = PRIMARY_SEED_SET.has(entry.seed);
  if (entry.fitTier === 'fit-4x-pooled') {
    if (!PANEL_15_SEED_SET.has(entry.seed)) {
      throw taggedError('SCENARIO_BUILD_ERROR', `SEED_NOT_IN_15_PANEL:${entry.seed}`);
    }
  } else if (!isPrimarySeed) {
    throw taggedError('SCENARIO_BUILD_ERROR', `ABLATION_SEED_NOT_PRIMARY:${entry.fitTier}:${entry.seed}`);
  }

  const expectedRoleKey = `${entry.fitTier}|${entry.family}|${entry.rho}|${entry.candidate}|${entry.seed}`;
  if (entry.roleKey !== expectedRoleKey) {
    throw taggedError('SCENARIO_BUILD_ERROR', `ROLE_KEY_MISMATCH:${entry.roleKey}`);
  }

  const expectedPrimary = entry.fitTier === 'fit-4x-pooled' && isPrimarySeed;
  const expectedPanel = entry.fitTier === 'fit-4x-pooled';
  const expectedAblation = entry.fitTier !== 'fit-4x-pooled';
  const expectedDiagOnly = !expectedPrimary;
  if (
    entry.isPrimaryConfirmatory !== expectedPrimary ||
    entry.isIn15SeedPanel !== expectedPanel ||
    entry.isAblationExtra !== expectedAblation ||
    entry.diagnosticOnly !== expectedDiagOnly
  ) {
    throw taggedError('SCENARIO_BUILD_ERROR', `ROLE_FLAGS_MISMATCH:${entry.roleKey}`);
  }
  return freeze({
    fitTier: entry.fitTier,
    family: entry.family,
    rho: entry.rho,
    candidate: entry.candidate,
    seed: entry.seed,
    roleKey: entry.roleKey,
    isPrimaryConfirmatory: entry.isPrimaryConfirmatory,
    isIn15SeedPanel: entry.isIn15SeedPanel,
    isAblationExtra: entry.isAblationExtra,
    diagnosticOnly: entry.diagnosticOnly,
  });
}

function expectedSegmentIdsForTier(family, fitTier) {
  if (fitTier === 'fit-1x-seg1') return [`fit/${family}/1`];
  if (fitTier === 'fit-2x-seg1-2') return [`fit/${family}/1`, `fit/${family}/2`];
  return [`fit/${family}/1`, `fit/${family}/2`, `fit/${family}/3`, `fit/${family}/4`];
}

/**
 * Verifies a tier fit object against family, tier, segment IDs, sample floor,
 * numerical invariants, primary flags, and recomputed canonical fitHash.
 */
export function validateConfirmatoryTierFit(fit, { expectedFamily, expectedFitTier }) {
  if (!isPlainObject(fit)) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_NOT_OBJECT:${expectedFitTier}:${expectedFamily}`);
  }
  if (fit.version !== CONFIRMATORY_VERSION) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_VERSION_INVALID:${fit.version}`);
  }
  if (fit.family !== expectedFamily) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_FAMILY_MISMATCH:${expectedFamily}:${fit.family}`);
  }
  if (fit.fitTier !== expectedFitTier) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_TIER_MISMATCH:${expectedFitTier}:${fit.fitTier}`);
  }
  const expSegs = expectedSegmentIdsForTier(expectedFamily, expectedFitTier);
  if (
    !Array.isArray(fit.segmentIds) ||
    fit.segmentIds.length !== expSegs.length ||
    !expSegs.every((id, i) => fit.segmentIds[i] === id)
  ) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_SEGMENTS_INVALID:${expectedFitTier}:${expectedFamily}`);
  }
  if (!Array.isArray(fit.sourceCaptureHashes) || fit.sourceCaptureHashes.length !== expSegs.length || !fit.sourceCaptureHashes.every(h => typeof h === 'string' && HEX64_RE.test(h))) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_CAPTURE_HASHES_INVALID:${expectedFitTier}:${expectedFamily}`);
  }
  const minSamples = expSegs.length * RULES.minSuccesses;
  if (!Number.isSafeInteger(fit.sampleCount) || fit.sampleCount < minSamples) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_SAMPLE_FLOOR:${fit.sampleCount}:${minSamples}`);
  }
  for (const k of ['meanMs', 'stubMeanMs', 'totalMeanMs', 'observedHoldMeanMs']) {
    if (typeof fit[k] !== 'number' || !Number.isFinite(fit[k]) || fit[k] <= 0) {
      throw taggedError('FIT_VALIDATION_ERROR', `FIT_MEAN_INVALID:${k}`);
    }
  }
  for (const k of ['sdMs', 'cv', 'stubSdMs', 'stubCv']) {
    if (typeof fit[k] !== 'number' || !Number.isFinite(fit[k]) || fit[k] < 0) {
      throw taggedError('FIT_VALIDATION_ERROR', `FIT_SPREAD_INVALID:${k}`);
    }
  }
  if (Math.abs(fit.cv - fit.sdMs / fit.meanMs) > 1e-12 || Math.abs(fit.stubCv - fit.stubSdMs / fit.stubMeanMs) > 1e-12) {
    throw taggedError('FIT_VALIDATION_ERROR', 'FIT_CV_MISMATCH');
  }
  if (Math.abs(fit.totalMeanMs - (fit.meanMs + fit.stubMeanMs)) > 1e-9) {
    throw taggedError('FIT_VALIDATION_ERROR', 'FIT_TOTAL_MEAN_MISMATCH');
  }
  const expPrimary = expectedFitTier === 'fit-4x-pooled';
  if (fit.isPrimaryFit !== expPrimary || fit.lockedBeforeHeldout !== expPrimary) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_PRIMARY_FLAG_INVALID:${expectedFitTier}`);
  }
  const { fitHash, ...body } = fit;
  if (typeof fitHash !== 'string' || !HEX64_RE.test(fitHash) || hash(body) !== fitHash) {
    throw taggedError('FIT_VALIDATION_ERROR', `FIT_HASH_MISMATCH:${expectedFitTier}:${expectedFamily}`);
  }
  return freeze(fit);
}

/**
 * Builds a public V2 scenario for one registered confirmatory offline role.
 * Arrival rate and observation windows are ALWAYS anchored to the locked fit-4x-pooled
 * fit across all three tiers so 1x/2x ablations vary only the fitted service profile.
 */
export function buildConfirmatoryScenario({
  entry,
  profileFit,
  rateAnchorFit4x,
  maxInputBytes = RULES.maxInputBytes,
}) {
  validateLimitOverride('maxInputBytes', maxInputBytes, RULES.maxInputBytes);
  const role = validateConfirmatoryAdapterRole(entry);
  const anchorFit = validateConfirmatoryTierFit(rateAnchorFit4x, {
    expectedFamily: role.family,
    expectedFitTier: 'fit-4x-pooled',
  });
  const checkedProfileFit = validateConfirmatoryTierFit(profileFit, {
    expectedFamily: role.family,
    expectedFitTier: role.fitTier,
  });
  if (role.fitTier === 'fit-4x-pooled' && checkedProfileFit.fitHash !== anchorFit.fitHash) {
    throw taggedError('FIT_VALIDATION_ERROR', `POOLED_PROFILE_ANCHOR_MISMATCH:${role.roleKey}`);
  }

  const phase = role.family === 'C' ? CONFIRMATORY_PHASE_DURATIONS.heldoutC : CONFIRMATORY_PHASE_DURATIONS.heldoutV;
  const baselineRps = (Number(role.rho) * 1000) / anchorFit.totalMeanMs;
  if (!Number.isFinite(baselineRps) || baselineRps <= 0) {
    throw taggedError('SCENARIO_BUILD_ERROR', `BASELINE_RPS_INVALID:${role.roleKey}`);
  }

  const serviceTime =
    role.candidate === 'D' && role.family === 'V'
      ? { kind: 'lognormal', meanMs: checkedProfileFit.meanMs, coefficientOfVariation: checkedProfileFit.cv }
      : { kind: 'constant', valueMs: checkedProfileFit.meanMs };
  const appProfileId = role.family === 'C' || role.candidate === 'M' ? 'pilot_mean' : 'pilot_distribution';
  // Paired M/D stub parameters are identical (including the CV 0.01 switch).
  const stubTime =
    checkedProfileFit.stubCv >= 0.01
      ? { kind: 'lognormal', meanMs: checkedProfileFit.stubMeanMs, coefficientOfVariation: checkedProfileFit.stubCv }
      : { kind: 'constant', valueMs: checkedProfileFit.stubMeanMs };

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
        provenance: `RL-SV confirmatory ${role.fitTier} fit ${checkedProfileFit.fitHash}`,
        component: 'app',
        properties: { serviceTime, serviceSlotsPerReplica: 1, waitingCapacity: 100 },
      },
      {
        id: 'pilot_stub',
        version: 1,
        label: 'Positive-demand stub, not a real database',
        origin: 'custom',
        provenance: `Separately fitted acknowledgement ${checkedProfileFit.fitHash}`,
        component: 'db',
        properties: { readServiceTime: stubTime, writeServiceTime: stubTime, serviceSlotsPerReplica: 1, waitingCapacity: 100 },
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
      baselineRps,
      arrival: 'poisson',
      durationSeconds: phase.measurementMs / 1000,
      warmupSeconds: phase.warmupMs / 1000,
      drainSeconds: phase.drainMs / 1000,
      regionalShares: [{ region: 'us-east', shareBps: 10000 }],
      operations: [{
        id: 'read',
        label: 'Read',
        kind: 'read',
        shareBps: 10000,
        requestBytes: 0,
        responseBytes: 0,
        deadlineMs: 2000,
        idempotent: true,
        retry: { maxAttempts: 1, baseBackoffMs: 1, maxBackoffMs: 1, jitterRatio: 0 },
      }],
      schedule: [{ atSeconds: 0, multiplier: 1 }, { atSeconds: phase.measurementMs / 1000, multiplier: 1 }],
    },
    outage: null,
    targets: { p95Ms: 2000, errorBudgetRatio: 0.01, perRegion: [] },
    runOptions: { mode: 'baseline', seed: role.seed, repetitions: 1 },
    extensions: { circuitBreakers: [], retryBudgets: [], autoscaleControllers: [], dnsFailover: null },
  };

  const scenarioBytes = Buffer.byteLength(JSON.stringify(scenario), 'utf8');
  if (scenarioBytes > maxInputBytes) {
    throw taggedError('SCENARIO_BUILD_ERROR', `SCENARIO_BYTES:${scenarioBytes}:${maxInputBytes}`);
  }
  return freeze({
    role,
    scenario,
    scenarioBytes,
    measurementMs: phase.measurementMs,
    baselineRps,
    rateAnchorFitHash: anchorFit.fitHash,
    profileFitHash: checkedProfileFit.fitHash,
  });
}

/**
 * Computes the canonical sorted-key SHA-256 hash of adaptedInput.
 * Key-order invariant and value-sensitive; never trusts non-canonical raw.inputHash.
 */
export function computeCanonicalInputHash(adaptedInput) {
  if (adaptedInput == null || typeof adaptedInput !== 'object' || Array.isArray(adaptedInput)) {
    throw taggedError('PRODUCER_INPUT_HASH_INVALID', 'ADAPTED_INPUT_NOT_OBJECT');
  }
  return hash(adaptedInput);
}

/**
 * Extracts and strictly validates P13's 8-key metrics object from raw engine output.
 * Never substitutes 0 for null latency or error-rate values (<1,000 successes or 0 offered
 * fail closed with PRODUCER_METRICS_INVALID).
 */
export function extractConfirmatoryMetricsFromRaw(raw, measurementMs, label = 'ENGINE_METRICS') {
  const s = raw?.summary;
  if (!s || typeof s !== 'object' || !s.latency || typeof s.latency !== 'object') {
    throw taggedError('PRODUCER_METRICS_INVALID', `RAW_SUMMARY_MISSING:${label}`);
  }
  if (
    !Number.isSafeInteger(s.offeredRequests) ||
    !Number.isSafeInteger(s.successfulRequests) ||
    !Number.isSafeInteger(s.failedRequests) ||
    !Number.isSafeInteger(s.unresolvedRequests) ||
    s.offeredRequests !== s.successfulRequests + s.failedRequests + s.unresolvedRequests
  ) {
    throw taggedError('PRODUCER_METRICS_INVALID', `ROOT_CONSERVATION_INVALID:${label}`);
  }
  const extracted = metricsFromRaw(raw, measurementMs);
  try {
    return validateConfirmatoryOfflineMetrics(extracted, label);
  } catch (err) {
    throw taggedError('PRODUCER_METRICS_INVALID', String(err?.message ?? 'INVALID'));
  }
}

function resolveFit(fitsByTierFamily, fitTier, family) {
  const key = `${fitTier}|${family}`;
  if (fitsByTierFamily instanceof Map) return fitsByTierFamily.get(key) ?? null;
  if (isPlainObject(fitsByTierFamily)) return fitsByTierFamily[key] ?? null;
  return null;
}

/**
 * Source-only confirmatory enginePredict factory using an injected binding
 * (never imports createBinding or invokes the real engine directly).
 * Enforces pre/post binding.verify(), SCENARIO_BYTES, event limit, wall deadline,
 * raw result byte cap, root conservation, canonical inputHash, and bounded errors.
 */
export function createConfirmatoryEnginePredict({
  binding,
  fitsByTierFamily,
  clock = { nowMs: () => performance.now() },
  maxInputBytes = RULES.maxInputBytes,
  maxEngineEvents = RULES.maxEngineEvents,
  maxEngineWallMs = RULES.maxEngineWallMs,
  maxResultBytes = RULES.maxResultBytes,
}) {
  check(binding && typeof binding.verify === 'function' && typeof binding.load === 'function', 'ADAPTER_BINDING_INVALID');
  check(fitsByTierFamily instanceof Map || isPlainObject(fitsByTierFamily), 'ADAPTER_FITS_MAP_INVALID');
  check(clock && typeof clock.nowMs === 'function', 'ADAPTER_CLOCK_INVALID');
  validateLimitOverride('maxInputBytes', maxInputBytes, RULES.maxInputBytes);
  validateLimitOverride('maxEngineEvents', maxEngineEvents, RULES.maxEngineEvents);
  validateLimitOverride('maxEngineWallMs', maxEngineWallMs, RULES.maxEngineWallMs);
  validateLimitOverride('maxResultBytes', maxResultBytes, RULES.maxResultBytes);

  // Eagerly snapshot and validate present fits into a private Map so caller mutation
  // of fitsByTierFamily after construction cannot alter dispatched profiles or anchors.
  const validatedFits = new Map();
  for (const key of REQUIRED_TIER_FAMILY_KEYS) {
    const [expectedFitTier, expectedFamily] = key.split('|');
    const rawFit = resolveFit(fitsByTierFamily, expectedFitTier, expectedFamily);
    if (rawFit != null) {
      validatedFits.set(key, validateConfirmatoryTierFit(rawFit, { expectedFamily, expectedFitTier }));
    }
  }

  function enginePredict(entry, dispatchFitBinding = null) {
    let engineEntered = false;
    let pendingOutcome = null;
    try {
      binding.verify();

      const profileKey = `${entry?.fitTier}|${entry?.family}`;
      const anchorKey = `fit-4x-pooled|${entry?.family}`;
      const profileFit = validatedFits.get(profileKey) ?? null;
      const rateAnchorFit4x = validatedFits.get(anchorKey) ?? null;
      if (profileFit == null || rateAnchorFit4x == null) {
        return freeze({ status: 'ERROR', errorCode: 'FIT_VALIDATION_ERROR' });
      }
      if (dispatchFitBinding != null) {
        if (
          !isPlainObject(dispatchFitBinding) ||
          typeof dispatchFitBinding.expectedProfileFitHash !== 'string' ||
          !HEX64_RE.test(dispatchFitBinding.expectedProfileFitHash) ||
          typeof dispatchFitBinding.expectedRateAnchorFitHash !== 'string' ||
          !HEX64_RE.test(dispatchFitBinding.expectedRateAnchorFitHash) ||
          dispatchFitBinding.expectedProfileFitHash !== profileFit.fitHash ||
          dispatchFitBinding.expectedRateAnchorFitHash !== rateAnchorFit4x.fitHash
        ) {
          return freeze({ status: 'ERROR', errorCode: 'FIT_VALIDATION_ERROR' });
        }
      }

      const built = buildConfirmatoryScenario({ entry, profileFit, rateAnchorFit4x, maxInputBytes });

      const schema = binding.load('v2/scenario-v2.ts');
      const engine = binding.load('v2/regional-engine-v2.ts');
      const { input: adaptedInput } = schema.adaptRegionalScenarioV2(built.scenario);
      const inputHash = computeCanonicalInputHash(adaptedInput);

      const estimate = schema.estimateRegionalEventsV2(adaptedInput, built.scenario.runOptions);
      if (!estimate || !Number.isFinite(estimate.estimatedEvents) || estimate.estimatedEvents > maxEngineEvents) {
        return freeze({ status: 'ERROR', errorCode: 'ENGINE_EVENT_LIMIT' });
      }

      engineEntered = true;
      const t0 = clock.nowMs();
      const raw = engine.simulateRegionalV2(adaptedInput);
      const wallMs = clock.nowMs() - t0;
      if (!Number.isFinite(wallMs) || wallMs < 0 || wallMs > maxEngineWallMs) {
        pendingOutcome = freeze({ status: 'ERROR', errorCode: 'ENGINE_WALL_EXCEEDED' });
      } else {
        const serializedRaw = JSON.stringify(raw);
        if (typeof serializedRaw !== 'string') {
          pendingOutcome = freeze({ status: 'ERROR', errorCode: 'ENGINE_RESULT_BYTES' });
        } else {
          const rawBytes = Buffer.byteLength(serializedRaw, 'utf8');
          if (rawBytes > maxResultBytes) {
            pendingOutcome = freeze({ status: 'ERROR', errorCode: 'ENGINE_RESULT_BYTES' });
          } else {
            const metrics = extractConfirmatoryMetricsFromRaw(raw, built.measurementMs, built.role.roleKey);
            pendingOutcome = freeze({
              status: 'SUCCESS',
              inputHash,
              metrics,
              profileFitHash: built.profileFitHash,
              rateAnchorFitHash: built.rateAnchorFitHash,
            });
          }
        }
      }
    } catch (err) {
      pendingOutcome = freeze({ status: 'ERROR', errorCode: mapConfirmatoryAdapterErrorCode(err) });
    } finally {
      if (engineEntered) {
        try {
          binding.verify();
        } catch (verifyErr) {
          // Final binding verification failure strictly takes precedence over any outcome (including SUCCESS).
          pendingOutcome = freeze({ status: 'ERROR', errorCode: mapConfirmatoryAdapterErrorCode(verifyErr) });
        }
      }
    }
    return pendingOutcome;
  }

  Object.defineProperty(enginePredict, 'getFitBinding', {
    value: () =>
      freeze({
        version: CONFIRMATORY_ENGINE_ADAPTER_VERSION,
        fitHashesByTierFamily: freeze(
          Object.fromEntries(REQUIRED_TIER_FAMILY_KEYS.map(k => [k, validatedFits.get(k)?.fitHash ?? null]))
        ),
      }),
    writable: false,
    enumerable: false,
    configurable: false,
  });

  return Object.freeze(enginePredict);
}
