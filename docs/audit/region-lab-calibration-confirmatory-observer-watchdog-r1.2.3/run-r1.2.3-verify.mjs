import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VERDICT_PASS,
  VERIFIER_LIMITS,
  evaluateOverallVerdict,
  evaluateSuiteResult,
} from './verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R123_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3';
const R123_DIR = path.join(ROOT, R123_REL);
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function checkModuleIsolation() {
  const forbidden = [
    'service-variability-confirmatory-r1-p13-r1.2/',
    'service-variability-confirmatory-r1-p13-r1.2.1',
    'service-variability-confirmatory-r1-p13-r1.2.2',
    'observer-watchdog-r1.2/',
    'observer-watchdog-r1.2.1',
    'observer-watchdog-r1.2.2',
  ];
  const violations = [];
  const checkFiles = [
    ...fs.readdirSync(R123_DIR).filter(f => f.endsWith('.mjs')).map(f => path.join(R123_DIR, f)),
    ...fs.readdirSync(HERE)
      .filter(f => f.endsWith('.mjs') && f !== 'repro-r1.2.2-verifier-defects.mjs' && f !== 'run-r1.2.3-verify.mjs')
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

function verifyBaselines() {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
  const countBad = map => Object.entries(map).filter(([rel, h]) => {
    const fp = path.join(ROOT, rel);
    return !fs.existsSync(fp) || sha256File(fp) !== h;
  }).length;
  const r122CandBad = countBad(manifest.frozenR122Candidate);
  const r122AudBad = countBad(manifest.frozenR122Audit);
  const r121CandBad = countBad(manifest.frozenR121Candidate);
  const r121VerBad = countBad(manifest.frozenR121Verification);
  const r12Bad = countBad(manifest.frozenR12Candidate);
  const r11Bad = countBad(manifest.frozenR11Candidate);
  const p12Bad = countBad(manifest.frozenP12);

  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  const pkt = JSON.parse(fs.readFileSync(path.join(execDir, 'packet.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(execDir, 'approval.confirmatory.json'), 'utf8'));
  let badPins = 0;
  for (const pin of pkt.pinnedFiles) {
    if (sha256File(path.join(ROOT, pin.path)) !== pin.sha256) badPins++;
  }
  const tplFiles = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json'));
  let badTemplates = 0;
  for (const f of tplFiles) {
    const t = JSON.parse(fs.readFileSync(path.join(execDir, f), 'utf8'));
    if (t.templateOnly !== true || t.authorized !== false || t.ownerApproved !== false) badTemplates++;
  }
  const runsAbsent = !fs.existsSync(path.join(execDir, 'runs'));
  const attemptsAbsent = !fs.existsSync(path.join(execDir, 'attempts'));
  const ok =
    r122CandBad === 0 && r122AudBad === 0 &&
    r121CandBad === 0 && r121VerBad === 0 &&
    r12Bad === 0 && r11Bad === 0 && p12Bad === 0 &&
    badPins === 0 && badTemplates === 0 &&
    app.authorized === false && app.attemptsAuthorized === 0 &&
    runsAbsent && attemptsAbsent;
  return {
    ok, r122CandBad, r122AudBad, r121CandBad, r121VerBad, r12Bad, r11Bad, p12Bad,
    pinsTotal: pkt.pinnedFiles.length, badPins,
    templatesCount: tplFiles.length, badTemplates,
    authorized: app.authorized, attemptsAuthorized: app.attemptsAuthorized,
    runsAbsent, attemptsAbsent,
  };
}

function verifyPreservation() {
  const archiveDirs = [
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-initial',
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-v2',
    ...Array.from({ length: 11 }, (_, i) => `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p${i + 1}`),
    'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/archive-p13-r2-baseline',
  ];
  let totalFiles = 0, badArchives = 0;
  for (const rel of archiveDirs) {
    const dir = path.join(ROOT, rel);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const files = manifest.files ?? manifest.entries ?? [];
    for (const f of files) {
      const name = f.archivedFile ?? f.archived ?? f.archivedPath ?? f.path ?? f.file ?? f.name ?? f.relPath;
      const fp = path.join(dir, name);
      if (!fs.existsSync(fp) || sha256File(fp) !== f.sha256) badArchives++;
    }
    totalFiles += files.length;
  }
  const pres = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/preservation.json'), 'utf8'));
  let protectedBad = 0;
  for (const f of pres.files) {
    if (!fs.existsSync(path.join(ROOT, f.path)) || sha256File(path.join(ROOT, f.path)) !== f.sha256) protectedBad++;
  }
  const v6Path = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll';
  const v6Sha = fs.existsSync(v6Path) ? sha256File(v6Path) : null;
  const v9Packet = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json'), 'utf8'));
  let v9Bad = 0;
  for (const pin of v9Packet.pinnedFiles) {
    if (!fs.existsSync(path.join(ROOT, pin.path)) || sha256File(path.join(ROOT, pin.path)) !== pin.sha256) v9Bad++;
  }
  const followupRecordsCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(f => f.endsWith('.json')).length;
  const empSha = sha256File(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json'));
  const slot3Exists = fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json'));
  const vd = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=256', path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs')], { encoding: 'utf8', timeout: 60000 }));
  return {
    archivesTotal: archiveDirs.length, archivesFilesTotal: totalFiles, badArchives,
    protectedTotal: pres.files.length, protectedBad,
    v6Sha256: v6Sha, v6Matches: v6Sha === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
    v9PinsTotal: v9Packet.pinnedFiles.length, v9Bad,
    followupRecordsCount, empiricalAnalysisSha256: empSha,
    empiricalAnalysisMatches: empSha === '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d',
    attemptSlot3Absent: !slot3Exists,
    designVerifier: { designSha256: vd.designSha256, checksPassed: vd.checksPassed, invalidDesignsRejected: vd.invalidDesignsRejected },
  };
}

function runSuiteWithGate({ name, testPath, tapFile, expectedTests, timeoutMs, policyLimitMs }) {
  const args = [
    `--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`,
    '--test',
    '--test-isolation=none',
    `--test-concurrency=${VERIFIER_LIMITS.testConcurrency}`,
    '--test-reporter=tap',
    testPath,
  ];
  const t0 = process.hrtime.bigint();
  const proc = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  const parentElapsedMs = +(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(3);
  const tapText = (proc.stdout || '').replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(HERE, tapFile), tapText, 'utf8');
  const timedOut = proc.error?.code === 'ETIMEDOUT';
  return evaluateSuiteResult({
    name,
    tapText,
    exitCode: proc.status,
    signal: proc.signal,
    timedOut,
    errorCode: proc.error?.code ?? null,
    parentElapsedMs,
    expectedTests,
    maxTimeoutMs: timeoutMs,
    policyLimitMs,
  });
}

const hostReadiness = {
  timestamp: new Date().toISOString(),
  freeMiB: +(os.freemem() / 1048576).toFixed(1),
  totalMiB: +(os.totalmem() / 1048576).toFixed(1),
  logicalCpus: os.cpus().length,
};

console.log('[0/6] baseline & module isolation');
const before = verifyBaselines();
const moduleIsolation = checkModuleIsolation();

console.log('[1/6] syntax');
const srcFiles = fs.readdirSync(R123_DIR).filter(f => f.endsWith('.mjs')).sort();
const syntaxTargets = [
  ...srcFiles.map(f => path.join(R123_DIR, f)),
  path.join(HERE, 'verifier-gate.mjs'),
  path.join(HERE, 'fault-matrix.mjs'),
];
const syntaxFailures = [];
for (const fp of syntaxTargets) {
  const s = spawnSync(process.execPath, ['--check', fp], {
    encoding: 'utf8',
    timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs,
  });
  if (s.status !== 0) {
    syntaxFailures.push({ file: path.relative(ROOT, fp).replaceAll('\\', '/'), stderr: (s.stderr || '').slice(0, 400) });
  }
}
const syntaxOk = syntaxFailures.length === 0;

const reproJsonPath = path.join(HERE, 'repro-r1.2.2-verifier-defects.json');
if (!fs.existsSync(reproJsonPath)) {
  execFileSync(process.execPath, [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'repro-r1.2.2-verifier-defects.mjs')], {
    cwd: ROOT, stdio: 'inherit', timeout: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  });
}
const repro = JSON.parse(fs.readFileSync(reproJsonPath, 'utf8'));
const reproOk = repro.allReproduced === true;

console.log('[2/6] candidate-47 (180s gate)');
const candidateGate = runSuiteWithGate({
  name: 'candidate-47',
  testPath: path.join(R123_DIR, 'confirmatory.test.mjs'),
  tapFile: 'candidate-r1.2.3.tap',
  expectedTests: 47,
  timeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  policyLimitMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
});

console.log('[3/6] watchdog-24 (180s gate)');
const watchdogGate = runSuiteWithGate({
  name: 'watchdog-24',
  testPath: path.join(HERE, 'watchdog.test.mjs'),
  tapFile: 'watchdog-r1.2.3.tap',
  expectedTests: 24,
  timeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
  policyLimitMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
});

console.log('[4/6] mutations-42 (180s/30s/120s rules)');
let mutName = 'mutations.json';
if (fs.existsSync(path.join(HERE, mutName))) {
  let n = 2;
  while (fs.existsSync(path.join(HERE, `mutations-run${n}.json`))) n++;
  mutName = `mutations-run${n}.json`;
}
const mutRun = spawnSync(
  process.execPath,
  [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'mutation-check.mjs'), mutName],
  { cwd: ROOT, encoding: 'utf8', timeout: 1800000 }
);
let mutJson = null;
const mutPath = path.join(HERE, mutName);
if (fs.existsSync(mutPath)) {
  mutJson = JSON.parse(fs.readFileSync(mutPath, 'utf8'));
}
const mutKinds = {};
for (const r of mutJson?.results ?? []) mutKinds[r.kind] = (mutKinds[r.kind] || 0) + 1;
const expectedMutants = 42;
const mutationGate = {
  file: mutName,
  exitCode: mutRun.status,
  rules: mutJson?.rules ?? null,
  baselinePassed: mutJson?.baseline === true,
  baselineDurationMs: mutJson?.durationMs ?? null,
  total: mutJson?.results?.length ?? 0,
  detectedBehavioral: mutJson?.detected ?? 0,
  kinds: mutKinds,
  allDetectedBehavioral:
    mutRun.status === 0 &&
    mutJson?.detected === expectedMutants &&
    mutJson?.results?.length === expectedMutants &&
    mutKinds.BEHAVIORAL === expectedMutants,
};

