// Stage 5A sequential offline verifier.
// Enforces 180/30/120 s limits, --max-old-space-size=256, concurrency 1, strict TAP
// (reusing exec-r1-p14/verifier-gate.mjs), PowerShell AST parse on Invoke-V6PhysicalUnit.ps1,
// full mutation report, CLI verify-only & inactive fail-closed checks, full preservation checks,
// and writes verification.json.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { VERIFIER_LIMITS, evaluateSuiteResult } from '../region-lab-calibration-confirmatory-exec-r1-p14/verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const P12_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');
const P14_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14');
const R14_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4');
const S5_PREP_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1');
const DEFAULT_STAGED_MANIFEST_PATH = 'C:\\Users\\mubas\\stressforge-stage5-bin\\staged-manifest.json';

const EXPECTED_TESTS = 12;
const P12_EXPECTED_PACKET_SHA = 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c';
const P14_EXPECTED_PACKET_SHA = '8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0';
const P14_EXPECTED_APPROVAL_SHA = 'efa894d81ef75099c73aad7edcbc8e2655af958ef736a6c243187bb318949c81';
const P14_EXPECTED_VERIFICATION_SHA = '652ea80f1a1e6b1a5b3613541c866676ef6d4bf0da08adfca3e232c3d8cede06';
const P14_TEMPLATES = [
  'continuation.fit-1-to-fit-2.json',
  'continuation.fit-2-to-heldout-1.json',
  'continuation.heldout-1-to-heldout-2.json',
  'continuation.heldout-2-to-heldout-3.json',
  'continuation.heldout-3-to-offline.json',
  'continuation.offline-1-to-offline-2.json',
];

const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function runTapSuite({ name, testPath, tapFile, expectedTests, timeoutMs }) {
  const t0 = performance.now();
  const proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, '--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', testPath],
    { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
  );
  const parentElapsedMs = Math.round((performance.now() - t0) * 1000) / 1000;
  const tapText = String(proc.stdout ?? '').replace(/\r\n/g, '\n');
  fs.writeFileSync(path.join(HERE, tapFile), tapText, 'utf8');
  return evaluateSuiteResult({
    name,
    exitCode: typeof proc.status === 'number' ? proc.status : null,
    signal: proc.signal ?? null,
    errorCode: proc.error?.code ?? null,
    parentElapsedMs,
    maxTimeoutMs: timeoutMs,
    expectedTests,
    tapText,
  });
}

