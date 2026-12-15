/** Frozen Stage 9 M4 controlled-extension numerical acceptance contract (V22). SOURCE ONLY. */
import {proposedRules} from '../stage9-qualification/analysis.mjs';
import {workloadPolicyV18} from '../stage9-qualification/workload-contract-v18.mjs';
import {monitoringPolicyV19} from '../monitoring-v19/authority.mjs';
import {integrityPolicyV20} from '../integrity-v20/pinned-file.mjs';
import {PRECISION_LIMITS_V22} from './precision-wakeup.mjs';

const freeze = x => {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
};

export const acceptanceFamiliesV22 = freeze([
  'pool-healthy',
  'pool-pressure',
  'breaker-retry',
  'autoscale-ramp',
  'dns-no-fallback',
  'dns-fallback',
  'all-five',
]);

export const acceptanceFamilyTiersV22 = freeze({
  'pool-healthy': 'FULL_WITH_PERCENTILES',
  'pool-pressure': 'SATURATED_LOW_SUCCESS_RATES_AND_LIFECYCLE',
  'breaker-retry': 'SATURATED_LOW_SUCCESS_RATES_AND_LIFECYCLE',
  'autoscale-ramp': 'FULL_WITH_PERCENTILES',
  'dns-no-fallback': 'FULL_WITH_PERCENTILES',
  'dns-fallback': 'FULL_WITH_PERCENTILES',
  'all-five': 'SATURATED_LOW_SUCCESS_RATES_AND_LIFECYCLE',
});

export const acceptanceSeedsV22 = freeze([
  [4721, 4722, 4723, 4724, 4725, 4726, 4727],
  [5831, 5832, 5833, 5834, 5835, 5836, 5837],
]);

export const acceptanceWindowV22 = freeze({
  rps: 100,
  warmupSeconds: 1,
  durationSeconds: 20,
  drainSeconds: 1,
  deadlineMs: 500,
  setupMs: 5000,
  measurementMs: 21000, // warmup (1,000 ms) + measurement (20,000 ms)
  drainMs: 1000,
  runSlackMs: 3000, // explicit headroom for child raw-file fsyncSync within V8 60,000 ms absolute cutoff
  cleanupMs: 5000,
  normalMs: 1000,
});

export const acceptanceCellsV22 = freeze(
  acceptanceSeedsV22.flatMap((repSeeds, repIndex) =>
    acceptanceFamiliesV22.map((family, famIndex) =>
      freeze({
        index: repIndex * acceptanceFamiliesV22.length + famIndex,
        id: `${family}-rep${repIndex + 1}`,
        family,
        repetition: repIndex + 1,
        seed: repSeeds[famIndex],
        metricTier: acceptanceFamilyTiersV22[family],
        rps: acceptanceWindowV22.rps,
        warmupSeconds: acceptanceWindowV22.warmupSeconds,
        durationSeconds: acceptanceWindowV22.durationSeconds,
        drainSeconds: acceptanceWindowV22.drainSeconds,
        deadlineMs: acceptanceWindowV22.deadlineMs,
        setupMs: acceptanceWindowV22.setupMs,
        measurementMs: acceptanceWindowV22.measurementMs,
        drainMs: acceptanceWindowV22.drainMs,
        runSlackMs: acceptanceWindowV22.runSlackMs,
        cleanupMs: acceptanceWindowV22.cleanupMs,
        normalMs: acceptanceWindowV22.normalMs,
      })
    )
  )
);

