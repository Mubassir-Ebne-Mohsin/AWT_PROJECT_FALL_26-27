import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildByteModelReport } from './byte-model.mjs';
import { runQualMutations } from './mutation-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const EXPECTED_P12 = {
  packetId: 'rl-sv-confirmatory-r1-p12',
  packetSha256: 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c',
  approvalSha256: 'b243cdf479b38ed8dd6e64612e6f41d4511424105d60c375937a1847468e090b',
  verificationSha256: '6534b2d89a63f2e64091fdc3cc56d46894841fca78b0b0d8884c88c58f03f598',
};

function verifyP12Identity() {
  const execDir = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
  const pktPath = path.join(execDir, 'packet.json');
  const appPath = path.join(execDir, 'approval.confirmatory.json');
  const verPath = path.join(execDir, 'verification.json');
  const pktSha = sha256File(pktPath);
  const appSha = sha256File(appPath);
  const verSha = sha256File(verPath);
  const pkt = JSON.parse(fs.readFileSync(pktPath, 'utf8'));
  const app = JSON.parse(fs.readFileSync(appPath, 'utf8'));

  const pinPaths = new Set();
  const badPins = [];
  for (const pin of pkt.pinnedFiles) {
    pinPaths.add(pin.path);
    const full = path.join(ROOT, pin.path);
    if (!fs.existsSync(full) || sha256File(full) !== pin.sha256) badPins.push(pin.path);
  }
  const tplFiles = fs.readdirSync(execDir).filter(f => f.startsWith('continuation.') && f.endsWith('.json')).sort();
  const badTemplates = [];
  const templates = tplFiles.map(f => {
    const full = path.join(execDir, f);
    const t = JSON.parse(fs.readFileSync(full, 'utf8'));
    const ok = t.packetSha256 === pktSha && t.templateOnly === true && t.authorized === false && t.ownerApproved === false;
    if (!ok) badTemplates.push(f);
    return { filename: f, sha256: sha256File(full), inactiveAndBound: ok };
  });

  const ok =
    pkt.packetId === EXPECTED_P12.packetId &&
    pktSha === EXPECTED_P12.packetSha256 &&
    appSha === EXPECTED_P12.approvalSha256 &&
    verSha === EXPECTED_P12.verificationSha256 &&
    pkt.pinnedFiles.length === 37 &&
    pinPaths.size === 37 &&
    badPins.length === 0 &&
    templates.length === 6 &&
    badTemplates.length === 0 &&
    app.authorized === false &&
    app.attemptsAuthorized === 0 &&
    Array.isArray(app.authorizedBatches) &&
    app.authorizedBatches.length === 0 &&
    !fs.existsSync(path.join(execDir, 'runs')) &&
    !fs.existsSync(path.join(execDir, 'attempts'));

  return {
    ok,
    packetId: pkt.packetId,
    packetSha256: pktSha,
    approvalSha256: appSha,
    verificationSha256: verSha,
    pinsTotal: pkt.pinnedFiles.length,
    pinsDistinct: pinPaths.size,
    badPinsCount: badPins.length,
    templatesCount: templates.length,
    badTemplatesCount: badTemplates.length,
    templates,
    authorization: pkt.authorization,
    approvalAuthorized: app.authorized,
    approvalAttemptsAuthorized: app.attemptsAuthorized,
    runsDirExists: fs.existsSync(path.join(execDir, 'runs')),
    attemptsDirExists: fs.existsSync(path.join(execDir, 'attempts')),
  };
}

