import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

// Preserved original limits (identical to R1 & R2; NOT raised)
export const BASELINE_TIMEOUT_MS = 180000;
export const SYNTAX_TIMEOUT_MS = 30000;
export const TARGETED_TIMEOUT_MS = 120000;

const MUTATIONS = [
  // R1's 7 mutations re-executed against corrected P13
  { id: 'QM_01_OMIT_RECORD_HASH_BEFORE_SIZING', file: 'storage-store.mjs', pattern: '^3\\.', find: 'const toPersist = { ...body, recordHash: hash(body) };', replace: 'const toPersist = { ...body };', expected: 'recordHash (+80 B) overflow rejected' },
  { id: 'QM_02_USE_CHAR_LENGTH_INSTEAD_OF_UTF8_BYTES', file: 'storage-store.mjs', pattern: '^3\\.', find: '  check(buf.length <= RULES.maxResultBytes, `OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP:${roleKey}:${buf.length}`);\n  check(\n    buf.length <= maxOfflineRecordBytes,\n    `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`\n  );', replace: '  check(buf.toString(\'utf8\').length <= RULES.maxResultBytes, `OFFLINE_RECORD_EXCEEDS_ENGINE_RESULT_CAP:${roleKey}:${buf.length}`);\n  check(\n    buf.toString(\'utf8\').length <= maxOfflineRecordBytes,\n    `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:${roleKey}:${buf.length}:${maxOfflineRecordBytes}`\n  );', expected: 'multibyte UTF-8 length > char length rejected' },
  { id: 'QM_03_OFF_BY_ONE_WRITER_CAP', file: 'storage-store.mjs', pattern: '^3\\.', find: '    buf.length <= maxOfflineRecordBytes,', replace: '    buf.length <= maxOfflineRecordBytes + 1,', expected: '16385 B rejected' },
  { id: 'QM_04_SKIP_RESTART_SCHEMA_SIZE_VALIDATION', file: 'storage-store.mjs', pattern: '^3\\.', find: "check(st.size <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes, `RECORD_EXCEEDS_SCHEMA_CAP:${name}:${st.size}`);", replace: "check(true, `RECORD_EXCEEDS_SCHEMA_CAP:${name}:${st.size}`);", expected: 'reopen rejects 16385 B record' },
  { id: 'QM_05_MISSING_TEMP_WRITE_OVERHEAD_WRITER', file: 'storage-store.mjs', pattern: '^5\\.', find: 'reserveBytes(buf.length * 2, `OFFLINE_WRITE:${roleKey}`);', replace: 'reserveBytes(buf.length, `OFFLINE_WRITE:${roleKey}`);', expected: 'writeOfflineRecord reserves buf.length * 2' },
  { id: 'QM_06_MISSING_TEMP_WRITE_OVERHEAD_UNIT_RESERVE', file: 'storage-store.mjs', pattern: '^5\\.', find: 'return reserveBytes(maxOfflineRecordBytes * 2 + metadataReserveBytes, `OFFLINE:${roleKey}`);', replace: 'return reserveBytes(maxOfflineRecordBytes + metadataReserveBytes, `OFFLINE:${roleKey}`);', expected: 'reserveForOfflineUnit reserves 98304 B' },
  { id: 'QM_07_MISSING_ATOMIC_META_OVERHEAD_OFFLINE_ADMISSION', file: 'runner.mjs', pattern: '^5\\.', find: 'const p = running + finalMarkerAllowance + META * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;', replace: 'const p = running + finalMarkerAllowance + META + FAILURE_EVIDENCE_RESERVE_BYTES;', expected: 'offline-2 preflight includes META * 2' },
  // R2's 10 P13 mutations (QM_11 anchor updated for module-private regex/Set)
  { id: 'QM_08_ALLOW_MISSING_OR_EXTRA_METRICS_KEY', file: 'contract.mjs', pattern: '^2\\.', find: '    ownKeys.length === CONFIRMATORY_METRICS_KEYS.length &&\n      ownKeys.every(k => typeof k === \'string\') &&\n      [...ownKeys].sort().every((k, i) => k === CONFIRMATORY_METRICS_KEYS[i]),', replace: '    true,', expected: 'missing/extra metrics keys rejected' },
  { id: 'QM_09_ALLOW_NONFINITE_METRICS_COERCION', file: 'contract.mjs', pattern: '^2\\.', find: "check(typeof val === 'number' && Number.isFinite(val), `OFFLINE_METRICS_VALUE_INVALID:${label}:${k}`);", replace: "check(typeof val === 'number', `OFFLINE_METRICS_VALUE_INVALID:${label}:${k}`);", expected: 'NaN/Infinity rejected' },
  { id: 'QM_10_ALLOW_UNEXPECTED_ENVELOPE_KEY', file: 'contract.mjs', pattern: '^2\\.', find: '    ownKeys.length === expectedKeys.length &&\n      ownKeys.every(k => typeof k === \'string\') &&\n      [...ownKeys].sort().every((k, i) => k === expectedKeys[i]),', replace: '    true,', expected: 'unexpected envelope key rejected' },
  { id: 'QM_11_ALLOW_UNBOUNDED_ERROR_MESSAGE', file: 'contract.mjs', pattern: '^4\\.', find: "      return 'ENGINE_EXCEPTION_THROWN';\n    }\n    if (\n      typeof raw === 'string' &&\n      INTERNAL_ERROR_CODE_RE.test(raw) &&\n      INTERNAL_ALLOWED_ERROR_CODES.has(raw)\n    ) {", replace: "      return typeof raw?.message === 'string' && raw.message.length > 0 ? raw.message : 'ENGINE_EXCEPTION_THROWN';\n    }\n    if (\n      typeof raw === 'string' &&\n      INTERNAL_ERROR_CODE_RE.test(raw) &&\n      INTERNAL_ALLOWED_ERROR_CODES.has(raw)\n    ) {", expected: 'exception message never persisted' },
  { id: 'QM_12_SKIP_PRODUCER_METRICS_VALIDATION', file: 'contract.mjs', pattern: '^4\\.', find: '          const validMetrics = validateConfirmatoryOfflineMetrics(rawMetrics, entry.roleKey);', replace: '          const validMetrics = rawMetrics;', expected: 'adapter rejects invalid producer metrics' },
  { id: 'QM_13_PREMATURE_ADMITTED_MARKER_CLEAR', file: 'storage-store.mjs', pattern: '^4\\.', find: 'check(recProbe.exists, `CANNOT_CLEAR_ADMITTED_WITHOUT_DURABLE_RECORD:${roleKey}`);', replace: 'check(true, `CANNOT_CLEAR_ADMITTED_WITHOUT_DURABLE_RECORD:${roleKey}`);', expected: 'clearAdmittedRoleMarker requires durable record' },
  { id: 'QM_14_MISSING_FINAL_MARKER_OVERHEAD_OFFLINE_SLOT', file: 'runner.mjs', pattern: '^5\\.', find: 'const finalMarkerAllowance = remainingOfflineRecords > 0 ? ADMITTED_MARKER_MAX_BYTES : 0;', replace: 'const finalMarkerAllowance = 0;', expected: 'offline-2 preflight includes +512 B final marker' },
  { id: 'QM_15_MISSING_FINAL_MARKER_OVERHEAD_REMAINING_STUDY', file: 'storage-store.mjs', pattern: '^5\\.', find: 'const finalMarkerAllowance = remainingOfflineRecords > 0 ? ADM : 0;', replace: 'const finalMarkerAllowance = 0;', expected: 'verifyAndAdmitRemainingStudyStorage includes +512 B final marker' },
  { id: 'QM_16_DOUBLE_CHARGE_FINAL_MARKER_AT_ZERO_REMAINING', file: 'storage-store.mjs', pattern: '^5\\.', find: 'const finalMarkerAllowance = remainingOfflineRecords > 0 ? ADM : 0;', replace: 'const finalMarkerAllowance = ADM;', expected: 'zero remaining records must not double-charge final marker' },
  { id: 'QM_17_SKIP_RESTART_ENVELOPE_VALIDATION', file: 'storage-store.mjs', pattern: '^2\\.', find: '        validateConfirmatoryOfflineRecordEnvelope(parsed, {\n          requireRecordHash: true,\n          expectedRoleKey: parsed.roleKey,\n          label: parsed.roleKey,\n        });', replace: '        // mutation: skipped restart envelope validation', expected: 'reopen scanner validates exact 21-key envelope' },
  // New R2.1 mutation: restores the original mutable Set export and its effect on validation
  {
    id: 'QM_18_MUTABLE_ALLOWED_ERROR_CODES_EXPORT',
    file: 'contract.mjs',
    pattern: '^7\\.',
    find: `const INTERNAL_ALLOWED_ERROR_CODES = new Set(INTERNAL_ALLOWED_ERROR_CODES_LIST);

// Export a separate frozen regex copy; internal validation uses INTERNAL_ERROR_CODE_RE.
export const CONFIRMATORY_ERROR_CODE_RE = Object.freeze(/^[A-Z0-9_:-]{1,120}$/);

// Frozen read-only null-prototype view: no [[SetData]] slot, no mutator methods,
// and never exposes INTERNAL_ALLOWED_ERROR_CODES through any method, callback, or iterator.
const READONLY_ERROR_CODES_VIEW = Object.create(null);
Object.defineProperties(READONLY_ERROR_CODES_VIEW, {
  size: {
    get: () => INTERNAL_ALLOWED_ERROR_CODES_LIST.length,
    enumerable: false,
    configurable: false,
  },
  has: {
    value: code => typeof code === 'string' && INTERNAL_ALLOWED_ERROR_CODES.has(code),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  values: {
    value: () => INTERNAL_ALLOWED_ERROR_CODES_LIST.values(),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  keys: {
    value: () => INTERNAL_ALLOWED_ERROR_CODES_LIST.values(),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  entries: {
    value: function* entries() {
      for (const code of INTERNAL_ALLOWED_ERROR_CODES_LIST) {
        yield [code, code];
      }
    },
    writable: false,
    enumerable: false,
    configurable: false,
  },
  forEach: {
    value: function forEach(callbackFn, thisArg) {
      if (typeof callbackFn !== 'function') {
        throw new TypeError('CALLBACK_MUST_BE_FUNCTION');
      }
      for (const code of INTERNAL_ALLOWED_ERROR_CODES_LIST) {
        callbackFn.call(thisArg, code, code, READONLY_ERROR_CODES_VIEW);
      }
    },
    writable: false,
    enumerable: false,
    configurable: false,
  },
  [Symbol.iterator]: {
    value: () => INTERNAL_ALLOWED_ERROR_CODES_LIST[Symbol.iterator](),
    writable: false,
    enumerable: false,
    configurable: false,
  },
  [Symbol.toStringTag]: {
    value: 'ReadonlyErrorCodeSet',
    writable: false,
    enumerable: false,
    configurable: false,
  },
});
export const CONFIRMATORY_ALLOWED_ERROR_CODES = Object.freeze(READONLY_ERROR_CODES_VIEW);`,
    replace: `const INTERNAL_ALLOWED_ERROR_CODES = freeze(new Set(INTERNAL_ALLOWED_ERROR_CODES_LIST));
export const CONFIRMATORY_ERROR_CODE_RE = Object.freeze(/^[A-Z0-9_:-]{1,120}$/);
export const CONFIRMATORY_ALLOWED_ERROR_CODES = INTERNAL_ALLOWED_ERROR_CODES;`,
    expected: 'mutable Set export lets callers add 120-char code (>748 B) and delete ENGINE_ERROR',
  },
];

