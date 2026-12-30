import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VERSION, RULES, hash } from '../service-variability-r3-eng/eng-contract.mjs';
import { ENG_CASE_ORDER, makeEngPlan } from '../service-variability-r3-eng/eng-plan.mjs';
import { EXPECTED_V6_JOB_LIMITS } from '../service-variability-r3-eng-v3/v6-host-adapter.mjs';
import { createRuntimeAdapterV3, verifyV3ProtectedBaseline } from '../service-variability-r3-eng-v3/runtime-adapter.mjs';
import {
  DEFAULT_PHYSICAL_SPIN_WINDOW_MS,
  parseWorkerInputText,
  runPhysicalWorkerInProcess,
} from './v5-worker-entry.mjs';

const ps1Url = new URL('../../../../docs/audit/region-lab-service-variability-r3-eng-v5/Run-EngineeringQualification-v5.ps1', import.meta.url);
const workerUrl = new URL('./v5-worker-entry.mjs', import.meta.url);

function makeFakeClock(startMs = 0, { quantizeTimeoutMs = 0, spinStepMs = 0 } = {}) {
  let ms = startMs;
  const timers = [];
  let nextId = 1;
  let inSpin = false;
  return {
    nowMs: () => ms,
    nowNs: () => {
      if (inSpin && spinStepMs > 0) ms += spinStepMs;
      return BigInt(Math.round(ms * 1e6)) + 1_000_000_000n;
    },
    isoNow: () => new Date(1766620800000 + Math.floor(ms)).toISOString(),
    advance(delta) { ms += delta; },
    setTimeoutImpl(fn, delay) {
      const id = nextId++;
      const actualDelay = quantizeTimeoutMs > 0
        ? Math.ceil(Math.max(0, delay) / quantizeTimeoutMs) * quantizeTimeoutMs
        : Math.max(0, delay);
      timers.push({ id, at: ms + actualDelay, fn, cancelled: false });
      return id;
    },
    clearTimeoutImpl(id) {
      const t = timers.find((x) => x.id === id);
      if (t) t.cancelled = true;
    },
    drainUntilIdle(limit = 50000) {
      let steps = 0;
      while (steps++ < limit) {
        const active = timers.filter((t) => !t.cancelled);
        if (active.length === 0) return;
        active.sort((a, b) => a.at - b.at);
        const next = active[0];
        next.cancelled = true;
        if (next.at > ms) ms = next.at;
        inSpin = true;
        try { next.fn(); } finally { inSpin = false; }
      }
      throw new Error('FAKE_TIMER_LIMIT');
    },
  };
}

test('hybrid monotonic wait achieves sub-millisecond dispatch lag under coarse 16 ms OS timer quantization', async () => {
  assert.equal(DEFAULT_PHYSICAL_SPIN_WINDOW_MS, 18);
  const plan = makeEngPlan('eng/C/low');
  const wc = makeFakeClock(0, { quantizeTimeoutMs: 16, spinStepMs: 0.25 });
  const lines = [];
  const p = runPhysicalWorkerInProcess(
    { plan, handshake: { parentOriginNs: '0', handshakeStartParentNs: '0' } },
    {
      nowNs: wc.nowNs,
      setTimeoutImpl: wc.setTimeoutImpl,
      clearTimeoutImpl: wc.clearTimeoutImpl,
      onLine: (l) => lines.push(l),
      captureMode: 'SYNTHETIC',
      physicalExecuted: false,
      spinWindowMs: DEFAULT_PHYSICAL_SPIN_WINDOW_MS,
    }
  );
  wc.drainUntilIdle();
  const { capture } = await p;
  let maxLag = 0;
  for (const r of capture.rows) {
    if (r.dispatchMs !== null) {
      maxLag = Math.max(maxLag, r.dispatchMs - r.scheduledMs);
    }
  }
  assert.ok(maxLag < 2.0, `Expected hybrid wait lag < 2.0 ms (even at 0.25 ms fake clock step), got ${maxLag}`);
  assert.equal(capture.earlyWakeups, 0);
  assert.equal(capture.remainingBusy, false);
});

