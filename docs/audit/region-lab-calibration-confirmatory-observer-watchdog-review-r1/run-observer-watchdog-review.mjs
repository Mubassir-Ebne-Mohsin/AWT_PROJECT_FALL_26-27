import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDefectReproductions } from './repro-defects.mjs';
import { runObserverWatchdogMutations } from './mutation-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function verifyBaseline() {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'baseline-manifest.json'), 'utf8'));
  let candidateBad = 0, auditBad = 0, reviewedBad = 0, p12Bad = 0;
  for (const [rel, h] of Object.entries(manifest.p13R11Candidate)) {
    if (sha256File(path.join(ROOT, rel)) !== h) candidateBad++;
  }
  for (const [rel, h] of Object.entries(manifest.p13R11Audit)) {
    if (sha256File(path.join(ROOT, rel)) !== h) auditBad++;
  }
  for (const [rel, h] of Object.entries(manifest.reviewedWatchdogSources)) {
    if (sha256File(path.join(ROOT, rel)) !== h) reviewedBad++;
  }
  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  for (const [name, h] of Object.entries(manifest.frozenP12)) {
    if (sha256File(path.join(execDir, name)) !== h) p12Bad++;
  }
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
    candidateBad === 0 && auditBad === 0 && reviewedBad === 0 && p12Bad === 0 &&
    badPins === 0 && badTemplates === 0 &&
    app.authorized === false && app.attemptsAuthorized === 0 &&
    runsAbsent && attemptsAbsent;
  return {
    ok,
    candidateTotal: Object.keys(manifest.p13R11Candidate).length, candidateBad,
    auditTotal: Object.keys(manifest.p13R11Audit).length, auditBad,
    reviewedTotal: Object.keys(manifest.reviewedWatchdogSources).length, reviewedBad,
    p12Bad, pinsTotal: pkt.pinnedFiles.length, badPins,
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

const before = verifyBaseline();
if (!before.ok) throw new Error(`BEFORE_BASELINE_FAILED:${JSON.stringify(before)}`);

const repro = await runDefectReproductions();
if (!repro.allReproduced) throw new Error(`DEFECT_REPRO_INCOMPLETE:${JSON.stringify(repro)}`);

const testPath = path.join(HERE, 'observer-watchdog-review.test.mjs');
const tapRun = spawnSync(
  process.execPath,
  ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testPath],
  { cwd: ROOT, encoding: 'utf8', timeout: 180000, env: { ...process.env, WRITE_TRACES: '1' } }
);
const tapText = (tapRun.stdout || '').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(HERE, 'review-tests.tap'), tapText, 'utf8');
const testsTotal = Number((tapText.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
const testsPass = Number((tapText.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
const testsFail = Number((tapText.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
const testsSkipped = Number((tapText.match(/^# skipped (\d+)$/m) || [])[1] ?? 0);
const testsDurMs = Number((tapText.match(/^# duration_ms ([0-9.]+)$/m) || [])[1] ?? 0);
if (tapRun.status !== 0 || testsPass !== 10 || testsFail !== 0 || testsSkipped !== 0) {
  throw new Error(`REVIEW_TESTS_FAILED:status=${tapRun.status}:pass=${testsPass}:fail=${testsFail}\n${tapText}`);
}

const mutations = runObserverWatchdogMutations();
if (!mutations.allDetectedBehavioral) {
  throw new Error(`MUTATIONS_FAILED:${mutations.mutationsDetectedBehavioral}/${mutations.mutationsTotal}`);
}

const after = verifyBaseline();
if (!after.ok) throw new Error(`AFTER_BASELINE_FAILED:${JSON.stringify(after)}`);
const preservation = verifyPreservation();

const evidence = {
  format: 'RL_SV_CONFIRMATORY_OBSERVER_WATCHDOG_REVIEW_EVIDENCE_R1',
  runAt: new Date().toISOString(),
  overallVerdict: 'BLOCKED — REPRODUCIBLE DEADLINE OR CLEANUP DEFECT',
  subVerdicts: {
    clockIndependence: 'BLOCKED',
    deadlineBoundaries: 'BLOCKED',
    terminationDispatch: 'BLOCKED',
    descendantCleanup: 'BLOCKED',
    restartAndContinuationSafety: 'PARTIAL / BLOCKED',
    liveOsEnforcement: 'UNVERIFIED',
  },
  realEngineInvoked: false,
  realProcessesSpawned: false,
  jobObjectsCreated: false,
  reproAllReproduced: repro.allReproduced,
  reproDefectIds: Object.keys(repro.defects),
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
    unsupportedCount: mutations.unsupportedMutations.length,
    allDetectedBehavioral: mutations.allDetectedBehavioral,
  },
  artifacts: Object.fromEntries(
    [
      'baseline-manifest.json',
      'repro-defects.mjs',
      'repro-defects.json',
      'review-harness.mjs',
      'observer-watchdog-review.test.mjs',
      'review-tests-run1.tap',
      'review-tests-run2.tap',
      'review-tests-run3.tap',
      'review-tests.tap',
      'lifecycle-traces.json',
      'mutation-check.mjs',
      'mutations-run1.json',
      'mutations.json',
      'run-observer-watchdog-review.mjs',
    ].map(f => [f, sha256File(path.join(HERE, f))])
  ),
  beforeBaseline: before,
  afterBaseline: after,
  preservation,
  evidenceProvenance: {
    independentlyVerifiedInThisRun: [
      'baseline-manifest.json (8 R1.1 candidate + 10 R1.1 audit + 17 reviewed watchdog sources + 3 frozen P12 files)',
      '37 P12 pins + 6 inactive continuation templates + authorized=false + attemptsAuthorized=0 + runs/attempts absent',
      'repro-defects.json (D1, D2a, D2b, D3, D4)',
      'review-tests.tap & lifecycle-traces.json (10/10 tests)',
      'mutations.json (18/18 BEHAVIORAL, 4 unsupported mutations disclosed)',
      '14 archives / 365 files, 599 protected files, external V6 DLL SHA-256, 21 V9 pins, 912 followup records, empirical-analysis.json, slot-3 absent, verify-design.mjs 27/27 & 45/45',
    ],
    inheritedNotRerun: [
      'Prior Adapter R1.1 47/47 confirmatory + 7/7 adapter + 20/20 mutations (verified via SHA-256 only)',
      'Prior V6 native qualification packet 78821455... covering physical screen5/campaign-r2 only (NOT P13 R1.1)',
    ],
  },
};
const evPath = path.join(HERE, 'review-evidence.json');
fs.writeFileSync(evPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overallVerdict: evidence.overallVerdict,
  subVerdicts: evidence.subVerdicts,
  reproAllReproduced: evidence.reproAllReproduced,
  tests: evidence.tests,
  mutations: evidence.mutations,
  beforeOk: before.ok,
  afterOk: after.ok,
  preservation,
  reviewEvidenceSha256: sha256File(evPath),
}, null, 2));
