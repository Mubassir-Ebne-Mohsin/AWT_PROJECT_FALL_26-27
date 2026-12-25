import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  VERSION, RULES, hash, R2_RULES_SHA256,
} from '../service-variability-r3-eng/eng-contract.mjs';
import { ENG_CASE_ORDER } from '../service-variability-r3-eng/eng-plan.mjs';
import { runPhysicalWorkerInProcess } from './v3-worker-entry.mjs';
import {
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  parseWorkerNdjson,
  runV6ContainedCase,
  validateV6LimitReadback,
} from './v6-host-adapter.mjs';
import {
  R3_V3_VERSION,
  createRuntimeAdapterV3,
  verifyV3ProtectedBaseline,
} from './runtime-adapter.mjs';

function makeFakeClock(startMs = 0) {
  let ms = startMs;
  const timers = [];
  let nextId = 1;
  return {
    nowMs: () => ms,
    nowNs: () => BigInt(Math.round(ms * 1e6)) + 1_000_000_000n,
    isoNow: () => new Date(1766620800000 + Math.floor(ms)).toISOString(),
    advance(delta) { ms += delta; },
    setTimeoutImpl(fn, delay) {
      const id = nextId++;
      timers.push({ id, at: ms + Math.max(0, delay), fn, cancelled: false });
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
        next.fn();
      }
      throw new Error('FAKE_TIMER_LIMIT');
    },
  };
}

function makeHealthyRunEnv({
  availableMiB = 3072,
  logicalCpus = 12,
  acStatus = 'Online',
  authorized = true,
  physicalExecutionAuthorized = true,
  preConsumed = false,
  hostOverride = null,
} = {}) {
  const clock = makeFakeClock(0);
  let activeMonitorInterval = null;
  const setIntervalFn = (fn, intervalMs) => {
    activeMonitorInterval = { fn, intervalMs };
    return 1;
  };
  const clearIntervalFn = () => { activeMonitorInterval = null; };

  let ledger = preConsumed ? { format: 'RL_SV_ENG_ATTEMPT_R3', runId: 'prior', packetSha256: 'a'.repeat(64), startedAt: '2026-12-25T00:00:00.000Z', attemptConsumed: true, automaticRetry: false } : null;
  const savedCases = new Map();
  let savedSummary = null;
  let lastMonitorGapMode = false;

  const sampleHost = async (phase) => {
    clock.advance(1);
    if (lastMonitorGapMode && phase === 'running') {
      clock.advance(1500);
    }
    return {
      availableMiB,
      logicalCpus,
      descendants: ['prelaunch', 'cleanup', 'complete'].includes(phase) ? 0 : 1,
    };
  };

  const hostLauncherFactory = () => async (launchSpec) => {
    if (hostOverride) return hostOverride(launchSpec, clock, activeMonitorInterval);

    const lines = [];
    const workerClock = makeFakeClock(0);
    const workerPromise = runPhysicalWorkerInProcess(
      { plan: launchSpec.plan, handshake: launchSpec.handshake },
      {
        nowNs: workerClock.nowNs,
        setTimeoutImpl: workerClock.setTimeoutImpl,
        clearTimeoutImpl: workerClock.clearTimeoutImpl,
        onLine: (line) => lines.push(line),
        captureMode: 'SYNTHETIC',
        physicalExecuted: false,
      }
    );
    workerClock.drainUntilIdle();
    await workerPromise;

    const cutoff = launchSpec.plan.warmupMs + launchSpec.plan.measurementMs + launchSpec.plan.drainMs;
    const stepMs = 500;
    for (let elapsed = stepMs; elapsed <= cutoff; elapsed += stepMs) {
      clock.advance(stepMs);
      if (activeMonitorInterval) await activeMonitorInterval.fn();
    }
    const rem = cutoff % stepMs;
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
      cleanupProof: {
        rootExited: true,
        exitCode: 0,
        signal: null,
        activeProcesses: 0,
        jobEmptyVerified: true,
        tempRemoved: true,
        cleanupDurationMs: 50,
      },
    };
  };

  const adapter = createRuntimeAdapterV3({
    powerProbe: async () => acStatus,
    hostLauncherFactory,
    sampleHost,
    persistCase: async () => { clock.advance(10); },
    ledgerStore: {
      exists: () => ledger !== null,
      createExclusive: async (entry) => {
        if (ledger !== null) throw new Error('ATTEMPT_ALREADY_CONSUMED');
        ledger = entry;
      },
    },
    artifactStore: {
      saveCase: async (caseId, data) => { savedCases.set(caseId, data); },
      saveSummary: async (summary) => { savedSummary = summary; },
    },
    clock,
    setIntervalFn,
    clearIntervalFn,
    mode: 'SYNTHETIC',
  });

  const packetSha256 = 'a'.repeat(64);
  const baselineHash = 'b'.repeat(64);
  const packet = { version: VERSION, rulesSha256: hash(RULES), caseOrder: [...ENG_CASE_ORDER] };
  const receipt = {
    format: 'RL_SV_ENG_RECEIPT_R3',
    version: VERSION,
    packetId: 'rl-sv-p1-r3-eng-screen3-test',
    packetSha256,
    baselineHash,
    rulesSha256: hash(RULES),
    authorized,
    authorizedAt: '2026-12-25T00:00:00.000Z',
    authorizedBy: 'offline-test',
    physicalExecutionAuthorized,
    attemptsAuthorized: authorized ? 1 : 0,
    automaticRetry: false,
  };

  return {
    adapter, packet, packetSha256, baselineHash, receipt, savedCases,
    getSavedSummary: () => savedSummary,
    getLedger: () => ledger,
    setMonitorGapMode: (v) => { lastMonitorGapMode = v; },
  };
}

