import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DESIGN_SHA256,
  PRESERVATION_SHA256,
  R2_RULES_SHA256,
  canonical,
  check,
  hash,
  sha256File,
  verifyPreservation,
} from '../../../calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs';
import { verifyPacket } from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const DESIGN_PATH = path.join(HERE, 'design.json');
const CHECKS_PATH = path.join(HERE, 'design-checks.json');
const FOLLOWUP_DESIGN_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/design.json');
const EMPIRICAL_ANALYSIS_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json');
const EMPIRICAL_REPORT_PATH = path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-FOLLOWUP-EMPIRICAL-REPORT-R1.md');
const SLOT2_OUTCOME_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/slot-2-verified-outcome.json');
const V9_PACKET_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json');
const CAMPAIGN_REPORT_PATH = path.join(ROOT, 'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z/campaign-report.json');
const V1_ARCHIVE_DESIGN_PATH = path.join(HERE, 'archive-r1-initial/design-v1.json');

const SEED_PREFIX = 'rl-sv-confirmatory-r1|';
const EXPECTED_EMPIRICAL_ANALYSIS_SHA256 = '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d';
const EXPECTED_V9_PACKET_SHA256 = '353f304e07410e852582e25cc829b40572d976933c665efc6f0419f1ca1c13c2';
const EXPECTED_CAMPAIGN_REPORT_SHA256 = 'cb3395f6a390a07fdc184d826299659fb55e8062d8b5ad081095d6e9a34abbdc';
const EXPECTED_SLOT2_OUTCOME_SHA256 = '8827c981df247d36bf326594305ad6231c41c642f5d3366fa31d22240c2e7797';
const MAX_CUMULATIVE_BYTES = 67108864; // 64 MiB
const V6_MAX_WORK_MS = 300000;
const CLEANUP_MAX_MS = 30000;

export const REGISTERED_FAMILIES = Object.freeze(['C', 'V']);
export const REGISTERED_LOADS = Object.freeze(['0.20', '0.50', '0.80']);
export const REGISTERED_REPLICATES = Object.freeze([1, 2, 3]);
export const REGISTERED_FIT_SEGMENTS = Object.freeze([1, 2, 3, 4]);
export const WINDOW_NAMES = Object.freeze(['early', 'middle', 'late']);
export const REGISTERED_BATCH_IDS = Object.freeze(['heldout-1', 'heldout-2', 'heldout-3']);
export const REGISTERED_FAMILY_LOAD_PAIRS = Object.freeze(
  REGISTERED_FAMILIES.flatMap(f => REGISTERED_LOADS.map(r => `${f}/${r}`))
);
export const REGISTERED_HELDOUT_IDS = Object.freeze(
  REGISTERED_FAMILIES.flatMap(f =>
    REGISTERED_LOADS.flatMap(r =>
      REGISTERED_REPLICATES.map(rep => `heldout/${f}/${r}/${rep}`)
    )
  )
);
export const REGISTERED_FIT_IDS = Object.freeze(
  REGISTERED_FAMILIES.flatMap(f =>
    REGISTERED_FIT_SEGMENTS.map(seg => `fit/${f}/${seg}`)
  )
);

const HELDOUT_ID_REGEX = /^heldout\/(C|V)\/(0\.20|0\.50|0\.80)\/(1|2|3)$/;
const FIT_ID_REGEX = /^fit\/(C|V)\/(1|2|3|4)$/;

export const ORIGINAL_V1_HELDOUT_SCHEDULE = Object.freeze([
  Object.freeze([
    'heldout/C/0.20/1',
    'heldout/V/0.80/1',
    'heldout/C/0.50/1',
    'heldout/V/0.20/1',
    'heldout/C/0.80/1',
    'heldout/V/0.50/1',
  ]),
  Object.freeze([
    'heldout/V/0.50/2',
    'heldout/C/0.80/2',
    'heldout/V/0.20/2',
    'heldout/C/0.50/2',
    'heldout/V/0.80/2',
    'heldout/C/0.20/2',
  ]),
  Object.freeze([
    'heldout/C/0.80/3',
    'heldout/V/0.20/3',
    'heldout/C/0.20/3',
    'heldout/V/0.50/3',
    'heldout/V/0.80/3',
    'heldout/C/0.50/3',
  ]),
]);

export const REVISED_HELDOUT_SCHEDULE = Object.freeze([
  Object.freeze([
    'heldout/C/0.20/1',
    'heldout/V/0.80/1',
    'heldout/C/0.50/1',
    'heldout/V/0.20/1',
    'heldout/C/0.80/1',
    'heldout/V/0.50/1',
  ]),
  Object.freeze([
    'heldout/V/0.50/2',
    'heldout/C/0.80/2',
    'heldout/V/0.80/2',
    'heldout/C/0.20/2',
    'heldout/V/0.20/2',
    'heldout/C/0.50/2',
  ]),
  Object.freeze([
    'heldout/C/0.50/3',
    'heldout/V/0.20/3',
    'heldout/C/0.80/3',
    'heldout/V/0.50/3',
    'heldout/C/0.20/3',
    'heldout/V/0.80/3',
  ]),
]);

function deriveConfirmatorySeed(key) {
  const buf = crypto.createHash('sha256').update(SEED_PREFIX + key, 'utf8').digest();
  return buf.readUInt32LE(0);
}

function isValidUint32NonZero(n) {
  return Number.isInteger(n) && n > 0 && n <= 0xffffffff;
}

export function parseHeldoutCellId(cellId) {
  check(typeof cellId === 'string', 'HELDOUT_CELL_ID_MALFORMED:NON_STRING');
  const m = HELDOUT_ID_REGEX.exec(cellId);
  check(m != null, `HELDOUT_CELL_ID_MALFORMED:${cellId}`);
  return {
    cellId,
    family: m[1],
    rho: m[2],
    rep: Number(m[3]),
    familyLoad: `${m[1]}/${m[2]}`,
  };
}

function parseFitCellId(cellId) {
  check(typeof cellId === 'string', 'FIT_CELL_ID_MALFORMED:NON_STRING');
  const m = FIT_ID_REGEX.exec(cellId);
  check(m != null, `FIT_CELL_ID_MALFORMED:${cellId}`);
  return {
    cellId,
    family: m[1],
    segment: Number(m[2]),
  };
}

function windowNameForIndex(idx) {
  if (idx === 0 || idx === 1) return 'early';
  if (idx === 2 || idx === 3) return 'middle';
  if (idx === 4 || idx === 5) return 'late';
  throw new Error(`WINDOW_INDEX_OUT_OF_RANGE:${idx}`);
}

function emptyPairMap() {
  const out = {};
  for (const fl of REGISTERED_FAMILY_LOAD_PAIRS) out[fl] = 0;
  return out;
}

function emptyLoadMap() {
  const out = {};
  for (const r of REGISTERED_LOADS) out[r] = 0;
  return out;
}

export function computeHeldoutScheduleCounts(heldoutBatches) {
  const perBatchWindows = [];
  const aggregateFamilyByWindow = { early: { C: 0, V: 0 }, middle: { C: 0, V: 0 }, late: { C: 0, V: 0 } };
  const aggregateLoadByWindow = { early: emptyLoadMap(), middle: emptyLoadMap(), late: emptyLoadMap() };
  const aggregateFamilyLoadByWindow = { early: emptyPairMap(), middle: emptyPairMap(), late: emptyPairMap() };

  for (const batch of heldoutBatches) {
    const bw = {
      batchId: batch.batchId,
      early: { C: 0, V: 0, loads: emptyLoadMap(), cells: [] },
      middle: { C: 0, V: 0, loads: emptyLoadMap(), cells: [] },
      late: { C: 0, V: 0, loads: emptyLoadMap(), cells: [] },
    };
    for (let i = 0; i < batch.order.length; i++) {
      const parsed = parseHeldoutCellId(batch.order[i]);
      const w = windowNameForIndex(i);
      bw[w][parsed.family]++;
      bw[w].loads[parsed.rho]++;
      bw[w].cells.push(parsed.cellId);
      aggregateFamilyByWindow[w][parsed.family]++;
      aggregateLoadByWindow[w][parsed.rho]++;
      aggregateFamilyLoadByWindow[w][parsed.familyLoad]++;
    }
    perBatchWindows.push(bw);
  }

  return {
    perBatchWindows,
    aggregateFamilyByWindow,
    aggregateLoadByWindow,
    aggregateFamilyLoadByWindow,
  };
}

