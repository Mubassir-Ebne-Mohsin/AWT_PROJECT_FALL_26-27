import { targetDuration, uniform } from '../service-variability-r2/plan.mjs';
import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_PHASE_DURATIONS,
  CONFIRMATORY_VERSION,
  OPTION_C_SCHEMA_BOUNDS,
  RULES,
  canonical,
  check,
  freeze,
  hash,
} from './contract.mjs';

const FIT_ID_RE = /^fit\/(C|V)\/(1|2|3|4)$/;
const HELDOUT_ID_RE = /^heldout\/(C|V)\/(0\.20|0\.50|0\.80)\/(1|2|3)$/;

/**
 * Deterministic plan for all 26 fresh physical captures in exact balanced V2 order.
 * Validates identity, seed binding, exposure, and registered phase durations before any execution.
 */
export function buildConfirmatoryPhysicalPlan(design, { pooledFitTotalMeanMsByFamily = null } = {}) {
  const sp = design.seedPolicy;
  const pp = design.physicalPlan;

  const fitSeedById = new Map(sp.fitStreamSeeds.map(e => [e.cellId, e]));
  const heldoutSeedById = new Map(sp.heldoutStreamSeeds.map(e => [e.cellId, e]));

  const fitUnits = [];
  const seenFit = new Set();
  for (const batch of pp.fitBatches) {
    check(
      batch.warmupMs === CONFIRMATORY_PHASE_DURATIONS.fit.warmupMs &&
        batch.measurementMs === CONFIRMATORY_PHASE_DURATIONS.fit.measurementMs &&
        batch.drainMs === CONFIRMATORY_PHASE_DURATIONS.fit.drainMs &&
        batch.rateRps === CONFIRMATORY_PHASE_DURATIONS.fit.rateRps,
      `FIT_PHASE_MISMATCH:${batch.batchId}`
    );
    batch.order.forEach((cellId, positionInBatch) => {
      const m = FIT_ID_RE.exec(cellId);
      check(m != null, `FIT_CELL_ID_INVALID:${cellId}`);
      check(!seenFit.has(cellId), `FIT_DUPLICATE_CELL:${cellId}`);
      seenFit.add(cellId);
      const seedEntry = fitSeedById.get(cellId);
      check(seedEntry != null && seedEntry.family === m[1] && seedEntry.segment === Number(m[2]), `FIT_SEED_BINDING_MISSING:${cellId}`);
      const totalWorkMs = batch.warmupMs + batch.measurementMs + batch.drainMs;
      check(totalWorkMs === CONFIRMATORY_PHASE_DURATIONS.fit.totalMs && totalWorkMs <= CONFIRMATORY_LIMITS.maxSingleWorkMs, `FIT_WORK_INVALID:${cellId}`);
      fitUnits.push({
        unitId: cellId,
        batchId: batch.batchId,
        positionInBatch,
        phase: 'fit',
        family: m[1],
        segment: Number(m[2]),
        rho: null,
        rep: null,
        window: null,
        streamSeed: seedEntry.seed,
        seedKey: seedEntry.key,
        rateRps: batch.rateRps,
        warmupMs: batch.warmupMs,
        measurementMs: batch.measurementMs,
        drainMs: batch.drainMs,
        deadlineMs: 2000,
        waitingCapacity: 100,
        plannedWorkMs: totalWorkMs,
      });
    });
  }
  check(fitUnits.length === 8, 'FIT_UNIT_COUNT_INVALID');

  const heldoutUnits = [];
  const seenHeldout = new Set();
  for (const batch of pp.heldoutBatches) {
    batch.order.forEach((cellId, positionInBatch) => {
      const m = HELDOUT_ID_RE.exec(cellId);
      check(m != null, `HELDOUT_CELL_ID_INVALID:${cellId}`);
      check(!seenHeldout.has(cellId), `HELDOUT_DUPLICATE_CELL:${cellId}`);
      seenHeldout.add(cellId);
      const family = m[1];
      const rhoStr = m[2];
      const rhoNum = Number(rhoStr);
      const rep = Number(m[3]);
      const seedEntry = heldoutSeedById.get(cellId);
      check(
        seedEntry != null && seedEntry.family === family && seedEntry.rho === rhoStr && seedEntry.rep === rep,
        `HELDOUT_SEED_BINDING_MISSING:${cellId}`
      );
      const exp = family === 'C' ? CONFIRMATORY_PHASE_DURATIONS.heldoutC : CONFIRMATORY_PHASE_DURATIONS.heldoutV;
      const measMs = batch.measurementMsByFamily[family];
      check(
        batch.warmupMs === exp.warmupMs && measMs === exp.measurementMs && batch.drainMs === exp.drainMs,
        `HELDOUT_PHASE_MISMATCH:${cellId}`
      );
      const totalWorkMs = batch.warmupMs + measMs + batch.drainMs;
      check(totalWorkMs === exp.totalMs && totalWorkMs <= CONFIRMATORY_LIMITS.maxSingleWorkMs, `HELDOUT_WORK_INVALID:${cellId}`);

      let rateRps = null;
      if (pooledFitTotalMeanMsByFamily != null) {
        const meanMs = pooledFitTotalMeanMsByFamily[family];
        check(typeof meanMs === 'number' && Number.isFinite(meanMs) && meanMs > 0, `HELDOUT_RATE_ANCHOR_INVALID:${family}`);
        rateRps = (rhoNum * 1000) / meanMs;
      }

      const window = positionInBatch < 2 ? 'early' : positionInBatch < 4 ? 'middle' : 'late';
      heldoutUnits.push({
        unitId: cellId,
        batchId: batch.batchId,
        positionInBatch,
        phase: 'heldout',
        family,
        segment: null,
        rho: rhoStr,
        rhoNum,
        rep,
        window,
        streamSeed: seedEntry.seed,
        seedKey: seedEntry.key,
        rateRps,
        warmupMs: batch.warmupMs,
        measurementMs: measMs,
        drainMs: batch.drainMs,
        deadlineMs: 2000,
        waitingCapacity: 100,
        plannedWorkMs: totalWorkMs,
      });
    });
  }
  check(heldoutUnits.length === 18, 'HELDOUT_UNIT_COUNT_INVALID');

  const allUnits = [...fitUnits, ...heldoutUnits];
  const totalPlannedWorkMs = allUnits.reduce((sum, u) => sum + u.plannedWorkMs, 0);
  check(allUnits.length === 26 && totalPlannedWorkMs === 5981000, 'PHYSICAL_PLAN_TOTALS_INVALID');

  const body = {
    version: CONFIRMATORY_VERSION,
    fitUnits,
    heldoutUnits,
    totalUnits: allUnits.length,
    totalPlannedWorkMs,
    batchOrder: ['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3'],
  };
  return freeze({ ...body, planHash: hash(body) });
}

