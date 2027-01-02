// Disposable temp-dir behavioral mutation harness for Stage 2A R1.3.3 (44 targeted mutations).
// Never edits workspace files. Preserves 180/30/120 s timeouts, 256 MiB, concurrency 1.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R133_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3';
const AUD_REL = 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.3';
const TEST_FILE = 'stage2a-windows-integration.test.mjs';

const SYNTAX_TIMEOUT_MS = 30000;
const BASELINE_TIMEOUT_MS = 180000;
const MUTANT_TIMEOUT_MS = 120000;
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const MUTATIONS = [
  // parent-watchdog.mjs (14)
  { id: 'pw-allow-unqualified-live-port', file: `${R133_REL}/parent-watchdog.mjs`, target: '    check(isWatchdogPortLiveQualified(port), \'LIVE_WIN32_BROKER_UNQUALIFIED\');', replace: '    // mutant' },
  { id: 'pw-skip-token-validation', file: `${R133_REL}/parent-watchdog.mjs`, target: '  if (typeof sessionToken !== \'string\' || sessionToken.trim().length === 0) {\n    throw new Error(\'OBSERVER_TOKEN_REQUIRED\');\n  }', replace: '  // mutant' },
  { id: 'pw-skip-clock-finiteness', file: `${R133_REL}/parent-watchdog.mjs`, target: '      if (typeof v !== \'number\' || !Number.isFinite(v) || v < lastNow) {', replace: '      if (v < lastNow) {' },
  { id: 'pw-skip-clock-monotonic', file: `${R133_REL}/parent-watchdog.mjs`, target: '      if (typeof v !== \'number\' || !Number.isFinite(v) || v < lastNow) {', replace: '      if (typeof v !== \'number\' || !Number.isFinite(v)) {' },
  { id: 'pw-skip-s5-dll-hash', file: `${R133_REL}/parent-watchdog.mjs`, target: '        if (job?.dllSha256 !== QUALIFIED_V6_DLL_SHA256) {\n          throw new Error(\'JOB_DLL_HASH_INVALID\');\n        }', replace: '        // mutant' },
  { id: 'pw-skip-s5-terminate-tree', file: `${R133_REL}/parent-watchdog.mjs`, target: '        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        requestTerminateTree();\n        killBrokerOnce();', replace: '        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        killBrokerOnce();' },
  { id: 'pw-allow-c4-before-c3', file: `${R133_REL}/parent-watchdog.mjs`, target: '        if (proof?.tempRemoved === true && proof?.nativeHandlesClosed !== true) {\n          killBrokerOnce();\n          await runFinalVerify(false, \'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3\');\n          return;\n        }', replace: '        // mutant' },
  { id: 'pw-unwrapped-cleanup-arm', file: `${R133_REL}/parent-watchdog.mjs`, target: '      state = \'CLEANUP\';\n      reason = entryReason;\n      try {\n        const now = readClock();\n        if (now === null) {\n          cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + L.cleanupMaxMs);\n          reason ??= \'OBSERVER_CLOCK_INVALID\';\n          requestTerminateTree();\n          killBrokerOnce();\n          await runFinalVerify(false, reason);\n          return;\n        }\n        cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + L.cleanupMaxMs);\n        arm(cleanupEnd);', replace: '      state = \'CLEANUP\';\n      reason = entryReason;\n      const now = readClock();\n      if (now === null) {\n        cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + L.cleanupMaxMs);\n        reason ??= \'OBSERVER_CLOCK_INVALID\';\n        requestTerminateTree();\n        killBrokerOnce();\n        await runFinalVerify(false, reason);\n        return;\n      }\n      cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + L.cleanupMaxMs);\n      arm(cleanupEnd);\n      try {' },
  { id: 'pw-skip-cancel-handle-check', file: `${R133_REL}/parent-watchdog.mjs`, target: '      if (typeof stop !== \'function\') {\n        throw new Error(\'SCHEDULER_CANCEL_INVALID\');\n      }', replace: '      // mutant' },
  { id: 'pw-unconditional-kill-on-exited', file: `${R133_REL}/parent-watchdog.mjs`, target: '      if (brokerKillAttempted) return;\n      if (observeBrokerLiveness() === \'EXITED\') return;', replace: '      if (brokerKillAttempted) return;' },
  { id: 'pw-raw-err-msg-f1', file: `${R133_REL}/parent-watchdog.mjs`, target: '        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= safeErrorReason(err, fallback);', replace: '        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= String(err?.message ?? fallback);' },
  { id: 'pw-lookup-is-broker-alive-outside-try', file: `${R133_REL}/parent-watchdog.mjs`, target: '      try {\n        const fn = port?.isBrokerAlive;', replace: '      const fn = port?.isBrokerAlive;\n      try {' },
  { id: 'pw-skip-c3-peak-commit-check', file: `${R133_REL}/parent-watchdog.mjs`, target: '          proof?.peakCommitOk !== true ||', replace: '          false ||' },
  { id: 'pw-skip-shutdown-cancel-waiters', file: `${R133_REL}/parent-watchdog.mjs`, target: '      while (cancelWaiters.length > 0) {\n        const fn = cancelWaiters.shift();\n        try { fn(); } catch { /* best-effort cancel */ }\n      }', replace: '      // mutant' },

  // windows-v6-broker-port.mjs (11)
  { id: 'bp-allow-real-process-launch', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '  check(syntheticTestOnly === true, \'STAGE2A_REAL_PROCESS_LAUNCH_FORBIDDEN\');', replace: '  // mutant' },
  { id: 'bp-allow-256mib-child-heap', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '  childMaxOldSpaceMiB: 128,', replace: '  childMaxOldSpaceMiB: 256,' },
  { id: 'bp-skip-peak-commit-cap', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '    peak <= WINDOWS_BROKER_CONTRACT.maxObservedPeakJobCommitBytes &&', replace: '    true &&' },
  { id: 'bp-skip-peak-commit-ok-flag', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '    snap.peakCommitOk === true', replace: '    true' },
  { id: 'bp-default-omitted-limits', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '      limits: ready?.limits ?? null,', replace: '      limits: ready?.limits ?? { ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true },' },
  { id: 'bp-allow-absent-remote-verify', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '      if (typeof transport.verifyBindings !== \'function\') {\n        return false;\n      }', replace: '      if (typeof transport.verifyBindings !== \'function\') {\n        return true;\n      }' },
  { id: 'bp-ignore-verify-bindings-false', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '        reply.verified === true &&', replace: '        true &&' },
  { id: 'bp-allow-exit-leaking-path', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '    check(!(\'commandLine\' in obj) && !(\'stdoutPath\' in obj) && !(\'stderrPath\' in obj), \'BROKER_EXIT_LEAKS_PATH_OR_CMD\');', replace: '    // mutant' },
  { id: 'bp-drop-event-to-kind-exit', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: 'const EVENT_TO_KIND = freeze({\n  exit: \'exit\',', replace: 'const EVENT_TO_KIND = freeze({\n  exit: \'bad_kind\',' },
  { id: 'bp-skip-delayed-shutdown-poll', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '    while (!cancelled && isCancelled?.() !== true) {', replace: '    if (false) {' },
  { id: 'bp-trust-wait-for-exit-while-alive', file: `${R133_REL}/windows-v6-broker-port.mjs`, target: '      const finalLiv = readLiveness();\n      return { ok: finalLiv === \'EXITED\', ackOk: true, exited: finalLiv === \'EXITED\', liveness: finalLiv };', replace: '      return { ok: true, ackOk: true, exited: true, liveness: \'EXITED\' };' },

  // windows-pin-provider.mjs (9)
  { id: 'pp-allow-real-pin-helper', file: `${R133_REL}/windows-pin-provider.mjs`, target: '  check(syntheticTestOnly === true, \'STAGE2A_REAL_PIN_HELPER_FORBIDDEN\');', replace: '  // mutant' },
  { id: 'pp-skip-duplicate-handle-check', file: `${R133_REL}/windows-pin-provider.mjs`, target: '        check(acq.duplicatesHandleIntoParent === true && acq.hParentPin != null && acq.hParentPin !== 0, \'DUPLICATE_HANDLE_REQUIRED\');', replace: '        // mutant' },
  { id: 'pp-skip-check-pin-id-match', file: `${R133_REL}/windows-pin-provider.mjs`, target: '          chk.pinId === pinId &&', replace: '          true &&' },
  { id: 'pp-skip-release-parent-handle-closed', file: `${R133_REL}/windows-pin-provider.mjs`, target: '          rel.parentHandleClosed !== true ||', replace: '          false ||' },
  { id: 'pp-skip-acquire-recovery-release', file: `${R133_REL}/windows-pin-provider.mjs`, target: '          if (acq.ok === true && hasPinId && mayHoldDup) {', replace: '          if (false) {' },
  { id: 'pp-drop-uncertain-flag-on-acquire-throw', file: `${R133_REL}/windows-pin-provider.mjs`, target: '          wrapped.manualAuditRequired = true;', replace: '          wrapped.manualAuditRequired = false;' },
  { id: 'pp-accept-generic-ok-false-no-proof', file: `${R133_REL}/windows-pin-provider.mjs`, target: '            acq.duplicatedIntoParent === false &&\n            acq.duplicatesHandleIntoParent !== true &&\n            isZeroOrAbsentHandle(acq.hParentPin) &&\n            acq.helperHandleClosed === true', replace: '            true' },
  { id: 'pp-ignore-contradictory-hparentpin', file: `${R133_REL}/windows-pin-provider.mjs`, target: '          if (acq.duplicatedIntoParent === false && hasNonZeroHandle(acq.hParentPin)) {', replace: '          if (false) {' },
  { id: 'pp-ignore-helper-rollback-parent-false', file: `${R133_REL}/windows-pin-provider.mjs`, target: '            acq.duplicatedIntoParent === true &&\n            acq.parentHandleClosed === true &&\n            acq.helperHandleClosed === true &&', replace: '            acq.duplicatedIntoParent === true &&' },

  // storage-store.mjs (3)
  { id: 'ss-swallow-pin-release-error', file: `${R133_REL}/storage-store.mjs`, target: '            pinReleaseFailed = true;\n            manualAuditRequired = true;\n            disposed = false;', replace: '            return disposeResult;' },
  { id: 'ss-drop-helper-unavailable-convergence', file: `${R133_REL}/storage-store.mjs`, target: '            cleanupOutcome = \'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED\';', replace: '            cleanupOutcome = \'POST_UNLINK_PIN_BREACHED_RAW_DELETED\';' },
  { id: 'ss-drop-acquire-uncertain-outcome', file: `${R133_REL}/storage-store.mjs`, target: '          cleanupOutcome = \'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN\';', replace: '          cleanupOutcome = \'DISPOSED_VERIFIED_CLEAN\';' },

  // runner.mjs (1)
  { id: 'rn-allow-live-win-supervised-slot', file: `${R133_REL}/runner.mjs`, target: '  if (!allowSynthetic) {\n    check(false, \'LIVE_WIN32_BROKER_UNQUALIFIED\');\n  }', replace: '  // mutant' },

  // C# native source candidates (6)
  { id: 'cs-broker-weaken-flags', file: `${R133_REL}/native/V6WatchdogBroker.cs`, target: 'public const uint ExpectedFlags = 0x2308U;', replace: 'public const uint ExpectedFlags = 0x2300U;' },
  { id: 'cs-broker-drop-shutdown-loop-check', file: `${R133_REL}/native/V6WatchdogBroker.cs`, target: 'while (!session.ShutdownRequested && (line = Console.In.ReadLine()) != null)', replace: 'while ((line = Console.In.ReadLine()) != null)' },
  { id: 'cs-pin-add-share-write', file: `${R133_REL}/native/Win32CollectionPinHelper.cs`, target: 'public const uint FILE_SHARE_READ = 0x00000001U;', replace: 'public const uint FILE_SHARE_WRITE = 0x00000002U;\n        public const uint FILE_SHARE_READ = 0x00000001U;' },
  { id: 'cs-pin-drop-duplicate-same-access', file: `${R133_REL}/native/Win32CollectionPinHelper.cs`, target: 'public const uint DUPLICATE_SAME_ACCESS = 0x00000002U;', replace: 'public const uint DUPLICATE_SAME_ACCESS = 0x00000000U;' },
  { id: 'cs-pin-default-dup-closed-true', file: `${R133_REL}/native/Win32CollectionPinHelper.cs`, target: 'bool dupClosed = false;', replace: 'bool dupClosed = true;' },
  { id: 'cs-pin-drop-acquire-rollback-fields', file: `${R133_REL}/native/Win32CollectionPinHelper.cs`, target: 'bool parentClosed = !duplicatedIntoParent;', replace: 'bool parentClosed = true;' },
];