function verifyPreservation() {
  const archiveDirs = [
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-initial',
    'docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-v2',
    ...Array.from({ length: 11 }, (_, i) => `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p${i + 1}`),
  ];
  let totalArchiveFiles = 0;
  let totalArchiveBad = 0;
  for (const rel of archiveDirs) {
    const dir = path.join(ROOT, rel);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const files = manifest.files ?? manifest.entries ?? [];
    for (const f of files) {
      const name = f.archivedFile ?? f.archived ?? f.archivedPath ?? f.path ?? f.file ?? f.name ?? f.relPath;
      const fp = path.join(dir, name);
      if (!fs.existsSync(fp) || sha256File(fp) !== f.sha256) totalArchiveBad++;
    }
    totalArchiveFiles += files.length;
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

  const vdRaw = execFileSync(process.execPath, [
    '--max-old-space-size=256',
    path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs'),
  ], { encoding: 'utf8', timeout: 60000 });
  const vd = JSON.parse(vdRaw);

  return {
    archivesTotal: archiveDirs.length,
    archivesFilesTotal: totalArchiveFiles,
    archivesBad: totalArchiveBad,
    protectedTotal: pres.files.length,
    protectedBad,
    v6Sha256: v6Sha,
    v6Matches: v6Sha === 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
    v9PinsTotal: v9Packet.pinnedFiles.length,
    v9PinsBad: v9Bad,
    followupRecordsCount,
    empiricalAnalysisSha256: empSha,
    empiricalAnalysisMatches: empSha === '267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d',
    attemptSlot3Absent: !slot3Exists,
    designVerifier: {
      designSha256: vd.designSha256,
      checksPassed: vd.checksPassed,
      invalidDesignsRejected: vd.invalidDesignsRejected,
    },
  };
}

// 1. Pre-check P12 identity
const beforeP12 = verifyP12Identity();
if (!beforeP12.ok) {
  throw new Error(`PRE_CHECK_P12_FAILED:${JSON.stringify(beforeP12)}`);
}

// 2. Build and save independent byte model
const byteModel = buildByteModelReport(ROOT);
const byteModelPath = path.join(HERE, 'byte-model.json');
fs.writeFileSync(byteModelPath, JSON.stringify(byteModel, null, 2) + '\n', 'utf8');

// 3. Run sequential qualification test suite -> qual-tests.tap (UTF-8 LF, no BOM)
const testPath = path.join(HERE, 'record-size-qual.test.mjs');
const tapRun = spawnSync(process.execPath, [
  '--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', testPath,
], { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
const tapText = (tapRun.stdout || '').replace(/\r\n/g, '\n');
const tapPath = path.join(HERE, 'qual-tests.tap');
fs.writeFileSync(tapPath, tapText, 'utf8');
const testsTotal = Number((tapText.match(/^# tests (\d+)$/m) || [])[1] ?? 0);
const testsPass = Number((tapText.match(/^# pass (\d+)$/m) || [])[1] ?? 0);
const testsFail = Number((tapText.match(/^# fail (\d+)$/m) || [])[1] ?? 0);
const testsSkip = Number((tapText.match(/^# skipped (\d+)$/m) || [])[1] ?? 0);
if (tapRun.status !== 0 || testsFail !== 0 || testsPass !== 6) {
  throw new Error(`QUAL_TESTS_FAILED:status=${tapRun.status}:pass=${testsPass}:fail=${testsFail}\n${tapText}`);
}

// 4. Run targeted behavioral mutations in isolated os.tmpdir() copy
const mutations = runQualMutations();
if (!mutations.allDetectedBehavioral) {
  throw new Error(`QUAL_MUTATIONS_INCOMPLETE:${mutations.mutationsDetectedBehavioral}/${mutations.mutationsTotal}`);
}

// 5. Post-check P12 identity & full preservation
const afterP12 = verifyP12Identity();
if (!afterP12.ok || afterP12.packetSha256 !== beforeP12.packetSha256 || afterP12.approvalSha256 !== beforeP12.approvalSha256 || afterP12.verificationSha256 !== beforeP12.verificationSha256) {
  throw new Error('POST_CHECK_P12_DRIFT_DETECTED');
}
const preservation = verifyPreservation();

const evidence = {
  format: 'RL_SV_CONFIRMATORY_RECORD_SIZE_QUAL_EVIDENCE_R1',
  runAt: new Date().toISOString(),
  ownerDecision: {
    optionCStoragePolicyApproved: true,
    scope: 'Single persistent capture copy and schema-based storage reservations under unchanged 64 MiB (67,108,864 B) cap.',
    recordedSeparatelyFromFrozenP12: true,
    executionAuthorized: false,
    p12KeptInactive: true,
  },
  verdicts: {
    overall: 'BLOCKED — RECORD-SIZE OR STORAGE CONTRACT GAP',
    producerFit: 'BLOCKED',
    writerEnforcement: 'PASS',
    restartAndAdmission: 'PASS',
  },
  artifacts: {
    byteModelJson: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/byte-model.json', sha256: sha256File(byteModelPath) },
    qualTestsTap: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/qual-tests.tap', sha256: sha256File(tapPath) },
    mutationsJson: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/mutations.json', sha256: sha256File(path.join(HERE, 'mutations.json')) },
    byteModelMjs: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/byte-model.mjs', sha256: sha256File(path.join(HERE, 'byte-model.mjs')) },
    testMjs: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/record-size-qual.test.mjs', sha256: sha256File(testPath) },
    mutationScriptMjs: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/mutation-check.mjs', sha256: sha256File(path.join(HERE, 'mutation-check.mjs')) },
    runnerScriptMjs: { path: 'docs/audit/region-lab-calibration-confirmatory-record-size-qual-r1/run-qual.mjs', sha256: sha256File(path.join(HERE, 'run-qual.mjs')) },
  },
  tests: { total: testsTotal, pass: testsPass, fail: testsFail, skipped: testsSkip },
  mutations: {
    total: mutations.mutationsTotal,
    detectedBehavioral: mutations.mutationsDetectedBehavioral,
    survivors: mutations.survivorsCount,
    syntaxErrors: mutations.syntaxErrorCount,
    timeouts: mutations.timeoutCount,
    infraErrors: mutations.infraErrorCount,
    allDetectedBehavioral: mutations.allDetectedBehavioral,
  },
  storageReconciliation: byteModel.storageReconciliation,
  beforeP12,
  afterP12,
  preservation,
};

const evPath = path.join(HERE, 'qualification-evidence.json');
fs.writeFileSync(evPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  overall: evidence.verdicts.overall,
  subVerdicts: evidence.verdicts,
  tests: evidence.tests,
  mutations: evidence.mutations,
  allMatchP12ZeroByteDelta: evidence.storageReconciliation.allMatchP12ZeroByteDelta,
  scenario1515Rejected: evidence.storageReconciliation.scenario1515Rejected,
  p12Unchanged: beforeP12.packetSha256 === afterP12.packetSha256,
  preservation,
  evidencePath: evPath,
  evidenceSha256: sha256File(evPath),
}, null, 2));