/**
 * Deterministic plan for all 252 UNIQUE offline prediction records across 6 logical batches of 42:
 * - 180 records for the 15-seed sensitivity panel on fit-4x-pooled (2 x 3 x 2 x 15),
 *   WHICH INCLUDES the 36 primary 3-seed records (never redispatched or double-counted).
 * - 72 additional ablation records for fit-1x-seg1 and fit-2x-seg1-2 on the 3 primary seeds
 *   (2 tiers x 2 families x 3 loads x 2 candidates x 3 primary seeds).
 */
export function buildConfirmatoryOfflinePlan(design) {
  const primarySeeds = design.seedPolicy.confirmPredictionSeeds.map(e => e.seed);
  const diagSeeds = design.seedPolicy.diagnosticSeedPanel.map(e => e.seed);
  check(primarySeeds.length === 3 && diagSeeds.length === 12, 'OFFLINE_SEED_COUNTS_INVALID');
  const panel15Seeds = [...primarySeeds, ...diagSeeds];
  check(new Set(panel15Seeds).size === 15, 'OFFLINE_SEED_COLLISION');

  const families = ['C', 'V'];
  const rhos = ['0.20', '0.50', '0.80'];
  const candidates = ['M', 'D'];
  const records = [];
  const seenRoleKeys = new Set();

  const pushRecord = (entry) => {
    const roleKey = `${entry.fitTier}|${entry.family}|${entry.rho}|${entry.candidate}|${entry.seed}`;
    check(!seenRoleKeys.has(roleKey), `DUPLICATE_OFFLINE_ROLE_KEY:${roleKey}`);
    seenRoleKeys.add(roleKey);
    records.push({ ...entry, roleKey });
  };

  // 180 records: 15-seed panel on locked primary fit-4x-pooled (includes 36 primary records)
  for (const family of families) {
    for (const rho of rhos) {
      for (const candidate of candidates) {
        for (const seed of panel15Seeds) {
          const isPrimarySeed = primarySeeds.includes(seed);
          pushRecord({
            fitTier: 'fit-4x-pooled',
            family,
            rho,
            candidate,
            seed,
            isPrimaryConfirmatory: isPrimarySeed,
            isIn15SeedPanel: true,
            isAblationExtra: false,
            diagnosticOnly: !isPrimarySeed,
          });
        }
      }
    }
  }

  // 72 additional records: 1x and 2x ablation tiers on the 3 primary confirmatory seeds
  for (const fitTier of ['fit-1x-seg1', 'fit-2x-seg1-2']) {
    for (const family of families) {
      for (const rho of rhos) {
        for (const candidate of candidates) {
          for (const seed of primarySeeds) {
            pushRecord({
              fitTier,
              family,
              rho,
              candidate,
              seed,
              isPrimaryConfirmatory: false,
              isIn15SeedPanel: false,
              isAblationExtra: true,
              diagnosticOnly: true,
            });
          }
        }
      }
    }
  }

  const primaryCount = records.filter(r => r.isPrimaryConfirmatory).length;
  const panelCount = records.filter(r => r.isIn15SeedPanel).length;
  const ablationExtraCount = records.filter(r => r.isAblationExtra).length;
  check(primaryCount === 36, `PRIMARY_RECORD_COUNT_INVALID:${primaryCount}`);
  check(panelCount === 180, `PANEL_RECORD_COUNT_INVALID:${panelCount}`);
  check(ablationExtraCount === 72, `ABLATION_EXTRA_COUNT_INVALID:${ablationExtraCount}`);
  check(records.length === 252, `OFFLINE_TOTAL_INVALID:${records.length}`);

  const batches = [];
  for (let i = 0; i < 6; i++) {
    const slice = records.slice(i * 42, (i + 1) * 42);
    check(slice.length === 42, 'OFFLINE_BATCH_SIZE_INVALID');
    batches.push({
      batchId: `offline-${i + 1}`,
      records: slice,
      workHash: hash(slice.map(r => r.roleKey)),
    });
  }

  const body = {
    version: CONFIRMATORY_VERSION,
    totalUniqueRecords: records.length,
    primaryConfirmatoryRecords: primaryCount,
    panel15SeedRecords: panelCount,
    ablationExtraRecords: ablationExtraCount,
    batches,
  };
  return freeze({ ...body, planHash: hash(body) });
}

