import {
  VERSION, RULES, ENG_BOUNDS, check, freeze, hash,
  attemptLedgerSchema, receiptSchema,
} from './eng-contract.mjs';
import { ENG_CASE_ORDER, makeEngPlan } from './eng-plan.mjs';
import { collectEngCase } from './collector.mjs';

// Pure injectable engineering screen driver.
// Contains ZERO real child_process, fs, timers, or native calls — all host I/O
// must be injected via deps. In offline tests only fake adapters are supplied.
export async function runEngineeringScreen({
  packet,
  packetSha256,
  receipt,
  baselineHash,
  runId,
  mode = 'SYNTHETIC',
  prelaunchProbe,
  ledgerStore,
  caseExecutor,
  artifactStore,
  clock,
}) {
  check(typeof packetSha256 === 'string' && /^[a-f0-9]{64}$/.test(packetSha256), 'PACKET_SHA_INVALID');
  check(typeof baselineHash === 'string' && /^[a-f0-9]{64}$/.test(baselineHash), 'BASELINE_HASH_INVALID');
  check(typeof runId === 'string' && runId.length > 0, 'RUN_ID_REQUIRED');

  // 1. Receipt authorization & binding verification (before prelaunch or consumption).
  const r = receiptSchema.parse(receipt);
  check(r.packetSha256 === packetSha256, 'RECEIPT_PACKET_MISMATCH');
  check(r.baselineHash === baselineHash, 'RECEIPT_BASELINE_MISMATCH');
  check(r.rulesSha256 === hash(RULES), 'RECEIPT_RULES_MISMATCH');
  check(r.version === VERSION && r.automaticRetry === false, 'RECEIPT_VERSION_OR_RETRY');
  check(r.authorized === true && r.physicalExecutionAuthorized === true && r.attemptsAuthorized === 1, 'RECEIPT_NOT_AUTHORIZED');
  check(!ledgerStore.exists(), 'ATTEMPT_ALREADY_CONSUMED');

  // 2. Packet case-order binding.
  check(packet && packet.version === VERSION && packet.rulesSha256 === hash(RULES), 'PACKET_VERSION_OR_RULES');
  check(JSON.stringify(packet.caseOrder) === JSON.stringify(ENG_CASE_ORDER), 'PACKET_CASE_ORDER_MISMATCH');

  // 3. Prelaunch eligibility checks (failure here leaves the attempt UNUSED).
  const pre = await prelaunchProbe();
  check(Number.isFinite(pre.availableMiB) && pre.availableMiB >= RULES.minAvailableBeforeMiB, 'PRELAUNCH_RAM_BELOW_FLOOR');
  check(Number.isInteger(pre.logicalCpus) && pre.logicalCpus >= RULES.minCpus, 'PRELAUNCH_CPU_BELOW_FLOOR');
  if (ENG_BOUNDS.acRequired) {
    check(pre.acOnline === true, 'PRELAUNCH_AC_REQUIRED');
  }

  // 4. Exact point of attempt consumption — atomically recorded BEFORE any fixture spawn.
  const startedAt = clock.isoNow();
  const ledger = attemptLedgerSchema.parse({
    format: 'RL_SV_ENG_ATTEMPT_R3',
    runId,
    packetSha256,
    startedAt,
    attemptConsumed: true,
    automaticRetry: false,
  });
  await ledgerStore.createExclusive(ledger);

  // 5. Execute all 4 bounded cases serially; retain partial artifacts on any failure.
  const workStartMs = clock.nowMs();
  const caseResults = [];
  let failureCode = null;
  let totalArtifactBytes = 0;

  for (const caseId of ENG_CASE_ORDER) {
    const elapsedTotal = clock.nowMs() - workStartMs;
    if (elapsedTotal > ENG_BOUNDS.totalWorkTimeoutMs) {
      failureCode = 'CASE_STALL_TIMEOUT';
      break;
    }
    const plan = makeEngPlan(caseId);
    let outcome;
    try {
      outcome = await caseExecutor(plan, {
        handshakeTimeoutMs: ENG_BOUNDS.handshakeTimeoutMs,
        caseWallTimeoutMs: ENG_BOUNDS.caseWallTimeoutMs,
        cleanupTimeoutMs: ENG_BOUNDS.cleanupTimeoutMs,
      });
    } catch (err) {
      failureCode = String(err?.message || 'WORKER_CRASH').split(':')[0];
      if (err?.partial) {
        caseResults.push({
          caseId,
          planHash: plan.planHash,
          status: 'FAILED',
          failureCode,
          partial: err.partial,
          cleanupProof: err.cleanupProof || null,
        });
      } else {
        caseResults.push({
          caseId,
          planHash: plan.planHash,
          status: 'FAILED',
          failureCode,
          partial: null,
          cleanupProof: null,
        });
      }
      break;
    }

    if (outcome.cleanupProof && (!outcome.cleanupProof.rootExited || outcome.cleanupProof.activeProcesses > 0 || !outcome.cleanupProof.jobEmptyVerified || !outcome.cleanupProof.tempRemoved)) {
      failureCode = outcome.cleanupProof.activeProcesses > 0 ? 'DESCENDANT_LEAK' : 'INCOMPLETE_CLEANUP';
    }

    let collected;
    try {
      collected = collectEngCase(plan, outcome.capture, outcome.monitoring, {
        handshake: outcome.handshake,
        cleanupProof: outcome.cleanupProof,
        allowedMode: mode,
      });
    } catch (err) {
      failureCode = failureCode || String(err?.message || 'MISSING_OBSERVATIONS').split(':')[0];
      caseResults.push({
        caseId,
        planHash: plan.planHash,
        status: 'FAILED',
        failureCode,
        partial: null,
        cleanupProof: outcome.cleanupProof || null,
      });
      break;
    }

    const bytes = Buffer.byteLength(JSON.stringify(collected));
    totalArtifactBytes += bytes;
    if (totalArtifactBytes > ENG_BOUNDS.maxTotalArtifactBytes) {
      failureCode = 'PERSISTENCE_FAILURE';
      caseResults.push({ caseId, planHash: plan.planHash, status: 'FAILED', failureCode, partial: null, cleanupProof: collected.cleanup });
      break;
    }

    try {
      await artifactStore.saveCase(caseId, collected);
    } catch {
      failureCode = 'PERSISTENCE_FAILURE';
      caseResults.push({ caseId, planHash: plan.planHash, status: 'FAILED', failureCode, partial: null, cleanupProof: collected.cleanup });
      break;
    }

    caseResults.push({
      caseId,
      planHash: plan.planHash,
      captureHash: collected.captureHash,
      status: collected.engineeringValid ? 'PASS' : 'FAIL',
      failures: collected.failures,
      metrics: collected.metrics,
      cleanupProof: collected.cleanup,
    });

    if (failureCode) break;
    if (!collected.engineeringValid) {
      failureCode = collected.failures[0] || 'ENGINEERING_CASE_FAILED';
      break;
    }
  }

  const allCompleted = caseResults.length === ENG_CASE_ORDER.length && caseResults.every(c => c.status === 'PASS') && failureCode === null;
  const summary = freeze({
    format: 'RL_SV_ENG_SUMMARY_R3',
    version: VERSION,
    runId,
    packetSha256,
    baselineHash,
    rulesSha256: hash(RULES),
    attemptConsumed: true,
    automaticRetry: false,
    captureMode: mode,
    casesCompleted: caseResults.length,
    totalCases: ENG_CASE_ORDER.length,
    totalArtifactBytes,
    failureCode,
    caseResults,
    engineeringValid: allCompleted,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
  });
  await artifactStore.saveSummary(summary);
  return summary;
}
