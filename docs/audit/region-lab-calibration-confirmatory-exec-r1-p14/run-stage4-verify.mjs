// Stage 4 sequential offline verifier for R1.4 + INACTIVE packet P14.
// Enforces unchanged 180/30/120 s limits, --max-old-space-size=256, concurrency 1, strict TAP,
// module isolation (zero docs/audit imports inside R1.4), full preservation, and writes verification.json.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VERIFIER_LIMITS, evaluateSuiteResult } from './verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R14_DIR = path.join(ROOT, 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4');
const P12_DIR = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1');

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

async function runPreservation() {
  const failures = [];
  const p12PacketSha = sha(path.join(P12_DIR, 'packet.json'));
  if (p12PacketSha !== 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c') {
    failures.push('P12_PACKET_HASH_DRIFT');
  }
  const p12Packet = JSON.parse(fs.readFileSync(path.join(P12_DIR, 'packet.json'), 'utf8'));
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
  if (fs.existsSync(path.join(P12_DIR, 'runs'))) failures.push('P12_RUNS_EXISTS');

  const frozen = [
    ['r1.3.5.verification.json', 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/verification.json', '1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681'],
    ['stage2b.verification.json', 'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/verification.json', '2213ed9939718183281f507c28604add1862bf957e9a466dba4733638141a8d6'],
    ['stage3.verification.json', 'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/verification.json', '9f2e3005d3c9dbd125944e82ebf9dbfcd799cce9f610eb58aa155e46879253bf'],
    ['design-r10.design.json', 'docs/audit/region-lab-calibration-windows-integration-design-r10/design.json', 'd84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b'],
    ['OwnedHostTreeV6.cs', 'calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs', '18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db'],
    ['r1.3.5.V6WatchdogBroker.cs', 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/native/V6WatchdogBroker.cs', '001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88'],
    ['r1.3.5.Win32CollectionPinHelper.cs', 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/native/Win32CollectionPinHelper.cs', 'a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a'],
    ['r1.4.V6WatchdogBroker.cs', 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/native/V6WatchdogBroker.cs', '001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88'],
    ['r1.4.Win32CollectionPinHelper.cs', 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/native/Win32CollectionPinHelper.cs', 'a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a'],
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
  if (nativeFiles.some(f => /CollectionPinHelper|V6WatchdogBroker/i.test(f))) {
    failures.push('NATIVE_DIR_CONTAMINATED');
  }
  const bindingMod = await import(pathToFileURL(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-r2/binding.mjs')).href);
  const bRes = bindingMod.verifyBaseline();
  if (!bRes.verified) failures.push('R2_BINDING_FAILED');
  const designOut = JSON.parse(execFileSync(process.execPath, ['docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000, windowsHide: true,
  }));
  if (designOut.checksPassed !== 27 || designOut.invalidDesignsRejected !== 45) {
    failures.push('CONFIRMATORY_DESIGN_VERIFY_FAILED');
  }
  const recCount = fs.readdirSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/records')).filter(n => n.endsWith('.json')).length;
  if (recCount !== 912) failures.push(`FOLLOWUP_RECORDS_COUNT:${recCount}`);
  if (fs.existsSync(path.join(ROOT, 'docs/audit/region-lab-calibration-followup-exec-r1/runs/screen-r1/attempts/attempt.slot-3.json'))) {
    failures.push('FOLLOWUP_SLOT3_EXISTS');
  }
  return {
    ok: failures.length === 0,
    failures,
    p12PinsPassed,
    p12PinsTotal: p12Packet.pinnedFiles.length,
    r2BindingFiles: bRes.files,
    followupRecords: recCount,
    designChecksPassed: designOut.checksPassed,
    designInvalidRejected: designOut.invalidDesignsRejected,
    nativeDirClean: !nativeFiles.some(f => /CollectionPinHelper|V6WatchdogBroker/i.test(f)),
  };
}

async function main() {
  const freeMiB = Math.round((os.freemem() / 1048576) * 10) / 10;
  console.log(`[1/7] Module isolation + syntax checks (freeMiB=${freeMiB})`);
  const r14RuntimeFiles = fs.readdirSync(R14_DIR).filter(n => n.endsWith('.mjs') && !n.endsWith('.test.mjs'));
  const isoViolations = [];
  for (const name of r14RuntimeFiles) {
    const txt = fs.readFileSync(path.join(R14_DIR, name), 'utf8');
    const fromSpecs = [...txt.matchAll(/^\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map(m => m[1]);
    const dynamicSpecs = [...txt.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
    const allSpecs = [...fromSpecs, ...dynamicSpecs];
    if (allSpecs.some(s => /docs\/audit|stage2a-r1\.3|stage2b-r1\.3|r1\.3\.5/i.test(s))) {
      isoViolations.push(name);
    }
  }
  if (isoViolations.length > 0) throw new Error(`MODULE_ISOLATION_VIOLATION:${isoViolations.join(',')}`);

  const allMjs = [
    ...fs.readdirSync(R14_DIR).filter(n => n.endsWith('.mjs')).map(n => path.join(R14_DIR, n)),
    ...fs.readdirSync(HERE).filter(n => n.endsWith('.mjs')).map(n => path.join(HERE, n)),
  ];
  for (const f of allMjs) {
    execFileSync(process.execPath, ['--check', f], { timeout: VERIFIER_LIMITS.syntaxCheckTimeoutMs, windowsHide: true });
  }

  console.log('[2/7] confirmatory-47 (180 s)');
  const confGate = runTapSuite({
    name: 'confirmatory-47',
    testPath: path.join(R14_DIR, 'confirmatory.test.mjs'),
    tapFile: 'confirmatory-r1.4.tap',
    expectedTests: 47,
    timeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  });
  console.log(`  ok=${confGate.ok} pass=${confGate.pass} ms=${confGate.parentElapsedMs}`);

  console.log('[3/7] watchdog-24 (180 s)');
  const wdGate = runTapSuite({
    name: 'watchdog-24',
    testPath: path.join(HERE, 'watchdog.test.mjs'),
    tapFile: 'watchdog-r1.4.tap',
    expectedTests: 24,
    timeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
  });
  console.log(`  ok=${wdGate.ok} pass=${wdGate.pass} ms=${wdGate.parentElapsedMs}`);

  console.log('[4/7] stage2a-24 (180 s)');
  const s2aGate = runTapSuite({
    name: 'stage2a-24',
    testPath: path.join(HERE, 'stage2a-windows-integration.test.mjs'),
    tapFile: 'stage2a-r1.4.tap',
    expectedTests: 24,
    timeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
  });
  console.log(`  ok=${s2aGate.ok} pass=${s2aGate.pass} ms=${s2aGate.parentElapsedMs}`);

  console.log('[5/7] stage4-promotion (180 s)');
  const s4Gate = runTapSuite({
    name: 'stage4-promotion',
    testPath: path.join(HERE, 'stage4-promotion.test.mjs'),
    tapFile: 'stage4-promotion.tap',
    expectedTests: 8,
    timeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
  });
  console.log(`  ok=${s4Gate.ok} pass=${s4Gate.pass} ms=${s4Gate.parentElapsedMs}`);

  console.log('[6/7] mutation-check-stage4 (180/120 s)');
  execFileSync(process.execPath, [path.join(HERE, 'mutation-check-stage4.mjs')], {
    cwd: ROOT, stdio: 'inherit', timeout: 300000, windowsHide: true,
  });
  const mutReport = JSON.parse(fs.readFileSync(path.join(HERE, 'mutations-stage4.json'), 'utf8'));

  console.log('[7/7] Preservation check + P14 verify-only manifest');
  const preservation = await runPreservation();
  const verifyOnlyOut = JSON.parse(execFileSync(process.execPath, [path.join(HERE, 'run-confirmatory-live.mjs'), '--verify-only'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000, windowsHide: true,
  }));

  const overallOk =
    isoViolations.length === 0 &&
    confGate.ok && confGate.pass === 47 &&
    wdGate.ok && wdGate.pass === 24 &&
    s2aGate.ok && s2aGate.pass === 24 &&
    s4Gate.ok && s4Gate.pass === 8 &&
    mutReport.killedBehavioral === mutReport.total &&
    verifyOnlyOut.ok === true &&
    verifyOnlyOut.receiptAuthorized === false &&
    verifyOnlyOut.attemptsAuthorized === 0 &&
    verifyOnlyOut.runsDirExists === false &&
    preservation.ok;

  const r14Hashes = {};
  for (const name of fs.readdirSync(R14_DIR).sort()) {
    const full = path.join(R14_DIR, name);
    if (fs.statSync(full).isFile()) r14Hashes[name] = sha(full);
  }
  r14Hashes['native/V6WatchdogBroker.cs'] = sha(path.join(R14_DIR, 'native/V6WatchdogBroker.cs'));
  r14Hashes['native/Win32CollectionPinHelper.cs'] = sha(path.join(R14_DIR, 'native/Win32CollectionPinHelper.cs'));

  const auditHashes = {};
  for (const name of fs.readdirSync(HERE).sort()) {
    if (name === 'verification.json') continue;
    const full = path.join(HERE, name);
    if (fs.statSync(full).isFile()) auditHashes[name] = sha(full);
  }

  const verification = {
    format: 'RL_SV_CONFIRMATORY_STAGE4_P14_VERIFICATION_R1',
    verifiedAt: new Date().toISOString(),
    overallVerdict: overallOk ? 'PASS_STAGE4_P14_INACTIVE_READY_FOR_REVIEW' : 'FAIL_STAGE4_P14_VERIFICATION',
    packetId: 'rl-sv-confirmatory-r1-p14',
    packetSha256: sha(path.join(HERE, 'packet.json')),
    approvalSha256: sha(path.join(HERE, 'approval.confirmatory.json')),
    receiptAuthorized: verifyOnlyOut.receiptAuthorized,
    attemptsAuthorized: verifyOnlyOut.attemptsAuthorized,
    runsDirExists: fs.existsSync(path.join(HERE, 'runs')),
    liveOsEnforcement: 'VERIFIED_IN_DISPOSABLE_QUALIFICATION',
    liveProducerCompatibility: 'VERIFIED_IN_DISPOSABLE_SMOKE',
    deployedToNativeDir: false,
    hostFreeMiBAtStart: freeMiB,
    enforcedLimits: VERIFIER_LIMITS,
    moduleIsolation: { ok: isoViolations.length === 0, checkedFiles: r14RuntimeFiles.length, violations: isoViolations },
    syntaxChecks: { total: allMjs.length, pass: allMjs.length, fail: 0 },
    suites: { confirmatory47: confGate, watchdog24: wdGate, stage2a24: s2aGate, stage4Promotion: s4Gate },
    mutations: { total: mutReport.total, killedBehavioral: mutReport.killedBehavioral, baselineElapsedMs: mutReport.baselineElapsedMs },
    verifyOnly: verifyOnlyOut,
    candidateHashes: r14Hashes,
    auditArtifactHashes: auditHashes,
    preservation,
  };
  const vPath = path.join(HERE, 'verification.json');
  fs.writeFileSync(vPath, JSON.stringify(verification, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    overallVerdict: verification.overallVerdict,
    verificationSha256: sha(vPath),
    packetSha256: verification.packetSha256,
    approvalSha256: verification.approvalSha256,
    preservationOk: preservation.ok,
    preservationFailures: preservation.failures,
  }, null, 2));
  if (!overallOk) process.exit(1);
}

main().catch(err => {
  console.error(String(err?.stack ?? err));
  process.exit(1);
});
