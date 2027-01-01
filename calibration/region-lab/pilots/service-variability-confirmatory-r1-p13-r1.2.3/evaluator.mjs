import { compareMetrics } from '../service-variability-r2/analysis.mjs';
import { percentile } from '../service-variability-r2/contract.mjs';
import { computeTimingResiduals } from '../service-variability-followup-r1/analysis.mjs';
import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  REGISTERED_PRIMARY_SEEDS,
  RULES,
  check,
  freeze,
  hash,
  validateConfirmatoryOfflineMetrics,
} from './contract.mjs';

const HELDOUT_CELL_IDS = Object.freeze(
  ['C', 'V'].flatMap(f =>
    ['0.20', '0.50', '0.80'].flatMap(r =>
      [1, 2, 3].map(rep => `heldout/${f}/${r}/${rep}`)
    )
  )
);

/**
 * Strict primary confirmatory evaluator.
 * - Requires 26/26 engineering-valid fresh captures (8 fit + 18 held-out).
 * - Requires locked fit-4x-pooled hashes before held-out evaluation.
 * - Requires the exact 3 DISTINCT registered primary confirmatory seeds and all 36 DISTINCT
 *   primary M/D records (fit-4x-pooled x {C,V} x {0.20,0.50,0.80} x {M,D} x 3 seeds) before scoring.
 * - Requires 54/54 Candidate D passes across 18 held-out cells x 3 primary confirmatory seeds
 *   under all 27 unchanged R1/R2 rules.
 * - Requires exact C/M === C/D constant-control parity.
 * - Requires valueDecision === INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED.
 * - Keeps studyComplete, confirmatoryNumericalAccepted, releaseAccepted, and productionCalibrated distinct.
 * - Never lets secondary diagnostics (15-seed panel, 1x/2x ablation) override the primary verdict.
 */
