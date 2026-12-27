import { CELL_ORDER } from '../service-variability-r2/plan.mjs';
import { correlation, mean } from '../service-variability-diagnostics-r1/uncertainty.mjs';
import { check, freeze } from './contract.mjs';

/**
 * Balanced two-way algebraic decomposition for a complete B x S matrix y[b][s].
 * Rejects/marks UNAVAILABLE on any missing, null, undefined, non-finite, or ragged cell.
 */
export function decomposeFiniteGrid(grid, { strict = false } = {}) {
  const fail = (reason, detail = {}) => {
    if (strict) throw new Error(reason);
    return freeze({ status: 'UNAVAILABLE', reason, ...detail, acceptanceEffect: 'NONE' });
  };
  if (!Array.isArray(grid) || grid.length === 0) return fail('INCOMPLETE_GRID_DECOMPOSITION', { missingCells: ['EMPTY_GRID'] });
  const S = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (S === 0) return fail('INCOMPLETE_GRID_DECOMPOSITION', { missingCells: ['EMPTY_COLUMNS'] });

  const missingCells = [];
  for (let b = 0; b < grid.length; b++) {
    if (!Array.isArray(grid[b]) || grid[b].length !== S) {
      missingCells.push(`ROW_LENGTH:${b}`);
      continue;
    }
    for (let s = 0; s < S; s++) {
      const v = grid[b][s];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        missingCells.push(`${b}:${s}`);
      }
    }
  }
  if (missingCells.length > 0) return fail('INCOMPLETE_GRID_DECOMPOSITION', { missingCells });

  const B = grid.length;
  const rowMeans = grid.map(row => mean(row));
  const colMeans = Array.from({ length: S }, (_, s) => mean(grid.map(row => row[s])));
  const overallMean = mean(rowMeans);

  let fitSum = 0;
  for (let b = 0; b < B; b++) fitSum += (rowMeans[b] - overallMean) ** 2;
  const fit = fitSum / B;

  let seedSum = 0;
  for (let s = 0; s < S; s++) seedSum += (colMeans[s] - overallMean) ** 2;
  const seed = seedSum / S;

  let intSum = 0;
  let totalSum = 0;
  for (let b = 0; b < B; b++) {
    for (let s = 0; s < S; s++) {
      const y = grid[b][s];
      intSum += (y - rowMeans[b] - colMeans[s] + overallMean) ** 2;
      totalSum += (y - overallMean) ** 2;
    }
  }
  const interaction = intSum / (B * S);
  const total = totalSum / (B * S);
  check(Math.abs((fit + seed + interaction) - total) <= 1e-12 * Math.max(1, total), 'DECOMPOSITION_IDENTITY_FAILED');

  return freeze({
    status: 'OK',
    fitCount: B,
    seedCount: S,
    overallMean,
    rowMeans,
    colMeans,
    fit,
    seed,
    interaction,
    total,
    classification: 'FINITE_GRID_ALGEBRAIC_DECOMPOSITION_NOT_COVERAGE',
    acceptanceEffect: 'NONE',
  });
}

/**
 * Separates dispatch lag, queue wait, app overshoot, stub overshoot, and hold overhead
 * without double-counting. Descriptive only; no causal timing-drift claim.
 */
