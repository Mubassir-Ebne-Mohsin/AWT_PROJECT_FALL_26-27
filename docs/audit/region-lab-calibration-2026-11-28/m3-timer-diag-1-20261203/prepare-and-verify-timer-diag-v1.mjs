import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileHash } from '../../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import { PINNED_CSC_SHA256 } from '../../../../calibration/region-lab/lib/timing-r2-stage-b-runner.mjs';
import {
  TIMER_DIAG_ADDITIVE_FILES,
  TIMER_DIAG_BINARY_REL,
  TIMER_DIAG_OUTPUT_REL,
  TIMER_DIAG_PACKET_FORMAT,
  TIMER_DIAG_PACKET_REL,
  TIMER_DIAG_PRESERVED_PINS,
  TIMER_DIAG_PROVENANCE_REL,
  TIMER_DIAG_RECEIPT_REL,
  TIMER_DIAG_RUN_ID,
  TIMER_DIAG_SOURCE_REL,
  buildMicroDiagScheduleV1,
  verifyTimerDiagPacketV1,
} from '../../../../calibration/region-lab/lib/timing-r2-m3-timer-diag-v1.mjs';

const ROOT = path.resolve(process.cwd());
const AUDIT_DIR = 'docs/audit/region-lab-calibration-2026-11-28/m3-timer-diag-1-20261203';
const CSC_EXE = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe';

// 1. Build exact non-executable proposed packet
const sortedSources = [...TIMER_DIAG_ADDITIVE_FILES].sort();
const sourcePins = {};
for (const rel of sortedSources) {
  sourcePins[rel] = fileHash(path.resolve(ROOT, rel));
}
const sourceInventorySha256 = hashR2(sortedSources.map((k) => [k, sourcePins[k]]));
const scheduleSpec = { count: 200, seed: 9209, rps: 80 };
const sched = buildMicroDiagScheduleV1(scheduleSpec);

const packet = {
  format: TIMER_DIAG_PACKET_FORMAT,
  runId: TIMER_DIAG_RUN_ID,
  dateLocal: '2026-12-03',
  milestone: 'S8-M3',
  status: 'proposed-non-executable-micro-diagnostic-pending-independent-review-and-owner-authorization',
  executable: false,
  buildAndRunAuthorized: false,
  attemptsAuthorized: 0,
  automaticRetry: false,
  r2WorkloadAuthorized: false,
  r2LedgerTouchForbidden: true,
  noGlobalTimerMutation: true,
  stage8Acceptance: false,
  namespace: {
    packet: TIMER_DIAG_PACKET_REL,
    receipt: TIMER_DIAG_RECEIPT_REL,
    outputDir: TIMER_DIAG_OUTPUT_REL,
    binary: TIMER_DIAG_BINARY_REL,
    provenance: TIMER_DIAG_PROVENANCE_REL,
  },
  buildSpec: {
    compilerExecutable: CSC_EXE,
    compilerSha256: PINNED_CSC_SHA256,
    commandArgs: [
      '/nologo',
      '/target:exe',
      '/platform:x64',
      '/optimize+',
      '/warnaserror+',
      '/debug-',
      '/out:calibration\\region-lab\\native\\timing-r2-win32-timer-diag-v1.exe',
      'calibration\\region-lab\\native\\timing-r2-win32-timer-diag-v1.cs',
    ],
  },
  scheduleSpec,
  scheduleTotalSpanMs: sched.totalSpanMs,
  scheduleSha256: sched.sha256,
  runtimeObserved: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    nodeExecutable: process.execPath,
    nodeExecutableSha256: fileHash(process.execPath),
    osRelease: os.release(),
  },
  sourceInventorySha256,
  sourcePins,
  preservedPins: TIMER_DIAG_PRESERVED_PINS,
};

const packetFull = path.resolve(ROOT, TIMER_DIAG_PACKET_REL);
fs.writeFileSync(packetFull, JSON.stringify(packet, null, 2) + '\n');
const packetSha256 = fileHash(packetFull);

// 2. Syntax checks (3 ESM + 1 PowerShell)
const esmFiles = [
  'calibration/region-lab/lib/timing-r2-m3-timer-diag-v1.mjs',
  'calibration/region-lab/timing-feasibility-r2-m3-timer-diag-v1.mjs',
  'calibration/region-lab/test/timing-r2-m3-timer-diag-v1.test.mjs',
];
for (const rel of esmFiles) {
  const r = spawnSync(process.execPath, ['--check', rel], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('SYNTAX_FAILED_' + rel + ': ' + r.stderr);
}
const psParse = spawnSync(
  'powershell',
  ['-NoProfile', '-Command', "$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('calibration/region-lab/run-authorized-m3-timer-diag-v1.ps1',[ref]$null,[ref]$e); if($e.Count -gt 0){exit 1} else {Write-Output 'PS_PARSE_OK'}"],
  { cwd: ROOT, encoding: 'utf8', windowsHide: true },
);
if (psParse.status !== 0 || !psParse.stdout.includes('PS_PARSE_OK')) throw new Error('PS_PARSE_FAILED: ' + psParse.stderr);

// 3. Direct packet verify + PowerShell -VerifyPacket
const directVerify = verifyTimerDiagPacketV1({ packetPath: TIMER_DIAG_PACKET_REL, requireReceipt: false, root: ROOT });
const psVerify = spawnSync(
  'powershell',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'calibration/region-lab/run-authorized-m3-timer-diag-v1.ps1', '-VerifyPacket'],
  { cwd: ROOT, encoding: 'utf8', windowsHide: true },
);
if (psVerify.status !== 0) throw new Error('PS_VERIFY_FAILED: ' + psVerify.stdout + psVerify.stderr);
const psVerifyJson = JSON.parse(psVerify.stdout.trim());