export function evaluateConfirmatoryPrimary({
  physicalCaptures,
  lockedFitC,
  lockedFitV,
  primaryPredictionSeeds,
  primaryPredictionsByRoleKey,
}) {
  check(lockedFitC?.isPrimaryFit === true && lockedFitC?.lockedBeforeHeldout === true, 'PRIMARY_FIT_C_NOT_LOCKED');
  check(lockedFitV?.isPrimaryFit === true && lockedFitV?.lockedBeforeHeldout === true, 'PRIMARY_FIT_V_NOT_LOCKED');
  check(Array.isArray(primaryPredictionSeeds) && primaryPredictionSeeds.length === 3, 'PRIMARY_SEED_COUNT_INVALID');
  check(new Set(primaryPredictionSeeds).size === 3, 'PRIMARY_SEED_DUPLICATE');
  check(
    REGISTERED_PRIMARY_SEEDS.every(s => primaryPredictionSeeds.includes(s)),
    'PRIMARY_SEEDS_NOT_REGISTERED'
  );
  check(primaryPredictionsByRoleKey instanceof Map, 'PRIMARY_PREDICTIONS_MAP_REQUIRED');

  const reasons = [];

  // Independently verify all 36 DISTINCT primary M/D records BEFORE scoring the 18 held-out captures.
  const expectedPrimaryRoles = [];
  for (const family of ['C', 'V']) {
    for (const rho of ['0.20', '0.50', '0.80']) {
      for (const candidate of ['M', 'D']) {
        for (const seed of REGISTERED_PRIMARY_SEEDS) {
          expectedPrimaryRoles.push({
            fitTier: 'fit-4x-pooled',
            family,
            rho,
            candidate,
            seed,
            roleKey: `fit-4x-pooled|${family}|${rho}|${candidate}|${seed}`,
          });
        }
      }
    }
  }
  check(expectedPrimaryRoles.length === 36, 'EXPECTED_PRIMARY_ROLE_COUNT_INVALID');

  const verifiedPrimaryByKey = new Map();
  for (const role of expectedPrimaryRoles) {
    const rec = primaryPredictionsByRoleKey.get(role.roleKey);
    if (!rec || rec.status !== 'SUCCESS') {
      reasons.push(`MISSING_OR_FAILED_PRIMARY_RECORD:${role.roleKey}`);
      continue;
    }
    if (rec.seed !== undefined) check(rec.seed === role.seed, `PRIMARY_RECORD_IDENTITY_MISMATCH:${role.roleKey}:seed`);
    if (rec.family !== undefined) check(rec.family === role.family, `PRIMARY_RECORD_IDENTITY_MISMATCH:${role.roleKey}:family`);
    if (rec.rho !== undefined) check(rec.rho === role.rho, `PRIMARY_RECORD_IDENTITY_MISMATCH:${role.roleKey}:rho`);
    if (rec.candidate !== undefined) check(rec.candidate === role.candidate, `PRIMARY_RECORD_IDENTITY_MISMATCH:${role.roleKey}:candidate`);
    if (rec.fitTier !== undefined) check(rec.fitTier === role.fitTier, `PRIMARY_RECORD_IDENTITY_MISMATCH:${role.roleKey}:fitTier`);
    if (rec.roleKey !== undefined) check(rec.roleKey === role.roleKey, `PRIMARY_RECORD_IDENTITY_MISMATCH:${role.roleKey}:roleKey`);
    validateConfirmatoryOfflineMetrics(rec.metrics, role.roleKey);
    verifiedPrimaryByKey.set(role.roleKey, rec);
  }
  const distinctPrimaryRecordsValidCount = verifiedPrimaryByKey.size;

  const capById = new Map();
  for (const c of physicalCaptures ?? []) {
    check(!capById.has(c.cellId), `DUPLICATE_PHYSICAL_CAPTURE:${c.cellId}`);
    capById.set(c.cellId, c);
  }

  const allExpectedIds = [
    ...[1, 2, 3, 4].map(n => `fit/C/${n}`),
    ...[1, 2, 3, 4].map(n => `fit/V/${n}`),
    ...HELDOUT_CELL_IDS,
  ];
  let engineeringValidCount = 0;
  for (const id of allExpectedIds) {
    const cap = capById.get(id);
    if (!cap) {
      reasons.push(`MISSING_CAPTURE:${id}`);
      continue;
    }
    if (cap.engineeringValid === true && Array.isArray(cap.failures) && cap.failures.length === 0) {
      engineeringValidCount++;
    } else {
      reasons.push(`ENGINEERING_INVALID:${id}`);
    }
  }
  const all26EngineeringValid = engineeringValidCount === 26 && capById.size === 26;

  let candidateDPassCount = 0;
  let totalCandidateDChecks = 0;
  const improvementScores = [];
  const cellResults = [];

  for (const cellId of HELDOUT_CELL_IDS) {
    const cap = capById.get(cellId);
    if (!cap) continue;
    const [, family, rho] = cellId.split('/');
    const mMetricsList = [];
    const dMetricsList = [];
    const dComparisons = [];
    const mComparisons = [];

    for (const seed of REGISTERED_PRIMARY_SEEDS) {
      const mKey = `fit-4x-pooled|${family}|${rho}|M|${seed}`;
      const dKey = `fit-4x-pooled|${family}|${rho}|D|${seed}`;
      const mRec = verifiedPrimaryByKey.get(mKey);
      const dRec = verifiedPrimaryByKey.get(dKey);
      if (!mRec) {
        reasons.push(`MISSING_OR_FAILED_PREDICTION:${mKey}`);
        continue;
      }
      if (!dRec) {
        reasons.push(`MISSING_OR_FAILED_PREDICTION:${dKey}`);
        continue;
      }
      const mValid = validateConfirmatoryOfflineMetrics(mRec.metrics, mKey);
      const dValid = validateConfirmatoryOfflineMetrics(dRec.metrics, dKey);
      mMetricsList.push(mValid);
      dMetricsList.push(dValid);

      const cmpM = compareMetrics(cap.measured, mValid);
      const cmpD = compareMetrics(cap.measured, dValid);
      mComparisons.push(cmpM);
      dComparisons.push(cmpD);
      totalCandidateDChecks++;
      if (cmpD.status === 'PASS') candidateDPassCount++;
      else reasons.push(`PRIMARY_CHECK_FAIL:${cellId}:${seed}:${cmpD.reasons.join(',')}`);
    }

    if (family === 'C' && mMetricsList.length === 3 && dMetricsList.length === 3) {
      check(hash(mMetricsList) === hash(dMetricsList), `CONSTANT_CONTROL_PARITY_FAILED:${cellId}`);
    }
    if (/^heldout\/V\/0\.(50|80)\//.test(cellId) && mComparisons.length === 3 && dComparisons.length === 3) {
      if ([...mComparisons, ...dComparisons].every(x => x.p95RelativeError !== null)) {
        improvementScores.push({
          M: percentile(mComparisons.map(x => x.p95RelativeError), 0.5),
          D: percentile(dComparisons.map(x => x.p95RelativeError), 0.5),
        });
      }
    }
    cellResults.push({ cellId, dPassCount: dComparisons.filter(x => x.status === 'PASS').length, total: dComparisons.length });
  }

  let improvement = null;
  let valueDecision = 'INCONCLUSIVE';
  if (improvementScores.length === 6) {
    const M = improvementScores.reduce((s, x) => s + x.M, 0) / 6;
    const D = improvementScores.reduce((s, x) => s + x.D, 0) / 6;
    const rel = M > 0 ? (M - D) / M : null;
    improvement = { meanMedianP95ErrorM: M, meanMedianP95ErrorD: D, relativeReduction: rel };
    valueDecision =
      M < RULES.materialGapFloor
        ? 'NO_MATERIAL_GAP_DEMONSTRATED'
        : rel >= RULES.improvementRelative
          ? 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED'
          : 'MODEL_OR_PROFILE_GAP_OBSERVED';
  }
  if (valueDecision !== 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED') {
    reasons.push(`VALUE_DECISION:${valueDecision}`);
  }

  const studyComplete =
    allExpectedIds.every(id => capById.has(id)) &&
    distinctPrimaryRecordsValidCount === 36 &&
    totalCandidateDChecks === 54;
  const confirmatoryNumericalAccepted =
    studyComplete &&
    all26EngineeringValid &&
    distinctPrimaryRecordsValidCount === 36 &&
    candidateDPassCount === CONFIRMATORY_LIMITS.requiredPrimaryPasses &&
    totalCandidateDChecks === CONFIRMATORY_LIMITS.totalPrimaryChecks &&
    valueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED' &&
    reasons.length === 0;

  return freeze({
    version: CONFIRMATORY_VERSION,
    studyComplete,
    all26EngineeringValid,
    engineeringValidCount,
    distinctPrimarySeedsCount: REGISTERED_PRIMARY_SEEDS.length,
    distinctPrimaryRecordsExpected: 36,
    distinctPrimaryRecordsValidCount,
    candidateDPassCount,
    totalCandidateDChecks,
    valueDecision,
    improvement,
    confirmatoryNumericalAccepted,
    // Always false regardless of confirmatory pass: separate approval required.
    releaseAccepted: false,
    productionCalibrated: false,
    secondaryDiagnosticsCanOverridePrimary: false,
    historicalCampaignRewritten: false,
    reasons,
    cells: cellResults,
    lockedFitCHash: lockedFitC.fitHash,
    lockedFitVHash: lockedFitV.fitHash,
  });
}

