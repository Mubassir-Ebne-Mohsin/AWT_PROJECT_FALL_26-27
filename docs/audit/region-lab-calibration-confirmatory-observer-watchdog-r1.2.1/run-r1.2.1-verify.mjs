import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R121_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1';
const R121_DIR = path.join(ROOT, R121_REL);
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function verifyBaselines() {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
  let r12Bad = 0, r12VerBad = 0, r11Bad = 0, p12Bad = 0;
  for (const [rel, h] of Object.entries(manifest.frozenR12Candidate)) {
    if (sha256File(path.join(ROOT, rel)) !== h) r12Bad++;
  }
  for (const [rel, h] of Object.entries(manifest.frozenR12Verification)) {
    if (sha256File(path.join(ROOT, rel)) !== h) r12VerBad++;
  }
  for (const [rel, h] of Object.entries(manifest.frozenR11Candidate)) {
    if (sha256File(path.join(ROOT, rel)) !== h) r11Bad++;
  }
  for (const [rel, h] of Object.entries(manifest.frozenP12)) {
    if (sha256File(path.join(ROOT, rel)) !== h) p12Bad++;
  }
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
    r12Bad === 0 && r12VerBad === 0 && r11Bad === 0 && p12Bad === 0 &&
    badPins === 0 && badTemplates === 0 &&
    app.authorized === false && app.attemptsAuthorized === 0 &&
    runsAbsent && attemptsAbsent;
  return { ok, r12Bad, r12VerBad, r11Bad, p12Bad, pinsTotal: pkt.pinnedFiles.length, badPins, templatesCount: tplFiles.length, badTemplates, authorized: app.authorized, attemptsAuthorized: app.attemptsAuthorized, runsAbsent, attemptsAbsent };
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

function parseTap(text) {
  return {
    total: Number((text.match(/^# tests (\d+)$/m) || [])[1] ?? 0),
    pass: Number((text.match(/^# pass (\d+)$/m) || [])[1] ?? 0),
    fail: Number((text.match(/^# fail (\d+)$/m) || [])[1] ?? 0),
    skipped: Number((text.match(/^# skipped (\d+)$/m) || [])[1] ?? 0),
    durationMs: Number((text.match(/^# duration_ms ([0-9.]+)$/m) || [])[1] ?? 0),
  };
}

const before = verifyBaselines();
if (!before.ok) throw new Error('BEFORE_BASELINE_FAILED:' + JSON.stringify(before));
const hostFreeMiBAtVerify = +(os.freemem() / 1048576).toFixed(1);

// Syntax check all 10 .mjs files in R1.2.1
console.log('[1/5] syntax');
const srcFiles = fs.readdirSync(R121_DIR).filter(f => f.endsWith('.mjs')).sort();
for (const f of srcFiles) {
  const s = spawnSync(process.execPath, ['--check', path.join(R121_DIR, f)], { encoding: 'utf8', timeout: 30000 });
  if (s.status !== 0) throw new Error(`SYNTAX_FAIL:${f}:${s.stderr}`);
}

// Verify repro-r1.2-findings.json exists & allReproduced=true (run if missing)
const reproJsonPath = path.join(HERE, 'repro-r1.2-findings.json');
if (!fs.existsSync(reproJsonPath)) {
  execFileSync(process.execPath, ['--max-old-space-size=256', path.join(HERE, 'repro-r1.2-findings.mjs')], { cwd: ROOT, stdio: 'inherit', timeout: 180000 });
}
const repro = JSON.parse(fs.readFileSync(reproJsonPath, 'utf8'));
if (!repro.allReproduced) throw new Error('REPRO_R1_2_INCOMPLETE:' + JSON.stringify(repro));

// Run inherited 47-test confirmatory suite on R1.2.1
console.log('[2/5] candidate-47');
const candRun = spawnSync(
  process.execPath,
  ['--max-old-space-size=256', '--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', path.join(R121_DIR, 'confirmatory.test.mjs')],
  { cwd: ROOT, encoding: 'utf8', timeout: 360000 }
);
const candTap = (candRun.stdout || '').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(HERE, 'candidate-r1.2.1.tap'), candTap, 'utf8');
const candStats = parseTap(candTap);
if (candRun.status !== 0 || candStats.total !== 47 || candStats.pass !== 47 || candStats.fail !== 0 || candStats.skipped !== 0) {
  throw new Error('CANDIDATE_TESTS_FAILED:' + JSON.stringify({ status: candRun.status, ...candStats }) + '\n' + candTap.slice(-1500));
}

// Run 19-test watchdog suite on R1.2.1
console.log('[3/5] watchdog-19');
const wdRun = spawnSync(
  process.execPath,
  ['--max-old-space-size=256', '--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', path.join(HERE, 'watchdog.test.mjs')],
  { cwd: ROOT, encoding: 'utf8', timeout: 180000 }
);
const wdTap = (wdRun.stdout || '').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(HERE, 'watchdog-r1.2.1.tap'), wdTap, 'utf8');
const wdStats = parseTap(wdTap);
if (wdRun.status !== 0 || wdStats.total !== 19 || wdStats.pass !== 19 || wdStats.fail !== 0 || wdStats.skipped !== 0) {
  throw new Error('WATCHDOG_TESTS_FAILED:' + JSON.stringify({ status: wdRun.status, ...wdStats }) + '\n' + wdTap.slice(-1500));
}

// Run 31-mutant suite on R1.2.1 (write to mutations.json, or next run if already exists)
console.log('[4/5] mutations-31');
let mutName = 'mutations.json';
if (fs.existsSync(path.join(HERE, mutName))) {
  let n = 2;
  while (fs.existsSync(path.join(HERE, `mutations-run${n}.json`))) n++;
  mutName = `mutations-run${n}.json`;
}
const mutRun = spawnSync(
  process.execPath,
  ['--max-old-space-size=256', path.join(HERE, 'mutation-check.mjs'), mutName],
  { cwd: ROOT, encoding: 'utf8', timeout: 1800000 }
);
if (mutRun.status !== 0) {
  throw new Error(`MUTATIONS_FAILED:status=${mutRun.status}:${(mutRun.stderr || mutRun.stdout || '').slice(-800)}`);
}
const mutJson = JSON.parse(fs.readFileSync(path.join(HERE, mutName), 'utf8'));
const mutKinds = {};
for (const r of mutJson.results) mutKinds[r.kind] = (mutKinds[r.kind] || 0) + 1;
if (mutJson.detected !== 31 || mutJson.results.length !== 31) {
  throw new Error(`MUTATIONS_COUNT_MISMATCH:${mutJson.detected}/${mutJson.results.length}`);
}

console.log('[5/5] preservation');
const after = verifyBaselines();
if (!after.ok) throw new Error('AFTER_BASELINE_FAILED:' + JSON.stringify(after));
const preservation = verifyPreservation();

const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
const candidateHashes = Object.fromEntries(srcFiles.map(f => [f, sha256File(path.join(R121_DIR, f))]));
const changedVsR12 = srcFiles.filter(f => candidateHashes[f] !== manifest.frozenR12Candidate[`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/${f}`]);

const audFiles = fs.readdirSync(HERE).filter(f => f !== 'verification.json').sort();
const auditArtifactHashes = Object.fromEntries(audFiles.map(f => [f, sha256File(path.join(HERE, f))]));

const evidence = {
  format: 'RL_SV_CONFIRMATORY_OBSERVER_WATCHDOG_VERIFICATION_R1_2_1',
  verifiedAt: new Date().toISOString(),
  overallVerdict: 'PASS — SOURCE-ONLY R1.2.1 WATCHDOG & PHYSICAL CLOCK HARDENING VERIFIED WITH SYNTHETIC DOUBLES',
  liveOsEnforcement: 'UNVERIFIED',
  liveProducerCompatibility: 'UNVERIFIED',
  realEngineInvoked: false,
  realProcessesSpawned: false,
  jobObjectsCreated: false,
  changedFilesVsR12: changedVsR12,
  syntaxChecks: { total: srcFiles.length, pass: srcFiles.length, fail: 0 },
  hostFreeMiBAtVerify,
  reproSummary: repro,
  candidateTests: { ...candStats, within180s: candStats.durationMs <= 180000, runnerTimeoutMs: 360000 },
  watchdogTests: wdStats,
  mutations: {
    file: mutName,
    rules: mutJson.rules,
    baselinePassed: mutJson.baseline,
    baselineDurationMs: mutJson.durationMs,
    total: mutJson.results.length,
    detectedBehavioral: mutJson.detected,
    kinds: mutKinds,
    allDetectedBehavioral: mutJson.detected === 31 && mutKinds.BEHAVIORAL === 31,
  },
  candidateHashes,
  auditArtifactHashes,
  beforeBaseline: before,
  afterBaseline: after,
  preservation,
};

const evPath = path.join(HERE, 'verification.json');
fs.writeFileSync(evPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overallVerdict: evidence.overallVerdict,
  changedFilesVsR12: evidence.changedFilesVsR12,
  candidateTests: evidence.candidateTests,
  watchdogTests: evidence.watchdogTests,
  mutations: evidence.mutations,
  beforeOk: before.ok,
  afterOk: after.ok,
  preservationOk: preservation.badArchives === 0 && preservation.protectedBad === 0 && preservation.v6Matches && preservation.v9Bad === 0 && preservation.empiricalAnalysisMatches && preservation.attemptSlot3Absent,
  verificationSha256: sha256File(evPath),
}, null, 2));
