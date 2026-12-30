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
  loadAndVerifyDesign,
  sha256File,
  verifyPreservation,
} from '../../../calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs';
import { metricsFromRaw } from '../../../calibration/region-lab/pilots/service-variability-diagnostics-r1/retention.mjs';
import {
  buildFollowupPlan,
  groupDuplicateScenarios,
} from '../../../calibration/region-lab/pilots/service-variability-followup-r1/planner.mjs';
import {
  computeTimingResiduals,
  decomposeFiniteGrid,
} from '../../../calibration/region-lab/pilots/service-variability-followup-r1/analysis.mjs';
import { verifyPacket } from '../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs';
import { compareMetrics } from '../../../calibration/region-lab/pilots/service-variability-r2/analysis.mjs';
import { validatePlan } from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import { CELL_ORDER } from '../../../calibration/region-lab/pilots/service-variability-r2/plan.mjs';
import { mean } from '../../../calibration/region-lab/pilots/service-variability-diagnostics-r1/uncertainty.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const PACKET_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json');
const RECORDS_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records');
const SLOT2_OUTCOME_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/slot-2-verified-outcome.json');
const CAMPAIGN_DIR = path.join(ROOT, 'docs/audit/region-lab-service-variability-campaign-r2/runs/campaign-r2-20261225T094536Z');
const CAMPAIGN_REPORT_PATH = path.join(CAMPAIGN_DIR, 'campaign-report.json');
const OUTPUT_PATH = path.join(HERE, 'empirical-analysis.json');

const FAMILIES = ['C', 'V'];
const RHOS = ['0.20', '0.50', '0.80'];
const CANDIDATES = ['M', 'D'];
const BLOCK_LENGTHS = [32, 128];
const FAILING_CELLS = ['heldout/C/0.80/2', 'heldout/V/0.20/1', 'heldout/V/0.80/3'];

function sampleSd(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((acc, v) => acc + (v - m) ** 2, 0) / (values.length - 1));
}

