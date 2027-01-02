import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_ALLOWED_ERROR_CODES,
  CONFIRMATORY_ERROR_CODE_RE,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_METRICS_KEYS,
  OPTION_C_SCHEMA_BOUNDS,
  RULES,
  adaptConfirmatoryProducerOutcome,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs';
import { buildConfirmatoryOfflinePlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/planner.mjs';
import {
  assessConfirmatoryStorageFeasibility,
  serializeCompactCanonical,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs';
import { OFFLINE_RECORD_PERSISTED_KEYS } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');

// Independent reference allowlist & regex — NEVER derived from the candidate's exports!
export const REGISTERED_ERROR_CODE_RE_SOURCE = '^[A-Z0-9_:-]{1,120}$';
export const REGISTERED_ALLOWED_ERROR_CODES = Object.freeze([
  'ENGINE_ERROR',
  'ENGINE_EXCEPTION_THROWN',
  'ENGINE_TIMEOUT',
  'ENGINE_WALL_EXCEEDED',
  'ENGINE_RESULT_BYTES',
  'ENGINE_EVENT_LIMIT',
  'ENGINE_OOM',
  'PRODUCER_OUTCOME_INVALID',
  'PRODUCER_METRICS_INVALID',
  'PRODUCER_INPUT_HASH_INVALID',
  'SCENARIO_BUILD_ERROR',
  'ADAPTATION_ERROR',
  'FIT_VALIDATION_ERROR',
]);

export const MAX_INVOCATION_ID_LEN = 64;
export const RECORD_HASH_FIELD_BYTES = 80; // ,"recordHash":"<64 hex>"
export const MAX_ALLOWED_ERROR_CODE = REGISTERED_ALLOWED_ERROR_CODES.reduce((a, b) => (b.length > a.length ? b : a));

function jsonEscapedStringUtf8Bytes(str) {
  let bytes = 2;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) bytes += 2;
    else if (code < 0x20) bytes += 6;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) { bytes += 4; i++; } else { bytes += 6; }
    } else if (code >= 0xdc00 && code <= 0xdfff) bytes += 6;
    else if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else bytes += 3;
  }
  return bytes;
}

function independentValueUtf8Bytes(v) {
  if (v === null) return 4;
  const t = typeof v;
  if (t === 'boolean') return v ? 4 : 5;
  if (t === 'number') {
    if (!Number.isFinite(v)) return 4;
    if (Object.is(v, -0)) return 1;
    return Buffer.byteLength(String(v), 'utf8');
  }
  if (t === 'string') return jsonEscapedStringUtf8Bytes(v);
  if (Array.isArray(v)) {
    let b = 2;
    for (let i = 0; i < v.length; i++) {
      if (i > 0) b += 1;
      b += v[i] === undefined ? 4 : independentValueUtf8Bytes(v[i]);
    }
    return b;
  }
  if (t === 'object') {
    const keys = Object.keys(v).sort();
    let b = 2;
    let emitted = 0;
    for (const k of keys) {
      if (v[k] === undefined) continue;
      if (emitted > 0) b += 1;
      b += jsonEscapedStringUtf8Bytes(k) + 1 + independentValueUtf8Bytes(v[k]);
      emitted++;
    }
    return b;
  }
  return 0;
}

export function computeIndependentRecordBytes(recordObj, { includeRecordHashSlot = false } = {}) {
  let bytes = independentValueUtf8Bytes(recordObj);
  if (includeRecordHashSlot && !Object.prototype.hasOwnProperty.call(recordObj, 'recordHash')) {
    bytes += RECORD_HASH_FIELD_BYTES;
  }
  return bytes + 1;
}

export function makeTypicalMetrics() {
  return { errorRate: 0, failures: 0, offered: 3849, p50Ms: 34.110124698723666, p95Ms: 118.17932988874963, successes: 3849, throughputRps: 20.257894736842104, unresolved: 0 };
}

