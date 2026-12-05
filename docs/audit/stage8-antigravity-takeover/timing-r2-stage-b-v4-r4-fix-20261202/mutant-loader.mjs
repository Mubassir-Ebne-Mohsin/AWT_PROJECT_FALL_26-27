import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUTANT = process.env.R4V4_MUTANT || '';

function replaceExact(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`MUTANT_TARGET_NOT_FOUND:${label}`);
  }
  return src.replace(target, replacement);
}

export async function load(url, context, nextLoad) {
  if (!MUTANT || !url.startsWith('file:')) {
    return nextLoad(url, context);
  }
  const filePath = fileURLToPath(url).replace(/\\/g, '/');

  if (filePath.endsWith('/calibration/region-lab/timing-feasibility-r2-stage-b.mjs')) {
    let src = fs.readFileSync(filePath, 'utf8');
    if (MUTANT === 'R3M1_CLI_BYPASSES_STAGE_B_AUTH') {
      src = replaceExact(
        src,
        "authorizationR2(receipt, { stage: 'stageB' });",
        "/* MUTANT R3M1 */ void receipt;",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R3M2_CLI_SKIPS_SOURCE_PIN_CHECK') {
      src = replaceExact(
        src,
        "ensureR2(actualSha === expectedSha, 'STAGE_B_PINNED_SOURCE_HASH_MISMATCH_' + rel);",
        "/* MUTANT R3M2 */ ensureR2(true, 'STAGE_B_PINNED_SOURCE_HASH_MISMATCH_' + rel);",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
  }

  if (filePath.endsWith('/calibration/region-lab/lib/timing-r2-stage-b-runner.mjs')) {
    let src = fs.readFileSync(filePath, 'utf8');
    if (MUTANT === 'R3M3_BUILD_THROWS_BEFORE_WRITING_FAILED_PROVENANCE') {
      src = replaceExact(
        src,
        "writeExclusiveFn(provFull, `${JSON.stringify(provenance, null, 2)}\\n`);",
        "/* MUTANT R3M3 */ if (failureCode === null) writeExclusiveFn(provFull, `${JSON.stringify(provenance, null, 2)}\\n`);",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R3M4_ORCHESTRATOR_SKIPS_PARTIAL_SUMMARY_ON_BUILD_THROW') {
      src = replaceExact(
        src,
        "if (typeof writeExclusiveFn === 'function' && packet.hostGatesAndResourceBudgets.exclusiveSummaryFile) {\n      const failedBuildSummary = {",
        "/* MUTANT R3M4 */ if (false && typeof writeExclusiveFn === 'function' && packet.hostGatesAndResourceBudgets.exclusiveSummaryFile) {\n      const failedBuildSummary = {",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M5_PHASE3_SUBSTITUTES_EXPECTED_FOR_MISSING_ACTUAL_LAUNCHES') {
      src = replaceExact(
        src,
        "const actualChildLaunches = hasActualLaunches ? outcome.actualChildLaunches : null;",
        "/* MUTANT R4M5 */ const actualChildLaunches = hasActualLaunches ? outcome.actualChildLaunches : check.expectedChildLaunches;",
        MUTANT,
      );
      src = replaceExact(
        src,
        "const launchCountMatches = hasActualLaunches && actualChildLaunches === check.expectedChildLaunches;",
        "/* MUTANT R4M5 */ const launchCountMatches = actualChildLaunches === check.expectedChildLaunches;",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M6_PHASE3_CONTINUES_LOOP_AFTER_CHECK_FAILURE') {
      src = replaceExact(
        src,
        "        if (!passed) {\n          operationalAbort = true;\n          abortedReason ??= failureReason;\n          // R4: STOP immediately on the first unexpected failure, leak, or count mismatch!\n          break;\n        }",
        "        if (!passed) {\n          operationalAbort = true;\n          abortedReason ??= failureReason;\n          /* MUTANT R4M6: continue loop */\n        }",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M7_PHASE3_IGNORES_LAUNCH_COUNT_MISMATCH') {
      src = replaceExact(
        src,
        "const launchCountMatches = hasActualLaunches && actualChildLaunches === check.expectedChildLaunches;",
        "/* MUTANT R4M7 */ const launchCountMatches = true;",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
  }

  if (filePath.endsWith('/calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs')) {
    let src = fs.readFileSync(filePath, 'utf8');
    if (MUTANT === 'R4M8_FIXTURE_ONABORT_FABRICATES_POSITIVE_PROOF') {
      src = replaceExact(
        src,
        "    return {\n      cleanupComplete,\n      noOwnedResources: false,\n      unresolvedContainers: totalUnresolved,\n      unresolvedIds: [...unresolvedIds],\n      reason: cleanupComplete ? null : [...new Set(reasons)].join(';'),\n    };",
        "    /* MUTANT R4M8: fabricate self-consistent positive cleanup proof */\n    return {\n      cleanupComplete: true,\n      noOwnedResources: false,\n      unresolvedContainers: 0,\n      unresolvedIds: [],\n      reason: null,\n    };",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M9_EMERGENCY_BYPASS_ON_BROKER_EXIT') {
      src = replaceExact(
        src,
        "      if (rec.emergencyPathUsed) {\n        // NEVER manufacture cleanupComplete:true from broker exit alone!",
        "      if (rec.emergencyPathUsed) {\n        /* MUTANT R4M9: restore V3 bug trusting broker.exited alone */\n        if (rec.broker.exited) { rec.closedCleanly = true; continue; }\n        // NEVER manufacture cleanupComplete:true from broker exit alone!",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M10_SKIP_EMERGENCY_PROOF_IDENTITY_CHECK') {
      src = replaceExact(
        src,
        "    const proofValid = Boolean(\n      record.broker.exited === true &&\n        identityMatches &&",
        "    const proofValid = Boolean(\n      record.broker.exited === true &&\n        /* MUTANT R4M10 */ true &&",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M11_DISABLE_POST_ABORT_OPEN_BROKER_FENCE') {
      src = replaceExact(
        src,
        "    // Fence 1: NEVER create a new broker after abort.\n    assertNotAborted('OPEN_BROKER');",
        "    /* MUTANT R4M11: disable openBroker & late-launch abort fence */",
        MUTANT,
      );
      src = replaceExact(
        src,
        "        if (isAborted()) {\n          await quarantineLateHandle(record, handle, 'LATE_LAUNCH_AFTER_ABORT');\n          throw makeAbortError('LATE_LAUNCH_QUARANTINED');\n        }",
        "        /* MUTANT R4M11: allow late handle to continue after abort */",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
    if (MUTANT === 'R4M12_RENEW_CUTOFF_ON_EXPIRED_LATE_HANDLE') {
      src = replaceExact(
        src,
        "        const expired = isCleanupCutoffExpiredR2({\n          now,\n          deadlineAt: cutoff.cleanupDeadlineAt,\n          cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,\n          timeOrigin,\n        });",
        "        /* MUTANT R4M12: ignore original cutoff expiry and renew window */\n        const expired = false;",
        MUTANT,
      );
      return { format: 'module', shortCircuit: true, source: src };
    }
  }

  return nextLoad(url, context);
}
