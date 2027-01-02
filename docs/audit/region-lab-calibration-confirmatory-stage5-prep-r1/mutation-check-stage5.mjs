// Stage 5 prep targeted behavioral mutation harness (22 mutants over stage-native-artifacts.mjs,
// stage5-host-gate.mjs, and stage5-batch-harness.mjs).
// Operates strictly on self-contained disposable temp copies under os.tmpdir().
// Zero edits to repo files; zero real native binary launches.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { VERIFIER_LIMITS } from '../region-lab-calibration-confirmatory-exec-r1-p14/verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const S5_REL = 'docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1';
const P14_REL = 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14';

const MUTANTS = [
  // stage-native-artifacts.mjs (7 mutants)
  {
    id: 's5-art-allow-native-dest',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: "return normCandidate === normBase || normCandidate.startsWith(normBase + '\\\\');",
    replacement: 'return false;',
  },
  {
    id: 's5-art-skip-lstat-unsafe',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: 'if (st.isSymbolicLink() || !st.isFile()) {\n          failures.push(`ARTIFACT_TARGET_UNSAFE:${key}:${filePath}`);',
    replacement: 'if (false && (st.isSymbolicLink() || !st.isFile())) {\n          failures.push(`ARTIFACT_TARGET_UNSAFE:${key}:${filePath}`);',
  },
  {
    id: 's5-art-skip-hash-match',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: 'const ok = actualSha256 === spec.expectedSha256;',
    replacement: 'const ok = true;',
  },
  {
    id: 's5-art-skip-preverify-throw',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: 'if (!verified.ok) {\n    throw new Error(`NATIVE_ARTIFACTS_PREVERIFY_FAILED:${verified.failures.join(\';\')}`);\n  }',
    replacement: 'void verified;',
  },
  {
    id: 's5-art-default-apply-true',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: 'if (apply !== true) {',
    replacement: 'if (false && apply !== true) {',
  },
  {
    id: 's5-art-manifest-deployed-true',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: 'deployedToNativeDir: false,',
    replacement: 'deployedToNativeDir: true,',
  },
  {
    id: 's5-art-verify-manifest-skip-deployed',
    file: `${S5_REL}/stage-native-artifacts.mjs`,
    target: 'if (manifest?.deployedToNativeDir !== false) {',
    replacement: 'if (false) {',
  },
  // stage5-host-gate.mjs (9 mutants)
  {
    id: 's5-gate-allow-wrong-platform',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (platform !== STAGE5_HOST_GATES.requiredPlatform) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-allow-low-cpus',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (!Number.isSafeInteger(logicalCpus) || logicalCpus < STAGE5_HOST_GATES.minLogicalCpus) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-allow-low-ram-before',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (typeof freeMiB !== \'number\' || !Number.isFinite(freeMiB) || freeMiB < STAGE5_HOST_GATES.minAvailableBeforeMiB) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-allow-low-ram-during',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (s.freeMiB < minAvailableDuringMiB) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-allow-monitor-gap',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (gap > maxGapMs) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-allow-ac-offline',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (acStatus !== STAGE5_HOST_GATES.requiredAcStatus) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-skip-v2-hash-check',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'const ok = actualSha256 === spec.sha256;',
    replacement: 'const ok = true;',
  },
  {
    id: 's5-gate-skip-qual-pins-exact',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (actualKeys.length !== expectedEntries.length) {',
    replacement: 'if (false) {',
  },
  {
    id: 's5-gate-allow-dup-pin-path',
    file: `${S5_REL}/stage5-host-gate.mjs`,
    target: 'if (seen.has(normKey)) {',
    replacement: 'if (false) {',
  },
  // stage5-batch-harness.mjs (6 mutants)
  {
    id: 's5-harness-allow-live-synthetic-key',
    file: `${S5_REL}/stage5-batch-harness.mjs`,
    target: 'throw new Error(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`);',
    replacement: 'void key;',
  },
  {
    id: 's5-harness-skip-p14-check',
    file: `${S5_REL}/stage5-batch-harness.mjs`,
    target: 'check(p14.ok, `P14_INTEGRITY_FAILED:${p14.failures.join(\';\')}`);',
    replacement: 'void p14;',
  },
  {
    id: 's5-harness-skip-batch-allowlist',
    file: `${S5_REL}/stage5-batch-harness.mjs`,
    target: "typeof batchId === 'string' && BATCH_ID_SET.has(batchId),",
    replacement: 'true,',
  },
  {
    id: 's5-harness-skip-receipt-verify',
    file: `${S5_REL}/stage5-batch-harness.mjs`,
    target: 'verifyConfirmatoryReceipt(p14.receipt, {',
    replacement: 'void ({',
  },
  {
    id: 's5-harness-skip-continuation-check',
    file: `${S5_REL}/stage5-batch-harness.mjs`,
    target: 'if (priorBatchId !== null) {',
    replacement: 'if (false && priorBatchId !== null) {',
  },
  {
    id: 's5-harness-allow-test-only-without-flag',
    file: `${S5_REL}/stage5-batch-harness.mjs`,
    target: "check(allowSyntheticForTestOnly === true, 'SYNTHETIC_TEST_ONLY_REQUIRED');",
    replacement: 'void allowSyntheticForTestOnly;',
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

function makeDisposableWorkspace() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s5-mut-'));
  const relDirs = [
    S5_REL,
    P14_REL,
    'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4',
    'calibration/region-lab/pilots/service-variability-r2',
  ];
  for (const rel of relDirs) {
    const src = path.join(ROOT, rel);
    if (fs.existsSync(src)) copyTree(src, path.join(tmp, rel));
  }
  // Copy all 43 P14 pinned files so real-disk P14 verification works inside the disposable workspace.
  const pkt = JSON.parse(fs.readFileSync(path.join(ROOT, P14_REL, 'packet.json'), 'utf8'));
  for (const row of pkt.pinnedFiles) {
    const src = path.join(ROOT, row.path);
    const dst = path.join(tmp, row.path);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      copyFileEnsured(src, dst);
    }
  }
  // Copy V2 engine sources and pinned power helper (read-only copy; never executed in tests).
  const extras = [
    'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts',
    'nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts',
    'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',
  ];
  for (const rel of extras) {
    const src = path.join(ROOT, rel);
    const dst = path.join(tmp, rel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      copyFileEnsured(src, dst);
    }
  }
  return tmp;
}

function runSuite(workDir, timeoutMs) {
  const nodePath = path.join(ROOT, 'nest-boilerplate', 'nest-boilerplate', 'node_modules');
  const testFile = path.join(workDir, S5_REL, 'stage5-prep.test.mjs');
  const t0 = performance.now();
  try {
    execFileSync(
      process.execPath,
      [`--max-old-space-size=${VERIFIER_LIMITS.nodeOldSpaceMiB}`, '--test', '--test-isolation=none', '--test-concurrency=1', testFile],
      {
        cwd: workDir,
        env: { ...process.env, NODE_PATH: nodePath },
        encoding: 'utf8',
        timeout: timeoutMs,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    return { ok: true, timedOut: false, elapsedMs: Math.round((performance.now() - t0) * 10) / 10, exitCode: 0 };
  } catch (err) {
    const timedOut = err?.code === 'ETIMEDOUT';
    const out = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`;
    const isSyntax = /SyntaxError|ERR_INVALID|ReferenceError/.test(out);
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
    throw new Error(`STAGE5_MUTATION_BASELINE_FAILED:${JSON.stringify(base)}`);
  }
  for (const m of MUTANTS) {
    const targetPath = path.join(tmp, m.file);
    const original = fs.readFileSync(targetPath, 'utf8');
    if (!original.includes(m.target)) {
      results.push({ id: m.id, file: m.file, status: 'TARGET_NOT_FOUND', killed: false });
      continue;
    }
    const mutated = original.replace(m.target, m.replacement);
    fs.writeFileSync(targetPath, mutated, 'utf8');
    const run = runSuite(tmp, VERIFIER_LIMITS.targetedMutationTimeoutMs);
    fs.writeFileSync(targetPath, original, 'utf8');
    let status = 'SURVIVED';
    if (run.timedOut) status = 'TIMEOUT';
    else if (run.isSyntax) status = 'SYNTAX_OR_REF_ERROR';
    else if (!run.ok) status = 'BEHAVIORAL';
    results.push({ id: m.id, file: m.file, status, killed: status === 'BEHAVIORAL', elapsedMs: run.elapsedMs });
  }
  const killedBehavioral = results.filter(r => r.status === 'BEHAVIORAL').length;
  const report = {
    format: 'RL_SV_STAGE5_PREP_MUTATION_REPORT_R1',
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
  const outPath = path.join(HERE, 'mutations-stage5-prep.json');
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