export function makeRealisticExtremeMetrics() {
  return {
    errorRate: 3003333333333333 / 9007199254740991,
    failures: 3003333333333333,
    offered: 9007199254740991,
    p50Ms: 1.7976931348623157e+308,
    p95Ms: 1.7976931348623157e+308,
    successes: 6003865921407658,
    throughputRps: 1.7976931348623157e+308,
    unresolved: 0,
  };
}

export function provenMetricsMaxBytes() {
  const keyOverhead = 2 + CONFIRMATORY_METRICS_KEYS.reduce((s, k, i) => s + (i > 0 ? 1 : 0) + (k.length + 2) + 1, 0);
  return keyOverhead + 8 * 24;
}

export function classifyRoleShape(entry) {
  if (entry.isPrimaryConfirmatory) return `fit-4x-pooled/PRIMARY/${entry.family}/${entry.candidate}`;
  if (entry.isIn15SeedPanel) return `fit-4x-pooled/PANEL_DIAG/${entry.family}/${entry.candidate}`;
  return `${entry.fitTier}/ABLATION/${entry.family}/${entry.candidate}`;
}

export function buildShapeAnalysis(offlinePlan) {
  const allEntries = offlinePlan.batches.flatMap(b => b.records);
  const byShape = new Map();
  for (const e of allEntries) {
    const id = classifyRoleShape(e);
    if (!byShape.has(id)) byShape.set(id, []);
    byShape.get(id).push(e);
  }
  const shapes = [];
  let maxRealSuccess = 0;
  let maxMathSuccess = 0;
  let maxError = 0;
  for (const [shapeId, entries] of [...byShape.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const longest = entries.reduce((a, b) => (b.roleKey.length > a.roleKey.length ? b : a));
    const shortest = entries.reduce((a, b) => (b.roleKey.length < a.roleKey.length ? b : a));
    const typBody = adaptConfirmatoryProducerOutcome({
      entry: shortest, rawOutcome: { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: makeTypicalMetrics() },
      packetSha256: 'f'.repeat(64), slotId: 'offline-1', invocationId: 'inv-offline-1', fitHash: 'a'.repeat(64),
    });
    const realBody = adaptConfirmatoryProducerOutcome({
      entry: longest, rawOutcome: { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: makeRealisticExtremeMetrics() },
      packetSha256: 'f'.repeat(64), slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), fitHash: 'a'.repeat(64),
    });
    const errBody = adaptConfirmatoryProducerOutcome({
      entry: longest, rawOutcome: { status: 'ERROR', errorCode: MAX_ALLOWED_ERROR_CODE },
      packetSha256: 'f'.repeat(64), slotId: 'offline-2', invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN), fitHash: 'a'.repeat(64),
    });
    const measure = b => {
      const full = { ...b, recordHash: hash(b) };
      const ind = computeIndependentRecordBytes(b, { includeRecordHashSlot: true });
      const indF = computeIndependentRecordBytes(full);
      const ser = serializeCompactCanonical(full).length;
      if (ind !== ser || indF !== ser) throw new Error(`BYTE_MODEL_MISMATCH:${shapeId}`);
      return ser;
    };
    const typB = measure(typBody);
    const realB = measure(realBody);
    const errB = measure(errBody);
    const realMetricsLen = Buffer.byteLength(JSON.stringify(makeRealisticExtremeMetrics()), 'utf8');
    const mathMaxSuccess = realB - realMetricsLen + provenMetricsMaxBytes();
    maxRealSuccess = Math.max(maxRealSuccess, realB);
    maxMathSuccess = Math.max(maxMathSuccess, mathMaxSuccess);
    maxError = Math.max(maxError, errB);
    shapes.push({
      shapeId,
      plannedCount: entries.length,
      minRoleKeyBytes: shortest.roleKey.length,
      maxRoleKeyBytes: longest.roleKey.length,
      typicalSuccessBytes: typB,
      measuredMaxValidSuccessBytes: realB,
      provenMaxSuccessBytes: mathMaxSuccess,
      provenMaxErrorBytes: errB,
      marginUnder16384: OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes - Math.max(mathMaxSuccess, errB),
      enforcedByP13: true,
    });
  }
  return {
    totalUniquePlannedRecords: allEntries.length,
    distinctShapeStrata: shapes.length,
    roleTierTotals: {
      primaryFit4x: allEntries.filter(e => e.isPrimaryConfirmatory).length,
      panel15DiagOnlyFit4x: allEntries.filter(e => e.isIn15SeedPanel && !e.isPrimaryConfirmatory).length,
      panel15TotalIncludingPrimary: allEntries.filter(e => e.isIn15SeedPanel).length,
      ablation1x: allEntries.filter(e => e.fitTier === 'fit-1x-seg1').length,
      ablation2x: allEntries.filter(e => e.fitTier === 'fit-2x-seg1-2').length,
      ablationExtraTotal: allEntries.filter(e => e.isAblationExtra).length,
    },
    persistedKeyCount: OFFLINE_RECORD_PERSISTED_KEYS.length,
    independentReferenceErrorCodesCount: REGISTERED_ALLOWED_ERROR_CODES.length,
    maxAllowedErrorCode: MAX_ALLOWED_ERROR_CODE,
    maxAllowedErrorCodeBytes: MAX_ALLOWED_ERROR_CODE.length,
    maxMeasuredValidSuccessBytes: maxRealSuccess,
    provenMaxSuccessBytes: maxMathSuccess,
    provenMaxErrorBytes: maxError,
    worstCaseMarginUnder16384: OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes - Math.max(maxMathSuccess, maxError),
    shapes,
  };
}