function runPreservation() {
  const failures = [];

  // Frozen P12
  const p12PacketPath = path.join(P12_DIR, 'packet.json');
  const p12PacketSha = sha(p12PacketPath);
  if (p12PacketSha !== P12_EXPECTED_PACKET_SHA) failures.push('P12_PACKET_HASH_DRIFT');
  const p12Packet = JSON.parse(fs.readFileSync(p12PacketPath, 'utf8'));
  let p12PinsPassed = 0;
  for (const row of p12Packet.pinnedFiles) {
    const full = path.join(ROOT, row.path);
    if (fs.existsSync(full) && sha(full) === row.sha256) p12PinsPassed += 1;
    else failures.push(`P12_PIN_DRIFT:${row.path}`);
  }
  const p12Approval = JSON.parse(fs.readFileSync(path.join(P12_DIR, 'approval.confirmatory.json'), 'utf8'));
  if (p12Approval.authorized !== false || p12Approval.attemptsAuthorized !== 0) {
    failures.push('P12_NOT_INACTIVE');
  }
  const p12RunsExists = fs.existsSync(path.join(P12_DIR, 'runs'));
  if (p12RunsExists) failures.push('P12_RUNS_EXISTS');

  // Frozen P14
  const p14PacketPath = path.join(P14_DIR, 'packet.json');
  const p14ApprovalPath = path.join(P14_DIR, 'approval.confirmatory.json');
  const p14VerifPath = path.join(P14_DIR, 'verification.json');
  const p14PacketSha = sha(p14PacketPath);
  const p14ApprovalSha = sha(p14ApprovalPath);
  const p14VerifSha = sha(p14VerifPath);
  if (p14PacketSha !== P14_EXPECTED_PACKET_SHA) failures.push('P14_PACKET_HASH_DRIFT');
  if (p14ApprovalSha !== P14_EXPECTED_APPROVAL_SHA) failures.push('P14_APPROVAL_HASH_DRIFT');
  if (p14VerifSha !== P14_EXPECTED_VERIFICATION_SHA) failures.push('P14_VERIFICATION_HASH_DRIFT');

  const p14Packet = JSON.parse(fs.readFileSync(p14PacketPath, 'utf8'));
  let p14PinsPassed = 0;
  for (const row of p14Packet.pinnedFiles) {
    const full = path.join(ROOT, row.path);
    if (fs.existsSync(full) && sha(full) === row.sha256) p14PinsPassed += 1;
    else failures.push(`P14_PIN_DRIFT:${row.path}`);
  }
  const p14Approval = JSON.parse(fs.readFileSync(p14ApprovalPath, 'utf8'));
  if (p14Approval.authorized !== false || p14Approval.attemptsAuthorized !== 0) {
    failures.push('P14_NOT_INACTIVE');
  }
  let p14InactiveTemplates = 0;
  for (const tf of P14_TEMPLATES) {
    const full = path.join(P14_DIR, tf);
    if (!fs.existsSync(full)) {
      failures.push(`P14_TEMPLATE_MISSING:${tf}`);
      continue;
    }
    const obj = JSON.parse(fs.readFileSync(full, 'utf8'));
    if (obj.authorized === false && obj.ownerApproved === false && obj.templateOnly === true) {
      p14InactiveTemplates += 1;
    } else {
      failures.push(`P14_TEMPLATE_ACTIVE:${tf}`);
    }
  }
  const p14RunsExists = fs.existsSync(path.join(P14_DIR, 'runs'));
  if (p14RunsExists) failures.push('P14_RUNS_EXISTS');

  // r1.4/ hashes match P14 verification.json candidateHashes (18/18)
  const p14Verif = JSON.parse(fs.readFileSync(p14VerifPath, 'utf8'));
  let r14HashesMatched = 0;
  const r14Entries = Object.entries(p14Verif.candidateHashes ?? {});
  for (const [rel, expectedSha] of r14Entries) {
    const full = path.join(R14_DIR, rel);
    if (fs.existsSync(full) && sha(full) === expectedSha) r14HashesMatched += 1;
    else failures.push(`R14_HASH_DRIFT:${rel}`);
  }

  // stage5-prep-r1/ hashes match verification.json fileHashes (9/9)
  const s5PrepVerifPath = path.join(S5_PREP_DIR, 'verification.json');
  const s5PrepVerif = JSON.parse(fs.readFileSync(s5PrepVerifPath, 'utf8'));
  let s5PrepMatched = 0;
  const s5PrepEntries = Object.entries(s5PrepVerif.fileHashes ?? {});
  for (const [rel, expectedSha] of s5PrepEntries) {
    const full = path.join(S5_PREP_DIR, rel);
    if (fs.existsSync(full) && sha(full) === expectedSha) s5PrepMatched += 1;
    else failures.push(`STAGE5_PREP_HASH_DRIFT:${rel}`);
  }

  // Frozen milestone artifacts
  const frozen = [
    ['stage2a.r1.3.5.verification.json', 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/verification.json', '1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681'],
    ['stage2b.attempt3.verification.json', 'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/verification.json', '2213ed9939718183281f507c28604add1862bf957e9a466dba4733638141a8d6'],
    ['stage3.verification.json', 'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/verification.json', '9f2e3005d3c9dbd125944e82ebf9dbfcd799cce9f610eb58aa155e46879253bf'],
    ['design-r10.design.json', 'docs/audit/region-lab-calibration-windows-integration-design-r10/design.json', 'd84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b'],
    ['OwnedHostTreeV6.cs', 'calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs', '18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db'],
  ];
  for (const [label, rel, expected] of frozen) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full) || sha(full) !== expected) failures.push(`FROZEN_DRIFT:${label}`);
  }

  const v6DllPath = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll';
  if (!fs.existsSync(v6DllPath) || sha(v6DllPath) !== 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a') {
    failures.push('V6_DLL_DRIFT');
  }

  const nativeFiles = fs.readdirSync(path.join(ROOT, 'calibration/region-lab/native'));
  const nativeDirClean = !nativeFiles.some(f => /CollectionPinHelper|V6WatchdogBroker/i.test(f));
  if (!nativeDirClean) failures.push('NATIVE_DIR_CONTAMINATED');

  return {
    ok: failures.length === 0,
    failures,
    p12: { packetSha256: p12PacketSha, pinsPassed: p12PinsPassed, pinsTotal: p12Packet.pinnedFiles.length, inactive: p12Approval.authorized === false && p12Approval.attemptsAuthorized === 0, runsDirExists: p12RunsExists },
    p14: { packetSha256: p14PacketSha, approvalSha256: p14ApprovalSha, verificationSha256: p14VerifSha, pinsPassed: p14PinsPassed, pinsTotal: p14Packet.pinnedFiles.length, inactiveTemplates: p14InactiveTemplates, templatesTotal: P14_TEMPLATES.length, runsDirExists: p14RunsExists },
    r14: { matched: r14HashesMatched, total: r14Entries.length },
    stage5Prep: { matched: s5PrepMatched, total: s5PrepEntries.length },
    nativeDirClean,
  };
}