function medianSorted(sorted) {
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarize(values) {
  check(Array.isArray(values) && values.length > 0 && values.every(Number.isFinite), 'SUMMARY_VALUES_INVALID');
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  return {
    count: values.length,
    min,
    median: medianSorted(sorted),
    mean: mean(values),
    max,
    sd: sampleSd(values),
    range: max - min,
  };
}

function relErr(predicted, measured) {
  return measured > 0 ? Math.abs(predicted - measured) / measured : null;
}

function cellDirName(cellId) {
  return cellId.replace(/\//g, '_');
}

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function extractProfileFromScenario(scenario) {
  const appProf = scenario.profiles.find(p => p.component === 'app');
  const dbProf = scenario.profiles.find(p => p.component === 'db');
  check(appProf && dbProf, 'SCENARIO_PROFILES_MISSING');
  const appSt = appProf.properties.serviceTime;
  const dbSt = dbProf.properties.readServiceTime;
  const appMeanMs = appSt.kind === 'constant' ? appSt.valueMs : appSt.meanMs;
  const appCv = appSt.kind === 'constant' ? 0 : appSt.coefficientOfVariation;
  const stubMeanMs = dbSt.kind === 'constant' ? dbSt.valueMs : dbSt.meanMs;
  const stubCv = dbSt.kind === 'constant' ? 0 : dbSt.coefficientOfVariation;
  return {
    appKind: appSt.kind,
    appMeanMs,
    appCv,
    stubKind: dbSt.kind,
    stubMeanMs,
    stubCv,
    totalMeanMs: appMeanMs + stubMeanMs,
    baselineRps: scenario.workload.baselineRps,
    effectiveUtilization: (scenario.workload.baselineRps * (appMeanMs + stubMeanMs)) / 1000,
  };
}

function withShares(decomp) {
  check(decomp.status === 'OK', 'DECOMPOSITION_UNAVAILABLE');
  const t = decomp.total;
  return {
    ...decomp,
    fitShare: t > 0 ? decomp.fit / t : 0,
    seedShare: t > 0 ? decomp.seed / t : 0,
    interactionShare: t > 0 ? decomp.interaction / t : 0,
  };
}

// ---------------------------------------------------------------------------
// 1. Verify pinned packet, design, preservation, and load all 912 records
// ---------------------------------------------------------------------------
const packetVerification = verifyPacket(PACKET_PATH, ROOT);
const design = loadAndVerifyDesign(ROOT);
const preservation = verifyPreservation(ROOT);
const slot2Outcome = loadJson(SLOT2_OUTCOME_PATH);
const plan = buildFollowupPlan(design);

check(plan.totalRecords === 912, 'PLAN_TOTAL_NOT_912');
check(fs.existsSync(RECORDS_DIR), 'RECORDS_DIR_MISSING');
const recordFiles = fs.readdirSync(RECORDS_DIR).filter(f => f.endsWith('.json')).sort();
check(recordFiles.length === 912, 'RECORD_FILE_COUNT_NOT_912:' + recordFiles.length);

const plannedRoleKeys = new Set(plan.batches.flatMap(b => b.roleIds));
const recordsByRole = new Map();
const recordsList = [];
const profileMetaById = new Map();

for (const file of recordFiles) {
  const fullPath = path.join(RECORDS_DIR, file);
  const rec = loadJson(fullPath);
  check(rec.format === 'RL_SV_FOLLOWUP_RECORD_R1', 'RECORD_FORMAT_INVALID:' + file);
  const { recordHash, ...body } = rec;
  check(hash(body) === recordHash, 'RECORD_HASH_MISMATCH:' + file);
  check(hash(rec.scenario) === rec.scenarioHash, 'SCENARIO_HASH_MISMATCH:' + file);
  check(rec.status === 'SUCCESS', 'RECORD_NOT_SUCCESS:' + rec.roleKey + ':' + rec.status);
  check(rec.physicalExecuted === false, 'OFFLINE_RECORD_MARKED_PHYSICAL:' + rec.roleKey);
  check(rec.acceptance === false && rec.releaseAccepted === false && rec.productionCalibrated === false, 'RECORD_ACCEPTANCE_FLAG_INVALID:' + rec.roleKey);
  check(rec.scenario?.runOptions?.seed === rec.seed, 'SCENARIO_SEED_MISMATCH:' + rec.roleKey);
  const durationSeconds = rec.scenario?.workload?.durationSeconds;
  check(Number.isFinite(durationSeconds) && durationSeconds > 0, 'SCENARIO_DURATION_INVALID:' + rec.roleKey);
  const expectedMetrics = metricsFromRaw(rec.rawResult, durationSeconds * 1000);
  check(hash(rec.metrics) === hash(expectedMetrics), 'RAW_METRIC_MISMATCH:' + rec.roleKey);
  check(rec.metrics.offered === rec.metrics.successes + rec.metrics.failures + rec.metrics.unresolved, 'PREDICTION_CONSERVATION:' + rec.roleKey);
  check(plannedRoleKeys.has(rec.roleKey), 'UNEXPECTED_ROLE_KEY:' + rec.roleKey);
  check(!recordsByRole.has(rec.roleKey), 'DUPLICATE_ROLE_KEY:' + rec.roleKey);
  recordsByRole.set(rec.roleKey, rec);
  recordsList.push(rec);

  if (rec.profileKind === 'FITTING_ONLY_CIRCULAR_BLOCK_RESAMPLE' && rec.candidate === 'D') {
    const pf = extractProfileFromScenario(rec.scenario);
    if (!profileMetaById.has(rec.profileId)) {
      profileMetaById.set(rec.profileId, {
        profileId: rec.profileId,
        family: rec.family,
        blockRoots: Number(rec.profileId.split('-')[1].slice(1)),
        draw: Number(rec.profileId.split('-')[2].slice(1)),
        profileDerivationHash: rec.profileDerivationHash,
        rateAnchorFitHash: rec.rateAnchorFitHash,
        appMeanMs: pf.appMeanMs,
        appCv: pf.appCv,
        stubMeanMs: pf.stubMeanMs,
        stubCv: pf.stubCv,
        totalMeanMs: pf.totalMeanMs,
      });
    }
  }
}
check(recordsByRole.size === 912, 'LOADED_ROLE_COUNT_NOT_912');

// Group duplicates across all 912 records and verify C/M vs C/D parity.
const duplicateSummary = groupDuplicateScenarios(
  recordsList.map(r => ({
    roleKey: r.roleKey,
    scenarioHash: r.scenarioHash,
    inputHash: r.inputHash,
    seed: r.seed,
  }))
);

const legacySeeds = design.seeds.legacy;
const freshNominalSeeds = design.seeds.freshNominal;
const nominalSeeds = [...legacySeeds, ...freshNominalSeeds];
const jointSeeds = design.seeds.joint;

let constantParityChecks = 0;
for (const rho of RHOS) {
  for (const seed of nominalSeeds) {
    const mRec = recordsByRole.get(`C|${rho}|M|${seed}|FROZEN_R2_POINT_FIT`);
    const dRec = recordsByRole.get(`C|${rho}|D|${seed}|FROZEN_R2_POINT_FIT`);
    check(hash(mRec.metrics) === hash(dRec.metrics), `CONSTANT_NOMINAL_PARITY_FAILED:${rho}:${seed}`);
    constantParityChecks++;
  }
  for (const L of BLOCK_LENGTHS) {
    for (let b = 0; b < 8; b++) {
      const profileId = `C-L${L}-B${b}`;
      for (const seed of jointSeeds) {
        const mRec = recordsByRole.get(`C|${rho}|M|${seed}|${profileId}`);
        const dRec = recordsByRole.get(`C|${rho}|D|${seed}|${profileId}`);
        check(hash(mRec.metrics) === hash(dRec.metrics), `CONSTANT_JOINT_PARITY_FAILED:${rho}:${profileId}:${seed}`);
        constantParityChecks++;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Load & verify all 20 frozen campaign-r2 captures and 108 legacy matches
// ---------------------------------------------------------------------------
const campaignReport = loadJson(CAMPAIGN_REPORT_PATH);
const reportCellsById = new Map(campaignReport.cells.map(c => [c.cellId, c]));
const capturesByCellId = new Map();
const measuredByCellId = new Map();

for (const cellId of CELL_ORDER) {
  const dir = path.join(CAMPAIGN_DIR, cellDirName(cellId));
  const rawPlan = loadJson(path.join(dir, 'plan.json'));
  const cellPlan = validatePlan(rawPlan.plan ?? rawPlan);
  const rawCollection = loadJson(path.join(dir, 'collection.json'));
  const { captureHash: colHash, ...colBody } = rawCollection;
  check(hash(colBody) === colHash, 'COLLECTION_HASH_MISMATCH:' + cellId);
  check(rawCollection.planHash === cellPlan.planHash, 'COLLECTION_PLAN_HASH_MISMATCH:' + cellId);
  const collection = rawCollection;
  capturesByCellId.set(cellId, { plan: cellPlan, collection });
  if (cellId.startsWith('heldout/')) {
    const rc = reportCellsById.get(cellId);
    check(rc != null, 'MISSING_REPORT_CELL:' + cellId);
    check(rc.captureHash === collection.captureHash, 'CAPTURE_HASH_MISMATCH:' + cellId);
    measuredByCellId.set(cellId, rc.measured);
  }
}

let legacyParityMatched = 0;
let maxP95ErrDiff = 0;
for (const family of FAMILIES) {
  for (const rho of RHOS) {
    for (let rep = 1; rep <= 3; rep++) {
      const cellId = `heldout/${family}/${rho}/${rep}`;
      const rc = reportCellsById.get(cellId);
      const measured = rc.measured;
      for (let si = 0; si < legacySeeds.length; si++) {
        const seed = legacySeeds[si];
        for (const candidate of CANDIDATES) {
          const rec = recordsByRole.get(`${family}|${rho}|${candidate}|${seed}|FROZEN_R2_POINT_FIT`);
          const cmp = compareMetrics(measured, rec.metrics);
          const expected = candidate === 'M' ? rc.comparisonsM[si] : rc.comparisonsD[si];
          check(cmp.status === expected.status, `LEGACY_STATUS_MISMATCH:${cellId}:${candidate}:${seed}`);
          check(hash(cmp.reasons) === hash(expected.reasons), `LEGACY_REASONS_MISMATCH:${cellId}:${candidate}:${seed}`);
          const diff = Math.abs(cmp.p95RelativeError - expected.p95RelativeError);
          if (diff > maxP95ErrDiff) maxP95ErrDiff = diff;
          check(diff <= 1e-12, `LEGACY_P95ERR_MISMATCH:${cellId}:${candidate}:${seed}:${diff}`);
          legacyParityMatched++;
        }
      }
    }
  }
}
check(legacyParityMatched === 108, 'LEGACY_PARITY_COUNT_NOT_108');

// ---------------------------------------------------------------------------
// 3. Phase A — Nominal public-seed sensitivity (144 roles, 432 comparisons)
// ---------------------------------------------------------------------------
const phaseAGroups = [];
const phaseACellComparisons = [];
const phaseAPairedMD = [];
let totalPhaseAComparisons = 0;

for (const family of FAMILIES) {
  for (const rho of RHOS) {
    for (const candidate of CANDIDATES) {
      const recs = nominalSeeds.map(s => recordsByRole.get(`${family}|${rho}|${candidate}|${s}|FROZEN_R2_POINT_FIT`));
      const legacyRecs = legacySeeds.map(s => recordsByRole.get(`${family}|${rho}|${candidate}|${s}|FROZEN_R2_POINT_FIT`));
      const freshRecs = freshNominalSeeds.map(s => recordsByRole.get(`${family}|${rho}|${candidate}|${s}|FROZEN_R2_POINT_FIT`));

      const obsComparisons = {};
      for (let rep = 1; rep <= 3; rep++) {
        const cellId = `heldout/${family}/${rho}/${rep}`;
        const measured = measuredByCellId.get(cellId);
        const rows = recs.map(r => {
          const cmp = compareMetrics(measured, r.metrics);
          totalPhaseAComparisons++;
          return {
            seed: r.seed,
            panel: legacySeeds.includes(r.seed) ? 'legacy3' : 'fresh9',
            p50Ms: r.metrics.p50Ms,
            p95Ms: r.metrics.p95Ms,
            throughputRps: r.metrics.throughputRps,
            errorRate: r.metrics.errorRate,
            p50RelativeError: relErr(r.metrics.p50Ms, measured.p50Ms),
            p95RelativeError: cmp.p95RelativeError,
            status: cmp.status,
            reasons: cmp.reasons,
          };
        });
        const failReasonCounts = {};
        let passCount = 0;
        let legacyPassCount = 0;
        let freshPassCount = 0;
        for (const row of rows) {
          if (row.status === 'PASS') {
            passCount++;
            if (row.panel === 'legacy3') legacyPassCount++;
            else freshPassCount++;
          } else {
            for (const reason of row.reasons) {
              failReasonCounts[reason] = (failReasonCounts[reason] ?? 0) + 1;
            }
          }
        }
        const entry = {
          cellId,
          family,
          rho,
          candidate,
          measuredP50Ms: measured.p50Ms,
          measuredP95Ms: measured.p95Ms,
          passCount,
          totalSeeds: rows.length,
          legacyPassCount,
          freshPassCount,
          failReasonCounts,
          measuredP50InNominalRange: measured.p50Ms >= Math.min(...rows.map(r => r.p50Ms)) && measured.p50Ms <= Math.max(...rows.map(r => r.p50Ms)),
          measuredP95InNominalRange: measured.p95Ms >= Math.min(...rows.map(r => r.p95Ms)) && measured.p95Ms <= Math.max(...rows.map(r => r.p95Ms)),
          p50RelativeErrorSummary: summarize(rows.map(r => r.p50RelativeError)),
          p95RelativeErrorSummary: summarize(rows.map(r => r.p95RelativeError)),
          perSeed: rows,
        };
        obsComparisons[cellId] = entry;
        phaseACellComparisons.push(entry);
      }

      phaseAGroups.push({
        family,
        rho,
        candidate,
        p50All12: summarize(recs.map(r => r.metrics.p50Ms)),
        p95All12: summarize(recs.map(r => r.metrics.p95Ms)),
        p50Legacy3: summarize(legacyRecs.map(r => r.metrics.p50Ms)),
        p95Legacy3: summarize(legacyRecs.map(r => r.metrics.p95Ms)),
        p50Fresh9: summarize(freshRecs.map(r => r.metrics.p50Ms)),
        p95Fresh9: summarize(freshRecs.map(r => r.metrics.p95Ms)),
        throughputAll12: summarize(recs.map(r => r.metrics.throughputRps)),
        errorRateAll12: summarize(recs.map(r => r.metrics.errorRate)),
        obsComparisons,
      });
    }

    // Paired M - D p95 relative error difference across the 12 nominal seeds.
    for (let rep = 1; rep <= 3; rep++) {
      const cellId = `heldout/${family}/${rho}/${rep}`;
      const measured = measuredByCellId.get(cellId);
      const diffs = nominalSeeds.map(seed => {
        const mRec = recordsByRole.get(`${family}|${rho}|M|${seed}|FROZEN_R2_POINT_FIT`);
        const dRec = recordsByRole.get(`${family}|${rho}|D|${seed}|FROZEN_R2_POINT_FIT`);
        return compareMetrics(measured, mRec.metrics).p95RelativeError - compareMetrics(measured, dRec.metrics).p95RelativeError;
      });
      phaseAPairedMD.push({
        cellId,
        family,
        rho,
        p95LossDiff_M_minus_D: summarize(diffs),
        dStrictlyBetterCount: diffs.filter(d => d > 0).length,
        tiedCount: diffs.filter(d => d === 0).length,
        mStrictlyBetterCount: diffs.filter(d => d < 0).length,
      });
    }
  }
}
check(totalPhaseAComparisons === 432, 'PHASE_A_COMPARISONS_NOT_432');

// ---------------------------------------------------------------------------
// 4. Phase B — Crossed fitting-only perturbations x 4 joint seeds (768 roles)
// ---------------------------------------------------------------------------
const derivedProfiles = [...profileMetaById.values()].sort((a, b) => a.profileId.localeCompare(b.profileId));
check(derivedProfiles.length === 32, 'DERIVED_PROFILE_COUNT_NOT_32:' + derivedProfiles.length);

const phaseBGrids = [];
const phaseBPairedMD = [];
let totalPhaseBComparisons = 0;

for (const family of FAMILIES) {
  for (const rho of RHOS) {
    for (const L of BLOCK_LENGTHS) {
      const profileIds = Array.from({ length: 8 }, (_, b) => `${family}-L${L}-B${b}`);
      const effUtils = profileIds.map(pid => extractProfileFromScenario(
        recordsByRole.get(`${family}|${rho}|D|${jointSeeds[0]}|${pid}`).scenario
      ).effectiveUtilization);

      for (const candidate of CANDIDATES) {
        const gridP50 = profileIds.map(pid => jointSeeds.map(seed => recordsByRole.get(`${family}|${rho}|${candidate}|${seed}|${pid}`).metrics.p50Ms));
        const gridP95 = profileIds.map(pid => jointSeeds.map(seed => recordsByRole.get(`${family}|${rho}|${candidate}|${seed}|${pid}`).metrics.p95Ms));
        const flatP50 = gridP50.flat();
        const flatP95 = gridP95.flat();

        const decompP50 = withShares(decomposeFiniteGrid(gridP50, { strict: true }));
        const decompP95 = withShares(decomposeFiniteGrid(gridP95, { strict: true }));

        const obsChecks = {};
        for (let rep = 1; rep <= 3; rep++) {
          const cellId = `heldout/${family}/${rho}/${rep}`;
          const measured = measuredByCellId.get(cellId);
          let passCount = 0;
          const failReasonCounts = {};
          for (const pid of profileIds) {
            for (const seed of jointSeeds) {
              const rec = recordsByRole.get(`${family}|${rho}|${candidate}|${seed}|${pid}`);
              const cmp = compareMetrics(measured, rec.metrics);
              totalPhaseBComparisons++;
              if (cmp.status === 'PASS') passCount++;
              else for (const reason of cmp.reasons) failReasonCounts[reason] = (failReasonCounts[reason] ?? 0) + 1;
            }
          }
          obsChecks[cellId] = {
            cellId,
            measuredP50Ms: measured.p50Ms,
            measuredP95Ms: measured.p95Ms,
            measuredP50InExploratoryRange: measured.p50Ms >= Math.min(...flatP50) && measured.p50Ms <= Math.max(...flatP50),
            measuredP95InExploratoryRange: measured.p95Ms >= Math.min(...flatP95) && measured.p95Ms <= Math.max(...flatP95),
            passCount,
            totalRecords: 32,
            failReasonCounts,
          };
        }

        phaseBGrids.push({
          family,
          rho,
          candidate,
          blockRoots: L,
          effectiveUtilizationRange: summarize(effUtils),
          p50Summary: summarize(flatP50),
          p95Summary: summarize(flatP95),
          decompositionP50: decompP50,
          decompositionP95: decompP95,
          obsChecks,
          classification: 'FINITE_GRID_ALGEBRAIC_DECOMPOSITION_NOT_COVERAGE',
          acceptanceEffect: 'NONE',
        });
      }

      // Paired M - D loss-difference 8x4 decomposition for each held-out observation.
      for (let rep = 1; rep <= 3; rep++) {
        const cellId = `heldout/${family}/${rho}/${rep}`;
        const measured = measuredByCellId.get(cellId);
        const gridDiff = profileIds.map(pid => jointSeeds.map(seed => {
          const mRec = recordsByRole.get(`${family}|${rho}|M|${seed}|${pid}`);
          const dRec = recordsByRole.get(`${family}|${rho}|D|${seed}|${pid}`);
          return compareMetrics(measured, mRec.metrics).p95RelativeError - compareMetrics(measured, dRec.metrics).p95RelativeError;
        }));
        const flatDiff = gridDiff.flat();
        phaseBPairedMD.push({
          cellId,
          family,
          rho,
          blockRoots: L,
          p95LossDiff_M_minus_D: summarize(flatDiff),
          dStrictlyBetterCount: flatDiff.filter(d => d > 0).length,
          tiedCount: flatDiff.filter(d => d === 0).length,
          mStrictlyBetterCount: flatDiff.filter(d => d < 0).length,
          decomposition: withShares(decomposeFiniteGrid(gridDiff, { strict: true })),
        });
      }
    }
  }
}
check(totalPhaseBComparisons === 2304, 'PHASE_B_COMPARISONS_NOT_2304');

// ---------------------------------------------------------------------------
// 5. Phase C — Timing-residual analysis across all 20 frozen captures
// ---------------------------------------------------------------------------
const phaseCCaptures = [];
for (const cellId of CELL_ORDER) {
  const { plan: cellPlan, collection } = capturesByCellId.get(cellId);
  const residuals = computeTimingResiduals(cellPlan, collection.rows);
  const ok = collection.rows.filter(r => r.outcome === 'SUCCESS');
  const measOk = ok.filter(r => r.serviceStartMs >= cellPlan.warmupMs && r.serviceStartMs < cellPlan.warmupMs + cellPlan.measurementMs);
  const appDurMeanMs = mean(ok.map(r => r.serviceEndMs - r.serviceStartMs));
  const stubDurMeanMs = mean(ok.map(r => r.stubEndMs - r.stubStartMs));
  const targetMeanMs = mean(ok.map(r => r.targetMs));
  const stubTargetMeanMs = mean(ok.map(r => r.stubTargetMs));
  const appOv = ok.map(r => (r.serviceEndMs - r.serviceStartMs) - r.targetMs);
  const stubOv = ok.map(r => (r.stubEndMs - r.stubStartMs) - r.stubTargetMs);

  phaseCCaptures.push({
    cellId,
    family: cellPlan.family,
    phase: cellPlan.phase,
    captureHash: collection.captureHash,
    totalRows: collection.rows.length,
    measurementWindowSuccessCount: measOk.length,
    appDurMeanMs,
    targetMeanMs,
    stubDurMeanMs,
    stubTargetMeanMs,
    appOvershootSummary: summarize(appOv),
    stubOvershootSummary: summarize(stubOv),
    residuals,
  });
}

function summarizeFitVsHeldout(family) {
  const fit = phaseCCaptures.find(c => c.cellId === `fit/${family}`);
  const heldout = phaseCCaptures.filter(c => c.family === family && c.phase === 'heldout');
  const heldoutAppOvMeans = heldout.map(c => c.residuals.means.appOvershootMs);
  const heldoutStubOvMeans = heldout.map(c => c.residuals.means.stubOvershootMs);
  const heldoutDispatchMeans = heldout.map(c => c.residuals.means.dispatchLagMs);
  const heldoutAppDurMeans = heldout.map(c => c.appDurMeanMs);
  const heldoutTargetMeans = heldout.map(c => c.targetMeanMs);
  return {
    family,
    fitCellId: fit.cellId,
    fitAppOvershootMeanMs: fit.residuals.means.appOvershootMs,
    fitStubOvershootMeanMs: fit.residuals.means.stubOvershootMs,
    fitDispatchLagMeanMs: fit.residuals.means.dispatchLagMs,
    fitAppDurMeanMs: fit.appDurMeanMs,
    fitTargetMeanMs: fit.targetMeanMs,
    heldoutCellCount: heldout.length,
    heldoutAppOvershootAcrossCells: summarize(heldoutAppOvMeans),
    heldoutStubOvershootAcrossCells: summarize(heldoutStubOvMeans),
    heldoutDispatchLagAcrossCells: summarize(heldoutDispatchMeans),
    heldoutAppDurAcrossCells: summarize(heldoutAppDurMeans),
    heldoutTargetAcrossCells: summarize(heldoutTargetMeans),
    heldoutAppOvershootMinusFitMs: mean(heldoutAppOvMeans) - fit.residuals.means.appOvershootMs,
    heldoutStubOvershootMinusFitMs: mean(heldoutStubOvMeans) - fit.residuals.means.stubOvershootMs,
    causalClaim: 'NONE_DESCRIPTIVE_ONLY',
    acceptanceEffect: 'NONE',
  };
}

const phaseCSummary = {
  fitVsHeldoutC: summarizeFitVsHeldout('C'),
  fitVsHeldoutV: summarizeFitVsHeldout('V'),
  maxAbsHoldOverheadMeanMs: Math.max(...phaseCCaptures.map(c => Math.abs(c.residuals.means.holdOverheadMs))),
  causalClaim: 'NONE_DESCRIPTIVE_ONLY',
  acceptanceEffect: 'NONE',
};

// Focused view on the 3 historically failing cells
const failingCellDiagnostics = FAILING_CELLS.map(cellId => {
  const [, family, rho] = cellId.split('/');
  const phaseAD = phaseACellComparisons.find(x => x.cellId === cellId && x.candidate === 'D');
  const phaseAM = phaseACellComparisons.find(x => x.cellId === cellId && x.candidate === 'M');
  const phaseB32D = phaseBGrids.find(x => x.family === family && x.rho === rho && x.candidate === 'D' && x.blockRoots === 32);
  const phaseB128D = phaseBGrids.find(x => x.family === family && x.rho === rho && x.candidate === 'D' && x.blockRoots === 128);
  const timing = phaseCCaptures.find(c => c.cellId === cellId);
  const fitTiming = phaseCCaptures.find(c => c.cellId === `fit/${family}`);
  return {
    cellId,
    family,
    rho,
    measuredP50Ms: phaseAD.measuredP50Ms,
    measuredP95Ms: phaseAD.measuredP95Ms,
    nominalD: {
      passCount: phaseAD.passCount,
      totalSeeds: phaseAD.totalSeeds,
      legacyPassCount: phaseAD.legacyPassCount,
      freshPassCount: phaseAD.freshPassCount,
      failReasonCounts: phaseAD.failReasonCounts,
      measuredP50InNominalRange: phaseAD.measuredP50InNominalRange,
      measuredP95InNominalRange: phaseAD.measuredP95InNominalRange,
      p50RelErr: phaseAD.p50RelativeErrorSummary,
      p95RelErr: phaseAD.p95RelativeErrorSummary,
    },
    nominalM: {
      passCount: phaseAM.passCount,
      totalSeeds: phaseAM.totalSeeds,
      failReasonCounts: phaseAM.failReasonCounts,
    },
    jointL32D: {
      p50Summary: phaseB32D.p50Summary,
      p95Summary: phaseB32D.p95Summary,
      decompP50Shares: {
        fit: phaseB32D.decompositionP50.fitShare,
        seed: phaseB32D.decompositionP50.seedShare,
        interaction: phaseB32D.decompositionP50.interactionShare,
        totalMs2: phaseB32D.decompositionP50.total,
      },
      decompP95Shares: {
        fit: phaseB32D.decompositionP95.fitShare,
        seed: phaseB32D.decompositionP95.seedShare,
        interaction: phaseB32D.decompositionP95.interactionShare,
        totalMs2: phaseB32D.decompositionP95.total,
      },
      obsCheck: phaseB32D.obsChecks[cellId],
    },
    jointL128D: {
      p50Summary: phaseB128D.p50Summary,
      p95Summary: phaseB128D.p95Summary,
      decompP50Shares: {
        fit: phaseB128D.decompositionP50.fitShare,
        seed: phaseB128D.decompositionP50.seedShare,
        interaction: phaseB128D.decompositionP50.interactionShare,
        totalMs2: phaseB128D.decompositionP50.total,
      },
      decompP95Shares: {
        fit: phaseB128D.decompositionP95.fitShare,
        seed: phaseB128D.decompositionP95.seedShare,
        interaction: phaseB128D.decompositionP95.interactionShare,
        totalMs2: phaseB128D.decompositionP95.total,
      },
      obsCheck: phaseB128D.obsChecks[cellId],
    },
    timingComparison: {
      cellAppOvershootMeanMs: timing.residuals.means.appOvershootMs,
      fitAppOvershootMeanMs: fitTiming.residuals.means.appOvershootMs,
      cellStubOvershootMeanMs: timing.residuals.means.stubOvershootMs,
      fitStubOvershootMeanMs: fitTiming.residuals.means.stubOvershootMs,
      cellAppDurMeanMs: timing.appDurMeanMs,
      fitAppDurMeanMs: fitTiming.appDurMeanMs,
      cellTargetMeanMs: timing.targetMeanMs,
      fitTargetMeanMs: fitTiming.targetMeanMs,
      cellAppOvershootLag1Autocorr: timing.residuals.appOvershootLag1Autocorr,
      cellStubOvershootLag1Autocorr: timing.residuals.stubOvershootLag1Autocorr,
    },
  };
});

const resultBody = {
  format: 'RL_SV_FOLLOWUP_EMPIRICAL_ANALYSIS_R1',
  generatedAt: new Date().toISOString(),
  mode: 'READ_ONLY_OFFLINE_EMPIRICAL_ANALYSIS',
  provenance: {
    packetSha256: packetVerification.packetSha256,
    packetPinnedFilesVerified: packetVerification.pinnedFilesVerified,
    designSha256: DESIGN_SHA256,
    rulesSha256: R2_RULES_SHA256,
    preservationSha256: PRESERVATION_SHA256,
    slot2VerifiedOutcomeSha256: sha256File(SLOT2_OUTCOME_PATH),
    slot2ProposalHash: slot2Outcome.proposalHash,
    campaignReportSha256: sha256File(CAMPAIGN_REPORT_PATH),
    protectedFilesVerified: preservation.protectedFilesVerified,
    externalVerified: preservation.externalVerified,
  },
  integrity: {
    recordsLoaded: recordsList.length,
    recordStatusCounts: { SUCCESS: recordsList.length, ERROR: 0 },
    duplicateScenarios: {
      totalRoleRecords: duplicateSummary.totalRoleRecords,
      distinctScenarioCount: duplicateSummary.distinctScenarioCount,
      duplicateGroupCount: duplicateSummary.duplicateGroupCount,
    },
    constantParityChecksPassed: constantParityChecks,
    legacyParityMatched,
    legacyParityTotal: 108,
    maxLegacyP95RelativeErrorDiff: maxP95ErrDiff,
    phaseAComparisonsCount: totalPhaseAComparisons,
    phaseBComparisonsCount: totalPhaseBComparisons,
    phaseCCapturesCount: phaseCCaptures.length,
  },
  flags: {
    newPredictionsExecuted: 0,
    physicalExecuted: false,
    authorizedProbes: 0,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
    acceptanceEffect: 'NONE',
    causalClaim: 'NONE_DESCRIPTIVE_ONLY',
  },
  phaseA: {
    nominalSeedCount: nominalSeeds.length,
    legacySeeds,
    freshNominalSeeds,
    groups: phaseAGroups,
    pairedMD: phaseAPairedMD,
  },
  phaseB: {
    block512Status: 'INSUFFICIENT_BLOCKS',
    blockLengthsAnalyzed: BLOCK_LENGTHS,
    jointSeeds,
    derivedProfiles,
    grids: phaseBGrids,
    pairedMD: phaseBPairedMD,
  },
  phaseC: {
    summary: phaseCSummary,
    captures: phaseCCaptures,
  },
  failingCellDiagnostics,
};

const finalDoc = {
  ...resultBody,
  analysisHash: hash(resultBody),
};

fs.writeFileSync(OUTPUT_PATH, JSON.stringify(canonical(finalDoc), null, 2) + '\n', 'utf8');

// Compact readable stdout summary
console.log(JSON.stringify({
  outputPath: OUTPUT_PATH,
  outputFileSha256: sha256File(OUTPUT_PATH),
  analysisHash: finalDoc.analysisHash,
  integrity: finalDoc.integrity,
  flags: finalDoc.flags,
  failingCellDiagnostics: failingCellDiagnostics.map(f => ({
    cellId: f.cellId,
    measuredP50Ms: Number(f.measuredP50Ms.toFixed(3)),
    measuredP95Ms: Number(f.measuredP95Ms.toFixed(3)),
    nominalDPass: `${f.nominalD.passCount}/${f.nominalD.totalSeeds} (legacy ${f.nominalD.legacyPassCount}/3, fresh ${f.nominalD.freshPassCount}/9)`,
    nominalDFails: f.nominalD.failReasonCounts,
    nomP50InRange: f.nominalD.measuredP50InNominalRange,
    nomP95InRange: f.nominalD.measuredP95InNominalRange,
    l32DPass: `${f.jointL32D.obsCheck.passCount}/32`,
    l32DP50Range: [Number(f.jointL32D.p50Summary.min.toFixed(3)), Number(f.jointL32D.p50Summary.max.toFixed(3))],
    l32DP95Range: [Number(f.jointL32D.p95Summary.min.toFixed(3)), Number(f.jointL32D.p95Summary.max.toFixed(3))],
    l32P50Shares: {
      fit: Number((f.jointL32D.decompP50Shares.fit * 100).toFixed(1)),
      seed: Number((f.jointL32D.decompP50Shares.seed * 100).toFixed(1)),
      int: Number((f.jointL32D.decompP50Shares.interaction * 100).toFixed(1)),
    },
    l32P95Shares: {
      fit: Number((f.jointL32D.decompP95Shares.fit * 100).toFixed(1)),
      seed: Number((f.jointL32D.decompP95Shares.seed * 100).toFixed(1)),
      int: Number((f.jointL32D.decompP95Shares.interaction * 100).toFixed(1)),
    },
    l128DPass: `${f.jointL128D.obsCheck.passCount}/32`,
    timingDeltaAppOvMs: Number((f.timingComparison.cellAppOvershootMeanMs - f.timingComparison.fitAppOvershootMeanMs).toFixed(3)),
    timingDeltaStubOvMs: Number((f.timingComparison.cellStubOvershootMeanMs - f.timingComparison.fitStubOvershootMeanMs).toFixed(3)),
  })),
  phaseCSummary,
}, null, 2));