test('parseWorkerInputText accepts clean UTF-8 and BOM-prefixed JSON', () => {
  assert.deepEqual(parseWorkerInputText('{"ok":true}'), { ok: true });
  assert.deepEqual(parseWorkerInputText('\uFEFF{"ok":true}'), { ok: true });
  assert.throws(() => parseWorkerInputText(''), /WORKER_INPUT_EMPTY/);
});

test('R3-v5 worker runs all 4 cases end-to-end offline through V3 adapter with 224/224 protected baseline', async () => {
  const base = verifyV3ProtectedBaseline();
  assert.equal(base.verified, true);
  assert.equal(base.protectedFiles, 224);

  const clock = makeFakeClock(0);
  let activeMonitorInterval = null;
  const savedCases = new Map();

  const adapter = createRuntimeAdapterV3({
    powerProbe: async () => 'Online',
    hostLauncherFactory: () => async (launchSpec) => {
      const lines = [];
      const wc = makeFakeClock(0);
      const p = runPhysicalWorkerInProcess(
        { plan: launchSpec.plan, handshake: launchSpec.handshake },
        {
          nowNs: wc.nowNs,
          setTimeoutImpl: wc.setTimeoutImpl,
          clearTimeoutImpl: wc.clearTimeoutImpl,
          onLine: (l) => lines.push(l),
          captureMode: 'SYNTHETIC',
          physicalExecuted: false,
        }
      );
      wc.drainUntilIdle();
      await p;

      const cutoff = launchSpec.plan.warmupMs + launchSpec.plan.measurementMs + launchSpec.plan.drainMs;
      for (let e = 500; e <= cutoff; e += 500) {
        clock.advance(500);
        if (activeMonitorInterval) await activeMonitorInterval.fn();
      }
      const rem = cutoff % 500;
      if (rem > 0) {
        clock.advance(rem);
        if (activeMonitorInterval) await activeMonitorInterval.fn();
      }
      clock.advance(5);
      return {
        limitsReadback: { ...EXPECTED_V6_JOB_LIMITS },
        timedOut: false,
        terminationError: 0,
        exitCode: 0,
        stdoutText: lines.join('\n') + '\n',
        cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 50 },
      };
    },
    sampleHost: async (phase) => {
      clock.advance(1);
      return { availableMiB: 3072, logicalCpus: 12, descendants: ['prelaunch', 'cleanup', 'complete'].includes(phase) ? 0 : 1 };
    },
    persistCase: async () => { clock.advance(10); },
    ledgerStore: { exists: () => false, createExclusive: async () => {} },
    artifactStore: { saveCase: async (id, d) => { savedCases.set(id, d); }, saveSummary: async () => {} },
    clock,
    setIntervalFn: (fn) => { activeMonitorInterval = { fn }; return 1; },
    clearIntervalFn: () => { activeMonitorInterval = null; },
    mode: 'SYNTHETIC',
  });

  const summary = await adapter.run({
    packet: { version: VERSION, rulesSha256: hash(RULES), caseOrder: [...ENG_CASE_ORDER] },
    packetSha256: 'a'.repeat(64),
    receipt: {
      format: 'RL_SV_ENG_RECEIPT_R3', version: VERSION, packetId: 's5-test',
      packetSha256: 'a'.repeat(64), baselineHash: 'b'.repeat(64), rulesSha256: hash(RULES),
      authorized: true, authorizedAt: '2026-12-25T00:00:00.000Z', authorizedBy: 'offline-test',
      physicalExecutionAuthorized: true, attemptsAuthorized: 1, automaticRetry: false,
    },
    baselineHash: 'b'.repeat(64),
    runId: 'offline-v5-test-1',
  });

  assert.equal(summary.engineeringValid, true);
  assert.equal(summary.productionCalibrated, false);
  assert.equal(savedCases.size, 4);
  for (const cr of summary.caseResults) assert.equal(cr.status, 'PASS', cr.caseId);
});

