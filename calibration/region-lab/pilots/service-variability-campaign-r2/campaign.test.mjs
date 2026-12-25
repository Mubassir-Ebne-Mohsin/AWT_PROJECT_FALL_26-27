import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RULES, hash, monitorSchema, validateFit } from '../service-variability-r2/contract.mjs';
import { CELL_ORDER, PREDICTION_SEEDS, makePlan } from '../service-variability-r2/plan.mjs';
import { replaySynthetic } from '../service-variability-r2/reference.mjs';
import { syntheticMonitoring } from '../service-variability-r2/collector.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../service-variability-r3-eng-v3/v6-host-adapter.mjs';
import {
  DEFAULT_PHYSICAL_SPIN_WINDOW_MS,
  parseWorkerInputText,
  runCampaignWorkerInProcess,
} from './campaign-worker.mjs';
import {
  BATCH_SCHEDULE,
  CELL_WALL_BUDGET_MS,
  CLEANUP_BUDGET_MS,
  collectPhysicalCell,
  verifyPhysicalCollection,
  fitPhysicalService,
  evaluatePhysicalCampaign,
} from './campaign-evaluator.mjs';
import { runCli } from './campaign-cli.mjs';

const ROOT = path.resolve(process.cwd());
const FAKE_TOKEN = 'a'.repeat(64);

function makeValidHostProvenance(overrides = {}) {
  return {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    processCommitBytes: EXPECTED_V6_JOB_LIMITS.processCommitBytes,
    activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
    activeAfter: 0,
    pidsAfter: 0,
    acStatus: 'Online',
    logicalCpus: 12,
    handshakeRttMs: 0.5,
    physicalEvidenceToken: FAKE_TOKEN,
    exitCode: 0,
    timedOut: false,
    tempRemoved: true,
    ...overrides,
  };
}

function syntheticPhysicalCapture(plan, { dispatchLagMs = 0, token = FAKE_TOKEN } = {}) {
  const raw = replaySynthetic(plan, { dispatchLagMs });
  return {
    type: 'capture',
    ...raw,
    captureMode: 'PHYSICAL',
    physicalExecuted: true,
    physicalEvidenceToken: token,
  };
}

function makeFakePredictFn(colById) {
  return (plan, _fit, candidate, seed) => {
    const col = colById.get(plan.cellId);
    const m = col.metrics;
    const isVarHigh = /^heldout\/V\/0\.(50|80)\//.test(plan.cellId);
    const p95Factor = isVarHigh && candidate === 'M' ? 1.35 : 1.0;
    const p95Ms = m.p95Ms * p95Factor;
    return {
      candidate,
      seed,
      metrics: {
        offered: m.offered,
        successes: m.successes,
        failures: m.failures,
        unresolved: m.unresolved,
        throughputRps: m.throughputRps,
        errorRate: m.errorRate,
        p50Ms: m.p50Ms,
        p95Ms,
      },
    };
  };
}

function buildFullOfflineCampaign() {
  const planC = makePlan('fit/C');
  const planV = makePlan('fit/V');
  const colC = collectPhysicalCell(planC, syntheticPhysicalCapture(planC), syntheticMonitoring(planC), makeValidHostProvenance());
  const colV = collectPhysicalCell(planV, syntheticPhysicalCapture(planV), syntheticMonitoring(planV), makeValidHostProvenance());
  const fitC = fitPhysicalService(planC, colC);
  const fitV = fitPhysicalService(planV, colV);

  const cells = [
    { cellId: 'fit/C', plan: planC, collection: colC },
    { cellId: 'fit/V', plan: planV, collection: colV },
  ];
  const colById = new Map([
    ['fit/C', colC],
    ['fit/V', colV],
  ]);

  for (const cellId of CELL_ORDER.slice(2)) {
    const fit = cellId.startsWith('heldout/C/') ? fitC : fitV;
    const plan = makePlan(cellId, fit);
    const col = collectPhysicalCell(plan, syntheticPhysicalCapture(plan), syntheticMonitoring(plan), makeValidHostProvenance());
    cells.push({ cellId, plan, collection: col });
    colById.set(cellId, col);
  }
  return { cells, fitC, fitV, colById, planC, planV, colC, colV };
}

