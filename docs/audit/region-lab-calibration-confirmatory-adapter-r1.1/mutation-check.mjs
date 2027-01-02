import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

// Preserved original limits (NOT raised)
export const BASELINE_TIMEOUT_MS = 180000;
export const SYNTAX_TIMEOUT_MS = 30000;
export const TARGETED_TIMEOUT_MS = 120000;

const MUTATIONS = [
  // R1's 12 mutations against isolated R1.1 candidate
  { id: 'AM_01_ALLOW_DIAG_SEED_ON_ABLATION', file: 'engine-adapter.mjs', pattern: '^1\\.', find: '  } else if (!isPrimarySeed) {', replace: '  } else if (false) {', expected: '1x/2x diagnostic seed rejected' },
  { id: 'AM_02_ALLOW_UNREGISTERED_SEED_ON_4X', file: 'engine-adapter.mjs', pattern: '^1\\.', find: '    if (!PANEL_15_SEED_SET.has(entry.seed)) {', replace: '    if (false) {', expected: 'unregistered seed on fit-4x-pooled rejected' },
  { id: 'AM_03_ANCHOR_RATE_TO_PROFILE_INSTEAD_OF_4X', file: 'engine-adapter.mjs', pattern: '^1\\.', find: '  const baselineRps = (Number(role.rho) * 1000) / anchorFit.totalMeanMs;', replace: '  const baselineRps = (Number(role.rho) * 1000) / checkedProfileFit.totalMeanMs;', expected: '1x/2x arrival rate stays anchored to fit-4x-pooled' },
  { id: 'AM_04_SKIP_FIT_HASH_CHECK', file: 'engine-adapter.mjs', pattern: '^1\\.', find: "  if (typeof fitHash !== 'string' || !HEX64_RE.test(fitHash) || hash(body) !== fitHash) {", replace: "  if (false) {", expected: 'tampered fitHash rejected' },
  { id: 'AM_05_NON_CANONICAL_INPUT_HASH', file: 'engine-adapter.mjs', pattern: '^2\\.', find: '  return hash(adaptedInput);', replace: '  return hash(JSON.stringify(adaptedInput));', expected: 'canonical inputHash key-order invariant' },
  { id: 'AM_06_COERCE_NULL_P95_TO_ZERO', file: 'engine-adapter.mjs', pattern: '^3\\.', find: '  const extracted = metricsFromRaw(raw, measurementMs);', replace: '  const extracted = { ...metricsFromRaw(raw, measurementMs), p95Ms: metricsFromRaw(raw, measurementMs).p95Ms ?? 0 };', expected: 'null p95Ms must fail closed, never substitute 0' },
  { id: 'AM_07_SKIP_PRE_BINDING_VERIFY', file: 'engine-adapter.mjs', pattern: '^4\\.', find: '      binding.verify();\n\n      const profileKey =', replace: '      // mutation: skipped pre-check\n\n      const profileKey =', expected: 'pre-run binding.verify() enforced' },
  { id: 'AM_08_SKIP_POST_BINDING_VERIFY', file: 'engine-adapter.mjs', pattern: '^4\\.', find: '        try {\n          binding.verify();\n        } catch (verifyErr) {', replace: '        try {\n          // mutation: skipped final verify\n        } catch (verifyErr) {', expected: 'post-run binding.verify() enforced' },
  { id: 'AM_09_SKIP_EVENT_LIMIT_GATE', file: 'engine-adapter.mjs', pattern: '^4\\.', find: '      if (!estimate || !Number.isFinite(estimate.estimatedEvents) || estimate.estimatedEvents > maxEngineEvents) {', replace: '      if (false) {', expected: 'event limit rejects before simulateRegionalV2' },
  { id: 'AM_10_SKIP_WALL_DEADLINE_CHECK', file: 'engine-adapter.mjs', pattern: '^4\\.', find: '      if (!Number.isFinite(wallMs) || wallMs < 0 || wallMs > maxEngineWallMs) {', replace: '      if (false) {', expected: 'wall deadline and backward clock rejected' },
  { id: 'AM_11_SKIP_RESULT_BYTE_CAP', file: 'engine-adapter.mjs', pattern: '^4\\.', find: '          if (rawBytes > maxResultBytes) {', replace: '          if (false) {', expected: 'raw result > 2 MiB rejected' },
  { id: 'AM_12_DROP_FOUNDATION_DEADLINE_MAP', file: 'engine-adapter.mjs', pattern: '^4\\.', find: "  DEADLINE_EXCEEDED: 'ENGINE_WALL_EXCEEDED',", replace: "  DEADLINE_EXCEEDED: 'ENGINE_ERROR',", expected: 'DEADLINE_EXCEEDED maps to ENGINE_WALL_EXCEEDED' },
  // New R1.1 mutations (AM_13–AM_20)
  { id: 'AM_13_ALLOW_POOLED_KEY_OVERRIDE_IN_ABLATION', file: 'runner.mjs', pattern: '^6\\.', find: '      if (POOLED_FIT_KEYS.has(k)) {\n        throw new Error(`ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN:${k}`);\n      }', replace: '      // mutation: allowed pooled-key override', expected: 'ablationFitHashes cannot override fit-4x-pooled' },
  { id: 'AM_14_SKIP_PREFLIGHT_ADAPTER_FIT_MISMATCH', file: 'runner.mjs', pattern: '^6\\.', find: '          check(adapterHash === runnerHash, `PREFLIGHT_ADAPTER_FIT_MISMATCH:${key}`);', replace: '          // mutation: skipped preflight adapter fit mismatch check', expected: 'preflight rejects adapter/runner fit mismatch before attempt' },
  { id: 'AM_15_SKIP_DISPATCH_PROFILE_FIT_MATCH', file: 'engine-adapter.mjs', pattern: '^6\\.', find: '          dispatchFitBinding.expectedProfileFitHash !== profileFit.fitHash ||', replace: '          false ||', expected: 'per-dispatch profile fit mismatch rejected before engine call' },
  { id: 'AM_16_SKIP_DISPATCH_ANCHOR_FIT_MATCH', file: 'engine-adapter.mjs', pattern: '^6\\.', find: '          dispatchFitBinding.expectedRateAnchorFitHash !== rateAnchorFit4x.fitHash', replace: '          false', expected: 'per-dispatch rate-anchor fit mismatch rejected before engine call' },
  { id: 'AM_17_SKIP_FINAL_VERIFY_ON_ERROR_EXIT', file: 'engine-adapter.mjs', pattern: '^7\\.', find: '      if (engineEntered) {', replace: "      if (engineEntered && pendingOutcome?.status === 'SUCCESS') {", expected: 'final binding.verify() runs on every engine exit including errors' },
  { id: 'AM_18_SUCCESS_PRECEDENCE_OVER_FINAL_VERIFY_FAIL', file: 'engine-adapter.mjs', pattern: '^7\\.', find: '          pendingOutcome = freeze({ status: \'ERROR\', errorCode: mapConfirmatoryAdapterErrorCode(verifyErr) });', replace: '          if (pendingOutcome?.status !== \'SUCCESS\') pendingOutcome = freeze({ status: \'ERROR\', errorCode: mapConfirmatoryAdapterErrorCode(verifyErr) });', expected: 'final binding.verify() failure overrides SUCCESS' },
  { id: 'AM_19_ALLOW_ABOVE_CEILING_LIMIT_OVERRIDE', file: 'engine-adapter.mjs', pattern: '^7\\.', find: '      value <= ceiling,', replace: '      true,', expected: 'above-ceiling limit override rejected' },
  { id: 'AM_20_ALLOW_NONFINITE_NEGATIVE_LIMIT_OVERRIDE', file: 'engine-adapter.mjs', pattern: '^7\\.', find: '      Number.isFinite(value) &&\n      Number.isSafeInteger(value) &&\n      value >= 1 &&', replace: '      true &&', expected: 'nonfinite, negative, zero, and fractional limit overrides rejected' },
];

