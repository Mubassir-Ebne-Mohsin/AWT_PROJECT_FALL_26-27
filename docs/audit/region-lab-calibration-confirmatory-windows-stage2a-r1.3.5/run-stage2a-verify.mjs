// Stage 2A R1.3.5 (source-only) master verifier for isolated candidate R1.3.5 (Design R10 d84e6ad1...).
// Preserves frozen R1.3, R1.3.1, R1.3.2, R1.3.3, and R1.3.4 untouched. ZERO native builds/loads/processes/live calls.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERIFIER_LIMITS, evaluateSuiteResult } from './verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R135_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5';
const R135_DIR = path.join(ROOT, R135_REL);
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function checkModuleIsolation() {
  const forbidden = [
    'service-variability-confirmatory-r1-p13-r1.2/',
    'service-variability-confirmatory-r1-p13-r1.2.1',
    'service-variability-confirmatory-r1-p13-r1.2.2',
    'service-variability-confirmatory-r1-p13-r1.2.3',
    'service-variability-confirmatory-r1-p13-r1.3/',
    'service-variability-confirmatory-r1-p13-r1.3.1/',
    'service-variability-confirmatory-r1-p13-r1.3.2/',
    'service-variability-confirmatory-r1-p13-r1.3.3/',
    'service-variability-confirmatory-r1-p13-r1.3.4/',
    'observer-watchdog-r1.2/',
    'observer-watchdog-r1.2.1',
    'observer-watchdog-r1.2.2',
    'observer-watchdog-r1.2.3',
    'windows-stage2a-r1.3/',
    'windows-stage2a-r1.3.1/',
    'windows-stage2a-r1.3.2/',
    'windows-stage2a-r1.3.3/',
    'windows-stage2a-r1.3.4/',
  ];
  const violations = [];
  const checkFiles = [
    ...fs.readdirSync(R135_DIR).filter(f => f.endsWith('.mjs')).map(f => path.join(R135_DIR, f)),
    ...fs.readdirSync(HERE)
      .filter(f => f.endsWith('.mjs') && f !== 'run-stage2a-verify.mjs' && f !== 'repro-r1.3.4-blockers.mjs')
      .map(f => path.join(HERE, f)),
  ];
  for (const fp of checkFiles) {
    const src = fs.readFileSync(fp, 'utf8');
    for (const bad of forbidden) {
      if (src.includes(bad)) {
        violations.push({ file: path.relative(ROOT, fp).replaceAll('\\', '/'), forbidden: bad });
      }
    }
  }
  return { ok: violations.length === 0, checkedFiles: checkFiles.length, violations };
}

