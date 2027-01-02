import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAllowlistMutabilityRepro } from './repro-allowlist-mutability.mjs';
import { runP12VsP13Repro } from './p12-vs-p13-repro.mjs';
import { buildByteModelReport } from './byte-model.mjs';
import { runQualR21Mutations } from './mutation-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const FROZEN_EXPECTED = {
  p12Packet: { path: 'docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json', sha256: 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c' },
  p12Approval: { path: 'docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json', sha256: 'b243cdf479b38ed8dd6e64612e6f41d4511424105d60c375937a1847468e090b' },
  p12Verification: { path: 'docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json', sha256: '6534b2d89a63f2e64091fdc3cc56d46894841fca78b0b0d8884c88c58f03f598' },
  r1Report: { path: 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-RECORD-SIZE-QUAL-R1.md', sha256: '160d7de757520a1f092de431f92846e9f9698465d3c0ecbf40925f3dfcb80c39' },
  r1Evidence: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/qualification-evidence.json', sha256: 'fee157c1e092576c87bd512ae5d7a451c826f31bb8a525e8705901f1a7970f6b' },
  r2Report: { path: 'docs/REGION-LAB-CALIBRATION-CONFIRMATORY-RECORD-SIZE-QUAL-R2.md', sha256: '7c38d8ed67e116b8e28b5c605be31a163685350632ea62e06ad0b7f8327772e8' },
  r2Evidence: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/qualification-evidence.json', sha256: '8d2472d59f1eeb980bed4cf7c7a0a8630e73cf527023f397f4711a577bdcbbd5' },
  r21BaselineManifest: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/archive-p13-r2-baseline/manifest.json', sha256: 'c05be833118efeed7030f30a8eb37c9c7a897c814d6da6d7dc115607556d1e18' },
};

function verifyFrozen() {
  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  const checks = {};
  let ok = true;
  for (const [k, v] of Object.entries(FROZEN_EXPECTED)) {
    const actual = sha256File(path.join(ROOT, v.path));
    const match = actual === v.sha256;
    if (!match) ok = false;
    checks[k] = { actual, match };
  }
  const pkt = JSON.parse(fs.readFileSync(path.join(execDir, 'packet.json'), 'utf8'));
  const app = JSON.parse(fs.readFileSync(path.join(execDir, 'approval.confirmatory.json'), 'utf8'));
  let badPins = 0;
  for (const pin of pkt.pinnedFiles) {
    const fp = path.join(ROOT, pin.path);
    if (!fs.existsSync(fp) || sha256File(fp) !== pin.sha256) badPins++;
  }
  const tplFiles = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json'));
  let badTemplates = 0;
  for (const f of tplFiles) {
    const t = JSON.parse(fs.readFileSync(path.join(execDir, f), 'utf8'));
    if (t.packetSha256 !== FROZEN_EXPECTED.p12Packet.sha256 || t.templateOnly !== true || t.authorized !== false || t.ownerApproved !== false) badTemplates++;
  }
  // Verify original R2 artifacts unchanged against archived manifest
  const baseManifest = JSON.parse(fs.readFileSync(path.join(HERE, 'archive-p13-r2-baseline/manifest.json'), 'utf8'));
  let r2ArtifactBad = 0;
  for (const [name, exp] of Object.entries(baseManifest.r2Artifacts)) {
    const fp = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2', name);
    if (!fs.existsSync(fp) || sha256File(fp) !== exp) r2ArtifactBad++;
  }
  if (badPins > 0 || badTemplates > 0 || r2ArtifactBad > 0 || app.authorized !== false || app.attemptsAuthorized !== 0 || fs.existsSync(path.join(execDir, 'runs')) || fs.existsSync(path.join(execDir, 'attempts'))) {
    ok = false;
  }
  return { ok, checks, pinsTotal: pkt.pinnedFiles.length, badPins, templatesCount: tplFiles.length, badTemplates, r2ArtifactsTotal: Object.keys(baseManifest.r2Artifacts).length, r2ArtifactBad, authorized: app.authorized, attemptsAuthorized: app.attemptsAuthorized };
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
    const fp = path.join(ROOT, f.path);
    if (!fs.existsSync(fp) || sha256File(fp) !== f.sha256) protectedBad++;
  }
  const v6Path = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll';
  const v6Sha = fs.existsSync(v6Path) ? sha256File(v6Path) : null;
  const v9Packet = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/packet.json'), 'utf8'));
  let v9Bad = 0;
  for (const pin of v9Packet.pinnedFiles) {
    const fp = path.join(ROOT, pin.path);
    if (!fs.existsSync(fp) || sha256File(fp) !== pin.sha256) v9Bad++;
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

const allowlistRepro = runAllowlistMutabilityRepro();
if (!allowlistRepro.baselineReproduced || !allowlistRepro.candidateFixed) {
  throw new Error(`ALLOWLIST_REPRO_FAILED:${JSON.stringify(allowlistRepro)}`);
}

const p12VsP13 = runP12VsP13Repro();
const byteModel = buildByteModelReport(ROOT);
fs.writeFileSync(path.join(HERE, 'byte-model.json'), JSON.stringify(byteModel, null, 2) + '\n', 'utf8');

const testPath = path.join(HERE, 'record-size-qual-r2.1.test.mjs');
const tapRun = spawnSync(process.execPath, ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testPath], {
  cwd: ROOT, encoding: 'utf8', timeout: 180000,
});
const tapText = (tapRun.stdout || '').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(HERE, 'qual-r2.1-tests.tap'), tapText, 'utf8');
const testsTotal = Number((tapText.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
const testsPass = Number((tapText.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
const testsFail = Number((tapText.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
const testsSkipped = Number((tapText.match(/^# skipped (\d+)$/m) || [])[1] ?? 0);
const testsDurMs = Number((tapText.match(/^# duration_ms ([0-9.]+)$/m) || [])[1] ?? 0);
if (tapRun.status !== 0 || testsPass !== 7 || testsFail !== 0 || testsSkipped !== 0) {
  throw new Error(`QUAL_R21_TESTS_FAILED:status=${tapRun.status}:pass=${testsPass}:fail=${testsFail}\n${tapText}`);
}

const mutations = runQualR21Mutations();
if (!mutations.allDetectedBehavioral) {
  throw new Error(`QUAL_R21_MUTATIONS_FAILED:${mutations.mutationsDetectedBehavioral}/${mutations.mutationsTotal}`);
}

const after = verifyFrozen();
if (!after.ok) throw new Error(`AFTER_FROZEN_CHECK_FAILED:${JSON.stringify(after)}`);
const preservation = verifyPreservation();

const evidence = {
  format: 'RL_SV_CONFIRMATORY_RECORD_SIZE_QUAL_EVIDENCE_R2_1',
  runAt: new Date().toISOString(),
  overallVerdict: 'PASS — P13 OFFLINE RECORD-SIZE QUALIFIED FOR THE DECLARED SCHEMA (R2.1)',
  conclusions: byteModel.conclusions,
  ownerDecision: {
    optionCStoragePolicyApproved: true,
    scope: 'Source-only P13 error-code allowlist immutability fix and R2.1 offline record-size qualification; live engine wiring, activation and execution remain outside scope.',
    p12KeptFrozenAndInactive: true,
    r1PreservedUnchanged: true,
    originalR2PreservedUnchanged: true,
  },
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
  allowlistMutabilityRepro: allowlistRepro,
  reproSummary: p12VsP13,
  storageReconciliation: byteModel.storageReconciliation,
  candidateHashes: Object.fromEntries(
    ['contract.mjs', 'planner.mjs', 'pooled-fit.mjs', 'evaluator.mjs', 'storage-store.mjs', 'runner.mjs', 'confirmatory.test.mjs'].map(f => [
      f, sha256File(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13', f)),
    ])
  ),
  artifacts: Object.fromEntries(
    [
      'archive-p13-r2-baseline/manifest.json',
      'repro-allowlist-mutability.json',
      'p12-vs-p13-repro.json',
      'byte-model.json',
      'p13-confirmatory.tap',
      'qual-r2.1-tests.tap',
      'mutations.json',
      'repro-allowlist-mutability.mjs',
      'p12-vs-p13-repro.mjs',
      'byte-model.mjs',
      'record-size-qual-r2.1.test.mjs',
      'mutation-check.mjs',
      'run-qual-r2.1.mjs',
    ].map(f => [f, sha256File(path.join(HERE, f))])
  ),
  beforeFrozen: before,
  afterFrozen: after,
  preservation,
};
const evPath = path.join(HERE, 'qualification-evidence.json');
fs.writeFileSync(evPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overallVerdict: evidence.overallVerdict,
  conclusions: evidence.conclusions,
  tests: evidence.tests,
  mutations: evidence.mutations,
  baselineReproduced: allowlistRepro.baselineReproduced,
  candidateFixed: allowlistRepro.candidateFixed,
  all5AdmittedStillFit64MiB: evidence.storageReconciliation.all5AdmittedStillFit64MiB,
  scenario1515Rejected: evidence.storageReconciliation.scenario1515Rejected,
  afterFrozenOk: after.ok,
  preservation,
  evidenceSha256: sha256File(evPath),
}, null, 2));