export function computeTimingResiduals(plan, rows) {
  check(plan && Array.isArray(rows) && rows.length > 0, 'RESIDUAL_INPUT_INVALID');
  const successful = rows.filter(r => r.outcome === 'SUCCESS');
  check(successful.length > 0, 'NO_SUCCESS_ROWS_FOR_RESIDUALS');

  const appOvershoot = [];
  const stubOvershoot = [];
  const holdOverhead = [];
  const dispatchLag = [];
  const queueWait = [];
  const stubWait = [];

  for (const r of successful) {
    const dl = r.dispatchMs - r.scheduledMs;
    const qw = r.serviceStartMs - r.dispatchMs;
    const appDur = r.serviceEndMs - r.serviceStartMs;
    const sw = r.stubStartMs - r.serviceEndMs;
    const stubDur = r.stubEndMs - r.stubStartMs;
    const holdDur = r.appReleaseMs - r.serviceStartMs;
    const ao = appDur - r.targetMs;
    const so = stubDur - r.stubTargetMs;
    const ho = holdDur - (appDur + sw + stubDur);
    check(Math.abs(ho) <= 1e-9, 'HOLD_ACCOUNTING_MISMATCH');

    dispatchLag.push(dl);
    queueWait.push(qw);
    stubWait.push(sw);
    appOvershoot.push(ao);
    stubOvershoot.push(so);
    holdOverhead.push(ho);
  }

  const quarters = [0, 1, 2, 3].map(q => {
    const start = Math.floor((q * appOvershoot.length) / 4);
    const end = Math.floor(((q + 1) * appOvershoot.length) / 4);
    const sliceA = appOvershoot.slice(start, end);
    const sliceS = stubOvershoot.slice(start, end);
    return {
      quarter: `Q${q + 1}`,
      count: sliceA.length,
      appOvershootMeanMs: sliceA.length ? mean(sliceA) : null,
      stubOvershootMeanMs: sliceS.length ? mean(sliceS) : null,
    };
  });

  const blockSensitivities = [32, 128, 512].map(blockRoots => {
    const nominalBlocks = Math.floor(appOvershoot.length / blockRoots);
    return {
      blockRoots,
      nominalBlocks,
      status: nominalBlocks >= 8 ? 'ELIGIBLE_DESCRIPTIVE' : 'INSUFFICIENT_BLOCKS',
    };
  });

  return freeze({
    sampleCount: successful.length,
    means: {
      dispatchLagMs: mean(dispatchLag),
      queueWaitMs: mean(queueWait),
      stubWaitMs: mean(stubWait),
      appOvershootMs: mean(appOvershoot),
      stubOvershootMs: mean(stubOvershoot),
      holdOverheadMs: mean(holdOverhead),
    },
    appOvershootLag1Autocorr: correlation(appOvershoot, 1),
    stubOvershootLag1Autocorr: correlation(stubOvershoot, 1),
    quarters,
    blockSensitivities,
    causalClaim: 'NONE_DESCRIPTIVE_ONLY',
    acceptanceEffect: 'NONE',
  });
}

const EXPECTED_PROBE_ORDER = freeze([
  { id: 'drift-01-C', family: 'C', position: 'early' },
  { id: 'drift-02-V', family: 'V', position: 'early' },
  { id: 'drift-03-V', family: 'V', position: 'middle' },
  { id: 'drift-04-C', family: 'C', position: 'middle' },
  { id: 'drift-05-C', family: 'C', position: 'late' },
  { id: 'drift-06-V', family: 'V', position: 'late' },
]);

/**
 * Validates the optional 6-probe paired CVVCCV drift plan without authorizing or running it.
 */
export function validatePairedProbePlan(probePlans, design) {
  check(Array.isArray(probePlans) && probePlans.length === 6, 'PROBE_COUNT_INVALID');
  check(design.timingDrift.totalAuthorizedProbes === 0, 'PROBES_AUTHORIZED_NONZERO');
  check(design.timingDrift.jobWorkMaxMs <= 300000 && design.timingDrift.cleanupMaxMs <= 30000, 'PROBE_CEILING_EXCEEDED');

  const seedByFamily = new Map();
  let totalPlannedMs = 0;
  for (let i = 0; i < EXPECTED_PROBE_ORDER.length; i++) {
    const p = probePlans[i];
    const exp = EXPECTED_PROBE_ORDER[i];
    check(p.id === exp.id && p.family === exp.family && p.position === exp.position, `PROBE_ORDER_MISMATCH:${i}`);
    check(!CELL_ORDER.includes(p.id), `PROBE_IN_LEGACY_CELL_ORDER:${p.id}`);
    check(p.role === 'DIAGNOSTIC_ONLY_NOT_TRAINING_OR_ACCEPTANCE', `PROBE_ROLE_INVALID:${p.id}`);
    check(p.warmupMs === 20000 && p.measurementMs === 240000 && p.drainMs === 5000 && p.rateRps === 5, `PROBE_WINDOW_INVALID:${p.id}`);
    check(p.plannedWorkMs === 265000 && p.plannedWorkMs <= 300000, `PROBE_WORK_MS_INVALID:${p.id}`);
    if (!seedByFamily.has(p.family)) {
      seedByFamily.set(p.family, p.streamSeed);
    } else {
      check(seedByFamily.get(p.family) === p.streamSeed, `PROBE_PAIRED_SEED_MISMATCH:${p.id}`);
    }
    totalPlannedMs += p.plannedWorkMs;
  }
  check(totalPlannedMs === 1590000, 'PROBE_TOTAL_WORK_MS_INVALID');
  return freeze({
    valid: true,
    probeCount: 6,
    order: 'CVVCCV',
    totalPlannedMs,
    authorizedProbes: 0,
  });
}