export function checkAggregateWindowCounts(counts) {
  // Guard 5: Aggregate window family counts (3 C and 3 V per window)
  for (const w of WINDOW_NAMES) {
    const f = counts.aggregateFamilyByWindow[w];
    check(
      f.C === 3 && f.V === 3,
      `HELDOUT_AGGREGATE_WINDOW_FAMILY_IMBALANCE:${w}:C=${f.C}:V=${f.V}`
    );
  }

  // Guard 6: Within-batch window family counts (1 C and 1 V per 2-position window)
  for (const bw of counts.perBatchWindows) {
    for (const w of WINDOW_NAMES) {
      const win = bw[w];
      check(
        win.C === 1 && win.V === 1,
        `HELDOUT_WITHIN_BATCH_WINDOW_FAMILY_IMBALANCE:${bw.batchId}:${w}:C=${win.C}:V=${win.V}`
      );
    }
  }

  // Guard 7: Aggregate window load counts (2 of each load per window)
  for (const w of WINDOW_NAMES) {
    const l = counts.aggregateLoadByWindow[w];
    for (const rho of REGISTERED_LOADS) {
      check(
        l[rho] === 2,
        `HELDOUT_AGGREGATE_WINDOW_LOAD_IMBALANCE:${w}:${rho}=${l[rho]}`
      );
    }
  }

  // Guard 8: Aggregate window family-by-load pair coverage (exactly 1 of each pair per window)
  for (const w of WINDOW_NAMES) {
    const p = counts.aggregateFamilyLoadByWindow[w];
    for (const fl of REGISTERED_FAMILY_LOAD_PAIRS) {
      check(
        p[fl] === 1,
        `HELDOUT_WINDOW_FAMILY_LOAD_PAIR_COVERAGE:${w}:${fl}=${p[fl]}`
      );
    }
  }
}

export function validateHeldoutSchedule(heldoutBatches) {
  // Guard 1: Exactly 3 held-out batches with registered IDs and 6 cells each
  check(
    Array.isArray(heldoutBatches) && heldoutBatches.length === 3,
    'HELDOUT_BATCH_COUNT_AND_SIZE:BATCH_COUNT'
  );
  for (let bi = 0; bi < heldoutBatches.length; bi++) {
    const b = heldoutBatches[bi];
    check(
      b && b.batchId === REGISTERED_BATCH_IDS[bi] && Array.isArray(b.order) && b.order.length === 6,
      `HELDOUT_BATCH_COUNT_AND_SIZE:${b?.batchId ?? bi}`
    );
  }

  // Guard 2 & 3: Strict ID syntax + batch replicate assignment
  const allSeen = new Map();
  for (let bi = 0; bi < heldoutBatches.length; bi++) {
    const batch = heldoutBatches[bi];
    const expectedRep = REGISTERED_REPLICATES[bi];
    const batchPairs = new Set();

    for (const rawId of batch.order) {
      const parsed = parseHeldoutCellId(rawId);
      check(
        parsed.rep === expectedRep,
        `HELDOUT_BATCH_REPLICATE_MISMATCH:${batch.batchId}:${rawId}:expectedRep=${expectedRep}`
      );
      // Guard 4a: Duplicate check across whole schedule & within batch
      check(!allSeen.has(parsed.cellId), `HELDOUT_DUPLICATE_OR_MISSING_ID:DUPLICATE:${parsed.cellId}`);
      allSeen.set(parsed.cellId, batch.batchId);
      check(!batchPairs.has(parsed.familyLoad), `HELDOUT_DUPLICATE_OR_MISSING_ID:BATCH_PAIR:${batch.batchId}:${parsed.familyLoad}`);
      batchPairs.add(parsed.familyLoad);
    }

    // Guard 4b: Every batch contains all 6 independently-derived (family, load) pairs
    for (const fl of REGISTERED_FAMILY_LOAD_PAIRS) {
      check(batchPairs.has(fl), `HELDOUT_DUPLICATE_OR_MISSING_ID:MISSING_BATCH_PAIR:${batch.batchId}:${fl}`);
    }
  }

  // Guard 4c: All 18 independently-derived expected IDs appear exactly once
  check(allSeen.size === REGISTERED_HELDOUT_IDS.length, `HELDOUT_DUPLICATE_OR_MISSING_ID:TOTAL=${allSeen.size}`);
  for (const expectedId of REGISTERED_HELDOUT_IDS) {
    check(allSeen.has(expectedId), `HELDOUT_DUPLICATE_OR_MISSING_ID:MISSING:${expectedId}`);
  }

  // Compute observed window counts strictly from the actual ordered cell IDs
  const counts = computeHeldoutScheduleCounts(heldoutBatches);
  checkAggregateWindowCounts(counts);
  return counts;
}

export const REGISTERED_PHASE_DURATIONS = Object.freeze({
  fit: Object.freeze({ warmupMs: 20000, measurementMs: 240000, drainMs: 5000, totalMs: 265000, rateRps: 5 }),
  heldoutC: Object.freeze({ warmupMs: 20000, measurementMs: 189000, drainMs: 5000, totalMs: 214000 }),
  heldoutV: Object.freeze({ warmupMs: 20000, measurementMs: 190000, drainMs: 5000, totalMs: 215000 }),
});

function isPositiveInt(n) {
  return typeof n === 'number' && Number.isInteger(n) && n > 0;
}

export function deriveExpectedSeedDescriptors() {
  return Object.freeze({
    confirm: [0, 1, 2].map(i => ({ key: `confirm-seed/${i}`, seed: deriveConfirmatorySeed(`confirm-seed/${i}`) })),
    panel: Array.from({ length: 12 }, (_, i) => ({ key: `seed-panel/${i}`, seed: deriveConfirmatorySeed(`seed-panel/${i}`) })),
    fit: REGISTERED_FAMILIES.flatMap(family =>
      REGISTERED_FIT_SEGMENTS.map(segment => ({
        cellId: `fit/${family}/${segment}`,
        family,
        segment,
        key: `fit-stream/${family}/${segment}`,
        seed: deriveConfirmatorySeed(`fit-stream/${family}/${segment}`),
      }))
    ),
    heldout: REGISTERED_FAMILIES.flatMap(family =>
      REGISTERED_LOADS.flatMap(rho =>
        REGISTERED_REPLICATES.map(rep => ({
          cellId: `heldout/${family}/${rho}/${rep}`,
          family,
          rho,
          rep,
          key: `heldout-stream/${family}/${rho}/${rep}`,
          seed: deriveConfirmatorySeed(`heldout-stream/${family}/${rho}/${rep}`),
        }))
      )
    ),
  });
}

function validateKeyedSeedGroup(entries, expectedList, groupName) {
  check(Array.isArray(entries), `SEED_MAPPING_INVALID_GROUP:${groupName}`);
  const expectedByKey = new Map(expectedList.map(e => [e.key, e]));
  const seenKeys = new Set();
  for (const e of entries) {
    check(e && typeof e === 'object' && typeof e.key === 'string', `SEED_MAPPING_UNEXPECTED_KEY:${groupName}:MISSING`);
    const exp = expectedByKey.get(e.key);
    check(exp != null, `SEED_MAPPING_UNEXPECTED_KEY:${groupName}:${e.key}`);
    check(!seenKeys.has(e.key), `SEED_MAPPING_DUPLICATE_KEY:${groupName}:${e.key}`);
    seenKeys.add(e.key);
    check(isValidUint32NonZero(e.seed), `SEED_DOMAIN_INVALID:${e.key}`);
    check(e.seed === exp.seed, `SEED_DERIVATION_MISMATCH:${e.key}`);
  }
  for (const exp of expectedList) {
    check(seenKeys.has(exp.key), `SEED_MAPPING_MISSING_KEY:${groupName}:${exp.key}`);
  }
}