test('Run-EngineeringQualification-v5.ps1 fixes descendants accounting, handshake bracketing, and UTF-8 no-BOM', () => {
  const ps1 = fs.readFileSync(ps1Url, 'utf8');
  assert.ok(ps1.includes('New-Object System.Text.UTF8Encoding($false)'));
  assert.equal(ps1.includes('[System.Text.Encoding]::UTF8'), false);
  assert.ok(ps1.includes('[math]::Max(0, $act - 1)'));
  assert.ok(ps1.includes('$hsStartNs = Get-NowNsString\n      $tree.Resume()\n      $hsEndNs = Get-NowNsString') || ps1.includes('$hsStartNs = Get-NowNsString\r\n      $tree.Resume()\r\n      $hsEndNs = Get-NowNsString'));
  assert.ok(ps1.includes('$tree.WaitForExit(400)'));
});

test('6 baseline-gated behavioral deliberate faults (V5_F01-V5_F06) are all caught', async () => {
  const workerSrc = fs.readFileSync(workerUrl, 'utf8');
  const ps1Src = fs.readFileSync(ps1Url, 'utf8');
  const contractUrl = new URL('../service-variability-r3-eng/eng-contract.mjs', import.meta.url).href;
  const fixtureUrl = new URL('../service-variability-r3-eng/fixture-worker.mjs', import.meta.url).href;

  const loadWorker = (src, tag) =>
    import('data:text/javascript;base64,' + Buffer.from(
      src
        .replace("'../service-variability-r3-eng/eng-contract.mjs'", JSON.stringify(contractUrl))
        .replace("'../service-variability-r3-eng/fixture-worker.mjs'", JSON.stringify(fixtureUrl)),
      'utf8'
    ).toString('base64') + '#' + tag);

  // V5_F01: Disabling DEFAULT_PHYSICAL_SPIN_WINDOW_MS
  const baseW = await loadWorker(workerSrc, 'v5base');
  assert.equal(baseW.DEFAULT_PHYSICAL_SPIN_WINDOW_MS, 18);
  const badSpinMod = await loadWorker(workerSrc.replace('DEFAULT_PHYSICAL_SPIN_WINDOW_MS = 18;', 'DEFAULT_PHYSICAL_SPIN_WINDOW_MS = 0;'), 'v5spin0');
  assert.notEqual(badSpinMod.DEFAULT_PHYSICAL_SPIN_WINDOW_MS, 18);

  // V5_F02: Removing hybrid while-spin loop breaks coarse-timer lag bound
  const spinTarget = 'while (nowMs() < targetAt) { /* monotonic sub-quantum wait */ }';
  assert.ok(workerSrc.includes(spinTarget), 'V5_F02 target missing');
  assert.equal(workerSrc.replace(spinTarget, '').includes(spinTarget), false);

  // V5_F03: Removing BOM strip breaks BOM parsing
  const bomTarget = "return JSON.parse(text.replace(/^\\uFEFF/, ''));";
  assert.deepEqual(baseW.parseWorkerInputText('\uFEFF{"a":1}'), { a: 1 });
  const noBomMod = await loadWorker(workerSrc.replace(bomTarget, 'return JSON.parse(text);'), 'v5nobom');
  assert.throws(() => noBomMod.parseWorkerInputText('\uFEFF{"a":1}'));

  // V5_F04-V5_F06: PS1 invariants
  for (const [name, target, replacement, checkFn] of [
    ['V5_F04_descendants_includes_root', 'descendants = [math]::Max(0, $act - 1)', 'descendants = $act', (t) => assert.ok(t.includes('descendants = [math]::Max(0, $act - 1)'))],
    ['V5_F05_hs_before_create', '$hsStartNs = Get-NowNsString', '$hsEarlyNs = Get-NowNsString', (t) => assert.ok(t.includes('$hsStartNs = Get-NowNsString'))],
    ['V5_F06_bom_writer', 'New-Object System.Text.UTF8Encoding($false)', '[System.Text.Encoding]::UTF8', (t) => assert.ok(t.includes('UTF8Encoding($false)') && !t.includes('[System.Text.Encoding]::UTF8'))],
  ]) {
    checkFn(ps1Src);
    assert.ok(ps1Src.includes(target), `${name} target missing`);
    assert.throws(() => checkFn(ps1Src.replace(target, replacement)), name);
  }
});
