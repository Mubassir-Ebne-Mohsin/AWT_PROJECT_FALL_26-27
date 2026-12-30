import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  TIMING_R2_SHA,
  authorizationR2,
  classifyCellsR2,
  makePlansR2,
  packetR2,
  parsePowerStatusOutputV2,
  requirePlanR2,
  resourceGateR2,
  summarizeDispatchR2,
} from '../lib/timing-r2-core.mjs';
import { makePlans as makePlansR1 } from '../lib/timing-r1-core.mjs';

const deferredReceipt = JSON.parse(
  fs.readFileSync(new URL('../approval.timing-feasibility-r2.json', import.meta.url), 'utf8'),
);

test('R2 packet hash, fresh seed 9209 plans, and independence from R1 seed 9103', () => {
  const spec = packetR2();
  assert.equal(spec.id, 'timing-feasibility-r2');
  assert.equal(spec.status, 'proposed-not-approved-not-executable');
  assert.equal(spec.workload.seed, 9209);
  assert.equal(spec.commonMonitoring.cadenceMs, 1000);
  assert.equal(spec.limits.maxSendLatenessP99Ms, 5);
  assert.equal(spec.limits.maxSendLatenessMs, 50);

  const r2Plans = makePlansR2();
  const r1Plans = makePlansR1();
  assert.equal(r2Plans.length, 9);
  for (let i = 0; i < 9; i++) {
    assert.ok(r2Plans[i].cell.cellId.startsWith('timer-r2-'));
    assert.equal(r2Plans[i].cell.seed, 9209);
    assert.notEqual(r2Plans[i].sha256, r1Plans[i].sha256);
    assert.deepEqual(requirePlanR2(r2Plans[i]).sha256, r2Plans[i].sha256);
  }
  // Same root list across baseline/monitoring/messaging at identical RPS
  const base40 = r2Plans.find((p) => p.cell.cellId === 'timer-r2-baseline-40-seed9209');
  const mon40 = r2Plans.find((p) => p.cell.cellId === 'timer-r2-monitoring-40-seed9209');
  const msg40 = r2Plans.find((p) => p.cell.cellId === 'timer-r2-messaging-40-seed9209');
  assert.deepEqual(base40.roots, mon40.roots);
  assert.deepEqual(base40.roots, msg40.roots);
});

