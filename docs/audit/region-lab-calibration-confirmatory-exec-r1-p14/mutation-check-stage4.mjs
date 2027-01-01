// Stage 4 targeted behavioral mutation harness (25 mutants over hardened R1.4 live-qualification gates
// and P14 launcher fail-closed checks). Operates strictly on disposable temp copies under os.tmpdir().
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { VERIFIER_LIMITS } from './verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R14_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4';
const P14_REL = 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14';

const MUTANTS = [
  // stage4-qualification-pins.mjs (8 mutants)
  {
    id: 's4-pins-skip-plain-object-check',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: 'return proto === Object.prototype || proto === null;',
    replacement: 'return true;',
  },
  {
    id: 's4-pins-allow-getter-descriptor',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "if (!desc || 'get' in desc || 'set' in desc || typeof desc.value !== 'string' || desc.value !== expected) {",
    replacement: "if (typeof proof[key] !== 'string' || proof[key] !== expected) {",
  },
  {
    id: 's4-pins-skip-broker-exe-hash',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "  ['qualifiedV6BrokerExeSha256', STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256],",
    replacement: '  // removed qualifiedV6BrokerExeSha256 pin',
  },
  {
    id: 's4-pins-skip-broker-cs-hash',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "  ['qualifiedV6BrokerCsSha256', STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerCsSha256],",
    replacement: '  // removed qualifiedV6BrokerCsSha256 pin',
  },
  {
    id: 's4-pins-skip-pin-exe-hash',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "  ['qualifiedPinHelperExeSha256', STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256],",
    replacement: '  // removed qualifiedPinHelperExeSha256 pin',
  },
  {
    id: 's4-pins-skip-pin-cs-hash',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "  ['qualifiedPinHelperCsSha256', STAGE4_QUALIFICATION_PINS.qualifiedPinHelperCsSha256],",
    replacement: '  // removed qualifiedPinHelperCsSha256 pin',
  },
  {
    id: 's4-pins-skip-stage3-hash',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "  ['stage3VerificationSha256', STAGE4_QUALIFICATION_PINS.stage3VerificationSha256],",
    replacement: '  // removed stage3VerificationSha256 pin',
  },
  {
    id: 's4-pins-allow-forward-slash-path',
    file: `${R14_REL}/stage4-qualification-pins.mjs`,
    target: "if (typeof p !== 'string' || !/^[A-Za-z]:\\\\/.test(p) || p.includes('/')) {",
    replacement: "if (typeof p !== 'string' || !/^[A-Za-z]:\\\\/.test(p)) {",
  },
  // parent-watchdog.mjs (4 mutants)
  {
    id: 's4-watchdog-allow-synth-upgrade',
    file: `${R14_REL}/parent-watchdog.mjs`,
    target: "throw new Error('WATCHDOG_PORT_ALREADY_REGISTERED_SYNTHETIC');",
    replacement: 'void existing;',
  },
  {
    id: 's4-watchdog-allow-synth-flag-live',
    file: `${R14_REL}/parent-watchdog.mjs`,
    target: "throw new Error('SYNTHETIC_WATCHDOG_PORT_CANNOT_REGISTER_LIVE');",
    replacement: 'void port;',
  },
  {
    id: 's4-watchdog-accept-null-proof',
    file: `${R14_REL}/parent-watchdog.mjs`,
    target: 'verifiedProof = validateLiveBrokerQualificationProof(liveQualificationProof);',
    replacement: 'verifiedProof = liveQualificationProof ?? { stage2bVerificationSha256: "fake" };',
  },
  {
    id: 's4-watchdog-skip-live-flag-recheck',
    file: `${R14_REL}/parent-watchdog.mjs`,
    target: 'return meta?.liveWin32Qualified === true && meta?.syntheticTestOnly === false && port.syntheticOnly === false;',
    replacement: 'return meta?.liveWin32Qualified === true && meta?.syntheticTestOnly === false;',
  },
  // storage-store.mjs (3 mutants)
  {
    id: 's4-store-allow-synth-pin-upgrade',
    file: `${R14_REL}/storage-store.mjs`,
    target: "throw new Error('PIN_PROVIDER_ALREADY_REGISTERED_SYNTHETIC');",
    replacement: 'void existing;',
  },
  {
    id: 's4-store-allow-synth-pin-flag-live',
    file: `${R14_REL}/storage-store.mjs`,
    target: "throw new Error('SYNTHETIC_PIN_PROVIDER_CANNOT_REGISTER_LIVE');",
    replacement: 'void provider;',
  },
  {
    id: 's4-store-accept-null-pin-proof',
    file: `${R14_REL}/storage-store.mjs`,
    target: 'verifiedProof = validateLivePinQualificationProof(liveQualificationProof);',
    replacement: 'verifiedProof = liveQualificationProof ?? { stage2bVerificationSha256: "fake" };',
  },
  // windows-v6-broker-port.mjs (5 mutants)
  {
    id: 's4-broker-allow-injected-doubles',
    file: `${R14_REL}/windows-v6-broker-port.mjs`,
    target: "throw new Error('LIVE_BROKER_INJECTED_DOUBLE_FORBIDDEN');",
    replacement: 'void usesInjectedDoubles;',
  },
  {
    id: 's4-broker-port-skip-artifact-hash',
    file: `${R14_REL}/windows-v6-broker-port.mjs`,
    target: 'check(actualSha === expectedSha, `LIVE_BROKER_ARTIFACT_HASH_MISMATCH:${label}`);',
    replacement: 'void actualSha; void expectedSha;',
  },
  {
    id: 's4-broker-injected-marked-live',
    file: `${R14_REL}/windows-v6-broker-port.mjs`,
    target: 'if (usesInjectedDoubles) {',
    replacement: 'if (false && usesInjectedDoubles) {',
  },
  {
    id: 's4-broker-skip-lstat-unsafe',
    file: `${R14_REL}/windows-v6-broker-port.mjs`,
    target: 'check(!st.isSymbolicLink() && st.isFile(), `HASH_TARGET_UNSAFE:${filePath}`);',
    replacement: 'void st;',
  },
  {
    id: 's4-observer-skip-allowance-check',
    file: `${R14_REL}/windows-v6-broker-port.mjs`,
    target: 'check(observedPostAckMs <= supervisorAckAllowanceMs, `SUPERVISOR_ACK_ALLOWANCE_EXCEEDED:${observedPostAckMs}`);',
    replacement: 'void observedPostAckMs;',
  },
  // windows-pin-provider.mjs (3 mutants)
  {
    id: 's4-pin-allow-injected-doubles',
    file: `${R14_REL}/windows-pin-provider.mjs`,
    target: "throw new Error('LIVE_PIN_INJECTED_DOUBLE_FORBIDDEN');",
    replacement: 'void usesInjectedDoubles;',
  },
  {
    id: 's4-pin-bridge-skip-exe-hash',
    file: `${R14_REL}/windows-pin-provider.mjs`,
    target: 'actualExeSha === STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,',
    replacement: 'true,',
  },
  {
    id: 's4-pin-injected-marked-live',
    file: `${R14_REL}/windows-pin-provider.mjs`,
    target: 'syntheticTestOnly: usesInjectedDoubles,',
    replacement: 'syntheticTestOnly: false,',
  },
  // run-confirmatory-live.mjs (2 mutants)
  {
    id: 's4-launcher-skip-qualification-pins',
    file: `${P14_REL}/run-confirmatory-live.mjs`,
    target: 'packet.qualificationPins[k] === v,',
    replacement: 'true,',
  },
  {
    id: 's4-launcher-skip-receipt-verify',
    file: `${P14_REL}/run-confirmatory-live.mjs`,
    target: 'verifyConfirmatoryReceipt(receipt, {',
    replacement: 'void ({',
  },
];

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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s4-mut-'));
  const relDirs = [
    R14_REL,
    P14_REL,
    'calibration/region-lab/pilots/service-variability-r2',
    'calibration/region-lab/pilots/service-variability-r3-eng',
    'calibration/region-lab/pilots/service-variability-r3-eng-v3',
    'calibration/region-lab/pilots/service-variability-followup-r1',
    'calibration/region-lab/pilots/service-variability-followup-exec-r1',
    'calibration/region-lab/pilots/service-variability-diagnostics-r1',
    'docs/audit/region-lab-calibration-confirmatory-design-r1',
    'docs/audit/region-lab-calibration-windows-integration-design-r10',
    'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5',
    'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3',
    'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5',
  ];
  for (const rel of relDirs) {
    const src = path.join(ROOT, rel);
    if (fs.existsSync(src)) copyTree(src, path.join(tmp, rel));
  }
  return tmp;
}

