import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  check,
  freeze,
  hash,
} from './contract.mjs';

function mean(xs) {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

function sampleSd(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

function validateFitSegment(seg, expectedFamily) {
  check(seg && typeof seg === 'object', `FIT_SEGMENT_MISSING:${expectedFamily}`);
  check(seg.phase === 'fit', `HELDOUT_FIT_CONTAMINATION:${seg.cellId ?? 'UNKNOWN'}`);
  check(seg.family === expectedFamily, `CROSS_FAMILY_FIT_CONTAMINATION:expected=${expectedFamily}:actual=${seg.family}`);
  check(seg.engineeringValid === true && Array.isArray(seg.failures) && seg.failures.length === 0, `FIT_SEGMENT_INVALID:${seg.cellId}`);
  check(typeof seg.captureHash === 'string' && /^[a-f0-9]{64}$/.test(seg.captureHash), `FIT_CAPTURE_HASH_INVALID:${seg.cellId}`);
  check(typeof seg.cellId === 'string' && seg.cellId.startsWith(`fit/${expectedFamily}/`), `FIT_SEGMENT_ID_INVALID:${seg.cellId}`);

  const warmupMs = seg.warmupMs ?? 20000;
  const measurementMs = seg.measurementMs ?? 240000;
  check(Array.isArray(seg.rows) && seg.rows.length > 0, `FIT_SEGMENT_ROWS_MISSING:${seg.cellId}`);

  const eligible = seg.rows.filter(
    r => r.serviceStartMs !== null && r.serviceStartMs >= warmupMs && r.serviceStartMs < warmupMs + measurementMs
  );
  check(
    eligible.every(
      r =>
        r.outcome === 'SUCCESS' &&
        r.serviceEndMs !== null &&
        r.stubStartMs !== null &&
        r.stubEndMs !== null &&
        r.appReleaseMs !== null
    ),
    `INCOMPLETE_FIT_SERVICE:${seg.cellId}`
  );
  check(
    eligible.length >= CONFIRMATORY_LIMITS.minFitSamplesPerSegment,
    `FIT_SEGMENT_SAMPLE_FLOOR:${seg.cellId}:${eligible.length}`
  );

  const appSamples = eligible.map(r => r.serviceEndMs - r.serviceStartMs);
  const stubSamples = eligible.map(r => r.stubEndMs - r.stubStartMs);
  const holdSamples = eligible.map(r => r.appReleaseMs - r.serviceStartMs);
  return {
    cellId: seg.cellId,
    captureHash: seg.captureHash,
    sampleCount: eligible.length,
    appMeanMs: mean(appSamples),
    stubMeanMs: mean(stubSamples),
    appSamples,
    stubSamples,
    holdSamples,
  };
}

function poolValidatedSegments(validated, { family, fitTier }) {
  const allApp = validated.flatMap(v => v.appSamples);
  const allStub = validated.flatMap(v => v.stubSamples);
  const allHold = validated.flatMap(v => v.holdSamples);
  const appMeanMs = mean(allApp);
  const appSdMs = sampleSd(allApp);
  const stubMeanMs = mean(allStub);
  const stubSdMs = sampleSd(allStub);
  const segAppMeans = validated.map(v => v.appMeanMs);
  const segStubMeans = validated.map(v => v.stubMeanMs);

  const body = {
    version: CONFIRMATORY_VERSION,
    fitTier,
    family,
    segmentIds: validated.map(v => v.cellId),
    sourceCaptureHashes: validated.map(v => v.captureHash),
    samplesHash: hash(allApp),
    stubSamplesHash: hash(allStub),
    sampleCount: allApp.length,
    meanMs: appMeanMs,
    sdMs: appSdMs,
    cv: appSdMs / appMeanMs,
    stubMeanMs,
    stubSdMs,
    stubCv: stubSdMs / stubMeanMs,
    totalMeanMs: appMeanMs + stubMeanMs,
    observedHoldMeanMs: mean(allHold),
    interSegmentConsistency: {
      segmentCount: validated.length,
      segmentSampleCounts: validated.map(v => v.sampleCount),
      appMeanRangeMs: [Math.min(...segAppMeans), Math.max(...segAppMeans)],
      stubMeanRangeMs: [Math.min(...segStubMeans), Math.max(...segStubMeans)],
    },
    lockedBeforeHeldout: fitTier === 'fit-4x-pooled',
    isPrimaryFit: fitTier === 'fit-4x-pooled',
  };
  return freeze({ ...body, fitHash: hash(body) });
}

/**
 * Builds the locked 4x pooled fit from EXACTLY 4 individually engineering-valid fit segments per family.
 * Rejects missing, duplicated, cross-family, or held-out segments.
 */
export function buildLockedPooledFit(segments, family) {
  check(family === 'C' || family === 'V', `FIT_FAMILY_INVALID:${family}`);
  check(Array.isArray(segments) && segments.length === 4, `FIT_SEGMENT_COUNT_INVALID:${family}:${segments?.length}`);
  const expectedIds = [1, 2, 3, 4].map(n => `fit/${family}/${n}`);
  const seenIds = new Set();
  const validated = [];

  for (const seg of segments) {
    const v = validateFitSegment(seg, family);
    check(!seenIds.has(v.cellId), `FIT_SEGMENT_DUPLICATE:${v.cellId}`);
    check(expectedIds.includes(v.cellId), `FIT_SEGMENT_UNEXPECTED:${v.cellId}`);
    seenIds.add(v.cellId);
    validated.push(v);
  }
  for (const id of expectedIds) {
    check(seenIds.has(id), `FIT_SEGMENT_MISSING:${id}`);
  }
  validated.sort((a, b) => a.cellId.localeCompare(b.cellId));
  return poolValidatedSegments(validated, { family, fitTier: 'fit-4x-pooled' });
}

/**
 * Builds diagnostic-only 1x (seg 1) and 2x (segs 1..2) ablation fits from the same validated segments.
 */
export function buildAblationFits(segments, family) {
  const fit4x = buildLockedPooledFit(segments, family); // Ensures all 4 segments pass first.
  const byId = new Map(segments.map(s => [s.cellId, validateFitSegment(s, family)]));
  const fit1x = poolValidatedSegments([byId.get(`fit/${family}/1`)], { family, fitTier: 'fit-1x-seg1' });
  const fit2x = poolValidatedSegments([byId.get(`fit/${family}/1`), byId.get(`fit/${family}/2`)], { family, fitTier: 'fit-2x-seg1-2' });
  return freeze({ fit1x, fit2x, fit4x });
}