test('verifyV3ProtectedBaseline verifies 224 protected files, V6 qual evidence, DLL dc936f93, node.exe, and R2 rules', () => {
  const res = verifyV3ProtectedBaseline();
  assert.equal(res.verified, true);
  assert.equal(res.protectedFiles, 224);
  assert.equal(res.v6DllSha256, QUALIFIED_V6_DLL_SHA256);
  assert.equal(res.rulesSha256, R2_RULES_SHA256);
});

test('createRuntimeAdapterV3 reports OS containment bound and runs all 4 cases end-to-end offline', async () => {
  const env = makeHealthyRunEnv();
  assert.equal(env.adapter.version, R3_V3_VERSION);
  assert.equal(env.adapter.nodeWorkerOsJobContainmentBound, true);
  assert.equal(env.adapter.physicalRuntimeAdapterBound, true);

  const summary = await env.adapter.run({
    packet: env.packet,
    packetSha256: env.packetSha256,
    receipt: env.receipt,
    baselineHash: env.baselineHash,
    runId: 'offline-v3-test-1',
  });
  assert.equal(summary.engineeringValid, true);
  assert.equal(summary.productionCalibrated, false);
  assert.equal(summary.caseResults.length, 4);
  assert.equal(env.savedCases.size, 4);
  for (const cr of summary.caseResults) {
    assert.equal(cr.status, 'PASS', cr.caseId);
  }
});

test('pre-ledger failures leave attempt unused', async () => {
  const inactive = makeHealthyRunEnv({ authorized: false, physicalExecutionAuthorized: false });
  await assert.rejects(() => inactive.adapter.run({
    packet: inactive.packet, packetSha256: inactive.packetSha256, receipt: inactive.receipt, baselineHash: inactive.baselineHash, runId: 'r1',
  }), /RECEIPT_NOT_AUTHORIZED/);
  assert.equal(inactive.getLedger(), null);

  const consumed = makeHealthyRunEnv({ preConsumed: true });
  await assert.rejects(() => consumed.adapter.run({
    packet: consumed.packet, packetSha256: consumed.packetSha256, receipt: consumed.receipt, baselineHash: consumed.baselineHash, runId: 'r2',
  }), /ATTEMPT_ALREADY_CONSUMED/);

  const lowRam = makeHealthyRunEnv({ availableMiB: 2047 });
  await assert.rejects(() => lowRam.adapter.run({
    packet: lowRam.packet, packetSha256: lowRam.packetSha256, receipt: lowRam.receipt, baselineHash: lowRam.baselineHash, runId: 'r3',
  }), /PRELAUNCH_RAM_BELOW_FLOOR/);
  assert.equal(lowRam.getLedger(), null);

  const offAc = makeHealthyRunEnv({ acStatus: 'Offline' });
  await assert.rejects(() => offAc.adapter.run({
    packet: offAc.packet, packetSha256: offAc.packetSha256, receipt: offAc.receipt, baselineHash: offAc.baselineHash, runId: 'r4',
  }), /PRELAUNCH_AC_REQUIRED/);
  assert.equal(offAc.getLedger(), null);
});

