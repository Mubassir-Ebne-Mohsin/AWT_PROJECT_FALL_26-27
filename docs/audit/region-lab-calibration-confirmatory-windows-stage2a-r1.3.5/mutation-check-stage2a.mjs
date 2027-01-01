// Disposable temp-dir behavioral mutation harness for Stage 2A R1.3.5 (64 targeted mutations).
// Never edits workspace files. Preserves 180/30/120 s timeouts, 256 MiB, concurrency 1.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R135_REL = 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5';
const AUD_REL = 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5';
const TEST_FILE = 'stage2a-windows-integration.test.mjs';

const SYNTAX_TIMEOUT_MS = 30000;
const BASELINE_TIMEOUT_MS = 180000;
const MUTANT_TIMEOUT_MS = 120000;
const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const MUTATIONS = [
  // parent-watchdog.mjs — 14 preserved + 2 new (16)
  { id: 'pw-allow-unqualified-live-port', file: `${R135_REL}/parent-watchdog.mjs`, target: '    check(isWatchdogPortLiveQualified(port), \'LIVE_WIN32_BROKER_UNQUALIFIED\');', replace: '    // mutant' },
  { id: 'pw-skip-token-validation', file: `${R135_REL}/parent-watchdog.mjs`, target: '  if (typeof sessionToken !== \'string\' || sessionToken.trim().length === 0) {\n    throw new Error(\'OBSERVER_TOKEN_REQUIRED\');\n  }', replace: '  // mutant' },
  { id: 'pw-skip-clock-finiteness', file: `${R135_REL}/parent-watchdog.mjs`, target: '      if (typeof v !== \'number\' || !Number.isFinite(v) || v < lastNow) {', replace: '      if (v < lastNow) {' },
  { id: 'pw-skip-clock-monotonic', file: `${R135_REL}/parent-watchdog.mjs`, target: '      if (typeof v !== \'number\' || !Number.isFinite(v) || v < lastNow) {', replace: '      if (typeof v !== \'number\' || !Number.isFinite(v)) {' },
  { id: 'pw-skip-s5-dll-hash', file: `${R135_REL}/parent-watchdog.mjs`, target: '        if (job?.dllSha256 !== QUALIFIED_V6_DLL_SHA256) {\n          throw new Error(\'JOB_DLL_HASH_INVALID\');\n        }', replace: '        // mutant' },
  { id: 'pw-skip-s5-terminate-tree', file: `${R135_REL}/parent-watchdog.mjs`, target: '        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        requestTerminateTree();\n        killBrokerOnce();', replace: '        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        killBrokerOnce();' },
  { id: 'pw-allow-c4-before-c3', file: `${R135_REL}/parent-watchdog.mjs`, target: '        if (proof?.tempRemoved === true && proof?.nativeHandlesClosed !== true) {\n          killBrokerOnce();\n          await runFinalVerify(false, \'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3\');\n          return;\n        }', replace: '        // mutant' },
  { id: 'pw-unwrapped-cleanup-arm', file: `${R135_REL}/parent-watchdog.mjs`, target: '      state = \'CLEANUP\';\n      reason = entryReason;\n      try {\n        const now = readClock();\n        if (now === null) {\n          cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + L.cleanupMaxMs);\n          reason ??= \'OBSERVER_CLOCK_INVALID\';\n          requestTerminateTree();\n          killBrokerOnce();\n          await runFinalVerify(false, reason);\n          return;\n        }\n        cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + L.cleanupMaxMs);\n        arm(cleanupEnd);', replace: '      state = \'CLEANUP\';\n      reason = entryReason;\n      const now = readClock();\n      if (now === null) {\n        cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + L.cleanupMaxMs);\n        reason ??= \'OBSERVER_CLOCK_INVALID\';\n        requestTerminateTree();\n        killBrokerOnce();\n        await runFinalVerify(false, reason);\n        return;\n      }\n      cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + L.cleanupMaxMs);\n      arm(cleanupEnd);\n      try {' },
  { id: 'pw-skip-cancel-handle-check', file: `${R135_REL}/parent-watchdog.mjs`, target: '      if (typeof stop !== \'function\') {\n        throw new Error(\'SCHEDULER_CANCEL_INVALID\');\n      }', replace: '      // mutant' },
  { id: 'pw-unconditional-kill-on-exited', file: `${R135_REL}/parent-watchdog.mjs`, target: '      if (brokerKillAttempted) return;\n      if (observeBrokerLiveness() === \'EXITED\') return;', replace: '      if (brokerKillAttempted) return;' },
  { id: 'pw-raw-err-msg-f1', file: `${R135_REL}/parent-watchdog.mjs`, target: '        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= safeErrorReason(err, fallback);', replace: '        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= String(err?.message ?? fallback);' },
  { id: 'pw-lookup-is-broker-alive-outside-try', file: `${R135_REL}/parent-watchdog.mjs`, target: '      try {\n        const fn = port?.isBrokerAlive;', replace: '      const fn = port?.isBrokerAlive;\n      try {' },
  { id: 'pw-skip-c3-peak-commit-check', file: `${R135_REL}/parent-watchdog.mjs`, target: '          proof?.peakCommitOk !== true ||', replace: '          false ||' },
  { id: 'pw-skip-shutdown-cancel-waiters', file: `${R135_REL}/parent-watchdog.mjs`, target: '      while (cancelWaiters.length > 0) {\n        const fn = cancelWaiters.shift();\n        try { fn(); } catch { /* best-effort cancel */ }\n      }', replace: '      // mutant' },
  { id: 'pw-drop-async-terminate-catch', file: `${R135_REL}/parent-watchdog.mjs`, target: '        if (out != null && typeof out.then === \'function\') {\n          pendingTermination = out.then(\n            val => {\n              if (val !== true) reason ??= \'TREE_TERMINATION_FAILED\';\n              return val === true;\n            },\n            () => {\n              reason ??= \'TREE_TERMINATION_FAILED\';\n              return false;\n            }\n          );\n          return;\n        }', replace: '        // mutant' },
  { id: 'pw-drop-cleanup-snapshot-poll', file: `${R135_REL}/parent-watchdog.mjs`, target: '        if (converged || (!shouldRetry && proof?.cleanupInProgress !== true)) {', replace: '        if (true) {' },

  // windows-v6-broker-port.mjs (11)
  { id: 'bp-allow-real-process-launch', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '  check(syntheticTestOnly === true, \'STAGE2A_REAL_PROCESS_LAUNCH_FORBIDDEN\');', replace: '  // mutant' },
  { id: 'bp-allow-256mib-child-heap', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '  childMaxOldSpaceMiB: 128,', replace: '  childMaxOldSpaceMiB: 256,' },
  { id: 'bp-skip-peak-commit-cap', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '    peak <= WINDOWS_BROKER_CONTRACT.maxObservedPeakJobCommitBytes &&', replace: '    true &&' },
  { id: 'bp-skip-peak-commit-ok-flag', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '    snap.peakCommitOk === true', replace: '    true' },
  { id: 'bp-default-omitted-limits', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '      limits: ready?.limits ?? null,', replace: '      limits: ready?.limits ?? { ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true },' },
  { id: 'bp-allow-absent-remote-verify', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '      if (typeof transport.verifyBindings !== \'function\') {\n        return false;\n      }', replace: '      if (typeof transport.verifyBindings !== \'function\') {\n        return true;\n      }' },
  { id: 'bp-ignore-verify-bindings-false', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '        reply.verified === true &&', replace: '        true &&' },
  { id: 'bp-allow-exit-leaking-path', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '    check(!(\'commandLine\' in obj) && !(\'stdoutPath\' in obj) && !(\'stderrPath\' in obj), \'BROKER_EXIT_LEAKS_PATH_OR_CMD\');', replace: '    // mutant' },
  { id: 'bp-drop-event-to-kind-exit', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: 'const EVENT_TO_KIND = freeze({\n  exit: \'exit\',', replace: 'const EVENT_TO_KIND = freeze({\n  exit: \'bad_kind\',' },
  { id: 'bp-skip-delayed-shutdown-poll', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '    while (!cancelled && isCancelled?.() !== true) {', replace: '    if (false) {' },
  { id: 'bp-trust-wait-for-exit-while-alive', file: `${R135_REL}/windows-v6-broker-port.mjs`, target: '      const finalLiv = readLiveness();\n      return { ok: finalLiv === \'EXITED\', ackOk: true, exited: finalLiv === \'EXITED\', liveness: finalLiv };', replace: '      return { ok: true, ackOk: true, exited: true, liveness: \'EXITED\' };' },

  // windows-pin-provider.mjs — 17 preserved + 1 new (18)
  { id: 'pp-allow-real-pin-helper', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  check(syntheticTestOnly === true, \'STAGE2A_REAL_PIN_HELPER_FORBIDDEN\');', replace: '  // mutant' },
  { id: 'pp-skip-duplicate-handle-check', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  check(\n    acq.duplicatesHandleIntoParent === true && acq.duplicatedIntoParent !== false && isPositiveSafeHandle(acq.hParentPin),\n    \'DUPLICATE_HANDLE_REQUIRED\'\n  );', replace: '  // mutant' },
  { id: 'pp-skip-check-pin-id-match', file: `${R135_REL}/windows-pin-provider.mjs`, target: '    chk.pinId === pinId &&', replace: '    true &&' },
  { id: 'pp-skip-release-parent-handle-closed', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (rel.parentHandleClosed !== true) {', replace: '  if (false) {' },
  { id: 'pp-skip-acquire-recovery-release', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (acq.ok === true && isNonEmptyString(acq.pinId) && mayHoldDup) {', replace: '  if (false) {' },
  { id: 'pp-drop-uncertain-flag-on-acquire-throw', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  err.manualAuditRequired = true;', replace: '  err.manualAuditRequired = false;' },
  { id: 'pp-accept-generic-ok-false-no-proof', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (\n    acq.ok === false &&\n    acq.duplicatedIntoParent === false &&\n    acq.duplicatesHandleIntoParent !== true &&\n    acq.hParentPin === 0 &&\n    acq.parentHandleClosed === true &&\n    acq.helperHandleClosed === true &&\n    acq.released !== true &&\n    acq.intact !== true\n  ) {', replace: '  if (acq.ok === false) {' },
  { id: 'pp-ignore-contradictory-hparentpin', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (\n    (reply.duplicatedIntoParent === false || reply.duplicatesHandleIntoParent === false) &&\n    hasPositiveHandle\n  ) {', replace: '  if (false) {' },
  { id: 'pp-ignore-helper-rollback-parent-false', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (\n    acq.ok === false &&\n    acq.duplicatedIntoParent === true &&\n    acq.duplicatesHandleIntoParent !== false &&\n    acq.hParentPin === 0 &&\n    acq.parentHandleClosed === true &&\n    acq.helperHandleClosed === true &&\n    acq.released !== true &&\n    acq.intact !== true\n  ) {', replace: '  if (acq.ok === false && acq.duplicatedIntoParent === true) {' },
  { id: 'pp-accept-uncertain-acquire-success', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  const acqCons = inspectReplyConsistency(acq);\n  if (!acqCons.ok) {', replace: '  const acqCons = inspectReplyConsistency(acq);\n  if (!acqCons.ok && acqCons.code !== \'HELPER_REPORTED_HANDLE_STATE_UNCERTAIN\') {' },
  { id: 'pp-accept-conflicting-dup-acquire-success', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (!acqCons.ok) {\n    throw new Error(`PIN_ACQUIRE_CONTRADICTORY:${acqCons.code}`);\n  }', replace: '  if (!acqCons.ok && acqCons.code !== \'CONTRADICTORY_DUPLICATION_FLAGS\') {\n    throw new Error(`PIN_ACQUIRE_CONTRADICTORY:${acqCons.code}`);\n  }' },
  { id: 'pp-ignore-uncertain-assert-pin-intact', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  const chkCons = inspectReplyConsistency(chk);\n  if (!chkCons.ok) {', replace: '  const chkCons = inspectReplyConsistency(chk);\n  if (!chkCons.ok && chkCons.code !== \'HELPER_REPORTED_HANDLE_STATE_UNCERTAIN\') {' },
  { id: 'pp-ignore-conflicting-dup-pre-unlink-check', file: `${R135_REL}/windows-pin-provider.mjs`, target: '    return freeze({\n      intact: false,\n      status: `PIN_CHECK_UNCERTAIN:${chkCons.code}`,', replace: '    if (chkCons.code !== \'CONTRADICTORY_DUPLICATION_FLAGS\') return freeze({\n      intact: false,\n      status: `PIN_CHECK_UNCERTAIN:${chkCons.code}`,' },
  { id: 'pp-accept-parent-closed-false-never-dup', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (reply.ok === false && reply.duplicatedIntoParent === false && reply.parentHandleClosed === false) {', replace: '  if (false) {' },
  { id: 'pp-ignore-uncertain-normal-release', file: `${R135_REL}/windows-pin-provider.mjs`, target: '        const relVerdict = validateReleaseReply(rel, pinId);\n        if (!relVerdict.ok) {', replace: '        const relVerdict = validateReleaseReply(rel, pinId);\n        if (!relVerdict.ok && relVerdict.detail !== \'HELPER_REPORTED_HANDLE_STATE_UNCERTAIN\') {' },
  { id: 'pp-ignore-uncertain-recovery-release', file: `${R135_REL}/windows-pin-provider.mjs`, target: '          const relVerdict = validateReleaseReply(rel, acq.pinId);\n          if (relVerdict.ok) {', replace: '          const relVerdict = validateReleaseReply(rel, acq.pinId);\n          if (relVerdict.ok || relVerdict.detail === \'HELPER_REPORTED_HANDLE_STATE_UNCERTAIN\') {' },
  { id: 'pp-allow-missing-closure-proof-never-dup', file: `${R135_REL}/windows-pin-provider.mjs`, target: '    acq.hParentPin === 0 &&\n    acq.parentHandleClosed === true &&\n    acq.helperHandleClosed === true &&', replace: '    true &&' },
  { id: 'pp-allow-success-with-error-field', file: `${R135_REL}/windows-pin-provider.mjs`, target: '  if (\n    (reply.ok === true || reply.intact === true || reply.released === true) &&\n    typeof reply.error === \'string\' &&\n    reply.error.trim().length > 0\n  ) {', replace: '  if (false) {' },

  // storage-store.mjs — 5 preserved + 1 new (6)
  { id: 'ss-swallow-pin-release-error', file: `${R135_REL}/storage-store.mjs`, target: '            pinHandleClosureUncertain = true;\n            pinReleaseFailed = true;\n            manualAuditRequired = true;\n            disposed = false;', replace: '            return disposeResult;' },
  { id: 'ss-drop-helper-unavailable-convergence', file: `${R135_REL}/storage-store.mjs`, target: '            cleanupOutcome = \'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED\';', replace: '            cleanupOutcome = \'POST_UNLINK_PIN_BREACHED_RAW_DELETED\';' },
  { id: 'ss-drop-acquire-uncertain-outcome', file: `${R135_REL}/storage-store.mjs`, target: '              : \'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN\';', replace: '              : \'DISPOSED_VERIFIED_CLEAN\';' },
  { id: 'ss-drop-manual-audit-on-pin-uncertain', file: `${R135_REL}/storage-store.mjs`, target: '        if (err?.pinHandleClosureUncertain === true || err?.manualAuditRequired === true) {\n          if (err?.pinHandleClosureUncertain === true) {\n            pinHandleClosureUncertain = true;\n            pinReleaseFailed = true;\n          }\n          manualAuditRequired = true;', replace: '        if (err?.pinHandleClosureUncertain === true || err?.manualAuditRequired === true) {\n          if (err?.pinHandleClosureUncertain === true) {\n            pinHandleClosureUncertain = true;\n            pinReleaseFailed = true;\n          }\n          manualAuditRequired = false;' },
  { id: 'ss-permit-unlink-after-uncertain-precheck', file: `${R135_REL}/storage-store.mjs`, target: '        verifyPinIntact(\'IMMEDIATELY_BEFORE_UNLINK\');', replace: '        // mutant' },
  { id: 'ss-drop-manual-audit-on-post-unlink-breach', file: `${R135_REL}/storage-store.mjs`, target: '          } else {\n            cleanupOutcome = \'POST_UNLINK_PIN_BREACHED_RAW_DELETED\';\n            manualAuditRequired = true;\n          }\n          if (pinAfterErr?.pinHandleClosureUncertain === true) {\n            pinHandleClosureUncertain = true;\n            pinReleaseFailed = true;\n          }\n          const wrapped = new Error(`COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK:${unitId}:${pinAfterMsg}`);\n          wrapped.manualAuditRequired = true;', replace: '          } else {\n            cleanupOutcome = \'POST_UNLINK_PIN_BREACHED_RAW_DELETED\';\n          }\n          if (pinAfterErr?.pinHandleClosureUncertain === true) {\n            pinHandleClosureUncertain = true;\n            pinReleaseFailed = true;\n          }\n          const wrapped = new Error(`COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK:${unitId}:${pinAfterMsg}`);' },

  // runner.mjs (3)
  { id: 'rn-allow-live-win-supervised-slot', file: `${R135_REL}/runner.mjs`, target: '  if (!allowSynthetic) {\n    check(false, \'LIVE_WIN32_BROKER_UNQUALIFIED\');\n  }', replace: '  // mutant' },
  { id: 'rn-release-lock-on-uncertain-acquire', file: `${R135_REL}/runner.mjs`, target: '              st.pinHandleClosureUncertain === true ||\n              st.pinReleaseFailed === true ||\n              st.manualAuditRequired === true ||\n              st.cleanupOutcome === \'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED\' ||\n              st.cleanupOutcome === \'POST_UNLINK_PIN_BREACHED_RAW_DELETED\' ||\n              st.cleanupOutcome === \'UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED\' ||\n              st.cleanupOutcome === \'POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED\' ||\n              st.cleanupOutcome === \'PIN_RELEASE_FAILED\' ||\n              st.cleanupOutcome === \'PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN\' ||\n              st.cleanupOutcome === \'PRE_UNLINK_PIN_UNCERTAIN_RAW_PRESERVED\'', replace: '              false' },
  { id: 'rn-allow-continuation-on-uncertain-closure', file: `${R135_REL}/runner.mjs`, target: '    let eligibleForContinuation = false;', replace: '    let eligibleForContinuation = true;' },

  // C# native source candidates — 6 preserved + 4 new (10)
  { id: 'cs-broker-weaken-flags', file: `${R135_REL}/native/V6WatchdogBroker.cs`, target: 'public const uint ExpectedFlags = 0x2308U;', replace: 'public const uint ExpectedFlags = 0x2300U;' },
  { id: 'cs-broker-drop-shutdown-loop-check', file: `${R135_REL}/native/V6WatchdogBroker.cs`, target: 'while (!session.ShutdownRequested && (line = Console.In.ReadLine()) != null)', replace: 'while ((line = Console.In.ReadLine()) != null)' },
  { id: 'cs-broker-reintroduce-hashset', file: `${R135_REL}/native/V6WatchdogBroker.cs`, target: 'Dictionary<string, bool> seen = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);', replace: 'HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);' },
  { id: 'cs-broker-read-bounded-oob', file: `${R135_REL}/native/V6WatchdogBroker.cs`, target: 'int toRead = Math.Min(chunk.Length, sentinelSize - total);', replace: 'int toRead = sentinelSize - total;' },
  { id: 'cs-broker-drop-terminated-stdio-close', file: `${R135_REL}/native/V6WatchdogBroker.cs`, target: 'if (terminated && hasExited && !stdioClosed)', replace: 'if (false)' },
  { id: 'cs-pin-add-share-write', file: `${R135_REL}/native/Win32CollectionPinHelper.cs`, target: 'public const uint FILE_SHARE_READ = 0x00000001U;', replace: 'public const uint FILE_SHARE_WRITE = 0x00000002U;\n        public const uint FILE_SHARE_READ = 0x00000001U;' },
  { id: 'cs-pin-drop-duplicate-same-access', file: `${R135_REL}/native/Win32CollectionPinHelper.cs`, target: 'public const uint DUPLICATE_SAME_ACCESS = 0x00000002U;', replace: 'public const uint DUPLICATE_SAME_ACCESS = 0x00000000U;' },
  { id: 'cs-pin-default-dup-closed-true', file: `${R135_REL}/native/Win32CollectionPinHelper.cs`, target: 'bool dupClosed = false;', replace: 'bool dupClosed = true;' },
  { id: 'cs-pin-drop-acquire-rollback-fields', file: `${R135_REL}/native/Win32CollectionPinHelper.cs`, target: 'bool parentClosed = !duplicatedIntoParent;', replace: 'bool parentClosed = true;' },
  { id: 'cs-pin-throw-already-active-in-try', file: `${R135_REL}/native/Win32CollectionPinHelper.cs`, target: '                if (hPin != IntPtr.Zero)\n                {\n                    return "{\\"ok\\":false,\\"error\\":\\"InvalidOperationException:PIN_ALREADY_ACTIVE\\",\\"duplicatedIntoParent\\":true,\\"hParentPin\\":0,\\"parentHandleClosed\\":false,\\"helperHandleClosed\\":false,\\"handleStateUncertain\\":true}";\n                }', replace: '                // mutant moved inside try' },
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
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s2a135-mut-'));
  try {
    const copyDirs = [
      'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5',
      'calibration/region-lab/pilots/service-variability-r3-eng',
      'calibration/region-lab/pilots/service-variability-r2',
      'calibration/region-lab/pilots/service-variability-followup-r1',
      'calibration/region-lab/pilots/service-variability-followup-exec-r1',
      'calibration/region-lab/pilots/service-variability-diagnostics-r1',
      'calibration/region-lab/pilots/service-variability-confirmatory-r1',
      'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5',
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
        let run = runTest(tmpRoot, MUTANT_TIMEOUT_MS, 'S2A-(0[1-9]|1[1-9]|2[0-4])');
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
      format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_MUTATIONS_R1_3_5',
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