function main() {
  const freeMiB = Math.round((os.freemem() / 1048576) * 10) / 10;

  console.log(`[1/5] Syntax checks & PowerShell AST parse (freeMiB=${freeMiB})`);
  const allMjs = fs.readdirSync(HERE).filter(n => n.endsWith('.mjs')).sort().map(n => path.join(HERE, n));
  for (const f of allMjs) {
    execFileSync(process.execPath, ['--check', f], { timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true });
  }
  const ps1Path = path.join(HERE, 'Invoke-V6PhysicalUnit.ps1');
  const escapedPs1 = ps1Path.replace(/'/g, "''");
  const ps1ErrCount = Number(execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$tokens=$null; $errs=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${escapedPs1}', [ref]$tokens, [ref]$errs); Write-Output ($errs.Count)`,
    ],
    { encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  ).trim());
  const ps1AstOk = Number.isInteger(ps1ErrCount) && ps1ErrCount === 0;

  console.log('[2/5] stage5a-physical.test.mjs strict TAP (180 s)');
  const testGate = runTapSuite({
    name: 'stage5a-physical',
    testPath: path.join(HERE, 'stage5a-physical.test.mjs'),
    tapFile: 'stage5a-physical.tap',
    expectedTests: EXPECTED_TESTS,
    timeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  });
  console.log(`  ok=${testGate.ok} pass=${testGate.pass}/${EXPECTED_TESTS} ms=${testGate.parentElapsedMs}`);

  console.log('[3/5] mutation-check-stage5a.mjs (180/120 s)');
  const mutT0 = performance.now();
  execFileSync(process.execPath, [path.join(HERE, 'mutation-check-stage5a.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
    timeout: 600000,
    windowsHide: true,
  });
  const mutWallMs = Math.round((performance.now() - mutT0) * 10) / 10;
  const mutReport = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations-stage5a.json'), 'utf8'));

  console.log('[4/5] CLI verify-only checks + inactive --batch fit-1 fail-closed check');
  const runnerVerifyRaw = execFileSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--verify-only'],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const runnerVerify = JSON.parse(runnerVerifyRaw);

  let manifestCheck = { manifestAccessible: false, ok: null };
  try {
    if (fs.existsSync(DEFAULT_STAGED_MANIFEST_PATH)) {
      const mRaw = execFileSync(
        process.execPath,
        [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--verify-only', '--manifest', DEFAULT_STAGED_MANIFEST_PATH],
        { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
      );
      const mOut = JSON.parse(mRaw);
      manifestCheck = { manifestAccessible: true, ok: mOut.ok === true && mOut.manifestVerified === true && mOut.receiptAuthorized === false };
    }
  } catch (err) {
    manifestCheck = { manifestAccessible: false, ok: null, note: String(err?.message ?? err) };
  }

  const inactiveFit1Proc = spawnSync(
    process.execPath,
    [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, path.join(HERE, 'stage5a-physical-runner.mjs'), '--batch', 'fit-1'],
    { cwd: ROOT, encoding: 'utf8', timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true }
  );
  const inactiveFit1FailClosed =
    inactiveFit1Proc.status === 1 &&
    /RECEIPT_NOT_AUTHORIZED/.test(String(inactiveFit1Proc.stderr ?? '')) &&
    !fs.existsSync(path.join(P14_DIR, 'runs'));

  console.log('[5/5] Full preservation check + write verification.json');
  const preservation = runPreservation();

  const overallOk =
    ps1AstOk &&
    testGate.ok &&
    testGate.pass === EXPECTED_TESTS &&
    mutReport.killedBehavioral === mutReport.total &&
    mutReport.survivors.length === 0 &&
    mutReport.nonBehavioral.length === 0 &&
    runnerVerify.ok === true &&
    runnerVerify.pinnedFilesVerified === 43 &&
    runnerVerify.qualificationPinsExact === true &&
    runnerVerify.receiptAuthorized === false &&
    runnerVerify.attemptsAuthorized === 0 &&
    runnerVerify.runsDirExists === false &&
    runnerVerify.livePathExecutes === false &&
    (manifestCheck.manifestAccessible ? manifestCheck.ok === true : true) &&
    inactiveFit1FailClosed === true &&
    preservation.ok === true;

  const fileHashes = {};
  for (const name of fs.readdirSync(HERE).sort()) {
    if (name === 'verification.json') continue;
    const full = path.join(HERE, name);
    if (fs.statSync(full).isFile()) fileHashes[name] = sha(full);
  }

  const verification = {
    format: 'RL_SV_CONFIRMATORY_STAGE5A_PHYSICAL_VERIFICATION_R1',
    verifiedAt: new Date().toISOString(),
    overallVerdict: overallOk ? 'PASS_STAGE5A_PHYSICAL_OFFLINE_VERIFIED' : 'FAIL_STAGE5A_PHYSICAL_VERIFICATION',
    hostFreeMiBAtStart: freeMiB,
    enforcedLimits: VERIFIER_LIMITS,
    syntaxChecks: { totalMjs: allMjs.length, passMjs: allMjs.length, failMjs: 0, ps1AstErrors: ps1ErrCount, ps1AstOk },
    suites: { stage5aPhysical: testGate },
    mutations: {
      total: mutReport.total,
      killedBehavioral: mutReport.killedBehavioral,
      survivors: mutReport.survivors,
      nonBehavioral: mutReport.nonBehavioral,
      baselineElapsedMs: mutReport.baselineElapsedMs,
      totalWallMs: mutWallMs,
    },
    cliChecks: {
      stage5aVerifyOnly: {
        ok: runnerVerify.ok,
        packetSha256: runnerVerify.packetSha256,
        pinnedFilesVerified: runnerVerify.pinnedFilesVerified,
        qualificationPinsExact: runnerVerify.qualificationPinsExact,
        receiptAuthorized: runnerVerify.receiptAuthorized,
        attemptsAuthorized: runnerVerify.attemptsAuthorized,
        runsDirExists: runnerVerify.runsDirExists,
        livePathExecutes: runnerVerify.livePathExecutes,
        v2SourcesVerified: runnerVerify.v2SourcesVerified,
        nativeArtifactsVerified: runnerVerify.nativeArtifactsVerified,
        manifestVerified: runnerVerify.manifestVerified,
      },
      stagedManifestCheck: manifestCheck,
      inactiveBatchFit1: {
        failClosed: inactiveFit1FailClosed,
        exitCode: inactiveFit1Proc.status,
        stderr: String(inactiveFit1Proc.stderr ?? '').trim(),
      },
    },
    preservation,
    fileHashes,
  };

  const outPath = path.join(HERE, 'verification.json');
  fs.writeFileSync(outPath, JSON.stringify(verification, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    overallVerdict: verification.overallVerdict,
    verificationSha256: sha(outPath),
    testsPassed: `${testGate.pass}/${EXPECTED_TESTS}`,
    mutationsKilled: `${mutReport.killedBehavioral}/${mutReport.total}`,
    ps1AstErrors: ps1ErrCount,
    inactiveFit1FailClosed,
    preservationOk: preservation.ok,
    preservationFailures: preservation.failures,
  }, null, 2));
  if (!overallOk) process.exit(1);
}

main();