test('R2 3-stage authorization fails closed for Stage B and Stage C while deferred and on every single missing Stage C flag', () => {
  assert.equal(authorizationR2(deferredReceipt, { stage: 'stageA' }), true);
  assert.throws(() => authorizationR2(deferredReceipt, { stage: 'stageB' }), /TIMING_R2_STAGE_B_NOT_AUTHORIZED/);
  assert.throws(() => authorizationR2(deferredReceipt, { stage: 'stageC' }), /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/);
  const fullStageC = {
    ...deferredReceipt,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: true,
    measurementExecution: 'explicitly_authorized',
    attemptsAuthorized: 1,
    attemptConsumed: false,
  };
  assert.equal(authorizationR2(fullStageC, { stage: 'stageC' }), true);
  // Each individual Stage C flag must fail closed independently
  assert.throws(
    () => authorizationR2({ ...fullStageC, stageCPhysicalMeasurementAuthorized: false }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
  assert.throws(
    () => authorizationR2({ ...fullStageC, stageBCompilationAndNativeAuthorized: false }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
  assert.throws(
    () => authorizationR2({ ...fullStageC, measurementExecution: 'deferred_not_authorized' }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
  assert.throws(
    () => authorizationR2({ ...fullStageC, attemptsAuthorized: 0 }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
  assert.throws(
    () => authorizationR2({ ...fullStageC, attemptConsumed: true }, { stage: 'stageC' }),
    /TIMING_R2_PHYSICAL_NOT_AUTHORIZED/,
  );
  assert.throws(
    () => authorizationR2({ ...deferredReceipt, proposalSha256: '0'.repeat(64) }, { stage: 'stageA' }),
    /TIMING_R2_ENGINEERING_APPROVAL/,
  );
  assert.throws(() => authorizationR2(deferredReceipt, { stage: 'stageX' }), /TIMING_R2_UNKNOWN_AUTH_STAGE/);
});

test('parsePowerStatusOutputV2 strict fail-closed matrix (Online/Offline/Unknown, stderr, exit, budget)', () => {
  // Valid strict tokens
  assert.deepEqual(parsePowerStatusOutputV2({ exitCode: 0, stdout: 'Online\n', stderr: '' }), {
    ok: true,
    acPower: true,
    reason: null,
  });
  assert.deepEqual(parsePowerStatusOutputV2({ exitCode: 0, stdout: 'Online\r\n', stderr: '' }), {
    ok: true,
    acPower: true,
    reason: null,
  });
  assert.deepEqual(parsePowerStatusOutputV2({ exitCode: 0, stdout: 'Offline\n', stderr: '' }), {
    ok: true,
    acPower: false,
    reason: null,
  });
  assert.deepEqual(parsePowerStatusOutputV2({ exitCode: 0, stdout: 'Unknown\n', stderr: '' }), {
    ok: true,
    acPower: null,
    reason: null,
  });

  // Malformed tokens rejected fail-closed
  for (const bad of ['', 'online\n', ' Online\n', 'Online \n', 'Online\n\n', 'Online extra\n', 'INVALID_TOKEN\n']) {
    const res = parsePowerStatusOutputV2({ exitCode: 0, stdout: bad, stderr: '' });
    assert.equal(res.ok, false, `Expected rejection for ${JSON.stringify(bad)}`);
    assert.equal(res.reason, 'HOST_QUERY_OUTPUT_INVALID');
  }

  // Non-empty stderr on exit 0 fails closed
  assert.deepEqual(parsePowerStatusOutputV2({ exitCode: 0, stdout: 'Online\n', stderr: 'warning\n' }), {
    ok: false,
    acPower: null,
    reason: 'HOST_QUERY_NONEMPTY_STDERR',
  });

  // Non-zero exit codes fail closed
  for (const code of [1, 2, 3, -1, null]) {
    const res = parsePowerStatusOutputV2({ exitCode: code, stdout: '', stderr: 'ERROR:GET_SYSTEM_POWER_STATUS:5\n' });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'HOST_QUERY_FAILED');
  }

  // Output budget > 1024B or budget flag fails closed
  assert.deepEqual(
    parsePowerStatusOutputV2({ exitCode: 0, stdout: 'A'.repeat(1025), stderr: '' }),
    { ok: false, acPower: null, reason: 'QUERY_OUTPUT_BUDGET' },
  );
  assert.deepEqual(
    parsePowerStatusOutputV2({ exitCode: 0, stdout: 'Online\n', stderr: '', outputBudgetExceeded: true }),
    { ok: false, acPower: null, reason: 'QUERY_OUTPUT_BUDGET' },
  );
});

test('resourceGateR2 preserves unchanged R1 thresholds and unknown-power transitions', () => {
  assert.deepEqual(resourceGateR2({ availableMiB: 2048, logicalCpus: 4, acPower: true }), {
    allowed: true,
    reasons: [],
    powerUnverified: false,
  });
  assert.equal(resourceGateR2({ availableMiB: 2047.9, logicalCpus: 4, acPower: true }).allowed, false);
  assert.equal(resourceGateR2({ availableMiB: 1536, logicalCpus: 4, acPower: true }, { during: true }).allowed, true);
  assert.equal(resourceGateR2({ availableMiB: 1535.9, logicalCpus: 4, acPower: true }, { during: true }).allowed, false);
  assert.equal(resourceGateR2({ availableMiB: 2048, logicalCpus: 3, acPower: true }).allowed, false);
  // Offline always fails
  assert.equal(resourceGateR2({ availableMiB: 2048, logicalCpus: 4, acPower: false }).allowed, false);
  // Preflight readable true -> later null invalidates
  assert.equal(
    resourceGateR2({ availableMiB: 2048, logicalCpus: 4, acPower: null }, { during: true, preflightPower: true }).allowed,
    false,
  );
  // Preflight unknown -> later unknown allowed but explicitly marked powerUnverified
  assert.deepEqual(
    resourceGateR2({ availableMiB: 2048, logicalCpus: 4, acPower: null }, { during: true, preflightPower: null }),
    { allowed: true, reasons: [], powerUnverified: true },
  );
});

test('summarizeDispatchR2 & classifyCellsR2 enforce R2 runId namespace and unchanged 5ms/50ms gates', () => {
  const plans = makePlansR2();
  const makeRaw = (plan, { runId = 'timing-r2-synthetic-1', delayMs = 1.5 } = {}) => ({
    runId,
    cellId: plan.cell.cellId,
    planSha256: plan.sha256,
    proposalSha256: TIMING_R2_SHA,
    anchorParent: 1000,
    roots: plan.roots.map((r) => {
      const scheduledParent = 1000 + r.scheduledMs;
      const sentParent = scheduledParent + delayMs;
      const finalDispatchCallbackParent = sentParent - 0.05;
      return {
        id: r.id,
        scheduledParent,
        finalDispatchCallbackParent,
        sentParent,
        callbackToSendMs: sentParent - finalDispatchCallbackParent,
        clientOutcome: 'success',
        clientTerminalParent: plan.cell.mode === 'messaging' ? sentParent + 0.2 : sentParent,
        echoReceivedParent: plan.cell.mode === 'messaging' ? sentParent + 0.2 : null,
      };
    }),
  });

  // Rejects timing-r1-* runId
  const wrongRunId = summarizeDispatchR2(plans[0], makeRaw(plans[0], { runId: 'timing-r1-wrong' }));
  assert.equal(wrongRunId.operationalValid, false);
  assert.ok(wrongRunId.reasons.includes('metadata'));

  // Rejects >5ms p99 for timingPass while remaining operationally valid if <=50ms
  const slowP99 = summarizeDispatchR2(plans[0], makeRaw(plans[0], { delayMs: 6.0 }));
  assert.equal(slowP99.operationalValid, true);
  assert.equal(slowP99.timingPass, false);

  // Rejects >50ms max as operationally invalid
  const over50 = summarizeDispatchR2(plans[0], makeRaw(plans[0], { delayMs: 51.0 }));
  assert.equal(over50.operationalValid, false);
  assert.ok(over50.reasons.includes('maximum dispatch lateness'));

  // All 9 passing cells produce timing_screen_passed_on_this_host_once with acceptance/stage8Complete=false
  const cellResults = plans.map((p) => ({
    dispatch: summarizeDispatchR2(p, makeRaw(p)),
    lifecycleValid: true,
    resourcesValid: true,
    sourceStable: true,
    notExecuted: false,
  }));
  const cls = classifyCellsR2(cellResults);
  assert.equal(cls.classification, 'timing_screen_passed_on_this_host_once');
  assert.equal(cls.acceptance, false);
  assert.equal(cls.productionCalibrated, false);
  assert.equal(cls.stage8Complete, false);
});
