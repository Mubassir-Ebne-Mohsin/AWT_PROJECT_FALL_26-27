import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const MUTATIONS = [
  {
    id: 'QM_01_OMIT_RECORD_HASH_BEFORE_SIZING',
    file: 'storage-store.mjs',
    pattern: '^2\\.',
    find: `    const toPersist = recordObj && recordObj.format === OFFLINE_RECORD_FORMAT\n      ? (() => {\n          const { recordHash: _ignored, ...body } = recordObj;\n          return { ...body, recordHash: hash(body) };\n        })()\n      : recordObj;`,
    replace: `    const toPersist = recordObj && recordObj.format === OFFLINE_RECORD_FORMAT\n      ? (() => {\n          const { recordHash: _ignored, ...body } = recordObj;\n          return body;\n        })()\n      : recordObj;`,
    expectedAssertion: 'OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED on 16305 B body + 80 B recordHash = 16385 B',
  },
  {
    id: 'QM_02_USE_CHAR_LENGTH_INSTEAD_OF_UTF8_BYTES',
    file: 'storage-store.mjs',
    pattern: '^2\\.',
    find: `    check(\n      buf.length <= maxOfflineRecordBytes,\n      \`OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:\${roleKey}:\${buf.length}:\${maxOfflineRecordBytes}\`\n    );`,
    replace: `    check(\n      JSON.stringify(canonical(toPersist)).length + 1 <= maxOfflineRecordBytes,\n      \`OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:\${roleKey}:\${buf.length}:\${maxOfflineRecordBytes}\`\n    );`,
    expectedAssertion: 'Multibyte UTF-8 (€, 😀) with JS length < 16384 but UTF-8 bytes === 16385 must reject',
  },
  {
    id: 'QM_03_OFF_BY_ONE_WRITER_CAP',
    file: 'storage-store.mjs',
    pattern: '^2\\.',
    find: `    check(\n      buf.length <= maxOfflineRecordBytes,\n      \`OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:\${roleKey}:\${buf.length}:\${maxOfflineRecordBytes}\`\n    );`,
    replace: `    check(\n      buf.length <= maxOfflineRecordBytes + 1,\n      \`OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:\${roleKey}:\${buf.length}:\${maxOfflineRecordBytes}\`\n    );`,
    expectedAssertion: '16385 B record must reject with OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED',
  },
  {
    id: 'QM_04_SKIP_RESTART_SCHEMA_SIZE_VALIDATION',
    file: 'storage-store.mjs',
    pattern: '^4\\.',
    find: `        check(st.size <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes, \`RECORD_EXCEEDS_SCHEMA_CAP:\${name}:\${st.size}\`);`,
    replace: `        check(true, \`RECORD_EXCEEDS_SCHEMA_CAP:\${name}:\${st.size}\`);`,
    expectedAssertion: 'Reopened store must reject persisted 16385 B record with RECORD_EXCEEDS_SCHEMA_CAP',
  },
  {
    id: 'QM_05_MISSING_TEMP_WRITE_OVERHEAD_WRITER',
    file: 'storage-store.mjs',
    pattern: '^5\\.',
    find: `    reserveBytes(buf.length * 2, \`OFFLINE_WRITE:\${roleKey}\`);`,
    replace: `    reserveBytes(buf.length, \`OFFLINE_WRITE:\${roleKey}\`);`,
    expectedAssertion: 'writeOfflineRecord must reject at cap = buf.length * 2 - 1',
  },
  {
    id: 'QM_06_MISSING_TEMP_WRITE_OVERHEAD_UNIT_RESERVE',
    file: 'storage-store.mjs',
    pattern: '^5\\.',
    find: `    return reserveBytes(maxOfflineRecordBytes * 2 + metadataReserveBytes, \`OFFLINE:\${roleKey}\`);`,
    replace: `    return reserveBytes(maxOfflineRecordBytes + metadataReserveBytes, \`OFFLINE:\${roleKey}\`);`,
    expectedAssertion: 'reserveForOfflineUnit must reserve 16384 * 2 + 65536 = 98304 B',
  },
  {
    id: 'QM_07_MISSING_ATOMIC_META_OVERHEAD_OFFLINE_ADMISSION',
    file: 'runner.mjs',
    pattern: '^5\\.',
    find: `        const p = running + META * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;`,
    replace: `        const p = running + META + FAILURE_EVIDENCE_RESERVE_BYTES;`,
    expectedAssertion: 'offline-1 preflight must reject 64 MiB + 1 B with shortfall=1',
  },
];

