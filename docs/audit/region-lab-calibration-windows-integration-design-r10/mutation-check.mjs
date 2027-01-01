// Disposable temp-dir behavioral code mutation harness for Design R10 protocol model.
// Never edits workspace files. Preserves 180/30/120 s timeouts, 256 MiB, concurrency 1.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODEL_FILE = 'design-r10-protocol-model.mjs';
const TEST_FILE = 'design-r10-protocol.test.mjs';
const SYNTAX_TIMEOUT_MS = 30000;
const BASELINE_TIMEOUT_MS = 180000;
const MUTANT_TIMEOUT_MS = 120000;

const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const MUTATIONS = [
  { id: 'wd-finish-on-resume', edits: [['        if (bufferedEarlyExit !== null) {\n          await enterCleanup(null);\n        }', '        await enterCleanup(null);']] },
  { id: 'wd-sync-only-verify', edits: [['        const verified = await port.verify();', '        const verified = port.verify();']] },
  { id: 'wd-drop-post-verify-deadline', edits: [['        if (afterVerify >= workEnd) {\n          reason ??= \'STARTUP_DEADLINE_EXCEEDED\';\n          requestTerminateTree();\n          killBrokerOnce();\n          await runFinalVerify(false, reason);\n          return;\n        }\n        trace.push(\'S3_VERIFY_OK\');', '        trace.push(\'S3_VERIFY_OK\');']] },
  { id: 'wd-drop-post-open-deadline', edits: [['        if (afterOpen >= workEnd) {\n          reason ??= \'STARTUP_DEADLINE_EXCEEDED\';\n          requestTerminateTree();\n          killBrokerOnce();\n          await runFinalVerify(false, reason);\n          return;\n        }\n        trace.push(\'S5_JOB_VERIFIED\');', '        trace.push(\'S5_JOB_VERIFIED\');']] },
  { id: 'wd-late-arm-timer', edits: [['        if (armBeforeBlocking) {\n          arm(workEnd);\n          trace.push(\'S2_TIMER_ARMED\');\n        }', '        if (armBeforeBlocking) {\n          trace.push(\'S2_TIMER_ARMED\');\n        }']] },
  { id: 'wd-reset-work-end-on-resume', edits: [['        state = \'WORK\';\n        resumeStatus = \'PENDING\';\n        if (!armBeforeBlocking) {\n          arm(workEnd);\n          trace.push(\'S2_LATE_TIMER_ARMED\');\n        }', '        state = \'WORK\';\n        resumeStatus = \'PENDING\';\n        arm(readClock() + ENGINE_WALL_MS);']] },
  { id: 'wd-allow-c4-before-c3', edits: [['        if (proof?.tempRemoved === true && proof?.nativeHandlesClosed !== true) {\n          killBrokerOnce();\n          await runFinalVerify(false, \'CLEANUP_OUT_OF_ORDER_C4_BEFORE_C3\');\n          return;\n        }', '        // mutant']] },
  { id: 'wd-allow-release-closing-handles', edits: [['        if (\n          rel?.released !== true ||\n          rel?.closedNativeHandles !== false ||\n          rel?.deletedTempDir !== false\n        ) {', '        if (rel?.released !== true) {']] },
  { id: 'wd-skip-final-verify', edits: [['        try {\n          trace.push(\'F1_FINAL_VERIFY\');\n          finalVerifyOk = (await port.verify()) === true;\n        } catch {\n          finalVerifyOk = false;\n        }', '        finalVerifyOk = true;\n        trace.push(\'F1_FINAL_VERIFY\');']] },
  { id: 'pin-disable-duplicate-handle', edits: [['    if (duplicateHandleToParent) {\n      if (failDuplicateHandle) {\n        throw new Error(\'DUPLICATE_HANDLE_FAILED\');\n      }\n      hParentPin = kernel.duplicateToParent(hPin);\n      steps.push(\'DUPLICATE_HANDLE_OK\');\n    }', '    if (failDuplicateHandle) throw new Error(\'DUPLICATE_HANDLE_FAILED\');']] },
  { id: 'pin-skip-final-pre-unlink-check', edits: [['      steps.push(\'REHASH_COLLECTION\');\n      if (faultPhase === \'PHASE1A_DURING_REHASH_CRASH\') killHelper();\n      checkHelper(\'IMMEDIATELY_BEFORE_UNLINK\');', '      steps.push(\'REHASH_COLLECTION\');\n      if (faultPhase === \'PHASE1A_DURING_REHASH_CRASH\') killHelper();']] },
  { id: 'pin-claim-raw-preserved-after-phase1b', edits: [['      rawDeleted = true; // NEVER claim raw stdout is preserved after unlinkSync!', '      rawDeleted = false;']] },
  { id: 'pin-drop-reservation-on-phase1b', edits: [['      rawDeleted = true; // NEVER claim raw stdout is preserved after unlinkSync!\n      reservationRetained = true;\n      disposed = false;\n      studyLockRetained = true;', '      rawDeleted = true; // NEVER claim raw stdout is preserved after unlinkSync!\n      reservationRetained = false;\n      disposed = false;\n      studyLockRetained = true;']] },
  { id: 'pin-swallow-release-error', edits: [['    if (releaseMode === \'THROW\' || releaseMode === \'TIMEOUT\') {\n      pinReleaseFailed = true;', '    if (false && (releaseMode === \'THROW\' || releaseMode === \'TIMEOUT\')) {\n      pinReleaseFailed = true;']] },
  { id: 'wd-disarm-before-final-verify', edits: [['        arm(finalVerifyEnd);', '        disarm();']] },
  { id: 'wd-drop-final-verify-deadline-check', edits: [['        if (nowEnd > finalVerifyEnd || nowEnd > slotEnd) {\n          reason ??= \'FINAL_BINDING_DEADLINE_EXCEEDED\';\n          requestTerminateTree();\n          killBrokerOnce();\n          settle(false, reason);\n          return;\n        }', '        // mutant']] },
  { id: 'wd-accept-exit-before-resume-ack', edits: [['        if (resumeStatus === \'CONFIRMED\') {\n          void enterCleanup(null);\n        } else if (resumeStatus === \'PENDING\') {\n          bufferedEarlyExit = parsed;\n          trace.push(\'W3_EARLY_EXIT_AWAITING_RESUME_ACK\');\n        }', '        void enterCleanup(null);']] },
  { id: 'wd-drop-late-resume-ack-check', edits: [['        if (afterResume > workEnd) {\n          resumeStatus = \'FAILED\';\n          await enterCleanup(\'RESUME_ACK_DEADLINE_EXCEEDED\');\n          return;\n        }', '        // mutant']] },
  { id: 'wd-skip-dll-hash-check', edits: [['        if (job?.dllSha256 !== QUALIFIED_V6_DLL_SHA256) {\n          throw new Error(\'JOB_DLL_HASH_INVALID\');\n        }', '        // mutant']] },
  { id: 'wd-skip-v6-limits-check', edits: [['          lim.activeProcessLimit !== EXPECTED_V6_LIMITS.activeProcessLimit', '          false']] },
  { id: 'wd-allow-duplicate-exit', edits: [
    ['        if (event.kind === \'exit\') {\n          exitCount += 1;\n          if (exitCount > 1) {\n            duplicateExitDetected = true;\n            result = null;\n            bufferedEarlyExit = null;\n            trace.push(\'W3_DUPLICATE_EXIT_REJECTED\');\n            if (state === \'WORK\') {\n              void enterCleanup(\'DUPLICATE_WORKER_EXIT\');\n            } else {\n              reason = \'DUPLICATE_WORKER_EXIT\';\n            }\n            return;\n          }\n        }', '        if (event.kind === \'exit\') { exitCount += 1; }'],
    ['      if (duplicateExitDetected || exitCount > 1) {\n        clean = false;\n        reason = \'DUPLICATE_WORKER_EXIT\';\n        result = null;\n      }', '      // mutant'],
  ] },
  { id: 'wd-skip-failure-broker-kill', edits: [['      } else if (liveness !== \'EXITED\') {\n        killBrokerOnce();\n        liveness = observeBrokerLiveness();\n      }', '      }']] },
  { id: 'wd-allow-live-broker-after-release', edits: [['        if (liveness === \'ALIVE\') {\n          clean = false;\n          reason = \'BROKER_STILL_ALIVE_AFTER_RELEASE\';\n          killBrokerOnce();\n          liveness = observeBrokerLiveness();\n        }', '        if (false) {}']] },
  { id: 'wd-treat-non-true-liveness-as-exited', edits: [['        const v = fn.call(port);\n        if (v === false) return \'EXITED\';\n        if (v === true) return \'ALIVE\';\n        return \'UNKNOWN\';', '        return fn.call(port) === true ? \'ALIVE\' : \'EXITED\';']] },
  { id: 'wd-fallback-missing-liveness-to-kill-flag', edits: [['        if (typeof fn !== \'function\') {\n          return \'UNKNOWN\';\n        }', '        if (typeof fn !== \'function\') {\n          return brokerKillAttempted ? \'EXITED\' : \'ALIVE\';\n        }']] },
  { id: 'wd-skip-token-validation', edits: [['  if (typeof sessionToken !== \'string\' || sessionToken.trim().length === 0) {\n    throw new Error(\'OBSERVER_TOKEN_REQUIRED\');\n  }', '  // mutant']] },
  { id: 'wd-read-mutable-request-token', edits: [['        if (event?.token !== sessionToken) return;', '        if (event?.token !== request?.token) return;']] },
  { id: 'wd-skip-clock-finiteness-check', edits: [['      if (typeof v !== \'number\' || !Number.isFinite(v) || v < lastNow) {', '      if (v < lastNow) {']] },
  { id: 'wd-skip-clock-monotonicity-check', edits: [['      if (typeof v !== \'number\' || !Number.isFinite(v) || v < lastNow) {', '      if (typeof v !== \'number\' || !Number.isFinite(v)) {']] },
  { id: 'wd-read-mutable-clock-end', edits: [
    ['        finalVerifyEnd = Math.min(slotEnd, cleanupEnd ?? (workEnd + CLEANUP_MAX_MS));', '        finalVerifyEnd = Math.min(clock.end, cleanupEnd ?? (workEnd + CLEANUP_MAX_MS));'],
    ['        if (nowEnd > finalVerifyEnd || nowEnd > slotEnd) {', '        if (nowEnd > finalVerifyEnd || nowEnd > clock.end) {'],
  ] },
  { id: 'wd-drop-final-verify-try-catch', edits: [
    ['      state = \'FINAL_VERIFY\';\n      try {', '      state = \'FINAL_VERIFY\';\n      {'],
    ['      } catch (err) {\n        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        requestTerminateTree();\n        killBrokerOnce();\n        settle(false, reason);\n      }', '      }'],
  ] },
  { id: 'wd-skip-s5-terminate-tree', edits: [['      } catch (err) {\n        if (done) return;\n        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        requestTerminateTree();\n        killBrokerOnce();\n        await runFinalVerify(false, reason);\n      }', '      } catch (err) {\n        if (done) return;\n        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);\n        killBrokerOnce();\n        await runFinalVerify(false, reason);\n      }']] },
  { id: 'wd-unwrapped-cleanup-arm', edits: [['      state = \'CLEANUP\';\n      reason = entryReason;\n      try {\n        const now = readClock();\n        if (now === null) {\n          cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + CLEANUP_MAX_MS);\n          reason ??= \'OBSERVER_CLOCK_INVALID\';\n          requestTerminateTree();\n          killBrokerOnce();\n          await runFinalVerify(false, reason);\n          return;\n        }\n        cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + CLEANUP_MAX_MS);\n        arm(cleanupEnd);', '      state = \'CLEANUP\';\n      reason = entryReason;\n      const now = readClock();\n      if (now === null) {\n        cleanupEnd = Math.min(slotEnd, Math.min(lastNow, workEnd) + CLEANUP_MAX_MS);\n        reason ??= \'OBSERVER_CLOCK_INVALID\';\n        requestTerminateTree();\n        killBrokerOnce();\n        await runFinalVerify(false, reason);\n        return;\n      }\n      cleanupEnd = Math.min(slotEnd, Math.min(now, workEnd) + CLEANUP_MAX_MS);\n      arm(cleanupEnd);\n      try {']] },
  { id: 'wd-skip-scheduler-cancel-validation', edits: [['      if (typeof stop !== \'function\') {\n        throw new Error(\'SCHEDULER_CANCEL_INVALID\');\n      }', '      // mutant']] },
  { id: 'wd-lookup-is-broker-alive-outside-try', edits: [['      try {\n        const fn = port?.isBrokerAlive;', '      const fn = port?.isBrokerAlive;\n      try {']] },
  { id: 'wd-lookup-kill-broker-outside-try', edits: [['      try {\n        const fn = port?.killBroker;', '      const fn = port?.killBroker;\n      try {']] },
  { id: 'wd-lookup-terminate-tree-outside-try', edits: [['      try {\n        const fn = job.terminateTree;', '      const fn = job.terminateTree;\n      try {']] },
  { id: 'wd-unguarded-error-message-lookup', edits: [['      try {\n        const msg = err?.message;', '      const msg = err?.message;\n      try {']] },
  { id: 'wd-unguarded-error-message-stringify', edits: [['      try {\n        const msg = err?.message;\n        if (msg != null) {\n          const text = typeof msg === \'string\' ? msg : String(msg);\n          if (text.length > 0) out = text;\n        }\n      } catch {\n        return fallback;\n      }', '      let msg;\n      try {\n        msg = err?.message;\n      } catch {\n        return fallback;\n      }\n      if (msg != null) {\n        const text = typeof msg === \'string\' ? msg : String(msg);\n        if (text.length > 0) out = text;\n      }']] },
  { id: 'wd-raw-error-message-in-startup-catch', edits: [['        const fallback = \'STARTUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);', '        const fallback = \'STARTUP_ERROR\';\n        reason ??= String(err?.message ?? fallback);']] },
  { id: 'wd-raw-error-message-in-cleanup-catch', edits: [['        const fallback = \'CLEANUP_ERROR\';\n        reason ??= safeErrorReason(err, fallback);', '        const fallback = \'CLEANUP_ERROR\';\n        reason ??= String(err?.message ?? fallback);']] },
  { id: 'wd-raw-error-message-in-final-verify-catch', edits: [['        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= safeErrorReason(err, fallback);', '        const fallback = \'FINAL_VERIFY_ERROR\';\n        reason ??= String(err?.message ?? fallback);']] },
  { id: 'wd-unconditional-broker-kill-on-exited', edits: [['      if (brokerKillAttempted) return;\n      if (observeBrokerLiveness() === \'EXITED\') return;', '      if (brokerKillAttempted) return;']] },
];

