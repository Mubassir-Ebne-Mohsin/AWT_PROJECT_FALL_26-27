import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runReproR1Defects } from './repro-r1-defects.mjs';
import { runAdapterR11Mutations } from './mutation-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function verifyFrozen() {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
  let docBad = 0, srcBad = 0;
  for (const [, v] of Object.entries(manifest.frozenChecks)) {
    if (sha256File(path.join(ROOT, v.path)) !== v.sha256) docBad++;
  }
  for (const [f, h] of Object.entries(manifest.frozenP13Source)) {
    if (sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13', f)) !== h) srcBad++;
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
  const ok = docBad === 0 && srcBad === 0 && badPins === 0 && badTemplates === 0 && app.authorized === false && app.attemptsAuthorized === 0 && !fs.existsSync(path.join(execDir, 'runs')) && !fs.existsSync(path.join(execDir, 'attempts'));
  return { ok, frozenDocsTotal: Object.keys(manifest.frozenChecks).length, docBad, frozenR1P13FilesTotal: Object.keys(manifest.frozenP13Source).length, srcBad, pinsTotal: pkt.pinnedFiles.length, badPins, templatesCount: tplFiles.length, badTemplates, authorized: app.authorized, attemptsAuthorized: app.attemptsAuthorized };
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

const before = verifyFrozen();
if (!before.ok) throw new Error(`BEFORE_FROZEN_CHECK_FAILED:${JSON.stringify(before)}`);

const repro = runReproR1Defects();
if (!repro.allReproduced) throw new Error(`REPRO_R1_DEFECTS_INCOMPLETE:${JSON.stringify(repro)}`);

const testPath = path.join(HERE, 'adapter-r1.1.test.mjs');
const tapRun = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testPath], {
  cwd: ROOT, encoding: 'utf8', timeout: 180000,
});
const tapText = (tapRun.stdout || '').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(HERE, 'adapter-r1.1-tests.tap'), tapText, 'utf8');
const testsTotal = Number((tapText.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
const testsPass = Number((tapText.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
const testsFail = Number((tapText.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
const testsSkipped = Number((tapText.match(/^# skipped (\d+)$/m) || [])[1] ?? 0);
const testsDurMs = Number((tapText.match(/^# duration_ms ([0-9.]+)$/m) || [])[1] ?? 0);
if (tapRun.status !== 0 || testsPass !== 7 || testsFail !== 0 || testsSkipped !== 0) {
  throw new Error(`ADAPTER_R11_TESTS_FAILED:status=${tapRun.status}:pass=${testsPass}:fail=${testsFail}\n${tapText}`);
}

const mutations = runAdapterR11Mutations();
if (!mutations.allDetectedBehavioral) {
  throw new Error(`ADAPTER_R11_MUTATIONS_FAILED:${mutations.mutationsDetectedBehavioral}/${mutations.mutationsTotal}`);
}

const after = verifyFrozen();
if (!after.ok) throw new Error(`AFTER_FROZEN_CHECK_FAILED:${JSON.stringify(after)}`);
const preservation = verifyPreservation();

const candidateDir = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1');
const candidateHashes = Object.fromEntries(
  ['contract.mjs', 'planner.mjs', 'pooled-fit.mjs', 'evaluator.mjs', 'storage-store.mjs', 'runner.mjs', 'engine-adapter.mjs', 'confirmatory.test.mjs'].map(f => [
    f, sha256File(path.join(candidateDir, f)),
  ])
);

const evidence = {
  format: 'RL_SV_CONFIRMATORY_ADAPTER_VERIFICATION_R1_1',
  runAt: new Date().toISOString(),
  overallVerdict: 'PASS — SOURCE-ONLY ADAPTER R1.1 VERIFIED WITH SYNTHETIC TEST DOUBLES',
  liveProducerCompatibility: 'UNVERIFIED',
  realEngineInvoked: false,
  candidateHashes,
  reproSummary: repro,
  tests: { total: testsTotal, pass: testsPass, fail: testsFail, skipped: testsSkipped, durationMs: testsDurMs },
  mutations: {
    baselineTimeoutMs: mutations.baselineTimeoutMs,
    syntaxTimeoutMs: mutations.syntaxTimeoutMs,
    targetedTimeoutMs: mutations.targetedTimeoutMs,
    baselineDurationMs: mutations.baselineDurationMs,
    total: mutations.mutationsTotal,
    detectedBehavioral: mutations.mutationsDetectedBehavioral,
    survivors: mutations.survivorsCount,
    syntaxErrors: mutations.syntaxErrorCount,
    timeouts: mutations.timeoutCount,
    infraErrors: mutations.infraErrorCount,
    minTestsExecuted: mutations.minTestsExecuted,
    maxTestsExecuted: mutations.maxTestsExecuted,
    totalTestsExecuted: mutations.totalTestsExecuted,
    allDetectedBehavioral: mutations.allDetectedBehavioral,
  },
  artifacts: Object.fromEntries(
    ['baseline-manifest.json', 'repro-r1-defects.json', 'p13-r1.1-confirmatory.tap', 'adapter-r1.1-tests.tap', 'mutations.json', 'repro-r1-defects.mjs', 'adapter-r1.1.test.mjs', 'mutation-check.mjs', 'run-adapter-r1.1-verify.mjs'].map(f => [
      f, sha256File(path.join(HERE, f)),
    ])
  ),
  beforeFrozen: before,
  afterFrozen: after,
  preservation,
};
const evPath = path.join(HERE, 'verification.json');
fs.writeFileSync(evPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overallVerdict: evidence.overallVerdict,
  liveProducerCompatibility: evidence.liveProducerCompatibility,
  reproAllReproduced: repro.allReproduced,
  tests: evidence.tests,
  mutations: evidence.mutations,
  afterFrozenOk: after.ok,
  preservation,
  verificationSha256: sha256File(evPath),
}, null, 2));