function validateCellSeedGroup(entries, expectedList, groupName, fields) {
  check(Array.isArray(entries), `SEED_MAPPING_INVALID_GROUP:${groupName}`);
  const expectedById = new Map(expectedList.map(e => [e.cellId, e]));
  const seenIds = new Set();
  for (const e of entries) {
    check(e && typeof e === 'object' && typeof e.cellId === 'string', `SEED_MAPPING_UNEXPECTED_ID:${groupName}:MISSING`);
    check(!seenIds.has(e.cellId), `SEED_MAPPING_DUPLICATE_ID:${groupName}:${e.cellId}`);
    const exp = expectedById.get(e.cellId);
    check(exp != null, `SEED_MAPPING_UNEXPECTED_ID:${groupName}:${e.cellId}`);
    seenIds.add(e.cellId);
  }
  for (const exp of expectedList) {
    check(seenIds.has(exp.cellId), `SEED_MAPPING_MISSING_ID:${groupName}:${exp.cellId}`);
  }
  const seenKeys = new Set();
  for (const e of entries) {
    const exp = expectedById.get(e.cellId);
    for (const f of fields) {
      check(e[f] === exp[f], `SEED_MAPPING_METADATA_MISMATCH:${groupName}:${e.cellId}:${f}:expected=${exp[f]}:actual=${e[f]}`);
    }
    check(e.key === exp.key, `SEED_MAPPING_KEY_MISMATCH:${groupName}:${e.cellId}:expected=${exp.key}:actual=${e.key}`);
    check(!seenKeys.has(e.key), `SEED_MAPPING_DUPLICATE_KEY:${groupName}:${e.key}`);
    seenKeys.add(e.key);
    check(isValidUint32NonZero(e.seed), `SEED_DOMAIN_INVALID:${e.key}`);
    check(e.seed === exp.seed, `SEED_DERIVATION_MISMATCH:${e.key}`);
  }
}

export function validateSeedMappings(seedPolicy, followupDesign) {
  check(seedPolicy && typeof seedPolicy === 'object', 'SEED_POLICY_MISSING');
  const expected = deriveExpectedSeedDescriptors();
  validateKeyedSeedGroup(seedPolicy.confirmPredictionSeeds, expected.confirm, 'confirm');
  validateKeyedSeedGroup(seedPolicy.diagnosticSeedPanel, expected.panel, 'panel');
  validateCellSeedGroup(seedPolicy.fitStreamSeeds, expected.fit, 'fit', ['family', 'segment']);
  validateCellSeedGroup(seedPolicy.heldoutStreamSeeds, expected.heldout, 'heldout', ['family', 'rho', 'rep']);
  const allNewSeeds = [
    ...seedPolicy.confirmPredictionSeeds,
    ...seedPolicy.diagnosticSeedPanel,
    ...seedPolicy.fitStreamSeeds,
    ...seedPolicy.heldoutStreamSeeds,
  ].map(e => e.seed);
  checkSeedsUniqueAndDisjoint(allNewSeeds, followupDesign);
  return { count: allNewSeeds.length };
}

export function validatePhaseDurations(physicalPlan) {
  const fitExp = REGISTERED_PHASE_DURATIONS.fit;
  check(Array.isArray(physicalPlan.fitBatches) && physicalPlan.fitBatches.length === 2, 'PHASE_DURATION_INVALID:FIT_BATCH_COUNT');
  for (const fb of physicalPlan.fitBatches) {
    check(
      isPositiveInt(fb.warmupMs) && isPositiveInt(fb.measurementMs) && isPositiveInt(fb.drainMs) && isPositiveInt(fb.rateRps),
      `PHASE_DURATION_INVALID:FIT_TYPE:${fb.batchId}`
    );
    check(
      fb.warmupMs === fitExp.warmupMs &&
        fb.measurementMs === fitExp.measurementMs &&
        fb.drainMs === fitExp.drainMs &&
        fb.rateRps === fitExp.rateRps,
      `PHASE_DURATION_INVALID:FIT_VALUE:${fb.batchId}:w=${fb.warmupMs}:m=${fb.measurementMs}:d=${fb.drainMs}:r=${fb.rateRps}`
    );
  }
  for (const hb of physicalPlan.heldoutBatches) {
    check(isPositiveInt(hb.warmupMs) && isPositiveInt(hb.drainMs), `PHASE_DURATION_INVALID:HELDOUT_TYPE:${hb.batchId}`);
    check(
      hb.warmupMs === REGISTERED_PHASE_DURATIONS.heldoutC.warmupMs &&
        hb.drainMs === REGISTERED_PHASE_DURATIONS.heldoutC.drainMs,
      `PHASE_DURATION_INVALID:HELDOUT_COMMON:${hb.batchId}:w=${hb.warmupMs}:d=${hb.drainMs}`
    );
    for (const fam of REGISTERED_FAMILIES) {
      const famExp = fam === 'C' ? REGISTERED_PHASE_DURATIONS.heldoutC : REGISTERED_PHASE_DURATIONS.heldoutV;
      const meas = hb.measurementMsByFamily?.[fam];
      check(isPositiveInt(meas), `PHASE_DURATION_INVALID:HELDOUT_MEAS_TYPE:${hb.batchId}:${fam}`);
      check(meas === famExp.measurementMs, `PHASE_DURATION_INVALID:HELDOUT_MEAS_VALUE:${hb.batchId}:${fam}:m=${meas}`);
    }
  }
}

export function validateDeclaredMaxWork(physicalPlan, actualMaxCaptureWorkMs) {
  check(
    isPositiveInt(physicalPlan.maxSingleCaptureWorkMs) &&
      physicalPlan.maxSingleCaptureWorkMs === actualMaxCaptureWorkMs,
    `DECLARED_MAX_CAPTURE_WORK_MISMATCH:declared=${physicalPlan.maxSingleCaptureWorkMs}:actual=${actualMaxCaptureWorkMs}`
  );
  check(actualMaxCaptureWorkMs <= V6_MAX_WORK_MS, `PHYSICAL_V6_CEILINGS:actualMax=${actualMaxCaptureWorkMs}`);
}

export function recomputePhysicalWorkTotals(physicalPlan) {
  validatePhaseDurations(physicalPlan);

  let fitCaptures = 0;
  let totalPlannedFitWorkMs = 0;
  let actualMaxCaptureWorkMs = 0;
  const seenFitIds = new Set();

  for (const fb of physicalPlan.fitBatches) {
    const computedCellMs = fb.warmupMs + fb.measurementMs + fb.drainMs;
    check(
      isPositiveInt(computedCellMs) &&
        isPositiveInt(fb.plannedWorkMsPerCell) &&
        computedCellMs === fb.plannedWorkMsPerCell &&
        computedCellMs === REGISTERED_PHASE_DURATIONS.fit.totalMs &&
        computedCellMs <= V6_MAX_WORK_MS,
      `RECOMPUTED_WORK_TOTALS:FIT_CELL_MS:${fb.batchId}:computed=${computedCellMs}:declared=${fb.plannedWorkMsPerCell}`
    );
    for (const cellId of fb.order) {
      parseFitCellId(cellId);
      check(!seenFitIds.has(cellId), `FIT_DUPLICATE_ID:${cellId}`);
      seenFitIds.add(cellId);
      fitCaptures++;
      totalPlannedFitWorkMs += computedCellMs;
      if (computedCellMs > actualMaxCaptureWorkMs) actualMaxCaptureWorkMs = computedCellMs;
    }
  }
  check(
    seenFitIds.size === REGISTERED_FIT_IDS.length && REGISTERED_FIT_IDS.every(id => seenFitIds.has(id)),
    'FIT_BATCH_EXACT_SET'
  );

  let heldoutCaptures = 0;
  let totalPlannedHeldoutWorkMs = 0;
  for (const hb of physicalPlan.heldoutBatches) {
    for (const fam of REGISTERED_FAMILIES) {
      const famExp = fam === 'C' ? REGISTERED_PHASE_DURATIONS.heldoutC : REGISTERED_PHASE_DURATIONS.heldoutV;
      const computedMs = hb.warmupMs + hb.measurementMsByFamily[fam] + hb.drainMs;
      const declaredMs = hb.plannedWorkMsByFamily?.[fam];
      check(
        isPositiveInt(computedMs) &&
          isPositiveInt(declaredMs) &&
          computedMs === declaredMs &&
          computedMs === famExp.totalMs &&
          computedMs <= V6_MAX_WORK_MS,
        `RECOMPUTED_WORK_TOTALS:HELDOUT_CELL_MS:${hb.batchId}:${fam}:computed=${computedMs}:declared=${declaredMs}`
      );
    }
    for (const cellId of hb.order) {
      const parsed = parseHeldoutCellId(cellId);
      const cellMs = hb.warmupMs + hb.measurementMsByFamily[parsed.family] + hb.drainMs;
      heldoutCaptures++;
      totalPlannedHeldoutWorkMs += cellMs;
      if (cellMs > actualMaxCaptureWorkMs) actualMaxCaptureWorkMs = cellMs;
    }
  }

  const totalFreshCaptures = fitCaptures + heldoutCaptures;
  const totalPlannedWorkMs = totalPlannedFitWorkMs + totalPlannedHeldoutWorkMs;

  check(
    fitCaptures === 8 &&
      heldoutCaptures === 18 &&
      totalFreshCaptures === 26 &&
      physicalPlan.fitCaptures === fitCaptures &&
      physicalPlan.heldoutCaptures === heldoutCaptures &&
      physicalPlan.totalFreshCaptures === totalFreshCaptures &&
      totalPlannedFitWorkMs === 2120000 &&
      totalPlannedHeldoutWorkMs === 3861000 &&
      totalPlannedWorkMs === 5981000 &&
      physicalPlan.totalPlannedFitWorkMs === totalPlannedFitWorkMs &&
      physicalPlan.totalPlannedHeldoutWorkMs === totalPlannedHeldoutWorkMs &&
      physicalPlan.totalPlannedWorkMs === totalPlannedWorkMs,
    `RECOMPUTED_WORK_TOTALS:fit=${totalPlannedFitWorkMs}/${physicalPlan.totalPlannedFitWorkMs}:heldout=${totalPlannedHeldoutWorkMs}/${physicalPlan.totalPlannedHeldoutWorkMs}:total=${totalPlannedWorkMs}/${physicalPlan.totalPlannedWorkMs}`
  );

  validateDeclaredMaxWork(physicalPlan, actualMaxCaptureWorkMs);

  return {
    fitCaptures,
    heldoutCaptures,
    totalFreshCaptures,
    actualMaxCaptureWorkMs,
    totalPlannedFitWorkMs,
    totalPlannedHeldoutWorkMs,
    totalPlannedWorkMs,
  };
}

