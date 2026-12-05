import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUTATION = process.env.TIMING_R2B_SCHED_MUTATION || '';

function applyMutation(source) {
  switch (MUTATION) {
    case 'R2M1_SKIP_NEXT_TICK_PRE_ARM': {
      const target =
        "      // Arm next anchored tick BEFORE current sample finishes so slow work cannot hide overlap.\n" +
        "      if (i + 1 < tickOffsetsMs.length) {\n" +
        "        armTick(i + 1);\n" +
        "      }";
      const replacement = "      // MUTATED: omitted pre-arm of next tick";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2M1');
      return source.replace(target, replacement);
    }
    case 'R2M2_DISABLE_LIVE_INFLIGHT_OVERLAP_CHECK': {
      const target = "      if (inFlightCount > 0 || isOverlap()) {";
      const replacement = "      if (false) {";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2M2');
      return source.replace(target, replacement);
    }
    case 'R2M3_DISABLE_BOUNDARY_OVERRUN_CHECK': {
      const target =
        "          if (\n" +
        "            i + 1 < tickOffsetsMs.length &&\n" +
        "            finiteR2(outcome?.completedAtMs) &&\n" +
        "            outcome.completedAtMs >= anchor + tickOffsetsMs[i + 1]\n" +
        "          ) {";
      const replacement = "          if (false) {";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2M3');
      return source.replace(target, replacement);
    }
    case 'R2M4_DISABLE_WATCHDOG_TIMER_ARM': {
      const target =
        "    timers.arm('stageb-watchdog', 'expiry', effectiveDeadlineAt, ({ entryParent }) => {\n" +
        "      trigger(pickReason(entryParent), entryParent);\n" +
        "    });";
      const replacement = "    // MUTATED: watchdog timer not armed";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2M4');
      return source.replace(target, replacement);
    }
    case 'R2M5_DISABLE_WATCHDOG_POST_RECEIPT_CHECK': {
      const target =
        "      const post = checkExpired({ inclusive: postCheckInclusive });\n" +
        "      if (post.expired) {\n" +
        "        const err = new Error(`TIMING_R2_${post.reason}`);\n" +
        "        err.watchdogReason = post.reason;\n" +
        "        throw err;\n" +
        "      }";
      const replacement = "      // MUTATED: post-receipt check removed";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2M5');
      return source.replace(target, replacement);
    }
    case 'R2M6_DISABLE_POST_FINAL_PHASE_TOTAL_CHECK': {
      const t1 =
        "    if (triggerOutcome.kind === 'settled') {\n" +
        "      if (now() - nativeValidationStartMs >= totalBudgetMs || totalWatchdog.triggered) {\n" +
        "        totalWatchdogExceeded = true;\n" +
        "      }\n" +
        "      if (phaseError) throw phaseError;\n" +
        "      return phaseValue;\n" +
        "    }";
      const r1 =
        "    if (triggerOutcome.kind === 'settled') {\n" +
        "      if (phaseError) throw phaseError;\n" +
        "      return phaseValue;\n" +
        "    }";
      const t2 =
        "    // Final post-receipt total budget check after the last phase completes\n" +
        "    if (now() - nativeValidationStartMs >= totalBudgetMs || totalWatchdog.triggered) {\n" +
        "      totalWatchdogExceeded = true;\n" +
        "    }";
      const r2 = "    // MUTATED: final post-receipt check disabled";
      const t3 =
        "  const nativeValidationElapsedMs = now() - nativeValidationStartMs;\n" +
        "  if (nativeValidationElapsedMs >= totalBudgetMs) {\n" +
        "    totalWatchdogExceeded = true;\n" +
        "  }";
      const r3 = "  const nativeValidationElapsedMs = now() - nativeValidationStartMs;";
      if (!source.includes(t1) || !source.includes(t2) || !source.includes(t3)) {
        throw new Error('MUTATION_TARGET_NOT_FOUND:R2M6');
      }
      return source.replace(t1, r1).replace(t2, r2).replace(t3, r3);
    }
    case 'R2M7_DISABLE_BOUNDED_CLEANUP_WATCHDOG': {
      const target =
        "    const result = await wd.race(fn({ cleanupDeadlineAt, cleanupDeadlineEpochMs }), {\n" +
        "      postCheckInclusive: true,\n" +
        "    });";
      const replacement =
        "    const result = await fn({ cleanupDeadlineAt, cleanupDeadlineEpochMs });";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2M7');
      return source.replace(target, replacement);
    }
    case 'R2AM8_PREMATURE_FINALIZATION_WITHOUT_CLEANUP_JOIN': {
      const target =
        "    // Stage 2: total watchdog expired while phase is active -> signal abort and JOIN teardown\n" +
        "    // under ONE immutable shared cleanup cutoff BEFORE finalizing summary!\n" +
        "    totalWatchdogExceeded = true;\n" +
        "    timedOutPhaseNumber = phaseNumber;\n" +
        "    const joinCutoffAt = lockSharedCleanupDeadlineAt(triggerOutcome.info?.at ?? now());";
      const replacement =
        "    // MUTATED: restore premature finalization returning null immediately without joining cleanup!\n" +
        "    totalWatchdogExceeded = true;\n" +
        "    timedOutPhaseNumber = phaseNumber;\n" +
        "    return null;\n" +
        "    const joinCutoffAt = lockSharedCleanupDeadlineAt(triggerOutcome.info?.at ?? now());";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2AM8');
      return source.replace(target, replacement);
    }
    case 'R2BM9_DISCARD_NEGATIVE_CLEANUP_HOOK_OUTCOME': {
      const target =
        "          checkCleanupProof = mergePhase3AbortCleanupProofR2({\n" +
        "            check,\n" +
        "            cleanupRun,\n" +
        "            checkHookProvided,\n" +
        "            globalHookProvided,\n" +
        "            checkHookResult,\n" +
        "            globalHookResult,\n" +
        "          });";
      const replacement =
        "          // MUTATED: discard negative cleanup-hook return values and manufacture cleanupComplete from !timedOut!\n" +
        "          checkCleanupProof = {\n" +
        "            cleanupComplete: !cleanupRun.timedOut,\n" +
        "            timedOut: cleanupRun.timedOut,\n" +
        "            cleanupDeadlineAt: cleanupRun.cleanupDeadlineAt,\n" +
        "            cleanupCompletedAt: cleanupRun.completedAt,\n" +
        "            unresolvedContainers: cleanupRun.timedOut ? 1 : 0,\n" +
        "            reason: cleanupRun.timedOut ? cleanupRun.expiredReason : null,\n" +
        "          };";
      if (!source.includes(target)) throw new Error('MUTATION_TARGET_NOT_FOUND:R2BM9');
      return source.replace(target, replacement);
    }
    default:
      return source;
  }
}

export async function load(url, context, nextLoad) {
  if (MUTATION && url.endsWith('/timing-r2-stage-b-runner.mjs')) {
    const filePath = fileURLToPath(url);
    const raw = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    const mutated = applyMutation(raw);
    return {
      format: 'module',
      shortCircuit: true,
      source: mutated,
    };
  }
  return nextLoad(url, context);
}
