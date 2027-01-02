// Shared synthetic smoke-fit and role builders for Stage 3 live V2 producer smoke (E-Q1..E-Q3).
// Fits are explicitly smoke-only test inputs (NOT physical captures or confirmatory evidence).
import {
  REGISTERED_PRIMARY_SEEDS,
  freeze,
  hash,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/contract.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/pooled-fit.mjs';

function makeSmokeRow(id, baseMs, appMs, stubMs) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}

function makeSmokeSegment(family, seg, appBase, stubBase) {
  const unitId = `fit/${family}/${seg}`;
  const rows = Array.from({ length: 1000 }, (_, i) => {
    const jitter = family === 'V' ? ((i % 7) - 3) * (seg === 1 ? 1.5 : 0.4) : 0;
    return makeSmokeRow(i, 20000 + i * 200, appBase + jitter, stubBase + (i % 5 === 0 && family === 'V' ? 0.5 : 0));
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
    captureHash: hash({ smokeFixture: true, unitId, appBase, stubBase }),
    rows,
  };
}

export function buildSmokeFitsMap({ cAppMeanMs = 20, cStubMeanMs = 5, vAppMeanMs = 22, vStubMeanMs = 5 } = {}) {
  const cSegs = [1, 2, 3, 4].map(n => makeSmokeSegment('C', n, cAppMeanMs, cStubMeanMs));
  const vSegs = [1, 2, 3, 4].map(n => makeSmokeSegment('V', n, vAppMeanMs, vStubMeanMs));
  const cFits = buildAblationFits(cSegs, 'C');
  const vFits = buildAblationFits(vSegs, 'V');
  return freeze({
    'fit-1x-seg1|C': cFits.fit1x,
    'fit-2x-seg1-2|C': cFits.fit2x,
    'fit-4x-pooled|C': cFits.fit4x,
    'fit-1x-seg1|V': vFits.fit1x,
    'fit-2x-seg1-2|V': vFits.fit2x,
    'fit-4x-pooled|V': vFits.fit4x,
  });
}

export function makeSmokeRole({
  fitTier = 'fit-4x-pooled',
  family = 'C',
  rho = '0.20',
  candidate = 'M',
  seed = REGISTERED_PRIMARY_SEEDS[0],
}) {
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
  });
}