function buildDesignDocument() {
  const followupDesign = JSON.parse(fs.readFileSync(FOLLOWUP_DESIGN_PATH, 'utf8'));
  const empiricalReportSha256 = sha256File(EMPIRICAL_REPORT_PATH);

  const confirmPredictionSeeds = [0, 1, 2].map(i => ({
    key: `confirm-seed/${i}`,
    seed: deriveConfirmatorySeed(`confirm-seed/${i}`),
  }));
  const diagnosticSeedPanel = Array.from({ length: 12 }, (_, i) => ({
    key: `seed-panel/${i}`,
    seed: deriveConfirmatorySeed(`seed-panel/${i}`),
  }));
  const fitStreamSeeds = REGISTERED_FAMILIES.flatMap(family =>
    REGISTERED_FIT_SEGMENTS.map(seg => ({
      cellId: `fit/${family}/${seg}`,
      family,
      segment: seg,
      key: `fit-stream/${family}/${seg}`,
      seed: deriveConfirmatorySeed(`fit-stream/${family}/${seg}`),
    }))
  );
  const heldoutStreamSeeds = REGISTERED_FAMILIES.flatMap(family =>
    REGISTERED_LOADS.flatMap(rho =>
      REGISTERED_REPLICATES.map(rep => ({
        cellId: `heldout/${family}/${rho}/${rep}`,
        family,
        rho,
        rep,
        key: `heldout-stream/${family}/${rho}/${rep}`,
        seed: deriveConfirmatorySeed(`heldout-stream/${family}/${rho}/${rep}`),
      }))
    )
  );

  const fitBatches = [
    {
      batchId: 'fit-1',
      order: ['fit/C/1', 'fit/V/1', 'fit/V/2', 'fit/C/2'],
      plannedWorkMsPerCell: 265000,
      warmupMs: 20000,
      measurementMs: 240000,
      drainMs: 5000,
      rateRps: 5,
    },
    {
      batchId: 'fit-2',
      order: ['fit/V/3', 'fit/C/3', 'fit/C/4', 'fit/V/4'],
      plannedWorkMsPerCell: 265000,
      warmupMs: 20000,
      measurementMs: 240000,
      drainMs: 5000,
      rateRps: 5,
    },
  ];

  const heldoutBatches = REGISTERED_BATCH_IDS.map((batchId, idx) => ({
    batchId,
    order: [...REVISED_HELDOUT_SCHEDULE[idx]],
    measurementMsByFamily: { C: 189000, V: 190000 },
    warmupMs: 20000,
    drainMs: 5000,
    plannedWorkMsByFamily: { C: 214000, V: 215000 },
  }));

  const offlineSeedSensitivityRecords = 180;
  const offlineFitAblationExtraRecords = 72;
  const offlineTotalRecords = offlineSeedSensitivityRecords + offlineFitAblationExtraRecords;

  const doc = {
    format: 'RL_SV_CONFIRMATORY_DESIGN_R1',
    status: 'PROPOSED_DESIGN_ONLY_NOT_EXECUTABLE_OR_REGISTERED',
    authorization: {
      implementation: false,
      newOfflinePredictions: false,
      physicalExecution: false,
      nativeCompilation: false,
      nativeLoading: false,
      gateChanges: false,
      productionPromotion: false,
      attemptsAuthorized: 0,
      authorizedPhysicalCaptures: 0,
      authorizedProbes: 0,
    },
    evidenceBasis: {
      campaignReportSha256: EXPECTED_CAMPAIGN_REPORT_SHA256,
      followupDesignSha256: DESIGN_SHA256,
      v9PacketSha256: EXPECTED_V9_PACKET_SHA256,
      slot2VerifiedOutcomeSha256: EXPECTED_SLOT2_OUTCOME_SHA256,
      empiricalAnalysisSha256: EXPECTED_EMPIRICAL_ANALYSIS_SHA256,
      empiricalReportSha256,
      preservationSha256: PRESERVATION_SHA256,
    },
    calibrationDecision: {
      decision: 'RETAIN_PILOT_EVIDENCE_NOT_ACCEPTED_DESIGN_CONFIRMATORY_STUDY',
      historicalCampaignStatus: {
        engineeringValid: true,
        valueDecision: 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED',
        numericalAccepted: false,
        releaseAccepted: false,
        productionCalibrated: false,
        historicalFailingCells: [
          'heldout/C/0.80/2',
          'heldout/V/0.20/1',
          'heldout/V/0.80/3',
        ],
        historicalCampaignRewritten: false,
      },
      followupStudyStatus: {
        complete: true,
        plannedRecords: 912,
        retainedRecords: 912,
        failedRecords: 0,
        missingRecords: 0,
        slot3Needed: false,
      },
      standaloneDriftProbes: {
        status: 'DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT',
        authorizedProbes: 0,
        caveat: 'Comparing per-request average overshoot shifts against end-to-end latency spreads cannot rule out timing drift because queueing at high utilization can amplify small service-time changes and the original capture order confounded timing with load and session effects.',
      },
      focusAreas: [
        'C/0.80 realization / seed sensitivity (>99% of finite-grid variance; 8/32 passed at each block length; more fitting samples alone unlikely to resolve it)',
        'V/0.80 fitting-sample size (measured p95 213.59 ms below all nominal predictions 222.20-302.05 ms; 67.2% fit at L=32, 52.6% at L=128)',
        'Held-out schedule balanced across the registered early/middle/late time windows (1C+1V per batch window; 3C+3V, 2 per load, and 1 of each family/load pair per window across batches); session effects and timing drift can still influence results',
      ],
      noteOnV0201: 'All 9 fresh nominal seeds and all 32 combinations at each block length passed for heldout/V/0.20/1; the original campaign-r2 miss still counts under the registered rules.',
    },
    rules: followupDesign.rules,
    rulesSha256: R2_RULES_SHA256,
    seedPolicy: {
      derivation: `SHA256 UTF8(${SEED_PREFIX}key), first uint32 little-endian; nonzero and collision-free across campaign-r2, followup-r1, and confirmatory-r1 seeds`,
      confirmPredictionSeeds,
      diagnosticSeedPanel,
      fitStreamSeeds,
      heldoutStreamSeeds,
      disjointFromPriorCampaignAndFollowup: true,
      outcomeDrivenReplacementForbidden: true,
    },
    physicalPlan: {
      totalFreshCaptures: 26,
      fitCaptures: 8,
      heldoutCaptures: 18,
      fitBatches,
      heldoutBatches,
      totalPlannedFitWorkMs: 8 * 265000,
      totalPlannedHeldoutWorkMs: 9 * 214000 + 9 * 215000,
      totalPlannedWorkMs: 8 * 265000 + 9 * 214000 + 9 * 215000,
      maxSingleCaptureWorkMs: 265000,
      v6MaxWorkMs: V6_MAX_WORK_MS,
      cleanupMaxMs: CLEANUP_MAX_MS,
      requiresAllSegmentsIndividuallyValidBeforePooling: true,
      heldoutDataMustNeverEnterFit: true,
      interleavedDeconfounding: true,
    },
    primaryAcceptance: {
      primaryFitId: 'fit-4x-pooled',
      primaryFitSegmentsPerFamily: 4,
      expectedEligibleSamplesPerFamily: 4800,
      minSamplesPerIndividualSegment: 1000,
      heldoutCellCount: 18,
      primaryPredictionSeedsCount: 3,
      requiredCandidateDPasses: 54,
      totalCandidateDChecks: 54,
      requireAll26CapturesEngineeringValid: true,
      requiredValueDecision: 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED',
      requireExactConstantControlParity: true,
      secondaryDiagnosticsCanOverridePrimary: false,
      historicalCampaignRewritten: false,
      passingSetsNumericalAccepted: true,
      passingSetsReleaseAccepted: false,
      passingSetsProductionCalibrated: false,
    },
    fittingSampleSizeAblation: {
      diagnosticOnly: true,
      canOverridePrimary: false,
      postHocBestFitSelectionForbidden: true,
      tiers: [
        { id: 'fit-1x-seg1', segments: [1], approxSamplesPerFamily: 1200, role: 'ABLATION_BASELINE' },
        { id: 'fit-2x-seg1-2', segments: [1, 2], approxSamplesPerFamily: 2400, role: 'ABLATION_INTERMEDIATE' },
        { id: 'fit-4x-pooled', segments: [1, 2, 3, 4], approxSamplesPerFamily: 4800, role: 'PRIMARY_LOCKED_FIT' },
      ],
      interSegmentConsistencyReported: true,
      extraOfflinePredictionRecords: offlineFitAblationExtraRecords,
      note: 'Compares 1x, 2x, and 4x fits against the same 18 fresh held-out captures on the 3 primary confirmatory seeds. Primary verdict always uses fit-4x-pooled.',
    },
    seedSensitivityCheck: {
      diagnosticOnly: true,
      canOverridePrimary: false,
      majoritySeedOverrideForbidden: true,
      primarySeedsCount: 3,
      additionalDiagnosticSeedsCount: 12,
      totalPanelSeedsCount: 15,
      offlinePredictionRecords: offlineSeedSensitivityRecords,
      totalCombinedOfflineRecords: offlineTotalRecords,
      logicalOfflineBatches: 6,
      recordsPerBatch: 42,
      nodeOldSpaceMiB: 256,
      maxOfflineInvocationWallMs: 300000,
      note: 'Reports full 15-seed finite-panel range, median, pass count, and paired M-D loss difference on fit-4x-pooled. Never substitutes majority pass or median seed for the strict 54/54 gate.',
    },
    timingResidualAudit: {
      appliesToAllFreshCaptures: 26,
      primitive: 'computeTimingResiduals',
      checksSessionPositionIndependentlyOfFamilyAndLoad: true,
      sessionAndTimingDriftCaveat: 'Window balancing across early, middle, and late positions removes fixed schedule confounding, but session effects and timing drift can still influence results.',
      causalClaim: 'NONE_DESCRIPTIVE_ONLY',
      standaloneDriftProbesStatus: 'DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT',
      authorizedProbes: 0,
    },
    resourceAndStoragePolicy: {
      minAvailableBeforeMiB: 2048,
      minAvailableDuringMiB: 1536,
      minLogicalCpus: 4,
      acRequired: true,
      monitorIntervalMs: 500,
      monitorMaxGapMs: 1000,
      v6JobLimitsFlags: '0x2308',
      v6JobCommitMiB: 256,
      v6ActiveProcessLimit: 2,
      maxSingleWorkMs: V6_MAX_WORK_MS,
      cleanupMaxMs: CLEANUP_MAX_MS,
      maxCumulativeStudyBytes: MAX_CUMULATIVE_BYTES,
      serializationFormat: 'COMPACT_CANONICAL_JSON_NO_INDENT',
      byteProjectionBasis: 'Measured campaign-r2 byte totals with measured compact-JSON ratios (collection.json -27.0%, plan.json -37.3%)',
      projectedPhysicalBytes: {
        fitCaptures8: 7000000,
        heldoutCaptures18: 47900000,
        totalPhysicalCaptures26: 54900000,
      },
      projectedOfflineRecordsBytes252: 2520000,
      projectedTotalStudyBytes: 57420000,
      projectedHeadroomBytes: MAX_CUMULATIVE_BYTES - 57420000,
      preUnitWorstCaseByteReservationRequired: true,
      observedTypicalNotWorstCaseGuarantee: true,
      automaticRetry: false,
    },
  };

  return canonical(doc);
}

