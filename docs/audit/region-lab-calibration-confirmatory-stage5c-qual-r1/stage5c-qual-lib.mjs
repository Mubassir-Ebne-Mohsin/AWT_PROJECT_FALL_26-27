// Pure helpers for Stage 5C Disposable Qualification Probe R1 (GAP-5C-1..GAP-5C-4).
// Uses synthetic smoke fits only (zero contact with confirmatory-r3 captures or locked fits).
// Imports ONLY from frozen R1.4 contract.mjs and pooled-fit.mjs.
import {
  CONFIRMATORY_LIMITS,
  OPTION_C_SCHEMA_BOUNDS,
  REGISTERED_PRIMARY_SEEDS,
  freeze,
  hash,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';

export const QUAL_PACKET_SHA256 = 'c'.repeat(64);
export const QUAL_PRIMARY_SEED = REGISTERED_PRIMARY_SEEDS[0];
const HEX64_RE = /^[a-f0-9]{64}$/;

export const QUAL_CONSTANTS = freeze({
  peakJobCommitCeilingBytes: 201326592, // 192 MiB
  projected252SlotBudgetMs: 420000, // Conservative target inside 2 x 225 s = 450 s effective window
  effectiveTwoSlotWindowMs: 450000,
  perSlotEffectiveWindowMs: 225000,
  maxMonitorGapMs: CONFIRMATORY_LIMITS.monitorMaxGapMs, // 1000 ms
  minAvailableBeforeMiB: CONFIRMATORY_LIMITS.minAvailableBeforeMiB, // 2048 MiB
  minAvailableDuringMiB: CONFIRMATORY_LIMITS.minAvailableDuringMiB, // 1536 MiB
  maxOfflineRecordBytes: 1074, // Tight Stage 3 E-Q1 bound (stricter than Option C 16,384 B ceiling)
  optionCRecordByteCap: OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes, // 16384 B
  registeredRolesPerRho: 84, // 252 total = 84 x {0.20, 0.50, 0.80}
  registeredTotalRoles: 252,
  smokeRowsPerSegment: 1005,
});

function makeSmokeRow(id, baseMs, appMs, stubMs) {
  return {
    id,
    scheduledMs: baseMs,
    targetMs: appMs,
    stubTargetMs: stubMs,
    dispatchMs: baseMs,
    serviceStartMs: baseMs,
    serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs,
    stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs,
    terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}

function makeQualSmokeSegment(family, seg) {
  const unitId = `fit/${family}/${seg}`;
  const segOffset = (seg - 1) * 0.1;
  const rows = Array.from({ length: QUAL_CONSTANTS.smokeRowsPerSegment }, (_, i) => {
    const appMs =
      family === 'V'
        ? (i % 2 === 0 ? 5.0 : 35.0) + segOffset // mean ~20 ms, CV ~0.75 (>= 0.25)
        : 20.0 + (i % 2) * 0.01 + segOffset; // low CV (~0.00025)
    const stubMs = 5.0;
    return makeSmokeRow(i, 20000 + i * 200, appMs, stubMs);
  });
  return {
    unitId,
    cellId: unitId,
    phase: 'fit',
    family,
    segment: seg,
    warmupMs: 20000,
    measurementMs: 240000,
    engineeringValid: true,
    failures: [],
    captureHash: hash({ stage5cQualSmoke: true, unitId, family, seg, segOffset }),
    rows,
  };
}

/**
 * Builds synthetic 4-segment C and V smoke fits (totalMean ~25 ms, V CV ~0.75)
 * with distinct fit-1x-seg1, fit-2x-seg1-2, and fit-4x-pooled fitHash values.
 */
export function buildQualSmokeFitsMap() {
  const cSegs = [1, 2, 3, 4].map(n => makeQualSmokeSegment('C', n));
  const vSegs = [1, 2, 3, 4].map(n => makeQualSmokeSegment('V', n));
  const cFits = buildAblationFits(cSegs, 'C');
  const vFits = buildAblationFits(vSegs, 'V');

  const fitsByTierFamily = freeze({
    'fit-1x-seg1|C': cFits.fit1x,
    'fit-2x-seg1-2|C': cFits.fit2x,
    'fit-4x-pooled|C': cFits.fit4x,
    'fit-1x-seg1|V': vFits.fit1x,
    'fit-2x-seg1-2|V': vFits.fit2x,
    'fit-4x-pooled|V': vFits.fit4x,
  });
  const fitHashesByTierFamily = freeze({
    'fit-1x-seg1|C': cFits.fit1x.fitHash,
    'fit-2x-seg1-2|C': cFits.fit2x.fitHash,
    'fit-4x-pooled|C': cFits.fit4x.fitHash,
    'fit-1x-seg1|V': vFits.fit1x.fitHash,
    'fit-2x-seg1-2|V': vFits.fit2x.fitHash,
    'fit-4x-pooled|V': vFits.fit4x.fitHash,
  });
  return freeze({ fitsByTierFamily, fitHashesByTierFamily });
}

function makeQualRole({ fitTier, family, rho, candidate, seed = QUAL_PRIMARY_SEED, purpose }) {
  const isPrimarySeed = REGISTERED_PRIMARY_SEEDS.includes(seed);
  const isPrimaryConfirmatory = fitTier === 'fit-4x-pooled' && isPrimarySeed;
  const isIn15SeedPanel = fitTier === 'fit-4x-pooled';
  const isAblationExtra = fitTier !== 'fit-4x-pooled';
  return freeze({
    fitTier,
    family,
    rho,
    candidate,
    seed,
    roleKey: `${fitTier}|${family}|${rho}|${candidate}|${seed}`,
    isPrimaryConfirmatory,
    isIn15SeedPanel,
    isAblationExtra,
    diagnosticOnly: !isPrimaryConfirmatory,
    purpose,
  });
}

export function stripRolePurpose(role) {
  return freeze({
    fitTier: role.fitTier,
    family: role.family,
    rho: role.rho,
    candidate: role.candidate,
    seed: role.seed,
    roleKey: role.roleKey,
    isPrimaryConfirmatory: role.isPrimaryConfirmatory,
    isIn15SeedPanel: role.isIn15SeedPanel,
    isAblationExtra: role.isAblationExtra,
    diagnosticOnly: role.diagnosticOnly,
  });
}

export const QUAL_ROLES = freeze([
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'C', rho: '0.20', candidate: 'D', purpose: 'baseline-low-rho-C' }),
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'C', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-1-high-rho-C' }),
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'V', rho: '0.20', candidate: 'D', purpose: 'stage3-eq3-comparable' }),
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'V', rho: '0.50', candidate: 'D', purpose: 'mid-rho-V' }),
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'V', rho: '0.80', candidate: 'M', purpose: 'GAP-5C-1-high-rho-V-M' }),
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'V', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-1-heaviest-role' }),
  makeQualRole({ fitTier: 'fit-1x-seg1', family: 'V', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-2-ablation-1x-V' }),
  makeQualRole({ fitTier: 'fit-2x-seg1-2', family: 'C', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-2-ablation-2x-C' }),
]);

export const PEAK_COMMIT_TELEMETRY_ROLES = freeze([
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'V', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-1-peak-V-0.80-D' }),
  makeQualRole({ fitTier: 'fit-4x-pooled', family: 'C', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-1-peak-C-0.80-D' }),
  makeQualRole({ fitTier: 'fit-1x-seg1', family: 'V', rho: '0.80', candidate: 'D', purpose: 'GAP-5C-1-peak-ablation-V-0.80-D' }),
]);

function round2(n) {
  return Math.round(n * 100) / 100;
}

function isFiniteNonNeg(n) {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

function meanOf(xs) {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

/**
 * Computes weighted 252-role wall projection:
 *   84 * mean(0.20) + 84 * mean(0.50) + 84 * mean(0.80)
 * Fails closed (`ok: false`) if any rho bucket is missing or has non-finite timings.
 */
export function compute252WallProjection(liveRoles) {
  if (!Array.isArray(liveRoles) || liveRoles.length === 0) {
    return freeze({ ok: false, reason: 'NO_LIVE_ROLES' });
  }
  const rhos = ['0.20', '0.50', '0.80'];
  const byRho = {};
  const allTotal = [];
  const allBrokerCreate = [];
  const allObserve = [];

  for (const r of liveRoles) {
    if (!r || !rhos.includes(r.rho)) {
      return freeze({ ok: false, reason: `INVALID_ROLE_RHO:${String(r?.rho)}` });
    }
    if (!isFiniteNonNeg(r.totalRoleMs) || !isFiniteNonNeg(r.brokerCreateMs) || !isFiniteNonNeg(r.observeMs)) {
      return freeze({ ok: false, reason: `NON_FINITE_ROLE_TIMING:${String(r.roleKey)}` });
    }
    if (!byRho[r.rho]) byRho[r.rho] = [];
    byRho[r.rho].push(r);
    allTotal.push(r.totalRoleMs);
    allBrokerCreate.push(r.brokerCreateMs);
    allObserve.push(r.observeMs);
  }

  for (const rho of rhos) {
    if (!byRho[rho] || byRho[rho].length === 0) {
      return freeze({ ok: false, reason: `MISSING_RHO_BUCKET:${rho}` });
    }
  }

  const bucketStats = {};
  let weightedProjected252WallMs = 0;
  let weightedBrokerCreate252Ms = 0;
  let weightedObserve252Ms = 0;
  for (const rho of rhos) {
    const items = byRho[rho];
    const meanTotalMs = meanOf(items.map(x => x.totalRoleMs));
    const meanBrokerCreateMs = meanOf(items.map(x => x.brokerCreateMs));
    const meanObserveMs = meanOf(items.map(x => x.observeMs));
    bucketStats[rho] = freeze({
      count: items.length,
      meanTotalMs: round2(meanTotalMs),
      meanBrokerCreateMs: round2(meanBrokerCreateMs),
      meanObserveMs: round2(meanObserveMs),
      maxTotalMs: round2(Math.max(...items.map(x => x.totalRoleMs))),
    });
    weightedProjected252WallMs += QUAL_CONSTANTS.registeredRolesPerRho * meanTotalMs;
    weightedBrokerCreate252Ms += QUAL_CONSTANTS.registeredRolesPerRho * meanBrokerCreateMs;
    weightedObserve252Ms += QUAL_CONSTANTS.registeredRolesPerRho * meanObserveMs;
  }

  const maxRoleMs = Math.max(...allTotal);
  const worstCase252WallMs = QUAL_CONSTANTS.registeredTotalRoles * maxRoleMs;
  const meanRoleMs = weightedProjected252WallMs / QUAL_CONSTANTS.registeredTotalRoles;
  const roundedWeightedMs = round2(weightedProjected252WallMs);
  const roundedWorstMs = round2(worstCase252WallMs);
  const fitsWithinConservativeBudget = roundedWeightedMs <= QUAL_CONSTANTS.projected252SlotBudgetMs;
  const fitsWithinHardTwoSlotWindow = roundedWeightedMs <= QUAL_CONSTANTS.effectiveTwoSlotWindowMs;
  const projectedRolesPerSlotAt225s = meanRoleMs > 0 ? Math.floor(QUAL_CONSTANTS.perSlotEffectiveWindowMs / meanRoleMs) : 0;
  const estimatedSlotsNeeded =
    meanRoleMs > 0 ? Math.ceil(roundedWeightedMs / QUAL_CONSTANTS.perSlotEffectiveWindowMs) : null;

  return freeze({
    ok: true,
    reason: null,
    roleCountSampled: liveRoles.length,
    rolesPerRhoWeight: QUAL_CONSTANTS.registeredRolesPerRho,
    byRho: freeze(bucketStats),
    meanRoleMs: round2(meanRoleMs),
    meanBrokerCreateMs: round2(meanOf(allBrokerCreate)),
    meanObserveMs: round2(meanOf(allObserve)),
    maxRoleMs: round2(maxRoleMs),
    weightedProjected252WallMs: roundedWeightedMs,
    weightedBrokerCreate252Ms: round2(weightedBrokerCreate252Ms),
    weightedObserve252Ms: round2(weightedObserve252Ms),
    worstCase252WallMs: roundedWorstMs,
    conservativeBudgetMs: QUAL_CONSTANTS.projected252SlotBudgetMs,
    effectiveTwoSlotWindowMs: QUAL_CONSTANTS.effectiveTwoSlotWindowMs,
    fitsWithinConservativeBudget,
    fitsWithinHardTwoSlotWindow,
    projectedRolesPerSlotAt225s,
    estimatedSlotsNeeded,
  });
}

function isCleanLiveRole(r) {
  return (
    r != null &&
    r.ok === true &&
    r.clean === true &&
    r.brokerTerminationVerified === true &&
    r.studyLockRetained === false &&
    r.liveQualifiedPort === true
  );
}

/**
 * Strictly evaluates GAP-5C-1..GAP-5C-4 from probe telemetry.
 */
export function evaluateStage5cQualGaps({
  liveRoles = [],
  peakCommitTelemetry = [],
  wallProjection = null,
  monitorSummary = null,
  monitorValidationOk = false,
} = {}) {
  const safeLive = Array.isArray(liveRoles) ? liveRoles : [];
  const safePeak = Array.isArray(peakCommitTelemetry) ? peakCommitTelemetry : [];

  // GAP-5C-1: rho=0.80 PeakJobCommitBytes <= 192 MiB and clean live-qualified broker completion
  const expectedHighRhoKeys = QUAL_ROLES.filter(r => r.rho === '0.80').map(r => r.roleKey);
  const highRhoRoles = safeLive.filter(r => r?.rho === '0.80');
  const highRhoAllPresent = expectedHighRhoKeys.every(k => highRhoRoles.some(r => r.roleKey === k));
  const highRhoLiveOk = highRhoAllPresent && highRhoRoles.every(isCleanLiveRole);

  const expectedPeakKeys = PEAK_COMMIT_TELEMETRY_ROLES.map(r => r.roleKey);
  const peakAllPresent = expectedPeakKeys.every(k => safePeak.some(p => p?.roleKey === k));
  const peakValid =
    peakAllPresent &&
    safePeak.every(
      p =>
        p != null &&
        p.ok === true &&
        p.clean === true &&
        p.brokerTerminationVerified === true &&
        p.peakCommitOk === true &&
        typeof p.peakJobCommitBytes === 'number' &&
        Number.isFinite(p.peakJobCommitBytes) &&
        p.peakJobCommitBytes > 0 &&
        p.peakJobCommitBytes <= QUAL_CONSTANTS.peakJobCommitCeilingBytes &&
        p.frameValidationOk === true
    );
  const measuredBytes = safePeak
    .map(p => p?.peakJobCommitBytes)
    .filter(n => typeof n === 'number' && Number.isFinite(n) && n > 0);
  const maxPeakJobCommitBytes = measuredBytes.length > 0 ? Math.max(...measuredBytes) : null;
  const maxPeakJobCommitMiB = maxPeakJobCommitBytes !== null ? round2(maxPeakJobCommitBytes / 1048576) : null;
  const minHeadroomMiB =
    maxPeakJobCommitBytes !== null
      ? round2((QUAL_CONSTANTS.peakJobCommitCeilingBytes - maxPeakJobCommitBytes) / 1048576)
      : null;

  const gap1Pass = highRhoLiveOk && peakValid;
  const gap1 = freeze({
    id: 'GAP-5C-1',
    pass: gap1Pass,
    status: gap1Pass ? 'CLOSED_QUALIFIED' : 'OPEN_BLOCKING',
    highRhoAllPresent,
    highRhoLiveOk,
    peakAllPresent,
    peakValid,
    maxPeakJobCommitBytes,
    maxPeakJobCommitMiB,
    ceilingBytes: QUAL_CONSTANTS.peakJobCommitCeilingBytes,
    minHeadroomMiB,
  });

  // GAP-5C-2: real stage5-offline-worker.mjs live smoke across all 8 roles incl. 2 distinct ablation tiers
  const expectedAllKeys = QUAL_ROLES.map(r => r.roleKey);
  const allRolesPresent = expectedAllKeys.every(k => safeLive.some(r => r.roleKey === k));
  const allFramesOk =
    allRolesPresent &&
    safeLive.every(
      r =>
        isCleanLiveRole(r) &&
        r.frameValidationOk === true &&
        r.workerStatus === 'SUCCESS' &&
        r.withinRecordCap === true &&
        Number.isSafeInteger(r.compactBytes) &&
        r.compactBytes > 0 &&
        r.compactBytes <= QUAL_CONSTANTS.maxOfflineRecordBytes &&
        typeof r.expectedProfileFitHash === 'string' &&
        HEX64_RE.test(r.expectedProfileFitHash) &&
        typeof r.expectedRateAnchorFitHash === 'string' &&
        HEX64_RE.test(r.expectedRateAnchorFitHash) &&
        r.recordFitHash === r.expectedProfileFitHash
    );
  const expectedAblationKeys = QUAL_ROLES.filter(r => r.isAblationExtra).map(r => r.roleKey);
  const ablationRoles = safeLive.filter(r => expectedAblationKeys.includes(r?.roleKey));
  const ablationDistinctOk =
    ablationRoles.length === expectedAblationKeys.length &&
    ablationRoles.every(
      r =>
        r.profileDiffersFromAnchor === true &&
        r.expectedProfileFitHash !== r.expectedRateAnchorFitHash &&
        r.recordFitHash === r.expectedProfileFitHash
    );
  const maxCompactBytes =
    safeLive.length > 0 && safeLive.every(r => Number.isSafeInteger(r?.compactBytes))
      ? Math.max(...safeLive.map(r => r.compactBytes))
      : null;

  const gap2Pass = allFramesOk && ablationDistinctOk;
  const gap2 = freeze({
    id: 'GAP-5C-2',
    pass: gap2Pass,
    status: gap2Pass ? 'CLOSED_QUALIFIED' : 'OPEN_BLOCKING',
    allRolesPresent,
    allFramesOk,
    ablationDistinctOk,
    maxCompactBytes,
    recordByteCap: QUAL_CONSTANTS.maxOfflineRecordBytes,
  });

  // GAP-5C-3: weighted 252-role 2-slot wall-time budget <= 420 s
  const gap3Pass =
    wallProjection != null &&
    wallProjection.ok === true &&
    wallProjection.fitsWithinConservativeBudget === true;
  const gap3 = freeze({
    id: 'GAP-5C-3',
    pass: gap3Pass,
    status: gap3Pass
      ? 'CLOSED_QUALIFIED'
      : wallProjection?.ok === true
        ? 'OPEN_TIMING_BUDGET_EXCEEDED'
        : 'OPEN_BLOCKING',
    weightedProjected252WallMs: wallProjection?.weightedProjected252WallMs ?? null,
    weightedBrokerCreate252Ms: wallProjection?.weightedBrokerCreate252Ms ?? null,
    weightedObserve252Ms: wallProjection?.weightedObserve252Ms ?? null,
    worstCase252WallMs: wallProjection?.worstCase252WallMs ?? null,
    conservativeBudgetMs: QUAL_CONSTANTS.projected252SlotBudgetMs,
    effectiveTwoSlotWindowMs: QUAL_CONSTANTS.effectiveTwoSlotWindowMs,
    projectedRolesPerSlotAt225s: wallProjection?.projectedRolesPerSlotAt225s ?? null,
    estimatedSlotsNeeded: wallProjection?.estimatedSlotsNeeded ?? null,
    projectionReason: wallProjection?.reason ?? null,
  });

  // GAP-5C-4: live during-slot RAM/AC/gap monitor across multi-role broker execution
  const m = monitorSummary ?? {};
  const sampleCountOk = Number.isSafeInteger(m.sampleCount) && m.sampleCount >= 1;
  const ramOk = typeof m.minFreeMiB === 'number' && Number.isFinite(m.minFreeMiB) && m.minFreeMiB >= QUAL_CONSTANTS.minAvailableDuringMiB;
  const gapOk = typeof m.maxGapMs === 'number' && Number.isFinite(m.maxGapMs) && m.maxGapMs <= QUAL_CONSTANTS.maxMonitorGapMs;
  const acOk = m.allAcOnline === true;
  const gap4Pass = monitorValidationOk === true && sampleCountOk && ramOk && gapOk && acOk;
  const gap4 = freeze({
    id: 'GAP-5C-4',
    pass: gap4Pass,
    status: gap4Pass ? 'CLOSED_QUALIFIED' : 'OPEN_BLOCKING',
    monitorValidationOk: monitorValidationOk === true,
    sampleCount: m.sampleCount ?? 0,
    minFreeMiB: m.minFreeMiB ?? null,
    minAllowedMiB: QUAL_CONSTANTS.minAvailableDuringMiB,
    maxGapMs: m.maxGapMs ?? null,
    maxAllowedGapMs: QUAL_CONSTANTS.maxMonitorGapMs,
    allAcOnline: acOk,
    monitorError: m.error ?? null,
  });

  const gaps = freeze({
    'GAP-5C-1': gap1,
    'GAP-5C-2': gap2,
    'GAP-5C-3': gap3,
    'GAP-5C-4': gap4,
  });
  const failedGaps = Object.values(gaps).filter(g => !g.pass).map(g => g.id);
  const overallVerdict =
    failedGaps.length === 0 ? 'PASS_STAGE5C_QUAL_ALL_4_GAPS_CLOSED' : 'FAIL_STAGE5C_QUAL_GAPS_REMAIN';

  return freeze({
    overallVerdict,
    allPassed: failedGaps.length === 0,
    failedGaps: freeze(failedGaps),
    gaps,
  });
}