console.log('[5/6] preservation & after-baseline');
const after = verifyBaselines();
const preservation = verifyPreservation();
const preservationOk =
  preservation.badArchives === 0 &&
  preservation.protectedBad === 0 &&
  preservation.v6Matches === true &&
  preservation.v9Bad === 0 &&
  preservation.followupRecordsCount === 912 &&
  preservation.empiricalAnalysisMatches === true &&
  preservation.attemptSlot3Absent === true &&
  preservation.designVerifier.checksPassed === 27 &&
  preservation.designVerifier.invalidDesignsRejected === 45;

const overallVerdict = evaluateOverallVerdict({
  beforeBaselineOk: before.ok,
  afterBaselineOk: after.ok,
  isolationOk: moduleIsolation.ok,
  syntaxOk,
  reproOk,
  candidateGate,
  watchdogGate,
  mutationGate,
  preservationOk,
});

console.log('[6/6] write verification.json');
const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
const candidateHashes = Object.fromEntries(srcFiles.map(f => [f, sha256File(path.join(R123_DIR, f))]));
const changedVsR122 = srcFiles.filter(f => candidateHashes[f] !== manifest.frozenR122Candidate[`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/${f}`]);
const audFiles = fs.readdirSync(HERE).filter(f => f !== 'verification.json').sort();
const auditArtifactHashes = Object.fromEntries(audFiles.map(f => [f, sha256File(path.join(HERE, f))]));