/**
 * Generates the exact canonical arrival plan for ONE confirmatory capture (fit or heldout)
 * using the same reference PRNG and service-target functions from service-variability-r2/plan.mjs.
 * Never clamps fitted means, never renormalizes loads, and enforces the compact arrival byte bound.
 */
export function generateConfirmatoryCapturePlan(unit, lockedFit = null) {
  check(unit && typeof unit === 'object', 'CAPTURE_UNIT_REQUIRED');
  check(unit.phase === 'fit' || unit.phase === 'heldout', `CAPTURE_PHASE_INVALID:${unit.phase}`);
  check(unit.family === 'C' || unit.family === 'V', `CAPTURE_FAMILY_INVALID:${unit.family}`);
  check(Number.isInteger(unit.streamSeed) && unit.streamSeed >= 0 && unit.streamSeed <= 4294967295, `CAPTURE_SEED_INVALID:${unit.unitId}`);

  let rateRps;
  let fitHash = null;
  if (unit.phase === 'fit') {
    rateRps = CONFIRMATORY_PHASE_DURATIONS.fit.rateRps;
  } else {
    check(
      lockedFit != null &&
        lockedFit.isPrimaryFit === true &&
        lockedFit.lockedBeforeHeldout === true &&
        lockedFit.family === unit.family,
      `HELDOUT_LOCKED_FIT_INVALID:${unit.unitId}`
    );
    check(
      typeof lockedFit.totalMeanMs === 'number' &&
        Number.isFinite(lockedFit.totalMeanMs) &&
        lockedFit.totalMeanMs > 0,
      `HELDOUT_LOCKED_FIT_MEAN_INVALID:${unit.unitId}`
    );
    check(typeof lockedFit.fitHash === 'string' && /^[a-f0-9]{64}$/.test(lockedFit.fitHash), `HELDOUT_LOCKED_FIT_HASH_INVALID:${unit.unitId}`);
    rateRps = (unit.rhoNum * 1000) / lockedFit.totalMeanMs;
    fitHash = lockedFit.fitHash;
  }

  const activeMs = unit.warmupMs + unit.measurementMs;
  const arrivals = [];
  let at = 0;
  for (let i = 0; ; i++) {
    at += (-Math.log1p(-uniform(unit.streamSeed, 'arrival', i)) * 1000) / rateRps;
    if (at >= activeMs) break;
    check(i < RULES.maxRoots, `ARRIVAL_ROOT_BUDGET:${unit.unitId}`);
    const entry = {
      id: i,
      scheduledMs: at,
      targetMs: targetDuration(unit.family, unit.streamSeed, i),
      stubTargetMs: 5,
    };
    const entryBytes = Buffer.byteLength(JSON.stringify(canonical(entry)) + ',', 'utf8');
    check(
      entryBytes <= OPTION_C_SCHEMA_BOUNDS.maxArrivalBytesCompact,
      `PLAN_ARRIVAL_COMPACT_CAP_EXCEEDED:${unit.unitId}:${i}:${entryBytes}`
    );
    arrivals.push(entry);
  }

  const body = {
    version: CONFIRMATORY_VERSION,
    cellId: unit.unitId,
    phase: unit.phase,
    family: unit.family,
    streamSeed: unit.streamSeed,
    rho: unit.phase === 'heldout' ? unit.rhoNum : null,
    rateRps,
    warmupMs: unit.warmupMs,
    measurementMs: unit.measurementMs,
    drainMs: unit.drainMs,
    deadlineMs: unit.deadlineMs ?? 2000,
    waitingCapacity: unit.waitingCapacity ?? 100,
    fitHash,
    arrivals,
  };
  const planHash = hash(body);
  const plan = { ...body, planHash };
  const serializedBytes = Buffer.byteLength(JSON.stringify(canonical(plan)) + '\n', 'utf8');
  return freeze({
    unitId: unit.unitId,
    batchId: unit.batchId,
    family: unit.family,
    rateRps,
    plan,
    arrivalCount: arrivals.length,
    serializedBytes,
    planHash,
  });
}