test('BATCH_SCHEDULE covers CELL_ORDER exactly in 4 resumable batches', () => {
  const batchKeys = Object.keys(BATCH_SCHEDULE);
  assert.deepEqual(batchKeys, ['fit', 'heldout-1', 'heldout-2', 'heldout-3']);
  const flattened = batchKeys.flatMap(k => BATCH_SCHEDULE[k]);
  assert.equal(flattened.length, 20);
  assert.deepEqual(flattened, CELL_ORDER);
  assert.equal(new Set(flattened).size, 20);
});

test('campaign-worker handles UTF-8 BOM and keeps timer lag < 2 ms with 18 ms hybrid spin under 16 ms coarse timer', async () => {
  const parsed = parseWorkerInputText('\uFEFF{"ok":true}');
  assert.deepEqual(parsed, { ok: true });
  assert.equal(DEFAULT_PHYSICAL_SPIN_WINDOW_MS, 18);

  const plan = makePlan('fit/C');
  let nowNs = 0n;
  const coarseQuantumMs = 16;
  const stepNs = 250_000n;
  const lines = [];
  const res = await runCampaignWorkerInProcess(
    {
      plan,
      handshake: { parentOriginNs: '0', handshakeStartParentNs: '0' },
      physicalEvidenceToken: FAKE_TOKEN,
    },
    {
      nowNs: () => {
        nowNs += stepNs;
        return nowNs;
      },
      setTimeoutImpl: (fn, ms) => {
        const wakeMs = Math.ceil(Math.max(1, ms) / coarseQuantumMs) * coarseQuantumMs;
        nowNs += BigInt(wakeMs) * 1_000_000n;
        queueMicrotask(fn);
        return 1;
      },
      clearTimeoutImpl: () => {},
      onLine: line => lines.push(JSON.parse(line)),
      captureMode: 'PHYSICAL',
      physicalExecuted: true,
      spinWindowMs: DEFAULT_PHYSICAL_SPIN_WINDOW_MS,
    }
  );
  assert.equal(lines.length, 2);
  assert.equal(lines[0].type, 'handshake_ack');
  assert.equal(lines[1].type, 'capture');
  assert.equal(res.capture.physicalEvidenceToken, FAKE_TOKEN);
  const lateness = res.capture.rows.map(r => r.dispatchMs - r.scheduledMs);
  const p99 = [...lateness].sort((a, b) => a - b)[Math.ceil(lateness.length * 0.99) - 1];
  assert.ok(p99 < 2.0, `Expected hybrid spin p99 < 2.0 ms, got ${p99}`);
});

test('End-to-end 20-cell offline dry-run passes evaluation and keeps productionCalibrated=false', () => {
  const { cells, fitC, fitV, colById } = buildFullOfflineCampaign();
  assert.doesNotThrow(() => validateFit(fitC));
  assert.doesNotThrow(() => validateFit(fitV));
  assert.equal(cells.length, 20);

  const report = evaluatePhysicalCampaign({ cells, fitC, fitV }, { predictFn: makeFakePredictFn(colById) });
  assert.equal(report.engineeringValid, true);
  assert.equal(report.numericalAccepted, true);
  assert.equal(report.candidateDImprovedOverM, true);
  assert.equal(report.totalCells, 20);
  assert.equal(report.totalPredictions, 108);
  assert.equal(report.releaseAccepted, false);
  assert.equal(report.productionCalibrated, false);
});