// 4. Full synthetic test suite
const testRun = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=tap', 'calibration/region-lab/test/timing-r2-m3-timer-diag-v1.test.mjs'],
  { cwd: ROOT, encoding: 'utf8', windowsHide: true },
);
if (testRun.status !== 0) throw new Error('TESTS_FAILED:\n' + testRun.stdout + '\n' + testRun.stderr);

// 5. Targeted mutation checks on lib/timing-r2-m3-timer-diag-v1.mjs (restoring exact bytes via try/finally)
const libFull = path.resolve(ROOT, 'calibration/region-lab/lib/timing-r2-m3-timer-diag-v1.mjs');
const origLibBytes = fs.readFileSync(libFull);
const origLibSha = fileHash(libFull);
const mutations = [
  { id: 'TDM1_SKIP_FORBIDDEN_API_CHECK', find: 'ensureR2(!rx.test(stripped), \'TIMER_DIAG_CS_FORBIDDEN_API_\' + rx.source);', replace: '// mutated' },
  { id: 'TDM2_ALLOW_DETERMINISTIC_FLAG', find: "!build.commandArgs.includes('/deterministic')", replace: 'true' },
  { id: 'TDM3_SKIP_PRESERVED_DRIFT', find: "ensureR2(existsFn(full) && hashFn(full) === ref.sha256, 'TIMER_DIAG_PRESERVED_DRIFT_' + key);", replace: '// mutated' },
  { id: 'TDM4_ALLOW_TWO_ATTEMPTS', find: 'receipt.attemptsAuthorized === 1', replace: 'receipt.attemptsAuthorized >= 1' },
  { id: 'TDM5_SKIP_GLOBAL_UNCHANGED_CLASSIFY', find: 'if (!highResSupported || !globalUnchanged)', replace: 'if (!highResSupported)' },
  { id: 'TDM6_RELAX_PIPE_P99_LIMIT', find: 'const viable = pipeMin >= -0.5 && pipeP99 <= 2.0 && pipeMax <= 10.0 && pipeElu <= 10.0;', replace: 'const viable = pipeMin >= -0.5 && pipeP99 <= 5.0 && pipeMax <= 10.0 && pipeElu <= 10.0;' },
];
const mutationResults = [];
const origLibText = origLibBytes.toString('utf8');
try {
  for (const m of mutations) {
    if (!origLibText.includes(m.find)) throw new Error('MUTATION_TARGET_NOT_FOUND_' + m.id);
    fs.writeFileSync(libFull, origLibText.replace(m.find, m.replace), 'utf8');
    const mr = spawnSync(
      process.execPath,
      ['--test', 'calibration/region-lab/test/timing-r2-m3-timer-diag-v1.test.mjs'],
      { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 20000 },
    );
    fs.writeFileSync(libFull, origLibBytes);
    if (mr.status === 0) throw new Error('MUTATION_NOT_CAUGHT_' + m.id);
    mutationResults.push({ id: m.id, caught: true, exitCode: mr.status });
  }
} finally {
  fs.writeFileSync(libFull, origLibBytes);
}
if (fileHash(libFull) !== origLibSha) throw new Error('LIB_RESTORE_SHA_MISMATCH');

// 6. Verify absent live execution artifacts
const mustBeAbsent = [TIMER_DIAG_RECEIPT_REL, TIMER_DIAG_BINARY_REL, TIMER_DIAG_OUTPUT_REL];
const absentCheck = {};
for (const rel of mustBeAbsent) {
  if (fs.existsSync(path.resolve(ROOT, rel))) throw new Error('FORBIDDEN_ARTIFACT_PRESENT_' + rel);
  absentCheck[rel] = 'ABSENT';
}

const report = {
  format: 'stressforge-m3-timer-diag-v1-verification',
  verifiedAtUtc: new Date().toISOString(),
  compiledBinaries: false,
  nativeExecuted: false,
  receiptActivated: false,
  packetFile: TIMER_DIAG_PACKET_REL,
  packetSha256,
  sourceInventorySha256,
  sourceCount: sortedSources.length,
  sourcePins,
  scheduleSha256: sched.sha256,
  scheduleTotalSpanMs: sched.totalSpanMs,
  syntaxChecks: { esmPassed: esmFiles.length, psParseOk: true },
  directVerify,
  psVerifyJson,
  syntheticTests: {
    exitCode: testRun.status,
    summaryLines: testRun.stdout.split(/\r?\n/).filter((l) => /^# (tests|pass|fail)/.test(l)),
  },
  mutationChecks: {
    total: mutationResults.length,
    caught: mutationResults.length,
    restoredExactBytes: true,
    results: mutationResults,
  },
  absentCheck,
  preservedPinsVerified: TIMER_DIAG_PRESERVED_PINS,
};

const outRel = `${AUDIT_DIR}/timer-diag-v1-verification.json`;
fs.mkdirSync(path.dirname(path.resolve(ROOT, outRel)), { recursive: true });
fs.writeFileSync(path.resolve(ROOT, outRel), JSON.stringify(report, null, 2) + '\n');

console.log(
  JSON.stringify(
    {
      ok: true,
      packetFile: TIMER_DIAG_PACKET_REL,
      packetSha256,
      sourceInventorySha256,
      auditFile: outRel,
      auditSha256: fileHash(path.resolve(ROOT, outRel)),
      tests: report.syntheticTests.summaryLines,
      mutationsCaught: `${report.mutationChecks.caught}/${report.mutationChecks.total}`,
      absentCheck,
    },
    null,
    2,
  ),
);