test('V6 host adapter rejects limit mismatch, nonzero exit, missing handshake/capture, descendant leak, and incomplete cleanup', async () => {
  const baseHost = (override) => makeHealthyRunEnv({
    hostOverride: async (spec, clock) => {
      clock.advance(5);
      return {
        limitsReadback: { ...EXPECTED_V6_JOB_LIMITS },
        timedOut: false,
        terminationError: 0,
        exitCode: 0,
        stdoutText: '{"type":"handshake_ack","parentOriginNs":"0","handshakeStartParentNs":"0","childOriginNs":"10","childHandshakeNs":"11"}\n{"type":"capture","rows":[]}\n',
        cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: true, cleanupDurationMs: 10 },
        ...override,
      };
    },
  });

  for (const [label, override, expected] of [
    ['bad_flags', { limitsReadback: { ...EXPECTED_V6_JOB_LIMITS, flags: 0x2000 } }, /JOB_LIMIT_READBACK_MISMATCH/],
    ['bad_active', { limitsReadback: { ...EXPECTED_V6_JOB_LIMITS, activeProcessLimit: 3 } }, /JOB_LIMIT_READBACK_MISMATCH/],
    ['nonzero_exit', { exitCode: 1 }, /WORKER_EXIT_NONZERO/],
    ['timed_out', { timedOut: true }, /CASE_WALL_TIMEOUT/],
    ['missing_hs', { stdoutText: '{"type":"capture","rows":[]}\n' }, /HANDSHAKE_MISSING/],
    ['missing_cap', { stdoutText: '{"type":"handshake_ack","childOriginNs":"1","childHandshakeNs":"2"}\n' }, /CAPTURE_MISSING/],
    ['desc_leak', { cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 1, jobEmptyVerified: false, tempRemoved: true, cleanupDurationMs: 10 } }, /DESCENDANT_LEAK/],
    ['temp_left', { cleanupProof: { rootExited: true, exitCode: 0, signal: null, activeProcesses: 0, jobEmptyVerified: true, tempRemoved: false, cleanupDurationMs: 10 } }, /INCOMPLETE_CLEANUP/],
  ]) {
    const env = baseHost(override);
    const res = await env.adapter.run({
      packet: env.packet, packetSha256: env.packetSha256, receipt: env.receipt, baselineHash: env.baselineHash, runId: label,
    });
    assert.equal(res.engineeringValid, false, label);
    assert.match(res.failureCode ?? '', expected, label);
  }
});