test('CLI make-plan, collect-cell, and freeze-fits work offline with BOM-free JSON', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-campaign-r2-cli-test-'));
  try {
    const planCPath = path.join(tmpDir, 'plan-C.json');
    const stdoutCPath = path.join(tmpDir, 'stdout-C.ndjson');
    const monitorCPath = path.join(tmpDir, 'monitor-C.ndjson');
    const hostCPath = path.join(tmpDir, 'host-C.json');
    const colCPath = path.join(tmpDir, 'col-C.json');

    runCli(['--make-plan', '--cell', 'fit/C', '--out', planCPath, '--token', FAKE_TOKEN, '--origin-ns', '1000']);
    const planC = JSON.parse(fs.readFileSync(planCPath, 'utf8')).plan;
    const capC = syntheticPhysicalCapture(planC);
    fs.writeFileSync(stdoutCPath, JSON.stringify({ type: 'handshake_ack' }) + '\n' + JSON.stringify(capC) + '\n');
    fs.writeFileSync(monitorCPath, syntheticMonitoring(planC).map(m => JSON.stringify(m)).join('\n') + '\n');
    fs.writeFileSync(hostCPath, JSON.stringify({
      v6DllSha256: QUALIFIED_V6_DLL_SHA256,
      limits: {
        flags: '0x2308',
        jobCommitBytes: 268435456,
        processCommitBytes: 268435456,
        activeProcessLimit: 2,
      },
      activeAfter: 0,
      pidsAfter: 0,
      acStatus: 'Online',
      logicalCpus: 12,
      handshakeStartParentNs: '1000000',
      handshakeEndParentNs: '1500000',
      physicalEvidenceToken: FAKE_TOKEN,
      exitCode: 0,
      timedOut: false,
      tempRemoved: true,
    }));
    const collectedC = runCli(['--collect-cell', '--plan', planCPath, '--stdout', stdoutCPath, '--monitor', monitorCPath, '--host', hostCPath, '--out', colCPath]);
    assert.deepEqual(collectedC.failures, []);

    const planVPath = path.join(tmpDir, 'plan-V.json');
    const stdoutVPath = path.join(tmpDir, 'stdout-V.ndjson');
    const monitorVPath = path.join(tmpDir, 'monitor-V.ndjson');
    const colVPath = path.join(tmpDir, 'col-V.json');
    runCli(['--make-plan', '--cell', 'fit/V', '--out', planVPath, '--token', FAKE_TOKEN, '--origin-ns', '1000']);
    const planV = JSON.parse(fs.readFileSync(planVPath, 'utf8')).plan;
    const capV = syntheticPhysicalCapture(planV);
    fs.writeFileSync(stdoutVPath, JSON.stringify({ type: 'handshake_ack' }) + '\n' + JSON.stringify(capV) + '\n');
    fs.writeFileSync(monitorVPath, syntheticMonitoring(planV).map(m => JSON.stringify(m)).join('\n') + '\n');
    runCli(['--collect-cell', '--plan', planVPath, '--stdout', stdoutVPath, '--monitor', monitorVPath, '--host', hostCPath, '--out', colVPath]);

    const frozen = runCli(['--freeze-fits', '--fit-c-plan', planCPath, '--fit-c-col', colCPath, '--fit-v-plan', planVPath, '--fit-v-col', colVPath, '--out-dir', tmpDir]);
    assert.match(frozen.fitCHash, /^[a-f0-9]{64}$/);
    assert.match(frozen.fitVHash, /^[a-f0-9]{64}$/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('8/8 baseline-gated behavioral deliberate faults (C_F01–C_F08)', () => {
  const baseline = buildFullOfflineCampaign();
  const { planC, colC, fitC, fitV, cells, colById } = baseline;

  // C_F01: SYNTHETIC capture presented as physical
  assert.throws(
    () => collectPhysicalCell(planC, { ...replaySynthetic(planC), captureMode: 'SYNTHETIC', physicalExecuted: false }, syntheticMonitoring(planC), makeValidHostProvenance()),
    /SYNTHETIC_REJECTED_AS_PHYSICAL/
  );

  // C_F02: Wrong V6 DLL hash or Job flags
  assert.throws(
    () => collectPhysicalCell(planC, syntheticPhysicalCapture(planC), syntheticMonitoring(planC), makeValidHostProvenance({ v6DllSha256: '0'.repeat(64) })),
    /V6_DLL_SHA_MISMATCH/
  );
  assert.throws(
    () => collectPhysicalCell(planC, syntheticPhysicalCapture(planC), syntheticMonitoring(planC), makeValidHostProvenance({ limitsFlags: '0x0000' })),
    /JOB_LIMITS_FLAGS_MISMATCH/
  );

  // C_F03: Surviving descendant after exit
  assert.throws(
    () => collectPhysicalCell(planC, syntheticPhysicalCapture(planC), syntheticMonitoring(planC), makeValidHostProvenance({ activeAfter: 1 })),
    /DESCENDANT_LEAK_AFTER_EXIT/
  );
  assert.throws(
    () => collectPhysicalCell(planC, syntheticPhysicalCapture(planC), syntheticMonitoring(planC), makeValidHostProvenance({ pidsAfter: 1 })),
    /DESCENDANT_LEAK_AFTER_EXIT/
  );

  // C_F04: Held-out cell passed to fitPhysicalService
  const heldoutEntry = cells.find(c => c.cellId === 'heldout/C/0.20/1');
  assert.throws(
    () => fitPhysicalService(heldoutEntry.plan, heldoutEntry.collection),
    /FIT_PHASE_REQUIRED/
  );

  // C_F05: Held-out plan using app-only rate (omitting stub mean)
  const badFit = { ...fitC, totalMeanMs: fitC.meanMs };
  const tamperedCells = cells.map(c => c.cellId === 'heldout/C/0.20/1'
    ? { ...c, plan: { ...c.plan, planHash: hash({ ...c.plan, rateRps: 0.20 * 1000 / badFit.totalMeanMs }) } }
    : c
  );
  assert.throws(
    () => evaluatePhysicalCampaign({ cells: tamperedCells, fitC, fitV }, { predictFn: makeFakePredictFn(colById) }),
    /PLAN_FIT_MISMATCH/
  );

  // C_F06: Tampered captureHash or mutated row
  assert.throws(
    () => verifyPhysicalCollection(planC, { ...colC, captureHash: 'f'.repeat(64) }),
    /CAPTURE_HASH/
  );
  const mutatedRows = colC.rows.map((r, i) => i === 0 ? { ...r, targetMs: 21 } : r);
  const mutatedCol = { ...colC, rows: mutatedRows };
  const { captureHash: _drop, ...mutatedBody } = mutatedCol;
  assert.throws(
    () => verifyPhysicalCollection(planC, { ...mutatedBody, captureHash: hash(mutatedBody) }),
    /ROOT_IDENTITY/
  );

  // C_F07: Generator lag (> 5 ms p99) fails collection & fitting
  const lagCol = collectPhysicalCell(planC, syntheticPhysicalCapture(planC, { dispatchLagMs: 12 }), syntheticMonitoring(planC), makeValidHostProvenance());
  assert.ok(lagCol.failures.includes('GENERATOR_LAG'));
  assert.throws(() => fitPhysicalService(planC, lagCol), /INVALID_FIT_CAPTURE/);

  // C_F08: productionCalibrated remains false even when all 20 cells pass
  const report = evaluatePhysicalCampaign({ cells, fitC, fitV }, { predictFn: makeFakePredictFn(colById) });
  assert.equal(report.engineeringValid, true);
  assert.equal(report.numericalAccepted, true);
  assert.equal(report.productionCalibrated, false);
  assert.equal(report.releaseAccepted, false);
  assert.equal(RULES.minAvailableBeforeMiB, 2048);
  assert.equal(RULES.minAvailableDuringMiB, 1536);
  assert.deepEqual(PREDICTION_SEEDS, [314159, 271828, 161803]);
});

test('V6_CONTRACT_PARITY: packet, evaluator, and PS5.1 launcher match compiled OwnedHostTreeV6.cs and strict monitorSchema', () => {
  const cs = fs.readFileSync(path.join(ROOT, 'calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs'), 'utf8');
  const maxWork = Number(cs.match(/public const int MaximumWorkMs = (\d+);/)?.[1]);
  const maxCleanup = Number(cs.match(/public const int MaximumCleanupMs = (\d+);/)?.[1]);
  const jobCommit = Number(cs.match(/public const ulong JobCommitLimitBytes = (\d+)UL;/)?.[1]);
  const procCommit = Number(cs.match(/public const ulong ProcessCommitLimitBytes = (\d+)UL;/)?.[1]);
  const activeLimit = Number(cs.match(/public const uint ActiveProcessLimit = (\d+)U;/)?.[1]);
  const reqFlagsMatch = cs.match(/public const uint RequiredLimitFlags = ([^;]+);/);
  assert.ok(maxWork > 0 && maxCleanup > 0 && jobCommit > 0 && procCommit > 0 && activeLimit > 0 && reqFlagsMatch);
  const reqFlags = reqFlagsMatch[1].split('|').reduce((acc, s) => acc | parseInt(s.trim().replace(/U$/i, ''), 16), 0);

  // Module constants must fit inside V6 hard ceilings and still cover fit/* 265s window.
  assert.ok(CELL_WALL_BUDGET_MS >= 1 && CELL_WALL_BUDGET_MS <= maxWork, `CELL_WALL_BUDGET_MS ${CELL_WALL_BUDGET_MS} > ${maxWork}`);
  assert.ok(CLEANUP_BUDGET_MS >= 1 && CLEANUP_BUDGET_MS <= maxCleanup, `CLEANUP_BUDGET_MS ${CLEANUP_BUDGET_MS} > ${maxCleanup}`);
  assert.ok(265000 < CELL_WALL_BUDGET_MS, 'fit/* 265s window must fit inside CELL_WALL_BUDGET_MS');

  const auditDir = path.join(ROOT, 'docs/audit/region-lab-service-variability-campaign-r2');
  const packet = JSON.parse(fs.readFileSync(path.join(auditDir, 'packet.json'), 'utf8'));
  const approval = JSON.parse(fs.readFileSync(path.join(auditDir, 'approval.campaign.json'), 'utf8'));
  const ps1 = fs.readFileSync(path.join(auditDir, 'Run-CalibrationCampaign-r2.ps1'), 'utf8');

  // Packet limits and V6 Job readback match OwnedHostTreeV6.cs exactly.
  assert.ok(packet.limits.cellWallTimeoutMs >= 1 && packet.limits.cellWallTimeoutMs <= maxWork);
  assert.ok(packet.limits.cleanupTimeoutMs >= 1 && packet.limits.cleanupTimeoutMs <= maxCleanup);
  assert.equal(packet.v6Host.jobLimits.flags, reqFlags);
  assert.equal(packet.v6Host.jobLimits.jobCommitBytes, jobCommit);
  assert.equal(packet.v6Host.jobLimits.processCommitBytes, procCommit);
  assert.equal(packet.v6Host.jobLimits.activeProcessLimit, activeLimit);
  assert.equal(path.basename(packet.runtime.nodeExe).toLowerCase(), 'node.exe');
  assert.match(packet.runtime.nodeSha256, /^[a-f0-9]{64}$/);

  // PS5.1 launcher uses UTF-8 without BOM and exact 4-entry env block.
  assert.ok(ps1.includes('$utf8NoBom = New-Object System.Text.UTF8Encoding($false)'));
  assert.ok(!ps1.includes('[System.Text.Encoding]::UTF8'), 'PS5.1 [System.Text.Encoding]::UTF8 writes BOM');
  for (const envName of ['SystemRoot=', 'WINDIR=', 'TEMP=', 'TMP=']) {
    assert.ok(ps1.includes(envName), `Missing required env entry ${envName}`);
  }
  const envFnBody = ps1.match(/function New-CaseEnv[\s\S]*?\r?\n\}/)?.[0] ?? '';
  assert.equal((envFnBody.match(/\('[^']+=[^)]+\)/g) ?? []).length, 4, 'New-CaseEnv must provide exactly 4 entries');

  // Every monitorLines.Add(...) in PS5.1 must emit strictly { atMs, availableMiB, descendants } (no extra keys like phase).
  const monitorAdds = [...ps1.matchAll(/\$monitorLines\.Add\([^\r\n]+\)/g)].map(m => m[0]);
  assert.ok(monitorAdds.length >= 6, `Expected >= 6 monitorLines.Add calls, got ${monitorAdds.length}`);
  for (const line of monitorAdds) {
    assert.ok(!/\bphase\s*=/.test(line), `Unexpected 'phase' key in monitorLines.Add: ${line}`);
    assert.ok(/\batMs\s*=/.test(line) && /\bavailableMiB\s*=/.test(line) && /\bdescendants\s*=/.test(line), `Missing strict monitor key in: ${line}`);
  }
  assert.doesNotThrow(() => monitorSchema.parse({ atMs: 0, availableMiB: 2800.5, descendants: 0 }));
  assert.throws(() => monitorSchema.parse({ atMs: 0, phase: 'prelaunch', availableMiB: 2800.5, descendants: 0 }));

  // Inactive approval check.
  assert.equal(approval.authorized, false);
  assert.equal(approval.physicalExecutionAuthorized, false);
  assert.equal(approval.attemptsAuthorized, 0);
  assert.deepEqual(approval.authorizedBatches, []);
  assert.equal(approval.automaticRetry, false);
});