export function validateDesign(doc, followupDesign) {
  const checks = [];
  const pass = (name, ok, msg) => {
    check(ok, `${name}:${msg ?? 'FAILED'}`);
    checks.push(name);
  };

  // 1. Format & inactive authorization
  pass('DESIGN_ONLY_FORMAT', doc.format === 'RL_SV_CONFIRMATORY_DESIGN_R1' && doc.status === 'PROPOSED_DESIGN_ONLY_NOT_EXECUTABLE_OR_REGISTERED');
  const auth = doc.authorization;
  pass(
    'ALL_AUTHORIZATIONS_FALSE_OR_ZERO',
    auth.implementation === false &&
      auth.newOfflinePredictions === false &&
      auth.physicalExecution === false &&
      auth.nativeCompilation === false &&
      auth.nativeLoading === false &&
      auth.gateChanges === false &&
      auth.productionPromotion === false &&
      auth.attemptsAuthorized === 0 &&
      auth.authorizedPhysicalCaptures === 0 &&
      auth.authorizedProbes === 0
  );

  // 2. Exact 27 rules preserved
  pass('ALL_27_RULES_EXACT', Object.keys(doc.rules).length === 27 && hash(doc.rules) === R2_RULES_SHA256 && doc.rulesSha256 === R2_RULES_SHA256);

  // 3. No promotion / historical rewrite
  const pa = doc.primaryAcceptance;
  pass(
    'PRIMARY_GATE_STRICT_AND_SEPARATE',
    pa.primaryFitId === 'fit-4x-pooled' &&
      pa.primaryFitSegmentsPerFamily === 4 &&
      pa.heldoutCellCount === 18 &&
      pa.primaryPredictionSeedsCount === 3 &&
      pa.requiredCandidateDPasses === 54 &&
      pa.totalCandidateDChecks === 54 &&
      pa.requireAll26CapturesEngineeringValid === true &&
      pa.requiredValueDecision === 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED' &&
      pa.requireExactConstantControlParity === true &&
      pa.secondaryDiagnosticsCanOverridePrimary === false &&
      pa.historicalCampaignRewritten === false &&
      pa.passingSetsReleaseAccepted === false &&
      pa.passingSetsProductionCalibrated === false
  );

  // 4. Seed derivation, identity bijection, nonzero uint32, and disjointness across ALL prior & new seeds
  const sp = doc.seedPolicy;
  pass('SEED_COUNTS', sp.confirmPredictionSeeds.length === 3 && sp.diagnosticSeedPanel.length === 12 && sp.fitStreamSeeds.length === 8 && sp.heldoutStreamSeeds.length === 18);
  validateSeedMappings(sp, followupDesign);
  checks.push('SEED_DERIVATION_AND_UINT32', 'SEED_MAPPINGS_EXACT_BY_IDENTITY', 'SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR');

  // 5. Physical captures, independently derived held-out schedule, phase durations & declared max
  const pp = doc.physicalPlan;
  pass('PHYSICAL_V6_CEILINGS', pp.maxSingleCaptureWorkMs <= V6_MAX_WORK_MS && pp.v6MaxWorkMs === V6_MAX_WORK_MS && pp.cleanupMaxMs === CLEANUP_MAX_MS);

  const scheduleWindowCounts = validateHeldoutSchedule(pp.heldoutBatches);
  checks.push(
    'HELDOUT_BATCH_COUNT_AND_SIZE',
    'HELDOUT_CELL_IDS_AND_REPLICATES',
    'HELDOUT_BATCH_EXACT_SET',
    'HELDOUT_AGGREGATE_WINDOW_FAMILY_3C_3V',
    'HELDOUT_WITHIN_BATCH_WINDOW_FAMILY_1C_1V',
    'HELDOUT_AGGREGATE_WINDOW_LOAD_2_EACH',
    'HELDOUT_WINDOW_FAMILY_LOAD_PAIR_COVERAGE_1_EACH'
  );

  const recomputedWorkTotals = recomputePhysicalWorkTotals(pp);
  checks.push('PHASE_DURATIONS_EXACT_REGISTERED', 'FIT_BATCH_EXACT_SET');
  pass('FIT_BATCH_INTERLEAVED', pp.fitBatches.every(b => b.order.filter(x => x.startsWith('fit/C/')).length === 2 && b.order.filter(x => x.startsWith('fit/V/')).length === 2 && b.plannedWorkMsPerCell <= V6_MAX_WORK_MS));
  checks.push('RECOMPUTED_WORK_TOTALS', 'DECLARED_MAX_EQUALS_RECOMPUTED_MAX');
  pass('HELDOUT_NEVER_ENTERS_FIT', pp.heldoutDataMustNeverEnterFit === true && pp.requiresAllSegmentsIndividuallyValidBeforePooling === true);

  // 6. Ablation & seed sensitivity checks cannot override primary
  const ab = doc.fittingSampleSizeAblation;
  pass(
    'FIT_ABLATION_NON_OVERRIDING',
    ab.diagnosticOnly === true && ab.canOverridePrimary === false && ab.postHocBestFitSelectionForbidden === true && ab.tiers.length === 3 && ab.extraOfflinePredictionRecords === 72
  );
  const ss = doc.seedSensitivityCheck;
  pass(
    'SEED_PANEL_NON_OVERRIDING',
    ss.diagnosticOnly === true && ss.canOverridePrimary === false && ss.majoritySeedOverrideForbidden === true && ss.primarySeedsCount === 3 && ss.additionalDiagnosticSeedsCount === 12 && ss.totalPanelSeedsCount === 15 && ss.offlinePredictionRecords === 180 && ss.totalCombinedOfflineRecords === 252 && ss.logicalOfflineBatches === 6 && ss.recordsPerBatch === 42
  );

  // 7. Timing-residual caveat & deferred probes
  const tr = doc.timingResidualAudit;
  const cd = doc.calibrationDecision;
  pass(
    'DRIFT_PROBES_DEFERRED_NOT_RULED_OUT',
    tr.standaloneDriftProbesStatus === 'DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT' &&
      tr.authorizedProbes === 0 &&
      tr.causalClaim === 'NONE_DESCRIPTIVE_ONLY' &&
      cd.standaloneDriftProbes.status === 'DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT' &&
      cd.historicalCampaignStatus.numericalAccepted === false &&
      cd.historicalCampaignStatus.releaseAccepted === false &&
      cd.historicalCampaignStatus.productionCalibrated === false
  );

  // 8. Resource & 64-MiB cumulative storage bounds unchanged
  const rs = doc.resourceAndStoragePolicy;
  pass(
    'RESOURCE_AND_64MIB_BOUNDS_UNCHANGED',
    rs.minAvailableBeforeMiB === 2048 &&
      rs.minAvailableDuringMiB === 1536 &&
      rs.minLogicalCpus === 4 &&
      rs.acRequired === true &&
      rs.monitorIntervalMs === 500 &&
      rs.monitorMaxGapMs === 1000 &&
      rs.v6JobLimitsFlags === '0x2308' &&
      rs.v6JobCommitMiB === 256 &&
      rs.v6ActiveProcessLimit === 2 &&
      rs.maxSingleWorkMs === V6_MAX_WORK_MS &&
      rs.cleanupMaxMs === CLEANUP_MAX_MS &&
      rs.maxCumulativeStudyBytes === MAX_CUMULATIVE_BYTES &&
      rs.projectedTotalStudyBytes < MAX_CUMULATIVE_BYTES &&
      rs.projectedHeadroomBytes === MAX_CUMULATIVE_BYTES - rs.projectedTotalStudyBytes &&
      rs.preUnitWorstCaseByteReservationRequired === true &&
      rs.observedTypicalNotWorstCaseGuarantee === true &&
      rs.automaticRetry === false
  );

  // 9. Evidence basis hashes match disk
  pass(
    'EVIDENCE_BASIS_HASHES_MATCH',
    doc.evidenceBasis.campaignReportSha256 === sha256File(CAMPAIGN_REPORT_PATH) &&
      doc.evidenceBasis.followupDesignSha256 === DESIGN_SHA256 &&
      doc.evidenceBasis.v9PacketSha256 === sha256File(V9_PACKET_PATH) &&
      doc.evidenceBasis.slot2VerifiedOutcomeSha256 === sha256File(SLOT2_OUTCOME_PATH) &&
      doc.evidenceBasis.empiricalAnalysisSha256 === sha256File(EMPIRICAL_ANALYSIS_PATH) &&
      doc.evidenceBasis.empiricalReportSha256 === sha256File(EMPIRICAL_REPORT_PATH) &&
      doc.evidenceBasis.preservationSha256 === PRESERVATION_SHA256
  );

  return { checks, scheduleWindowCounts, recomputedWorkTotals };
}

