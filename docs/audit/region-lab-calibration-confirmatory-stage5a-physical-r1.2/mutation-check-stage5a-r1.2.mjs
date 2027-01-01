// Stage 5A R1.2 targeted behavioral mutation harness (36 mutants: 34 baseline + 2 R1.2 monitor/interval mutants).
// Operates strictly on self-contained disposable temp copies under os.tmpdir().
// Zero edits to repo files; zero real native binary or PowerShell executions.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { VERIFIER_LIMITS } from '../region-lab-calibration-confirmatory-exec-r1-p14/verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const S5A_R11_REL = 'docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2';
const S5_PREP_REL = 'docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1';
const P14_REL = 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14';

const MUTANTS = [
  // stage5a-physical-worker.mjs (6 baseline mutants)
  {
    id: 's5a-wrk-skip-plan-hash',
    file: `${S5A_R11_REL}/stage5a-physical-worker.mjs`,
    target: "check(hash(body) === planHash, 'PLAN_HASH');",
    replacement: 'void planHash;',
    testPattern: '^S5A-01:',
  },
  {
    id: 's5a-wrk-skip-cell-id-match',
    file: `${S5A_R11_REL}/stage5a-physical-worker.mjs`,
    target: "check(p.cellId.startsWith(`${p.phase}/${p.family}/`), 'PLAN_ID');",
    replacement: 'void p.cellId;',
    testPattern: '^S5A-01:',
  },
  {
    id: 's5a-wrk-allow-bad-spin-window',
    file: `${S5A_R11_REL}/stage5a-physical-worker.mjs`,
    target: "check(typeof spinWindowMs === 'number' && Number.isFinite(spinWindowMs) && spinWindowMs >= 0 && spinWindowMs <= 50, 'SPIN_WINDOW_INVALID');",
    replacement: 'void spinWindowMs;',
    testPattern: '^S5A-01:',
  },
  {
    id: 's5a-wrk-skip-physical-token',
    file: `${S5A_R11_REL}/stage5a-physical-worker.mjs`,
    target: "typeof payload.physicalEvidenceToken === 'string' && HEX64_RE.test(payload.physicalEvidenceToken),",
    replacement: 'true,',
    testPattern: '^S5A-01:',
  },
  {
    id: 's5a-wrk-allow-const-non20',
    file: `${S5A_R11_REL}/stage5a-physical-worker.mjs`,
    target: "check(p.family !== 'C' || p.arrivals.every(r => r.targetMs === 20), 'CONSTANT_TARGET');",
    replacement: 'void p.family;',
    testPattern: '^S5A-01:',
  },
  {
    id: 's5a-wrk-skip-fit-rate-check',
    file: `${S5A_R11_REL}/stage5a-physical-worker.mjs`,
    target: 'p.measurementMs === 240000 && p.rho === null && p.fitHash === null && p.rateRps === 5,',
    replacement: 'true,',
    testPattern: '^S5A-01:',
  },
  // stage5a-physical-collector.mjs (9 baseline mutants)
  {
    id: 's5a-col-skip-dll-sha',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: "check(hp.v6DllSha256 === QUALIFIED_V6_DLL_SHA256, 'V6_DLL_SHA_MISMATCH');",
    replacement: 'void hp.v6DllSha256;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-job-flags',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: 'check(hp.limitsFlags === expectedFlags, `JOB_LIMITS_FLAGS_MISMATCH:${hp.limitsFlags}`);',
    replacement: 'void expectedFlags;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-peak-commit',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: 'check(hp.peakJobCommitBytes <= MAX_PEAK_JOB_COMMIT_BYTES, `PEAK_JOB_COMMIT_EXCEEDED:${hp.peakJobCommitBytes}`);',
    replacement: 'void MAX_PEAK_JOB_COMMIT_BYTES;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-during-ram',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: 'check(hp.minDuringAvailableMiB >= RULES.minAvailableDuringMiB, `DURING_RAM_BELOW_1536:${hp.minDuringAvailableMiB}`);',
    replacement: 'void RULES.minAvailableDuringMiB;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-monitor-gap',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: 'check(hp.maxMonitorGapMs <= RULES.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:${hp.maxMonitorGapMs}`);',
    replacement: 'void RULES.monitorMaxGapMs;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-handshake-rtt',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: 'check(hp.handshakeRttMs <= MAX_HANDSHAKE_RTT_MS, `HANDSHAKE_RTT_EXCEEDED:${hp.handshakeRttMs}`);',
    replacement: 'void MAX_HANDSHAKE_RTT_MS;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-temp-removed',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: "check(hp.tempRemoved === true, 'TEMP_CLEANUP_INCOMPLETE');",
    replacement: 'void hp.tempRemoved;',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-allow-synthetic-mode',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: "capture && typeof capture === 'object' && capture.captureMode === 'PHYSICAL' && capture.physicalExecuted === true,",
    replacement: 'true,',
    testPattern: '^S5A-04:',
  },
  {
    id: 's5a-col-skip-writer-close',
    file: `${S5A_R11_REL}/stage5a-physical-collector.mjs`,
    target: 'closeRes = writer.close();',
    replacement: 'closeRes = null;',
    testPattern: '^S5A-05:',
  },
  // stage5a-physical-runner.mjs (7 baseline mutants)
  {
    id: 's5a-run-allow-live-forbidden-key',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'throw new Error(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`);',
    replacement: 'void key;',
    testPattern: '^S5A-09:',
  },
  {
    id: 's5a-run-skip-physical-batch-allowlist',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "typeof batchId === 'string' && PHYSICAL_BATCH_ID_SET.has(batchId),",
    replacement: 'true,',
    testPattern: '^S5A-09:',
  },
  {
    id: 's5a-run-skip-live-p14-check',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });\n  check(p14.ok, `P14_INTEGRITY_FAILED:${p14.failures.join(\';\')}`);',
    replacement: 'const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });\n  void p14;',
    testPattern: '^S5A-09:',
  },
  {
    id: 's5a-run-skip-live-continuation',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'if (priorBatchId !== null) {\n    const resolvedContPath =',
    replacement: 'if (false && priorBatchId !== null) {\n    const resolvedContPath =',
    testPattern: '^S5A-09:',
  },
  {
    id: 's5a-run-skip-test-only-gate',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "check(allowSyntheticForTestOnly === true, 'SYNTHETIC_TEST_ONLY_REQUIRED');",
    replacement: 'void allowSyntheticForTestOnly;',
    testPattern: '^S5A-10:',
  },
  {
    id: 's5a-run-proposal-authorized-true',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "    authoritativeCommitPoint: 'CONTINUATION_GRANT_ATOMIC_RENAME',\n    authorized: false,",
    replacement: "    authoritativeCommitPoint: 'CONTINUATION_GRANT_ATOMIC_RENAME',\n    authorized: true,",
    testPattern: '^S5A-09:',
  },
  {
    id: 's5a-run-skip-study-dir-p14-guard',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "resolvedStudy !== resolvedP14 && !resolvedStudy.startsWith(resolvedP14 + '\\\\'),",
    replacement: 'true,',
    testPattern: '^S5A-10:',
  },
  // R1.1 diagnostic & inactive-gate mutants (12 new mutants)
  {
    id: 'r12-skip-inactive-execution-gate',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "check(STAGE5A_R1_2_STATUS.liveExecutionAuthorized === true, 'STAGE5A_R1_2_RUNNER_INACTIVE_EXECUTION_DISABLED');",
    replacement: 'void STAGE5A_R1_2_STATUS;',
    testPattern: '^S5A-19:',
  },
  {
    id: 'r11-skip-stderr-byte-bound',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'if (redactedBytes > safeMax) {',
    replacement: 'if (false && redactedBytes > safeMax) {',
    testPattern: '^S5A-14:',
  },
  {
    id: 'r11-skip-secret-redaction',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "text = text.replace(PROVIDER_KEY_RE, '[REDACTED_KEY]');\n  text = text.replace(SECRET_KV_RE, '$1$2[REDACTED]');",
    replacement: 'void PROVIDER_KEY_RE;\n  void SECRET_KV_RE;',
    testPattern: '^S5A-14:',
  },
  {
    id: 'r11-skip-user-path-redaction',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "text = text.replace(WIN_BS_USER_RE, '$1[REDACTED_USER]');",
    replacement: 'void WIN_BS_USER_RE;',
    testPattern: '^S5A-14:',
  },
  {
    id: 'r11-skip-nonce-staleness-check',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "else if (parsed.runNonce !== expected?.runNonce) {\n    staleReasons.push('STALE_RUN_NONCE_MISMATCH');",
    replacement: 'else if (false) {\n    void staleReasons;',
    testPattern: '^S5A-16:',
  },
  {
    id: 'r11-skip-mtime-staleness-check',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "else if (st.mtimeMs < launchWallStartMs - STALE_MTIME_TOLERANCE_MS) {\n    staleReasons.push('STALE_MTIME_BEFORE_LAUNCH');",
    replacement: 'else if (false) {\n    void staleReasons;',
    testPattern: '^S5A-16:',
  },
  {
    id: 'r11-skip-prelaunch-stale-unlink',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'tryUnlinkIfPresent(resultPath);',
    replacement: 'void resultPath;',
    testPattern: '^S5A-16:',
  },
  {
    id: 'r11-skip-unit-id-mismatch-check',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "if (parsed.unitId !== expected?.unitId) {\n    mismatchReasons.push('MISMATCH_UNIT_ID');",
    replacement: 'if (false) {\n    void mismatchReasons;',
    testPattern: '^S5A-17:',
  },
  {
    id: 'r11-skip-dll-sha-mismatch-check',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "if (parsed.v6DllSha256 !== expected?.v6DllSha256) {\n    mismatchReasons.push('MISMATCH_V6_DLL_SHA256');",
    replacement: 'if (false) {\n    void mismatchReasons;',
    testPattern: '^S5A-17:',
  },
  {
    id: 'r11-skip-ok-false-on-failure-check',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: "if (expected?.expectFailureResult === true && parsed.ok !== false) {\n    mismatchReasons.push('MISMATCH_OK_NOT_FALSE_ON_FAILURE');",
    replacement: 'if (false) {\n    void mismatchReasons;',
    testPattern: '^S5A-17:',
  },
  {
    id: 'r11-skip-min-ram-validation',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'parsed.minDuringAvailableMiB >= 0 &&\n    parsed.minDuringAvailableMiB <= MAX_MIN_DURING_MIB',
    replacement: 'true',
    testPattern: '^S5A-17:',
  },
  {
    id: 'r11-skip-scratch-cleanup-finally',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'if (fs.existsSync(unitScratchDir)) {\n          fs.rmSync(unitScratchDir, { recursive: true, force: true });',
    replacement: 'if (false && fs.existsSync(unitScratchDir)) {\n          fs.rmSync(unitScratchDir, { recursive: true, force: true });',
    testPattern: '^S5A-13:',
  },
  // R1.2 no-WMI monitor & sample-safe interval mutants (2 new mutants)
  {
    id: 'r12-reintroduce-wmi-cim-in-ps1',
    file: `${S5A_R11_REL}/Invoke-V6PhysicalUnit.ps1`,
    target: 'return ([double]$script:ComputerInfo.AvailablePhysicalMemory) / 1048576.0',
    replacement: 'return ([double](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory) / 1024.0',
    testPattern: '^S5A-06:',
  },
  {
    id: 'r12-runner-monitor-interval-too-fast',
    file: `${S5A_R11_REL}/stage5a-physical-runner.mjs`,
    target: 'export const STAGE5A_MONITOR_INTERVAL_MS = 450;',
    replacement: 'export const STAGE5A_MONITOR_INTERVAL_MS = 250;',
    testPattern: '^S5A-20:',
  },
];