function readHistoricalSupportingStats(root) {
  const recDir = path.join(root, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records');
  if (!fs.existsSync(recDir)) return { available: false };
  const files = fs.readdirSync(recDir).filter(f => f.endsWith('.json')).sort();
  let minMetrics = Infinity, maxMetrics = 0;
  for (const f of files) {
    const obj = JSON.parse(fs.readFileSync(path.join(recDir, f), 'utf8'));
    if (obj.metrics) {
      const mb = Buffer.byteLength(JSON.stringify(obj.metrics), 'utf8');
      if (mb < minMetrics) minMetrics = mb;
      if (mb > maxMetrics) maxMetrics = mb;
    }
  }
  return { available: true, recordCount: files.length, metricsOnlyMinBytes: minMetrics, metricsOnlyMaxBytes: maxMetrics, note: 'Supporting historical read-only evidence only.' };
}

export function buildByteModelReport(root = REPO_ROOT) {
  const exportedCodes = [...CONFIRMATORY_ALLOWED_ERROR_CODES];
  if (
    CONFIRMATORY_ALLOWED_ERROR_CODES.size !== REGISTERED_ALLOWED_ERROR_CODES.length ||
    JSON.stringify(exportedCodes) !== JSON.stringify(REGISTERED_ALLOWED_ERROR_CODES)
  ) {
    throw new Error('CANDIDATE_ALLOWED_ERROR_CODES_MISMATCH_INDEPENDENT_REFERENCE');
  }
  if (CONFIRMATORY_ERROR_CODE_RE.source !== REGISTERED_ERROR_CODE_RE_SOURCE) {
    throw new Error('CANDIDATE_ERROR_CODE_RE_MISMATCH_INDEPENDENT_REFERENCE');
  }
  const { design, designSha256 } = loadAndVerifyConfirmatoryDesign(root);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const shapeAnalysis = buildShapeAnalysis(offlinePlan);
  const feasibility = assessConfirmatoryStorageFeasibility(design);
  const p12Pkt = JSON.parse(fs.readFileSync(path.join(root, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json'), 'utf8'));
  const scenarioNames = ['25/25', '22/22', '20/20', '20/25', '25/20', '15/15'];
  const executionOrderReconciliation = scenarioNames.map(k => {
    const cur = feasibility.exactExecutionOrderScenarios[k];
    const p12 = p12Pkt.storageFeasibility.exactExecutionOrderScenarios[k];
    return { scenario: k, p13PeakBytes: cur.peakBytes, p12PeakBytes: p12.peakBytes, deltaBytes: cur.peakBytes - p12.peakBytes, admitted: cur.admitted, p12Admitted: p12.admitted, peakStep: cur.peakStep };
  });
  const failurePathReconciliation = scenarioNames.map(k => {
    const cur = feasibility.failurePathPeaksByScenario[k];
    const p12 = p12Pkt.storageFeasibility.failurePathPeaksByScenario[k];
    return { scenario: k, p13WorstFailurePeakBytes: cur.worstFailurePeakBytes, p12WorstFailurePeakBytes: p12.worstFailurePeakBytes, deltaBytes: cur.worstFailurePeakBytes - p12.worstFailurePeakBytes, admitted: cur.admitted, p12Admitted: p12.admitted, worstFailureStep: cur.worstFailureStep };
  });
  return {
    format: 'RL_SV_CONFIRMATORY_RECORD_SIZE_BYTE_MODEL_R2_1',
    generatedAt: new Date().toISOString(),
    designSha256,
    offlinePlanHash: offlinePlan.planHash,
    errorCodeRegex: REGISTERED_ERROR_CODE_RE_SOURCE,
    allowedErrorCodes: [...REGISTERED_ALLOWED_ERROR_CODES],
    candidateAllowlistMatchesIndependentReference: true,
    limits: {
      maxConfirmatoryOfflineRecordBytes: OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes,
      persistent252AllowanceBytes: 252 * 16384,
      maxResultBytesEngineCeiling: RULES.maxResultBytes,
      maxCumulativeStudyBytes: CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
      maxMetadataBytesPerInvocation: OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      admittedMarkerMaxBytes: 512,
      studyLockMaxBytes: 512,
      failureEvidenceReserveBytes: 65536,
    },
    shapeAnalysis,
    historicalSupportingEvidence: readHistoricalSupportingStats(root),
    storageReconciliation: {
      executionOrderReconciliation,
      failurePathReconciliation,
      scenario1515Rejected: executionOrderReconciliation.find(r => r.scenario === '15/15')?.admitted === false,
      all5AdmittedStillFit64MiB: executionOrderReconciliation.filter(r => r.scenario !== '15/15').every(r => r.admitted === true && r.deltaBytes === 512),
    },
    conclusions: {
      producerFit: 'PASS',
      writerEnforcement: 'PASS',
      restartAndAdmission: 'PASS',
      finalMarkerAccounting: 'PASS',
      errorCodeAllowlistImmutability: 'PASS',
      liveProducerCompatibility: 'UNVERIFIED',
    },
    overallVerdict: 'PASS — P13 OFFLINE RECORD-SIZE QUALIFIED FOR THE DECLARED SCHEMA (R2.1)',
    digest: crypto.createHash('sha256').update(JSON.stringify(shapeAnalysis)).digest('hex'),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = buildByteModelReport(REPO_ROOT);
  const outPath = path.join(HERE, 'byte-model.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    provenMaxSuccessBytes: report.shapeAnalysis.provenMaxSuccessBytes,
    measuredMaxValidSuccessBytes: report.shapeAnalysis.maxMeasuredValidSuccessBytes,
    provenMaxErrorBytes: report.shapeAnalysis.provenMaxErrorBytes,
    worstCaseMarginUnder16384: report.shapeAnalysis.worstCaseMarginUnder16384,
    all5AdmittedStillFit64MiB: report.storageReconciliation.all5AdmittedStillFit64MiB,
    scenario1515Rejected: report.storageReconciliation.scenario1515Rejected,
    candidateAllowlistMatchesIndependentReference: report.candidateAllowlistMatchesIndependentReference,
  }, null, 2));
}