function verifyBaselinesAndPreservation() {
  const d10Path = path.join(ROOT, 'docs/audit/region-lab-calibration-windows-integration-design-r10/design.json');
  assert(sha256File(d10Path) === 'd84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b', 'DESIGN_R10_DRIFT');
  const d10 = JSON.parse(fs.readFileSync(d10Path, 'utf8'));
  for (const [k, entry] of Object.entries(d10.baselinePins)) {
    if (k === 'frozenP12' || /^designR[1-9]$/.test(k)) {
      for (const [pk, pe] of Object.entries(entry)) {
        assert(sha256File(path.join(ROOT, pe.path)) === pe.sha256, `PIN_DRIFT:${k}.${pk}`);
      }
    } else if (entry.path) {
      assert(sha256File(path.join(ROOT, entry.path)) === entry.sha256, `PIN_DRIFT:${k}`);
    } else if (entry.externalPath) {
      assert(sha256File(entry.externalPath) === entry.sha256, `PIN_DRIFT:${k}`);
    }
  }

  const r123Ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verification.json'), 'utf8'));
  for (const [f, h] of Object.entries(r123Ver.candidateHashes)) {
    assert(sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3', f)) === h, `R123_DRIFT:${f}`);
  }

  const r13VerPath = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3/verification.json');
  assert(sha256File(r13VerPath) === '56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0', 'R13_VERIFICATION_DRIFT');
  assert(sha256File(path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-WINDOWS-STAGE2A-R1.3.md')) === '80ec1034e2fdd6aa5ce973a2ae788730f3a40fbb9557e28577b5be098d5df074', 'R13_REPORT_DRIFT');
  const r13Ver = JSON.parse(fs.readFileSync(r13VerPath, 'utf8'));
  for (const [f, h] of Object.entries(r13Ver.candidateHashes)) {
    assert(sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3', f)) === h, `R13_DRIFT:${f}`);
  }

  const r131VerPath = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.1/verification.json');
  assert(sha256File(r131VerPath) === 'e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca', 'R131_VERIFICATION_DRIFT');
  assert(sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.1/verification-run1.json')) === '45b32c4f3fac325bc519452d230250315935e917cbb40e4fc9b0e5387cbf41ad', 'R131_RUN1_DRIFT');
  assert(sha256File(path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-WINDOWS-STAGE2A-R1.3.1.md')) === '0b02623ff011a0313bd39e8621d83a4593be72703c5812e138da47fd7a4bcce2', 'R131_REPORT_DRIFT');
  const r131Ver = JSON.parse(fs.readFileSync(r131VerPath, 'utf8'));
  for (const [f, h] of Object.entries(r131Ver.candidateHashes)) {
    assert(sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1', f)) === h, `R131_DRIFT:${f}`);
  }

  const r132VerPath = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.2/verification.json');
  assert(sha256File(r132VerPath) === '6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8', 'R132_VERIFICATION_DRIFT');
  assert(sha256File(path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-WINDOWS-STAGE2A-R1.3.2.md')) === '3dc1692cbbbad0ef1de1f6b9b212bf6856e59564bd18e6f46a1ac60c829a15a7', 'R132_REPORT_DRIFT');
  const r132Ver = JSON.parse(fs.readFileSync(r132VerPath, 'utf8'));
  for (const [f, h] of Object.entries(r132Ver.candidateHashes)) {
    assert(sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2', f)) === h, `R132_DRIFT:${f}`);
  }

  const r133VerPath = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.3/verification.json');
  assert(sha256File(r133VerPath) === 'e73574e1df1e44f389d894065420ab791663524fb59d83fc412cc397959c359b', 'R133_VERIFICATION_DRIFT');
  assert(sha256File(path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-WINDOWS-STAGE2A-R1.3.3.md')) === '9c1bbc8d6974a5545578a3abf51164b258ee2f8258d2ab4f60c39a2a03039b7e', 'R133_REPORT_DRIFT');
  const r133Ver = JSON.parse(fs.readFileSync(r133VerPath, 'utf8'));
  for (const [f, h] of Object.entries(r133Ver.candidateHashes)) {
    assert(sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3', f)) === h, `R133_DRIFT:${f}`);
  }

  const r134VerPath = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.4/verification.json');
  assert(sha256File(r134VerPath) === '9141e44fdb4d2087e6457f4fdac88c1a1f227306c65b1bf1bafc688f1c6d3a6d', 'R134_VERIFICATION_DRIFT');
  assert(sha256File(path.join(ROOT, 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-WINDOWS-STAGE2A-R1.3.4.md')) === '6df0580dfc92e9b66732d0a2246770496742ec8c0994c3c7a41831d9118b94dc', 'R134_REPORT_DRIFT');
  const r134Ver = JSON.parse(fs.readFileSync(r134VerPath, 'utf8'));
  for (const [f, h] of Object.entries(r134Ver.candidateHashes)) {
    assert(sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4', f)) === h, `R134_DRIFT:${f}`);
  }
  for (const [f, h] of Object.entries(r134Ver.auditArtifactHashes)) {
    assert(sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.4', f)) === h, `R134_AUDIT_DRIFT:${f}`);
  }

  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  const pkt = JSON.parse(fs.readFileSync(path.join(execDir, 'packet.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(execDir, 'approval.confirmatory.json'), 'utf8'));
  assert(pkt.pinnedFiles.length === 37, 'P12_PIN_COUNT');
  for (const pin of pkt.pinnedFiles) assert(sha256File(path.join(ROOT, pin.path)) === pin.sha256, `P12_PIN_DRIFT:${pin.path}`);
  const tpls = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json'));
  assert(tpls.length === 6, 'P12_TEMPLATE_COUNT');
  for (const f of tpls) {
    const t = JSON.parse(fs.readFileSync(path.join(execDir, f), 'utf8'));
    assert(t.templateOnly === true && t.authorized === false && t.ownerApproved === false, `P12_TEMPLATE_ACTIVE:${f}`);
  }
  assert(app.authorized === false && app.attemptsAuthorized === 0 && !fs.existsSync(path.join(execDir, 'runs')) && !fs.existsSync(path.join(execDir, 'attempts')), 'P12_STATE_INVALID');

  const archiveDirs = [
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-initial',
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-v2',
    ...Array.from({ length: 11 }, (_, i) => `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p${i + 1}`),
    'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/archive-p13-r2-baseline',
  ];
  let totalArchiveFiles = 0;
  for (const rel of archiveDirs) {
    const dir = path.join(ROOT, rel);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const files = m.files ?? m.entries ?? [];
    for (const f of files) {
      const name = f.archivedFile ?? f.archived ?? f.archivedPath ?? f.path ?? f.file ?? f.name ?? f.relPath;
      assert(sha256File(path.join(dir, name)) === f.sha256, `ARCHIVE_DRIFT:${rel}:${name}`);
    }
    totalArchiveFiles += files.length;
  }
  assert(archiveDirs.length === 14 && totalArchiveFiles === 365, 'ARCHIVE_COUNT');

  const pres = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/preservation.json'), 'utf8'));
  assert(pres.files.length === 599, 'PROTECTED_COUNT');
  for (const f of pres.files) assert(sha256File(path.join(ROOT, f.path)) === f.sha256, `PROTECTED_DRIFT:${f.path}`);

  const v9 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json'), 'utf8'));
  assert(v9.pinnedFiles.length === 21, 'V9_PIN_COUNT');
  for (const p of v9.pinnedFiles) assert(sha256File(path.join(ROOT, p.path)) === p.sha256, `V9_PIN_DRIFT:${p.path}`);

  const recCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(f => f.endsWith('.json')).length;
  assert(recCount === 912 && sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json')) === '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d' && !fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json')), 'STAGE_DRIFT');

  const vd = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=256', path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs')], { encoding: 'utf8', timeout: 60000 }));
  assert(vd.checksPassed === 27 && vd.invalidDesignsRejected === 45, 'CONF_DESIGN_VERIFIER_DRIFT');

  return {
    ok: true,
    designR10Verified: true,
    r123CandidateVerified: true,
    r13CandidateVerified: true,
    r131CandidateVerified: true,
    r132CandidateVerified: true,
    r133CandidateVerified: true,
    r134CandidateVerified: true,
    r134AuditArtifactsVerified: Object.keys(r134Ver.auditArtifactHashes).length,
    p12Pins: 37,
    p12TemplatesInactive: 6,
    archivesTotal: 14,
    archivesFilesTotal: totalArchiveFiles,
    protectedTotal: 599,
    v9Pins: 21,
    followupRecords: recCount,
    designVerifier: { checksPassed: vd.checksPassed, invalidDesignsRejected: vd.invalidDesignsRejected },
  };
}

function runSuiteWithGate({ name, testPath, tapFile, expectedTests, timeoutMs }) {
  const args = [
    `--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`,
    '--test',
    '--test-isolation=none',
    `--test-concurrency=${VERIFIER_LIMITS.testConcurrency}`,
    '--test-reporter=tap',
    testPath,
  ];
  const t0 = process.hrtime.bigint();
  const proc = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs });
  const parentElapsedMs = +(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(3);
  const tapText = (proc.stdout || '').replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(HERE, tapFile), tapText, 'utf8');
  return evaluateSuiteResult({
    name,
    tapText,
    exitCode: proc.status,
    signal: proc.signal,
    timedOut: proc.error?.code === 'ETIMEDOUT',
    errorCode: proc.error?.code ?? null,
    parentElapsedMs,
    expectedTests,
    maxTimeoutMs: timeoutMs,
    policyLimitMs: timeoutMs,
  });
}

const hostReadiness = {
  timestamp: new Date().toISOString(),
  freeMiB: +(os.freemem() / 1048576).toFixed(1),
  totalMiB: +(os.totalmem() / 1048576).toFixed(1),
  logicalCpus: os.cpus().length,
};

console.log('[0/7] module isolation & before-baseline (incl. frozen R1.3..R1.3.4)');
const isolation = checkModuleIsolation();
assert(isolation.ok, `ISOLATION_VIOLATIONS:${JSON.stringify(isolation.violations)}`);
const before = verifyBaselinesAndPreservation();

console.log('[1/7] verify repro-r1.3.4-blockers.json (read-only against untouched R1.3.4)');
const reproRun = spawnSync(process.execPath, [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'repro-r1.3.4-blockers.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
assert(reproRun.error == null && reproRun.status === 0, `REPRO_FAILED:${reproRun.status}\n${reproRun.stdout}\n${reproRun.stderr}`);
const reproJson = JSON.parse(fs.readFileSync(path.join(HERE, 'repro-r1.3.4-blockers.json'), 'utf8'));
assert(reproJson.allReproduced === true, 'REPRO_NOT_ALL_TRUE');

console.log('[2/7] syntax checks (30 s)');
const mjsTargets = [
  ...fs.readdirSync(R135_DIR).filter(f => f.endsWith('.mjs')).map(f => path.join(R135_DIR, f)),
  ...fs.readdirSync(HERE).filter(f => f.endsWith('.mjs')).map(f => path.join(HERE, f)),
];
for (const fp of mjsTargets) {
  const s = spawnSync(process.execPath, ['--check', fp], { encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs });
  assert(s.status === 0, `SYNTAX_ERROR:${fp}:${s.stderr}`);
}

console.log('[3/7] confirmatory-47 (180 s)');
const confGate = runSuiteWithGate({
  name: 'confirmatory-47',
  testPath: path.join(R135_DIR, 'confirmatory.test.mjs'),
  tapFile: 'confirmatory-r1.3.5.tap',
  expectedTests: 47,
  timeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
});

console.log('[4/7] watchdog-24 (180 s)');
const wdGate = runSuiteWithGate({
  name: 'watchdog-24',
  testPath: path.join(HERE, 'watchdog.test.mjs'),
  tapFile: 'watchdog-r1.3.5.tap',
  expectedTests: 24,
  timeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
});

console.log('[5/7] stage2a-24 (180 s)');
const s2aGate = runSuiteWithGate({
  name: 'stage2a-24',
  testPath: path.join(HERE, 'stage2a-windows-integration.test.mjs'),
  tapFile: 'stage2a-r1.3.5.tap',
  expectedTests: 24,
  timeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
});

console.log('[6/7] mutations-64 (180/30/120 s)');
const mutRun = spawnSync(process.execPath, [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'mutation-check-stage2a.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 1200000 });
assert(mutRun.error == null && mutRun.status === 0, `MUTATION_CHECK_FAILED:${mutRun.status}\n${mutRun.stdout}\n${mutRun.stderr}`);
const mutJson = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations-stage2a.json'), 'utf8'));
assert(mutJson.totalMutations === 64 && mutJson.behavioralDetected === 64 && mutJson.survivors === 0 && mutJson.syntaxErrors === 0 && mutJson.timeouts === 0, 'MUTATIONS_INVALID');

console.log('[7/7] after-baseline & write verification.json');
const after = verifyBaselinesAndPreservation();

const candidateFiles = [
  ...fs.readdirSync(R135_DIR).filter(f => f.endsWith('.mjs')).sort(),
  ...fs.readdirSync(path.join(R135_DIR, 'native')).filter(f => f.endsWith('.cs')).sort().map(f => `native/${f}`),
];
const candidateHashes = Object.fromEntries(candidateFiles.map(f => [f, sha256File(path.join(R135_DIR, f))]));
const auditFiles = fs.readdirSync(HERE).filter(f => f !== 'verification.json').sort();
const auditArtifactHashes = Object.fromEntries(auditFiles.map(f => [f, sha256File(path.join(HERE, f))]));

const allSuitesPass = confGate.ok === true && wdGate.ok === true && s2aGate.ok === true;
const overallVerdict = allSuitesPass && mutJson.behavioralDetected === 64 && reproJson.allReproduced && isolation.ok && before.ok && after.ok
  ? 'PASS_STAGE2A_R1_3_5_SOURCE_ONLY_INACTIVE'
  : 'FAIL_STAGE2A_R1_3_5';

const verification = {
  format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_VERIFICATION_R1_3_5',
  verifiedAt: new Date().toISOString(),
  designR10Sha256: 'd84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b',
  frozenR13VerificationSha256: '56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0',
  frozenR131VerificationSha256: 'e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca',
  frozenR132VerificationSha256: '6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8',
  frozenR133VerificationSha256: 'e73574e1df1e44f389d894065420ab791663524fb59d83fc412cc397959c359b',
  frozenR134VerificationSha256: '9141e44fdb4d2087e6457f4fdac88c1a1f227306c65b1bf1bafc688f1c6d3a6d',
  overallVerdict,
  liveOsEnforcement: 'UNVERIFIED',
  liveProducerCompatibility: 'UNVERIFIED',
  nativeCompiled: false,
  nativeLoaded: false,
  realProcessesSpawned: false,
  jobObjectsCreated: false,
  liveEngineInvoked: false,
  physicalExecutionAuthorized: false,
  attemptsAuthorized: 0,
  qualificationAttempts: {
    v6BrokerAttemptUsed: false,
    v6BrokerAttemptsRemaining: 1,
    pinHelperAttemptUsed: false,
    pinHelperAttemptsRemaining: 1,
    automaticRetry: false,
  },
  reproSummary: {
    file: 'repro-r1.3.4-blockers.json',
    allReproduced: reproJson.allReproduced,
    findingKeys: Object.keys(reproJson.findings),
  },
  enforcedLimits: VERIFIER_LIMITS,
  hostReadiness,
  moduleIsolation: isolation,
  syntaxChecks: { total: mjsTargets.length, pass: mjsTargets.length, fail: 0 },
  suites: { confirmatory47: confGate, watchdog24: wdGate, stage2a24: s2aGate },
  mutations: {
    file: 'mutations-stage2a.json',
    baselineDurationMs: mutJson.baselineDurationMs,
    total: mutJson.totalMutations,
    behavioralDetected: mutJson.behavioralDetected,
    survivors: mutJson.survivors,
    syntaxErrors: mutJson.syntaxErrors,
    timeouts: mutJson.timeouts,
  },
  candidateHashes,
  auditArtifactHashes,
  beforeBaseline: before,
  afterBaseline: after,
};

const evPath = path.join(HERE, 'verification.json');
fs.writeFileSync(evPath, JSON.stringify(verification, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overallVerdict,
  hostReadiness,
  reproSummary: verification.reproSummary,
  confirmatory47: { ok: confGate.ok, parentElapsedMs: confGate.parentElapsedMs, pass: confGate.pass },
  watchdog24: { ok: wdGate.ok, parentElapsedMs: wdGate.parentElapsedMs, pass: wdGate.pass },
  stage2a24: { ok: s2aGate.ok, parentElapsedMs: s2aGate.parentElapsedMs, pass: s2aGate.pass },
  mutations: verification.mutations,
  qualificationAttempts: verification.qualificationAttempts,
  verificationSha256: sha256File(evPath),
}, null, 2));

if (overallVerdict !== 'PASS_STAGE2A_R1_3_5_SOURCE_ONLY_INACTIVE') process.exit(1);