function runNodeTest(cwd, timeoutMs) {
  const t0 = performance.now();
  const proc = spawnSync(
    process.execPath,
    ['--max-old-space-size=256', '--test', '--test-concurrency=1', '--test-reporter=tap', path.join(cwd, TEST_FILE)],
    { encoding: 'utf8', timeout: timeoutMs }
  );
  return { proc, elapsedMs: Number((performance.now() - t0).toFixed(2)) };
}

function runMutations() {
  const srcModel = fs.readFileSync(path.join(HERE, MODEL_FILE), 'utf8').replace(/\r\n/g, '\n');
  const srcTest = fs.readFileSync(path.join(HERE, TEST_FILE), 'utf8').replace(/\r\n/g, '\n');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-win-int-r10-mut-'));
  try {
    fs.writeFileSync(path.join(tmpDir, MODEL_FILE), srcModel, 'utf8');
    fs.writeFileSync(path.join(tmpDir, TEST_FILE), srcTest, 'utf8');

    const syn = spawnSync(process.execPath, ['--check', path.join(tmpDir, MODEL_FILE)], { encoding: 'utf8', timeout: SYNTAX_TIMEOUT_MS });
    if (syn.status !== 0) throw new Error(`BASELINE_SYNTAX_ERROR:${syn.stderr}`);

    const base = runNodeTest(tmpDir, BASELINE_TIMEOUT_MS);
    if (base.proc.error || base.proc.status !== 0) {
      throw new Error(`BASELINE_TEST_FAILED:exit=${base.proc.status}\n${base.proc.stdout}\n${base.proc.stderr}`);
    }

    const results = [];
    for (const m of MUTATIONS) {
      let mutated = srcModel;
      for (const [target, replacement] of m.edits) {
        if (!mutated.includes(target)) throw new Error(`MUTATION_NEEDLE_NOT_FOUND:${m.id}`);
        mutated = mutated.replace(target, replacement);
      }
      if (mutated === srcModel) throw new Error(`MUTATION_NOOP:${m.id}`);
      fs.writeFileSync(path.join(tmpDir, MODEL_FILE), mutated, 'utf8');

      const msyn = spawnSync(process.execPath, ['--check', path.join(tmpDir, MODEL_FILE)], { encoding: 'utf8', timeout: SYNTAX_TIMEOUT_MS });
      if (msyn.status !== 0) {
        results.push({ id: m.id, classification: 'SYNTAX', elapsedMs: 0, detail: msyn.stderr.trim().slice(0, 200) });
        continue;
      }

      const run = runNodeTest(tmpDir, MUTANT_TIMEOUT_MS);
      if (run.proc.error?.code === 'ETIMEDOUT') {
        results.push({ id: m.id, classification: 'TIMEOUT', elapsedMs: run.elapsedMs, detail: 'MUTANT_TIMEOUT' });
        continue;
      }
      if (run.proc.status === 0) {
        results.push({ id: m.id, classification: 'SURVIVOR', elapsedMs: run.elapsedMs, detail: 'ALL_TESTS_PASSED' });
        continue;
      }
      const failLine = (run.proc.stdout + '\n' + run.proc.stderr)
        .split(/\r?\n/)
        .find(l => l.startsWith('not ok ') || l.includes('ERR_ASSERTION') || l.includes('AssertionError')) ?? 'NON_ZERO_EXIT';
      results.push({ id: m.id, classification: 'BEHAVIORAL', elapsedMs: run.elapsedMs, detail: failLine.trim().slice(0, 200) });
    }

    const behavioralCount = results.filter(r => r.classification === 'BEHAVIORAL').length;
    const out = {
      format: 'RL_SV_CONFIRMATORY_WINDOWS_INTEGRATION_DESIGN_MUTATIONS_R10',
      executedAt: new Date().toISOString(),
      modelSha256: sha256File(path.join(HERE, MODEL_FILE)),
      testSha256: sha256File(path.join(HERE, TEST_FILE)),
      limits: { baselineTimeoutMs: BASELINE_TIMEOUT_MS, syntaxTimeoutMs: SYNTAX_TIMEOUT_MS, mutantTimeoutMs: MUTANT_TIMEOUT_MS, nodeOldSpaceMiB: 256, testConcurrency: 1 },
      baselineDurationMs: base.elapsedMs,
      totalMutations: results.length,
      behavioralDetected: behavioralCount,
      survivors: results.filter(r => r.classification === 'SURVIVOR').length,
      syntaxErrors: results.filter(r => r.classification === 'SYNTAX').length,
      timeouts: results.filter(r => r.classification === 'TIMEOUT').length,
      results,
    };
    fs.writeFileSync(path.join(HERE, 'mutations.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({
      baselineDurationMs: out.baselineDurationMs,
      totalMutations: out.totalMutations,
      behavioralDetected: out.behavioralDetected,
      survivors: out.survivors,
      syntaxErrors: out.syntaxErrors,
      timeouts: out.timeouts,
    }, null, 2));
    if (behavioralCount !== results.length) process.exitCode = 1;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runMutations();