function runTest(tmpRoot, timeoutMs, namePattern = null) {
  const args = [
    '--max-old-space-size=256',
    '--test',
    '--test-isolation=none',
    '--test-concurrency=1',
    '--test-reporter=tap',
  ];
  if (namePattern) args.push(`--test-name-pattern=${namePattern}`);
  args.push(path.join(tmpRoot, AUD_REL, TEST_FILE));
  const t0 = performance.now();
  const nodePath = path.join(ROOT, 'nest-boilerplate/nest-boilerplate/node_modules');
  const proc = spawnSync(process.execPath, args, {
    cwd: tmpRoot,
    encoding: 'utf8',
    timeout: timeoutMs,
    env: { ...process.env, NODE_PATH: nodePath },
  });
  return { proc, elapsedMs: Number((performance.now() - t0).toFixed(2)) };
}

function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a133-mut-'));
  try {
    const copyDirs = [
      'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3',
      'calibration/region-lab/pilots/service-variability-r3-eng',
      'calibration/region-lab/pilots/service-variability-r2',
      'calibration/region-lab/pilots/service-variability-followup-r1',
      'calibration/region-lab/pilots/service-variability-followup-exec-r1',
      'calibration/region-lab/pilots/service-variability-diagnostics-r1',
      'calibration/region-lab/pilots/service-variability-confirmatory-r1',
      'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.3',
      'docs/audit/region-lab-calibration-confirmatory-design-r1',
    ];
    for (const rel of copyDirs) {
      const src = path.join(ROOT, rel);
      if (fs.existsSync(src)) {
        fs.cpSync(src, path.join(tmpRoot, rel), { recursive: true });
      }
    }

    const base = runTest(tmpRoot, BASELINE_TIMEOUT_MS);
    if (base.proc.error || base.proc.status !== 0) {
      throw new Error(`BASELINE_FAILED:exit=${base.proc.status}\n${base.proc.stdout}\n${base.proc.stderr}`);
    }

    const results = [];
    for (const m of MUTATIONS) {
      const fp = path.join(tmpRoot, m.file);
      const original = fs.readFileSync(fp, 'utf8');
      const norm = original.replace(/\r\n/g, '\n');
      if (!norm.includes(m.target)) throw new Error(`NEEDLE_NOT_FOUND:${m.id}`);
      const mutated = norm.replace(m.target, m.replace);
      if (mutated === norm) throw new Error(`MUTATION_NOOP:${m.id}`);

      fs.writeFileSync(fp, mutated, 'utf8');
      try {
        if (m.file.endsWith('.mjs')) {
          const syn = spawnSync(process.execPath, ['--check', fp], { encoding: 'utf8', timeout: SYNTAX_TIMEOUT_MS });
          if (syn.status !== 0) {
            results.push({ id: m.id, classification: 'SYNTAX', elapsedMs: 0, detail: syn.stderr.trim().slice(0, 200) });
            continue;
          }
        }
        let run = runTest(tmpRoot, MUTANT_TIMEOUT_MS, 'S2A-(0[1-9]|1[1-7])');
        let totalElapsedMs = run.elapsedMs;
        if (run.proc.error?.code !== 'ETIMEDOUT' && run.proc.status === 0) {
          const remainingMs = Math.max(1000, Math.floor(MUTANT_TIMEOUT_MS - totalElapsedMs));
          const fullRun = runTest(tmpRoot, remainingMs);
          totalElapsedMs = Number((totalElapsedMs + fullRun.elapsedMs).toFixed(2));
          run = { proc: fullRun.proc, elapsedMs: totalElapsedMs };
        }
        if (run.proc.error?.code === 'ETIMEDOUT') {
          results.push({ id: m.id, classification: 'TIMEOUT', elapsedMs: totalElapsedMs, detail: 'MUTANT_TIMEOUT' });
          continue;
        }
        if (run.proc.status === 0) {
          results.push({ id: m.id, classification: 'SURVIVOR', elapsedMs: totalElapsedMs, detail: 'ALL_TESTS_PASSED' });
          continue;
        }
        const failLine = (run.proc.stdout + '\n' + run.proc.stderr)
          .split(/\r?\n/)
          .find(l => l.startsWith('not ok ') || l.includes('ERR_ASSERTION') || l.includes('AssertionError')) ?? 'NON_ZERO_EXIT';
        results.push({ id: m.id, classification: 'BEHAVIORAL', elapsedMs: totalElapsedMs, detail: failLine.trim().slice(0, 200) });
      } finally {
        fs.writeFileSync(fp, original, 'utf8');
      }
    }

    const behavioralDetected = results.filter(r => r.classification === 'BEHAVIORAL').length;
    const out = {
      format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_MUTATIONS_R1_3_3',
      executedAt: new Date().toISOString(),
      limits: { baselineTimeoutMs: BASELINE_TIMEOUT_MS, syntaxTimeoutMs: SYNTAX_TIMEOUT_MS, mutantTimeoutMs: MUTANT_TIMEOUT_MS, nodeOldSpaceMiB: 256, testConcurrency: 1 },
      baselineDurationMs: base.elapsedMs,
      totalMutations: results.length,
      behavioralDetected,
      survivors: results.filter(r => r.classification === 'SURVIVOR').length,
      syntaxErrors: results.filter(r => r.classification === 'SYNTAX').length,
      timeouts: results.filter(r => r.classification === 'TIMEOUT').length,
      results,
    };
    const outPath = path.join(HERE, 'mutations-stage2a.json');
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({
      baselineDurationMs: out.baselineDurationMs,
      totalMutations: out.totalMutations,
      behavioralDetected: out.behavioralDetected,
      survivors: out.survivors,
      syntaxErrors: out.syntaxErrors,
      timeouts: out.timeouts,
      mutationsSha256: sha256File(outPath),
    }, null, 2));
    if (behavioralDetected !== results.length) process.exitCode = 1;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