export function checkSeedsUniqueAndDisjoint(newSeeds, followupDesign) {
  const priorSeeds = new Set([
    ...followupDesign.seeds.legacy,
    ...followupDesign.seeds.freshNominal,
    ...followupDesign.seeds.joint,
    ...followupDesign.fixedExposures.bootstrapProfiles.map(p => p.seed),
    ...(followupDesign.timingDrift?.probes?.map(p => p.streamSeed) ?? []),
  ]);
  check(new Set(newSeeds).size === newSeeds.length, 'SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR:DUPLICATE');
  check(newSeeds.every(s => !priorSeeds.has(s)), 'SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR:PRIOR_REUSED');
}

export function runInvalidDesignTests(baseDoc, followupDesign) {
  const clone = () => JSON.parse(JSON.stringify(baseDoc));
  const setSchedule = (d, sched) => {
    d.physicalPlan.heldoutBatches.forEach((b, i) => {
      b.order = [...sched[i]];
    });
  };

  // All 12 original invalid-design cases + 15 new schedule/work regression cases
  const cases = [
    // Original 12
    ['authorization_active', 'ALL_AUTHORIZATIONS_FALSE_OR_ZERO', d => { d.authorization.physicalExecution = true; }],
    ['probe_authorized_nonzero', 'ALL_AUTHORIZATIONS_FALSE_OR_ZERO', d => { d.authorization.authorizedProbes = 1; }],
    ['weakened_ram_floor', 'RESOURCE_AND_64MIB_BOUNDS_UNCHANGED', d => { d.resourceAndStoragePolicy.minAvailableBeforeMiB = 1024; }],
    ['raised_byte_cap', 'RESOURCE_AND_64MIB_BOUNDS_UNCHANGED', d => { d.resourceAndStoragePolicy.maxCumulativeStudyBytes = 134217728; }],
    ['weakened_p95_rule', 'ALL_27_RULES_EXACT', d => { d.rules.p95Relative = 0.25; }],
    ['relaxed_primary_gate_53_of_54', 'PRIMARY_GATE_STRICT_AND_SEPARATE', d => { d.primaryAcceptance.requiredCandidateDPasses = 53; }],
    ['majority_seed_override_allowed', 'SEED_PANEL_NON_OVERRIDING', d => { d.seedSensitivityCheck.canOverridePrimary = true; }],
    ['best_fit_selection_allowed', 'FIT_ABLATION_NON_OVERRIDING', d => { d.fittingSampleSizeAblation.postHocBestFitSelectionForbidden = false; }],
    ['prior_seed_reused', 'SEED_DERIVATION_MISMATCH', d => { d.seedPolicy.confirmPredictionSeeds[0].seed = followupDesign.seeds.legacy[0]; }],
    ['v6_work_ceiling_exceeded', 'PHYSICAL_V6_CEILINGS', d => { d.physicalPlan.maxSingleCaptureWorkMs = 360000; }],
    ['heldout_enters_fit', 'HELDOUT_NEVER_ENTERS_FIT', d => { d.physicalPlan.heldoutDataMustNeverEnterFit = false; }],
    ['probes_marked_ruled_out', 'DRIFT_PROBES_DEFERRED_NOT_RULED_OUT', d => { d.timingResidualAudit.standaloneDriftProbesStatus = 'RULED_OUT'; }],

    // New 15 schedule & work regressions covering all 8 required groups
    ['sched_01_v1_pos0_pos5_swap_2C4V', 'HELDOUT_AGGREGATE_WINDOW_FAMILY_IMBALANCE', d => {
      const s = ORIGINAL_V1_HELDOUT_SCHEDULE.map(b => [...b]);
      [s[0][0], s[0][5]] = [s[0][5], s[0][0]];
      setSchedule(d, s);
    }],
    ['sched_02_original_v1_zero_middle_080', 'HELDOUT_AGGREGATE_WINDOW_LOAD_IMBALANCE', d => {
      setSchedule(d, ORIGINAL_V1_HELDOUT_SCHEDULE);
    }],
    ['sched_03_same_family_swap_breaks_load', 'HELDOUT_AGGREGATE_WINDOW_LOAD_IMBALANCE', d => {
      const o = d.physicalPlan.heldoutBatches[0].order;
      [o[0], o[2]] = [o[2], o[0]]; // C/0.20/1 <-> C/0.50/1
    }],
    ['sched_04_same_load_swap_breaks_family', 'HELDOUT_AGGREGATE_WINDOW_FAMILY_IMBALANCE', d => {
      const o = d.physicalPlan.heldoutBatches[0].order;
      [o[0], o[3]] = [o[3], o[0]]; // C/0.20/1 <-> V/0.20/1
    }],
    ['sched_05_duplicate_pair_with_valid_family_and_load', 'HELDOUT_WINDOW_FAMILY_LOAD_PAIR_COVERAGE', d => {
      setSchedule(d, [
        ['heldout/C/0.20/1', 'heldout/V/0.80/1', 'heldout/C/0.50/1', 'heldout/V/0.20/1', 'heldout/C/0.80/1', 'heldout/V/0.50/1'],
        ['heldout/C/0.20/2', 'heldout/V/0.50/2', 'heldout/C/0.80/2', 'heldout/V/0.20/2', 'heldout/C/0.50/2', 'heldout/V/0.80/2'],
        ['heldout/C/0.50/3', 'heldout/V/0.80/3', 'heldout/C/0.80/3', 'heldout/V/0.50/3', 'heldout/C/0.20/3', 'heldout/V/0.20/3'],
      ]);
    }],
    ['sched_06_within_batch_imbalance_with_valid_aggregates', 'HELDOUT_WITHIN_BATCH_WINDOW_FAMILY_IMBALANCE', d => {
      setSchedule(d, [
        ['heldout/C/0.20/1', 'heldout/C/0.80/1', 'heldout/C/0.50/1', 'heldout/V/0.20/1', 'heldout/V/0.80/1', 'heldout/V/0.50/1'],
        ['heldout/V/0.50/2', 'heldout/V/0.20/2', 'heldout/V/0.80/2', 'heldout/C/0.20/2', 'heldout/C/0.80/2', 'heldout/C/0.50/2'],
        ['heldout/C/0.50/3', 'heldout/V/0.80/3', 'heldout/C/0.80/3', 'heldout/V/0.50/3', 'heldout/C/0.20/3', 'heldout/V/0.20/3'],
      ]);
    }],
    ['sched_07a_malformed_id', 'HELDOUT_CELL_ID_MALFORMED', d => {
      d.physicalPlan.heldoutBatches[0].order[0] = 'C/0.20/1';
    }],
    ['sched_07b_unexpected_family', 'HELDOUT_CELL_ID_MALFORMED', d => {
      d.physicalPlan.heldoutBatches[0].order[0] = 'heldout/X/0.20/1';
    }],
    ['sched_07c_unexpected_load', 'HELDOUT_CELL_ID_MALFORMED', d => {
      d.physicalPlan.heldoutBatches[0].order[0] = 'heldout/C/0.90/1';
    }],
    ['sched_07d_duplicate_id_in_batch', 'HELDOUT_DUPLICATE_OR_MISSING_ID', d => {
      d.physicalPlan.heldoutBatches[0].order[5] = 'heldout/C/0.20/1';
    }],
    ['sched_07e_omitted_id_short_batch', 'HELDOUT_BATCH_COUNT_AND_SIZE', d => {
      d.physicalPlan.heldoutBatches[0].order.pop();
    }],
    ['sched_07f_cross_batch_replicate_swap', 'HELDOUT_BATCH_REPLICATE_MISMATCH', d => {
      const b1 = d.physicalPlan.heldoutBatches[0].order;
      const b2 = d.physicalPlan.heldoutBatches[1].order;
      const i1 = b1.indexOf('heldout/C/0.20/1');
      const i2 = b2.indexOf('heldout/C/0.20/2');
      [b1[i1], b2[i2]] = [b2[i2], b1[i1]];
    }],
    ['sched_08a_altered_heldout_work_stale_total', 'RECOMPUTED_WORK_TOTALS', d => {
      d.physicalPlan.heldoutBatches[0].plannedWorkMsByFamily.C = 220000;
    }],
    ['sched_08b_altered_fit_work_stale_total', 'RECOMPUTED_WORK_TOTALS', d => {
      d.physicalPlan.fitBatches[0].plannedWorkMsPerCell = 260000;
    }],
    ['sched_08c_stale_declared_total_work', 'RECOMPUTED_WORK_TOTALS', d => {
      d.physicalPlan.totalPlannedWorkMs = 5980000;
    }],

    // New 18 focused regressions closing the 3 reproduced V2 verifier gaps
    ['gap1_01_duplicate_heldout_seed_cell_id', 'SEED_MAPPING_DUPLICATE_ID', d => {
      d.seedPolicy.heldoutStreamSeeds[0].cellId = d.seedPolicy.heldoutStreamSeeds[1].cellId;
    }],
    ['gap1_02_duplicate_fit_seed_cell_id', 'SEED_MAPPING_DUPLICATE_ID', d => {
      d.seedPolicy.fitStreamSeeds[0].cellId = d.seedPolicy.fitStreamSeeds[1].cellId;
    }],
    ['gap1_03_missing_heldout_seed_entry', 'SEED_COUNTS', d => {
      d.seedPolicy.heldoutStreamSeeds.pop();
    }],
    ['gap1_04_unexpected_heldout_seed_id', 'SEED_MAPPING_UNEXPECTED_ID', d => {
      d.seedPolicy.heldoutStreamSeeds[0].cellId = 'heldout/C/0.90/1';
    }],
    ['gap1_05_unexpected_fit_seed_id', 'SEED_MAPPING_UNEXPECTED_ID', d => {
      d.seedPolicy.fitStreamSeeds[0].cellId = 'fit/C/9';
    }],
    ['gap1_06_swapped_heldout_seed_ids_keep_keys_and_seeds', 'SEED_MAPPING_METADATA_MISMATCH', d => {
      const a = d.seedPolicy.heldoutStreamSeeds[0];
      const b = d.seedPolicy.heldoutStreamSeeds[1];
      const tmp = a.cellId;
      a.cellId = b.cellId;
      b.cellId = tmp;
    }],
    ['gap1_07_swapped_fit_seed_ids_keep_keys_and_seeds', 'SEED_MAPPING_METADATA_MISMATCH', d => {
      const a = d.seedPolicy.fitStreamSeeds[0];
      const b = d.seedPolicy.fitStreamSeeds[1];
      const tmp = a.cellId;
      a.cellId = b.cellId;
      b.cellId = tmp;
    }],
    ['gap1_08_heldout_seed_wrong_key_for_id', 'SEED_MAPPING_KEY_MISMATCH', d => {
      d.seedPolicy.heldoutStreamSeeds[0].key = 'heldout-stream/C/0.20/2';
    }],
    ['gap1_09_fit_seed_wrong_segment_metadata', 'SEED_MAPPING_METADATA_MISMATCH', d => {
      d.seedPolicy.fitStreamSeeds[0].segment = 2;
    }],
    ['gap1_10_heldout_seed_wrong_family_metadata', 'SEED_MAPPING_METADATA_MISMATCH', d => {
      d.seedPolicy.heldoutStreamSeeds[0].family = 'V';
    }],
    ['gap1_11_heldout_seed_wrong_rho_metadata', 'SEED_MAPPING_METADATA_MISMATCH', d => {
      d.seedPolicy.heldoutStreamSeeds[0].rho = '0.50';
    }],
    ['gap1_12_heldout_seed_wrong_rep_metadata', 'SEED_MAPPING_METADATA_MISMATCH', d => {
      d.seedPolicy.heldoutStreamSeeds[0].rep = 3;
    }],
    ['gap2_01_declared_max_understated_1ms', 'DECLARED_MAX_CAPTURE_WORK_MISMATCH', d => {
      d.physicalPlan.maxSingleCaptureWorkMs = 1;
    }],
    ['gap2_02_declared_max_overstated_within_v6_ceiling', 'DECLARED_MAX_CAPTURE_WORK_MISMATCH', d => {
      d.physicalPlan.maxSingleCaptureWorkMs = 280000;
    }],
    ['gap3_01_fit_compensating_warmup_measurement_shift', 'PHASE_DURATION_INVALID', d => {
      d.physicalPlan.fitBatches[0].warmupMs += 1000;
      d.physicalPlan.fitBatches[0].measurementMs -= 1000;
    }],
    ['gap3_02_heldout_C_compensating_shift', 'PHASE_DURATION_INVALID', d => {
      d.physicalPlan.heldoutBatches[0].warmupMs += 1000;
      d.physicalPlan.heldoutBatches[0].measurementMsByFamily.C -= 1000;
    }],
    ['gap3_03_heldout_V_fractional_or_negative_phase', 'PHASE_DURATION_INVALID', d => {
      d.physicalPlan.heldoutBatches[0].measurementMsByFamily.V = 190000.5;
    }],
    ['gap3_04_altered_fit_duration_with_all_totals_recomputed', 'PHASE_DURATION_INVALID', d => {
      d.physicalPlan.fitBatches[0].measurementMs = 230000;
      d.physicalPlan.fitBatches[0].plannedWorkMsPerCell = 255000;
      d.physicalPlan.totalPlannedFitWorkMs = 4 * 255000 + 4 * 265000;
      d.physicalPlan.totalPlannedWorkMs = d.physicalPlan.totalPlannedFitWorkMs + d.physicalPlan.totalPlannedHeldoutWorkMs;
    }],
  ];

  const rejected = [];
  for (const [caseName, expectedCode, mutate] of cases) {
    const mutated = clone();
    mutate(mutated);
    let actualCode = null;
    try {
      validateDesign(mutated, followupDesign);
    } catch (err) {
      actualCode = String(err?.message ?? err);
    }
    check(
      actualCode != null && actualCode.startsWith(expectedCode),
      `INVALID_DESIGN_WRONG_OR_MISSING_REJECTION:${caseName}:expected=${expectedCode}:actual=${actualCode}`
    );
    rejected.push({ caseName, expectedCode, actualCode });
  }
  return rejected;
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const args = process.argv.slice(2);
  const writeMode = args.includes('--write');

  const followupDesign = JSON.parse(fs.readFileSync(FOLLOWUP_DESIGN_PATH, 'utf8'));
  if (writeMode) {
    const built = buildDesignDocument();
    fs.writeFileSync(DESIGN_PATH, JSON.stringify(built, null, 2) + '\n', 'utf8');
  }

  check(fs.existsSync(DESIGN_PATH), 'DESIGN_JSON_MISSING');
  const onDiskDesign = JSON.parse(fs.readFileSync(DESIGN_PATH, 'utf8'));
  const { checks, scheduleWindowCounts, recomputedWorkTotals } = validateDesign(onDiskDesign, followupDesign);
  const rejected = runInvalidDesignTests(onDiskDesign, followupDesign);

  // Confirm archived v1 matches expected schedule & has 0 middle 0.80 captures
  check(fs.existsSync(V1_ARCHIVE_DESIGN_PATH), 'V1_ARCHIVE_MISSING');
  const v1Doc = JSON.parse(fs.readFileSync(V1_ARCHIVE_DESIGN_PATH, 'utf8'));
  const v1Counts = computeHeldoutScheduleCounts(v1Doc.physicalPlan.heldoutBatches);
  check(v1Counts.aggregateLoadByWindow.middle['0.80'] === 0, 'V1_ARCHIVE_UNEXPECTED_MIDDLE_080');

  const v9PacketCheck = verifyPacket(V9_PACKET_PATH, ROOT);
  const preservation = verifyPreservation(ROOT);
  check(v9PacketCheck.packetSha256 === EXPECTED_V9_PACKET_SHA256 && v9PacketCheck.pinnedFilesVerified === 21, 'V9_PACKET_CHECK_FAILED');
  check(preservation.verified === true && preservation.protectedFilesVerified === 599 && preservation.externalVerified === 1, 'PRESERVATION_CHECK_FAILED');
  check(sha256File(EMPIRICAL_ANALYSIS_PATH) === EXPECTED_EMPIRICAL_ANALYSIS_SHA256, 'EMPIRICAL_ANALYSIS_HASH_CHANGED');
  check(!fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json')), 'SLOT3_ATTEMPT_UNEXPECTEDLY_EXISTS');

  const summary = canonical({
    format: 'RL_SV_CONFIRMATORY_DESIGN_CHECKS_R1',
    revision: 'R1-VERIFIER-HARDENING-V3',
    status: 'DESIGN_CONSISTENT_NOT_IMPLEMENTED_OR_REGISTERED',
    designSha256: sha256File(DESIGN_PATH),
    verifierSha256: sha256File(path.join(HERE, 'verify-design.mjs')),
    rulesSha256: R2_RULES_SHA256,
    checksPassed: checks.length,
    checks,
    invalidDesignsRejected: rejected.length,
    rejections: rejected,
    scheduleWindowCounts,
    recomputedWorkTotals,
    guardPrecedenceNotes: [
      'Guard order in validateHeldoutSchedule(): (1) batch count/size -> (2) strict cell ID syntax -> (3) batch replicate assignment -> (4) global uniqueness + per-batch 6-pair bijection -> (5) aggregate window family 3C/3V -> (6) within-batch window family 1C/1V -> (7) aggregate window load 2/2/2 -> (8) aggregate window family-by-load pair coverage 1 each.',
      'sched_01 (v1 pos0<->pos5 swap) and sched_04 (same-load family swap) violate both aggregate and within-batch family balance; Guard 5 fires first. sched_06 isolates Guard 6 with valid aggregate 3C/3V, 2/2/2 loads, and 1-each pair coverage.',
      'Redundancy note: Guard 8 (every family/load pair === 1 per window) mathematically implies Guard 5 (3C/3V) and Guard 7 (2/2/2 loads). Guards 5 and 7 are retained for explicit diagnostic clarity and defense in depth, and mutation-check.mjs tests checkAggregateWindowCounts() directly to prove weakening any guard is caught.',
      'validateHeldoutSchedule() runs before recomputePhysicalWorkTotals() so malformed, omitted, duplicated, cross-batch, or imbalanced held-out IDs always report their exact schedule guard before work totals are recomputed.',
      'For prior_seed_reused, SEED_DERIVATION_MISMATCH fires before checkSeedsUniqueAndDisjoint(); mutation-check.mjs tests checkSeedsUniqueAndDisjoint() directly to ensure CM_08_ALLOW_PRIOR_SEED_REUSE is detected.',
    ],
    protectedFilesVerified: preservation.protectedFilesVerified,
    externalV6Verified: preservation.externalVerified,
    v9PacketPinsVerified: v9PacketCheck.pinnedFilesVerified,
    empiricalAnalysisIntact: true,
    attemptSlot3Exists: false,
    plannedPhysicalCaptures: recomputedWorkTotals.totalFreshCaptures,
    plannedWorkMsTotal: recomputedWorkTotals.totalPlannedWorkMs,
    plannedOfflineRecords: 252,
    authorizedPhysicalCaptures: 0,
    authorizedProbes: 0,
    authorizedOfflinePredictions: 0,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
  });

  if (writeMode) {
    fs.writeFileSync(CHECKS_PATH, JSON.stringify(summary, null, 2) + '\n', 'utf8');
  }
  console.log(JSON.stringify(summary, null, 2));
}