test('10 baseline-gated behavioral deliberate faults (V3_F01-V3_F10) are all caught', async () => {
  const hostSrc = fs.readFileSync(new URL('./v6-host-adapter.mjs', import.meta.url), 'utf8');
  const adapterSrc = fs.readFileSync(new URL('./runtime-adapter.mjs', import.meta.url), 'utf8');

  const contractUrl = new URL('../service-variability-r3-eng/eng-contract.mjs', import.meta.url).href;
  const driverUrl = new URL('../service-variability-r3-eng/driver.mjs', import.meta.url).href;
  const monitorUrl = new URL('../service-variability-r3-eng-v2/monitor-sampler.mjs', import.meta.url).href;
  const hostUrl = new URL('./v6-host-adapter.mjs', import.meta.url).href;

  const loadHost = (src, tag) =>
    import('data:text/javascript;base64,' + Buffer.from(
      src.replace("'../service-variability-r3-eng/eng-contract.mjs'", JSON.stringify(contractUrl)),
      'utf8'
    ).toString('base64') + '#' + tag);

  const loadAdapter = (src, tag) =>
    import('data:text/javascript;base64,' + Buffer.from(
      src
        .replace("'../service-variability-r3-eng/eng-contract.mjs'", JSON.stringify(contractUrl))
        .replace("'../service-variability-r3-eng/driver.mjs'", JSON.stringify(driverUrl))
        .replace("'../service-variability-r3-eng-v2/monitor-sampler.mjs'", JSON.stringify(monitorUrl))
        .replace("'./v6-host-adapter.mjs'", JSON.stringify(hostUrl)),
      'utf8'
    ).toString('base64') + '#' + tag);

  const hostMutations = [
    { name: 'V3_F01_flags', target: 'flags: 0x2308,', replacement: 'flags: 0x2000,', check: (m) => assert.equal(m.EXPECTED_V6_JOB_LIMITS.flags, 0x2308) },
    { name: 'V3_F02_job_commit', target: 'jobCommitBytes: 268435456,', replacement: 'jobCommitBytes: 536870912,', check: (m) => assert.equal(m.EXPECTED_V6_JOB_LIMITS.jobCommitBytes, 268435456) },
    { name: 'V3_F03_proc_commit', target: 'processCommitBytes: 268435456,', replacement: 'processCommitBytes: 536870912,', check: (m) => assert.equal(m.EXPECTED_V6_JOB_LIMITS.processCommitBytes, 268435456) },
    { name: 'V3_F04_active_limit', target: 'activeProcessLimit: 2,', replacement: 'activeProcessLimit: 4,', check: (m) => assert.equal(m.EXPECTED_V6_JOB_LIMITS.activeProcessLimit, 2) },
    { name: 'V3_F05_skip_hs_check', target: "check(handshakeAck !== null, 'HANDSHAKE_MISSING');", replacement: '', check: (m) => assert.throws(() => m.parseWorkerNdjson('{"type":"capture","rows":[]}\n'), /HANDSHAKE_MISSING/) },
    { name: 'V3_F06_skip_cap_check', target: "check(capture !== null, 'CAPTURE_MISSING');", replacement: '', check: (m) => assert.throws(() => m.parseWorkerNdjson('{"type":"handshake_ack"}\n'), /CAPTURE_MISSING/) },
    { name: 'V3_F07_skip_dup_hs', target: "check(handshakeAck === null, 'DUPLICATE_HANDSHAKE_ACK');", replacement: '', check: (m) => assert.throws(() => m.parseWorkerNdjson('{"type":"handshake_ack"}\n{"type":"handshake_ack"}\n{"type":"capture"}\n'), /DUPLICATE_HANDSHAKE_ACK/) },
    { name: 'V3_F08_skip_limit_flags', target: "check(lim.flags === EXPECTED_V6_JOB_LIMITS.flags, 'JOB_LIMIT_READBACK_MISMATCH:FLAGS');", replacement: '', check: (m) => assert.throws(() => m.validateV6LimitReadback({ ...EXPECTED_V6_JOB_LIMITS, flags: 0 }), /JOB_LIMIT_READBACK_MISMATCH:FLAGS/) },
  ];

  const adapterMutations = [
    { name: 'V3_F09_skip_power_probe', target: "check(typeof powerProbe === 'function', 'ADAPTER_POWER_PROBE_REQUIRED');", replacement: '', check: (m) => assert.throws(() => m.createRuntimeAdapterV3({ hostLauncherFactory: () => {}, sampleHost: () => {}, clock: { nowMs: () => 0, nowNs: () => 0n, isoNow: () => '' } }), /ADAPTER_POWER_PROBE_REQUIRED/) },
    { name: 'V3_F10_skip_host_factory', target: "check(typeof hostLauncherFactory === 'function', 'ADAPTER_HOST_LAUNCHER_FACTORY_REQUIRED');", replacement: '', check: (m) => assert.throws(() => m.createRuntimeAdapterV3({ powerProbe: () => 'Online', sampleHost: () => {}, clock: { nowMs: () => 0, nowNs: () => 0n, isoNow: () => '' } }), /ADAPTER_HOST_LAUNCHER_FACTORY_REQUIRED/) },
  ];

  const baseHost = await loadHost(hostSrc, 'hbase');
  for (const m of hostMutations) m.check(baseHost);
  for (const m of hostMutations) {
    assert.ok(hostSrc.includes(m.target), `${m.name} target missing`);
    const mod = await loadHost(hostSrc.replace(m.target, m.replacement), m.name);
    let caught = false;
    try { m.check(mod); } catch { caught = true; }
    assert.equal(caught, true, `${m.name} not caught`);
  }

  const baseAdapter = await loadAdapter(adapterSrc, 'abase');
  for (const m of adapterMutations) m.check(baseAdapter);
  for (const m of adapterMutations) {
    assert.ok(adapterSrc.includes(m.target), `${m.name} target missing`);
    const mod = await loadAdapter(adapterSrc.replace(m.target, m.replacement), m.name);
    let caught = false;
    try { m.check(mod); } catch { caught = true; }
    assert.equal(caught, true, `${m.name} not caught`);
  }
});
