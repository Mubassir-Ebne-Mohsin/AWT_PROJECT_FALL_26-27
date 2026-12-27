import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_PHASE_DURATIONS,
  CONFIRMATORY_VERSION,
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