function copyFileEnsured(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) return count;
    count += 1;
    pos = idx + needle.length;
  }
}

function makeDisposableWorkspace() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s5a-r12-mut-'));
  const relDirs = [
    S5A_R11_REL,
    S5_PREP_REL,
    P14_REL,
    'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4',
    'calibration/region-lab/pilots/service-variability-followup-exec-r1',
    'calibration/region-lab/pilots/service-variability-followup-r1',
    'calibration/region-lab/pilots/service-variability-r2',
    'calibration/region-lab/pilots/service-variability-r3-eng',
    'docs/audit/region-lab-calibration-confirmatory-design-r1',
  ];
  for (const rel of relDirs) {
    const src = path.join(ROOT, rel);
    if (fs.existsSync(src)) copyTree(src, path.join(tmp, rel));
  }
  const pkt = JSON.parse(fs.readFileSync(path.join(ROOT, P14_REL, 'packet.json'), 'utf8'));
  for (const row of pkt.pinnedFiles) {
    const src = path.join(ROOT, row.path);
    const dst = path.join(tmp, row.path);
    if (fs.existsSync(src) && !fs.existsSync(dst)) copyFileEnsured(src, dst);
  }
  const extras = [
    'nest-boilerplate/nest-boilerplate/package.json',
    'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts',
    'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts',
    'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',
  ];
  for (const rel of extras) {
    const src = path.join(ROOT, rel);
    const dst = path.join(tmp, rel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) copyFileEnsured(src, dst);
  }
  return tmp;
}