function hasCompleteServiceTimestamps(r) {
  if (!r || r.outcome !== 'SUCCESS') return false;
  const fields = ['scheduledMs', 'targetMs', 'stubTargetMs', 'dispatchMs', 'serviceStartMs', 'serviceEndMs', 'stubStartMs', 'stubEndMs', 'appReleaseMs', 'terminalMs'];
  for (const f of fields) {
    if (typeof r[f] !== 'number' || !Number.isFinite(r[f]) || r[f] < 0) return false;
  }
  return (
    r.dispatchMs >= r.scheduledMs &&
    r.serviceStartMs >= r.dispatchMs &&
    r.serviceEndMs >= r.serviceStartMs + r.targetMs &&
    r.stubStartMs >= r.serviceEndMs &&
    r.stubEndMs >= r.stubStartMs + r.stubTargetMs &&
    r.appReleaseMs >= r.stubEndMs &&
    r.terminalMs === r.stubEndMs
  );
}

/**
 * Compares paired probe cohorts across early/middle/late positions.
 * Retains every outcome and marks inference INCONCLUSIVE on any root/target/stage mismatch.
 */
export function evaluatePairedProbeCohorts(probeCaptures) {
  check(Array.isArray(probeCaptures) && probeCaptures.length >= 2, 'PAIRED_CAPTURES_REQUIRED');
  const reference = probeCaptures[0];
  check(Array.isArray(reference.rows) && reference.rows.length > 0, 'REFERENCE_ROWS_REQUIRED');

  const mismatches = [];
  for (let i = 0; i < reference.rows.length; i++) {
    const a = reference.rows[i];
    if (!hasCompleteServiceTimestamps(a)) {
      mismatches.push({ probeId: reference.id, rootId: a?.id, reason: 'INCOMPLETE_SERVICE_TIMESTAMPS' });
    }
  }
  for (let pIdx = 1; pIdx < probeCaptures.length; pIdx++) {
    const cur = probeCaptures[pIdx];
    if (!Array.isArray(cur.rows) || cur.rows.length !== reference.rows.length) {
      mismatches.push({ probeId: cur.id, reason: 'ROW_COUNT_MISMATCH' });
      continue;
    }
    for (let i = 0; i < reference.rows.length; i++) {
      const a = reference.rows[i];
      const b = cur.rows[i];
      if (a.id !== b.id || a.scheduledMs !== b.scheduledMs || a.targetMs !== b.targetMs || a.stubTargetMs !== b.stubTargetMs) {
        mismatches.push({ probeId: cur.id, rootId: a.id, reason: 'WORKLOAD_IDENTITY_MISMATCH' });
        break;
      }
      if (a.outcome !== 'SUCCESS' || b.outcome !== 'SUCCESS') {
        mismatches.push({ probeId: cur.id, rootId: a.id, reason: 'INCOMPLETE_ROOT_PAIR' });
      } else if (!hasCompleteServiceTimestamps(b)) {
        mismatches.push({ probeId: cur.id, rootId: b.id, reason: 'INCOMPLETE_SERVICE_TIMESTAMPS' });
      }
    }
  }

  if (mismatches.length > 0) {
    return freeze({
      status: 'INCONCLUSIVE',
      pairedCount: 0,
      mismatches,
      droppedPairsSilently: false,
      acceptanceEffect: 'NONE',
    });
  }

  return freeze({
    status: 'PAIRED_COMPLETE_DESCRIPTIVE',
    pairedCount: reference.rows.length,
    positions: probeCaptures.map(p => p.position),
    mismatches: [],
    droppedPairsSilently: false,
    acceptanceEffect: 'NONE',
  });
}