const evidence = {
  format: 'RL_SV_CONFIRMATORY_OBSERVER_WATCHDOG_VERIFICATION_R1_2_3',
  verifiedAt: new Date().toISOString(),
  overallVerdict,
  liveOsEnforcement: 'UNVERIFIED',
  liveProducerCompatibility: 'UNVERIFIED',
  realEngineInvoked: false,
  realProcessesSpawned: false,
  jobObjectsCreated: false,
  enforcedLimits: VERIFIER_LIMITS,
  hostReadiness,
  moduleIsolation,
  changedFilesVsR122: changedVsR122,
  syntaxChecks: { total: syntaxTargets.length, pass: syntaxTargets.length - syntaxFailures.length, fail: syntaxFailures.length, failures: syntaxFailures },
  reproSummary: repro,
  candidateTests: candidateGate,
  watchdogTests: watchdogGate,
  mutations: mutationGate,
  candidateHashes,
  auditArtifactHashes,
  beforeBaseline: before,
  afterBaseline: after,
  preservation,
};

const evPath = path.join(HERE, 'verification.json');
fs.writeFileSync(evPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overallVerdict,
  hostReadiness,
  moduleIsolationOk: moduleIsolation.ok,
  changedFilesVsR122: changedVsR122,
  candidateTests: candidateGate,
  watchdogTests: watchdogGate,
  mutations: mutationGate,
  beforeOk: before.ok,
  afterOk: after.ok,
  preservationOk,
  verificationSha256: sha256File(evPath),
}, null, 2));

if (overallVerdict !== VERDICT_PASS) {
  process.exit(1);
}