/**
 * Generates all 18 held-out plans in exact balanced execution order (heldout-1, heldout-2, heldout-3)
 * using lockedFitC for C captures and lockedFitV for V captures separately.
 */
export function generateAllHeldoutPlansFromLockedFits(design, { lockedFitC, lockedFitV }) {
  check(lockedFitC != null && lockedFitC.family === 'C' && lockedFitC.isPrimaryFit === true && lockedFitC.lockedBeforeHeldout === true, 'LOCKED_FIT_C_INVALID');
  check(lockedFitV != null && lockedFitV.family === 'V' && lockedFitV.isPrimaryFit === true && lockedFitV.lockedBeforeHeldout === true, 'LOCKED_FIT_V_INVALID');
  check(typeof lockedFitC.totalMeanMs === 'number' && Number.isFinite(lockedFitC.totalMeanMs) && lockedFitC.totalMeanMs > 0, 'LOCKED_FIT_C_MEAN_INVALID');
  check(typeof lockedFitV.totalMeanMs === 'number' && Number.isFinite(lockedFitV.totalMeanMs) && lockedFitV.totalMeanMs > 0, 'LOCKED_FIT_V_MEAN_INVALID');

  const physicalPlan = buildConfirmatoryPhysicalPlan(design, {
    pooledFitTotalMeanMsByFamily: {
      C: lockedFitC.totalMeanMs,
      V: lockedFitV.totalMeanMs,
    },
  });

  const orderedPlans = [];
  const plansByCellId = {};
  const planHashesByCellId = {};
  let totalHeldoutRoots = 0;
  let totalHeldoutPlanBytes = 0;

  for (const unit of physicalPlan.heldoutUnits) {
    const fit = unit.family === 'C' ? lockedFitC : lockedFitV;
    const generated = generateConfirmatoryCapturePlan(unit, fit);
    orderedPlans.push(generated);
    plansByCellId[unit.unitId] = generated;
    planHashesByCellId[unit.unitId] = generated.planHash;
    totalHeldoutRoots += generated.arrivalCount;
    totalHeldoutPlanBytes += generated.serializedBytes;
  }

  const aggregatePlanHash = hash({
    lockedFitCHash: lockedFitC.fitHash,
    lockedFitVHash: lockedFitV.fitHash,
    orderedPlanHashes: orderedPlans.map(p => ({ unitId: p.unitId, planHash: p.planHash, serializedBytes: p.serializedBytes, arrivalCount: p.arrivalCount })),
  });

  return freeze({
    physicalPlan,
    orderedPlans,
    plansByCellId,
    planHashesByCellId,
    totalHeldoutRoots,
    totalHeldoutPlanBytes,
    aggregatePlanHash,
  });
}