function runSuite(workDir, timeoutMs, testPattern = null) {
  const nodePath = path.join(ROOT, 'nest-boilerplate', 'nest-boilerplate', 'node_modules');
  const testFile = path.join(workDir, S5A_R11_REL, 'stage5a-physical-r1.2.test.mjs');
  const args = [
    `--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`,
    '--test',
    '--test-isolation=none',
    '--test-concurrency=1',
    ...(testPattern ? [`--test-name-pattern=${testPattern}`] : []),
    testFile,
  ];
  const t0 = performance.now();
  try {
    execFileSync(process.execPath, args, {
      cwd: workDir,
      env: { ...process.env, NODE_PATH: nodePath },
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, timedOut: false, elapsedMs: Math.round((performance.now() - t0) * 10) / 10, exitCode: 0 };
  } catch (err) {
    const timedOut = err?.code === 'ETIMEDOUT';
    const out = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`;
    const isSyntax = /SyntaxError|ReferenceError|ERR_INVALID_MODULE/.test(out);
    return {
      ok: false,
      timedOut,
      isSyntax,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      exitCode: typeof err?.status === 'number' ? err.status : -1,
      snippet: out.slice(-2400),
    };
  }
}

const tmp = makeDisposableWorkspace();
const results = [];
try {
  const base = runSuite(tmp, VERIFIER_LIMITS.mutationBaselineTimeoutMs);
  if (!base.ok) {
    throw new Error(`STAGE5A_R12_MUTATION_BASELINE_FAILED:${JSON.stringify(base)}`);
  }
  for (const m of MUTANTS) {
    const targetPath = path.join(tmp, m.file);
    const original = fs.readFileSync(targetPath, 'utf8');
    const occurrences = countOccurrences(original, m.target);
    if (occurrences !== 1) {
      results.push({ id: m.id, file: m.file, testPattern: m.testPattern, status: occurrences === 0 ? 'TARGET_NOT_FOUND' : `TARGET_AMBIGUOUS_${occurrences}`, killed: false });
      continue;
    }
    const mutated = original.replace(m.target, m.replacement);
    fs.writeFileSync(targetPath, mutated, 'utf8');
    const run = runSuite(tmp, VERIFIER_LIMITS.targetedMutationTimeoutMs, m.testPattern);
    fs.writeFileSync(targetPath, original, 'utf8');
    let status = 'SURVIVED';
    if (run.timedOut) status = 'TIMEOUT';
    else if (run.isSyntax) status = 'SYNTAX_OR_REF_ERROR';
    else if (!run.ok) status = 'BEHAVIORAL';
    console.error(`[mut ${results.length + 1}/${MUTANTS.length}] ${m.id} -> ${status} (${run.elapsedMs}ms)`);
    results.push({ id: m.id, file: m.file, testPattern: m.testPattern, status, killed: status === 'BEHAVIORAL', elapsedMs: run.elapsedMs });
  }
  const killedBehavioral = results.filter(r => r.status === 'BEHAVIORAL').length;
  const report = {
    format: 'RL_SV_STAGE5A_PHYSICAL_R1_2_MUTATION_REPORT',
    baselineElapsedMs: base.elapsedMs,
    rules: {
      heapMiB: VERIFIER_LIMITS.nodeOldSpaceMiB,
      concurrency: VERIFIER_LIMITS.testConcurrency,
      baselineTimeoutMs: VERIFIER_LIMITS.mutationBaselineTimeoutMs,
      syntaxTimeoutMs: VERIFIER_LIMITS.syntaxCheckTimeoutMs,
      targetedTimeoutMs: VERIFIER_LIMITS.targetedMutationTimeoutMs,
    },
    total: results.length,
    killedBehavioral,
    allDetectedBehavioral: killedBehavioral === results.length,
    survivors: results.filter(r => r.status === 'SURVIVED').map(r => r.id),
    nonBehavioral: results.filter(r => r.status !== 'BEHAVIORAL').map(r => ({ id: r.id, status: r.status })),
    results,
  };
  const outPath = path.join(HERE, 'mutations-stage5a-r1.2.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    total: report.total,
    killedBehavioral,
    baselineElapsedMs: base.elapsedMs,
    survivors: report.survivors,
    nonBehavioral: report.nonBehavioral,
  }, null, 2));
  if (killedBehavioral !== report.total) process.exit(1);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