function copyIsolatedWorkspace(tmpRoot) {
  const pilotsDst = path.join(tmpRoot, 'calibration/region-lab/pilots');
  const pilotsSrc = path.join(ROOT, 'calibration/region-lab/pilots');
  fs.mkdirSync(pilotsDst, { recursive: true });
  for (const name of [
    'service-variability-confirmatory-r1-p13-r1.1',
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
  const adpDst = path.join(tmpRoot, 'docs/audit/region-lab-calibration-confirmatory-adapter-r1.1');
  fs.mkdirSync(adpDst, { recursive: true });
  fs.copyFileSync(path.join(HERE, 'adapter-r1.1.test.mjs'), path.join(adpDst, 'adapter-r1.1.test.mjs'));
  return { srcDir: path.join(pilotsDst, 'service-variability-confirmatory-r1-p13-r1.1'), testFile: path.join(adpDst, 'adapter-r1.1.test.mjs') };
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

export function runAdapterR11Mutations() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r11-mut-'));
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
      format: 'RL_SV_CONFIRMATORY_ADAPTER_MUTATIONS_R1_1',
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
  const report = runAdapterR11Mutations();
  console.log(JSON.stringify({ baselineDurationMs: report.baselineDurationMs, mutationsTotal: report.mutationsTotal, mutationsDetectedBehavioral: report.mutationsDetectedBehavioral, allDetectedBehavioral: report.allDetectedBehavioral }, null, 2));
  if (!report.allDetectedBehavioral) process.exit(1);
}