function runSuite(workDir, timeoutMs) {
  const nodePath = path.join(ROOT, 'nest-boilerplate', 'nest-boilerplate', 'node_modules');
  const testFile = path.join(workDir, P14_REL, 'stage4-promotion.test.mjs');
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
      snippet: out.slice(0, 600),
    };
  }
}

const tmp = makeDisposableWorkspace();
const results = [];
try {
  const base = runSuite(tmp, VERIFIER_LIMITS.mutationBaselineTimeoutMs);
  if (!base.ok) {
    throw new Error(`STAGE4_MUTATION_BASELINE_FAILED:${JSON.stringify(base)}`);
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
    format: 'RL_SV_STAGE4_MUTATION_REPORT_R1',
    baselineElapsedMs: base.elapsedMs,
    total: results.length,
    killedBehavioral,
    survivors: results.filter(r => r.status === 'SURVIVED').map(r => r.id),
    nonBehavioral: results.filter(r => r.status !== 'BEHAVIORAL').map(r => ({ id: r.id, status: r.status })),
    results,
  };
  const outPath = path.join(HERE, 'mutations-stage4.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ total: report.total, killedBehavioral, baselineElapsedMs: base.elapsedMs, nonBehavioral: report.nonBehavioral }, null, 2));
  if (killedBehavioral !== report.total) process.exit(1);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