function copyIsolatedWorkspace(tmpRoot) {
  const pilotsDst = path.join(tmpRoot, 'calibration/region-lab/pilots');
  const pilotsSrc = path.join(ROOT, 'calibration/region-lab/pilots');
  fs.mkdirSync(pilotsDst, { recursive: true });
  for (const name of [
    'service-variability-confirmatory-r1-p13',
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
  const designDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-design-r1');
  fs.mkdirSync(designDst, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json'), path.join(designDst, 'design.json'));
  const execDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  fs.mkdirSync(execDst, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json'), path.join(execDst, 'packet.json'));
  const qualDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1');
  fs.mkdirSync(qualDst, { recursive: true });
  for (const f of ['byte-model.mjs', 'record-size-qual-r2.1.test.mjs']) {
    fs.copyFileSync(path.join(HERE, f), path.join(qualDst, f));
  }
  return { srcDir: path.join(pilotsDst, 'service-variability-confirmatory-r1-p13'), testFile: path.join(qualDst, 'record-size-qual-r2.1.test.mjs') };
}

function classify(synOk, run) {
  const out = `${run.stdout || ''}\n${run.stderr || ''}`;
  const testsCount = Number((out.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
  const failCount = Number((out.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
  if (!synOk) return { detected: false, kind: 'SYNTAX_ERROR', testsCount, failCount, detail: 'node --check failed' };
  if (run.error?.code === 'ETIMEDOUT') return { detected: false, kind: 'TIMEOUT', testsCount, failCount, detail: 'timed out' };
  if (run.error) return { detected: false, kind: 'INFRA_ERROR', testsCount, failCount, detail: String(run.error.message) };
  if (testsCount < 1) return { detected: false, kind: 'ZERO_TESTS', testsCount, failCount, detail: 'zero tests ran' };
  if (run.status === 0) return { detected: false, kind: 'SURVIVED', testsCount, failCount, detail: 'passed' };
  if (/SyntaxError|ERR_MODULE_NOT_FOUND|ERR_INVALID_MODULE_SPECIFIER/.test(out)) return { detected: false, kind: 'SYNTAX_OR_LOAD_ERROR', testsCount, failCount, detail: out.slice(0, 180) };
  const notOk = (out.match(/^not ok \d+ - .+$/m) || [])[0] ?? null;
  const code = (out.match(/code:\s*'([^']+)'/) || [])[1] ?? null;
  const isAssertion = /ERR_ASSERTION/.test(out) && failCount >= 1;
  return { detected: isAssertion, kind: isAssertion ? 'BEHAVIORAL' : 'NON_ASSERTION_FAILURE', testsCount, failCount, code, notOk, detail: out.slice(0, 240) };
}

export function runQualR21Mutations() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r21-mut-'));
  try {
    const { srcDir, testFile } = copyIsolatedWorkspace(tmpRoot);
    const tBase0 = Date.now();
    const baseRun = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testFile], {
      cwd: tmpRoot, encoding: 'utf8', timeout: BASELINE_TIMEOUT_MS,
    });
    const baselineDurationMs = Date.now() - tBase0;
    const baseOut = `${baseRun.stdout || ''}\n${baseRun.stderr || ''}`;
    const basePass = Number((baseOut.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
    const baseTests = Number((baseOut.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
    if (baseRun.status !== 0 || basePass !== 7 || baseTests !== 7) {
      throw new Error(`ISOLATED_BASELINE_FAILED:status=${baseRun.status}:pass=${basePass}:tests=${baseTests}:durMs=${baselineDurationMs}:err=${baseRun.error?.code ?? ''}`);
    }

    const results = [];
    for (const m of MUTATIONS) {
      const targetPath = path.join(srcDir, m.file);
      const original = fs.readFileSync(targetPath, 'utf8');
      const idx = original.indexOf(m.find);
      const secondIdx = idx >= 0 ? original.indexOf(m.find, idx + 1) : -1;
      if (idx < 0 || secondIdx >= 0) throw new Error(`MUTATION_ANCHOR_NOT_UNIQUE:${m.id}:idx=${idx}:second=${secondIdx}`);
      fs.writeFileSync(targetPath, original.slice(0, idx) + m.replace + original.slice(idx + m.find.length), 'utf8');
      const syn = spawnSync(process.execPath, ['--check', targetPath], { encoding: 'utf8', timeout: SYNTAX_TIMEOUT_MS });
      const t0 = Date.now();
      const run = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', `--test-name-pattern=${m.pattern}`, '--test-reporter=tap', testFile], {
        cwd: tmpRoot, encoding: 'utf8', timeout: TARGETED_TIMEOUT_MS,
      });
      const durationMs = Date.now() - t0;
      fs.writeFileSync(targetPath, original, 'utf8');
      const cls = classify(syn.status === 0, run);
      results.push({ id: m.id, file: m.file, pattern: m.pattern, expected: m.expected, syntaxOk: syn.status === 0, durationMs, testsExecutedCount: cls.testsCount, failCount: cls.failCount, detected: cls.detected, detectionKind: cls.kind, assertionCode: cls.code ?? null, detectedBy: cls.notOk ?? cls.detail });
    }

    const detectedBehavioral = results.filter(r => r.detected && r.detectionKind === 'BEHAVIORAL').length;
    const report = {
      format: 'RL_SV_CONFIRMATORY_RECORD_SIZE_MUTATIONS_R2_1',
      runAt: new Date().toISOString(),
      baselineTimeoutMs: BASELINE_TIMEOUT_MS,
      syntaxTimeoutMs: SYNTAX_TIMEOUT_MS,
      targetedTimeoutMs: TARGETED_TIMEOUT_MS,
      baselineDurationMs,
      isolatedBaselinePassed: true,
      isolatedBaselineTests: baseTests,
      concurrency: 1,
      oldSpaceMiB: 256,
      mutationsTotal: results.length,
      mutationsDetectedBehavioral: detectedBehavioral,
      survivorsCount: results.filter(r => r.detectionKind === 'SURVIVED').length,
      syntaxErrorCount: results.filter(r => r.detectionKind === 'SYNTAX_ERROR' || r.detectionKind === 'SYNTAX_OR_LOAD_ERROR').length,
      timeoutCount: results.filter(r => r.detectionKind === 'TIMEOUT').length,
      infraErrorCount: results.filter(r => r.detectionKind === 'INFRA_ERROR' || r.detectionKind === 'ZERO_TESTS').length,
      minTestsExecuted: Math.min(...results.map(r => r.testsExecutedCount)),
      maxTestsExecuted: Math.max(...results.map(r => r.testsExecutedCount)),
      totalTestsExecuted: results.reduce((s, r) => s + r.testsExecutedCount, 0),
      allDetectedBehavioral: detectedBehavioral === results.length,
      results,
    };
    fs.writeFileSync(path.join(HERE, 'mutations.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runQualR21Mutations();
  console.log(JSON.stringify({
    baselineDurationMs: report.baselineDurationMs,
    baselineTimeoutMs: report.baselineTimeoutMs,
    mutationsTotal: report.mutationsTotal,
    mutationsDetectedBehavioral: report.mutationsDetectedBehavioral,
    allDetectedBehavioral: report.allDetectedBehavioral,
    survivorsCount: report.survivorsCount,
  }, null, 2));
  if (!report.allDetectedBehavioral) process.exit(1);
}
