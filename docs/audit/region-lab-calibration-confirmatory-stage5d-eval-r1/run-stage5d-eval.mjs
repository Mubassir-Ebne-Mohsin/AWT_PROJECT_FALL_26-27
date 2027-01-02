// Stage 5D Final Confirmatory Evaluation (read-only over confirmatory-r3).
// Runs unmodified frozen r1.4/evaluator.mjs (evaluateConfirmatoryPrimary + evaluateConfirmatoryDiagnostics)
// over all 26 physical captures and all 252 persisted offline records.
// Snapshots confirmatory-r3 recursively (SHA-256) before and after to prove zero mutation.
// releaseAccepted and productionCalibrated remain strictly false.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareMetrics } from '../../../calibration/region-lab/pilots/service-variability-r2/analysis.mjs';
import { percentile } from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import {
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  check,
  freeze,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  evaluateConfirmatoryDiagnostics,
  evaluateConfirmatoryPrimary,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/evaluator.mjs';
import { buildConfirmatoryOfflinePlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { buildExpectedOfflineRolesMap } from '../region-lab-calibration-confirmatory-stage5c-offline-r1.3/stage5c-offline-slot-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const STUDY_DIR = path.join(
  REPO_ROOT,
  'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2-live/runs/confirmatory-r3'
);
const PROPOSAL_PATH = path.join(STUDY_DIR, 'stage5c-proposals/final-evaluation.proposal.json');
const RESULT_PATH = path.join(HERE, 'final-evaluation-result.json');

const PINS = freeze({
  packetSha256: '8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0',
  proposalSha256: '2ed612f95a9cbc6b2bbefff4b3a136dad7ecdac52dbea5ac3e2cd2761afe848f',
  storeRecordsHash: '3c74499b3a6e5d4e6a077d20b0fd95b6be82b10d1aa29b7014d6fafa58ea566a',
  planIdentityHash: '4842ee883919a92289bea735b7459f488763ecd512d667489b66dbc6cfbd074e',
});

const AUTHORITATIVE_UNITS = freeze([
  'fit-1',
  'fit-2',
  'heldout-1',
  'heldout-2',
  'heldout-3',
  'offline-1',
  'offline-2',
]);

const HELDOUT_CELL_IDS = freeze(
  ['C', 'V'].flatMap(f =>
    ['0.20', '0.50', '0.80'].flatMap(r =>
      [1, 2, 3].map(rep => `heldout/${f}/${r}/${rep}`)
    )
  )
);

const PANEL_15_SEEDS = freeze([...REGISTERED_PRIMARY_SEEDS, ...REGISTERED_DIAGNOSTIC_SEEDS]);

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function snapshotTreeSha256(rootDir) {
  const entries = [];
  function walk(cur) {
    const dirents = fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const d of dirents) {
      const full = path.join(cur, d.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (d.isDirectory()) {
        entries.push(`D:${rel}`);
        walk(full);
      } else if (d.isFile()) {
        entries.push(`F:${rel}:${sha256File(full)}`);
      }
    }
  }
  walk(rootDir);
  return {
    fileCount: entries.filter(e => e.startsWith('F:')).length,
    treeSha256: crypto.createHash('sha256').update(entries.join('\n'), 'utf8').digest('hex'),
  };
}

function round4(n) {
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
}

function summarizeFit(fit) {
  return {
    fitTier: fit.fitTier,
    family: fit.family,
    sampleCount: fit.sampleCount,
    meanMs: round4(fit.meanMs),
    sdMs: round4(fit.sdMs),
    cv: round4(fit.cv),
    stubMeanMs: round4(fit.stubMeanMs),
    totalMeanMs: round4(fit.totalMeanMs),
    fitHash: fit.fitHash,
  };
}

function computePerCellBreakdown(physicalCaptures, retainedByKey) {
  const capById = new Map(physicalCaptures.map(c => [c.cellId, c]));
  const rows = [];
  for (const cellId of HELDOUT_CELL_IDS) {
    const cap = capById.get(cellId);
    const [, family, rho, rep] = cellId.split('/');
    const mMetrics = [];
    const dMetrics = [];
    const mCmps = [];
    const dCmps = [];
    const dFailures = [];

    for (const seed of REGISTERED_PRIMARY_SEEDS) {
      const mRec = retainedByKey.get(`fit-4x-pooled|${family}|${rho}|M|${seed}`);
      const dRec = retainedByKey.get(`fit-4x-pooled|${family}|${rho}|D|${seed}`);
      const cmpM = compareMetrics(cap.measured, mRec.metrics);
      const cmpD = compareMetrics(cap.measured, dRec.metrics);
      mMetrics.push(mRec.metrics);
      dMetrics.push(dRec.metrics);
      mCmps.push(cmpM);
      dCmps.push(cmpD);
      if (cmpD.status !== 'PASS') {
        dFailures.push({ seed, reasons: cmpD.reasons });
      }
    }

    const mP95RelErrs = mCmps.map(c => c.p95RelativeError).filter(x => x !== null && Number.isFinite(x));
    const dP95RelErrs = dCmps.map(c => c.p95RelativeError).filter(x => x !== null && Number.isFinite(x));
    rows.push({
      cellId,
      family,
      rho,
      rep: Number(rep),
      measured: {
        p50Ms: round4(cap.measured.p50Ms),
        p95Ms: round4(cap.measured.p95Ms),
        throughputRps: round4(cap.measured.throughputRps),
        errorRate: round4(cap.measured.errorRate),
        successes: cap.measured.successes,
        offered: cap.measured.offered,
      },
      predM_median: {
        p50Ms: round4(percentile(mMetrics.map(x => x.p50Ms), 0.5)),
        p95Ms: round4(percentile(mMetrics.map(x => x.p95Ms), 0.5)),
        throughputRps: round4(percentile(mMetrics.map(x => x.throughputRps), 0.5)),
        errorRate: round4(percentile(mMetrics.map(x => x.errorRate), 0.5)),
      },
      predD_median: {
        p50Ms: round4(percentile(dMetrics.map(x => x.p50Ms), 0.5)),
        p95Ms: round4(percentile(dMetrics.map(x => x.p95Ms), 0.5)),
        throughputRps: round4(percentile(dMetrics.map(x => x.throughputRps), 0.5)),
        errorRate: round4(percentile(dMetrics.map(x => x.errorRate), 0.5)),
      },
      mPassCount: mCmps.filter(x => x.status === 'PASS').length,
      dPassCount: dCmps.filter(x => x.status === 'PASS').length,
      totalSeeds: REGISTERED_PRIMARY_SEEDS.length,
      medianP95RelErrM: mP95RelErrs.length === 3 ? round4(percentile(mP95RelErrs, 0.5)) : null,
      medianP95RelErrD: dP95RelErrs.length === 3 ? round4(percentile(dP95RelErrs, 0.5)) : null,
      dFailures,
    });
  }
  return rows;
}

function compute15SeedPanelSummary(physicalCaptures, retainedByKey) {
  const capById = new Map(physicalCaptures.map(c => [c.cellId, c]));
  let totalChecks = 0;
  let passM = 0;
  let passD = 0;
  const byFamilyRho = {};

  for (const cellId of HELDOUT_CELL_IDS) {
    const cap = capById.get(cellId);
    const [, family, rho] = cellId.split('/');
    const key = `${family}/${rho}`;
    if (!byFamilyRho[key]) byFamilyRho[key] = { total: 0, passM: 0, passD: 0 };

    for (const seed of PANEL_15_SEEDS) {
      const mRec = retainedByKey.get(`fit-4x-pooled|${family}|${rho}|M|${seed}`);
      const dRec = retainedByKey.get(`fit-4x-pooled|${family}|${rho}|D|${seed}`);
      const cmpM = compareMetrics(cap.measured, mRec.metrics);
      const cmpD = compareMetrics(cap.measured, dRec.metrics);
      totalChecks += 1;
      byFamilyRho[key].total += 1;
      if (cmpM.status === 'PASS') {
        passM += 1;
        byFamilyRho[key].passM += 1;
      }
      if (cmpD.status === 'PASS') {
        passD += 1;
        byFamilyRho[key].passD += 1;
      }
    }
  }

  return {
    diagnosticOnly: true,
    canOverridePrimary: false,
    seedCount: PANEL_15_SEEDS.length,
    totalChecks,
    candidateMPassCount: passM,
    candidateDPassCount: passD,
    byFamilyRho,
  };
}

function computeAblationSummary(physicalCaptures, retainedByKey) {
  const capById = new Map(physicalCaptures.map(c => [c.cellId, c]));
  const tiers = ['fit-1x-seg1', 'fit-2x-seg1-2', 'fit-4x-pooled'];
  const out = {};

  for (const tier of tiers) {
    let passM = 0;
    let passD = 0;
    let total = 0;
    const improvementScores = [];
    for (const cellId of HELDOUT_CELL_IDS) {
      const cap = capById.get(cellId);
      const [, family, rho] = cellId.split('/');
      const mCmps = [];
      const dCmps = [];
      for (const seed of REGISTERED_PRIMARY_SEEDS) {
        const mRec = retainedByKey.get(`${tier}|${family}|${rho}|M|${seed}`);
        const dRec = retainedByKey.get(`${tier}|${family}|${rho}|D|${seed}`);
        const cmpM = compareMetrics(cap.measured, mRec.metrics);
        const cmpD = compareMetrics(cap.measured, dRec.metrics);
        mCmps.push(cmpM);
        dCmps.push(cmpD);
        total += 1;
        if (cmpM.status === 'PASS') passM += 1;
        if (cmpD.status === 'PASS') passD += 1;
      }
      if (/^heldout\/V\/0\.(50|80)\//.test(cellId)) {
        improvementScores.push({
          M: percentile(mCmps.map(x => x.p95RelativeError), 0.5),
          D: percentile(dCmps.map(x => x.p95RelativeError), 0.5),
        });
      }
    }
    const meanM = improvementScores.reduce((s, x) => s + x.M, 0) / improvementScores.length;
    const meanD = improvementScores.reduce((s, x) => s + x.D, 0) / improvementScores.length;
    out[tier] = {
      totalChecks: total,
      candidateMPassCount: passM,
      candidateDPassCount: passD,
      vHighRhoMeanMedianP95ErrM: round4(meanM),
      vHighRhoMeanMedianP95ErrD: round4(meanD),
      vHighRhoRelativeReduction: meanM > 0 ? round4((meanM - meanD) / meanM) : null,
    };
  }
  return {
    diagnosticOnly: true,
    canOverridePrimary: false,
    tiers: out,
  };
}

function summarizeTimingResiduals(timingResiduals) {
  let maxAbsGapMs = 0;
  let worstCellId = null;
  let captureCount = 0;
  for (const row of timingResiduals) {
    captureCount += 1;
    const r = row.residuals ?? {};
    const candidates = [
      r.appHoldP95AbsMs,
      r.serviceP95AbsMs,
      r.stubP95AbsMs,
      r.dispatchLagP95Ms,
      r.releaseLagP95Ms,
    ].filter(x => typeof x === 'number' && Number.isFinite(x));
    for (const v of candidates) {
      if (Math.abs(v) > maxAbsGapMs) {
        maxAbsGapMs = Math.abs(v);
        worstCellId = row.cellId;
      }
    }
  }
  return {
    captureCount,
    sampleKeys: timingResiduals[0]?.residuals ? Object.keys(timingResiduals[0].residuals) : [],
    maxObservedResidualFieldMs: round4(maxAbsGapMs),
    worstCellId,
  };
}

function main() {
  const beforeSnap = snapshotTreeSha256(STUDY_DIR);

  const actualProposalSha = sha256File(PROPOSAL_PATH);
  check(actualProposalSha === PINS.proposalSha256, `PROPOSAL_SHA_MISMATCH:${actualProposalSha}`);
  const proposal = JSON.parse(fs.readFileSync(PROPOSAL_PATH, 'utf8'));
  check(proposal.packetSha256 === PINS.packetSha256, 'PROPOSAL_PACKET_MISMATCH');
  check(proposal.storeRecordsHash === PINS.storeRecordsHash, 'PROPOSAL_STORE_RECORDS_HASH_MISMATCH');
  check(proposal.persistedTotalCount === 252 && proposal.all252OutcomesRetained === true, 'PROPOSAL_COUNT_INVALID');

  const store = createConfirmatoryStore({ studyDir: STUDY_DIR, allowCreate: false });
  check(store.hasStudyLock() === false, 'STUDY_LOCK_PRESENT');
  store.verifyStudyIntegrity();

  const verifiedBatches = [];
  for (const unitId of AUTHORITATIVE_UNITS) {
    const v = store.verifyAuthoritativeUnitCompletion(unitId, {
      expectedPacketSha256: PINS.packetSha256,
      isDryRunForTestOnly: false,
      requiredOnDisk: true,
    });
    verifiedBatches.push({
      unitId,
      attemptSha256: v.attemptSha256,
      continuationGrantSha256: v.continuationGrantSha256,
      planIdentityHash: v.transcript?.planIdentityHash ?? null,
    });
    if (unitId === 'offline-2' || unitId === 'offline-1' || unitId.startsWith('heldout-')) {
      check(
        v.transcript?.planIdentityHash === PINS.planIdentityHash,
        `BATCH_PLAN_IDENTITY_MISMATCH:${unitId}:${v.transcript?.planIdentityHash}`
      );
    }
  }

  const { design } = loadAndVerifyConfirmatoryDesign(REPO_ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const persistedFits = store.loadAndVerifyPersistedFitSegments({
    expectedPacketSha256: PINS.packetSha256,
    isDryRunForTestOnly: false,
  });
  const ablC = buildAblationFits(persistedFits.fitSegmentsC, 'C');
  const ablV = buildAblationFits(persistedFits.fitSegmentsV, 'V');
  const expectedFitHashByTierFamily = {
    'fit-1x-seg1|C': ablC.fit1x.fitHash,
    'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
    'fit-4x-pooled|C': ablC.fit4x.fitHash,
    'fit-1x-seg1|V': ablV.fit1x.fitHash,
    'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
    'fit-4x-pooled|V': ablV.fit4x.fitHash,
  };

  const capsDir = path.join(STUDY_DIR, 'captures');
  const capFiles = fs.readdirSync(capsDir).filter(f => f.endsWith('.collection.json')).sort();
  check(capFiles.length === 26, `CAPTURE_COUNT_INVALID:${capFiles.length}`);
  const physicalCaptures = capFiles.map(f => {
    const cap = JSON.parse(fs.readFileSync(path.join(capsDir, f), 'utf8'));
    check(cap.packetSha256 === PINS.packetSha256, `CAPTURE_PACKET_MISMATCH:${f}`);
    check(cap.engineeringValid === true && Array.isArray(cap.failures) && cap.failures.length === 0, `CAPTURE_INVALID:${f}`);
    return { ...cap, measured: cap.measured ?? cap.metrics };
  });

  const offScan = store.scanAndVerifyPersistedOfflineStore({
    expectedRolesMap: buildExpectedOfflineRolesMap(),
    expectedPacketSha256: PINS.packetSha256,
    expectedFitHashByTierFamily,
    allowedSlotIds: ['offline-1', 'offline-2'],
  });
  check(offScan.persistedTotalCount === 252, `OFFLINE_TOTAL_INVALID:${offScan.persistedTotalCount}`);
  check(offScan.persistedSuccessCount === 252, `OFFLINE_SUCCESS_INVALID:${offScan.persistedSuccessCount}`);
  check(offScan.persistedErrorCount === 0, `OFFLINE_ERROR_NONZERO:${offScan.persistedErrorCount}`);
  check(offScan.unresolvedInterruptedCount === 0, `OFFLINE_UNRESOLVED_NONZERO:${offScan.unresolvedInterruptedCount}`);
  check(offScan.storeRecordsHash === PINS.storeRecordsHash, `STORE_RECORDS_HASH_MISMATCH:${offScan.storeRecordsHash}`);

  // Run unmodified frozen r1.4/evaluator.mjs
  const primary = evaluateConfirmatoryPrimary({
    physicalCaptures,
    lockedFitC: ablC.fit4x,
    lockedFitV: ablV.fit4x,
    primaryPredictionSeeds: [...REGISTERED_PRIMARY_SEEDS],
    primaryPredictionsByRoleKey: offScan.retainedByRoleKey,
  });

  const diagnostics = evaluateConfirmatoryDiagnostics({
    offlinePlan,
    retainedRecordsByRoleKey: offScan.retainedByRoleKey,
    physicalCaptures,
  });

  const perCellBreakdown = computePerCellBreakdown(physicalCaptures, offScan.retainedByRoleKey);
  const panel15Summary = compute15SeedPanelSummary(physicalCaptures, offScan.retainedByRoleKey);
  const ablationSummary = computeAblationSummary(physicalCaptures, offScan.retainedByRoleKey);

  const afterSnap = snapshotTreeSha256(STUDY_DIR);
  const confirmatoryR3Untouched =
    beforeSnap.fileCount === afterSnap.fileCount && beforeSnap.treeSha256 === afterSnap.treeSha256;
  check(confirmatoryR3Untouched, 'CONFIRMATORY_R3_MUTATED_DURING_EVAL');

  const result = {
    format: 'RL_SV_CONFIRMATORY_STAGE5D_FINAL_EVAL_R1',
    evaluatedAt: new Date().toISOString(),
    packetId: 'rl-sv-confirmatory-r1-p14',
    packetSha256: PINS.packetSha256,
    proposalSha256: actualProposalSha,
    storeRecordsHash: offScan.storeRecordsHash,
    planIdentityHash: PINS.planIdentityHash,
    confirmatoryR3Untouched,
    confirmatoryR3TreeSnapshot: afterSnap,
    verifiedBatches,
    lockedFits: {
      C: {
        'fit-1x-seg1': summarizeFit(ablC.fit1x),
        'fit-2x-seg1-2': summarizeFit(ablC.fit2x),
        'fit-4x-pooled': summarizeFit(ablC.fit4x),
      },
      V: {
        'fit-1x-seg1': summarizeFit(ablV.fit1x),
        'fit-2x-seg1-2': summarizeFit(ablV.fit2x),
        'fit-4x-pooled': summarizeFit(ablV.fit4x),
      },
    },
    primary,
    diagnosticsSummary: {
      coverage: diagnostics.coverage,
      timingResidualCaptureCount: diagnostics.timingResidualCaptureCount,
      timingResidualSummary: summarizeTimingResiduals(diagnostics.timingResiduals),
    },
    secondaryBreakdowns: {
      perCellBreakdown,
      panel15Summary,
      ablationSummary,
    },
    timingResiduals: diagnostics.timingResiduals,
    promotionStatus: {
      releaseAccepted: false,
      productionCalibrated: false,
      note: 'Read-only final confirmatory evaluation only. Separate owner approval required for any release or production promotion.',
    },
  };

  const outBuf = Buffer.from(JSON.stringify(result, null, 2) + '\n', 'utf8');
  fs.writeFileSync(RESULT_PATH, outBuf);
  const resultSha256 = crypto.createHash('sha256').update(outBuf).digest('hex');

  console.log(JSON.stringify({
    ok: true,
    resultPath: RESULT_PATH,
    resultSha256,
    confirmatoryR3Untouched,
    confirmatoryR3Files: afterSnap.fileCount,
    studyComplete: primary.studyComplete,
    all26EngineeringValid: primary.all26EngineeringValid,
    distinctPrimaryRecordsValidCount: primary.distinctPrimaryRecordsValidCount,
    candidateDPassCount: primary.candidateDPassCount,
    totalCandidateDChecks: primary.totalCandidateDChecks,
    valueDecision: primary.valueDecision,
    improvement: primary.improvement,
    confirmatoryNumericalAccepted: primary.confirmatoryNumericalAccepted,
    releaseAccepted: primary.releaseAccepted,
    productionCalibrated: primary.productionCalibrated,
    primaryReasons: primary.reasons,
    panel15Summary,
    ablationSummary,
    coverageAll252Succeeded: diagnostics.coverage.all252Succeeded,
    timingResidualCaptureCount: diagnostics.timingResidualCaptureCount,
  }, null, 2));
}

main();
