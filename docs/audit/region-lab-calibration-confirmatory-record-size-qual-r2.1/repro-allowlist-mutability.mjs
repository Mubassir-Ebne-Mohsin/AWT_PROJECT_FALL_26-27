import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CONFIRMATORY_ALLOWED_ERROR_CODES,
  CONFIRMATORY_ERROR_CODE_RE,
  CONFIRMATORY_VERSION,
  OFFLINE_RECORD_FORMAT,
  adaptConfirmatoryProducerOutcome,
  hash,
  loadAndVerifyConfirmatoryDesign,
  normalizeConfirmatoryErrorCode,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs';
import { buildConfirmatoryOfflinePlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/planner.mjs';
import {
  createConfirmatoryStore,
  serializeCompactCanonical,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const ARCHIVE_SRC = path.join(HERE, 'archive-p13-r2-baseline/source');
const EXPECTED_CODES = Object.freeze([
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

function copyBaselineWorkspace(tmpRoot) {
  const pilotsDst = path.join(tmpRoot, 'calibration/region-lab/pilots');
  const pilotsSrc = path.join(ROOT, 'calibration/region-lab/pilots');
  fs.mkdirSync(pilotsDst, { recursive: true });
  fs.cpSync(ARCHIVE_SRC, path.join(pilotsDst, 'service-variability-confirmatory-r1-p13'), { recursive: true });
  for (const name of [
    'service-variability-r2',
    'service-variability-r3-eng',
    'service-variability-r3-eng-v3',
    'service-variability-followup-r1',
    'service-variability-followup-exec-r1',
    'service-variability-diagnostics-r1',
  ]) {
    fs.cpSync(path.join(pilotsSrc, name), path.join(pilotsDst, name), { recursive: true });
  }
  const pkgUrl = pathToFileURL(path.join(ROOT, 'nest-boilerplate/nest-boilerplate/package.json')).href;
  for (const rel of ['service-variability-r2/contract.mjs', 'service-variability-r3-eng/eng-contract.mjs']) {
    const p = path.join(pilotsDst, rel);
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace("new URL('../../../../nest-boilerplate/nest-boilerplate/package.json', import.meta.url)", JSON.stringify(pkgUrl)), 'utf8');
  }
  return path.join(pilotsDst, 'service-variability-confirmatory-r1-p13');
}

function runBaselineRepro() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r21-base-'));
  try {
    const srcDir = copyBaselineWorkspace(tmpRoot);
    const contractUrl = pathToFileURL(path.join(srcDir, 'contract.mjs')).href;
    const storeUrl = pathToFileURL(path.join(srcDir, 'storage-store.mjs')).href;
    const script = `
import { CONFIRMATORY_ALLOWED_ERROR_CODES, normalizeConfirmatoryErrorCode, validateConfirmatoryOfflineRecordEnvelope, adaptConfirmatoryProducerOutcome, hash } from ${JSON.stringify(contractUrl)};
import { serializeCompactCanonical } from ${JSON.stringify(storeUrl)};
const long120 = 'A'.repeat(120);
const beforeSize = CONFIRMATORY_ALLOWED_ERROR_CODES.size;
const beforeHasLong = CONFIRMATORY_ALLOWED_ERROR_CODES.has(long120);
const beforeNormLong = normalizeConfirmatoryErrorCode(long120);
CONFIRMATORY_ALLOWED_ERROR_CODES.add(long120);
const afterAddSize = CONFIRMATORY_ALLOWED_ERROR_CODES.size;
const afterAddHasLong = CONFIRMATORY_ALLOWED_ERROR_CODES.has(long120);
const afterAddNormLong = normalizeConfirmatoryErrorCode(long120);
const entry = { roleKey: 'fit-4x-pooled|C|0.20|M|2382576471', fitTier: 'fit-4x-pooled', family: 'C', rho: '0.20', candidate: 'M', seed: 2382576471, isPrimaryConfirmatory: true, isIn15SeedPanel: true, isAblationExtra: false, diagnosticOnly: false };
const body = adaptConfirmatoryProducerOutcome({ entry, rawOutcome: { status: 'ERROR', errorCode: long120 }, packetSha256: 'a'.repeat(64), slotId: 'offline-2', invocationId: 'i'.repeat(64), fitHash: 'c'.repeat(64) });
validateConfirmatoryOfflineRecordEnvelope(body, { requireRecordHash: false, expectedRoleKey: entry.roleKey });
const persistedBytesWith120 = serializeCompactCanonical({ ...body, recordHash: hash(body) }).length;
CONFIRMATORY_ALLOWED_ERROR_CODES.delete('ENGINE_ERROR');
let deleteEngineErrorRejected = null;
try { validateConfirmatoryOfflineRecordEnvelope({ ...body, errorCode: 'ENGINE_ERROR' }); } catch (e) { deleteEngineErrorRejected = e.message; }
console.log(JSON.stringify({
  beforeSize, beforeHasLong, beforeNormLong,
  afterAddSize, afterAddHasLong, afterAddNormLong,
  persistedBytesWith120,
  deltaOver748: persistedBytesWith120 - 748,
  engineErrorStillPresentAfterDelete: CONFIRMATORY_ALLOWED_ERROR_CODES.has('ENGINE_ERROR'),
  deleteEngineErrorRejected,
}));
`;
    const out = execFileSync(process.execPath, ['--max-old-space-size=256', '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 30000 });
    return JSON.parse(out.trim());
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function captureError(fn) {
  try {
    fn();
    return { threw: false, name: null, message: null };
  } catch (e) {
    return { threw: true, name: e?.name ?? typeof e, message: String(e?.message ?? e) };
  }
}

function runCandidateVerification() {
  const long120 = 'A'.repeat(120);
  const attempts = {
    directAdd: captureError(() => CONFIRMATORY_ALLOWED_ERROR_CODES.add(long120)),
    directDelete: captureError(() => CONFIRMATORY_ALLOWED_ERROR_CODES.delete('ENGINE_ERROR')),
    directClear: captureError(() => CONFIRMATORY_ALLOWED_ERROR_CODES.clear()),
    setProtoAddCall: captureError(() => Set.prototype.add.call(CONFIRMATORY_ALLOWED_ERROR_CODES, long120)),
    setProtoDeleteCall: captureError(() => Set.prototype.delete.call(CONFIRMATORY_ALLOWED_ERROR_CODES, 'ENGINE_ERROR')),
    setProtoClearCall: captureError(() => Set.prototype.clear.call(CONFIRMATORY_ALLOWED_ERROR_CODES)),
    replaceHas: captureError(() => { CONFIRMATORY_ALLOWED_ERROR_CODES.has = () => true; }),
    replaceSize: captureError(() => { CONFIRMATORY_ALLOWED_ERROR_CODES.size = 999; }),
    definePropertyAdd: captureError(() => Object.defineProperty(CONFIRMATORY_ALLOWED_ERROR_CODES, 'add', { value: () => {} })),
    setPrototypeOf: captureError(() => Object.setPrototypeOf(CONFIRMATORY_ALLOWED_ERROR_CODES, Set.prototype)),
    regexLastIndex: captureError(() => { CONFIRMATORY_ERROR_CODE_RE.lastIndex = 5; }),
  };

  let forEachReceivedSelf = null;
  let forEachCount = 0;
  const forEachSetProtoAdd = [];
  CONFIRMATORY_ALLOWED_ERROR_CODES.forEach((v, k, self) => {
    forEachCount++;
    forEachReceivedSelf = self === CONFIRMATORY_ALLOWED_ERROR_CODES;
    forEachSetProtoAdd.push(captureError(() => Set.prototype.add.call(self, long120)).name);
  });

  const iterVals = [...CONFIRMATORY_ALLOWED_ERROR_CODES];
  const valuesVals = [...CONFIRMATORY_ALLOWED_ERROR_CODES.values()];
  const keysVals = [...CONFIRMATORY_ALLOWED_ERROR_CODES.keys()];
  const entryKeys = [...CONFIRMATORY_ALLOWED_ERROR_CODES.entries()].map(([k, v]) => (k === v ? k : null));
  const identicalMembers =
    CONFIRMATORY_ALLOWED_ERROR_CODES.size === EXPECTED_CODES.length &&
    JSON.stringify(iterVals) === JSON.stringify(EXPECTED_CODES) &&
    JSON.stringify(valuesVals) === JSON.stringify(EXPECTED_CODES) &&
    JSON.stringify(keysVals) === JSON.stringify(EXPECTED_CODES) &&
    JSON.stringify(entryKeys) === JSON.stringify(EXPECTED_CODES);

  const { design } = loadAndVerifyConfirmatoryDesign(ROOT);
  const offlinePlan = buildConfirmatoryOfflinePlan(design);
  const expectedRoles = new Map(offlinePlan.batches.flatMap(b => b.records.map(r => [r.roleKey, r])));
  const entry = offlinePlan.batches[0].records[0];
  const packetSha = 'a'.repeat(64);
  const fitHash = 'c'.repeat(64);

  const normLong = normalizeConfirmatoryErrorCode(long120);
  const adaptedLong = adaptConfirmatoryProducerOutcome({
    entry, rawOutcome: { status: 'ERROR', errorCode: long120 },
    packetSha256: packetSha, slotId: 'offline-2', invocationId: 'i'.repeat(64), fitHash,
  });
  const adaptedLongBytes = serializeCompactCanonical({ ...adaptedLong, recordHash: hash(adaptedLong) }).length;

  const badBody = {
    format: OFFLINE_RECORD_FORMAT,
    version: CONFIRMATORY_VERSION,
    packetSha256: packetSha,
    slotId: 'offline-2',
    invocationId: 'i'.repeat(64),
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
    status: 'ERROR',
    inputHash: null,
    metrics: null,
    errorCode: long120,
  };
  const envelopeLongErr = captureError(() => validateConfirmatoryOfflineRecordEnvelope(badBody));
  const envelopeValidEngineErr = captureError(() => validateConfirmatoryOfflineRecordEnvelope({ ...badBody, errorCode: 'ENGINE_ERROR' }));

  const tmpStudy = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r21-cand-'));
  let writerLongErr, writerValidOk, restartLongErr;
  try {
    const store = createConfirmatoryStore({ studyDir: tmpStudy, allowCreate: true });
    writerLongErr = captureError(() => store.writeOfflineRecord(entry.roleKey, badBody));
    const wOk = store.writeOfflineRecord(entry.roleKey, { ...badBody, errorCode: 'ENGINE_ERROR' });
    writerValidOk = wOk.byteLength <= 748;
    const recPath = path.join(tmpStudy, 'records', `${hash({ roleKey: entry.roleKey }).slice(0, 24)}.json`);
    const badFull = { ...badBody, recordHash: hash(badBody) };
    fs.writeFileSync(recPath, serializeCompactCanonical(badFull));
    restartLongErr = captureError(() => createConfirmatoryStore({ studyDir: tmpStudy, allowCreate: false }).scanAndVerifyPersistedOfflineStore({ expectedRolesMap: expectedRoles, expectedPacketSha256: packetSha }));
  } finally {
    fs.rmSync(tmpStudy, { recursive: true, force: true });
  }

  return {
    isFrozen: Object.isFrozen(CONFIRMATORY_ALLOWED_ERROR_CODES),
    regexIsFrozen: Object.isFrozen(CONFIRMATORY_ERROR_CODE_RE),
    hasOwnPrototypeNull: Object.getPrototypeOf(CONFIRMATORY_ALLOWED_ERROR_CODES) === null,
    toStringTag: Object.prototype.toString.call(CONFIRMATORY_ALLOWED_ERROR_CODES),
    attempts,
    allAttemptsThrewTypeError: Object.values(attempts).every(r => r.threw && r.name === 'TypeError'),
    forEachCount,
    forEachReceivedSelf,
    forEachAllSetProtoThrewTypeError: forEachSetProtoAdd.every(n => n === 'TypeError'),
    identicalMembers,
    sizeAfterAttempts: CONFIRMATORY_ALLOWED_ERROR_CODES.size,
    engineErrorStillHas: CONFIRMATORY_ALLOWED_ERROR_CODES.has('ENGINE_ERROR'),
    normLong,
    adaptedLongErrorCode: adaptedLong.errorCode,
    adaptedLongBytes,
    envelopeLongErr,
    envelopeValidEngineErr,
    writerLongErr,
    writerValidOk,
    restartLongErr,
  };
}

export function runAllowlistMutabilityRepro() {
  const baseline = runBaselineRepro();
  const candidate = runCandidateVerification();
  const report = {
    format: 'RL_SV_CONFIRMATORY_ALLOWLIST_MUTABILITY_REPRO_R2_1',
    generatedAt: new Date().toISOString(),
    baselineReproduced:
      baseline.beforeHasLong === false &&
      baseline.beforeNormLong === 'ENGINE_ERROR' &&
      baseline.afterAddHasLong === true &&
      baseline.persistedBytesWith120 === 841 &&
      baseline.deltaOver748 === 93 &&
      baseline.engineErrorStillPresentAfterDelete === false &&
      /RECORD_ERROR_CODE_INVALID/.test(baseline.deleteEngineErrorRejected ?? ''),
    candidateFixed:
      candidate.isFrozen &&
      candidate.regexIsFrozen &&
      candidate.hasOwnPrototypeNull &&
      candidate.allAttemptsThrewTypeError &&
      candidate.forEachReceivedSelf &&
      candidate.forEachAllSetProtoThrewTypeError &&
      candidate.identicalMembers &&
      candidate.engineErrorStillHas &&
      candidate.normLong === 'ENGINE_ERROR' &&
      candidate.adaptedLongErrorCode === 'ENGINE_ERROR' &&
      candidate.adaptedLongBytes <= 748 &&
      /RECORD_ERROR_CODE_INVALID/.test(candidate.envelopeLongErr.message ?? '') &&
      candidate.envelopeValidEngineErr.threw === false &&
      /RECORD_ERROR_CODE_INVALID/.test(candidate.writerLongErr.message ?? '') &&
      candidate.writerValidOk === true &&
      /RECORD_ERROR_CODE_INVALID/.test(candidate.restartLongErr.message ?? ''),
    baseline,
    candidate,
  };
  const outPath = path.join(HERE, 'repro-allowlist-mutability.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runAllowlistMutabilityRepro();
  console.log(JSON.stringify({ baselineReproduced: report.baselineReproduced, candidateFixed: report.candidateFixed, baseline: report.baseline, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(HERE, 'repro-allowlist-mutability.json'))).digest('hex') }, null, 2));
  if (!report.baselineReproduced || !report.candidateFixed) process.exit(1);
}