function copyIsolatedWorkspace(tmpRoot) {
  const pilotsDst = path.join(tmpRoot, 'calibration/region-lab/pilots');
  const pilotsSrc = path.join(ROOT, 'calibration/region-lab/pilots');
  fs.mkdirSync(pilotsDst, { recursive: true });
  for (const name of [
    'service-variability-confirmatory-r1',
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
    const copyPath = path.join(pilotsDst, rel);
    const src = fs.readFileSync(copyPath, 'utf8').replace(
      "new URL('../../../../nest-boilerplate/nest-boilerplate/package.json', import.meta.url)",
      JSON.stringify(pkgUrl)
    );
    fs.writeFileSync(copyPath, src, 'utf8');
  }
  const designDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-design-r1');
  fs.mkdirSync(designDst, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json'),
    path.join(designDst, 'design.json')
  );
  const execDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  fs.mkdirSync(execDst, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json'),
    path.join(execDst, 'packet.json')
  );
  const qualDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1');
  fs.mkdirSync(qualDst, { recursive: true });
  for (const f of ['byte-model.mjs', 'record-size-qual.test.mjs']) {
    fs.copyFileSync(path.join(HERE, f), path.join(qualDst, f));
  }
  return {
    srcDir: path.join(pilotsDst, 'service-variability-confirmatory-r1'),
    testFile: path.join(qualDst, 'record-size-qual.test.mjs'),
  };
}

function classifyRun(synOk, run) {
  const out = `${run.stdout || ''}\n${run.stderr || ''}`;
  const testsCount = Number((out.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
  const failCount = Number((out.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
  if (!synOk) return { detected: false, kind: 'SYNTAX_ERROR', testsCount, failCount, detail: 'node --check failed' };
  if (run.error?.code === 'ETIMEDOUT') return { detected: false, kind: 'TIMEOUT', testsCount, failCount, detail: 'timed out' };
  if (run.error) return { detected: false, kind: 'INFRA_ERROR', testsCount, failCount, detail: String(run.error.message) };
  if (testsCount < 1) return { detected: false, kind: 'ZERO_TESTS', testsCount, failCount, detail: 'zero tests ran' };
  if (run.status === 0) return { detected: false, kind: 'SURVIVED', testsCount, failCount, detail: 'test passed' };
  if (/SyntaxError|ERR_MODULE_NOT_FOUND|ERR_INVALID_MODULE_SPECIFIER/.test(out)) {
    return { detected: false, kind: 'SYNTAX_OR_LOAD_ERROR', testsCount, failCount, detail: out.slice(0, 200) };
  }
  const notOk = (out.match(/^not ok \d+ - .+$/m) || [])[0] ?? null;
  const code = (out.match(/code:\s*'([^']+)'/) || [])[1] ?? null;
  const msg = (out.match(/error:\s*'([^']+)'|error:\s*([^\n]+)/) || [])[0] ?? null;
  const isAssertion = /ERR_ASSERTION/.test(out) || failCount >= 1;
  return {
    detected: isAssertion && failCount >= 1,
    kind: isAssertion ? 'BEHAVIORAL' : 'NON_ASSERTION_FAILURE',
    testsCount,
    failCount,
    code,
    notOk,
    detail: msg,
  };
}

export function runQualMutations() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-rsq-mut-'));
  try {
    const { srcDir, testFile } = copyIsolatedWorkspace(tmpRoot);

    const baseRun = spawnSync(process.execPath, [
      '--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testFile,
    ], { cwd: tmpRoot, encoding: 'utf8', timeout: 300000 });
    const baseOut = `${baseRun.stdout || ''}\n${baseRun.stderr || ''}`;
    const basePass = Number((baseOut.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
    const baseTests = Number((baseOut.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
    if (baseRun.status !== 0 || basePass !== 6 || baseTests !== 6) {
      throw new Error(`ISOLATED_BASELINE_FAILED:status=${baseRun.status}:pass=${basePass}:tests=${baseTests}:err=${baseRun.error?.code ?? ''}`);
    }

    const results = [];
    for (const m of MUTATIONS) {
      const targetPath = path.join(srcDir, m.file);
      const original = fs.readFileSync(targetPath, 'utf8');
      const idx = original.indexOf(m.find);
      const secondIdx = idx >= 0 ? original.indexOf(m.find, idx + 1) : -1;
      if (idx < 0 || secondIdx >= 0) {
        throw new Error(`MUTATION_ANCHOR_NOT_UNIQUE:${m.id}:idx=${idx}:second=${secondIdx}`);
      }
      const mutated = original.slice(0, idx) + m.replace + original.slice(idx + m.find.length);
      fs.writeFileSync(targetPath, mutated, 'utf8');
      const syn = spawnSync(process.execPath, ['--check', targetPath], { encoding: 'utf8', timeout: 30000 });
      const t0 = Date.now();
      const run = spawnSync(process.execPath, [
        '--max-old-space-size=256', '--test', '--test-concurrency=1',
        `--test-name-pattern=${m.pattern}`, '--test-reporter=tap', testFile,
      ], { cwd: tmpRoot, encoding: 'utf8', timeout: 120000 });
      const durationMs = Date.now() - t0;
      fs.writeFileSync(targetPath, original, 'utf8');

      const cls = classifyRun(syn.status === 0, run);
      results.push({
        id: m.id,
        file: m.file,
        pattern: m.pattern,
        expectedAssertion: m.expectedAssertion,
        syntaxOk: syn.status === 0,
        durationMs,
        testsExecutedCount: cls.testsCount,
        failCount: cls.failCount,
        detected: cls.detected,
        detectionKind: cls.kind,
        assertionCode: cls.code ?? null,
        detectedBy: cls.notOk ?? cls.detail,
        detail: cls.detail,
      });
    }

    const detectedBehavioral = results.filter(r => r.detected && r.detectionKind === 'BEHAVIORAL').length;
    const report = {
      format: 'RL_SV_CONFIRMATORY_RECORD_SIZE_MUTATIONS_R1',
      runAt: new Date().toISOString(),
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
    const outPath = path.join(HERE, 'mutations.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runQualMutations();
  console.log(JSON.stringify({
    mutationsTotal: report.mutationsTotal,
    mutationsDetectedBehavioral: report.mutationsDetectedBehavioral,
    survivorsCount: report.survivorsCount,
    allDetectedBehavioral: report.allDetectedBehavioral,
    results: report.results.map(r => ({ id: r.id, kind: r.detectionKind, tests: r.testsExecutedCount, fail: r.failCount, detectedBy: r.detectedBy })),
  }, null, 2));
  if (!report.allDetectedBehavioral) process.exit(1);
}
