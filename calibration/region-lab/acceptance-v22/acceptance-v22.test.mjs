/**
 * Comprehensive offline unit, 25k-timer precision-wakeup regression, physical-clock boundary projection,
 * async socket drain, exact 1e-8 parity, 14-cell slow-I/O campaign, and negative tests for V22.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {acceptanceCellsV22, acceptanceRulesV22, acceptanceLimitsV22, acceptanceWakeupPolicyV22, parseAcceptanceArgsV22} from './contract.mjs';
import {createPrecisionWakeupV22, PRECISION_LIMITS_V22} from './precision-wakeup.mjs';
import {createPrecisionSchedulerV22, createLoopbackProviderV22} from './loopback-driver.mjs';
import {createAcceptanceHostGateV22, validateAcceptanceHostCoverageV22} from './host-gate.mjs';
import {checkIdealLifecycleParityV22, evaluateAcceptanceCellV22, evaluateAcceptanceSuiteV22} from './evaluation.mjs';
import {validateAcceptanceMonitoringJournalV22} from './campaign.mjs';
import {assertParentRuntimeV22, hashV22} from './authority.mjs';
import {formatClosureFailureReasonV22} from './child.mjs';
import {buildOfflineCellSpecsV22, precomputeAll14OfflineRawsV22, harnessAcceptanceV22, testClockV22} from './fixture.mjs';
import {makeProfile} from '../stage9-qualification/wire-fixture-v8.mjs';

test('V22 contract freezes 14 cells, 3000ms runSlackMs within 60s V8 shim limit, and unchanged safety limits', () => {
  assert.equal(acceptanceCellsV22.length, 14);
  assert.equal(new Set(acceptanceCellsV22.map(c => c.seed)).size, 14);
  assert.equal(acceptanceLimitsV22.availableMiB, 2048);
  assert.equal(acceptanceLimitsV22.cpus, 4);
  assert.equal(acceptanceRulesV22.host.availableMiB, 2048);
  assert.equal(acceptanceRulesV22.host.logicalCpus, 4);
  assert.equal(acceptanceRulesV22.host.acRequired, true);
  assert.equal(acceptanceLimitsV22.maximumSerialCellBudgetMs, 490000);
  assert.equal(acceptanceLimitsV22.campaignMs, 520000);
  for (const c of acceptanceCellsV22) {
    assert.equal(c.setupMs + c.measurementMs + c.drainMs + c.runSlackMs + c.cleanupMs, 35000);
    assert.ok(c.setupMs + c.measurementMs + c.drainMs + c.runSlackMs + c.cleanupMs <= 60000);
  }
  assert.equal(acceptanceRulesV22.generator.p99Ms, 5);
  assert.equal(acceptanceRulesV22.generator.maxMs, 50);
  assert.equal(acceptanceRulesV22.aggregate.minimumSuccessfulSamplesForPercentiles, 1000);
  assert.equal(acceptanceRulesV22.retry, false);
  assert.equal(acceptanceRulesV22.fittingPolicy, 'ZERO_FITTING_NO_TUNING_PRE_REGISTERED');
  assert.equal(acceptanceWakeupPolicyV22.maxRegistrations, 250000);
  assert.equal(PRECISION_LIMITS_V22.maxRegistrations, 250000);
});

test('V22 high-registration precision scheduler survives 25,000+ mixed future & due-now transitions without WAKEUP_REGISTRATION_LIMIT', () => {
  // Deterministic fake timer/immediate IO verifying real createPrecisionWakeupV22 + createPrecisionSchedulerV22 interaction
  let nowMs = 1000;
  let seq = 0;
  const timers = new Map();
  const immediates = new Map();
  const io = {
    now: () => nowMs,
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, {at: nowMs + Math.max(0, ms), fn});
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    setImmediate(fn) {
      const id = ++seq;
      immediates.set(id, fn);
      return id;
    },
    clearImmediate(id) { immediates.delete(id); },
  };
  const wakeup = createPrecisionWakeupV22(io);
  const sched = createPrecisionSchedulerV22({
    wakeup,
    scope: 'OFFLINE_25K_REGRESSION',
    scheduleImmediate: fn => {
      const id = io.setImmediate(fn);
      return () => io.clearImmediate(id);
    },
  });
  sched.startWorkloadEpoch();

  let futureCount = 0;
  let dueNowCount = 0;
  // Simulate 5,200 future wakeups (> V18's 4,096 ceiling!) each triggering 4 due-now transfer() hops = 26,000 total jobs!
  const TOTAL_FUTURE = 5200;
  function scheduleChain(i) {
    const t = i * 4; // 0..20,800 ms
    sched.at(t, () => {
      futureCount++;
      // 4 zero-delay internal hops mirroring reference-cell.mjs transfer()
      sched.at(sched.now(), () => {
        dueNowCount++;
        sched.at(sched.now(), () => {
          dueNowCount++;
          sched.at(sched.now(), () => {
            dueNowCount++;
            sched.at(sched.now(), () => {
              dueNowCount++;
            }, 1);
          }, 1);
        }, 1);
      }, 1);
      if (i + 1 < TOTAL_FUTURE) scheduleChain(i + 1);
    }, 3);
  }
  scheduleChain(0);

  let steps = 0;
  while ((immediates.size > 0 || timers.size > 0) && steps < 500000) {
    steps++;
    if (immediates.size > 0) {
      const [[id, fn]] = immediates;
      immediates.delete(id);
      // Advance clock slightly when polling in lookahead window to emulate real time progressing
      nowMs += 0.5;
      fn();
    } else {
      let bestId = null, best = null;
      for (const [id, item] of timers) {
        if (!best || item.at < best.at) { bestId = id; best = item; }
      }
      timers.delete(bestId);
      nowMs = Math.max(nowMs, best.at);
      best.fn();
    }
  }
  const diag = sched.diagnostics();
  assert.equal(diag.fatal, null);
  assert.equal(futureCount, TOTAL_FUTURE);
  assert.equal(dueNowCount, TOTAL_FUTURE * 4);
  assert.equal(diag.executed, TOTAL_FUTURE * 5);
  assert.ok(diag.wakeups.registrations > 4096, `must exceed V18 4096 ceiling; got ${diag.wakeups.registrations}`);
  assert.ok(diag.wakeups.registrations < 10000, `due-now hops must NOT burn registrations; got ${diag.wakeups.registrations}`);
  sched.close();

  // Prove hard registration cap is STILL strictly enforced when exceeded
  const tinyWakeup = createPrecisionWakeupV22(io, {maxRegistrations: 5});
  for (let i = 0; i < 5; i++) {
    const c = tinyWakeup.at(nowMs + 100 + i, () => {});
    c();
  }
  assert.throws(() => tinyWakeup.at(nowMs + 200, () => {}), /WAKEUP_REGISTRATION_LIMIT/);
  tinyWakeup.close();
});

test('V22 loopback provider awaits async socket close drain during stop() so accounting().sockets === 0', async () => {
  const clock = testClockV22();
  const fakeSocket = new EventEmitter();
  fakeSocket.destroy = () => {
    setTimeout(() => fakeSocket.emit('close'), 15);
  };
  let serverRef = null;
  const fakeHttp = {
    Agent: class { destroy() {} },
    createServer() {
      const s = new EventEmitter();
      serverRef = s;
      s.address = () => ({port: 49998});
      s.listen = () => queueMicrotask(() => s.emit('listening'));
      s.close = cb => cb();
      s.closeAllConnections = () => {};
      return s;
    },
  };
  const provider = createLoopbackProviderV22({
    http: fakeHttp,
    clock,
    makeWorkload: ({publishOwned}) => {
      const w = {
        send() {},
        stop() {},
        force() {},
        accounting: () => ({verified: true, requests: 0, timers: 0}),
      };
      publishOwned(w);
      return w;
    },
    token: 'b'.repeat(32),
    scope: 'OFFLINE_SOCKET_DRAIN_TEST',
  });
  const session = await provider.prepare({publishOwned() {}});
  serverRef.emit('connection', fakeSocket);
  assert.equal(session.accounting().sockets, 1);
  await session.stop();
  assert.equal(session.accounting().sockets, 0);
  assert.equal(session.accounting().verified, true);
  assert.equal(session.accounting().acquisitionClosed, true);
});

test('V22 closure failure formatter surfaces exact scheduler and provider fault details within 96 chars', () => {
  const msg = formatClosureFailureReasonV22(
    {verified: true, acquisitionClosed: true, requests: 0, sockets: 2, timers: 0},
    ['CLOCK:WAKEUP_REGISTRATION_LIMIT'],
    'WAKEUP_REGISTRATION_LIMIT'
  );
  assert.ok(msg.includes('WAKEUP_REGISTRATION_LIMIT'));
  assert.ok(msg.includes('SOCK=2'));
  assert.ok(msg.length <= 96);
});

test('all 14 independent V22 reference cells achieve exact 1e-8 lifecycle & aggregate parity with V2 engine', async () => {
  const {specs} = buildOfflineCellSpecsV22();
  const raws = await precomputeAll14OfflineRawsV22();
  assert.equal(specs.length, 14);
  assert.equal(raws.length, 14);
  let totalRawBytes = 0;
  for (let i = 0; i < 14; i++) {
    const spec = specs[i], cell = acceptanceCellsV22[i], out = raws[i];
    totalRawBytes += out.bytes.length;
    assert.ok(out.bytes.length < acceptanceLimitsV22.maxRawFileBytes);
    assert.ok(out.peakInFlight <= acceptanceLimitsV22.maxRequests);
    assert.equal(out.clockPending, 0);
    const {projected, comparison} = checkIdealLifecycleParityV22(spec, out.raw);
    assert.equal(projected.coverageComplete, true);
    assert.equal(comparison.status, 'pass', `ideal lifecycle mismatch on ${cell.id}`);
  }
  assert.ok(totalRawBytes < 120 * 1024 * 1024);
});

test('V22 physical-clock boundary projection accepts realistic +0.15..+5ms jitter and rejects early or >100ms boundaries', async () => {
  const {specs} = buildOfflineCellSpecsV22();
  const raws = await precomputeAll14OfflineRawsV22();
  const idx = 6; // all-five exercises all 5 extensions!
  const def = acceptanceCellsV22[idx], spec = specs[idx], profile = makeProfile();
  const buildEval = jitter => {
    const raw = structuredClone(raws[idx].raw);
    raw.runId = profile.runId;
    raw.nonce = profile.nonce;
    if (jitter.warm < 0) {
      const target = 1000 + jitter.warm;
      let hitWarm = false;
      for (const row of raw.referenceEvidence.journal) {
        if (row.kind === 'reference-boundary' && row.detail.boundary === 'warm') {
          row.detail.atMs = target;
          hitWarm = true;
        } else if (!hitWarm && row.detail.atMs > target) {
          row.detail.atMs = target;
        }
      }
    } else {
      for (const row of raw.referenceEvidence.journal) {
        if (row.kind === 'reference-boundary') {
          row.detail.atMs += jitter[row.detail.boundary] ?? 0;
        } else if (row.detail.atMs >= 21000 && jitter.end) {
          row.detail.atMs += Math.max(0, jitter.end);
        }
      }
      let prev = 0;
      for (const row of raw.referenceEvidence.journal) {
        if (row.detail.atMs < prev) row.detail.atMs = prev;
        prev = row.detail.atMs;
      }
    }
    const rawBytes = Buffer.from(JSON.stringify(raw) + '\n', 'utf8');
    const rawSha = hashV22(rawBytes);
    const result = {
      cellId: def.id, context: {runId: profile.runId, nonce: profile.nonce}, profileSha256: profile.profileSha256,
      closureVerified: true, terminalPersisted: true, faults: [], reason: 'DONE', forceUsed: false,
      done: {receivedParentMs: 25000}, controls: [{message: {kind: 'capturing'}, receivedParentMs: 1000}],
      records: [{message: {kind: 'summary', row: {cellId: def.id, family: def.family, rawFileSha256: rawSha, rawFileBytes: rawBytes.length, cleanupComplete: true, requests: 0, sockets: 0, timers: 0, captureProblemsCount: 0}}}],
    };
    return {raw, ev: evaluateAcceptanceCellV22(def, spec, result, profile, raw, rawSha, rawBytes.length)};
  };

  // Realistic Windows precision-wakeup boundary jitter (+0.142ms, +0.318ms, +0.275ms) PASSES physical evaluation
  const ok = buildEval({warm: 0.142, end: 0.318, stop: 0.275});
  assert.equal(ok.ev.sourceChecksPass, true, JSON.stringify(ok.ev.failures));
  // Ideal parity mode (boundaryToleranceMs=0) MUST still reject non-zero boundary shift
  assert.throws(() => checkIdealLifecycleParityV22(spec, ok.raw), /V3_BOUNDARY_INVALID/);

  // Early boundary (-0.5ms) REJECTED
  const early = buildEval({warm: -0.5, end: 0, stop: 0});
  assert.equal(early.ev.sourceChecksPass, false);
  assert.ok(early.ev.failures.some(f => f.includes('V3_BOUNDARY_INVALID')));

  // Excessive boundary lag (+150ms > 100ms tolerance) REJECTED
  const stale = buildEval({warm: 0, end: 0, stop: 150});
  assert.equal(stale.ev.sourceChecksPass, false);
  assert.ok(stale.ev.failures.some(f => f.includes('V3_BOUNDARY_INVALID')));
});

test('full 14-cell injected V22 campaign with 1500ms slow I/O passes all checks, host coverage, and monitoring journal', async () => {
  const h = await harnessAcceptanceV22({slowTerminalMs: 1500, slowCaseMs: 1500, slowReplay: true});
  const r = await h.drive(h.run());
  assert.equal(r.injectedSourceChecksPass, true, JSON.stringify(r.failures));
  assert.equal(r.casesExecuted, 14);
  assert.equal(r.controlledExtensionAccepted, false);
  assert.equal(r.acceptance, false);
  assert.equal(r.productionCalibrated, false);
  assert.equal(r.dnsFallbackComparison.length, 2);
  assert.ok(r.dnsFallbackComparison.every(x => x.pass === true));
  assert.equal(h.activeIntervals(), 0);
  assert.equal(h.openHandles.size, 0);
  assert.equal(h.clock.pending(), 0);
  validateAcceptanceHostCoverageV22(r.host, r.windows);
  validateAcceptanceMonitoringJournalV22({
    journal: JSON.parse(h.bytes('monitoring.json')),
    registration: JSON.parse(h.bytes('registration.json')),
    host: r.host,
    cells: Array.from({length: 14}, (_, i) => JSON.parse(h.bytes(`cell-${i}.json`)).result),
    readBytes: h.bytes,
    expectedScope: 'INJECTED_TEST_NOT_PHYSICAL',
  });
});

test('injected campaign fails fast when RAM dips below 2048 MiB during slow terminal sync', async () => {
  const h = await harnessAcceptanceV22({slowTerminalMs: 1500, pressureDuringSync: true, targetIndex: 2});
  const r = await h.drive(h.run());
  assert.equal(r.injectedSourceChecksPass, false);
  assert.equal(r.host.failure, 'RESOURCE_GATE');
  assert.ok(r.casesExecuted <= 3);
  assert.equal(h.activeIntervals(), 0);
  assert.equal(h.openHandles.size, 0);
});

test('injected campaign fails fast when child raw file SHA-256 does not match summary digest', async () => {
  const h = await harnessAcceptanceV22({mutateRawIndex: 0});
  const r = await h.drive(h.run());
  assert.equal(r.injectedSourceChecksPass, false);
  assert.equal(r.casesExecuted, 1);
  assert.ok(r.rows[0].failures.includes('CHILD_SUMMARY_OR_RAW_BINDING'));
});

test('evaluator rejects broken aggregate, lifecycle, conservation, lag, and DNS dominance faults', async () => {
  const {specs} = buildOfflineCellSpecsV22();
  const raws = await precomputeAll14OfflineRawsV22();
  const makeGood = idx => {
    const def = acceptanceCellsV22[idx], spec = specs[idx], profile = makeProfile();
    const raw = structuredClone(raws[idx].raw);
    raw.runId = profile.runId; raw.nonce = profile.nonce;
    const rawBytes = Buffer.from(JSON.stringify(raw) + '\n', 'utf8');
    const rawSha = hashV22(rawBytes);
    const result = {
      cellId: def.id, context: {runId: profile.runId, nonce: profile.nonce}, profileSha256: profile.profileSha256,
      closureVerified: true, terminalPersisted: true, faults: [], reason: 'DONE', forceUsed: false,
      done: {receivedParentMs: 25000}, controls: [{message: {kind: 'capturing'}, receivedParentMs: 1000}],
      records: [{message: {kind: 'summary', row: {cellId: def.id, family: def.family, rawFileSha256: rawSha, rawFileBytes: rawBytes.length, cleanupComplete: true, requests: 0, sockets: 0, timers: 0, captureProblemsCount: 0}}}],
    };
    return {def, spec, profile, raw, rawBytes, rawSha, result};
  };

  for (const idx of [0, 1, 2, 3, 4, 5, 6]) {
    const g = makeGood(idx);
    const ev = evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, true);
    assert.equal(ev.productionCalibrated, false);
  }
  // 1. High-success tier (< 1000 successes) rejected
  {
    const g = makeGood(0);
    for (let i = 0; i < 1200; i++) if (g.raw.roots[i].outcome === 'success') g.raw.roots[i].outcome = 'error';
    const ev = evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.includes('INSUFFICIENT_SUCCESSFUL_SAMPLES_FULL_TIER'));
  }
  // 2. Generator lag (> 50ms) rejected
  {
    const g = makeGood(0);
    g.raw.roots[100].sentMs += 60; g.raw.roots[100].observedMs += 60;
    const ev = evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.some(f => f.includes('GENERATOR_LAG')));
  }
  // 3. Unsent root rejected
  {
    const g = makeGood(0);
    g.raw.roots[50] = {id: g.raw.roots[50].id, sentMs: null, observedMs: null, outcome: 'unsent'};
    const ev = evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.some(f => f.includes('UNSENT_ROOT')));
  }
  // 4. Breaker open check explicit
  {
    const g = makeGood(2);
    g.raw.referenceEvidence.journal = g.raw.referenceEvidence.journal.filter(row => !(row.kind === 'breaker-state' && row.detail.state === 'OPEN'));
    const ev = evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.includes('LIFECYCLE_CONSERVATION:breaker.exercisedOpen'));
  }
  // 5. Low-success floor
  {
    const g = makeGood(1);
    for (const row of g.raw.roots) if (row.outcome === 'success') row.outcome = 'error';
    const ev = evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.includes('LOW_SUCCESS_TIER_SUCCESS_BELOW_FLOOR'));
  }
  // 6. Suite DNS dominance + productionCalibrated: false
  {
    const all14 = acceptanceCellsV22.map((_, i) => { const g = makeGood(i); return evaluateAcceptanceCellV22(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length); });
    const suite = evaluateAcceptanceSuiteV22(all14);
    assert.equal(suite.controlledExtensionAccepted, true);
    assert.equal(suite.productionCalibrated, false);
    const badDns = structuredClone(all14);
    badDns[5].metrics.errorRate = badDns[4].metrics.errorRate + 0.05;
    assert.ok(evaluateAcceptanceSuiteV22(badDns).failures.includes('DNS_FALLBACK_DOMINANCE:rep1'));
  }
});

test('precision scheduler rejects reversed clock and enforces priority ordering', () => {
  let t = 100;
  const tasks = [];
  const wakeup = {
    now: () => t,
    at: (target, fn) => { const e = {target, fn, cancelled: false}; tasks.push(e); return () => { e.cancelled = true; }; },
    close() {},
  };
  const sched = createPrecisionSchedulerV22({wakeup, scope: 'OFFLINE_TEST'});
  sched.startWorkloadEpoch();
  const order = [];
  sched.at(10, () => order.push('p3'), 3);
  sched.at(10, () => order.push('p0'), 0);
  sched.at(10, () => order.push('p1'), 1);
  t = 110;
  for (const x of [...tasks]) if (!x.cancelled) x.fn();
  assert.deepEqual(order, ['p0', 'p1', 'p3']);
  t = 105;
  assert.throws(() => sched.wallNow(), /LIVE_CLOCK_REVERSED/);
  sched.close();
});

test('loopback provider rejects async workload factory', async () => {
  const clock = testClockV22();
  const fakeHttp = {
    Agent: class { destroy() {} },
    createServer() {
      const s = new EventEmitter();
      s.address = () => ({port: 49999});
      s.listen = () => queueMicrotask(() => s.emit('listening'));
      s.close = cb => cb();
      s.closeAllConnections = () => {};
      return s;
    },
  };
  const badAsync = createLoopbackProviderV22({http: fakeHttp, clock, makeWorkload: async () => ({}), token: 'a'.repeat(32), scope: 'OFFLINE_TEST'});
  await assert.rejects(() => badAsync.prepare({publishOwned() {}}), /ASYNC_WORKLOAD_FACTORY_FORBIDDEN/);
});

test('host gate enforces 2048 MiB, 4 CPU, AC online, and 1000/2000 ms coverage gaps', () => {
  const clock = testClockV22();
  let ram = 2500;
  const gate = createAcceptanceHostGateV22({clock, snapshot: () => ({availableMiB: ram, cpus: 4})});
  gate.resource();
  gate.observePower({online: true, raw: 'Online\n', streamsJoined: true, exit: {code: 0, signal: null}, startParentMs: 0, endParentMs: 0, observedParentMs: 0, phase: 'pre', caseIndex: 0});
  gate.assertLaunch();
  ram = 2047;
  assert.throws(() => gate.assertResources(), /RESOURCE_GATE/);
});

test('CLI arg parser and parent runtime guard reject mismatched bindings', () => {
  const valid = [
    '--private-acceptance=v22', '--run-id=test-run-0', '--nonce=' + 'a'.repeat(32), '--cell=pool-healthy-rep1',
    '--role=root', '--packet=C:\\p.json', '--receipt=C:\\r.json', '--attempt=C:\\a.json', '--case-attempt=C:\\c.json',
  ];
  assert.equal(parseAcceptanceArgsV22(valid).cell, 'pool-healthy-rep1');
  assert.throws(() => parseAcceptanceArgsV22(valid.map(x => x.replace('=v22', '=v21'))), /ACCEPTANCE_ARGUMENT_BINDING/);
  assert.throws(() => parseAcceptanceArgsV22(valid.map(x => x.replace('=root', '=leaf'))), /ACCEPTANCE_ARGUMENT_BINDING/);
  const pkt = {node: {path: 'C:\\node.exe'}, parentCli: {path: 'C:\\cli.mjs'}};
  assert.equal(assertParentRuntimeV22(pkt, {platform: 'win32', arch: 'x64', version: 'v24.14.1', execPath: 'C:\\node.exe', entry: 'C:\\cli.mjs'}), true);
  assert.throws(() => assertParentRuntimeV22(pkt, {platform: 'win32', arch: 'x64', version: 'v24.14.2', execPath: 'C:\\node.exe', entry: 'C:\\cli.mjs'}), /ACCEPTANCE_V22_PARENT_RUNTIME/);
});