/**
 * Reconciles all 252 unique offline records (180 panel records INCLUDING the 36 primary records
 * + 72 extra 1x/2x ablation records) with zero redispatch or double-counting, and computes
 * non-overriding diagnostics plus the 26-capture timing-residual audit.
 */
export function evaluateConfirmatoryDiagnostics({
  offlinePlan,
  retainedRecordsByRoleKey,
  physicalCaptures,
}) {
  const expectedRoleKeys = new Set(offlinePlan.batches.flatMap(b => b.records.map(r => r.roleKey)));
  check(expectedRoleKeys.size === 252, 'EXPECTED_OFFLINE_ROLE_COUNT_INVALID');

  const missingKeys = [];
  const unexpectedKeys = [];
  for (const k of expectedRoleKeys) {
    if (!retainedRecordsByRoleKey.has(k)) missingKeys.push(k);
  }
  for (const k of retainedRecordsByRoleKey.keys()) {
    if (!expectedRoleKeys.has(k)) unexpectedKeys.push(k);
  }
  const all252Present = missingKeys.length === 0 && unexpectedKeys.length === 0;
  let retainedSuccessCount = 0;
  let retainedErrorCount = 0;
  for (const k of expectedRoleKeys) {
    const rec = retainedRecordsByRoleKey.get(k);
    if (!rec) continue;
    if (rec.status === 'SUCCESS') retainedSuccessCount++;
    else if (rec.status === 'ERROR') retainedErrorCount++;
  }
  const all252Succeeded = all252Present && retainedSuccessCount === 252 && retainedErrorCount === 0;

  let primaryInPanelCount = 0;
  let panel15Count = 0;
  let ablationExtraCount = 0;
  for (const b of offlinePlan.batches) {
    for (const r of b.records) {
      if (r.isPrimaryConfirmatory) primaryInPanelCount++;
      if (r.isIn15SeedPanel) panel15Count++;
      if (r.isAblationExtra) ablationExtraCount++;
    }
  }
  check(primaryInPanelCount === 36 && panel15Count === 180 && ablationExtraCount === 72, 'OFFLINE_RECONCILIATION_COUNTS_INVALID');

  const timingResiduals = [];
  for (const cap of physicalCaptures ?? []) {
    if (Array.isArray(cap.rows) && cap.rows.some(r => r.outcome === 'SUCCESS')) {
      timingResiduals.push({
        cellId: cap.cellId,
        residuals: computeTimingResiduals({ cellId: cap.cellId }, cap.rows),
      });
    }
  }

  return freeze({
    version: CONFIRMATORY_VERSION,
    diagnosticOnly: true,
    canOverridePrimary: false,
    causalClaim: 'NONE_DESCRIPTIVE_ONLY',
    coverage: {
      expectedUniqueRecords: 252,
      retainedUniqueRecords: retainedRecordsByRoleKey.size,
      primaryReusedWithoutDoubleCount: primaryInPanelCount,
      panel15SeedRecords: panel15Count,
      ablationExtraRecords: ablationExtraCount,
      missingKeys,
      unexpectedKeys,
      all252Present,
      retainedSuccessCount,
      retainedErrorCount,
      all252Succeeded,
    },
    timingResidualCaptureCount: timingResiduals.length,
    timingResiduals,
  });
}
