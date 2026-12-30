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

const SEED_PREFIX = 'rl-sv-confirmatory-r1|';
const EXPECTED_EMPIRICAL_ANALYSIS_SHA256 = '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d';
const EXPECTED_V9_PACKET_SHA256 = '353f304e07410e852582e25cc829b40572d976933c665efc6f0419f1ca1c13c2';
const EXPECTED_CAMPAIGN_REPORT_SHA256 = 'cb3395f6a390a07fdc184d826299659fb55e8062d8b5ad081095d6e9a34abbdc';
const EXPECTED_SLOT2_OUTCOME_SHA256 = '8827c981df247d36bf326594305ad6231c41c642f5d3366fa31d22240c2e7797';
const MAX_CUMULATIVE_BYTES = 67108864; // 64 MiB
const V6_MAX_WORK_MS = 300000;
const CLEANUP_MAX_MS = 30000;

function deriveConfirmatorySeed(key) {
  const buf = crypto.createHash('sha256').update(SEED_PREFIX + key, 'utf8').digest();
  return buf.readUInt32LE(0);
}

function isValidUint32NonZero(n) {
  return Number.isInteger(n) && n > 0 && n <= 0xffffffff;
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
  const fitStreamSeeds = [
    ...['C', 'V'].flatMap(family =>
      [1, 2, 3, 4].map(seg => ({
        cellId: `fit/${family}/${seg}`,
        family,
        segment: seg,
        key: `fit-stream/${family}/${seg}`,
        seed: deriveConfirmatorySeed(`fit-stream/${family}/${seg}`),
      }))
    ),
  ];
  const heldoutStreamSeeds = ['C', 'V'].flatMap(family =>
    ['0.20', '0.50', '0.80'].flatMap(rho =>
      [1, 2, 3].map(rep => ({
        cellId: `heldout/${family}/${rho}/${rep}`,
        family,
        rho,
        rep,
        key: `heldout-stream/${family}/${rho}/${rep}`,
        seed: deriveConfirmatorySeed(`heldout-stream/${family}/${rho}/${rep}`),
      }))
    )
  );

  // Interleaved batches: de-confound family, load, and session position.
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

  const heldoutBatches = [
    {
      batchId: 'heldout-1',
      order: [
        'heldout/C/0.20/1',
        'heldout/V/0.80/1',
        'heldout/C/0.50/1',
        'heldout/V/0.20/1',
        'heldout/C/0.80/1',
        'heldout/V/0.50/1',
      ],
      measurementMsByFamily: { C: 189000, V: 190000 },
      warmupMs: 20000,
      drainMs: 5000,
      plannedWorkMsByFamily: { C: 214000, V: 215000 },
    },
    {
      batchId: 'heldout-2',
      order: [
        'heldout/V/0.50/2',
        'heldout/C/0.80/2',
        'heldout/V/0.20/2',
        'heldout/C/0.50/2',
        'heldout/V/0.80/2',
        'heldout/C/0.20/2',
      ],
      measurementMsByFamily: { C: 189000, V: 190000 },
      warmupMs: 20000,
      drainMs: 5000,
      plannedWorkMsByFamily: { C: 214000, V: 215000 },
    },
    {
      batchId: 'heldout-3',
      order: [
        'heldout/C/0.80/3',
        'heldout/V/0.20/3',
        'heldout/C/0.20/3',
        'heldout/V/0.50/3',
        'heldout/V/0.80/3',
        'heldout/C/0.50/3',
      ],
      measurementMsByFamily: { C: 189000, V: 190000 },
      warmupMs: 20000,
      drainMs: 5000,
      plannedWorkMsByFamily: { C: 214000, V: 215000 },
    },
  ];

  // Offline record counts:
  // - Seed sensitivity on 4x primary fit: 2 families x 3 loads x 2 candidates x 15 seeds = 180
  // - Fitting-sample-size ablation (1x and 2x extra fits vs 3 primary seeds): 2 fit sizes x 2 families x 3 loads x 2 candidates x 3 seeds = 72
  // Total offline records = 252 (6 logical batches of 42 records each).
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
        'Interleaved family/load capture order to reduce session-position confounding vs campaign-r2',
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

function validateDesign(doc, followupDesign) {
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

  // 4. Seed derivation, nonzero uint32, and disjointness across ALL prior & new seeds
  const sp = doc.seedPolicy;
  pass('SEED_COUNTS', sp.confirmPredictionSeeds.length === 3 && sp.diagnosticSeedPanel.length === 12 && sp.fitStreamSeeds.length === 8 && sp.heldoutStreamSeeds.length === 18);
  const allNewEntries = [
    ...sp.confirmPredictionSeeds,
    ...sp.diagnosticSeedPanel,
    ...sp.fitStreamSeeds,
    ...sp.heldoutStreamSeeds,
  ];
  for (const e of allNewEntries) {
    check(isValidUint32NonZero(e.seed), `SEED_DOMAIN_INVALID:${e.key}`);
    check(e.seed === deriveConfirmatorySeed(e.key), `SEED_DERIVATION_MISMATCH:${e.key}`);
  }
  checks.push('SEED_DERIVATION_AND_UINT32');

  const priorSeeds = new Set([
    ...followupDesign.seeds.legacy,
    ...followupDesign.seeds.freshNominal,
    ...followupDesign.seeds.joint,
    ...followupDesign.fixedExposures.bootstrapProfiles.map(p => p.seed),
    ...(followupDesign.timingDrift?.probes?.map(p => p.streamSeed) ?? []),
  ]);
  const newSeeds = allNewEntries.map(e => e.seed);
  pass('SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR', new Set(newSeeds).size === newSeeds.length && newSeeds.every(s => !priorSeeds.has(s)));

  // 5. Physical captures & interleaved batch balance
  const pp = doc.physicalPlan;
  pass('PHYSICAL_COUNTS_AND_V6_CEILING', pp.totalFreshCaptures === 26 && pp.fitCaptures === 8 && pp.heldoutCaptures === 18 && pp.maxSingleCaptureWorkMs <= V6_MAX_WORK_MS && pp.v6MaxWorkMs === V6_MAX_WORK_MS && pp.cleanupMaxMs === CLEANUP_MAX_MS);
  const allFitOrder = pp.fitBatches.flatMap(b => b.order);
  const expectedFitIds = sp.fitStreamSeeds.map(e => e.cellId);
  pass('FIT_BATCH_EXACT_SET', allFitOrder.length === 8 && new Set(allFitOrder).size === 8 && expectedFitIds.every(id => allFitOrder.includes(id)));
  pass('FIT_BATCH_INTERLEAVED', pp.fitBatches.every(b => b.order.filter(x => x.startsWith('fit/C/')).length === 2 && b.order.filter(x => x.startsWith('fit/V/')).length === 2 && b.plannedWorkMsPerCell <= V6_MAX_WORK_MS));

  const allHeldoutOrder = pp.heldoutBatches.flatMap(b => b.order);
  const expectedHeldoutIds = sp.heldoutStreamSeeds.map(e => e.cellId);
  pass('HELDOUT_BATCH_EXACT_SET', allHeldoutOrder.length === 18 && new Set(allHeldoutOrder).size === 18 && expectedHeldoutIds.every(id => allHeldoutOrder.includes(id)));
  const familyLoadPairs = ['C/0.20', 'C/0.50', 'C/0.80', 'V/0.20', 'V/0.50', 'V/0.80'];
  pass(
    'HELDOUT_BATCH_BALANCED_INTERLEAVED',
    pp.heldoutBatches.every(b => {
      const pairs = b.order.map(id => id.split('/').slice(1, 3).join('/'));
      return b.order.length === 6 && familyLoadPairs.every(fl => pairs.includes(fl)) && b.plannedWorkMsByFamily.C <= V6_MAX_WORK_MS && b.plannedWorkMsByFamily.V <= V6_MAX_WORK_MS;
    })
  );
  // Check C and V both appear in early (0,1), middle (2,3), and late (4,5) slots across the 3 held-out batches.
  const posCount = { early: { C: 0, V: 0 }, middle: { C: 0, V: 0 }, late: { C: 0, V: 0 } };
  for (const b of pp.heldoutBatches) {
    b.order.forEach((id, idx) => {
      const fam = id.split('/')[1];
      const bucket = idx < 2 ? 'early' : idx < 4 ? 'middle' : 'late';
      posCount[bucket][fam]++;
    });
  }
  pass(
    'HELDOUT_POSITION_FAMILY_BALANCE',
    ['early', 'middle', 'late'].every(k => posCount[k].C >= 2 && posCount[k].V >= 2)
  );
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

  // 9. Exact planned work arithmetic
  pass('WORK_TIME_ARITHMETIC', pp.totalPlannedFitWorkMs === 2120000 && pp.totalPlannedHeldoutWorkMs === 3861000 && pp.totalPlannedWorkMs === 5981000);

  // 10. Evidence basis hashes match disk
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

  return { checks, positionFamilyBalance: posCount };
}

function runInvalidDesignTests(baseDoc, followupDesign) {
  const clone = () => JSON.parse(JSON.stringify(baseDoc));
  const cases = [
    ['authorization_active', d => { d.authorization.physicalExecution = true; }],
    ['probe_authorized_nonzero', d => { d.authorization.authorizedProbes = 1; }],
    ['weakened_ram_floor', d => { d.resourceAndStoragePolicy.minAvailableBeforeMiB = 1024; }],
    ['raised_byte_cap', d => { d.resourceAndStoragePolicy.maxCumulativeStudyBytes = 134217728; }],
    ['weakened_p95_rule', d => { d.rules.p95Relative = 0.25; }],
    ['relaxed_primary_gate_53_of_54', d => { d.primaryAcceptance.requiredCandidateDPasses = 53; }],
    ['majority_seed_override_allowed', d => { d.seedSensitivityCheck.canOverridePrimary = true; }],
    ['best_fit_selection_allowed', d => { d.fittingSampleSizeAblation.postHocBestFitSelectionForbidden = false; }],
    ['prior_seed_reused', d => { d.seedPolicy.confirmPredictionSeeds[0].seed = followupDesign.seeds.legacy[0]; }],
    ['v6_work_ceiling_exceeded', d => { d.physicalPlan.maxSingleCaptureWorkMs = 360000; }],
    ['heldout_enters_fit', d => { d.physicalPlan.heldoutDataMustNeverEnterFit = false; }],
    ['probes_marked_ruled_out', d => { d.timingResidualAudit.standaloneDriftProbesStatus = 'RULED_OUT'; }],
  ];
  const rejected = [];
  for (const [name, mutate] of cases) {
    const mutated = clone();
    mutate(mutated);
    let threw = false;
    try {
      validateDesign(mutated, followupDesign);
    } catch {
      threw = true;
    }
    check(threw, `INVALID_DESIGN_NOT_REJECTED:${name}`);
    rejected.push(name);
  }
  return rejected;
}

const args = process.argv.slice(2);
const writeMode = args.includes('--write');

const followupDesign = JSON.parse(fs.readFileSync(FOLLOWUP_DESIGN_PATH, 'utf8'));
if (writeMode) {
  const built = buildDesignDocument();
  fs.writeFileSync(DESIGN_PATH, JSON.stringify(built, null, 2) + '\n', 'utf8');
}

check(fs.existsSync(DESIGN_PATH), 'DESIGN_JSON_MISSING');
const onDiskDesign = JSON.parse(fs.readFileSync(DESIGN_PATH, 'utf8'));
const { checks, positionFamilyBalance } = validateDesign(onDiskDesign, followupDesign);
const rejected = runInvalidDesignTests(onDiskDesign, followupDesign);

const v9PacketCheck = verifyPacket(V9_PACKET_PATH, ROOT);
const preservation = verifyPreservation(ROOT);
check(v9PacketCheck.packetSha256 === EXPECTED_V9_PACKET_SHA256 && v9PacketCheck.pinnedFilesVerified === 21, 'V9_PACKET_CHECK_FAILED');
check(preservation.verified === true && preservation.protectedFilesVerified === 599 && preservation.externalVerified === 1, 'PRESERVATION_CHECK_FAILED');
check(sha256File(EMPIRICAL_ANALYSIS_PATH) === EXPECTED_EMPIRICAL_ANALYSIS_SHA256, 'EMPIRICAL_ANALYSIS_HASH_CHANGED');
check(!fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json')), 'SLOT3_ATTEMPT_UNEXPECTEDLY_EXISTS');

const summary = canonical({
  format: 'RL_SV_CONFIRMATORY_DESIGN_CHECKS_R1',
  status: 'DESIGN_CONSISTENT_NOT_IMPLEMENTED_OR_REGISTERED',
  designSha256: sha256File(DESIGN_PATH),
  verifierSha256: sha256File(path.join(HERE, 'verify-design.mjs')),
  rulesSha256: R2_RULES_SHA256,
  checksPassed: checks.length,
  checks,
  invalidDesignsRejected: rejected.length,
  rejections: rejected,
  positionFamilyBalance,
  protectedFilesVerified: preservation.protectedFilesVerified,
  externalV6Verified: preservation.externalVerified,
  v9PacketPinsVerified: v9PacketCheck.pinnedFilesVerified,
  empiricalAnalysisIntact: true,
  attemptSlot3Exists: false,
  plannedPhysicalCaptures: 26,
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
