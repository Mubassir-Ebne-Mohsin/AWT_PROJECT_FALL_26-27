import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  OFFLINE_RECORD_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  RULES,
  hash,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs';
import { buildConfirmatoryOfflinePlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/planner.mjs';
import {
  assessConfirmatoryStorageFeasibility,
  serializeCompactCanonical,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');

export const STRICT_METRICS_KEYS = Object.freeze([
  'errorRate',
  'failures',
  'offered',
  'p50Ms',
  'p95Ms',
  'successes',
  'throughputRps',
  'unresolved',
]);

export const RECORD_ENVELOPE_KEYS = Object.freeze([
  'candidate',
  'diagnosticOnly',
  'errorCode',
  'family',
  'fitHash',
  'fitTier',
  'format',
  'inputHash',
  'invocationId',
  'isAblationExtra',
  'isIn15SeedPanel',
  'isPrimaryConfirmatory',
  'metrics',
  'packetSha256',
  'recordHash',
  'rho',
  'roleKey',
  'seed',
  'slotId',
  'status',
  'version',
]);

// IEEE-754 finite decimal representation worst-case (24 ASCII chars: -1.7976931348623157e+308)
export const WORST_FINITE_NUMBER = -Number.MAX_VALUE;
export const MAX_UINT32_SEED_DIGITS = 10; // 4294967295
export const MAX_INVOCATION_ID_LEN = 64; // storage-store.mjs:2734 LOCK_INVOCATION_ID_INVALID
export const LEGACY_MAX_ERROR_CODE_ASCII = 120; // service-variability-diagnostics-r1/retention.mjs:18
export const RECORD_HASH_FIELD_BYTES = 80; // ,"recordHash":"<64 hex>" = 1+1+10+1+1+1+64+1 = 80 bytes

/**
 * Independent mathematical RFC 8259 UTF-8 byte counter for canonical compact JSON + trailing '\n'.
 * Does NOT call JSON.stringify on the record object.
 */
function jsonEscapedStringUtf8Bytes(str) {
  let bytes = 2; // opening + closing '"'
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) {
      bytes += 2; // \" \\ \b \f \n \r \t
    } else if (code < 0x20) {
      bytes += 6; // \u00XX
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4; // valid UTF-16 surrogate pair -> 4 UTF-8 bytes
        i++;
      } else {
        bytes += 6; // ES2019 well-formed JSON.stringify escapes lone high surrogate as \uXXXX
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      bytes += 6; // lone low surrogate -> \uXXXX
    } else if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function independentValueUtf8Bytes(v) {
  if (v === null) return 4;
  const t = typeof v;
  if (t === 'boolean') return v ? 4 : 5;
  if (t === 'number') {
    if (!Number.isFinite(v)) return 4; // JSON.stringify(NaN|Infinity|-Infinity) -> "null"
    if (Object.is(v, -0)) return 1; // "0"
    return Buffer.byteLength(String(v), 'utf8');
  }
  if (t === 'string') return jsonEscapedStringUtf8Bytes(v);
  if (Array.isArray(v)) {
    let bytes = 2; // '[' ']'
    for (let i = 0; i < v.length; i++) {
      if (i > 0) bytes += 1; // ','
      const elem = v[i];
      if (elem === undefined || typeof elem === 'function' || typeof elem === 'symbol') {
        bytes += 4; // null inside arrays
      } else {
        bytes += independentValueUtf8Bytes(elem);
      }
    }
    return bytes;
  }
  if (t === 'object') {
    const keys = Object.keys(v).sort();
    let bytes = 2; // '{' '}'
    let emitted = 0;
    for (const k of keys) {
      const val = v[k];
      if (val === undefined || typeof val === 'function' || typeof val === 'symbol') continue;
      if (emitted > 0) bytes += 1; // ','
      bytes += jsonEscapedStringUtf8Bytes(k) + 1 + independentValueUtf8Bytes(val);
      emitted++;
    }
    return bytes;
  }
  return 0;
}

/**
 * Computes the exact canonical compact UTF-8 byte count of a record object
 * (including trailing '\n') independently of JSON.stringify.
 * When includeRecordHashSlot is true and recordHash is absent, adds the exact
 * 80 bytes for `,"recordHash":"<64 hex>"` (or 79 if body had 0 keys, never true here).
 */
export function computeIndependentRecordBytes(recordObj, { includeRecordHashSlot = false } = {}) {
  let bytes = independentValueUtf8Bytes(recordObj);
  if (includeRecordHashSlot && !Object.prototype.hasOwnProperty.call(recordObj, 'recordHash')) {
    bytes += RECORD_HASH_FIELD_BYTES;
  }
  return bytes + 1; // trailing '\n'
}

export function withProductionRecordHash(recordObj) {
  if (recordObj && recordObj.format === OFFLINE_RECORD_FORMAT) {
    const { recordHash: _ignored, ...body } = recordObj;
    return { ...body, recordHash: hash(body) };
  }
  return recordObj;
}

export function makeTypicalMetrics() {
  return {
    errorRate: 0,
    failures: 0,
    offered: 3849,
    p50Ms: 34.110124698723666,
    p95Ms: 118.17932988874963,
    successes: 3849,
    throughputRps: 20.257894736842104,
    unresolved: 0,
  };
}

export function makeWorstFiniteMetrics() {
  // Worst-case IEEE-754 decimal representation (24 chars each) for every field in metricsFromRaw.
  // Note: cannot co-occur in a physically valid capture (e.g. errorRate in [0,1], integer counts),
  // so this is a strict mathematical upper bound over the 8-key metrics object.
  return {
    errorRate: WORST_FINITE_NUMBER,
    failures: WORST_FINITE_NUMBER,
    offered: WORST_FINITE_NUMBER,
    p50Ms: WORST_FINITE_NUMBER,
    p95Ms: WORST_FINITE_NUMBER,
    successes: WORST_FINITE_NUMBER,
    throughputRps: WORST_FINITE_NUMBER,
    unresolved: WORST_FINITE_NUMBER,
  };
}

export function makeRealisticExtremeMetrics() {
  // Physically admissible worst-case lengths under compareMetrics (analysis.mjs:23):
  // integers up to MAX_SAFE_INTEGER (16 digits), errorRate/throughputRps/p50Ms/p95Ms up to 18-24 chars.
  return {
    errorRate: 0.3333333333333333,
    failures: 3003333333333333,
    offered: 9007199254740991,
    p50Ms: 1.7976931348623157e+308,
    p95Ms: 1.7976931348623157e+308,
    successes: 6003865921407658,
    throughputRps: 1.7976931348623157e+308,
    unresolved: 0,
  };
}

export function makeConfirmatoryRecordFromEntry(entry, {
  slotId = 'offline-2',
  invocationId = 'inv-'.padEnd(MAX_INVOCATION_ID_LEN, '9'),
  packetSha256 = 'f'.repeat(64),
  fitHash = 'a'.repeat(64),
  status = 'SUCCESS',
  inputHash = 'b'.repeat(64),
  metrics = makeTypicalMetrics(),
  errorCode = null,
} = {}) {
  const body = {
    format: OFFLINE_RECORD_FORMAT,
    version: CONFIRMATORY_VERSION,
    packetSha256,
    slotId,
    invocationId,
    roleKey: entry.roleKey,
    fitTier: entry.fitTier,
    family: entry.family,
    rho: entry.rho,
    candidate: entry.candidate,
    seed: entry.seed,
    isPrimaryConfirmatory: entry.isPrimaryConfirmatory,
    isIn15SeedPanel: entry.isIn15SeedPanel,
    isAblationExtra: entry.isAblationExtra,
    diagnosticOnly: entry.diagnosticOnly,
    fitHash,
    status,
    inputHash: status === 'SUCCESS' ? inputHash : null,
    metrics: status === 'SUCCESS' ? metrics : null,
    errorCode: status === 'ERROR' ? errorCode : null,
  };
  return { ...body, recordHash: hash(body) };
}

export function classifyRoleShape(entry) {
  if (entry.isPrimaryConfirmatory) return `fit-4x-pooled/PRIMARY/${entry.family}/${entry.candidate}`;
  if (entry.isIn15SeedPanel) return `fit-4x-pooled/PANEL_DIAG/${entry.family}/${entry.candidate}`;
  return `${entry.fitTier}/ABLATION/${entry.family}/${entry.candidate}`;
}

export function buildShapeAnalysis(offlinePlan) {
  const allEntries = offlinePlan.batches.flatMap(b => b.records);
  const byShape = new Map();
  for (const entry of allEntries) {
    const shapeId = classifyRoleShape(entry);
    if (!byShape.has(shapeId)) byShape.set(shapeId, []);
    byShape.get(shapeId).push(entry);
  }

  const shapes = [];
  let sumPlannedCount = 0;
  let globalCondMaxSuccess = 0;
  let globalCondMaxError = 0;
  let globalRealisticMaxSuccess = 0;
  let maxRoleKeyBytes = 0;

  for (const [shapeId, entries] of [...byShape.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    sumPlannedCount += entries.length;
    // Choose longest roleKey representative (longest seed digits -> longest UTF-8 serialization).
    const longestEntry = entries.reduce((best, cur) =>
      cur.roleKey.length > best.roleKey.length ? cur : best
    );
    const shortestEntry = entries.reduce((best, cur) =>
      cur.roleKey.length < best.roleKey.length ? cur : best
    );
    maxRoleKeyBytes = Math.max(maxRoleKeyBytes, Buffer.byteLength(longestEntry.roleKey, 'utf8'));

    const typSuccessRec = makeConfirmatoryRecordFromEntry(shortestEntry, {
      slotId: 'offline-1',
      invocationId: 'inv-offline-1',
      status: 'SUCCESS',
      metrics: makeTypicalMetrics(),
    });
    const realMaxSuccessRec = makeConfirmatoryRecordFromEntry(longestEntry, {
      slotId: 'offline-2',
      invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN),
      status: 'SUCCESS',
      metrics: makeRealisticExtremeMetrics(),
    });
    const condMaxSuccessRec = makeConfirmatoryRecordFromEntry(longestEntry, {
      slotId: 'offline-2',
      invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN),
      status: 'SUCCESS',
      metrics: makeWorstFiniteMetrics(),
    });
    const condMaxErrorRec = makeConfirmatoryRecordFromEntry(longestEntry, {
      slotId: 'offline-2',
      invocationId: 'i'.repeat(MAX_INVOCATION_ID_LEN),
      status: 'ERROR',
      errorCode: 'E'.repeat(LEGACY_MAX_ERROR_CODE_ASCII),
    });

    const measure = rec => {
      const { recordHash: _rh, ...body } = rec;
      const indWithSlot = computeIndependentRecordBytes(body, { includeRecordHashSlot: true });
      const indFull = computeIndependentRecordBytes(rec);
      const actual = serializeCompactCanonical(rec).length;
      if (indWithSlot !== actual || indFull !== actual) {
        throw new Error(`BYTE_MODEL_MISMATCH:${shapeId}:indSlot=${indWithSlot}:indFull=${indFull}:actual=${actual}`);
      }
      return actual;
    };

    const typSuccessBytes = measure(typSuccessRec);
    const realMaxSuccessBytes = measure(realMaxSuccessRec);
    const condMaxSuccessBytes = measure(condMaxSuccessRec);
    const condMaxErrorBytes = measure(condMaxErrorRec);

    globalCondMaxSuccess = Math.max(globalCondMaxSuccess, condMaxSuccessBytes);
    globalCondMaxError = Math.max(globalCondMaxError, condMaxErrorBytes);
    globalRealisticMaxSuccess = Math.max(globalRealisticMaxSuccess, realMaxSuccessBytes);

    shapes.push({
      shapeId,
      fitTier: longestEntry.fitTier,
      family: longestEntry.family,
      candidate: longestEntry.candidate,
      isPrimaryConfirmatory: longestEntry.isPrimaryConfirmatory,
      isIn15SeedPanel: longestEntry.isIn15SeedPanel,
      isAblationExtra: longestEntry.isAblationExtra,
      diagnosticOnly: longestEntry.diagnosticOnly,
      plannedCount: entries.length,
      minRoleKeyBytes: Buffer.byteLength(shortestEntry.roleKey, 'utf8'),
      maxRoleKeyBytes: Buffer.byteLength(longestEntry.roleKey, 'utf8'),
      longestRoleKey: longestEntry.roleKey,
      typicalSuccessBytes: typSuccessBytes,
      realisticExtremeSuccessBytes: realMaxSuccessBytes,
      conditionalMaxSuccessBytes8Key: condMaxSuccessBytes,
      conditionalMaxErrorBytes120Ascii: condMaxErrorBytes,
      actualProducerUpperBoundSuccess: 'UNBOUNDED (runner.mjs:1590-1591; storage-store.mjs:1911; analysis.mjs:22-24)',
      actualProducerUpperBoundError: 'UNBOUNDED (runner.mjs:1562,1583; storage-store.mjs:1915)',
      conditionalMaxBytes: Math.max(condMaxSuccessBytes, condMaxErrorBytes),
      conditionalMarginUnder16384: OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes - Math.max(condMaxSuccessBytes, condMaxErrorBytes),
      sourceRefs: [
        'planner.mjs:165-227',
        'runner.mjs:1562-1607',
        'storage-store.mjs:1232-1250',
        'storage-store.mjs:1875-1922',
      ],
    });
  }

  return {
    totalUniquePlannedRecords: sumPlannedCount,
    distinctShapeStrata: shapes.length,
    roleTierTotals: {
      primaryFit4x: allEntries.filter(e => e.isPrimaryConfirmatory).length,
      panel15DiagOnlyFit4x: allEntries.filter(e => e.isIn15SeedPanel && !e.isPrimaryConfirmatory).length,
      panel15TotalIncludingPrimary: allEntries.filter(e => e.isIn15SeedPanel).length,
      ablation1x: allEntries.filter(e => e.fitTier === 'fit-1x-seg1').length,
      ablation2x: allEntries.filter(e => e.fitTier === 'fit-2x-seg1-2').length,
      ablationExtraTotal: allEntries.filter(e => e.isAblationExtra).length,
    },
    maxRoleKeyBytes,
    maxConditionalSuccessBytes8Key: globalCondMaxSuccess,
    maxConditionalErrorBytes120Ascii: globalCondMaxError,
    maxRealisticExtremeSuccessBytes8Key: globalRealisticMaxSuccess,
    shapes,
  };
}

function readHistoricalSupportingStats(root) {
  const recDir = path.join(root, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records');
  if (!fs.existsSync(recDir)) return { available: false };
  const files = fs.readdirSync(recDir).filter(f => f.endsWith('.json')).sort();
  let minFull = Infinity, maxFull = 0;
  let minMetrics = Infinity, maxMetrics = 0;
  const metricKeySets = new Set();
  for (const f of files) {
    const buf = fs.readFileSync(path.join(recDir, f));
    if (buf.length < minFull) minFull = buf.length;
    if (buf.length > maxFull) maxFull = buf.length;
    const obj = JSON.parse(buf.toString('utf8'));
    if (obj.metrics) {
      const mb = Buffer.byteLength(JSON.stringify(obj.metrics), 'utf8');
      if (mb < minMetrics) minMetrics = mb;
      if (mb > maxMetrics) maxMetrics = mb;
      metricKeySets.add(Object.keys(obj.metrics).sort().join(','));
    }
  }
  return {
    available: true,
    note: 'Supporting evidence only (read-only historical followup-r1 records; embeds scenario & rawResult, whereas confirmatory records omit them).',
    recordCount: files.length,
    fullRecordMinBytes: minFull,
    fullRecordMaxBytes: maxFull,
    metricsOnlyMinBytes: minMetrics,
    metricsOnlyMaxBytes: maxMetrics,
    metricKeySets: [...metricKeySets],
  };
}

export function buildByteModelReport(root = REPO_ROOT) {
  const { design, designSha256 } = loadAndVerifyConfirmatoryDesign(root);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const shapeAnalysis = buildShapeAnalysis(offlinePlan);
  const feasibility = assessConfirmatoryStorageFeasibility(design);

  const p12PacketPath = path.join(root, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json');
  const p12Packet = JSON.parse(fs.readFileSync(p12PacketPath, 'utf8'));
  const p12Feas = p12Packet.storageFeasibility;

  const scenarioNames = ['25/25', '22/22', '20/20', '20/25', '25/20', '15/15'];
  const executionOrderReconciliation = scenarioNames.map(k => {
    const cur = feasibility.exactExecutionOrderScenarios[k];
    const p12 = p12Feas.exactExecutionOrderScenarios[k];
    return {
      scenario: k,
      peakBytes: cur.peakBytes,
      p12PeakBytes: p12.peakBytes,
      deltaBytes: cur.peakBytes - p12.peakBytes,
      finalPersistentBytes: cur.finalPersistentBytes,
      admitted: cur.admitted,
      p12Admitted: p12.admitted,
      peakStep: cur.peakStep,
    };
  });
  const failurePathReconciliation = scenarioNames.map(k => {
    const cur = feasibility.failurePathPeaksByScenario[k];
    const p12 = p12Feas.failurePathPeaksByScenario[k];
    return {
      scenario: k,
      worstFailurePeakBytes: cur.worstFailurePeakBytes,
      p12WorstFailurePeakBytes: p12.worstFailurePeakBytes,
      deltaBytes: cur.worstFailurePeakBytes - p12.worstFailurePeakBytes,
      admitted: cur.admitted,
      p12Admitted: p12.admitted,
      worstFailureStep: cur.worstFailureStep,
    };
  });

  const persistentOfflineAllowance = 252 * OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;
  const maxOfflineRecordBytes = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;

  return {
    format: 'RL_SV_CONFIRMATORY_RECORD_SIZE_BYTE_MODEL_R1',
    generatedAt: new Date().toISOString(),
    designSha256,
    offlinePlanHash: offlinePlan.planHash,
    limits: {
      maxConfirmatoryOfflineRecordBytes: maxOfflineRecordBytes,
      persistent252AllowanceBytes: persistentOfflineAllowance,
      maxResultBytesEngineCeiling: RULES.maxResultBytes,
      maxCumulativeStudyBytes: CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
      maxMetadataBytesPerInvocation: OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation,
      admittedMarkerMaxBytes: 512,
      studyLockMaxBytes: 512,
      failureEvidenceReserveBytes: 65536,
      rawReservationMaxBytes: 512,
    },
    envelopeFieldBounds: [
      { field: 'format', bound: 'exact string "RL_SV_CONFIRMATORY_OFFLINE_RECORD_R1"', bytes: 38, ref: 'contract.mjs:19; runner.mjs:1566' },
      { field: 'version', bound: 'exact string "RL-SV-CONFIRMATORY-R1"', bytes: 23, ref: 'contract.mjs:16; runner.mjs:1567' },
      { field: 'packetSha256', bound: '64-char hex string', bytes: 66, ref: 'runner.mjs:1568; storage-store.mjs:1888' },
      { field: 'slotId', bound: '"offline-1" or "offline-2"', bytes: 11, ref: 'runner.mjs:1429,1569' },
      { field: 'invocationId', bound: 'regex /^[a-zA-Z0-9_-]{8,64}$/', bytes: 66, ref: 'storage-store.mjs:2734 (acquireStudyLock)' },
      { field: 'roleKey', bound: 'derived from fixed plan (max "fit-2x-seg1-2|V|0.80|M|4294967295" <= 33 chars)', bytes: 35, ref: 'planner.mjs:166; storage-store.mjs:1889' },
      { field: 'fitTier', bound: 'enum {"fit-4x-pooled","fit-1x-seg1","fit-2x-seg1-2"}', bytes: 15, ref: 'planner.mjs:176,195' },
      { field: 'family', bound: 'enum {"C","V"}', bytes: 3, ref: 'planner.mjs:160' },
      { field: 'rho', bound: 'enum {"0.20","0.50","0.80"}', bytes: 6, ref: 'planner.mjs:161' },
      { field: 'candidate', bound: 'enum {"M","D"}', bytes: 3, ref: 'planner.mjs:162' },
      { field: 'seed', bound: 'uint32 integer (max 10 digits)', bytes: 10, ref: 'contract.mjs:34-48; planner.mjs:152-155' },
      { field: 'isPrimaryConfirmatory', bound: 'boolean (false = 5 B)', bytes: 5, ref: 'planner.mjs:185,204' },
      { field: 'isIn15SeedPanel', bound: 'boolean (false = 5 B)', bytes: 5, ref: 'planner.mjs:186,205' },
      { field: 'isAblationExtra', bound: 'boolean (false = 5 B)', bytes: 5, ref: 'planner.mjs:187,206' },
      { field: 'diagnosticOnly', bound: 'boolean (false = 5 B)', bytes: 5, ref: 'planner.mjs:188,207' },
      { field: 'fitHash', bound: '64-hex string or null', bytes: 66, ref: 'runner.mjs:1551,1579; storage-store.mjs:1901-1904' },
      { field: 'status', bound: '"SUCCESS" (9 B) or "ERROR" (7 B)', bytes: 9, ref: 'runner.mjs:1580,1605; storage-store.mjs:1908' },
      { field: 'inputHash', bound: '64-hex string (SUCCESS) or null (ERROR)', bytes: 66, ref: 'runner.mjs:1588-1589; storage-store.mjs:1910' },
      { field: 'recordHash', bound: '64-hex string added by writeOfflineRecord', bytes: 80, ref: 'storage-store.mjs:1236-1241 (incl. comma)' },
      { field: 'metrics', bound: 'UNBOUNDED (typeof === "object" && != null only)', bytes: null, ref: 'runner.mjs:1590-1591; storage-store.mjs:1911; analysis.mjs:22-24' },
      { field: 'errorCode', bound: 'UNBOUNDED (non-empty string only)', bytes: null, ref: 'runner.mjs:1562,1583; storage-store.mjs:1915' },
    ],
    shapeAnalysis,
    historicalSupportingEvidence: readHistoricalSupportingStats(root),
    storageReconciliation: {
      persistent252AllowanceBytes: persistentOfflineAllowance,
      matches252Times16384: persistentOfflineAllowance === 252 * 16384,
      executionOrderReconciliation,
      failurePathReconciliation,
      allMatchP12ZeroByteDelta:
        executionOrderReconciliation.every(r => r.deltaBytes === 0 && r.admitted === r.p12Admitted) &&
        failurePathReconciliation.every(r => r.deltaBytes === 0 && r.admitted === r.p12Admitted),
      scenario1515Rejected:
        executionOrderReconciliation.find(r => r.scenario === '15/15')?.admitted === false &&
        failurePathReconciliation.find(r => r.scenario === '15/15')?.admitted === false,
      nuances: [
        'If clearAdmittedRoleMarker() fails after committing record 252 in offline-2, one 512-byte admitted marker can remain above runner.mjs:1500 remainingSlots=1 metadata peak formula.',
        'If enginePredict throws an error message causing the serialized ERROR record to exceed 16,384 bytes, writeOfflineRecord throws OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED outside the enginePredict catch (runner.mjs:1554-1558 vs :1612), skipping clearAdmittedRoleMarker and leaving INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED.',
        'scanAndVerifyPersistedOfflineStore does not forbid extra top-level keys on a record <= 16,384 bytes with valid recordHash.',
      ],
    },
    subVerdicts: {
      producerFit: 'BLOCKED',
      writerEnforcement: 'PASS',
      restartAndAdmission: 'PASS',
    },
    overallVerdict: 'BLOCKED — RECORD-SIZE OR STORAGE CONTRACT GAP',
    sha256SelfExcluded: crypto.createHash('sha256').update(JSON.stringify(shapeAnalysis)).digest('hex'),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = buildByteModelReport(REPO_ROOT);
  const outPath = path.join(HERE, 'byte-model.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    outPath,
    totalUniquePlannedRecords: report.shapeAnalysis.totalUniquePlannedRecords,
    distinctShapeStrata: report.shapeAnalysis.distinctShapeStrata,
    maxConditionalSuccessBytes8Key: report.shapeAnalysis.maxConditionalSuccessBytes8Key,
    maxConditionalErrorBytes120Ascii: report.shapeAnalysis.maxConditionalErrorBytes120Ascii,
    allMatchP12ZeroByteDelta: report.storageReconciliation.allMatchP12ZeroByteDelta,
    scenario1515Rejected: report.storageReconciliation.scenario1515Rejected,
    overallVerdict: report.overallVerdict,
  }, null, 2));
}