export const acceptanceRulesV22 = freeze({
  version: 'stage9-m4-controlled-acceptance-v22',
  status: 'DRAFT_NOT_OWNER_APPROVED',
  fittingPolicy: 'ZERO_FITTING_NO_TUNING_PRE_REGISTERED',
  repetitionsPerFamily: 2,
  totalCells: 14,
  retry: false,
  resume: false,
  evidenceSplicing: false,
  bestRunSelection: false,
  host: {
    availableMiB: 2048,
    logicalCpus: 4,
    acRequired: true,
    resourceGapMs: monitoringPolicyV19.resourceGapMs,
    powerGapMs: monitoringPolicyV19.powerGapMs,
    powerFreshnessMs: 2000,
    powerHelperMaxMs: 1000,
  },
  generator: {
    p99Ms: proposedRules.generatorP99Ms,
    maxMs: proposedRules.generatorMaxMs,
    maxUnsentRoots: 0,
    maxLateMarkedSuccess: 0,
  },
  aggregate: {
    throughputRelative: proposedRules.throughputRelative,
    errorRelative: proposedRules.errorRelative,
    errorAbsolute: proposedRules.errorAbsolute,
    p50Relative: proposedRules.p50Relative,
    p50AbsoluteMs: proposedRules.p50AbsoluteMs,
    p95Relative: proposedRules.p95Relative,
    p95AbsoluteMs: proposedRules.p95AbsoluteMs,
    minimumSuccessfulSamplesForPercentiles: proposedRules.minimumSuccessfulSamples,
    lowSuccessTierMinMeasured: 1800,
    lowSuccessTierMinSuccessful: 200,
  },
  lifecycle: {
    exactConservationRequired: true,
    physicalBoundaryToleranceMs: 100,
    pool: {
      occupancyRelative: 0.15,
      occupancyAbsolute: 0.05,
      acquiredRelative: 0.15,
      acquiredAbsolute: 15,
      rejectedOrTimedOutRelative: 0.20,
      rejectedOrTimedOutAbsolute: 25,
      requireDrainedAtStop: true,
    },
    breaker: {
      admittedRelative: 0.20,
      admittedAbsolute: 25,
      rejectedOpenRelative: 0.20,
      rejectedOpenAbsolute: 25,
      timeOpenRelative: 0.25,
      timeOpenAbsoluteMs: 500,
      minTransitionsToOpen: 1,
      minTransitionsToHalfOpen: 1,
    },
    retry: {
      exactFirstAttempts: true,
      grantedRelative: 0.20,
      grantedAbsolute: 15,
      suppressedByBudgetRelative: 0.20,
      suppressedByBudgetAbsolute: 25,
      amplificationRelative: 0.15,
      amplificationAbsolute: 0.05,
      endTokensRelative: 0.25,
      endTokensAbsolute: 2.0,
      minGranted: 1,
      minSuppressedByBudget: 1,
    },
    autoscale: {
      evaluationsAbsolute: 2,
      scaleUpDecisionsAbsolute: 2,
      minScaleUpDecisions: 1,
      maxReadyReplicasAbsolute: 1,
      requireZeroForceTerminatedWhenPredictedZero: true,
    },
    dns: {
      resolutionsRelative: 0.15,
      resolutionsAbsolute: 25,
      hitsRelative: 0.15,
      hitsAbsolute: 25,
      missesRelative: 0.25,
      missesAbsolute: 5,
      staleRequestsRelative: 0.25,
      staleRequestsAbsolute: 25,
      exactAuthoritativeAnswerChanges: true,
      minAuthoritativeAnswerChanges: 1,
      minStaleRequests: 1,
    },
  },
});

export const acceptanceLimitsV22 = freeze({
  availableMiB: 2048,
  cpus: 4,
  readyMs: 1500,
  cleanupMs: 500,
  stdoutBytes: 4194304,
  stderrBytes: 4096,
  maximumSerialCellBudgetMs: acceptanceCellsV22.reduce(
    (sum, c) => sum + c.setupMs + c.measurementMs + c.drainMs + c.runSlackMs + c.cleanupMs,
    0
  ), // 14 * 35,000 = 490,000 ms
  campaignMs: 520000, // 8.67 min hard campaign ceiling
  setupMs: 5000,
  parentReserveMs: 500,
  heartbeatMs: 250,
  heartbeatStaleMs: 2000,
  snapshotMs: 250,
  eventBytes: 1048576,
  frameBytes: 8192,
  maxRecords: 64,
  maxSockets: 64,
  maxRequests: 64,
  maxBodyBytes: 1024,
  maxReplyBytes: 4096,
  maxJournalRows: 60000,
  maxRawFileBytes: 16777216,
  maxCampaignFiles: 128,
  maxCampaignBytes: 268435456,
  socketCloseDrainMs: 500,
});

export const acceptanceWakeupPolicyV22 = PRECISION_LIMITS_V22;
export const acceptanceNativePolicyV22 = workloadPolicyV18;
export const acceptanceMonitoringPolicyV22 = monitoringPolicyV19;
export const acceptanceIntegrityPolicyV22 = integrityPolicyV20;
export const acceptanceRevisionV22 = 'S9_M4_ACCEPTANCE_V22';
export const pinnedShimSha256V22 = 'e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f';
export const shaPatternV22 = /^[a-f0-9]{64}$/;

export function parseAcceptanceArgsV22(argv) {
  const parsed = {};
  for (const token of argv) {
    const match = /^--([a-z-]+)=(.+)$/.exec(token);
    if (!match || match[1] in parsed) throw Error('ACCEPTANCE_ARGUMENT');
    parsed[match[1]] = match[2];
  }
  const keys = [
    'private-acceptance',
    'run-id',
    'nonce',
    'cell',
    'role',
    'packet',
    'receipt',
    'attempt',
    'case-attempt',
  ];
  if (
    Object.keys(parsed).sort().join('|') !== keys.sort().join('|') ||
    parsed['private-acceptance'] !== 'v22' ||
    !/^[-a-z0-9]{1,96}$/.test(parsed['run-id']) ||
    !/^[a-f0-9]{32}$/.test(parsed.nonce) ||
    parsed.role !== 'root' ||
    !acceptanceCellsV22.some(c => c.id === parsed.cell)
  ) {
    throw Error('ACCEPTANCE_ARGUMENT_BINDING');
  }
  return Object.freeze(parsed);
}
